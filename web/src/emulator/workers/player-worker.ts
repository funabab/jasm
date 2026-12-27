// Runs one game off the main thread and draws it. See `Player` in player.ts for the other end.
import { load, Machine } from '../machine/machine.ts';
import type { Bytes, Snapshot } from '../machine/machine.ts';
import { openScreen } from '../picture/game-picture.ts';
import type { Screen } from '../picture/game-picture.ts';
import { Files, hasFiles } from './game-files.ts';
import type { Answer, Answers, Ask, Message, Opened, Reply, ToGame, ToPage } from '../messages.ts';
import type { Pixels } from '../player/phone-screen-state.ts';
import { imagesOf, isFace } from '../player/phone-screen-state.ts';
import { play, Round, DAWN } from '../discovery/game-opening.ts';
import type { Opening } from '../discovery/game-opening.ts';
import { Letters, has } from '../player/text-entry.ts';
import { shape, spin } from '../player/rotation.ts';
import type { Turn } from '../player/rotation.ts';
import { Trouble, faultKind, kindOf, part, textOf } from '../../shared/errors.ts';

// How much work a millisecond on the phone allows, in calls and loops, handed out in portions.
// WORK is several times what a fast phone managed: a game has it as long as this device keeps
// up, and a slower one gives it less, so that the game runs on a slower phone but on time, with
// its sound whole, where it would have run late. A game that wants more gets it as long as all
// it did took no more than SHARE of a processor, so that one which waits by going round in
// circles does not empty a battery; with `swift` it may take nearly all of one. A portion is
// so small that it takes less than a millisecond here, whatever the game does with it: one call
// may draw a dot or the whole screen.
const WORK = 20000;
const LEAST = 50;
const MOST = 1e6;
const SHARE = 0.1;
const ALL = 0.8;
// A slice of work gives way to waiting messages after SLICE milliseconds. With nothing due the
// worker sleeps, NAP at the longest, or BEAT while sound has to be fetched for the speaker.
const SLICE = 12;
const NAP = 250;
const BEAT = 12;
let machine: Machine | null = null;
let screen: Screen | null = null;
let port: MessagePort | undefined;
let clock = 0;
let speed = 1;
let paused = true;
let hidden = false;
let heard = false;
let last = 0;
let slept = 0;
let plan = 0;
let seen = -1;
let shown = 0;
let polled = 0;
let saved = 0;
let state = '';
let lively = false;
let begun = false;
let loud = false;
let idle = false;
let tell = true;
let busy = 0;
let wakes = 0;
let worst = 0;
let done = 0;
let portion = LEAST;
let swift = false;
// `away`: the page is out of sight. `background`: the game runs on all the same. `era` counts the
// games opened, so that an answer for an earlier one is known. `files` is this game's drive.
let away = false;
let background = false;
let era = 0;
let files: Files | null = null;
// The presses that show a game off until somebody plays it, see `Round` in opening.ts. After
// `rounds` of them it goes back to where play began, before the game is lost for want of a player.
let round: Round | null = null;
let dawn: { o: Opening; clock: number; was: Snapshot } | null = null;
function show(m: Machine, o: Opening) {
  round = o.again ? new Round(m, o, clock) : null;
  if (round) dawn ??= { o, clock, was: m.snapshot() };
}
function taken() {
  if (round) {
    round.stop();
    round = dawn = null;
    say('taken', {});
  }
}
function anew(old: Machine, from: NonNullable<typeof dawn>): Machine {
  old.close();
  const m = Machine.restore(from.was);
  machine = m;
  clock = from.clock;
  seen = -1;
  show(m, from.o);
  return m;
}
// The phone's own screen when the page shows it (screens.ts): what it was told last, the images it
// has, and how many texts of the player's have gone into the game.
let faced = 0;
let face = '';
const pictures = new Map<number, Bytes>();
let written = 0;
let echoed = 0;
// Typing into a game's own name entry, see letters.ts. `letters` is there once the game's files are known
// to have a table for it. Whether it takes letters is asked when no key was pressed for a while: soon
// after a key, then less and less often. What is typed while that is being found out waits in `typed`.
let jar: ArrayBuffer | null = null;
let letters: Letters | null = null;
let takes = false;
/** The search that goes on, if any. */
let asking: ReturnType<Letters['look']> | null = null;
let typed: string[] = [];
let pressed = 0;
let asked = 0;
let tries = 0;
const keysDown = new Set<number>();
// Where the page shows the pictures (player.ts): how many are on their way, and whether a later one waits.
let sent = 0;
let owed = false;
// How the picture is turned (turn.ts), and the turned picture.
let bent: Turn = '';
let upright: Bytes | undefined;
const draw = (px: Bytes, { width, height }: Machine) => {
  if (bent) px = upright = spin(bent, px, width, height, upright);
  screen?.frame(px, ...shape(bent, width, height));
};
const say = <K extends keyof ToPage>(t: K, o: ToPage[K], move: Transferable[] = []): void =>
  postMessage({ t, ...o }, { transfer: move });
