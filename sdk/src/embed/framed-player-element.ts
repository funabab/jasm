import { isBoolean, isNumber, isString } from '../../../web/src/shared/guards.ts';
import { optionsFromAttributes, PLAYER_ATTRIBUTES } from '../attribute-options.ts';
import { browserStorage } from '../browser-storage.ts';
import { JasmError } from '../player/jasm-error.ts';
import { downloadJar } from '../player/jar-source.ts';
import type { JarFile, JasmPlayerElement, JasmStorage, PhoneKey, PlayerSettings } from '../types.ts';
import { Line, readError } from './line.ts';
import type { Answers } from './line.ts';
import type { Look } from './look.ts';

const PUBLISHED_AT = 'https://jasmplayer.devfunsho.me/embed/v1/embed.js';
const RIGHTS = 'autoplay; fullscreen; gamepad; screen-wake-lock';
const FIRST_HEIGHT = 400;
const READY_TIMEOUT_MS = 30_000;
const HIGHEST_LAYER = '2147483647';
const script = document.currentScript;
const frameAddress = new URL(
  './?by-script',
  script instanceof HTMLScriptElement && script.src ? script.src : PUBLISHED_AT,
);

export class FramedPlayerElement extends HTMLElement implements JasmPlayerElement {
  static readonly observedAttributes = [...PLAYER_ATTRIBUTES, 'stylesheet'];
  private frame: HTMLIFrameElement | null = null;
  private line: Line | null = null;
  private isReady: Promise<void> = Promise.resolve();
  private file: JarFile | null = null;
  private ownStorage: JasmStorage | null = null;
  private lastHeight = FIRST_HEIGHT;

  get storage(): JasmStorage | null {
    if (this.ownStorage) return this.ownStorage;
    return this.hasAttribute('saves') ? browserStorage() : null;
  }

  set storage(storage: JasmStorage | null) {
    this.ownStorage = storage;
    this.reload();
  }

  connectedCallback(): void {
    if (this.frame) return;
    if (getComputedStyle(this).display === 'inline') this.style.display = 'block';
    this.addFrame();
  }

  disconnectedCallback(): void {
    this.removeFrame();
  }

  attributeChangedCallback(name: string, before: string | null, after: string | null): void {
    if (!this.line || before === after) return;
    if (name === 'jar' || name === 'saves' || name === 'stylesheet') this.reload();
    else this.line.tell('update', this.options);
  }

  open(jar: JarFile | string, { title }: { title?: string } = {}): Promise<void> {
    this.file = isString(jar) ? null : jar;
    if (isString(jar) && this.getAttribute('jar') !== jar) this.setAttribute('jar', jar);
    return this.tell('open', { ...this.options, title });
  }
  play = (): Promise<void> => this.tell('play');
  pause = (): Promise<void> => this.tell('pause');
  restart = (): Promise<void> => this.tell('restart');
  changeSettings = (settings: Partial<PlayerSettings>): Promise<void> => this.tell('changeSettings', settings);
  press = (key: PhoneKey, ms?: number): Promise<void> => this.tell('press', key, ms);
  hold = (key: PhoneKey): Promise<void> => this.tell('hold', key);
  release = (key: PhoneKey): Promise<void> => this.tell('release', key);

  async screenshot(): Promise<Blob> {
    const picture = await this.call('screenshot');
    if (picture instanceof Blob) return picture;
    throw new JasmError('not-running', 'The frame sent no picture.');
  }

  private async tell(name: string, ...values: unknown[]): Promise<void> {
    await this.call(name, ...values);
  }

  private async call(name: string, ...values: unknown[]): Promise<unknown> {
    await this.isReady;
    if (!this.line) throw new JasmError('wrong-use', 'The element <jasm-player> is not on the page.');
    return this.line.ask(name, ...values);
  }

  private get options() {
    const { jar: _jar, allow: _allow, poster, ...options } = optionsFromAttributes(this);
    return { ...options, poster: poster && new URL(poster, document.baseURI).href };
  }

  private reload() {
    if (!this.frame) return;
    this.removeFrame();
    this.addFrame();
  }

