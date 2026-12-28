import type { ErrorKind } from '../../shared/errors.ts';
import { Emitter } from '../../shared/events.ts';
import { copyBgraAsRgba } from '../../shared/pixels.ts';
import { positionWithin } from '../../shared/pointer.ts';
import { isSafari } from '../../shared/safari.ts';
import type { Opening } from '../discovery/game-opening.ts';
import { localeOf } from '../machine/locale.ts';
import { loadedCore } from '../machine/machine.ts';
import type { Bytes } from '../../shared/bytes.ts';
import { coreUrl, startPlayerWorker } from '../files/player-files.ts';
import { CHARACTER_TYPED } from '../messages.ts';
import type {
  GameEvents,
  HostReply,
  HostRequest,
  Message,
  Moment,
  PageMessages,
  PictureOptions,
  RunOptions,
  Screenshot,
  WorkerAnswer,
  WorkerAnswers,
  WorkerMessages,
} from '../messages.ts';
import type { UpscalerId } from '../picture/upscaler-options.ts';
import { Camera, hasCamera } from './camera.ts';
import { KEY_CODES, KeyPresser } from './keys.ts';
import type { PhoneKey } from './keys.ts';
import type { PhoneScreenAction } from './phone-screen-state.ts';
import { toPhoneKey, toPhonePosition, turnedSize } from './rotation.ts';
import type { Pair, Turn } from './rotation.ts';
import { decodeSound, Speaker } from './speaker.ts';

export interface PlayerOptions {
  jar: ArrayBuffer;
  width: number;
  height: number;
  attrs?: string;
  save?: Bytes;
  moment?: Moment;
  opening?: Opening;
  arrowsAsDigits?: boolean;
  systemProperties?: Record<string, string>;
  language?: string;
  maker?: number;
  frameMs?: number;
  upscaler?: UpscalerId;
  turn?: Turn;
  keepsKeysUpright?: boolean;
  showsPhoneScreens?: boolean;
  abilities?: number;
  filesFolder?: string;
  notifiesWhenHidden?: boolean;
  silent?: boolean;
  volume?: number;
  runsInBackground?: boolean;
  mayUseFullCpu?: boolean;
}

export interface PlayerEvents extends GameEvents {
  press: { name: PhoneKey; down: boolean };
  pause: { on: boolean };
  close: undefined;
}

export type GameInfo = Partial<
  GameEvents['state'] &
    GameEvents['letterTyping'] &
    GameEvents['stats'] &
    Pick<GameEvents['upscaler'], 'fallbackReason'>
>;

type PendingRequests = { [K in keyof WorkerAnswers]: Map<number, (answer?: WorkerAnswers[K]) => void> };

const ARROW_DIGITS: Partial<Record<PhoneKey, PhoneKey>> = { up: '2', down: '8', left: '4', right: '6', fire: '5' };
const BACKSPACE_CODE = -8;
const POINTER_DOWN = 0;
const POINTER_UP = 1;
const POINTER_DRAG = 2;
const CAN_KEEP_FILES = 4;
const CAN_USE_CAMERA = 8;
const SHOWS_PHONE_SCREENS = 32;
const ALL_BROWSER_ABILITIES = 31;
const PLAYING_TIMEOUT_CHECKS = 12;
const OPENING_TIMEOUT_CHECKS = 40;
const CHECK_INTERVAL_MS = 1000;
const REQUEST_TIMEOUT_MS = 10000;
const CLOSE_TIMEOUT_MS = 800;
const SILENT_WORKER_TIMEOUT_MS = 500;
const CHECKS_UNTIL_SILENT = 2;

function phoneAttributes({ jar, attrs, opening, language, systemProperties }: PlayerOptions): string {
  const properties = {
    'microedition.locale': opening ? 'en-US' : localeOf(jar, language ?? navigator.language),
    ...systemProperties,
  };
  const propertyLines = Object.entries(properties).map(
    ([name, value]) => `@${name}: ${value.replace(/[\r\n]+/g, ' ')}\n`,
  );
  return (attrs ? attrs.replace(/\s*$/, '\n') : '') + propertyLines.join('');
}

async function grantedAbilities({ abilities = ALL_BROWSER_ABILITIES, showsPhoneScreens }: PlayerOptions) {
  const wantsCamera = abilities & CAN_USE_CAMERA;
  const offered = wantsCamera && (await hasCamera()) ? CAN_KEEP_FILES | CAN_USE_CAMERA : CAN_KEEP_FILES;
  return (abilities & offered) | (showsPhoneScreens ? SHOWS_PHONE_SCREENS : 0);
}

