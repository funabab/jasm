import { ControllerKeys, sticksWithDiagonals } from '../../../web/src/emulator/controls/controller-mapping.ts';
import { FormLetters } from '../../../web/src/emulator/controls/form-letters.ts';
import { TextEntry } from '../../../web/src/emulator/controls/text-entry.ts';
import { followArrowRing, followDigitKeys, holdWhileTouched } from '../../../web/src/emulator/controls/touch-keys.ts';
import { inputName } from '../../../web/src/emulator/player/gamepads.ts';
import type { Gamepads } from '../../../web/src/emulator/player/gamepads.ts';
import type { PhoneKey } from '../../../web/src/emulator/player/keys.ts';
import { $$, focusedElement } from '../../../web/src/shared/dom.ts';
import { h, targetOf } from '../../../web/src/shared/elements.ts';
import { directionOf, focusableIn, moveFocus, pressFocused } from '../../../web/src/shared/focus-navigation.ts';
import type { Direction } from '../../../web/src/shared/focus-navigation.ts';
import { connectedController, giveControllersTo, joinControllers, rumble, tuneSticksFor } from './controllers.ts';
import type { ControllerUser } from './controllers.ts';
import { usesFingers } from './host.ts';
import type { PlayerHost } from './host.ts';
import type { SettingsPanel } from './settings-panel.ts';

const ARROWS: Record<string, Direction> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

export class PlayerInput implements ControllerUser {
  isControllerUsed = false;
  readonly typing: TextEntry;
  readonly formLetters: FormLetters;
  private readonly host: PlayerHost;
  private readonly panel: SettingsPanel;
  private readonly controllerKeys: ControllerKeys;
  private readonly leaveControllers: () => void;
  private gameVibratesUntil = 0;

  constructor(host: PlayerHost, panel: SettingsPanel, signal: AbortSignal) {
    this.host = host;
    this.panel = panel;
    const { view } = host;
    const createHint = (input: string) => h('small.jasm-input', null, inputName(input, connectedController()?.id));
    this.controllerKeys = new ControllerKeys(
      () => this.mapping,
      (key, isDown) => this.press(key, 'pad', isDown),
    );
    this.typing = new TextEntry({
      root: view.root,
      button: view.buttons.type,
      pickerPlace: view.screen,
      player: () => host.game,
      createHint,
      signal,
    });
    this.typing.onChange = () => host.layOut();
    this.formLetters = new FormLetters({
      phoneScreens: () => host.phoneScreens,
      type: (character) => host.game?.typeCharacter(character),
      releaseKeys: () => this.releaseControllerKeys(),
      ignoreHeldButtons: () => this.controllerKeys.ignoreHeldButtons(),
      createHint,
    });
    this.followTouches();
    this.followKeyboard();
    this.leaveControllers = joinControllers(this);
  }

  private get mapping() {
    return { pad: this.host.settings.controller, diagonals: this.host.settings.diagonals };
  }

  close(): void {
    this.leaveControllers();
    this.typing.reset();
  }

  releaseAll(): void {
    this.releaseControllerKeys();
    for (const button of $$('.jasm-down', this.host.view.root)) button.classList.remove('jasm-down');
  }

  light(key: PhoneKey, isDown: boolean): void {
    for (const button of $$(`[data-key="${key}"]`, this.host.view.root)) button.classList.toggle('jasm-down', isDown);
  }

  vibrateForGame(ms: number): void {
    if (!this.host.settings.gameVibration) return;
    rumble(this, ms);
    if (usesFingers() && navigator.vibrate?.(ms)) this.gameVibratesUntil = performance.now() + ms;
  }

  private press(key: PhoneKey, source: string, isDown: boolean) {
    this.host.game?.press(key, source, isDown);
  }

  private releaseControllerKeys() {
    this.controllerKeys.releaseAll();
    this.host.game?.keyPresser.releaseAll();
  }

