// Runs one game off the main thread and draws it. See `Player` in player.js for the other end.
import { load, Machine } from './core.js';
import { openScreen } from './screen.js';

// How much work one millisecond on the phone allows, in calls and loops. Several times what a
// fast phone managed, and it stops a game that spins from taking a whole processor.
const WORK = 20000;
let machine, screen, port, clock = 0, speed = 1, paused = true, last = 0, seen = -1, busy = 0, shown = 0, polled = 0, saved = 0, state = '', drawn, lively;
const say = (t, o = {}, move = []) => postMessage({ t, ...o }, move);

const handlers = {
  async init({ canvas, core, models }) {
    await load(fetch(core));
    screen = await openScreen(canvas, (tier) => fetch(`${models}${tier}.bin`).then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }));
    say('ready', { graphics: screen.kind });
    requestAnimationFrame(tick);
  },
  open(o) {
    machine?.close();
    seen = -1; saved = 0; state = ''; drawn = null; lively = false;
    if (o.state) {
      machine = Machine.restore(o.state);
      clock = o.state.clock;
    } else {
      clock = Date.now();
      machine = new Machine({ jar: o.jar, width: o.width, height: o.height, now: clock, zone: o.zone, save: o.save, attrs: o.attrs });
      if (o.maker) machine.maker = o.maker;
    }
    machine.frameMs = o.frameMs ?? 0;
    paused = false; last = 0;
    say('opened', { width: machine.width, height: machine.height });
  },
  tune(o) { if (machine) { if ('frameMs' in o) machine.frameMs = o.frameMs; } if ('speed' in o) speed = o.speed; },
  look(o) { screen?.set(o.look); },
  size({ w, h }) { screen?.resize(w, h); },
  sound(o) { port = o.port; },
  key({ code, down }) { if (!paused) machine?.key(code, down); },
  pointer({ x, y, what }) { if (!paused) machine?.pointer(x, y, what); },
  pause({ on }) { paused = on; last = 0; if (on) keep(); },
  fill({ track, samples, channels, rate }) { machine?.fill(track, samples, channels, rate); },
  /** The whole machine, for a save state. */
  snapshot({ id }) { if (!machine) { say('answer', { id }); return; } const s = { ...machine.snapshot(), clock }; say('answer', { id, value: s }, [s.memory.buffer]); },
  shot({ id }) { if (!machine) { say('answer', { id }); return; } const px = machine.pixels(); say('answer', { id, value: { px, w: machine.width, h: machine.height } }, [px.buffer]); },
  log({ id }) { say('answer', { id, value: machine?.log ?? '' }); },
  close({ id }) { keep(); machine?.close(); machine = null; say('answer', { id, value: true }); },
};
// Messages wait their turn behind `init`, which has to fetch the emulator first.
let turn = Promise.resolve(), open = false;
onmessage = ({ data }) => {
  if (open) { handlers[data.t]?.(data); return; }
  turn = turn.then(() => handlers[data.t]?.(data));
  if (data.t === 'init') turn.then(() => { setTimeout(() => { open = true; }); }, (e) => say('state', { fault: `The emulator did not load: ${e.message}` }));
};

function keep() {
  if (machine?.unsaved) { const d = machine.save(); say('save', { data: d }, [d.buffer]); }
}

function tick(now) {
  requestAnimationFrame(tick);
  if (!machine || paused) return;
  const gone = last ? Math.min(now - last, 80) : 16;
  last = now;
  const from = performance.now(), until = clock + gone * speed;
  while (clock < until) {
    const wait = machine.advance(clock, WORK);
    clock = Math.min(clock + Math.max(wait, 1), until);
    if (performance.now() - from > 14) { break; } // too slow for real time: the game runs late rather than jumping
  }
  if (machine.frame !== seen) {
    seen = machine.frame; shown++;
    // Many games repaint the same picture over and over. Those cost nothing further.
    const px = machine.pixels(), a = new Uint32Array(px.buffer);
    if (a.length !== drawn?.length || a.some((v, i) => v !== drawn[i])) screen.frame(px, machine.width, machine.height);
    drawn = a;
    // Tell once there is something to look at, since many games open on a black screen.
    if (!lively) { const hues = new Set(); for (let i = 0; i < a.length && hues.size < 6; i += 7) hues.add(a[i]); if (hues.size > 5) { lively = true; say('lively'); } }
  }
  busy += performance.now() - from;
  const sound = machine.audio();
  if (port && sound.length && speed <= 1.01) port.postMessage(sound, [sound.buffer]);
  const buzz = machine.vibrate;
  if (buzz > 0) say('buzz', { ms: buzz });
  if (now - polled > 200) poll(now);
}

function poll(now) {
  const span = now - polled;
  polled = now;
  for (let t; (t = machine.foreign);) { const data = machine.track(t); say('decode', { track: t, data }, [data.buffer]); }
  const fault = machine.fault, ended = machine.ended, [left, right] = machine.softKeys, url = machine.url;
  const next = JSON.stringify([fault, ended, left, right, machine.typing]);
  if (next !== state) { state = next; say('state', { fault, ended, left, right, typing: machine.typing }); }
  if (url) say('url', { url });
  say('stats', { fps: shown * 1000 / span, load: busy / span, using: screen.using, cost: screen.costs?.[screen.using] });
  shown = 0; busy = 0;
  if (now - saved > 1500) { saved = now; keep(); }
  if (fault || ended) paused = true;
}