export class Player extends Emitter<PlayerEvents> {
  readonly game: PlayerOptions;
  readonly keyPresser: KeyPresser;
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  turn: Turn;
  info: GameInfo = {};
  isPaused = false;
  isShownByPage = false;
  hasPicture = false;
  hasDetailedPicture = false;
  isOver = false;
  private readonly worker: Worker;
  private readonly canvasSize: ResizeObserver;
  private speaker: Speaker | null = null;
  private volume: number;
  private readonly tellVisibility = () => this.post('setHidden', { isHidden: document.hidden });
  private readonly pendingRequests: PendingRequests = {
    snapshot: new Map(),
    screenshot: new Map(),
    ping: new Map(),
    log: new Map(),
    close: new Map(),
  };
  private lastRequestId = 0;
  private bitmapCanvas: ImageBitmapRenderingContext | null = null;
  private messagesBehindOpen: [object, Transferable[]][] | null = null;
  private camera: Camera | null = null;
  private responseCheck: ReturnType<typeof setInterval> | undefined;
  private unansweredChecks = 0;
  private keepsKeysUpright: boolean;
  private showsPhoneScreen = false;
  private isOpened = false;
  private hasFailed = false;
  private isClosed = false;

  constructor(holder: Element, game: PlayerOptions) {
    super();
    this.game = game;
    this.width = game.width;
    this.height = game.height;
    this.turn = game.turn ?? '';
    this.keepsKeysUpright = !!game.keepsKeysUpright;
    this.volume = game.volume ?? 1;
    this.canvasSize = new ResizeObserver(([entry]) => {
      if (entry) this.resizePicture(entry);
    });
    this.canvas = this.createCanvas();
    holder.replaceChildren(this.canvas);
    this.keyPresser = this.createKeyPresser();
    this.worker = startPlayerWorker();
    this.worker.onmessage = ({ data }: MessageEvent<Message<PageMessages> | WorkerAnswer>) => this.receive(data);
    this.worker.onerror = (e) => {
      e.preventDefault?.();
      const isScriptMissing = !e.message;
      this.fail(isScriptMissing ? 'site-file-missing' : 'emulator-crash', e.message || 'the worker did not come');
    };
    if (!this.canvas.transferControlToOffscreen) {
      setTimeout(() => this.fail('browser-too-old'));
      return;
    }
    if (isSafari) this.bitmapCanvas = this.canvas.getContext('bitmaprenderer');
    const canvas = this.bitmapCanvas ? null : this.canvas.transferControlToOffscreen();
    this.post('init', { canvas, core: loadedCore() ?? coreUrl(), upscaler: game.upscaler }, canvas ? [canvas] : []);
    if (!game.silent) void this.listen();
    this.openGame();
    document.addEventListener('visibilitychange', this.tellVisibility);
    if (document.hidden) this.tellVisibility();
    this.watchWorker();
  }

  private openGame() {
    const { game } = this;
    const attrs = phoneAttributes(game);
    this.messagesBehindOpen = [];
    void grantedAbilities(game).then((abilities) => {
      const messages = this.messagesBehindOpen ?? [];
      this.messagesBehindOpen = null;
      this.post('open', {
        jar: game.jar,
        save: game.save,
        attrs,
        width: game.width,
        height: game.height,
        maker: game.maker,
        frameMs: game.frameMs,
        mayUseFullCpu: game.mayUseFullCpu,
        notifiesWhenHidden: game.notifiesWhenHidden,
        moment: game.moment,
        opening: game.opening,
        timeZoneOffset: -new Date().getTimezoneOffset() * 60000,
        abilities,
        turn: this.turn,
        filesFolder: game.filesFolder,
        runsInBackground: game.runsInBackground,
      });
      for (const [message, transfer] of messages) this.worker.postMessage(message, transfer);
    });
  }

  private createKeyPresser() {
    const { game } = this;
    const meaningWhenPressed = new Map<PhoneKey, PhoneKey>();
    return new KeyPresser((name, down) => {
      if (down) {
        this.speaker?.resume();
        meaningWhenPressed.set(name, this.turnsKeys ? toPhoneKey(this.turn, name, this.info.isActive) : name);
      }
      const key = meaningWhenPressed.get(name) ?? name;
      this.post('key', { code: KEY_CODES[(game.arrowsAsDigits && ARROW_DIGITS[key]) || key], down });
      this.emit('press', { name, down });
    });
  }

