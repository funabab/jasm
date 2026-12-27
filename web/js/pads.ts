// Game controllers: finds them, turns buttons and sticks into named inputs, rumbles them.

const XBOX = [
  'A',
  'B',
  'X',
  'Y',
  'LB',
  'RB',
  'LT',
  'RT',
  'View',
  'Menu',
  'LS',
  'RS',
  'Up',
  'Down',
  'Left',
  'Right',
  'Guide',
];
const SONY = [
  '✕',
  '○',
  '□',
  '△',
  'L1',
  'R1',
  'L2',
  'R2',
  'Create',
  'Options',
  'L3',
  'R3',
  'Up',
  'Down',
  'Left',
  'Right',
  'PS',
  'Touchpad',
];
const NINTENDO = [
  'B',
  'A',
  'Y',
  'X',
  'L',
  'R',
  'ZL',
  'ZR',
  '−',
  '+',
  'LS',
  'RS',
  'Up',
  'Down',
  'Left',
  'Right',
  'Home',
];
type Dir = 'up' | 'down' | 'left' | 'right';
/** The eight directions, from the right on with the clock. */
const DIRS: Dir[][] = [
  ['right'],
  ['down', 'right'],
  ['down'],
  ['down', 'left'],
  ['left'],
  ['up', 'left'],
  ['up'],
  ['up', 'right'],
];

export type Brand = 'PlayStation' | 'Nintendo' | 'Xbox' | 'Controller';
export function brand(id = ''): Brand {
  if (/054c|playstation|dual(sense|shock)|^wireless controller/i.test(id)) return 'PlayStation';
  if (/057e|joy-?con|switch|pro controller/i.test(id)) return 'Nintendo';
  if (/045e|xbox|xinput/i.test(id)) return 'Xbox';
  return 'Controller';
}
/** What is printed on the button behind an input name such as `b0` or `l-up`. */
export function inputName(input: string, id = ''): string {
  const make = brand(id);
  const names = make === 'PlayStation' ? SONY : make === 'Nintendo' ? NINTENDO : XBOX;
  // The DualShock 4 says Share where the DualSense says Create.
  if (input === 'b8' && /dualshock|05c4|09cc/i.test(id)) return 'Share';
  if (/^b\d+$/.test(input)) return names[+input.slice(1)] ?? `Button ${+input.slice(1) + 1}`;
  const m = /^([lr])-(\w+)$/.exec(input);
  if (m) return `${m[1] === 'l' ? 'Left' : 'Right'} stick ${m[2]}`;
  return input.replace(/^a(\d+)([+-])$/, (_, n: string, s: string) => `Axis ${+n + 1}${s}`);
}

