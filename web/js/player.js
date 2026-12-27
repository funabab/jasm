// One running game: a worker, a canvas, sound and keys.
import { CODE, Presser } from './keys.js';
import { Camera, hasCamera } from './camera.js';
import { loaded } from './core.js';
import { localeOf } from './locale.js';
import { keyed, shape, spot, within } from './turn.js';
import { CORE } from './wasm.js';

const DIGIT = { up: '2', down: '8', left: '4', right: '6', fire: '5' };
// The file the speaker needs; written out so that a bundler finds it.
const SPEAKER = new URL('./speaker.js', import.meta.url).href;
const HUNG = 12;
const OPENS = 40; // seconds without a sign of life: while it plays, and while it opens, which takes a slow phone a while
const players = new Set(); // every game on the page, to tell them when the speaker goes and comes
// Safari takes each piece of sound from the game's worker to the speaker by way of the page. While the
// page is busy none arrives, and opening the settings alone keeps it busy for 70 ms, so the speaker
// holds 120 ms there. Other browsers hand it over directly. Only WebKit knows a GestureEvent.
const SAFARI = typeof GestureEvent !== 'undefined';
const LEAST = SAFARI ? 5300 : 2600;
// It also loses what a worker drew on a canvas of the page as soon as something beside it changes:
// Pause left the screen black, and so did a key now and then, until the game drew again (17.5). So
// there the worker draws on a canvas of its own and hands each finished picture to the page.
let audio; // one context for the page: browsers cap them, and it must start from a key or click

// A computer may have no way to make sound, or no more of it to give. Games then play without.
const MUTE = {
  ctx: {
    state: 'closed',
    currentTime: 0,
    addEventListener() {},
    decodeAudioData: () => Promise.reject(new Error('no sound')),
  },
  gain: { gain: { setTargetAtTime() {} } },
  wake() {},
  loud() {},
  free: true,
  mute: true,
};
export function sound() {
  if (!audio) {
    let ctx;
    try {
      ctx = new AudioContext({ sampleRate: 44100, latencyHint: 'interactive' });
      if (!ctx.audioWorklet) throw new Error('no worklet');
    } catch (e) {
      console.warn('No sound:', e);
      return (audio = MUTE);
    }
    const gain = ctx.createGain();
    gain.connect(ctx.destination);
    // Sound that is on costs a phone a fifth of a processor, heard or not. So it goes off when
    // nothing has played for a while, and a game that has something to play again says so.
    const idle = () => {
      audio.idle = true;
      ctx.suspend();
      for (const p of players) p.post('sound', { idle: true });
    };
    audio = {
      ctx,
      gain,
      idle: false,
      since: 0,
      node: ctx.audioWorklet.addModule(SPEAKER).then(() => {
        const n = new AudioWorkletNode(ctx, 'speaker', { outputChannelCount: [2], processorOptions: { least: LEAST } });
        n.connect(gain);
        n.port.onmessage = idle;
        return n;
      }),
    };
    audio.node.catch((e) => console.warn('No sound:', e));
    // A phone takes the speaker away for a call, an alarm or another app (Safari says
    // `interrupted`); it comes back on the next touch, or by itself on returning to the page.
    const wake = () => {
      if (ctx.state !== 'running' && !audio.idle && !document.hidden) ctx.resume().catch(() => {});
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
      if (on) audio.free = true;
      for (const f of hears) f();
      if (audio.idle) return;
      if (on && performance.now() - audio.since > 500)
        audio.node.then(
          (n) => n.port.postMessage('flush'),
          () => {},
        );
      for (const p of players) p.post('sound', { on });
    });
    audio.wake = wake;
    audio.loud = () => {
      if (audio.idle) {
        audio.idle = false;
        audio.since = performance.now();
        ctx.resume().catch(() => {});
      }
    };
  }
  audio.wake();
  return audio;
}
/** Whether the browser still keeps the page silent, and who wants to know when that changes. */
export const hushed = () => !!audio && !audio.free && audio.ctx.state !== 'running';
const hears = new Set();
export const heard = (f) => hears.add(f);
export function volume(v) {
  const a = sound();
  a.gain.gain.setTargetAtTime(v * v, a.ctx.currentTime, 0.02);
}