const answer = <K extends keyof Answers>(to: K, id: number, value?: Answers[K], move: Transferable[] = []): void => {
  const a: Answer<keyof Answers> | object = { t: 'answer', to, id, value };
  postMessage(a, { transfer: move });
};

type Handlers = { [K in keyof ToGame]: (m: ToGame[K]) => void | Promise<void> };
const handlers: Handlers = {
  async init({ canvas, core, look }) {
    // The module uses fixed-width SIMD, which every browser has had since Safari 16.4 (2023).
    if (
      !WebAssembly.validate(
        new Uint8Array([
          0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11,
        ]),
      )
    )
      throw new Trouble('old');
    await load(typeof core === 'string' ? part(core) : core);
    const own = canvas ?? new OffscreenCanvas(1, 1);
    const s = openScreen(own, look, (using, why) => say('drawn', { using, why }));
    screen = s;
    if (!canvas)
      s.done = () => {
        if (sent > 1) {
          owed = true;
          return;
        }
        sent++;
        const picture = own.transferToImageBitmap();
        say('put', { picture }, [picture]);
      };
    say('ready', {});
  },
  async open(o) {
    machine?.close();
    machine = null;
    let m: Machine;
    portion = LEAST;
    seen = -1;
    saved = 0;
    state = '';
    faced = 0;
    face = '';
    pictures.clear();
    written = echoed = 0;
    lively = begun = false;
    loud = false;
    round = dawn = null;
    if (o.state) {
      m = Machine.restore(o.state);
      clock = o.state.clock;
    } else {
      clock = o.opening ? DAWN : Date.now();
      m = await Machine.open({
        jar: o.jar,
        width: o.width,
        height: o.height,
        now: clock,
        zone: o.opening ? 0 : o.zone,
        save: o.save,
        attrs: o.attrs,
      });
      if (o.maker) m.maker = o.maker;
    }
    machine = m;
    if (o.opening && !o.state) {
      for (const at of play(m, o.opening, { slice: 40 })) {
        say('opening', { part: at / o.opening.until });
        await new Promise((ok) => setTimeout(ok));
      }
      clock = DAWN + o.opening.until;
      void m.vibrate; // reading it is taking it: nobody is to feel what happened out of sight
      show(m, o.opening);
    }
    m.frameMs = o.frameMs ?? 0;
    letters?.close();
    letters = asking = null;
    takes = false;
    typed = [];
    jar = o.jar;
    pressed = performance.now();
    tries = 0;
    keysDown.clear();
    era++;
    host(o);
    bent = o.turn ?? '';
    tell = o.aside !== false;
    swift = !!o.swift;
    background = !!o.background;
    hidden = away && !background;
    paused = false;
    last = 0;
    say('opened', { width: m.width, height: m.height });
    next(0);
  },
  tune(o) {
    if (machine && o.frameMs !== undefined) machine.frameMs = o.frameMs;
    speed = o.speed ?? speed;
    swift = o.swift ?? swift;
    if (o.background !== undefined) sight(away, o.background);
  },
  look(o) {
    screen?.set(o.look);
  },
  bend({ turn }) {
    bent = turn;
    if (machine) draw(machine.pixels(), machine);
  },
  /** The page has shown a picture. While two are on their way there, the next one waits, and only the latest does. */
  got() {
    sent--;
    if (owed) {
      owed = false;
      screen?.draw();
    }
  },
  size({ w, h }) {
    screen?.resize(w, h);
  },
  /** `port` leads to the speaker; `on` tells whether anything is listening at its other end,
   *  `idle` that it was switched off for want of sound. */
  sound(o) {
    if (o.port) port = o.port;
    heard = o.on ?? heard;
    idle = o.idle ?? idle;
  },
  // A game asleep until its next frame still answers a key at once.
  key({ code, down }) {
    if (paused) return;
    if (down) keysDown.add(code);
    else keysDown.delete(code);
    pressed = performance.now();
    tries = 0;
    if (asking && !letters?.learning) asking = null;
    taken();
    machine?.key(code, down);
    next(-1);
  },
  /** A character for a game with letters on its keys. */
  letter({ ch }) {
    if (!paused && machine && letters) {
      typed.push(ch);
      spell();
    }
  },
  pointer({ x, y, what }) {
    if (!paused) {
      if (what === 0) taken();
      machine?.pointer(x, y, what);
      next(-1);
    }
  },
  /** What the player did on the phone's own screen. */
  act(o) {
    if (paused || !machine) return;
    taken();
    machine.act(o);
    if (o.text !== undefined) written = o.n ?? written;
    next(-1);
  },
  pause({ on }) {
    paused = on;
    rest();
  },
  /** The page went out of sight, or came back. */
  hide({ on }) {
    sight(on, background);
  },
  /** The page's answer to something the game asked of it. */
  told({ id, status, data, of }) {
    if (machine && of === era) {
      machine.answer(id, status, data);
      if (!paused && !hidden) next(-1);
    }
  },
  fill({ track, samples, channels, rate }) {
    machine?.fill(track, samples, channels, rate);
  },
  /** The whole machine, for a save state. */
  snapshot({ id }) {
    if (!machine) {
      answer('snapshot', id);
      return;
    }
    const s = { ...machine.snapshot(), clock };
    answer('snapshot', id, s, [s.memory.buffer]);
  },
  shot({ id }) {
    if (!machine) {
      answer('shot', id);
      return;
    }
    let px = machine.pixels();
    if (bent) px = spin(bent, px, machine.width, machine.height);
    const [w, h] = shape(bent, machine.width, machine.height);
    answer('shot', id, { px, w, h }, [px.buffer]);
  },
  /** Whether anybody is there: a game that never gives the processor back keeps this from being answered. */
  ping({ id }) {
    answer('ping', id, true);
  },
  log({ id }) {
    answer('log', id, machine?.log ?? '');
  },
  close({ id }) {
    keep();
    machine?.close();
    machine = null;
    letters?.close();
    letters = asking = null;
    answer('close', id, true);
  },
};
/** What the game may ask of this host: its files are kept here, its camera is the page's. */
function host(o: Opened) {
  const can = (o.can ?? 0) & ((hasFiles ? 4 : 0) | 8 | 32);
  files = can & 4 ? new Files(o.files ?? 'shared') : null;
  if (!machine) return;
  machine.can = can;
  // Somebody plays, so it is time to see whether there is something to type into.
  if (can & 32 && jar) {
    const of = era;
    has(jar).then(
      (yes) => {
        if (yes && of === era && machine) {
          letters = new Letters();
          say('letters', { able: true, on: false });
        }
      },
      () => {},
    );
    jar = null;
  }
  if (!paused && !hidden) next(-1);
}
// Messages are done one at a time, in the order they came, each when the one before is finished:
// `init` has to fetch the emulator first, and `open` takes a moment to bring a game up.
let turn = Promise.resolve();
let dead = false;
/** Those who wait for an answer hear that there is none. */
function nothing(m: Message<ToGame>) {
  switch (m.t) {
    case 'snapshot':
    case 'shot':
    case 'ping':
    case 'log':
    case 'close':
      answer(m.t, m.id);
      break;
    default:
  }
}
const handle = <K extends keyof ToGame>(m: { [P in K]: { t: P } & ToGame[P] }[K]) => handlers[m.t](m);
onmessage = ({ data }: MessageEvent<Message<ToGame>>) => {
  turn = turn
    .then(() => {
      if (!dead) return handle(data);
      nothing(data);
      return undefined;
    })
    .catch((e: unknown) => {
      if (data.t === 'init') {
        dead = true;
        console.error(e);
        say('state', { fault: textOf(e), kind: kindOf(e) ?? 'part' });
      } else broke(e);
      nothing(data);
    });
};
/**
 * The emulator failed in the middle of its work: a damaged file can do that, or a fault of its own. What
 * is in its memory now is nobody's guess, so nothing of it is saved, and the game is over.
 */
