// One running game: a worker, a canvas, sound and keys.
import { CODE, Presser } from './keys.ts';
import { Camera, hasCamera } from './camera.ts';
import { loaded } from '../machine/machine.ts';
import type { Bytes } from '../machine/machine.ts';
import type { Deed } from './phone-screen-state.ts';
import type { Key } from './keys.ts';
import { localeOf } from '../machine/locale.ts';
import type { Look } from '../picture/upscaler-options.ts';
import type {
  Answer,
  Answers,
  Drawing,
  GameNews,
  Message,
  Moment,
  Reply,
  Shot,
  ToGame,
  ToPage,
  Tuning,
} from '../messages.ts';
import type { Opening } from '../discovery/game-opening.ts';
import { Teller } from '../../shared/events.ts';
import type { Kind } from '../../shared/errors.ts';
import { within } from '../../shared/pointer.ts';
import { keyed, shape, spot } from './rotation.ts';
import type { Pair, Turn } from './rotation.ts';
import { CORE } from '../machine/module.ts';

const DIGIT: Partial<Record<Key, Key>> = { up: '2', down: '8', left: '4', right: '6', fire: '5' };
// The file the speaker needs; written out so that a bundler finds it.
const SPEAKER = new URL('../audio/audio-worklet.js', import.meta.url).href;
const HUNG = 12;
const OPENS = 40; // seconds without a sign of life: while it plays, and while it opens, which takes a slow phone a while
const players = new Set<Player>(); // every game on the page, to tell them when the speaker goes and comes
// Safari takes each piece of sound from the game's worker to the speaker by way of the page. While the
// page is busy none arrives, and opening the settings alone keeps it busy for 70 ms, so the speaker
// holds 120 ms there. Other browsers hand it over directly. Only WebKit knows a GestureEvent.
const SAFARI = 'GestureEvent' in window;
const LEAST = SAFARI ? 5300 : 2600;
// It also loses what a worker drew on a canvas of the page as soon as something beside it changes:
// Pause left the screen black, and so did a key now and then, until the game drew again (17.5). So
// there the worker draws on a canvas of its own and hands each finished picture to the page.
let audio: Audio | null = null; // one context for the page: browsers cap them, and it must start from a key or click
interface Audio {
  /** Null where there is no way to make sound. */
  out: { ctx: AudioContext; gain: GainNode; node: Promise<AudioWorkletNode> } | null;
  /** Switched off for want of anything to play, and when it came on again last. */
  idle: boolean;
  since: number;
  /** Whether the browser has let the page be heard. */
  free: boolean;
  wake(): void;
  loud(): void;
}

// A computer may have no way to make sound, or no more of it to give. Games then play without.
const MUTE: Audio = { out: null, idle: false, since: 0, free: true, wake() {}, loud() {} };
function speaker(): Audio {
  let ctx: AudioContext;
  try {
    ctx = new AudioContext({ sampleRate: 44100, latencyHint: 'interactive' });
    if (!ctx.audioWorklet) throw new Error('no worklet');
  } catch (e) {
    console.warn('No sound:', e);
    return MUTE;
  }
  const gain = ctx.createGain();
  gain.connect(ctx.destination);
  // Sound that is on costs a phone a fifth of a processor, heard or not. So it goes off when
  // nothing has played for a while, and a game that has something to play again says so.
  const rest = () => {
    a.idle = true;
    ctx.suspend().catch(() => {});
    for (const p of players) p.post('sound', { idle: true });
  };
  const node = ctx.audioWorklet.addModule(SPEAKER).then(() => {
    const n = new AudioWorkletNode(ctx, 'speaker', { outputChannelCount: [2], processorOptions: { least: LEAST } });
    n.connect(gain);
    n.port.onmessage = rest;
    return n;
  });
  node.catch((e: unknown) => console.warn('No sound:', e));
  // A phone takes the speaker away for a call, an alarm or another app (Safari says
  // `interrupted`); it comes back on the next touch, or by itself on returning to the page.
  const wake = () => {
    if (ctx.state !== 'running' && !a.idle && !document.hidden) ctx.resume().catch(() => {});
  };
  const a: Audio = {
    out: { ctx, gain, node },
    idle: false,
    since: 0,
    free: false,
    wake,
    loud() {
      if (!a.idle) return;
      a.idle = false;
      a.since = performance.now();
      ctx.resume().catch(() => {});
    },
  };
  // A page may make no sound before its visitor has done something on it, and a game taken up where it was
  // left plays on by itself. It is played silently until then, and its sound joins in where it is. Browsers
  // differ in what counts, a controller's button for one, so it is also looked at whether anything has.
  for (const e of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) addEventListener(e, wake, true);
  const look = setInterval(() => {
    if (ctx.state === 'running') {
      clearInterval(look);
      return;
    }
    if (navigator.userActivation?.hasBeenActive) wake();
  }, 250);
  document.addEventListener('visibilitychange', wake);
  // While nothing plays, games stop sending sound; what was queued before is old by then.
  ctx.addEventListener('statechange', () => {
    const on = ctx.state === 'running';
    if (on) a.free = true;
    for (const f of hears) f();
    if (a.idle) return;
    if (on && performance.now() - a.since > 500)
      node.then(
        (n) => n.port.postMessage('flush'),
        () => {},
      );
    for (const p of players) p.post('sound', { on });
  });
  return a;
}
export function sound(): Audio {
  audio ??= speaker();
  audio.wake();
  return audio;
}
/** Whether the browser still keeps the page silent, and who wants to know when that changes. */
export const hushed = (): boolean => !!audio?.out && !audio.free && audio.out.ctx.state !== 'running';
const hears = new Set<() => void>();
export const heard = (f: () => void): void => void hears.add(f);
export function volume(v: number): void {
  const { out } = sound();
  out?.gain.gain.setTargetAtTime(v * v, out.ctx.currentTime, 0.02);
}

