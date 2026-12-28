import type { Moment } from '../../../web/src/emulator/messages.ts';
import { PhoneScreens } from '../../../web/src/emulator/player/phone-screens.ts';
import type { Player } from '../../../web/src/emulator/player/player.ts';
import { DEFAULT_SCREEN } from '../../../web/src/emulator/discovery/phone-screen-sizes.ts';
import { turnedSize } from '../../../web/src/emulator/player/rotation.ts';
import type { Pair } from '../../../web/src/emulator/player/rotation.ts';
import type { Bytes } from '../../../web/src/shared/bytes.ts';
import { keepDisplayOn, restoreDisplayLock } from '../../../web/src/shared/display-lock.ts';
import { focusedElement } from '../../../web/src/shared/dom.ts';
import { targetOf } from '../../../web/src/shared/elements.ts';
import { Emitter } from '../../../web/src/shared/events.ts';
import type { JasmPlayer, JarSource, PlayerEvents, PlayerOptions, PlayerSettings, PlayerState } from '../types.ts';
import {
  acceptDroppedFiles,
  hideCover,
  isBeingDeveloped,
  offerFileChoice,
  offerPlay,
  setPoster,
  showEnded,
  showFailure,
  showLoading,
} from './cover.ts';
import { ignoreShownError, toJasmError } from './errors.ts';
import { JasmError } from './jasm-error.ts';
import { FullScreen } from './full-screen.ts';
import { followGame, labelSoftKeys } from './game-events.ts';
import type { PlayerHost } from './host.ts';
import { PlayerInput } from './input.ts';
import { Keeper } from './keeper.ts';
import { layOutPlayer } from './layout.ts';
import { Notice } from './notice.ts';
import { findScreen, openGame, startGame, TURNS } from './opened-game.ts';
import type { GameSource, OpenedGame } from './opened-game.ts';
import { SettingChoices } from './settings/choices.ts';
import { applyToGame } from './settings/effects.ts';
import { NEEDS_RESTART, refuseInvalid, warnAboutInvalid } from './settings/values.ts';
import type { Setting } from './settings/values.ts';
import { SettingsPanel } from './settings-panel.ts';
import { adoptStyles } from './styles.ts';
import { showToolbarWhenTouched, updateToolbar } from './toolbar.ts';
import { createView } from './view.ts';
import { openMomentForVisitor, saveMomentForVisitor } from './visitor-moments.ts';

type Resume = { moment: Moment; screen: Pair };

export class PlayerCore implements PlayerHost {
  readonly events = new Emitter<PlayerEvents>();
  readonly api: JasmPlayer;
  readonly view = createView({
    pause: () => this.togglePause(),
    sound: () => this.toggleSound(),
    type: () => {},
    keep: () => this.saveMomentForVisitor(),
    settings: () => this.toggleSettings(),
    full: () => this.toggleFullScreen(),
    close: () => this.leaveGame(),
  });
  readonly notice = new Notice(this.view);
  readonly fullScreen: FullScreen;
  game: Player | null = null;
  phoneScreens: PhoneScreens | null = null;
  state: PlayerState = 'empty';
  opened: OpenedGame | null = null;
  keeper: Keeper | null = null;
  private options: PlayerOptions;
  private readonly choices: SettingChoices;
  private readonly panel: SettingsPanel;
  private readonly input: PlayerInput;
  private readonly closing = new AbortController();
  private readonly resizing: ResizeObserver;
  private source: GameSource | null = null;
  private loading = new AbortController();
  private previousGame: Promise<unknown> = Promise.resolve();
  private startedWith: Readonly<PlayerSettings> | null = null;
  private softKeyLabels: readonly [string, string] = ['', ''];
  private isSaveReadable = true;
  private isPausedForSettings = false;
  private settleStart: ((error?: JasmError) => void) | null = null;

  constructor(target: HTMLElement, options: PlayerOptions, createApi: (core: PlayerCore) => JasmPlayer) {
    const { signal } = this.closing;
    const { root } = this.view;
    this.options = options;
    this.choices = new SettingChoices(options.settings);
    this.api = createApi(this);
    this.useStorage(options.storage);
    this.fullScreen = new FullScreen(root, () => this.followFullScreen(), signal);
    this.panel = new SettingsPanel(this);
    this.input = new PlayerInput(this, this.panel, signal);
    acceptDroppedFiles(
      root,
      () => !!this.options.drop,
      (file) => this.openForVisitor(file),
    );
    showToolbarWhenTouched(this.view);
    root.addEventListener('click', (e) => this.returnFocus(e));
    document.addEventListener('visibilitychange', restoreDisplayLock, { signal });
    target.append(root);
    if (options.styles !== false) adoptStyles(root);
    this.resizing = new ResizeObserver(() => requestAnimationFrame(() => this.layOut()));
    for (const element of [target, root]) this.resizing.observe(element);
    warnAboutInvalid(options.settings);
    this.setState('empty');
    this.showEmpty();
    this.updateToolbar();
  }