function broke(e: unknown) {
  console.error(e);
  paused = true;
  plan++;
  machine = null;
  letters = asking = null;
  say('state', { fault: textOf(e), kind: 'crash' });
}

/**
 * Out of sight a game stands still, unless it was opened or tuned to run in the background. It is
 * told, as a phone tells it of a call (hideNotify and pauseApp, then startApp and showNotify),
 * unless it was opened with `aside: false`; it gets a tenth of a second of its own time to take
 * the news before it stops.
 */
function sight(gone: boolean, running: boolean) {
  const now = gone && !running;
  const was = hidden;
  away = gone;
  background = running;
  if (machine && tell && now !== was && !paused) {
    machine.aside = now;
    if (now)
      for (let i = 0, end = clock + 100; i < 50 && clock < end; i++)
        clock = Math.min(end, clock + Math.max(machine.advance(clock, WORK), 1));
  }
  hidden = now;
  if (now !== was) rest();
}

// What the game asks of its host (core/port.blood). Files are kept here; the camera is the
// page's, which answers by `told`. This build has nothing else to ask for.
function serve(m: Machine, q: Ask) {
  const of = era;
  const answered = ([status, data]: Reply) => {
    if (q.id && m === machine && of === era) {
      m.answer(q.id, status, data);
      if (!paused && !hidden) next(-1);
    }
  };
  if (q.what >= 20 && q.what < 30 && files) files.serve(q).then(answered).catch(broke);
  else if (q.what >= 30 && q.what < 40) say('ask', { of, q: { ...q, data: null } });
  else answered([-1]);
}