  private addFrame() {
    const frame = document.createElement('iframe');
    frame.allow = RIGHTS;
    frame.title = this.getAttribute('game-title') ?? 'Game';
    frame.src = frameAddress.href;
    const { colorScheme } = getComputedStyle(this);
    Object.assign(frame.style, { display: 'block', width: '100%', border: '0', colorScheme });
    this.frame = frame;
    this.showHeight();
    this.isReady = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        const error = new JasmError('files-missing', `${frame.src} did not answer.`);
        if (this.frame === frame) this.dispatchEvent(new CustomEvent('jasm-error', { detail: error }));
        reject(error);
      }, READY_TIMEOUT_MS);
      const tellReady = () => {
        clearTimeout(timeout);
        resolve();
      };
      frame.onload = () => void this.connect(frame, tellReady);
    });
    this.isReady.catch((e: unknown) => console.error('jasm-player:', e));
    this.append(frame);
  }

  private removeFrame() {
    this.line?.close();
    this.frame?.remove();
    this.line = this.frame = null;
  }

  private async connect(frame: HTMLIFrameElement, tellReady: () => void) {
    const look = await this.readLook();
    if (this.frame !== frame) return;
    this.line?.close();
    const { port1, port2 } = new MessageChannel();
    this.line = new Line(port1);
    this.line.answerWith({ ...this.answers(), ready: tellReady });
    const { options, storage } = this;
    const hasGame = !!this.file || this.hasAttribute('jar');
    const message = { jasm: 'open', options, look, hasGame, saves: !!storage };
    frame.contentWindow?.postMessage(message, frameAddress.origin, [port2]);
  }

  private answers(): Answers {
    const { storage } = this;
    return {
      jar: () => this.readGame(),
      load: (key) => storage?.load(String(key)),
      save: async (key, value) => {
        if (value instanceof Uint8Array) await storage?.save(String(key), value);
      },
      remove: async (key) => {
        await storage?.remove(String(key));
      },
      list: (prefix) => storage?.list(String(prefix)),
      event: (name, detail) => this.dispatchEvent(new CustomEvent(`jasm-${String(name)}`, { detail })),
      failure: (error) => this.dispatchEvent(new CustomEvent('jasm-error', { detail: readError(error) })),
      height: (height) => {
        if (isNumber(height)) this.lastHeight = height;
        this.showHeight();
      },
      cover: (isOn) => {
        if (isBoolean(isOn)) this.coverPage(isOn);
      },
    };
  }

  private showHeight() {
    if (!this.frame) return;
    this.frame.style.height = this.getAttribute('layout') === 'fill' ? '100%' : `${this.lastHeight}px`;
  }

  private coverPage(isOn: boolean) {
    if (!this.frame) return;
    Object.assign(this.frame.style, {
      position: isOn ? 'fixed' : '',
      inset: isOn ? '0' : '',
      zIndex: isOn ? HIGHEST_LAYER : '',
    });
    if (isOn) this.frame.style.height = '100dvh';
    else this.showHeight();
  }

  private async readGame(): Promise<ArrayBuffer> {
    const { file } = this;
    if (file instanceof ArrayBuffer) return file;
    if (file) return new Response(file instanceof Uint8Array ? new Uint8Array(file) : file).arrayBuffer();
    const address = new URL(this.getAttribute('jar') ?? '', document.baseURI);
    if (address.origin !== location.origin)
      throw new JasmError(
        'wrong-use',
        `<jasm-player> in a frame plays only games of its own website: ${address.href} is not on ${location.origin}`,
      );
    const onProgress = (share: number) => this.line?.tell('progress', share);
    return downloadJar(address, { onProgress }, { redirect: 'error' });
  }

  private async readLook(): Promise<Look> {
    const { color, colorScheme, fontFamily } = getComputedStyle(this);
    const stylesheet = this.getAttribute('stylesheet');
    const scheme = colorScheme === 'normal' ? 'light' : colorScheme;
    const look = { color, font: fontFamily, scheme };
    if (!stylesheet) return look;
    try {
      const answer = await fetch(new URL(stylesheet, document.baseURI));
      if (!answer.ok) throw new Error(`it answered ${answer.status}`);
      return { ...look, css: await answer.text() };
    } catch (e) {
      console.error(`jasm-player: the stylesheet ${stylesheet} did not come:`, e);
      return look;
    }
  }
}

if (!customElements.get('jasm-player')) customElements.define('jasm-player', FramedPlayerElement);
