// The game section, a handheld in the middle of the page: a random popular game plays by itself,
// the keys beside it go down as it does, and a hand taps a large Play key (hand.ts) until the
// visitor clicks or presses a key. The rest of a phone's keys come on demand.
import { showcase, games, presses, volume, KEYBOARD, PAD, Pads } from './emulator.ts';
import type { Phase, ShowGame, Showcase } from './emulator.ts';
import { dissolve } from '../shared/dither.ts';
import { hand } from './take-over-hand.ts';
import { glow } from './game-glow.ts';
import { runnerSquares, EYE_COLOUR } from '../shared/runner.ts';
import { readItem, writeItem, localStore } from '../emulator/storage/web-storage.ts';
import { BROWSER_REQUIREMENTS } from '../shared/errors.ts';
import { isPhoneKey } from '../emulator/player/keys.ts';
import type { PhoneKey } from '../emulator/player/keys.ts';
import { isNumber } from '../shared/guards.ts';
import { getContext2d } from '../shared/canvas.ts';
import { $$, $ as get, getElementOf } from '../shared/dom.ts';

// The mark (runner.ts) in dots, four to a square: it fills as the game arrives, from the end of its
// trail to its face, with a loose front, and blinks while the game starts.
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
function cells(svg: SVGSVGElement) {
  const out: [when: number, cell: SVGRectElement][] = [];
  const all = runnerSquares();
  const left = 4;
  for (let y = 0; y < 12; y++)
    for (let x = 0; x < 18; x++) {
      const colour = all.findLast(
        ([a, b, w, h]) => x / 2 - left >= a && x / 2 - left < a + w && y / 2 >= b && y / 2 < b + h,
      )?.[4];
      if (!colour) continue;
      const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      for (const [k, v] of Object.entries({ x, y, width: 1, height: 1, fill: colour })) r.setAttribute(k, String(v));
      if (colour === EYE_COLOUR) {
        r.classList.add('eye');
        if (y < 5) r.classList.add('lid');
      }
      svg.append(r);
      out.push([x + BAYER[(y % 4) * 4 + (x % 4)]! / 3, r]);
    }
  return out.sort((a, b) => a[0] - b[0]).map(([, r]) => r);
}
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const kb = (n: number) => `${Math.max(1, Math.round(n / 1024))} KB`;

/** `taken`: the visitor plays. */
type State = 'idle' | 'taken' | Phase['name'];