  get settings(): Readonly<PlayerSettings> {
    return this.choices.current;
  }
  get programs(): OpenedGame['programs'] {
    return this.opened?.programs ?? [];
  }
  get hasStorage(): boolean {
    return !!this.keeper;
  }
  get isSettingsOpen(): boolean {
    return this.panel.isOpen;
  }
  get isFull(): boolean {
    return this.fullScreen.isOn;
  }
  get title(): string {
    return this.opened?.title ?? this.source?.title ?? '';
  }
  get needsRestart(): boolean {
    const { startedWith, settings } = this;
    return !!startedWith && [...NEEDS_RESTART].some((name) => startedWith[name] !== settings[name]);
  }
  private get shownSize(): Pair {
    return this.game?.shownSize ?? turnedSize(TURNS[this.settings.turn], ...DEFAULT_SCREEN);
  }

  private setState(state: PlayerState) {
    this.state = state;
    this.view.root.dataset.state = state;
    this.updateToolbar();
    this.layOut();
    this.events.emit('state', state);
  }

  private useStorage(storage: PlayerOptions['storage']) {
    this.keeper = storage ? new Keeper(storage) : null;
  }

  layOut(): void {
    if (this.state === 'closed') return;
    const isBounded = this.options.layout === 'fill' || this.isFull;
    layOutPlayer(this, isBounded, this.shownSize, this.input.isControllerUsed);
  }

  private updateToolbar() {
    const { options, state, settings, isFull, hasStorage } = this;
    updateToolbar(this.view, { options, state, settings, isFull, hasStorage });
    this.view.screen.setAttribute('aria-label', this.title || 'Game');
  }

  private returnFocus(e: MouseEvent) {
    const { root, screen, settings, bar } = this.view;
    const target = targetOf(e);
    const isByPointer = e.detail > 0;
    const isDoneWithBar = isByPointer && !!target && bar.contains(target) && !this.isSettingsOpen;
    const hasLostFocus = !root.contains(focusedElement());
    if (this.input.typing.isOn || (target && settings.contains(target))) return;
    if (isDoneWithBar || hasLostFocus) screen.focus({ preventScroll: true });
  }

  private followFullScreen() {
    this.updateToolbar();
    this.layOut();
  }

  private showEmpty() {
    if (this.options.drop) offerFileChoice(this.view.cover, (file) => this.openForVisitor(file));
    else hideCover(this.view.cover);
  }

  async open(jar: JarSource, choices: Omit<GameSource, 'jar'> & { poster?: string } = {}): Promise<void> {
    this.loading.abort();
    this.settle();
    this.source = { ...choices, jar };
    this.opened = null;
    this.toggleSettings(false);
    setPoster(this.view.cover, choices.poster ?? '');
    void this.closeGame();
    this.applySettings(this.choices.forgetGame());
    if (this.options.autoplay) return this.start();
    this.setState('ready');
    offerPlay(this.view.cover, () => this.playForVisitor());
  }

  private openForVisitor(file: File) {
    void this.open(file).then(() => {
      if (!this.options.autoplay) this.playForVisitor();
    }, ignoreShownError);
  }

  private playForVisitor() {
    this.view.screen.focus({ preventScroll: true });
    this.play().catch(ignoreShownError);
  }

  readonly restartForVisitor = (): void => {
    this.toggleSettings(false);
    this.view.screen.focus({ preventScroll: true });
    this.start().catch(ignoreShownError);
  };

  async play(): Promise<void> {
    if (this.state === 'running' || this.state === 'loading') return;
    if (this.state === 'paused') this.setPaused(false);
    else await this.start();
  }

  async start(resume?: Resume): Promise<void> {
    const { source } = this;
    if (!source) throw new JasmError('wrong-use', 'There is no game yet. Call open(jar) first.');
    this.loading.abort();
    this.settle();
    this.loading = new AbortController();
    const { signal } = this.loading;
    this.setState('loading');
    showLoading(this.view.cover, null);
    try {
      await this.closeGame();
      if (signal.aborted) return;
      const opened = (this.opened ??= await this.openSource(source, signal));
      const save = await this.loadSave(opened.id);
      const screen = resume?.screen ?? (await findScreen(opened, this.settings.screen, this.keeper));
      if (signal.aborted) return;
      await this.run(opened, { screen, save, moment: resume?.moment });
    } catch (e) {
      if (signal.aborted) return;
      const error = toJasmError(e);
      if (this.state !== 'failed') this.fail(error);
      this.loading.abort();
      throw error;
    }
  }

