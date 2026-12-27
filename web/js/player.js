// One running game: a worker, a canvas, sound and keys.
import { CODE, Presser } from './keys.js';
import { Camera, hasCamera } from './camera.js';
import { loaded } from './core.js';

const DIGIT = { up: '2', down: '8', left: '4', right: '6', fire: '5' };
// The files a game's worker and the speaker need; written out so that a bundler finds them.
const CORE = new URL('../bin/jasm.wasm', import.meta.url).href, SPEAKER = new URL('./speaker.js', import.meta.url).href;
const players = new Set(); // every game on the page, to tell them when the speaker goes and comes
// Safari takes each piece of sound from the game's worker to the speaker by way of the page. While the
// page is busy none arrives, and opening the settings alone keeps it busy for 70 ms, so the speaker
// holds 120 ms there. Other browsers hand it over directly. Only WebKit knows a GestureEvent.
const SAFARI = typeof GestureEvent !== 'undefined', LEAST = SAFARI ? 5300 : 2600;
// It also loses what a worker drew on a canvas of the page as soon as something beside it changes:
// Pause left the screen black, and so did a key now and then, until the game drew again (17.5). So
// there the worker draws on a canvas of its own and hands each finished picture to the page.
let audio; // one context for the page: browsers cap them, and it must start from a key or click

export function sound() {
  if (!audio) {
    const ctx = new AudioContext({ sampleRate: 44100, latencyHint: 'interactive' }), gain = ctx.createGain();
    gain.connect(ctx.destination);
    // Sound that is on costs a phone a fifth of a processor, heard or not. So it goes off when
    // nothing has played for a while, and a game that has something to play again says so.
    const idle = () => { audio.idle = true; ctx.suspend(); for (const p of players) p.post('sound', { idle: true }); };
    audio = { ctx, gain, idle: false, since: 0, node: ctx.audioWorklet.addModule(SPEAKER).then(() => { const n = new AudioWorkletNode(ctx, 'speaker', { outputChannelCount: [2], processorOptions: { least: LEAST } }); n.connect(gain); n.port.onmessage = idle; return n; }) };
    // A phone takes the speaker away for a call, an alarm or another app (Safari says
    // `interrupted`); it comes back on the next touch, or by itself on returning to the page.
    const wake = () => { if (ctx.state !== 'running' && !audio.idle && !document.hidden) ctx.resume().catch(() => {}); };
    for (const e of ['pointerdown', 'keydown', 'touchend']) addEventListener(e, wake, true);
    document.addEventListener('visibilitychange', wake);
    // While nothing plays, games stop sending sound; what was queued before is old by then.
    ctx.addEventListener('statechange', () => {
      const on = ctx.state === 'running';
      if (audio.idle) return;
      if (on && performance.now() - audio.since > 500) audio.node.then((n) => n.port.postMessage('flush'));
      for (const p of players) p.post('sound', { on });
    });
    audio.wake = wake;
    audio.loud = () => { if (audio.idle) { audio.idle = false; audio.since = performance.now(); ctx.resume().catch(() => {}); } };
  }
  audio.wake();
  return audio;
}
export function volume(v) { const a = sound(); a.gain.gain.setTargetAtTime(v * v, a.ctx.currentTime, 0.02); }

