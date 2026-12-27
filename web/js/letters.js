// Typing with a real keyboard into games that have letters on the number keys, and draw their own
// name entry instead of using the phone's.
//
// Such a game holds a table, ABC for the 2, DEF for the 3 and so on, and shows the letter somebody
// gets by pressing a key once, twice or three times. Three things follow from that:
//
//   has(jar)        whether there is such a table in the game's files at all
//   letters.look()  whether the game takes letters now. The machine is copied twice, in one copy the
//                   table says other letters, and in both the 2 is pressed. If the two pictures differ,
//                   the letter is on the screen. The game itself notices nothing of this.
//   letters.type()  presses the right key the right number of times, with the game's time running
//                   ahead as far as the presses need. How long a press has to be, how long to wait
//                   between two letters of one key, and which key erases, is tried out on copies too.
//
// It runs where the machine is (worker.js) and works in Node alike.
import { Machine } from './core.js';

const KEYS = ['ABC', 'DEF', 'GHI', 'JKL', 'MNO', 'PQRS', 'TUV', 'WXYZ'];
const TWO = 50;
const code = (c) => c.charCodeAt(0);

// ---------------------------------------------------------------- the game's files
/** The files of a zip that `want` asks for, unpacked. */
async function* files(zip, want) {
  const b = new Uint8Array(zip);
  const d = new DataView(b.buffer, b.byteOffset, b.length);
  let end = b.length - 22;
  while (end >= 0 && d.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) return;
  for (
    let at = d.getUint32(end + 16, true), n = d.getUint16(end + 10, true);
    n-- && d.getUint32(at, true) === 0x02014b50;
  ) {
    const how = d.getUint16(at + 10, true);
    const size = d.getUint32(at + 20, true);
    const long = d.getUint16(at + 28, true);
    const from = d.getUint32(at + 42, true);
    const name = new TextDecoder().decode(b.subarray(at + 46, at + 46 + long));
    const full = d.getUint32(at + 24, true);
    at += 46 + long + d.getUint16(at + 30, true) + d.getUint16(at + 32, true);
    if (!want(name, full)) continue;
    const start = from + 30 + d.getUint16(from + 26, true) + d.getUint16(from + 28, true);
    const data = b.subarray(start, start + size);
    try {
      yield how
        ? new Uint8Array(
            await new Response(
              new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')),
            ).arrayBuffer(),
          )
        : data;
    } catch {
      /* a broken file has no table */
    }
  }
}
// In text: abc, then something else than d. In code: a, b and c one after the other, put into an array.
const TEXT = [
  /abc(?!d)/i,
  /(?<!c)def(?!g)/i,
  /(?<!f)ghi(?!j)/i,
  /(?<!i)jkl(?!m)/i,
  /(?<!l)mno(?!p)/i,
  /(?<!s)tuv(?!w)/i,
];
const CODE = ['a', 'd', 'g', 'j', 'm', 't'].map((c) => {
  const x = (k) => {
    const hex = (v) => '\\x' + v.toString(16).padStart(2, '0');
    const n = code(c) + k;
    return `\\x10[${hex(n)}${hex(n - 32)}]`;
  }; // bipush
  return new RegExp(`${x(0)}[^]{1,5}?${x(1)}[^]{1,5}?${x(2)}(?![^]{1,5}?${x(3)})`);
});
/** Whether the game's files have the letters of the number keys. */
export async function has(jar) {
  for await (const b of files(
    jar,
    (n, size) => size < 400000 && !/\.(png|gif|jpe?g|midi?|mmf|wav|amr|mp3|m3g|mbac|mtra)$|^META-INF/i.test(n),
  )) {
    // Two bytes to a letter are read as one, a zero left out.
    let s = '';
    for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
    if (/a\0b\0c/i.test(s)) s += s.replace(/\0/g, '');
    if (TEXT.every((r) => r.test(s)) || CODE.every((r) => r.test(s))) return true; // all in one file: letters by chance are not
  }
  return false;
}

// ---------------------------------------------------------------- the game at play
const WORK = 20000;
const SLICE = 8; // what a phone does in a millisecond, and how long to work at a time, as in worker.js
/** Runs a machine for `ms` of its time and answers its clock then. A generator: it stops whenever it has worked for SLICE milliseconds. */
function* run(m, clock, ms) {
  const end = clock + ms;
  for (let t = performance.now(); clock < end;) {
    const w = m.advance(clock, WORK);
    clock = Math.min(end, clock + (w > 0 ? w : 1));
    if (performance.now() - t > SLICE) {
      yield;
      t = performance.now();
    }
  }
  return clock;
}
/** Goes through a generator in one go. */
export function through(g) {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
}
const PRESS = [
  [150, 100],
  [220, 160],
];
const ERASERS = [-8, 35, 42, -11, -6, -7];
const TAKEN = 2600; // after this long every game has taken the last letter