export function start(section: HTMLElement): void {
  const $ = (q: string) => get(q, section);
  const screen = $('.screen');
  const more = $('.pad-open');
  const holder = $('.holder');
  const veil = { what: $('.veil-what'), more: $('.veil-more') };
  const title = $('.now-name');
  const maker = $('.now-maker');
  const drop = cells(getElementOf(SVGSVGElement, '.fill', section));
  let game: ShowGame | null = null;
  let state: State = 'idle';
  let visible = false;
  let s: Showcase | null = null;

  // The game comes out from behind its loading screen dot by dot, and goes behind it the same way.
  const cover = $('.veil');
  function set(next: State) {
    const open = (n: State) => n === 'playing' || n === 'taken';
    const was = open(state);
    state = next;
    // Only a start that comes after a game that was played keeps its picture; a fetch or a fault shows itself.
    if (section.classList.contains('resume') && next !== 'starting') {
      section.classList.remove('resume');
      dissolve(cover, !open(next), 0);
      void dissolve(last, false, open(next) ? 420 : 0).then(() => {
        last.hidden = !section.classList.contains('resume');
      });
      section.dataset.state = next;
      says();
      return;
    }
    section.dataset.state = next;
    if (open(next) !== was) dissolve(cover, was, 900);
    says();
  }
  function shape(g: ShowGame) {
    const [w = 240, h = 320] = g.screen.split('x').map(Number);
    screen.style.setProperty('--ar', String(w / h));
  }
  function named(g: ShowGame | null) {
    title.textContent = g?.title ?? '\u00a0';
  }
  function tell(what: string, part: number | null, detail: string) {
    veil.what.textContent = what;
    drop.forEach((c, i) => c.classList.toggle('on', part !== null && i < Math.max(1, part * drop.length)));
    veil.more.textContent = detail;
  }

  const offer = hand($('.over'), () => take());
  const light = glow(getElementOf(HTMLCanvasElement, '.glow', section), screen);
  function says() {
    const mine = state === 'taken';
    const on = mine || state === 'playing';
    offer(state === 'playing');
    light(mine ? 'mine' : on ? 'demo' : '');
    if (state !== 'playing') demo.stop();
    if (mine) enter();
    else leave();
    maker.textContent = !game ? '\u00a0' : on && !mine ? `${game.maker ?? ''} · Running live` : (game.maker ?? '');
    $('.take').setAttribute('aria-label', `Play ${game?.title ?? ''}`);
  }
  /** The visitor takes over: the release of a key nobody held ends the demo and does nothing else. */
  function take() {
    if (state !== 'playing' || !s?.player) return;
    hear();
    s.player.pause(false);
    s.player.post('key', { code: 35, down: false });
    screen.focus({ preventScroll: true });
  }

  // The preview is silent; whoever plays hears the game. It is asked for right in the click or key
  // press, without which browsers give no sound. Closing ends the game that was heard.
  const LOUD = 0.7;
  const noise = $('.sound');
  let heard: Showcase['player'] = null;
  let quiet = readItem(localStore, 'play-quiet', isNumber) === 1;
  noise.setAttribute('aria-pressed', String(!quiet));
  function hear() {
    if (!s?.player || heard === s.player) return;
    heard = s.player;
    volume(quiet ? 0 : LOUD);
    void heard.listen();
  }
  noise.addEventListener('click', () => {
    quiet = !quiet;
    writeItem(localStore, 'play-quiet', +quiet);
    noise.setAttribute('aria-pressed', String(!quiet));
    volume(quiet ? 0 : LOUD);
  });

  // Focus: whoever plays has the game for themselves. It fills the window, the page around it goes
  // dark in dots, does not scroll and cannot be reached. Close, Escape or the browser's way back
  // end it, and the game goes on playing by itself.
  const wrap = $('.wrap');
  const dark = $('.dark');
  const shut = $('.close');
  const root = document.documentElement;
  let zen = false;
  let pushed = false;
  let off: HTMLElement[] = [];
  /** Lays the section out anew; the game goes to its new place in five steps, the rest comes in dots. */
  function relay(change: () => void) {
    const a = screen.getBoundingClientRect();
    change();
    const b = screen.getBoundingClientRect();
    if (reduced.matches) return;
    screen.animate(
      [
        {
          transformOrigin: '0 0',
          transform: `translate(${a.x - b.x}px, ${a.y - b.y}px) scale(${a.width / b.width}, ${a.height / b.height})`,
        },
        { transformOrigin: '0 0', transform: 'none' },
      ],
      { duration: 300, easing: 'steps(5)' },
    );
    for (const q of ['.cross', '.pad', '.now']) dissolve($(q), true, 420);
  }
  function enter() {
    if (zen) return;
    zen = true;
    section.style.height = `${section.offsetHeight}px`; // the page keeps its length
    root.style.paddingRight = `${innerWidth - root.clientWidth}px`;
    root.classList.add('still');
    relay(() => section.classList.add('zen', 'above'));
    dark.hidden = false;
    dissolve(dark, true, 420);
    hear();
    for (const b of [shut, more, noise]) {
      b.hidden = false;
      dissolve(b, true, 420);
    }
    off = [];
    for (let el = section, up = el.parentElement; up && el !== document.body; el = up, up = el.parentElement)
      off.push(...$$(':scope > *', up).filter((x) => x !== el && !x.inert));
    for (const el of off) el.inert = true;
    for (const [k, v] of [
      ['role', 'dialog'],
      ['aria-modal', 'true'],
      ['aria-label', game?.title ?? 'Game'],
    ] as const)
      wrap.setAttribute(k, v);
    history.pushState({ zen: true }, '');
    pushed = true;
    screen.focus({ preventScroll: true });
  }
  function leave() {
    if (!zen) return;
    zen = false;
    for (const el of off) el.inert = false;
    for (const k of ['role', 'aria-modal', 'aria-label']) wrap.removeAttribute(k);
    whole(false);
    shut.hidden = more.hidden = noise.hidden = true;
    volume(0);
    relay(() => {
      section.classList.remove('zen');
      section.style.removeProperty('height');
    });
    root.classList.remove('still');
    root.style.removeProperty('padding-right');
    void dissolve(dark, false, 360).then(() => {
      if (!zen) {
        dark.hidden = true;
        section.classList.remove('above');
      }
    });
    screen.focus({ preventScroll: true });
    if (pushed) {
      pushed = false;
      history.back();
    }
  }
  /** Out of the focus: the same game plays by itself again. */
  const last = getElementOf(HTMLCanvasElement, '.last', section);
  /** The last picture stands until the game is back, so that it seems to go on. */
  function keep() {
    const from = holder.querySelector('canvas');
    if (!from?.width) return;
    last.width = from.width;
    last.height = from.height;
    try {
      getContext2d(last).drawImage(from, 0, 0);
    } catch {
      return;
    }
    last.hidden = false;
    dissolve(last, true, 0);
    section.classList.add('resume');
  }
  const close = () => {
    if (zen) {
      keep();
      leave();
      void s?.open(game ?? undefined);
    }
  };
  shut.addEventListener('click', close);
  addEventListener('popstate', () => {
    if (zen) {
      pushed = false;
      close();
    }
  });

  // The keys go down on the page as the demo presses them in the game: the same presses, the same clock.
  const CODES: Record<string, PhoneKey> = {
    '-1': 'up',
    '-2': 'down',
    '-3': 'left',
    '-4': 'right',
    '-5': 'fire',
    '-6': 'softl',
    '-7': 'softr',
    35: 'hash',
    42: 'star',
  };
  const ALSO: Record<string, PhoneKey> = { 2: 'up', 4: 'left', 5: 'fire', 6: 'right', 8: 'down' };
  const demo = (() => {
    let due: ReturnType<typeof presses> = [];
    let span = 0;
    let t = 0;
    let k = 0;
    let before = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const lit = new Map<number, number>();
    const show = (code: number, on: boolean) => {
      const n = CODES[code] ?? String.fromCharCode(code);
      for (const name of [n, ALSO[n]])
        if (name) $$(`[data-key="${name}"]`, section).forEach((b) => b.classList.toggle('demo', on));
    };
    function step() {
      const now = performance.now();
      if (visible && !document.hidden) t += Math.min(120, now - before);
      before = now;
      if (t >= span) {
        t -= span;
        k = 0;
      }
      for (let next = due[k]; next && next[0] <= t; next = due[++k]) {
        const [, code, on] = next;
        if (on) {
          show(code, true);
          lit.set(code, now);
        } else {
          const wait = 170 - (now - (lit.get(code) ?? 0));
          if (wait > 0) {
            const at = lit.get(code);
            setTimeout(() => {
              if (lit.get(code) === at) show(code, false);
            }, wait);
          } else show(code, false);
        }
      }
      timer = setTimeout(step, 30);
    }
    return {
      start(o: ShowGame['opening']) {
        this.stop();
        if (!o?.again || reduced.matches) return;
        due = presses(o.again);
        span = o.span ?? Infinity;
        t = k = 0;
        before = performance.now();
        step();
      },
      stop() {
        clearTimeout(timer);
        lit.clear();
        $$('.demo', section).forEach((b) => b.classList.remove('demo'));
      },
    };
  })();

  // Each phase of getting a game into play; progress is drawn at most once a frame, and a
  // failure is held a moment before the next game shows.
  let pending: Phase | null = null;
  let frame = 0;
  let holdUntil = 0;
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  function phase(d: Phase) {
    if (d.name === 'failed' || d.name === 'broken') {
      cancelAnimationFrame(frame);
      frame = 0;
      pending = null;
      draw(d);
      return;
    }
    pending = d;
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (!pending) return;
        const wait = holdUntil - performance.now();
        if (wait > 0) {
          if (!holdTimer)
            holdTimer = setTimeout(() => {
              holdTimer = undefined;
              if (pending) phase(pending);
            }, wait);
          return;
        }
        const next = pending;
        pending = null;
        draw(next);
      });
  }
  function draw({ name, game: g, progress: part = 0, kind }: Phase) {
    if (!g) return; // every phase is one of a game
    if (g !== game) {
      game = g;
      shape(g);
      named(g);
    }
    if (name === 'fetching') {
      set('fetching');
      tell(g.title, part, `${kb(part * g.size)} of ${kb(g.size)}`);
    } else if (name === 'starting') {
      set('starting');
      tell(g.title, 1, 'Starting');
    } // all is here: full, and it blinks
    else if (name === 'playing') {
      set('playing');
      demo.start(g.opening);
      s?.player?.pause(reduced.matches || !visible);
    } else if (name === 'failed') {
      set('failed');
      holdUntil = performance.now() + 1600;
      tell(g.title, null, navigator.onLine ? 'Didn’t arrive. Trying another game.' : 'Offline. Trying another game.');
    } else if (name === 'broken') {
      set('broken');
      named(null);
      if (kind === 'browser-too-old') tell('This browser can’t run the player.', null, BROWSER_REQUIREMENTS);
      else if (navigator.onLine) tell('The player did not load.', null, 'Load the page again.');
      else tell('No connection.', null, 'Connect, then load the page again.');
    }
  }

  // While developing, see one state without the engine: ?state=fetching|starting|failed|broken
  const forced = import.meta.env.DEV && new URLSearchParams(location.search).get('state');
  if (forced && forced !== 'playing') {
    void games().then((list) => {
      const g = list[Math.floor(Math.random() * list.length)] ?? null;
      const shows: Record<string, () => void> = {
        fetching: () => draw({ name: 'fetching', game: g, progress: 0.42 }),
        starting: () => draw({ name: 'starting', game: g, progress: 0.8 }),
        failed: () => draw({ name: 'failed', game: g }),
        broken: () => draw({ name: 'broken', game: g, kind: 'browser-too-old' }),
      };
      shows[forced]?.();
    });
    return;
  }

  s = showcase(holder);
  s.on('phase', phase);
  s.on('taken', () => set('taken'));
  void s.open();

  // Out of sight, the game stands still.
  new IntersectionObserver(
    ([e]) => {
      visible = !!e?.isIntersecting;
      if (state === 'taken' || (state === 'playing' && !reduced.matches)) s.player?.pause(!visible);
    },
    { threshold: 0.15 },
  ).observe(screen);

  // ---------------------------------------------------------------- the whole keypad
  const pad = $('.pad');
  const ROWS: PhoneKey[][] = [
    ['softl', 'fire', 'softr'],
    ['1', '2', '3'],
    ['4', '5', '6'],
    ['7', '8', '9'],
    ['star', '0', 'hash'],
  ];
  const NAME: Partial<Record<PhoneKey, string>> = {
    softl: 'Left soft key',
    softr: 'Right soft key',
    fire: 'OK',
    star: 'Star',
    hash: 'Hash',
  };
  const FACE: Partial<Record<PhoneKey, string>> = { fire: 'OK', star: '*', hash: '#' };
  const extra: HTMLElement[] = [];
  for (const k of ROWS.flat()) {
    const b = document.createElement('button');
    b.className = 'key';
    b.type = 'button';
    b.dataset.key = k;
    b.setAttribute('aria-label', NAME[k] ?? k);
    if (k.startsWith('soft')) b.append(document.createElement('s'));
    else b.textContent = FACE[k] ?? k;
    if (k !== 'fire') {
      b.style.visibility = 'hidden';
      extra.push(b);
    }
    pad.append(b);
  }
  // OK keeps its place, the others come around it. (On phones they take no room until then.)
  const full = () => section.classList.contains('padded');
  const words = $('.pad-open > :last-child');
  function whole(on: boolean) {
    if (on === full()) return;
    section.classList.toggle('padded', on);
    more.setAttribute('aria-expanded', String(on));
    words.textContent = on ? 'Fewer keys' : 'All keys';
    for (const b of extra) dissolve(b, on, on ? 420 : 0);
  }
  more.addEventListener('click', () => {
    const on = !full();
    whole(on);
  });
  // Pressed with the mouse or a finger, the switches give the keys back to the game: Enter is OK, not the switch again.
  for (const b of [more, noise])
    b.addEventListener('click', (e) => {
      if (e.detail) screen.focus({ preventScroll: true });
    });

  // ---------------------------------------------------------------- keys
  const held = new Set<string>();
  function key(name: PhoneKey, by: string, on: boolean) {
    if (!s?.player) return;
    if (on) held.add(by + name);
    else if (!held.delete(by + name)) return;
    $$(`[data-key="${name}"]`, section).forEach((b) => b.classList.toggle('held', on));
    if (on) hear();
    if (on && s.player.isPaused && visible) s.player.pause(false);
    s.player.press(name, by, on);
  }
  // Before the focus, a key means the game only when it stands in view and the page is at rest:
  // who scrolls with the arrows goes past it. In the focus every key is the game's.
  let scrolled = 0;
  addEventListener(
    'scroll',
    () => {
      scrolled = performance.now();
    },
    { passive: true },
  );
  const active = () => visible && (zen || (state === 'playing' && performance.now() - scrolled > 500));
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (zen && e.code === 'Escape') {
      e.preventDefault();
      close();
      return;
    }
    const k = KEYBOARD[e.code];
    const t = e.target;
    if (!(t instanceof Element)) return;
    const button = t.closest('button');
    if (!k || (button && k === 'fire' && !button.dataset.key)) return;
    // A key held down repeats: what the game has, the page must not get.
    if (e.repeat) {
      if (zen || held.has(e.code + k)) e.preventDefault();
      return;
    }
    if (
      !active() ||
      (!zen && t.closest('a,input,select,dialog,summary,.snake,.picture')) ||
      (button && !section.contains(button))
    )
      return;
    e.preventDefault();
    key(k, e.code, true);
  });
  addEventListener('keyup', (e) => {
    const k = KEYBOARD[e.code];
    if (k && held.has(e.code + k)) {
      e.preventDefault();
      key(k, e.code, false);
    }
  });
  for (const el of $$('[data-key]', section)) {
    const k = el.dataset.key;
    if (!isPhoneKey(k)) continue;
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      key(k, 'p' + e.pointerId, true);
    });
    const up = (e: PointerEvent) => key(k, 'p' + e.pointerId, false);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
    el.addEventListener('keydown', (e) => {
      if ((e.code === 'Enter' || e.code === 'Space') && !e.repeat) {
        e.preventDefault();
        key(k, 'focus', true);
      }
    });
    el.addEventListener('keyup', (e) => {
      if (e.code === 'Enter' || e.code === 'Space') key(k, 'focus', false);
    });
    el.addEventListener('blur', () => key(k, 'focus', false));
  }
  new Pads((input, on) => {
    const k = PAD[input];
    if (isPhoneKey(k) && (active() || !on)) key(k, input, on);
  });
}