  private createCanvas() {
    const canvas = document.createElement('canvas');
    canvas.tabIndex = -1;
    try {
      this.canvasSize.observe(canvas, { box: 'device-pixel-content-box' });
    } catch {
      this.canvasSize.observe(canvas);
    }
    this.sendTouches(canvas);
    return canvas;
  }

  private resizePicture({ devicePixelContentBoxSize, contentRect }: ResizeObserverEntry) {
    const box = devicePixelContentBoxSize?.[0];
    const width = box ? box.inlineSize : Math.round(contentRect.width * devicePixelRatio);
    const height = box ? box.blockSize : Math.round(contentRect.height * devicePixelRatio);
    if (width && height) this.post('resize', { width, height });
  }

  private sendTouches(canvas: HTMLCanvasElement) {
    let isDown = false;
    const send = (e: PointerEvent, what: number) => {
      const [x, y] = toPhonePosition(this.turn, ...positionWithin(e, canvas));
      this.post('pointer', { x: x * this.width, y: y * this.height, what });
    };
    const release = (e: PointerEvent) => {
      if (!isDown) return;
      isDown = false;
      send(e, POINTER_UP);
    };
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      isDown = true;
      canvas.setPointerCapture(e.pointerId);
      send(e, POINTER_DOWN);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (isDown) send(e, POINTER_DRAG);
    });
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
  }

  private fail(errorKind: ErrorKind, fault: string = errorKind) {
    if (this.hasFailed) return;
    this.hasFailed = true;
    this.stopWaiting();
    this.emit('state', { fault, errorKind });
  }

  private watchWorker() {
    let isWaiting = false;
    this.responseCheck = setInterval(() => {
      if (document.hidden || this.hasFailed) return;
      const mostChecks = this.isOpened ? PLAYING_TIMEOUT_CHECKS : OPENING_TIMEOUT_CHECKS;
      if (isWaiting && ++this.unansweredChecks >= mostChecks) {
        this.worker.terminate();
        this.fail('not-responding');
      }
      if (!isWaiting) {
        isWaiting = true;
        void this.request('ping', 1e9).then(() => {
          isWaiting = false;
          this.unansweredChecks = 0;
        });
      }
    }, CHECK_INTERVAL_MS);
  }

  private stopWaiting() {
    clearInterval(this.responseCheck);
    for (const requests of Object.values(this.pendingRequests)) {
      for (const resolve of requests.values()) resolve(undefined);
      requests.clear();
    }
  }

  post<K extends keyof WorkerMessages>(type: K, content: WorkerMessages[K], transfer: Transferable[] = []): void {
    const message = { type, ...content };
    if (this.messagesBehindOpen) this.messagesBehindOpen.push([message, transfer]);
    else this.worker.postMessage(message, transfer);
  }

  request<K extends keyof WorkerAnswers>(
    type: K,
    timeoutMs = REQUEST_TIMEOUT_MS,
  ): Promise<WorkerAnswers[K] | undefined> {
    if (this.hasFailed || this.isClosed) return Promise.resolve(undefined);
    const isWorkerSilent = this.unansweredChecks > CHECKS_UNTIL_SILENT;
    const limit = isWorkerSilent ? Math.min(timeoutMs, SILENT_WORKER_TIMEOUT_MS) : timeoutMs;
    const id = ++this.lastRequestId;
    return new Promise((resolve) => {
      const requests = this.pendingRequests[type];
      const timeout = setTimeout(() => {
        requests.delete(id);
        resolve(undefined);
      }, limit);
      requests.set(id, (answer) => {
        clearTimeout(timeout);
        resolve(answer);
      });
      this.post(type, { id });
    });
  }

  private resolveRequest<K extends keyof WorkerAnswers>({ to, id, value }: WorkerAnswer<K>) {
    const requests = this.pendingRequests[to];
    requests.get(id)?.(value);
    requests.delete(id);
  }

  private receive(message: Message<PageMessages> | WorkerAnswer) {
    switch (message.type) {
      case 'answer':
        this.resolveRequest(message);
        return;
      case 'decodeSound':
        void this.decodeSound(message);
        return;
      case 'showPicture':
        this.showPicture(message.picture);
        return;
      case 'soundNeeded':
        this.speaker?.leaveIdle();
        return;
      case 'hostRequest':
        this.serveCameraRequest(message.request);
        return;
      case 'state':
        Object.assign(this.info, message);
        this.emit('state', message);
        return;
      case 'letterTyping':
        Object.assign(this.info, message);
        this.emit('letterTyping', message);
        return;
      case 'stats':
        Object.assign(this.info, message);
        this.emit('stats', message);
        return;
      case 'upscaler':
        Object.assign(this.info, message);
        this.emit('upscaler', message);
        return;
      case 'opened':
        this.width = message.width;
        this.height = message.height;
        this.isOpened = true;
        this.emit('opened', message);
        return;
      case 'firstPicture':
        this.hasPicture = true;
        this.emit('firstPicture', message);
        return;
      case 'phoneScreen': {
        const { screen } = message;
        this.showsPhoneScreen = !!screen && (screen.kind !== 'canvas' || screen.menu != null);
        this.hasPicture = true;
        this.emit('phoneScreen', message);
        return;
      }
      case 'opening':
        this.emit('opening', message);
        return;
      case 'detailedPicture':
        this.emit('detailedPicture', message);
        return;
      case 'takenOver':
        this.emit('takenOver', message);
        return;
      case 'save':
        this.emit('save', message);
        return;
      case 'vibrate':
        this.emit('vibrate', message);
        return;
      case 'openUrl':
        this.emit('openUrl', message);
        return;
      case 'ready':
        this.emit('ready', message);
    }
  }

  private serveCameraRequest(request: HostRequest) {
    this.camera ??= new Camera();
    void this.camera
      .serve(request)
      .catch((): HostReply => [-1])
      .then(([status, data]) => {
        const { id } = request;
        if (id) this.post('hostReply', { id, status, data }, data ? [data.buffer] : []);
      });
  }

  private showPicture(picture: ImageBitmap) {
    const { canvas } = this;
    if (canvas.width !== picture.width || canvas.height !== picture.height) {
      canvas.width = picture.width;
      canvas.height = picture.height;
    }
    this.bitmapCanvas?.transferFromImageBitmap(picture);
    this.post('pictureShown', {});
  }

  private async decodeSound({ track, data }: PageMessages['decodeSound']) {
    const sound = await decodeSound(data);
    this.post('decodedSound', { track, ...sound }, [sound.samples.buffer]);
  }

  async listen(): Promise<void> {
    if (this.speaker || this.isClosed) return;
    this.speaker = new Speaker(this.volume, (state) => this.post('setSpeaker', state));
    const output = await this.speaker.open();
    if (output) this.post('setSpeaker', output, [output.port]);
  }

  setVolume(volume: number): void {
    this.volume = volume;
    this.speaker?.setVolume(volume);
  }

  get shownSize(): Pair {
    return turnedSize(this.turn, this.width, this.height);
  }

  get turnsKeys(): boolean {
    return !!this.turn && !this.keepsKeysUpright && !this.showsPhoneScreen;
  }

  setTurn(turn: Turn, keepsKeysUpright?: boolean): void {
    this.keyPresser.releaseAll();
    this.keepsKeysUpright = !!keepsKeysUpright;
    if (turn !== this.turn) {
      this.turn = turn;
      this.post('setTurn', { turn });
    }
  }

  setPicture(options: PictureOptions): void {
    this.post('setPicture', options);
  }

  configure(options: RunOptions): void {
    this.post('configure', options);
  }

  press(name: PhoneKey, source: string, down: boolean): void {
    if (!this.isPaused || !down) this.keyPresser.set(name, source, down);
  }

  typeCharacter(character: string): void {
    if (character !== '\b') {
      this.post('key', { code: character.codePointAt(0) ?? 0, down: CHARACTER_TYPED });
      return;
    }
    this.post('key', { code: BACKSPACE_CODE, down: true });
    this.post('key', { code: BACKSPACE_CODE, down: false });
  }

  typeLetter(character: string): void {
    this.post('typeLetter', { character });
  }

  actOnPhoneScreen(action: PhoneScreenAction): void {
    if (!this.isPaused) this.post('phoneScreenAction', action);
  }

  pause(on: boolean): void {
    if (this.isPaused === on) return;
    this.isPaused = on;
    if (on) this.keyPresser.releaseAll();
    this.post('pause', { on });
    this.emit('pause', { on });
  }

  async close(): Promise<void> {
    this.speaker?.close();
    this.emit('close', undefined);
    document.removeEventListener('visibilitychange', this.tellVisibility);
    this.canvasSize.disconnect();
    this.keyPresser.releaseAll();
    this.camera?.close();
    await this.request('close', CLOSE_TIMEOUT_MS);
    this.isClosed = true;
    this.stopWaiting();
    this.worker.terminate();
    this.canvas.remove();
  }
}

export function screenshotToCanvas({ pixels, width, height }: Screenshot): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const image = new ImageData(width, height);
  copyBgraAsRgba(pixels, image.data);
  canvas.getContext('2d')?.putImageData(image, 0, 0);
  return canvas;
}