function keep() {
  if (machine?.unsaved) {
    const d = machine.save();
    say('save', { data: d }, [d.buffer]);
  }
}

// Stopping and starting: saves go out, and time spent stopped does not count as played.
function rest() {
  last = 0;
  if (paused || hidden) {
    plan++;
    keep();
    if (loud) {
      loud = false;
      port?.postMessage('rest');
    }
  } else next(0);
}

// Runs `slice` in `ms` milliseconds; whatever was planned before is off. Under 4 ms a timer
// cannot be trusted, so that waits for the display's next picture; below 0 means at once.
// A page out of sight is shown no pictures, so there the timer has to do.
const beat = (f: () => void) =>
  'requestAnimationFrame' in self && !away ? requestAnimationFrame(f) : setTimeout(f, 4);
const now0 = new MessageChannel();
let go0: (() => void) | undefined;
now0.port1.onmessage = () => go0?.();
function next(ms: number) {
  const id = ++plan;
  const go = () => {
    if (id === plan)
      try {
        slice();
      } catch (e) {
        broke(e);
      }
  };
  slept = Math.max(ms, 0);
  if (ms < 0) {
    go0 = go;
    now0.port2.postMessage(0);
  } else if (ms < 4) beat(go);
  else setTimeout(go, ms);
}