/** What a Player tells: what the worker says of the game, and what is done with it here. */
export interface PlayerNews extends GameNews {
  press: { name: Key; down: boolean };
  pause: { on: boolean };
  close: undefined;
}
/** What is known of a game that runs, from the last of each kind of news. */
export type Info = Partial<
  GameNews['state'] & GameNews['letters'] & GameNews['stats'] & Pick<GameNews['drawn'], 'why'>
>;
/** A game to be played; `Player` says what the fields mean. */
export interface Play {
  jar: ArrayBuffer;
  width: number;
  height: number;
  attrs?: string;
  save?: Bytes;
  state?: Moment;
  opening?: Opening;
  digits?: boolean;
  /** Properties of the phone, and the language it is in; the browser's if none is given. */
  props?: Record<string, string>;
  language?: string;
  maker?: number;
  frameMs?: number;
  look?: Look;
  turn?: Turn;
  still?: boolean;
  screens?: boolean;
  can?: number;
  files?: string;
  aside?: boolean;
  silent?: boolean;
  background?: boolean;
  swift?: boolean;
}
type Asks = { [K in keyof Answers]: Map<number, (v?: Answers[K]) => void> };

export class Player extends Teller<PlayerNews> {
  readonly game: Play;
  width: number;
  height: number;
  turn: Turn;
  paused = false;
  /** What the game said of itself last. */
  info: Info = {};
  canvas: HTMLCanvasElement;
  /** Set by the page: it shows the game itself now; there is something to look at; the game is over. */
  drawn = false;
  lively = false;
  over = false;
  private still: boolean;
  private readonly fit: ResizeObserver;
  private readonly asks: Asks = {
    snapshot: new Map(),
    shot: new Map(),
    ping: new Map(),
    log: new Map(),
    close: new Map(),
  };
  private n = 0;
  readonly presser: Presser;
  private readonly worker: Worker;
  /** In Safari: where finished pictures are put. */
  private glass: ImageBitmapRenderingContext | null = null;
  /** What is said before the game is opened waits here. */
  private held: [object, Transferable[]][] | null = null;
  private camera: Camera | null = null;
  private pulse: ReturnType<typeof setInterval> | undefined;
  /** Seconds without an answer, whether the game was opened, and whether there is something of it to be seen. */
  private missed = 0;
  private up = false;
  begun = false;
  /** One of the phone's own screens is there. */
  private faced = false;
  private failed = false;
  private shut = false;
  private readonly sight = () => this.post('hide', { on: document.hidden });
  /**
   * `can` limits what the game may ask of the browser, as bits: 4 files of its own, 8 the camera;
   * left out, it may have whatever the browser has, but nothing while its `opening` runs. `files` names the folder its files are kept
   * in, which games share when they name none. `background` keeps it running while the page is
   * out of sight; `tune({ background })` changes that later. `swift` lets a game use nearly all
   * of a processor, which costs battery; without it a tenth is the limit.
   * `opening` is the way into play (opening.ts), run through out of sight before the first
   * picture: `opening` events tell how far it is. With `again` and `span` it goes on to show the
   * game off until somebody presses a key, which is a `taken` event. `digits` turns the arrows
   * and fire into 2 4 6 8 and 5, for games that know nothing else. With `screens` the phone's own
   * screens come as `screen` events for a Screens (screens.ts) to show; without it the core draws them.
   * `turn` is how a game drawn sideways is turned to stand upright (turn.ts), and its keys and touches with
   * it; with `still` the keys stay as they are. `bend` changes both later.
   */
  constructor(holder: Element, game: Play) {
    super();
    this.game = game;
    this.width = game.width;
    this.height = game.height;
    this.turn = game.turn ?? '';
    this.still = !!game.still;
    this.fit = new ResizeObserver(([e]) => {
      if (!e) return;
      const box = e.devicePixelContentBoxSize?.[0];
      const r = devicePixelRatio;
      const w = box ? box.inlineSize : Math.round(e.contentRect.width * r);
      const h = box ? box.blockSize : Math.round(e.contentRect.height * r);
      if (w && h) this.post('size', { w, h });
    });
    const canvas = (this.canvas = this.surface());
    holder.replaceChildren(canvas);
    // What a key was when it went down it is when it comes up, whatever has changed since.
    const sent = new Map<Key, Key>();
    this.presser = new Presser((name, down) => {
      if (down) {
        if (!game.silent) audio?.wake();
        sent.set(name, this.keysTurn ? keyed(this.turn, name, this.info.on) : name);
      }
      const key = sent.get(name) ?? name;
      this.post('key', { code: CODE[(game.digits && DIGIT[key]) || key], down });
      this.tell('press', { name, down });
    });
    this.worker = new Worker(new URL('../workers/player-worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }: MessageEvent<Message<ToPage> | Answer>) => this.hear(data);
    // Without a message its script did not come.
    this.worker.onerror = (e) => {
      e.preventDefault?.();
      this.fail(e.message ? 'crash' : 'part', e.message || 'worker.ts did not come');
    };
    // Drawing happens in the worker. Browsers without that (before Safari 16.4) cannot run the emulator either.
    if (!canvas.transferControlToOffscreen) {
      setTimeout(() => this.fail('old'));
      return;
    }
    if (SAFARI) this.glass = canvas.getContext('bitmaprenderer');
    const off = this.glass ? null : canvas.transferControlToOffscreen();
    this.post('init', { canvas: off, core: loaded() ?? CORE, look: game.look }, off ? [off] : []);
    if (!game.silent) void this.listen();
    // System properties the game may ask for. Its language is the browser's unless told otherwise,
    // as J2ME-Loader gives it the phone's.
    const props = {
      'microedition.locale': game.opening ? 'en-US' : localeOf(game.jar, game.language ?? navigator.language),
      ...game.props,
    };
    const attrs =
      (game.attrs ? game.attrs.replace(/\s*$/, '\n') : '') +
      Object.entries(props)
        .map(([k, v]) => `@${k}: ${v.replace(/[\r\n]+/g, ' ')}\n`)
        .join('');
    // Whether there is a camera takes the browser a moment to say, and the game has to know
    // from its first instruction. What is posted meanwhile waits behind `open`.
    this.held = [];
    void this.able(game).then((can) => {
      const held = this.held ?? [];
      this.held = null;
      this.post('open', {
        jar: game.jar,
        save: game.save,
        attrs,
        width: game.width,
        height: game.height,
        maker: game.maker,
        frameMs: game.frameMs,
        swift: game.swift,
        aside: game.aside,
        state: game.state,
        opening: game.opening,
        zone: -new Date().getTimezoneOffset() * 60000,
        can,
        turn: this.turn,
        files: game.files,
        background: game.background,
      });
      for (const [m, move] of held) this.worker.postMessage(m, move);
    });
    // Out of sight a game stands still: no work, and what it saved is written out first.
    document.addEventListener('visibilitychange', this.sight);
    if (document.hidden) this.sight();
    players.add(this);
    this.watch();
  }
  /** It is over, and nothing of the worker is waited for any more. */
  private fail(kind: Kind, fault: string = kind) {
    if (this.failed) return;
    this.failed = true;
    this.drop();
    this.tell('state', { fault, kind });
  }
  /** Asks the worker every second whether it is there. A game that goes round in circles for good would otherwise stand on the page as if it played. The seconds are counted, not measured: a computer that slept proves nothing. */
  private watch() {
    let asked = false;
    this.pulse = setInterval(() => {
      if (document.hidden || this.failed) return;
      if (asked && ++this.missed >= (this.up ? HUNG : OPENS)) {
        this.worker.terminate();
        this.fail('hung');
      }
      if (!asked) {
        asked = true;
        void this.ask('ping', 1e9).then(() => {
          asked = false;
          this.missed = 0;
        });
      }
    }, 1000);
  }
  /** Nobody answers any more: those who wait get nothing. */
  private drop() {
    clearInterval(this.pulse);
    for (const all of Object.values(this.asks)) {
      for (const ok of all.values()) ok(undefined);
      all.clear();
    }
  }
  /** A canvas for the game, watched for its size and for touches. */
  private surface() {
    const c = document.createElement('canvas');
    c.tabIndex = -1;
    try {
      this.fit.observe(c, { box: 'device-pixel-content-box' });
    } catch {
      this.fit.observe(c);
    }
    this.touch(c);
    return c;
  }
  post<K extends keyof ToGame>(t: K, o: ToGame[K], move: Transferable[] = []): void {
    const m = { t, ...o };
    if (this.held) this.held.push([m, move]);
    else this.worker.postMessage(m, move);
  }
  /** Lets a game that was started `silent` be heard from now on. */
  async listen(): Promise<void> {
    const a = sound();
    const n = await a.out?.node.catch(() => null);
    if (!a.out || !n) return;
    const ch = new MessageChannel();
    n.port.postMessage('flush');
    n.port.postMessage({ port: ch.port1 }, [ch.port1]);
    const on = a.out.ctx.state === 'running' || a.idle;
    this.post('sound', { port: ch.port2, on, idle: a.idle }, [ch.port2]);
  }
  /** What the worker answers; undefined when it cannot, or not within `ms`. */
  ask<K extends keyof Answers>(t: K, ms = 10000): Promise<Answers[K] | undefined> {
    if (this.failed || this.shut) return Promise.resolve(undefined);
    if (this.missed > 2) ms = Math.min(ms, 500); // it has been silent for a while: whoever leaves is not kept waiting
    const id = ++this.n;
    return new Promise((ok) => {
      const all = this.asks[t];
      const late = setTimeout(() => {
        all.delete(id);
        ok(undefined);
      }, ms);
      all.set(id, (v) => {
        clearTimeout(late);
        ok(v);
      });
      this.post(t, { id });
    });
  }
  private answered<K extends keyof Answers>(m: Answer<K>) {
    const all = this.asks[m.to];
    all.get(m.id)?.(m.value);
    all.delete(m.id);
  }
  private hear(m: Message<ToPage> | Answer) {
    switch (m.t) {
      case 'answer':
        this.answered(m);
        return;
      case 'decode':
        void this.decode(m);
        return;
      case 'put':
        this.put(m.picture);
        return;
      case 'loud':
        audio?.loud();
        return;
      case 'ask': {
        // The game asks for the camera, which only the page has.
        const { q, of } = m;
        this.camera ??= new Camera();
        void this.camera
          .serve(q)
          .catch((): Reply => [-1])
          .then(([status, data]) => {
            if (q.id) this.post('told', { id: q.id, of, status, data }, data ? [data.buffer] : []);
          });
        return;
      }
      case 'state':
        Object.assign(this.info, m);
        this.tell('state', m);
        return;
      case 'letters':
        Object.assign(this.info, m);
        this.tell('letters', m);
        return;
      case 'stats':
        Object.assign(this.info, m);
        this.tell('stats', m);
        return;
      case 'drawn':
        Object.assign(this.info, m);
        this.tell('drawn', m);
        return;
      case 'opened':
        this.width = m.width;
        this.height = m.height;
        this.up = true;
        this.tell('opened', m);
        return;
      case 'begun':
        this.begun = true; // there is something of the game to be seen
        this.tell('begun', m);
        return;
      case 'screen':
        // The phone's own screens stand upright whichever way the game is drawn, so their keys do too.
        this.faced = !!m.face && (m.face.kind !== 'canvas' || m.face.menu != null);
        this.begun = true;
        this.tell('screen', m);
        return;
      case 'opening':
        this.tell('opening', m);
        return;
      case 'lively':
        this.tell('lively', m);
        return;
      case 'taken':
        this.tell('taken', m);
        return;
      case 'save':
        this.tell('save', m);
        return;
      case 'buzz':
        this.tell('buzz', m);
        return;
      case 'url':
        this.tell('url', m);
        return;
      case 'ready':
        this.tell('ready', m);
    }
  }
  /** Shows a picture the worker finished, where it cannot do so itself. */
  private put(drawn: ImageBitmap) {
    const c = this.canvas;
    if (c.width !== drawn.width || c.height !== drawn.height) {
      c.width = drawn.width;
      c.height = drawn.height;
    }
    this.glass?.transferFromImageBitmap(drawn);
    this.post('got', {});
  }
  /** MP3, AAC and the like: the browser has decoders for them. */
  private async decode({ track, data }: ToPage['decode']) {
    let samples = new Int16Array(0);
    let channels = 1;
    let rate = 44100;
    try {
      const b = await sound().out?.ctx.decodeAudioData(data.buffer);
      if (!b) throw new Error('no sound');
      channels = Math.min(b.numberOfChannels, 2);
      rate = b.sampleRate;
      const ch = Array.from({ length: channels }, (_, i) => b.getChannelData(i));
      samples = new Int16Array(b.length * channels);
      for (let i = 0; i < b.length; i++)
        for (let c = 0; c < channels; c++)
          samples[i * channels + c] = Math.max(-1, Math.min(1, ch[c]?.[i] ?? 0)) * 32767;
    } catch {
      /* silence: AMR and others no browser plays */
    }
    this.post('fill', { track, samples, channels, rate }, [samples.buffer]);
  }
  /** The size of the picture as it is shown. */
  get shape(): Pair {
    return shape(this.turn, this.width, this.height);
  }
  /** Whether the keys are turned with the picture now. */
  get keysTurn(): boolean {
    return !!this.turn && !this.still && !this.faced;
  }
  bend(turn: Turn, still?: boolean): void {
    this.presser.clear();
    this.still = !!still;
    if (turn !== this.turn) {
      this.turn = turn;
      this.post('bend', { turn });
    }
  }
  press(name: Key, by: string, down: boolean): void {
    if (!this.paused || !down) this.presser.set(name, by, down);
  }
  /** Typed characters, for text fields. */
  type(ch: string): void {
    if (ch !== '\b') {
      this.post('key', { code: ch.codePointAt(0) ?? 0, down: 2 });
      return;
    }
    this.post('key', { code: -8, down: true });
    this.post('key', { code: -8, down: false });
  }
  /** A character, or '\b', for a game that has letters on its number keys: a `letters` event says whether it has, `able`, and takes them now, `on`. */
  letter(ch: string): void {
    this.post('letter', { ch });
  }
  /** What the player did on one of the phone's own screens, from Screens. */
  act(o: Deed): void {
    if (!this.paused) this.post('act', o);
  }
  private touch(c: HTMLCanvasElement) {
    const at = (e: PointerEvent) => {
      const [x, y] = spot(this.turn, ...within(e, c));
      return { x: x * this.width, y: y * this.height };
    };
    let down = false;
    c.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      down = true;
      c.setPointerCapture(e.pointerId);
      this.post('pointer', { ...at(e), what: 0 });
    });
    c.addEventListener('pointermove', (e) => {
      if (down) this.post('pointer', { ...at(e), what: 2 });
    });
    const up = (e: PointerEvent) => {
      if (down) {
        down = false;
        this.post('pointer', { ...at(e), what: 1 });
      }
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
  }
  /** `look` is how to draw the game large (looks.ts), `split` how much of it, from the left, to leave as
   *  it is. A `drawn` event tells what came of it: `using`, and `why` if that is another look, `slow`
   *  or `cannot`. */
  look(o: Drawing): void {
    this.post('look', { look: o });
  }
  tune(o: Tuning): void {
    this.post('tune', o);
  }
  private async able({ can = 31, screens }: Play) {
    return (can & (can & 8 && (await hasCamera()) ? 12 : 4)) | (screens ? 32 : 0);
  }
  pause(on: boolean): void {
    if (this.paused === on) return;
    this.paused = on;
    if (on) this.presser.clear();
    this.post('pause', { on });
    this.tell('pause', { on });
  }
  async close(): Promise<void> {
    players.delete(this);
    this.tell('close', undefined);
    document.removeEventListener('visibilitychange', this.sight);
    this.fit.disconnect();
    this.presser.clear();
    this.camera?.close();
    await this.ask('close', 800);
    this.shut = true;
    this.drop();
    this.worker.terminate();
    this.canvas.remove();
  }
}
/** A frame from `shot` as a canvas. */
export function picture({ px, w, h }: Shot): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const im = new ImageData(w, h);
  const d = im.data;
  for (let i = 0; i < px.length; i += 4) {
    d[i] = px[i + 2] ?? 0;
    d[i + 1] = px[i + 1] ?? 0;
    d[i + 2] = px[i] ?? 0;
    d[i + 3] = 255;
  }
  c.getContext('2d')?.putImageData(im, 0, 0);
  return c;
}