  private async openSource(source: GameSource, signal: AbortSignal): Promise<OpenedGame> {
    const onProgress = (share: number) => {
      if (!signal.aborted) showLoading(this.view.cover, share);
    };
    const opened = await openGame(source, { signal, onProgress });
    signal.throwIfAborted();
    if (this.keeper)
      try {
        this.applySettings(await this.choices.loadFor(opened.id, this.keeper));
      } catch (e) {
        this.reportStorageFailure(e);
      }
    signal.throwIfAborted();
    return opened;
  }

  private async loadSave(gameId: string): Promise<Bytes | undefined> {
    this.isSaveReadable = true;
    try {
      return await this.keeper?.loadGameSave(gameId);
    } catch (e) {
      this.isSaveReadable = false;
      this.reportStorageFailure(e);
      return undefined;
    }
  }

  private run(opened: OpenedGame, start: { screen: Pair; save?: Bytes; moment?: Moment }): Promise<void> {
    const { view, settings, options, keeper, isSaveReadable, input } = this;
    const game = startGame(view.picture, opened, { settings, options, ...start });
    this.game = game;
    this.phoneScreens = new PhoneScreens(view.picture, game);
    this.startedWith = settings;
    this.softKeyLabels = ['', ''];
    input.typing.reset();
    this.layOut();
    this.updateToolbar();
    const hasStarted = new Promise<void>((resolve, reject) => {
      this.settleStart = (error) => (error ? reject(error) : resolve());
    });
    followGame(game, {
      input,
      isCurrent: () => game === this.game,
      show: () => this.showGame(),
      layOut: () => this.layOut(),
      redrawPicturePage: () => this.panel.redrawTab('Picture'),
      labelSoftKeys: (labels) => this.labelSoftKeys(labels),
      end: (error) => this.endGame(error),
      keepSave: (save) => {
        if (keeper && isSaveReadable) this.keepSave(keeper, opened.id, save);
      },
      tellLink: (url) => {
        this.notice.show(`The game wanted to open ${new URL(url).hostname}`);
        this.events.emit('link', url);
      },
      tellFrameRate: (fps) => this.events.emit('fps', fps),
    });
    return hasStarted;
  }

  private settle(error?: JasmError) {
    this.settleStart?.(error);
    this.settleStart = null;
  }

  private showGame() {
    if (this.state !== 'loading') return;
    hideCover(this.view.cover);
    keepDisplayOn(true, this);
    this.setState('running');
    this.notice.announce(`${this.title} is running`);
    this.settle();
  }

  private labelSoftKeys(labels: readonly [string, string]) {
    this.softKeyLabels = labels;
    labelSoftKeys(this.view, this.game, labels);
    this.layOut();
  }

  private keepSave(keeper: Keeper, gameId: string, save: Bytes) {
    keeper.saveGameSave(gameId, save).then(
      () => this.events.emit('save', undefined),
      (e: unknown) => this.reportStorageFailure(e),
    );
  }

  private closeGame(): Promise<unknown> {
    const { game, keeper } = this;
    this.input.releaseAll();
    this.input.typing.reset();
    this.game = this.phoneScreens = this.startedWith = null;
    this.isPausedForSettings = false;
    this.notice.hide();
    keepDisplayOn(false, this);
    if (game) this.previousGame = game.close().then(() => keeper?.finishWriting());
    return this.previousGame;
  }

  private endGame(error: JasmError | null) {
    const { game } = this;
    if (!game) return;
    const wasShown = this.state !== 'loading';
    this.toggleSettings(false);
    void this.closeGame().then(() => {
      const isLastPictureUseful = wasShown && !this.game && !this.view.picture.firstChild;
      if (isLastPictureUseful) this.view.picture.append(game.canvas);
    });
    if (error) {
      this.fail(error);
      return;
    }
    this.setState('ended');
    showEnded(this.view.cover, this.restartForVisitor);
    this.settle();
  }

  private fail(error: JasmError) {
    if (error.code === 'jar-damaged') this.opened = null;
    this.setState('failed');
    showFailure(this.view.cover, error, {
      retry: this.restartForVisitor,
      chooseFile: this.options.drop ? () => this.leaveGame() : null,
      showsReason: isBeingDeveloped(),
    });
    this.notice.announce(this.view.cover.textContent ?? '');
    console.error(`jasm-player: ${error.message}`, error);
    this.events.emit('error', error);
    this.settle(error);
  }