// One turn of the game: brings it up to the present, shows what it drew, hands on its sound and
// decides when to look again. Nothing here depends on how often the display refreshes.
function slice() {
  let m = machine;
  if (!m || paused || hidden) return;
  const now = performance.now();
  if (round && dawn && round.laps >= (dawn.o.rounds ?? Infinity)) m = anew(m, dawn);
  // A stall (another tab, a breakpoint) is not played through; a sleep the game asked for is.
  const gone = last ? Math.min(now - last, slept + 80) : 16;
  last = now;
  const until = clock + gone * speed;
  const from = clock;
  const share = swift ? 0.95 : SHARE;
  let ahead = 0;
  let t = now;
  const press = round ? round.at(clock) : Infinity;
  for (;;) {
    let wait: number;
    let had = 0;
    // One millisecond of the phone's time, or up to when the game wants to run again.
    do {
      wait = m.advance(clock, portion);
      had += portion;
      const was = t;
      t = performance.now();
      if (t - was < 0.6) portion = Math.min(portion * 2, MOST);
      else if (t - was > 2) portion = Math.max(portion >> 1, LEAST);
    } while (wait <= 0 && t - now < ((had < WORK ? ALL : share) * (clock + 1 - from)) / speed);
    done += had;
    // While it is busy the phone's clock keeps up with the real one, even if a portion took longer than its millisecond.
    const at = wait > 0 ? clock + wait : Math.max(clock + 1, Math.min(from + (t - now) * speed, clock + 5));
    if (at >= until) {
      ahead = at - until;
      clock = until;
      break;
    }
    clock = at;
    if (t - now > SLICE) {
      ahead = -1;
      break;
    } // too slow for real time: the game runs late rather than jumping
  }
  for (let q; (q = m.ask());) serve(m, q);
  // Right away: a game may have started the sound already.
  for (let call; (call = m.foreign);) {
    const data = m.track(call);
    say('decode', { track: call, data }, [data.buffer]);
  }
  // Nobody looks at a game that runs on behind another page.
  if (m.frame !== seen && !away) {
    seen = m.frame;
    shown++;
    // Many games repaint the same picture over and over. Those cost nothing further.
    const px = m.picture();
    if (px) {
      draw(px, m);
      // Tell once when the game has drawn anything at all, and once when there is something to look at: many open on a black screen.
      if (!begun) {
        const a = new Uint32Array(px.buffer, px.byteOffset, px.length >> 2);
        if (a.some((x) => x !== a[0])) {
          begun = true;
          say('begun', {});
        }
      }
      if (!lively) {
        const a = new Uint32Array(px.buffer, px.byteOffset, px.length >> 2);
        const hues = new Set<number>();
        for (let i = 0; i < a.length && hues.size < 6; i += 7) hues.add(a[i] ?? 0);
        if (hues.size > 5) {
          lively = true;
          say('lively', {});
        }
      }
    }
  }
  if (m.faced !== faced) tellFace(m);
  const sound = m.audio();
  const sounding = m.sounding && heard && speed <= 1.01;
  if (sound && port && heard && speed <= 1.01) {
    if (idle) {
      idle = false;
      say('loud', {});
    }
    port.postMessage(sound, [sound.buffer]);
    loud = true;
  } else if (loud && !sounding) {
    loud = false;
    port?.postMessage('rest');
  }
  const buzz = m.vibrate;
  if (buzz > 0) say('buzz', { ms: buzz });
  if (now - polled > 200) poll(m, now);
  const took = performance.now() - now;
  busy += took;
  wakes++;
  if (took > worst) worst = took;
  if (paused) return; // the game ended or failed
  // Behind: carry on once waiting messages are through. Otherwise sleep until the game wants to
  // run, but not so long that sound runs dry or its state goes unwatched.
  next(ahead < 0 ? -1 : Math.min(ahead / speed, sounding ? BEAT : NAP, Math.max(4, press / speed)));
}