  private followTouches() {
    const { root, arrows, digits, soft } = this.host.view;
    const hold = (key: PhoneKey, source: string, isDown: boolean) => {
      const { keyVibration } = this.host.settings;
      if (isDown && keyVibration && usesFingers() && performance.now() > this.gameVibratesUntil)
        navigator.vibrate?.(keyVibration);
      this.press(key, source, isDown);
    };
    followArrowRing(arrows, hold, () => this.host.settings.diagonals);
    followDigitKeys(digits, hold);
    holdWhileTouched(soft.left, hold);
    holdWhileTouched(soft.right, hold);
    for (const type of ['pointerdown', 'focusin'] as const)
      root.addEventListener(type, () => giveControllersTo(this), true);
    root.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch' || !this.isControllerUsed) return;
      this.isControllerUsed = false;
      this.host.layOut();
    });
  }

  private followKeyboard() {
    const { root, settings: panel } = this.host.view;
    root.addEventListener('keydown', (e) => {
      if (panel.contains(targetOf(e) ?? null)) this.moveInPanel(e);
      else this.handleKeyDown(e);
    });
    root.addEventListener('keyup', (e) => {
      const key = this.host.settings.keyboard[e.code];
      if (key) this.press(key, e.code, false);
    });
    root.addEventListener('focusout', (e) => {
      const staysInside = e.relatedTarget instanceof Node && root.contains(e.relatedTarget);
      if (!staysInside) this.releaseAll();
    });
  }

  private moveInPanel(e: KeyboardEvent) {
    if (e.code === 'Escape') {
      e.preventDefault();
      this.host.toggleSettings(false);
      return;
    }
    const direction = ARROWS[e.code];
    const changesValue = targetOf(e)?.closest('input, select');
    if (!direction || changesValue || e.metaKey || e.altKey || e.ctrlKey) return;
    e.preventDefault();
    moveFocus(this.host.view.settings, direction);
  }

  private handleKeyDown(e: KeyboardEvent) {
    const { game, view } = this.host;
    const target = targetOf(e);
    if (!game || e.metaKey || e.altKey || (e.ctrlKey && e.code !== 'ControlLeft')) return;
    if (e.code === 'Tab' || e.code === 'Escape' || target?.closest('input, textarea')) return;
    const pressesButton = (e.code === 'Enter' || e.code === 'Space') && target?.closest('button');
    if (pressesButton || !view.cover.hidden) return;
    if (this.typeIntoGame(e)) return;
    const key = this.host.settings.keyboard[e.code];
    if (key) {
      e.preventDefault();
      if (!e.repeat) this.press(key, e.code, true);
    } else if (!e.repeat) this.runShortcut(e.code);
  }

  private typeIntoGame(e: KeyboardEvent): boolean {
    const { game } = this.host;
    const isCharacter = e.key.length === 1 || e.key === 'Backspace';
    if (!game?.info.isTyping || !isCharacter) return this.typing.handleKey(e);
    e.preventDefault();
    game.typeCharacter(e.key === 'Backspace' ? '\b' : e.key);
    return true;
  }

  private runShortcut(code: string) {
    const { host } = this;
    if (code === 'KeyP') host.togglePause();
    if (code === 'KeyM') host.toggleSound();
    if (code === 'KeyF') host.toggleFullScreen();
    if (code === 'KeyT') host.toggleTyping();
    if (code === 'KeyB' && host.hasStorage) void host.saveMomentForVisitor();
  }

  handleInput(input: string, isDown: boolean, heldSince: ReadonlyMap<string, number>, isRepeated: boolean): void {
    const { host } = this;
    const isFirstPress = isDown && !isRepeated;
    if (this.panel.takeControllerInput(input, isFirstPress)) return;
    const action = host.settings.controller[input];
    if (host.isSettingsOpen) {
      this.controllerKeys.ignoreHeldButtons();
      if (isDown) this.controlPanel(input, isRepeated);
      return;
    }
    if (!host.view.cover.hidden) {
      this.controllerKeys.ignoreHeldButtons();
      if (isDown) this.controlCover(input, isRepeated);
      return;
    }
    if (isFirstPress && action === 'pause') {
      host.toggleSettings(true);
      return;
    }
    if (this.typing.handleControllerInput(input, isDown, isRepeated)) {
      this.releaseControllerKeys();
      return;
    }
    if (this.formLetters.handleInput(input, isDown, isRepeated) || isRepeated) return;
    if (isDown && !this.isControllerUsed) {
      this.isControllerUsed = true;
      host.layOut();
    }
    if (isDown && action === 'keep') {
      if (host.hasStorage) void host.saveMomentForVisitor();
    } else if (host.game) this.controllerKeys.hold(heldSince);
  }

  private controlCover(input: string, isRepeated: boolean) {
    const { cover } = this.host.view;
    const direction = directionOf(input);
    if (direction) moveFocus(cover, direction);
    else if (input === 'b0' && !isRepeated) pressFocused(cover);
  }

  private controlPanel(input: string, isRepeated: boolean) {
    const { host, panel } = this;
    const { settings, bar } = host.view;
    const direction = directionOf(input);
    if (direction) {
      const isInBar = bar.contains(focusedElement());
      if (isInBar && direction === 'down') panel.focusOpenTab();
      else if (isInBar) moveFocus(bar, direction);
      else if (!moveFocus(settings, direction) && direction === 'up') focusableIn(bar).at(-1)?.focus();
      return;
    }
    if (isRepeated) return;
    if (input === 'b0') pressFocused(host.view.root);
    if (input === 'b1' || input === 'b9') host.toggleSettings(false);
    if (input === 'b4') panel.showNeighbourTab(-1);
    if (input === 'b5') panel.showNeighbourTab(1);
  }

  handleChange(): void {
    if (!connectedController()) {
      this.isControllerUsed = false;
      this.releaseControllerKeys();
    }
    this.panel.redraw();
    this.host.layOut();
  }

  tuneSticks(gamepads: Gamepads): void {
    gamepads.deadZone = this.host.settings.stickDeadZone;
    gamepads.hasDiagonals = sticksWithDiagonals(this.mapping);
  }

  applySettings(): void {
    tuneSticksFor(this);
  }
}