export class Letters {
  constructor() {
    this.copies = [];
    this.lead = null;
    this.speed = 0;
    this.between = 0;
    this.pause = 1500;
    this.eraser = null;
    this.big = true;
    this.last = 0;
    this.free = 0;
    this.until = 0;
    this.on = false;
    this.learning = false;
  }

  /** What the machine was when `look` was called, for copies to begin from. */
  #hold(m, clock) {
    this.was = m.snapshot();
    this.clock = clock;
  }
  /** A copy of it in place `i`, with the letters of `other` where the table has others. */
  #copy(i, other) {
    const s = this.was;
    const c = (this.copies[i] = this.copies[i]?.refill(s) ?? Machine.restore(s));
    c.still();
    c.clock = this.clock;
    if (other) {
      const u = new Uint16Array(c.x.memory.buffer);
      for (const [at, ch] of other) u[at] = ch;
    }
    return c;
  }
  /** The places in memory where the table has a letter. */
  #find() {
    const b = this.was.memory;
    const d = new DataView(b.buffer, b.byteOffset, b.length);
    const runs = KEYS.map(() => []);
    for (let at = 8; at < b.length;) {
      const page = d.getUint32(at, true);
      const n = d.getUint32(at + 4, true) * 2048;
      const u = new Uint16Array(b.buffer, b.byteOffset + at + 8, n);
      const from = page * 2048;
      for (let i = 0; i < n - 2; i++) {
        const c = u[i] & ~32;
        // The first letter of a key, the next one after it, and both in the same case.
        if (c < 65 || c > 87 || u[i] > 122 || u[i + 1] !== u[i] + 1) continue;
        const k = KEYS.findIndex((x) => code(x) === c);
        if (k < 0) continue;
        const small = u[i] & 32;
        const word = KEYS[k];
        let long = 2;
        while (long < word.length && u[i + long] === (code(word[long]) | small)) long++;
        if (long < 3 || (long === word.length && u[i + long] === u[i] + long && k < 7) || (i && u[i - 1] === u[i] - 1))
          continue;
        runs[k].push({ at: from + i, long, small: !!small, before: i ? u[i - 1] : 0, after: u[i + long] });
      }
      at += 8 + n * 2;
    }
    return runs.every((r) => r.length) ? runs : null;
  }
  // Steps for a copy: presses, and time that goes by. `look` compares the pictures after it.
  #tap(key, n = 1, how = this.speed) {
    const [hold, gap] = PRESS[how];
    return function* (c) {
      for (let i = 0; i < n; i++) {
        c.key(key, 1);
        c.clock = yield* run(c, c.clock, hold);
        c.key(key, 0);
        c.clock = yield* run(c, c.clock, gap);
      }
    };
  }
  #wait(ms, look) {
    return Object.assign(
      function* (c) {
        c.clock = yield* run(c, c.clock, ms);
      },
      { look },
    );
  }
  /** Does `act` in two copies, one of which has other letters at the `places`. Whether that could be seen at each step with a `look`. */
  *#compare(places, act) {
    const a = this.#copy(0);
    yield;
    const b = this.#copy(1, places);
    const out = [];
    for (const step of act) {
      yield* step(a);
      yield* step(b);
      if (!step.look) continue;
      const x = new Uint32Array(a.pixels().buffer);
      const y = new Uint32Array(b.pixels().buffer);
      let i = 0;
      while (i < x.length && x[i] === y[i]) i++;
      out.push(i < x.length);
      if (i < x.length && step.look === 'enough') break;
    }
    return out;
  }
  /** Letters that are not the table's, at the `n`th place of every such run. */
  #other(runs, n) {
    return runs.map((r) => [r.at + n, (n ? 75 : 87) | (r.small ? 32 : 0)]);
  }

  /**
   * Whether the game takes letters now: `on`. A generator, which stops between two copies, so that
   * the game itself can go on meanwhile. The first time it says yes it finds out how to type here.
   */
  *look(m, clock) {
    this.#hold(m, clock);
    this.runs = this.#find();
    let on = false;
    if (this.runs) {
      yield;
      const two = this.runs[0];
      const all = [0, 1, 2].flatMap((n) => this.#other(two, n));
      // Twice, since in some games the digit comes before the letters.
      const press = [
        this.#tap(TWO),
        this.#wait(100, 'enough'),
        this.#tap(TWO),
        this.#wait(100, 'enough'),
        this.#wait(1500, 'enough'),
      ];
      on = (yield* this.#compare(all, press)).some(Boolean);
      // A name may have all the letters it can have: then with one fewer.
      if (!on && this.on && this.eraser)
        on = (yield* this.#compare(all, [this.#tap(this.eraser), ...press])).some(Boolean);
      if (on && this.lead === null) {
        this.learning = true;
        yield* this.#learn();
        this.learning = false;
        on = this.lead !== null;
      }
    }
    this.was = null;
    return (this.on = on);
  }
  /** Whether typing these letters, places in the runs of [key, place], leaves them all on the screen once the game has taken them; what it shows only while one is being chosen does not count. */
  *#takes(word, set, how, between, pause, late = 0) {
    const act = late ? [this.#wait(late)] : [];
    let was = 0;
    for (const [k, n] of word) {
      if (was) act.push(this.#wait(k === was - 1 ? pause : between));
      act.push(this.#tap(TWO + k, this.lead + 1 + n, how));
      was = k + 1;
    }
    act.push(this.#wait(TAKEN, 'yes'));
    for (const [k, n] of word) {
      if (!(yield* this.#compare(this.#other(set(k), n), act))[0]) return false;
      yield;
    }
    return true;
  }
  *#learn() {
    const of = (small) => (k) => this.runs[k].filter((r) => r.small === small);
    const take = [this.#wait(TAKEN, 'yes')];
    // How many presses for an A, and in which case.
    find: for (const how of [0, 1])
      for (const lead of [0, 1, 2])
        for (const small of [false, true]) {
          if (!of(small)(0).length) continue;
          yield;
          if ((yield* this.#compare(this.#other(of(small)(0), 0), [this.#tap(TWO, lead + 1, how), ...take]))[0]) {
            this.lead = lead;
            this.big = !small;
            this.speed = how;
            break find;
          }
        }
    if (this.lead === null) return;
    const set = of(!this.big);
    const A = [0, 0];
    const C = [0, 2];
    const D = [1, 0];
    // Two letters after each other have to come out. They do not if the first press did something
    // else, such as closing what somebody says: then it is tried anew at the next look.
    if (!(yield* this.#takes([C, D], set, this.speed, 1500))) {
      this.lead = null;
      return;
    }
    // Presses have to count wherever in the game's own round of work they come. Quicker ones are not
    // tried: the time runs ahead anyway, and a press lost once in thirty names is one too many.
    if (this.speed < PRESS.length - 1)
      for (const late of [29, 58, 87])
        if (!(yield* this.#takes([C], set, this.speed, 0, 0, late))) {
          this.speed++;
          break;
        }
    // The wait before another key, and the one after which the same key begins another letter.
    this.between = 1500;
    for (const ms of [0, 150, 400, 800])
      if (yield* this.#takes([C, D], set, this.speed, ms)) {
        this.between = Math.round(ms * 1.2);
        break;
      }
    this.pause = 2600;
    for (const ms of [350, 600, 900, 1200, 1600])
      if (yield* this.#takes([C, A], set, this.speed, 0, ms)) {
        this.pause = Math.round(ms * 1.2);
        break;
      }
    // What takes the letter away again, and leaves the game where it takes another.
    for (const k of ERASERS) {
      yield;
      const [had, holds, again] = yield* this.#compare(
        [...this.#other(set(0), 0), ...this.#other(of(this.big)(0), 0)],
        [
          this.#tap(TWO, this.lead + 1),
          ...take,
          this.#tap(k),
          this.#wait(300, 'yes'),
          this.#tap(TWO, this.lead + 1),
          ...take,
        ],
      );
      if (had && !holds && again) {
        this.eraser = k;
        break;
      }
    }
  }

  /** Which key, and how often, for a character; null when the game has none. */
  presses(ch) {
    if (ch === '\b') return [this.eraser ?? -8, 1];
    if (ch === '#' || ch === '*') return [code(ch), 1]; // the game may say that one of them does something
    const lead = this.lead ?? 0;
    const up = code(ch.toUpperCase());
    const k = KEYS.findIndex((w) => w.includes(String.fromCharCode(up)));
    if (k >= 0) return [TWO + k, lead + 1 + KEYS[k].indexOf(String.fromCharCode(up))];
    if (/[2-9]/.test(ch)) {
      const r = this.runs?.[+ch - 2].find(
        (way) => way.small !== this.big && (way.before === code(ch) || way.after === code(ch)),
      );
      return r ? [code(ch), r.before === code(ch) ? lead : lead + 1 + r.long] : null;
    }
    return ch === ' ' ? [48, lead ? 2 : 1] : ch === '0' ? [48, lead ? 1 : 2] : ch === '1' ? [49, 1] : null;
  }
  /** Types a character into the machine and answers its clock afterwards. */
  type(m, clock, ch) {
    return through(this.#type(m, clock, ch));
  }
  *#type(m, clock, ch) {
    const p = this.presses(ch);
    if (!p) return clock;
    const [key, n] = p;
    const [hold, gap] = PRESS[this.speed];
    const due = key === this.last ? this.until : this.free;
    if (clock < due) clock = yield* run(m, clock, due - clock);
    for (let i = 0; i < n; i++) {
      m.key(key, 1);
      clock = yield* run(m, clock, hold);
      m.key(key, 0);
      clock = yield* run(m, clock, gap);
    }
    this.last = ch === '\b' ? 0 : key;
    this.free = clock + this.between;
    this.until = clock + this.pause;
    return clock;
  }
  /** Lets go of the copies. */
  close() {
    for (const c of this.copies) c?.close();
    this.copies = [];
  }
}