/** Has the game take what was typed. Its time runs ahead for that, its sound of that time is not heard. */
function spell() {
  if (!machine || !letters || (asking && letters.learning)) return;
  for (let ch; (ch = typed.shift());) clock = letters.type(machine, clock, ch);
  machine.audio();
  void machine.vibrate;
  last = performance.now();
  pressed = last;
  tries = 0;
  next(-1);
}
/** Finds out whether the game takes letters now, a few milliseconds at a time between its own work. */
function wonder(m: Machine, now: number) {
  if (!letters || asking || paused || hidden || round || keysDown.size || m.typing || m.faced) return;
  if (now - pressed < 450 || now - asked < (takes ? 1500 : Math.min(400 * 2 ** tries, 12000))) return;
  tries++;
  const it = (asking = letters.look(m, clock));
  const of = era;
  const step = () => {
    if (asking !== it || of !== era || !machine) return;
    let r: IteratorResult<void, boolean>;
    try {
      r = it.next();
    } catch {
      asking = null;
      letters = null;
      say('letters', { able: false, on: false });
      return;
    }
    if (!r.done) {
      setTimeout(step);
      return;
    }
    asking = null;
    asked = performance.now();
    if (r.value !== takes) {
      takes = r.value;
      say('letters', { able: true, on: takes });
    }
    if (typed.length) spell();
  };
  step();
}

/** Tells the page what is on the phone's own screen, with the images it has not seen. */
function tellFace(m: Machine) {
  faced = m.faced;
  const now = faced ? m.face : '';
  // Text the game would not have, such as a letter in a number, leaves the screen as it was: the page still has to hear.
  if (now === face && written === echoed) return;
  face = now;
  echoed = written;
  const said: unknown = now ? JSON.parse(now) : null;
  const f = isFace(said) ? said : null;
  const images: [number, Pixels][] = [];
  const used = new Set<number>();
  for (const [id, w, h] of f ? imagesOf(f) : []) {
    if (used.has(id)) continue;
    const px = m.image(id, w * h * 4);
    const old = pictures.get(id);
    used.add(id);
    // A game may draw on an image it has already put on the screen, or free one and get its number back.
    if (old?.length === px.length && old.every((b, i) => b === px[i])) continue;
    pictures.set(id, px);
    const out = new Uint8ClampedArray(px.length);
    for (let i = 0; i < px.length; i += 4) {
      out[i] = px[i + 2] ?? 0;
      out[i + 1] = px[i + 1] ?? 0;
      out[i + 2] = px[i] ?? 0;
      out[i + 3] = px[i + 3] ?? 0;
    }
    images.push([id, { w, h, px: out }]);
  }
  if (!f) pictures.clear();
  else for (const id of pictures.keys()) if (!used.has(id)) pictures.delete(id);
  say('screen', { face: f, images, n: written });
}

function poll(m: Machine, now: number) {
  const span = now - polled;
  polled = now;
  const { fault, ended, typing, url } = m;
  const [left, right] = m.softKeys;
  const current = JSON.stringify([fault, ended, left, right, typing]);
  if (current !== state) {
    state = current;
    say('state', {
      fault,
      ended,
      left,
      right,
      typing,
      ...(fault ? { kind: faultKind(fault) } : ended && { kind: 'ended' }),
    });
  }
  if (url) say('url', { url });
  say('stats', {
    fps: (shown * 1000) / span,
    load: busy / span,
    wakes: (wakes * 1000) / span,
    worst,
    work: done / span / WORK,
    clock,
    using: screen?.using ?? null,
    cost: screen?.cost ?? 0,
  });
  shown = 0;
  busy = 0;
  done = 0;
  wakes = 0;
  worst = 0;
  if (now - saved > 1500) {
    saved = now;
    keep();
  }
  wonder(m, now);
  if (fault || ended) {
    paused = true;
    keep();
  }
}