/** The browser's language as phones gave it, language and country: `de-DE`. */
function locale() {
  try { const l = new Intl.Locale(navigator.language).maximize(); return l.region ? `${l.language}-${l.region}` : 'en-US'; } catch { return 'en-US'; }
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
   * @param {{jar?: ArrayBuffer, width: number, height: number, save?: Uint8Array, attrs?: string, maker?: number, frameMs?: number, aside?: boolean, props?: Record<string, string>, look?: string, state?: object, silent?: boolean, can?: number, files?: string, background?: boolean, swift?: boolean, opening?: {keys: string, until: number, again?: string, span?: number, rounds?: number}, digits?: boolean, screens?: boolean}} game
   */
  constructor(holder, game) {
    super();
    this.game = game; this.width = game.width; this.height = game.height;
    this.fit = new ResizeObserver(([e]) => {
      const box = e.devicePixelContentBoxSize?.[0], r = devicePixelRatio;
      const w = box ? box.inlineSize : Math.round(e.contentRect.width * r), h = box ? box.blockSize : Math.round(e.contentRect.height * r);
      if (w && h && this.worker) this.post('size', { w, h });
    });
    const canvas = this.surface();
    holder.replaceChildren(canvas);
    this.asks = new Map(); this.n = 0; this.paused = false; this.info = {};
    this.presser = new Presser((name, down) => { this.post('key', { code: CODE[game.digits && DIGIT[name] || name], down }); this.emit('press', { name, down }); });
    this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }) => this.hear(data);
    this.worker.onerror = (e) => this.emit('state', { fault: `The emulator stopped: ${e.message}` });
    // Drawing happens in the worker. Browsers without that (before Safari 16.4) cannot run the emulator either.
    if (!canvas.transferControlToOffscreen) { setTimeout(() => this.emit('state', { fault: 'This browser is too old to run the emulator (it needs Safari 16.4, Chrome 91 or Firefox 105).' })); return; }
    if (SAFARI) this.glass = canvas.getContext('bitmaprenderer');
    const off = this.glass ? null : canvas.transferControlToOffscreen();
    this.worker.postMessage({ t: 'init', canvas: off, core: loaded() ?? CORE, look: game.look }, off ? [off] : []);
    if (!game.silent) this.listen();
    // System properties the game may ask for. Its language is the browser's unless told otherwise,
    // as J2ME-Loader gives it the phone's.
    const props = { 'microedition.locale': game.opening ? 'en-US' : locale(), ...game.props };
    const attrs = (game.attrs ? game.attrs.replace(/\s*$/, '\n') : '') + Object.entries(props).map(([k, v]) => `@${k}: ${String(v).replace(/[\r\n]+/g, ' ')}\n`).join('');
    // Whether there is a camera takes the browser a moment to say, and the game has to know
    // from its first instruction. What is posted meanwhile waits behind `open`.
    this.held = [];
    this.able(game).then((can) => {
      const held = this.held;
      this.held = null;
      this.post('open', { jar: game.jar, save: game.save, attrs, width: game.width, height: game.height, maker: game.maker, frameMs: game.frameMs, swift: game.swift, aside: game.aside, state: game.state, opening: game.opening, zone: -new Date().getTimezoneOffset() * 60000, can, files: game.files, background: game.background });
      for (const [m, move] of held) this.worker.postMessage(m, move);
    });
    // Out of sight a game stands still: no work, and what it saved is written out first.
    this.sight = () => this.post('hide', { on: document.hidden });
    document.addEventListener('visibilitychange', this.sight);
    if (document.hidden) this.sight();
    players.add(this);
  }
  /** A canvas for the game, watched for its size and for touches. */
  surface() {
    const c = this.canvas = document.createElement('canvas');
    c.tabIndex = -1;
    try { this.fit.observe(c, { box: 'device-pixel-content-box' }); } catch { this.fit.observe(c); }
    this.touch();
    return c;
  }
  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  post(t, o = {}, move = []) { if (this.held) this.held.push([{ t, ...o }, move]); else this.worker.postMessage({ t, ...o }, move); }
  async listen() {
    const { node } = sound(), n = await node, ch = new MessageChannel();
    n.port.postMessage('flush');
    n.port.postMessage({ port: ch.port1 }, [ch.port1]);
    this.post('sound', { port: ch.port2, on: audio.ctx.state === 'running' || audio.idle, idle: audio.idle }, [ch.port2]);
  }
  ask(t) { const id = ++this.n; return new Promise((ok) => { this.asks.set(id, ok); this.post(t, { id }); }); }
  hear(m) {
    if (m.t === 'answer') { this.asks.get(m.id)?.(m.value); this.asks.delete(m.id); return; }
    if (m.t === 'decode') { this.decode(m); return; }
    if (m.t === 'put') { this.put(m.picture); return; }
    if (m.t === 'loud') { audio?.loud(); return; }
    // The game asks for the camera, which only the page has.
    if (m.t === 'ask') { (this.camera ??= new Camera()).serve(m.q).then(([status, data]) => { if (m.q.id) this.post('told', { id: m.q.id, of: m.of, status, data }, data ? [data.buffer] : []); }); return; }
    if (m.t === 'state' || m.t === 'letters' || m.t === 'stats' || m.t === 'drawn') Object.assign(this.info, m);
    if (m.t === 'opened') { this.width = m.width; this.height = m.height; this.up = true; }
    if (m.t === 'begun' || m.t === 'screen') this.begun = true; // there is something of the game to be seen
    this.emit(m.t, m);
  }
  /** Shows a picture the worker finished, where it cannot do so itself. */
  put(picture) {
    const c = this.canvas;
    if (c.width !== picture.width || c.height !== picture.height) { c.width = picture.width; c.height = picture.height; }
    this.glass.transferFromImageBitmap(picture);
    this.worker.postMessage({ t: 'got' });
  }
  /** MP3, AAC and the like: the browser has decoders for them. */
  async decode({ track, data }) {
    let samples = new Int16Array(0), channels = 1, rate = 44100;
    try {
      const b = await sound().ctx.decodeAudioData(data.buffer);
      channels = Math.min(b.numberOfChannels, 2); rate = b.sampleRate;
      const ch = [...Array(channels)].map((_, i) => b.getChannelData(i));
      samples = new Int16Array(b.length * channels);
      for (let i = 0; i < b.length; i++) for (let c = 0; c < channels; c++) samples[i * channels + c] = Math.max(-1, Math.min(1, ch[c][i])) * 32767;
    } catch { /* silence: AMR and others no browser plays */ }
    this.post('fill', { track, samples, channels, rate }, [samples.buffer]);
  }
  press(name, by, down) { if (!this.paused || !down) this.presser.set(name, by, down); }
  /** Typed characters, for text fields. */
  type(ch) { if (ch !== '\b') { this.post('key', { code: ch.codePointAt(0), down: 2 }); return; } this.post('key', { code: -8, down: true }); this.post('key', { code: -8, down: false }); }
  /** A character, or '\b', for a game that has letters on its number keys: a `letters` event says whether it has, `able`, and takes them now, `on`. */
  letter(ch) { this.post('letter', { ch }); }
  /** What the player did on one of the phone's own screens, from Screens. */
  act(o) { if (!this.paused) this.post('act', o); }
  touch() {
    const c = this.canvas;
    const at = (e) => { const r = c.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * this.width, y: (e.clientY - r.top) / r.height * this.height }; };
    let down = false;
    c.addEventListener('pointerdown', (e) => { if (e.button) return; down = true; c.setPointerCapture(e.pointerId); this.post('pointer', { ...at(e), what: 0 }); });
    c.addEventListener('pointermove', (e) => { if (down) this.post('pointer', { ...at(e), what: 2 }); });
    const up = (e) => { if (down) { down = false; this.post('pointer', { ...at(e), what: 1 }); } };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
  }
  /** `look` is how to draw the game large (looks.js), `split` how much of it, from the left, to leave as
   *  it is. A `drawn` event tells what came of it: `using`, and `why` if that is another look, `slow`
   *  or `cannot`. */
  look(o) { this.post('look', { look: o }); }
  tune(o) { this.post('tune', o); }
  async able({ can = 31, screens }) { return can & (can & 8 && await hasCamera() ? 12 : 4) | (screens ? 32 : 0); }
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
    await Promise.race([this.ask('close'), new Promise((ok) => setTimeout(ok, 800))]);
    this.worker.terminate();
    this.canvas.remove();
  }
}
/** A frame from `shot` as a canvas. */
export function picture({ px, w, h }) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const im = new ImageData(w, h), d = im.data;
  for (let i = 0; i < px.length; i += 4) { d[i] = px[i + 2]; d[i + 1] = px[i + 1]; d[i + 2] = px[i]; d[i + 3] = 255; }
  c.getContext('2d').putImageData(im, 0, 0);
  return c;
}