  reportStorageFailure(e: unknown): void {
    const error = toJasmError(e);
    console.error(`jasm-player: ${error.message}`, error);
    this.notice.show('What you do in this game is not kept: the storage does not answer.');
    this.events.emit('error', error);
  }

  private leaveGame() {
    this.loading.abort();
    this.settle();
    this.toggleSettings(false);
    void this.closeGame();
    void this.fullScreen.leave();
    this.source = this.opened = null;
    this.setState('empty');
    this.showEmpty();
  }

  setPaused(on: boolean): void {
    const { game } = this;
    if (!game || (this.state !== 'running' && this.state !== 'paused') || game.isPaused === on) return;
    game.pause(on);
    keepDisplayOn(!on, this);
    this.setState(on ? 'paused' : 'running');
    if (on && !this.isSettingsOpen) this.notice.show('Paused', { isLasting: true });
    else this.notice.hide();
  }

  readonly togglePause = (): void => {
    if (this.state === 'ready') this.playForVisitor();
    else this.setPaused(this.state === 'running');
  };

  readonly toggleSound = (): void => {
    const { muted, volume } = this.settings;
    const isSilent = muted || volume === 0;
    this.chooseSettings(isSilent && volume === 0 ? { muted: false, volume: 0.5 } : { muted: !isSilent });
  };

  readonly toggleTyping = (): void => {
    const { typing } = this.input;
    if (!typing.button.hidden) typing.toggle(!typing.isOn, { byVisitor: true });
  };

  readonly toggleFullScreen = (): void => {
    void (this.isFull ? this.fullScreen.leave() : this.fullScreen.enter());
  };

  readonly toggleSettings = (on = !this.isSettingsOpen): void => {
    if (on === this.isSettingsOpen) return;
    const hadFocus = this.view.root.contains(focusedElement());
    this.panel.toggle(on);
    if (on) {
      this.isPausedForSettings = this.state === 'running';
      this.setPaused(true);
      this.notice.hide();
      this.layOut();
      this.panel.focusOpenTab();
      return;
    }
    if (this.isPausedForSettings) this.setPaused(false);
    this.isPausedForSettings = false;
    this.layOut();
    if (hadFocus) this.view.screen.focus({ preventScroll: true });
  };

  chooseSettings(changes: Partial<PlayerSettings>): void {
    refuseInvalid(changes);
    const changed = this.choices.choose(changes);
    this.applySettings(changed);
    if (this.keeper)
      this.choices
        .save(this.opened?.id ?? null, changed, this.keeper)
        .catch((e: unknown) => this.reportStorageFailure(e));
  }

  private applySettings(changed: readonly Setting[]) {
    if (!changed.length) return;
    const { game, settings } = this;
    if (game) applyToGame(game, settings, changed);
    if (changed.includes('turn')) labelSoftKeys(this.view, game, this.softKeyLabels);
    this.input.applySettings();
    this.updateToolbar();
    this.layOut();
    this.panel.redraw();
    this.events.emit('settings', settings);
  }

  update(options: PlayerOptions): void {
    const before = this.options;
    this.options = { ...before, ...options };
    const { jar, settings, storage, title, gameId, descriptor, poster } = this.options;
    warnAboutInvalid(settings);
    if (storage !== before.storage) this.useStorage(storage);
    if (settings !== before.settings) this.applySettings(this.choices.changePreset(settings ?? {}));
    if (jar && jar !== before.jar) void this.open(jar, { title, gameId, descriptor, poster }).catch(ignoreShownError);
    else if (poster !== before.poster) setPoster(this.view.cover, poster ?? '');
    if (this.state === 'empty') this.showEmpty();
    this.updateToolbar();
    this.layOut();
  }

  saveMomentForVisitor(): Promise<void> {
    return saveMomentForVisitor(this, this.api);
  }

  openMomentForVisitor(id: string): Promise<void> {
    return openMomentForVisitor(this, this.api, id);
  }

  redrawSaves(): void {
    this.panel.redrawTab('Saves');
  }

  async close(): Promise<void> {
    if (this.state === 'closed') return;
    this.loading.abort();
    this.settle();
    this.toggleSettings(false);
    void this.fullScreen.leave();
    const isClosed = this.closeGame();
    this.input.close();
    this.closing.abort();
    this.resizing.disconnect();
    this.view.root.remove();
    this.setState('closed');
    await isClosed;
  }
}