export class Player extends EventTarget {
  /**
   * `can` limits what the game may ask of the browser, as bits: 4 files of its own, 8 the camera;
   * left out, it may have whatever the browser has, but nothing while its `opening` runs. `files` names the folder its files are kept
   * in, which games share when they name none. `background` keeps it running while the page is
   * out of sight; `tune({ background })` changes that later. `swift` lets a game use nearly all
   * of a processor, which costs battery; without it a tenth is the limit.
   * `opening` is the way into play (opening.js), run through out of sight before the first
   * picture: `opening` events tell how far it is. With `again` and `span` it goes on to show the
   * game off until somebody presses a key, which is a `taken` event. `digits` turns the arrows
   * and fire into 2 4 6 8 and 5, for games that know nothing else. With `screens` the phone's own
   * screens come as `screen` events for a Screens (screens.js) to show; without it the core draws them.
   * `turn` is how a game drawn sideways is turned to stand upright (turn.js), and its keys and touches with
   * it; with `still` the keys stay as they are. `bend` changes both later.
   * @param {{turn?: string, still?: boolean, jar?: ArrayBuffer, width: number, height: number, save?: Uint8Array, attrs?: string, maker?: number, frameMs?: number, aside?: boolean, props?: Record<string, string>, look?: string, state?: object, silent?: boolean, can?: number, files?: string, background?: boolean, swift?: boolean, opening?: {keys: string, until: number, again?: string, span?: number, rounds?: number}, digits?: boolean, screens?: boolean}} game
   */
  constructor(holder, game) {
    super();
    this.game = game;
    this.width = game.width;
    this.height = game.height;
    this.turn = game.turn ?? '';
    this.still = !!game.still;
    this.fit = new ResizeObserver(([e]) => {
      const box = e.devicePixelContentBoxSize?.[0];
      const r = devicePixelRatio;
      const w = box ? box.inlineSize : Math.round(e.contentRect.width * r);
      const h = box ? box.blockSize : Math.round(e.contentRect.height * r);
      if (w && h && this.worker) this.post('size', { w, h });
    });
    const canvas = this.surface();
    holder.replaceChildren(canvas);
    this.asks = new Map();
    this.n = 0;
    this.paused = false;
    this.info = {};
    // What a key was when it went down it is when it comes up, whatever has changed since.
    const sent = new Map();
    this.presser = new Presser((name, down) => {
      if (down) {
        if (!game.silent) audio?.wake();
        sent.set(name, this.keysTurn ? keyed(this.turn, name, this.info.on) : name);
      }
      const key = sent.get(name) ?? name;
      this.post('key', { code: CODE[(game.digits && DIGIT[key]) || key], down });
      this.emit('press', { name, down });
    });
    this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }) => this.hear(data);
    // Without a message its script did not come.
    this.worker.onerror = (e) => {
      e.preventDefault?.();
      this.fail(e.message ? 'crash' : 'part', e.message ?? 'worker.js did not come');
    };
    // Drawing happens in the worker. Browsers without that (before Safari 16.4) cannot run the emulator either.
    if (!canvas.transferControlToOffscreen) {
      setTimeout(() => this.fail('old'));
      return;
    }
    if (SAFARI) this.glass = canvas.getContext('bitmaprenderer');
    const off = this.glass ? null : canvas.transferControlToOffscreen();
    this.worker.postMessage({ t: 'init', canvas: off, core: loaded() ?? CORE, look: game.look }, off ? [off] : []);
    if (!game.silent) this.listen();
    // System properties the game may ask for. Its language is the browser's unless told otherwise,
    // as J2ME-Loader gives it the phone's.
    const props = {
      'microedition.locale': game.opening ? 'en-US' : localeOf(game.jar, game.language ?? navigator.language),
      ...game.props,
    };
    const attrs =
      (game.attrs ? game.attrs.replace(/\s*$/, '\n') : '') +
      Object.entries(props)
        .map(([k, v]) => `@${k}: ${String(v).replace(/[\r\n]+/g, ' ')}\n`)
        .join('');
    // Whether there is a camera takes the browser a moment to say, and the game has to know
    // from its first instruction. What is posted meanwhile waits behind `open`.
    this.held = [];
    this.able(game).then((can) => {
      const held = this.held;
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
    this.sight = () => this.post('hide', { on: document.hidden });
    document.addEventListener('visibilitychange', this.sight);
    if (document.hidden) this.sight();
    players.add(this);
    this.watch();
  }
  /** It is over, and nothing of the worker is waited for any more. */
  fail(kind, fault = kind) {
    if (this.failed) return;
    this.failed = true;
    this.drop();
    this.emit('state', { fault, kind });
  }
  /** Asks the worker every second whether it is there. A game that goes round in circles for good would otherwise stand on the page as if it played. The seconds are counted, not measured: a computer that slept proves nothing. */
  watch() {
    let asked = false;
    this.missed = 0;
    this.pulse = setInterval(() => {
      if (document.hidden || this.failed) return;
      if (asked && ++this.missed >= (this.up ? HUNG : OPENS)) {
        this.worker.terminate();
        this.fail('hung');
      }
      if (!asked) {
        asked = true;
        this.ask('ping', 1e9).then(() => {
          asked = false;
          this.missed = 0;
        });
      }
    }, 1000);
  }
  /** Nobody answers any more: those who wait get nothing. */
  drop() {
    clearInterval(this.pulse);
    for (const ok of this.asks.values()) ok(undefined);
    this.asks.clear();
  }
  /** A canvas for the game, watched for its size and for touches. */
  surface() {
    const c = (this.canvas = document.createElement('canvas'));
    c.tabIndex = -1;
    try {
      this.fit.observe(c, { box: 'device-pixel-content-box' });
    } catch {
      this.fit.observe(c);
    }
    this.touch();
    return c;
  }
  emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }
  post(t, o = {}, move = []) {
    if (this.held) this.held.push([{ t, ...o }, move]);
    else this.worker.postMessage({ t, ...o }, move);
  }
  async listen() {
    const { node } = sound();
    const n = await node?.catch(() => null);
    if (!n) return;
    const ch = new MessageChannel();
    n.port.postMessage('flush');
    n.port.postMessage({ port: ch.port1 }, [ch.port1]);
    this.post('sound', { port: ch.port2, on: audio.ctx.state === 'running' || audio.idle, idle: audio.idle }, [
      ch.port2,
    ]);
  }
  /** What the worker answers; undefined when it cannot, or not within `ms`. */
  ask(t, ms = 10000) {
    if (this.failed || this.shut) return Promise.resolve(undefined);
    if (this.missed > 2) ms = Math.min(ms, 500); // it has been silent for a while: whoever leaves is not kept waiting
    const id = ++this.n;
    return new Promise((ok) => {
      const late = setTimeout(() => {
        this.asks.delete(id);
        ok(undefined);
      }, ms);
      this.asks.set(id, (v) => {
        clearTimeout(late);
        ok(v);
      });
      this.post(t, { id });
    });
  }
  hear(m) {
    if (m.t === 'answer') {
      this.asks.get(m.id)?.(m.value);
      this.asks.delete(m.id);
      return;
    }
    if (m.t === 'decode') {
      this.decode(m);
      return;
    }
    if (m.t === 'put') {
      this.put(m.picture);
      return;
    }
    if (m.t === 'loud') {
      audio?.loud();
      return;
    }
    // The game asks for the camera, which only the page has.
    if (m.t === 'ask') {
      (this.camera ??= new Camera()).serve(m.q).then(([status, data]) => {
        if (m.q.id) this.post('told', { id: m.q.id, of: m.of, status, data }, data ? [data.buffer] : []);
      });
      return;
    }
    if (m.t === 'state' || m.t === 'letters' || m.t === 'stats' || m.t === 'drawn') Object.assign(this.info, m);
    if (m.t === 'opened') {
      this.width = m.width;
      this.height = m.height;
      this.up = true;
    }
    // The phone's own screens stand upright whichever way the game is drawn, so their keys do too.
    if (m.t === 'screen') this.faced = !!m.face && (m.face.kind !== 'canvas' || m.face.menu != null);
    if (m.t === 'begun' || m.t === 'screen') this.begun = true; // there is something of the game to be seen
    this.emit(m.t, m);
  }
  /** Shows a picture the worker finished, where it cannot do so itself. */
  put(picture) {
    const c = this.canvas;
    if (c.width !== picture.width || c.height !== picture.height) {
      c.width = picture.width;
      c.height = picture.height;
    }
    this.glass.transferFromImageBitmap(picture);
    this.worker.postMessage({ t: 'got' });
  }
  /** MP3, AAC and the like: the browser has decoders for them. */
  async decode({ track, data }) {
    let samples = new Int16Array(0);
    let channels = 1;
    let rate = 44100;
    try {
      const b = await sound().ctx.decodeAudioData(data.buffer);
      channels = Math.min(b.numberOfChannels, 2);
      rate = b.sampleRate;
      const ch = [...Array(channels)].map((_, i) => b.getChannelData(i));
      samples = new Int16Array(b.length * channels);
      for (let i = 0; i < b.length; i++)
        for (let c = 0; c < channels; c++) samples[i * channels + c] = Math.max(-1, Math.min(1, ch[c][i])) * 32767;
    } catch {
      /* silence: AMR and others no browser plays */
    }
    this.post('fill', { track, samples, channels, rate }, [samples.buffer]);
  }
  /** The size of the picture as it is shown. */
  get shape() {
    return shape(this.turn, this.width, this.height);
  }
  /** Whether the keys are turned with the picture now. */
  get keysTurn() {
    return !!this.turn && !this.still && !this.faced;
  }
  bend(turn, still) {
    this.presser.clear();
    this.still = !!still;
    if (turn !== this.turn) {
      this.turn = turn;
      this.post('bend', { turn });
    }
  }
  press(name, by, down) {
    if (!this.paused || !down) this.presser.set(name, by, down);
  }
  /** Typed characters, for text fields. */
  type(ch) {
    if (ch !== '\b') {
      this.post('key', { code: ch.codePointAt(0), down: 2 });
      return;
    }
    this.post('key', { code: -8, down: true });
    this.post('key', { code: -8, down: false });
  }
  /** A character, or '\b', for a game that has letters on its number keys: a `letters` event says whether it has, `able`, and takes them now, `on`. */
  letter(ch) {
    this.post('letter', { ch });
  }
  /** What the player did on one of the phone's own screens, from Screens. */
  act(o) {
    if (!this.paused) this.post('act', o);
  }
  touch() {
    const c = this.canvas;
    const at = (e) => {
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
    const up = (e) => {
      if (down) {
        down = false;
        this.post('pointer', { ...at(e), what: 1 });
      }
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
  }
  /** `look` is how to draw the game large (looks.js), `split` how much of it, from the left, to leave as
   *  it is. A `drawn` event tells what came of it: `using`, and `why` if that is another look, `slow`
   *  or `cannot`. */
  look(o) {
    this.post('look', { look: o });
  }
  tune(o) {
    this.post('tune', o);
  }
  async able({ can = 31, screens }) {
    return (can & (can & 8 && (await hasCamera()) ? 12 : 4)) | (screens ? 32 : 0);
  }
  pause(on) {
    if (this.paused === on) return;
    this.paused = on;
    if (on) this.presser.clear();
    this.post('pause', { on });
    this.emit('pause', { on });
  }
  async close() {
    players.delete(this);
    this.emit('close');
    document.removeEventListener('visibilitychange', this.sight);
    this.fit?.disconnect();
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
export function picture({ px, w, h }) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const im = new ImageData(w, h);
  const d = im.data;
  for (let i = 0; i < px.length; i += 4) {
    d[i] = px[i + 2];
    d[i + 1] = px[i + 1];
    d[i + 2] = px[i];
    d[i + 3] = 255;
  }
  c.getContext('2d').putImageData(im, 0, 0);
  return c;
}