type Hears = (input: string, down: boolean, pad: Gamepad, again?: boolean) => void;
type Side = 'l' | 'r';
export class Pads {
  /** From how far on a stick counts as pushed, 0 to 1, and which of the two have eight directions. */
  dead = 0.35;
  diagonals: Record<Side, boolean> = { l: true, r: true };
  readonly held = new Map<string, number>();
  private readonly on: Hears;
  private readonly changed: ((pad: Gamepad | undefined) => void) | undefined;
  /** What was down on each controller when it was read last, by its number. */
  private readonly last = new Map<number, Set<string>>();
  private readonly sticks = new Map<string, number>();
  /** When a direction that is held on is told again. */
  private readonly due = new Map<string, number>();
  /** The one used last. */
  private pad: Gamepad | undefined;
  private watching = false;
  /** `on(input, down, pad, again)` hears every change, and with `again` a direction that is held on, as a key repeats; `changed(pad)` which controller is in use, or none. `held`
   *  has every input that is down, with the time it went down, and is whole before the first change is told. */
  constructor(on: Hears, changed?: (pad: Gamepad | undefined) => void) {
    this.on = on;
    this.changed = changed;
    addEventListener('gamepadconnected', () => {
      this.watch();
      this.list();
    });
    addEventListener('gamepaddisconnected', (e) => {
      this.drop(e.gamepad.index);
      this.list();
    });
    if (this.connected().length) {
      this.watch();
      queueMicrotask(() => this.list());
    }
  }
  /** Reads the controllers at every picture of the display, for as long as there is one. */
  private watch() {
    if (this.watching) return;
    this.watching = true;
    const loop = () => {
      if (this.connected().length) {
        this.poll();
        requestAnimationFrame(loop);
      } else this.watching = false;
    };
    requestAnimationFrame(loop);
  }
  private connected() {
    return [...(navigator.getGamepads?.() ?? [])].filter((p): p is Gamepad => !!p?.connected);
  }
  /** The controller used last, as long as it is there. */
  private list() {
    const all = this.connected();
    this.changed?.(all.find((p) => p.index === this.pad?.index) ?? all[0]);
  }
  private drop(i: number) {
    const { pad } = this;
    const was = this.last.get(i) ?? [];
    this.last.delete(i);
    for (const input of was) this.held.delete(input);
    // Whatever was down came from a controller that was used.
    if (pad) for (const input of was) this.on(input, false, pad);
  }
  private poll() {
    const news: Parameters<Hears>[] = [];
    for (const p of this.connected()) {
      const now = this.read(p);
      const was = this.last.get(p.index) ?? new Set<string>();
      this.last.set(p.index, now);
      if (now.size && this.pad?.index !== p.index) {
        this.pad = p;
        this.list();
      }
      for (const x of was)
        if (!now.has(x)) {
          this.held.delete(x);
          news.push([x, false, p]);
        }
      const t = performance.now();
      for (const x of now) {
        if (!was.has(x)) {
          this.held.set(x, t);
          this.due.set(x, t + 420);
          news.push([x, true, p]);
        } else if (/^b1[2-5]$|^[lr]-/.test(x) && t >= (this.due.get(x) ?? Infinity)) {
          this.due.set(x, t + 110);
          news.push([x, true, p, true]);
        }
      }
    }
    for (const n of news) this.on(...n);
  }
  private read(p: Gamepad) {
    const out = new Set<string>();
    p.buttons.forEach((b, i) => {
      if (b.pressed || b.value > 0.35) out.add('b' + i);
    });
    this.stick(out, p, 'l', p.axes[0] ?? 0, p.axes[1] ?? 0);
    if (p.mapping === 'standard') this.stick(out, p, 'r', p.axes[2] ?? 0, p.axes[3] ?? 0);
    else {
      // Unknown layouts: other axes count as buttons, except a hat switch, which is the d-pad.
      for (let i = 2; i < p.axes.length; i++) {
        const v = p.axes[i] ?? 0;
        if (i === 9) {
          if (v >= -1.01 && v <= 1.01)
            this.eight(out, (Math.round((v + 1) * 3.5) + 6) % 8, { up: 'b12', down: 'b13', left: 'b14', right: 'b15' });
        } else if (Math.abs(v) > 0.6 && Math.abs(v) < 1) out.add(`a${i}${v > 0 ? '+' : '-'}`);
      }
    }
    return out;
  }
  /** A stick as four directions. It takes a longer push to start than to hold, so it cannot flutter. */
  private stick(out: Set<string>, p: Gamepad, side: Side, x: number, y: number) {
    const key = p.index + side;
    const was = this.sticks.get(key);
    const far = Math.hypot(x, y);
    if (far < (was === undefined ? this.dead : this.dead * 0.7)) {
      this.sticks.delete(key);
      return;
    }
    const parts = this.diagonals[side] ? 8 : 4;
    const turn = (Math.atan2(y, x) / (2 * Math.PI)) * parts;
    let s = ((Math.round(turn) % parts) + parts) % parts;
    if (was !== undefined && s !== was) {
      let off = Math.abs(turn - was) % parts;
      off = Math.min(off, parts - off);
      if (off < 0.6) s = was; // near the line between two directions: stay
    }
    this.sticks.set(key, s);
    this.eight(out, this.diagonals[side] ? s : s * 2, {
      up: side + '-up',
      down: side + '-down',
      left: side + '-left',
      right: side + '-right',
    });
  }
  private eight(out: Set<string>, s: number, names: Record<Dir, string>) {
    for (const d of DIRS[s] ?? []) out.add(names[d]);
  }
  rumble(ms: number, strength = 1): void {
    const { pad } = this;
    const a = pad && this.connected().find((p) => p.index === pad.index)?.vibrationActuator;
    a?.playEffect?.('dual-rumble', {
      duration: Math.min(ms, 1500),
      strongMagnitude: 0.75 * strength,
      weakMagnitude: 0.55 * strength,
    })?.catch?.(() => {});
  }
}
