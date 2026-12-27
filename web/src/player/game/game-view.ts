// The game screen: the game in the middle of one dark ground, its soft keys on the slim sill below,
// a keypad faint in the room on its left, settings in the room on its right, and a bar that goes
// when it is not wanted. None of them moves or resizes the game.
import * as E from '../emulator.ts';
import * as words from '../../build/game-page.ts';
import type { Game, Spoken } from '../emulator.ts';
import { $, $$, findElement, getElementOf } from '../../shared/dom.ts';
import { h, targetOf, setIcon, setIcons } from '../../shared/elements.ts';
import { coarsePointer } from '../../shared/media-queries.ts';
import type { Child } from '../../shared/elements.ts';
import { steer, way, reach, push, focus, box } from '../interface/focus-navigation.ts';
import type { Way } from '../interface/focus-navigation.ts';
import { dissolve } from '../../shared/dither.ts';
import { turnedSize } from '../../emulator/player/rotation.ts';
import type { Pair, Turn } from '../../emulator/player/rotation.ts';
import { positionWithin } from '../../shared/pointer.ts';
import { UPSCALER_OPTIONS, findUpscaler } from '../../emulator/picture/upscaler-options.ts';
import type { ControllerAction, PhoneKey } from '../../emulator/player/keys.ts';
import { isBlob, isBoolean, isNumber, isRecord, isString, oneOf, recordOf } from '../../shared/guards.ts';
import type { Bytes } from '../../shared/bytes.ts';
import type { Moment, GameState, GameStats } from '../../emulator/messages.ts';
import type { CatalogGame, PlayedGame } from '../../emulator/games/game.ts';
import type { LanguageChoice } from '../../emulator/games/game-languages.ts';
import { parseSize } from '../../emulator/discovery/phone-screen-sizes.ts';
import { errorKind, errorName, errorMessage } from '../../shared/errors.ts';
import type { ErrorKind } from '../../shared/errors.ts';
import type { Setting, Settings } from '../settings.ts';
import { ask, tell, form, press as catchKey } from '../interface/dialog.ts';
import type { Form } from '../interface/dialog.ts';
import {
  inputLabel,
  createButtonHint,
  setButtonHint,
  createButtonMark,
  controllerId,
  controllerName,
  hasStandardLayout,
} from '../../shared/button-marks.ts';
import { createControllerDrawing } from '../../shared/controller-drawing.ts';
import { sizeList, shown } from '../interface/screen-size-choice.ts';
import { createChooser, createDivider } from '../../shared/comparison.ts';
import { Typer } from '../interface/letter-picker.ts';
import { Typing } from './text-entry-mode.ts';
import { fault } from '../error-messages.ts';

/** A picture of a game: the one on its sign goes along until the game has drawn something. */
export type Poster = HTMLCanvasElement | HTMLImageElement;
/** What the game view asks of the library, which has the shelf and the controllers. */
export interface Hooks {
  /** The visitor wants to go back to the games. */
  leave(): void;
  rumble(ms: number): void;
  /** The game goes on as another file of it, for its language. Answers its cover. */
  turned(old: Game, now: CatalogGame): Poster;
  /** The game's glass may stand somewhere else now. */
  moved(): void;
  /** The settings of the controller's sticks may be others now. */
  pads(): void;
}
const { conf, store } = E;
const {
  PHONE_KEYS: KEYS,
  KEY_LABELS: LABEL,
  keyboardKeyName: codeName,
  isControllerAction: isAct,
  isPhoneKey: isKey,
} = E.keys;
const cfg = conf.cfg;
export const TITLE = 'Play J2ME games in your browser · JASM';
export const root = $('#play');
export const holder = $('#holder');
export const panelEl = $('#panel');
type Timer = ReturnType<typeof setTimeout>;
let hooks: Hooks | null = null;
let player: E.Player | null = null;
let faces: E.Screens | null = null;
let typer: Typer | null = null;
let typed: number | undefined; // the item of the phone's screen it writes into
let game: Game | null = null;
let jar: ArrayBuffer | null = null;
let attrs = '';
let size: Pair = [240, 320];
let fitted = '240x320';
let started = 0;
let played = 0;
let natural: Turn = ''; // how the game has to be turned to stand upright, as the list knows it
let onSide = false; // a phone shows a wide picture across its whole display
let speech: Spoken[] = []; // the languages there are of it
let typing: Typing; // letters for a game's own name entry
// One more whenever a game is opened or left, and whenever one starts. What was begun before and still waits for something sees by it that it is no longer wanted.
let visit = 0;
let starts = 0;
let isOpen = false;
const TABS = ['Game', 'Saves', 'Controls', 'Picture', 'Sound'] as const;
type Tab = (typeof TABS)[number];
let tab: Tab = 'Game';
let padded = false;
let buzzing = 0;
let noteTimer: Timer | undefined;
let fitNote = '';
let suite: [nth: number, what: string][] = [];
const more = new Set<string>(); // the groups whose rarer settings are open
const offline = import.meta.env.DEV && new URLSearchParams(location.search).has('offline');

const zip = (b: Bytes): Promise<Blob> =>
  new Response(new Blob([b]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
const unzip = async (b: Blob): Promise<Bytes> =>
  new Uint8Array(await new Response(b.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
const say = (t: string) => {
  const s = $('#play-said');
  s.textContent = '';
  setTimeout(() => {
    s.textContent = t;
  }, 30);
};

export const open = (): boolean => isOpen;
/** Holds a running game while something is asked, and lets it go on. */
export const rest = (on: boolean): void => {
  if (isOpen && player && !player.isOver && panelEl.hidden) player.pause(on);
};
export const game0 = (): Game | null => game;
export { game0 as game };
export const glassRect = (): DOMRect => $('.glass', root).getBoundingClientRect();

// ---------------------------------------------------------------- the keys
const LETTERS: Partial<Record<PhoneKey, string>> = {
  2: 'abc',
  3: 'def',
  4: 'ghi',
  5: 'jkl',
  6: 'mno',
  7: 'pqrs',
  8: 'tuv',
  9: 'wxyz',
  0: '␣',
};
/** A key answers under the finger: it lights, and the phone gives a short tick unless that is off. */
const tick = () => {
  if (cfg.tick && coarsePointer.matches && performance.now() > buzzing) navigator.vibrate?.(cfg.tick);
};
const light = (name: PhoneKey, on: boolean) => {
  for (const b of $$(`[data-key="${name}"]`, root)) b.classList.toggle('on', on);
};
let usedTimer: Timer | undefined;
const press = (name: PhoneKey, by: string, down: boolean) => {
  light(name, down);
  if (down) tick();
  player?.press(name, by, down);
  // Used, the keypad comes up to full light for a while.
  if (down && !/^soft/.test(name)) {
    $('#keypad').classList.add('used');
    clearTimeout(usedTimer);
    usedTimer = setTimeout(() => $('#keypad').classList.remove('used'), 2500);
  }
};
function hold(el: HTMLElement) {
  const name = el.dataset.key;
  if (!isKey(name)) return;
  el.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    press(name, 'screen' + e.pointerId, true);
  });
  for (const t of ['pointerup', 'pointercancel'] as const)
    el.addEventListener(t, (e) => press(name, 'screen' + e.pointerId, false));
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}
/** The ring: a thumb can roll from one direction to the next, and between two for a diagonal. */
function thumb(ring: HTMLElement) {
  const on = new Map<number, PhoneKey[]>();
  const ALL: [PhoneKey, PhoneKey, PhoneKey, PhoneKey] = ['right', 'down', 'left', 'up'];
  const dir = (n: number) => ALL[(n + 4) % 4] ?? 'right';
  const DIAGONAL: Record<string, PhoneKey> = { 'up-left': '1', 'up-right': '3', 'down-left': '7', 'down-right': '9' };
  const point = (e: PointerEvent): PhoneKey[] => {
    const [left, top] = positionWithin(e, ring);
    const x = left - 0.5;
    const y = top - 0.5;
    if (Math.hypot(x, y) < 0.17) return ['fire'];
    const t = Math.atan2(y, x) / (Math.PI / 2);
    const stop = Math.round(t);
    const off = t - stop;
    const dirs = [dir(stop)];
    if (cfg.diagonals !== 'off' && Math.abs(off) > 0.3) dirs.push(dir(stop + Math.sign(off)));
    if (dirs.length < 2 || cfg.diagonals !== 'numbers') return dirs;
    const digit = DIAGONAL[`${dirs.find((d) => /up|down/.test(d))}-${dirs.find((d) => /left|right/.test(d))}`];
    return digit ? [digit] : dirs;
  };
  const put = (id: number, dirs: PhoneKey[]) => {
    const was = on.get(id) ?? [];
    for (const d of was) if (!dirs.includes(d)) press(d, 'ring' + id, false);
    for (const d of dirs) if (!was.includes(d)) press(d, 'ring' + id, true);
    if (dirs.length) on.set(id, dirs);
    else on.delete(id);
  };
  ring.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault();
    ring.setPointerCapture(e.pointerId);
    on.set(e.pointerId, []);
    put(e.pointerId, point(e));
  });
  ring.addEventListener('pointermove', (e) => {
    const was = on.get(e.pointerId);
    if (!was || was.includes('fire')) return;
    const d = point(e).filter((x) => x !== 'fire');
    if (d.length) put(e.pointerId, d);
  });
  for (const t of ['pointerup', 'pointercancel'] as const) ring.addEventListener(t, (e) => put(e.pointerId, []));
  ring.addEventListener('contextmenu', (e) => e.preventDefault());
}
/** The digits: sliding onto the next key presses it. */
function glide(keysEl: HTMLElement) {
  const on = new Map<number, PhoneKey | undefined>();
  const put = (id: number, to?: PhoneKey) => {
    const was = on.get(id);
    if (was === to) return;
    if (was) press(was, 'glide' + id, false);
    if (to) press(to, 'glide' + id, true);
    on.set(id, to);
  };
  const at = (e: PointerEvent) => {
    const b = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('.digits [data-key]');
    const name = b?.dataset.key;
    return isKey(name) ? name : undefined;
  };
  keysEl.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault();
    keysEl.setPointerCapture(e.pointerId);
    put(e.pointerId, at(e));
  });
  keysEl.addEventListener('pointermove', (e) => {
    if (on.has(e.pointerId)) {
      const k = at(e);
      if (k) put(e.pointerId, k);
    }
  });
  for (const t of ['pointerup', 'pointercancel'] as const)
    keysEl.addEventListener(t, (e) => {
      put(e.pointerId, undefined);
      on.delete(e.pointerId);
    });
  keysEl.addEventListener('contextmenu', (e) => e.preventDefault());
}

// ---------------------------------------------------------------- setting up
export async function setup(given: Hooks): Promise<void> {
  hooks = given;
  const digits = $('.digits', root);
  digits.append(
    ...(['1', '2', '3', '4', '5', '6', '7', '8', '9', 'star', '0', 'hash'] as const).map((n) =>
      h(
        'button.key',
        { type: 'button', tabIndex: -1, 'aria-label': LABEL[n], dataset: { key: n } },
        h('b', null, n === 'star' ? '*' : n === 'hash' ? '#' : n),
        h('small', null, LETTERS[n] ?? ''),
        createButtonHint(),
      ),
    ),
  );
  for (const b of $$('.ring button', root)) b.tabIndex = -1;
  $('.ring .ok', root).append(createButtonHint());
  for (const b of $$('.sill .soft', root)) {
    b.tabIndex = -1;
    hold(b);
  }
  thumb($('.ring', root));
  glide(digits);
  setIcons(root);
  $('#leave').onclick = () => given.leave();
  $('#pause').onclick = () => {
    if (!panelEl.hidden) panel(false);
    else if (player && !player.isOver) player.pause(!player.isPaused);
  };
  $('#keep').onclick = () => keep();
  // Silent until the browser lets it play, the button starts the sound; it does not switch off what nobody heard.
  let first = false;
  for (const e of ['pointerdown', 'keydown'])
    $('#loud').addEventListener(e, () => {
      first = E.hushed();
    });
  E.heard(() => loud());
  $('#loud').onclick = () => {
    if ((first || E.hushed()) && cfg.volume) {
      first = false;
      E.sound();
      return;
    }
    first = false;
    conf.set('volume', cfg.volume ? 0 : 0.8);
    E.volume(cfg.volume);
    loud();
    if (!panelEl.hidden) fill();
  };
  $('#keyset').onclick = () => {
    conf.set('keypad', cfg.keypad === 'none' ? 'all' : 'none');
    keypad();
    if (!panelEl.hidden) fill();
  };
  $('#tune').onclick = () => panel(!!panelEl.hidden);
  $('#full').onclick = full;
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) onSide = false;
    layout();
  });
  // A phone's keyboard comes from the foot of the page, so the page stands upright while it is written in.
  for (const e of ['focusin', 'focusout'])
    holder.addEventListener(e, () => {
      if (onSide) setTimeout(layout);
    });
  const away = () => {
    if (player && !player.isOver) {
      void remember();
      void autosave();
    }
  };
  addEventListener('pagehide', away);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) away();
    else void awake(lit);
  });
  coarsePointer.addEventListener('change', layout);
  root.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch' && padded) {
      padded = false;
      layout();
    }
  });
  root.addEventListener('pointermove', near);
  const bar = $('.bar', root);
  bar.addEventListener('focusin', () => showBar());
  // A tool clicked with the mouse gives the keys back to the game, so the bar may go again.
  bar.addEventListener('click', (e) => {
    if (e.detail)
      setTimeout(() => {
        if (bar.contains(document.activeElement) && document.activeElement !== typing.field)
          $('.glass', root).focus({ preventScroll: true, focusVisible: false });
      });
  });
  typing = new Typing(root, {
    player: () => player,
    changed: () => {
      showBar();
      layout();
      say(typing.on ? 'Keys are letters now' : 'Keys are game keys again');
    },
  });
  loud();
  keypad();
  buttons();
}
// ---------------------------------------------------------------- the bar, and the keypad's light
let barTimer: Timer | undefined;
/** Shows the bar; on wide screens it goes again after 2 s unless something keeps it. While keys are letters it stays, since its button says so. */
function showBar() {
  const bar = $('.bar', root);
  if (bar.classList.contains('away')) {
    bar.classList.remove('away');
    dissolve(bar, true, 300);
  }
  clearTimeout(barTimer);
  barTimer = setTimeout(hideBar, 2000);
}
function hideBar() {
  if (!isOpen || root.classList.contains('phone')) return;
  const bar = $('.bar', root);
  const held =
    !panelEl.hidden ||
    typing.on ||
    player?.isPaused ||
    !$('#wait').classList.contains('gone') ||
    bar.contains(document.activeElement);
  if (held) {
    barTimer = setTimeout(hideBar, 2000);
    return;
  }
  bar.classList.add('away');
  dissolve(bar, false, 420);
}
/** The pointer near the top brings the bar back; near the keypad, it lights the keypad. */
function near(e: PointerEvent) {
  if (e.pointerType !== 'mouse' || root.classList.contains('phone')) return;
  if (e.clientY < 96) showBar();
  const padEl = $('#keypad');
  const a = $('.ring', root).getBoundingClientRect();
  const b = $('.digits', root).getBoundingClientRect();
  const l = Math.min(a.left, b.left);
  const r = Math.max(a.right, b.right);
  const t = Math.min(a.top, b.top);
  const d = Math.max(a.bottom, b.bottom);
  const far = Math.hypot(Math.max(l - e.clientX, 0, e.clientX - r), Math.max(t - e.clientY, 0, e.clientY - d));
  padEl.classList.toggle('near', far < 120);
}
/** The picture's size as it is shown, turned upright. */
const picture = (): Pair => player?.shownSize ?? turnedSize(bent(), ...size);
const wide = () => {
  const [w, high] = picture();
  return w > high;
};
/**
 * Full screen. A wide picture has the phone's whole length: the display is turned where the browser lets
 * a page do that; else (every iPhone) the page is drawn on its side, until the phone turns it itself.
 */
async function full() {
  if (document.fullscreenElement || onSide) {
    await upright();
    return;
  }
  const across = coarsePointer.matches && wide();
  if (document.fullscreenEnabled)
    try {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    } catch {
      say('The browser allows full screen only after a key or a click.');
      if (!across) return;
    }
  if (!across) return;
  try {
    await globalThis.screen.orientation.lock?.('landscape');
  } catch {
    /* not here */
  }
  onSide = isOpen;
  layout();
}
/** Back out of full screen, before anything looks where the game is. */
export async function upright(): Promise<void> {
  if (!onSide && !document.fullscreenElement) return;
  onSide = false;
  if (document.fullscreenElement) {
    const back = new Promise((ok) => {
      addEventListener('resize', ok, { once: true });
      setTimeout(ok, 400);
    });
    await document.exitFullscreen().catch(() => {});
    await back;
  }
  layout();
}
function loud() {
  const on = cfg.volume && !E.hushed();
  const does = on ? 'Mute' : 'Sound on';
  setIcon($('#loud'), on ? 'loud' : 'muted');
  $('#loud').setAttribute('aria-label', does);
  $('#loud').title = does + ' (M)';
}
function keypad() {
  const on = cfg.keypad !== 'none';
  $('#keyset').setAttribute('aria-pressed', String(on));
  $('#keyset').setAttribute('aria-label', on ? 'Hide the keypad' : 'Show the keypad');
  layout();
}

// ---------------------------------------------------------------- in and out
/** Lays the game screen out out of sight, with the sign's picture in the glass, and says where the glass is. */
export function prepare(g: Game, poster: Poster, there = false): DOMRect {
  game = g;
  natural = g.turn ?? '';
  speech = [];
  isOpen = true;
  padded = false;
  since = performance.now();
  arrived = new Promise((ok) => {
    land = ok;
  });
  root.hidden = false;
  if (!there) root.classList.remove('shown');
  $('#game-title').textContent = g.title;
  document.title = g.source.kind === 'catalog' ? words.pageTitle(g) : `${g.title} · JASM`;
  size = parseSize(g.screen || '240x320') ?? [240, 320];
  const c = getElementOf(HTMLCanvasElement, '#poster');
  const image = poster instanceof HTMLImageElement;
  const pw = (image && poster.naturalWidth) || poster.width;
  const ph = (image && poster.naturalHeight) || poster.height;
  c.width = pw;
  c.height = ph;
  try {
    c.getContext('2d')?.drawImage(poster, 0, 0);
  } catch {
    /* a picture still loading */
  }
  holder.replaceChildren();
  softs([]);
  wait('fetching', 0);
  root.classList.remove('held');
  layout();
  return glassRect();
}
let arrived: Promise<void> = Promise.resolve();
let land = () => {};
/** The sign has grown to the size of the glass: the game screen comes, and the game with it if it is up already. */
export function reveal(): void {
  // The glass stands exactly where the sign has grown to, with the same picture: it is simply
  // there, and only what is new round it comes in dots.
  root.classList.remove('leaving');
  root.classList.add('shown');
  dissolve(root, true, 0);
  for (const el of [$('.sill', root), $('#keypad')])
    if (getComputedStyle(el).visibility === 'visible') dissolve(el, true, 420);
  $('.glass', root).focus({ preventScroll: true, focusVisible: false });
  showBar();
  land();
}
/** Fetches and starts the game. This begins while the sign still grows, and waits for `reveal` with what is to be seen. */
export async function start(g: Game, forced?: string | false | null): Promise<void> {
  const mine = ++visit;
  const here = () => mine === visit;
  jar = null;
  attrs = ''; // Try again fetches, until there is a file of this one
  await E.claim(g).catch(() => {});
  if (!here()) return;
  await conf.choose(g.id);
  if (!here()) return;
  loud();
  keypad();
  apply('pad');
  void E.speech(g).then((all) => {
    if (game !== g) return;
    speech = all.sort((a, b) => inWords(a).localeCompare(inWords(b)));
    if (!panelEl.hidden && tab === 'Game') fill();
  });
  if (forced && forced !== 'playing') {
    if (isWaiting(forced)) wait(forced, 0.55, { kind: offline ? 'offline' : 'game-error', message: 'It stopped' });
    return;
  }
  try {
    const file = await E.jar(g, (p) => {
      if (here()) wait('fetching', p);
    });
    const said = await E.attrs(g);
    await E.ready();
    if (!here()) return;
    jar = file;
    attrs = said;
    wait('starting');
    const fits = await E.size(g, file, said);
    const known = await E.turnOf(g);
    let auto = await lastMoment(true, g);
    if (!here()) return;
    fitted = fits;
    natural = known;
    // Left off on a screen of another size than the game has now: it begins anew, and the place stays among its moments.
    const other = auto && auto.size && auto.size !== screen().join('x');
    if (other) {
      await stay(g);
      auto = undefined;
    }
    // Unless the visitor left it somewhere, a game begins at its beginning, with its own questions
    // and menus. Only the landing page leads past those, and what the sign shows is a preview.
    // A place that cannot be read any more is no reason not to play.
    const state = auto && (await opened(auto));
    const lost = auto && !state;
    if (!(await run(state, mine))) return;
    if (lost) note('Where you left off could not be read, so the game starts from its beginning.');
    if (state) note('Back where you left off.', 'Start over', () => void restart());
    if (other)
      note('The screen has its right size now. Where you left off is kept.', 'See it', () => {
        tab = 'Saves';
        panel(true);
      });
  } catch (e) {
    if (here()) broken(e);
  }
}
let touched = false; // whether a key was pressed since the game began
/** The programs in the file: one, but for a few collections. */
function programs(file: ArrayBuffer) {
  const all = new Map<string, [nth: number, what: string]>();
  const lines = `${attrs}\n${E.probe(file).manifest}`.matchAll(/^MIDlet-(\d+):[ \t]*(.+?)\s*$/gm);
  for (const [, n = '', what = ''] of lines) {
    const cls = (what.split(',').at(-1) ?? '').trim();
    if (!all.has(cls)) all.set(cls, [+n, what]);
  }
  return [...all.values()].sort((a, b) => a[0] - b[0]);
}
/** Starts the game that is open, from a moment if there is a `state`. Answers false if another start came after this one, or the game was left (`mine` is the visit it is for). */
async function run(state?: Moment, mine = visit): Promise<boolean> {
  const turn = ++starts;
  const g = game;
  await player?.close();
  // Not to know what was saved is something else than to know that nothing was: a game that begins without its save would write over it.
  let save: Bytes | undefined;
  let safe = true;
  if (g)
    try {
      save = await store.get('saves', g.id, isSave);
    } catch {
      safe = false;
    }
  if (turn !== starts || mine !== visit) return false;
  const file = jar;
  if (!g || !file) throw new Error('there is no game to start');
  suite = programs(file);
  const chosen = suite.find(([n]) => n === cfg.midlet);
  const [width, height] = screen();
  const p = (player = new E.Player(holder, {
    jar: file,
    attrs: chosen ? `${attrs}\nMIDlet-1: ${chosen[1]}\n` : attrs,
    width,
    height,
    moment: state,
    save,
    showsPhoneScreens: true,
    runsInBackground: cfg.background,
    mayUseFullCpu: cfg.swift,
    maker: cfg.maker,
    frameMs: cfg.frameMs,
    upscaler: cfg.look,
    turn: bent(),
    keepsKeysUpright: !cfg.bend,
    language: E.told(g),
  }));
  uncovered = false;
  typing.clear();
  p.on('letterTyping', (now) => {
    if (p === player) typing.heard(now);
  });
  // The phone's own screens (forms, lists, menus) are part of the page.
  const its = (faces = new E.Screens(holder, p));
  p.on('phoneScreen', () => {
    if (its === faces) {
      capital();
      softs();
    }
  });
  E.volume(cfg.volume);
  loud();
  void awake(true);
  p.configure({ speed: cfg.speed });
  started = performance.now();
  played = 0;
  touched = false;
  root.classList.remove('held');
  setIcon($('#pause'), 'pause');
  $('#pause').setAttribute('aria-label', 'Pause');
  let told = false;
  const unkept = (text: string) => {
    if (told || p !== player) return;
    told = true;
    note(text);
    say(text);
  };
  if (!safe)
    p.on('opened', () => unkept('This browser gives no access to its storage. What you do in this game is not kept.'));
  p.on('save', ({ data }) => {
    if (!safe) return;
    E.keep.putUserData('saves', g.id, data).then(
      () => store.requestPersistence(),
      (x: unknown) =>
        unkept(
          errorName(x) === 'QuotaExceededError'
            ? 'This browser has no room left, so the game’s own save is not kept.'
            : 'The game’s own save could not be kept.',
        ),
    );
  });
  // The cover goes with the first thing the game draws, a screen of the phone's own included. A game that
  // runs behind a picture of itself looks broken, so one that stays black is shown black.
  p.on('opened', () => {
    layout();
    setTimeout(() => seen(p), 400);
  });
  p.on('firstPicture', () => seen(p), { once: true });
  p.on('phoneScreen', () => seen(p), { once: true });
  p.on(
    'detailedPicture',
    () =>
      void E.shown(p).then(() => {
        p.isShownByPage = true;
      }),
    { once: true },
  );
  p.on('upscaler', () => {
    if (p === player && !panelEl.hidden && tab === 'Picture') {
      $('#said').textContent = looked();
      compare();
    }
  });
  p.on('stats', (now) => {
    if (p === player) stats(now);
  });
  stats(null);
  p.on('pause', ({ on }) => {
    if (p === player) void awake(!on);
    root.classList.toggle('held', on);
    setIcon($('#pause'), on ? 'play' : 'pause');
    $('#pause').setAttribute('aria-label', on ? 'Resume' : 'Pause');
    $('#pause').title = (on ? 'Resume' : 'Pause') + ' (P)';
    if (panelEl.hidden) {
      if (on) note('Paused.', 'Resume', () => p.pause(false), true);
      else note('');
    }
    showBar();
    say(on ? 'Paused' : 'Playing');
  });
  p.on('press', ({ name, down: goes }) => {
    touched = true;
    light(name, goes);
    if (goes && !p.isPaused && $('.sill-mark', root).classList.contains('on') && !noteStays)
      setTimeout(() => note(''), 1500);
  });
  p.on('vibrate', ({ ms }) => {
    if (!cfg.rumble) return;
    hooks?.rumble(ms);
    if (coarsePointer.matches && navigator.vibrate?.(ms)) buzzing = performance.now() + ms;
  });
  // Only told, never offered as a link: these addresses are twenty years old, and somebody else may own them now.
  p.on('openUrl', ({ url }) => {
    if (!/^https?:/.test(url) || !URL.canParse(url)) return;
    const u = new URL(url);
    note(`The game wanted to open ${u.hostname}.`);
    say(`The game wanted to open ${u.hostname}`);
  });
  p.on('state', (s) => {
    softs([s.leftSoftKey, s.rightSoftKey]);
    if (s.fault || s.hasEnded) void over(s);
  });
  layout();
  return true;
}
/** The display stays on while a game plays. The browser takes this back whenever the page is hidden. */
let lock: WakeLockSentinel | null = null;
let lit = false;
async function awake(on: boolean) {
  lit = on;
  try {
    if (on && !lock) {
      lock = (await navigator.wakeLock?.request('screen')) ?? null;
      lock?.addEventListener('release', () => {
        lock = null;
      });
    }
    if (!lit) await lock?.release();
  } catch {
    /* hidden, or a low battery */
  }
}
let uncovered = false;
/** Takes the cover off the game, once. */
const seen = (p: E.Player): void =>
  void arrived.then(() => {
    if (p !== player || uncovered) return;
    uncovered = true;
    wait(null);
  });
/** Until the game has drawn its first frame worth seeing, or a few seconds for games that start dark. */
const drawn = (p: E.Player | null) =>
  new Promise<void>((ok) => {
    if (!p || p.isShownByPage) {
      ok();
      return;
    }
    const t = setTimeout(ok, 4000);
    p.on(
      'detailedPicture',
      () =>
        void E.shown(p, 3000).then(() => {
          clearTimeout(t);
          ok();
        }),
      { once: true },
    );
  });
/** Frames a second and how busy the machine is, at the glass's foot, if asked for. */
function stats(s: GameStats | null) {
  const el = $('#stats');
  el.hidden = !cfg.stats;
  if (cfg.stats)
    el.textContent = s
      ? `${Math.round(s.fps)} fps · ${Math.round(s.load * 100)}% busy${s.upscalerMs ? ` · ${findUpscaler(s.upscaler)?.name} ${s.upscalerMs < 5 ? 'under 5' : Math.round(s.upscalerMs)} ms` : ''}`
      : '…';
}
/** The screen size the game runs at: its own, unless the visitor chose one for it. */
const bent = (): Turn => (cfg.turn === 'auto' ? natural : cfg.turn === 'none' ? '' : cfg.turn);
const screen = (): Pair => parseSize(cfg.screen !== 'auto' ? cfg.screen : fitted) ?? [240, 320];
async function over(s: GameState) {
  const p = player;
  if (!p || p.isOver) return;
  p.isOver = true;
  // One that goes before it showed anything of itself was hardly left by its menu.
  const early = performance.now() - started < 5000 && !touched;
  if (s.errorKind !== 'site-file-missing' && s.errorKind !== 'browser-too-old') await remember();
  if (p !== player || !isOpen) return;
  void awake(false);
  typing.clear();
  await p.close();
  if (p !== player || !isOpen) return;
  player = null;
  wait('failed', 0, { kind: s.errorKind ?? (s.hasEnded ? 'game-ended' : 'game-error'), message: s.fault, early });
}
/** An error on the way to the game: said in the visitor's words, and as it is for whoever looks into the console. */
function broken(e: unknown) {
  console.warn(e);
  wait('failed', 0, { kind: errorKind(e), message: errorMessage(e) });
}
async function restart() {
  const mine = visit;
  note('');
  await clearAuto().catch(() => {});
  if (mine !== visit) return;
  wait('starting');
  await run(undefined, mine).catch((e: unknown) => {
    if (mine === visit) broken(e);
  });
}
/** Called on the way out: notes where the game was left and answers a picture of it. */
export async function close(): Promise<Blob | null> {
  if (!isOpen) return null;
  isOpen = false;
  visit++;
  panel(false);
  typing.clear();
  let small: Blob | null = null;
  if (player && !player.isOver) {
    small = await remember();
    await autosave();
  }
  await upright();
  // The last picture stays in the glass until the sign has taken it over.
  if (small && player)
    await createImageBitmap(small)
      .then((b) => {
        const c = getElementOf(HTMLCanvasElement, '#poster');
        c.width = b.width;
        c.height = b.height;
        c.getContext('2d')?.drawImage(b, 0, 0);
        b.close();
        wait('leaving');
      })
      .catch(() => {});
  void awake(false);
  await player?.close();
  player = null;
  for (const k of $$('.on', root)) k.classList.remove('on');
  return small;
}
export async function hide(): Promise<void> {
  // The sign now stands under the glass with the same picture: the glass goes at once, the rest in dots.
  root.classList.add('leaving');
  root.classList.remove('shown');
  await dissolve(root, false, 380);
  if (isOpen) return;
  root.classList.remove('leaving');
  root.hidden = true;
  game = null;
  jar = null;
  holder.replaceChildren();
  note('');
  document.title = TITLE;
  await conf.choose(null);
  hooks?.pads();
}

// ---------------------------------------------------------------- waiting
/** While the game comes and starts, the sign's picture and, if that takes more than half a second, a thin line at the glass's foot. */
let slowTimer: Timer | undefined;
const isWaiting = oneOf('fetching', 'starting', 'failed', 'leaving');
type Waiting = 'fetching' | 'starting' | 'failed' | 'leaving';
/** What went wrong, for the words in faults.ts. */
interface Why {
  kind?: ErrorKind;
  message?: string;
  early?: boolean;
}
const isRan = oneOf<ErrorKind>('game-error', 'game-ended', 'emulator-crash', 'not-responding');
function wait(state: Waiting | null, part = 0, why?: Why, now = false) {
  const w = $('#wait');
  const line = $('#line');
  // The cover goes dot by dot, and the game shows through; it comes back at once.
  if (!state !== w.classList.contains('gone')) {
    w.classList.toggle('gone', !state);
    dissolve(w, !!state, state || now ? 0 : 280);
  }
  if (!state || state === 'failed' || state === 'leaving') {
    clearTimeout(slowTimer);
    slowTimer = undefined;
    w.classList.remove('slow');
  }
  if (!state) {
    say(`${game?.title} is ready`);
    return;
  }
  const was = w.dataset.state;
  w.dataset.state = state;
  if (state !== 'failed' && state !== 'leaving' && !slowTimer && !w.classList.contains('slow'))
    slowTimer = setTimeout(() => {
      slowTimer = undefined;
      if (w.dataset.state !== 'failed' && !w.classList.contains('gone')) w.classList.add('slow');
    }, 500);
  line.style.setProperty('--part', state === 'fetching' ? Math.max(0.02, part).toFixed(3) : '1');
  if (state === 'fetching') {
    line.setAttribute('role', 'progressbar');
    line.setAttribute('aria-label', 'Fetching');
    line.setAttribute('aria-valuenow', String(Math.round(part * 100)));
    line.setAttribute('aria-valuemin', '0');
    line.setAttribute('aria-valuemax', '100');
  } else line.removeAttribute('role');
  const g = game;
  const text = $('#wait-say');
  const act = $('.wait-act', w);
  if (state === was && state !== 'failed') return;
  act.replaceChildren();
  text.replaceChildren();
  if (!g) return;
  if (state === 'fetching') say(`Fetching ${g.title}`);
  if (state === 'starting') say(`Starting ${g.title}`);
  if (state === 'failed') {
    const f = fault(why?.kind, {
      title: g.title,
      own: g.source.kind !== 'catalog',
      message: why?.message,
      early: why?.early,
    });
    const ran = isRan(why?.kind);
    text.replaceChildren(h('b', null, f.head), f.text && ` ${f.text}`);
    // One that ran begins anew; one that never came is asked for again, and goes on where it was left.
    act.append(
      ...(f.act
        ? [
            h(
              'button.key.lit',
              {
                type: 'button',
                onclick: () => {
                  if (f.act === 'reload') location.reload();
                  else if (jar && ran) void restart();
                  else void start(g);
                },
              },
              setIcon(h('button.inner'), 'retry').firstChild,
              f.act === 'reload' ? 'Load again' : why?.kind === 'game-ended' ? 'Start again' : 'Try again',
            ),
          ]
        : []),
      h('button.key', { type: 'button', onclick: () => hooks?.leave() }, 'Back to the games'),
    );
    say(text.textContent ?? '');
    $('button', act).focus({ preventScroll: true });
  }
}
/** A short line on the sill, between the soft keys, with one thing to do. */
let noteStays = false;
function note(text: string, action?: string, fn?: () => void, lasts = false) {
  clearTimeout(noteTimer);
  noteStays = lasts;
  const m = $('.sill-mark', root);
  m.replaceChildren(
    ...(text
      ? [
          h('span', null, text),
          ...(action
            ? [
                h(
                  'button.link',
                  {
                    type: 'button',
                    onclick: () => {
                      note('');
                      fn?.();
                    },
                  },
                  action,
                ),
              ]
            : []),
        ]
      : []),
  );
  m.classList.toggle('on', !!text);
  if (text && !lasts) noteTimer = setTimeout(() => note(''), 12000);
}
/** What the soft keys do, written on them. Of a game turned upright they have changed places. */
let does: (string | undefined)[] = [];
function softs(now = does) {
  does = now;
  const [l, r] = player?.turnsKeys ? [now[1], now[0]] : now;
  for (const [k, t] of [
    ['softl', l],
    ['softr', r],
  ] as const) {
    const b = $(`.sill [data-key="${k}"]`, root);
    $('span', b).textContent = t || '';
    b.setAttribute('aria-label', `${k === 'softl' ? 'Left' : 'Right'} soft key${t ? ': ' + t : ''}`);
  }
}

// ---------------------------------------------------------------- the size of the picture
const KEYPAD = 190; // the least room beside the game on a wide screen in which the keypad shows
const COLUMN = 146; // the least a column beside the game takes, on a phone on its side: three tools, or three digits
export function layout(): void {
  if (root.hidden) return;
  // The phone's keyboard leaves the page less height, and may push it up.
  const eye = typing?.on && typing.touch ? visualViewport : null;
  root.style.height = eye ? eye.height + 'px' : '';
  root.style.top = eye ? eye.offsetTop + 'px' : '';
  // On its side, the page's length is the game's width.
  const spun = onSide && innerHeight > innerWidth && !(typing.on && typing.touch) && !faces?.isWriting;
  const html = document.documentElement;
  html.classList.toggle('spun', spun);
  root.style.setProperty('--long', innerHeight + 'px');
  root.style.setProperty('--short', innerWidth + 'px');
  const W = spun ? innerHeight : innerWidth;
  const H = spun ? innerWidth : (eye?.height ?? innerHeight);
  const phone = coarsePointer.matches || W < 700 || H < 480;
  const tall = !spun && innerHeight >= W;
  const cl = root.classList;
  const on = onSide || !!document.fullscreenElement;
  const button = $('#full');
  button.hidden = !document.fullscreenEnabled && !(coarsePointer.matches && wide()) && !on;
  if (button.classList.contains('in') !== on) {
    button.classList.toggle('in', on);
    setIcon(button, on ? 'small' : 'full');
    button.setAttribute('aria-label', on ? 'Leave full screen' : 'Full screen');
  }
  cl.toggle('phone', phone);
  cl.toggle('tall', phone && tall);
  cl.toggle('flat', phone && !tall);
  cl.toggle('bare', cfg.keypad === 'none' || padded);
  cl.toggle('few', cfg.keypad === 'few');
  cl.toggle('tuning', !panelEl.hidden);
  if (phone && $('.bar', root).classList.contains('away')) {
    $('.bar', root).classList.remove('away');
    dissolve($('.bar', root), true, 0);
  }
  const css = getComputedStyle(root);
  const edge = (n: string) => parseFloat(css.getPropertyValue('padding-' + n)) || 0;
  const sill = $('.sill', root).offsetHeight;
  const rim = parseFloat(css.getPropertyValue('--rim')) || 0;
  const [gw, gh] = picture();
  const across = W - edge('left') - edge('right');
  const high = H - edge('top') - edge('bottom');
  // The game's room never depends on what else shows: the keypad keeps its place hidden or not,
  // settings and the bar lie over the ground.
  let rw;
  let rh;
  let left = COLUMN;
  let right = COLUMN;
  if (phone && tall) {
    const bar = $('.bar', root).offsetHeight;
    const under = $('#keypad').offsetHeight;
    rw = W - 16 - edge('left') - edge('right');
    rh = H - bar - sill - under - edge('bottom') - edge('top') - 6;
    root.style.setProperty('--under', under + 'px');
  } else if (phone) {
    // Letters for a controller need more than a column; the digits are gone then.
    if (typing.on && typing.typer) left = 250;
    rw = across - left - right;
    rh = high;
  } else {
    const m = 6 + rim;
    rw = W - 2 * m;
    rh = H - 2 * m - sill;
    // A wide picture gives up a little so that the keypad has room beside it.
    const beside = W - 2 * (KEYPAD + rim);
    if (beside < rw && beside / gw > 0.85 * Math.min(rw / gw, rh / gh)) rw = beside;
  }
  const r = devicePixelRatio;
  const filled = Math.max(0.25, Math.min(rw / gw, rh / gh));
  const whole = Math.max(1, Math.floor(filled * r)) / r;
  const k = cfg.fit === 'whole' ? whole : cfg.fit === 'half' ? filled * 0.6 : filled;
  const w = Math.round(gw * k * r) / r;
  const hh = Math.round(gh * k * r) / r;
  root.style.setProperty('--gw', w + 'px');
  root.style.setProperty('--gh', hh + 'px');
  if (phone && !tall) {
    // What the picture leaves is shared by the two columns, and their keys grow with it.
    const margin = (across - left - right - w) / 2;
    left += margin;
    right += margin;
    const keys = Math.min(left, right) - 10;
    const below = high - 100;
    for (const [name, v] of Object.entries({
      '--left': left,
      '--right': right,
      '--side': left,
      '--ring': Math.min(176, keys, below),
      '--cell': Math.min(58, (keys - 16) / 3),
      '--row': Math.min(44, (below - 27) / 4),
      '--gap': Math.min(11, Math.max(6, (below - 160) / 8)),
    }))
      root.style.setProperty(name, v + 'px');
  } else if (phone) root.style.setProperty('--side', (W - w) / 2 - rim + 'px');
  else {
    // The room beside the game, the same on both sides; the keypad scales to it.
    const side = (W - w - 2 * rim) / 2;
    const ks = Math.min(1.25, (side - 56) / 212, (H - 140) / 446);
    root.style.setProperty('--side', side + 'px');
    root.style.setProperty('--ks', Math.max(0.5, ks).toFixed(3));
    cl.toggle('cramped', ks < 0.62);
    cl.toggle('small', ks < 0.9);
    cl.toggle('narrow', side < 300);
  }
  root.dataset.share = (hh / H).toFixed(3);
  hooks?.moved();
  fitNote =
    Math.abs(whole - filled) < 0.01
      ? 'At this size the game already has whole pixels.'
      : `Whole pixels give every game pixel the same number of screen pixels. Here that makes the game ${Math.round(gh * whole)} px high instead of ${Math.round(gh * filled)}.`;
}

// ---------------------------------------------------------------- moments
/**
 * A moment as it is kept, in the table `states` under `GAME/TIME`: the game's memory, packed, in `data`, and
 * where the machine is in it. Any of it may be missing, of one that was damaged or is years old; `opened`
 * says whether it can still be opened. `auto` is the place the game was left off at.
 */
interface Saved extends Partial<Omit<Moment, 'memory'>> {
  when?: number;
  thumb?: Blob | null;
  build?: string;
  auto?: boolean;
  /** The screen the game had, as `240x320`. */
  size?: string;
  data?: Blob;
}
const isSaved = recordOf<Saved>(
  {},
  {
    when: isNumber,
    thumb: isBlob,
    build: isString,
    auto: isBoolean,
    size: isString,
    data: isBlob,
    width: isNumber,
    height: isNumber,
    h: (v): v is bigint => typeof v === 'bigint', // addresses in the emulator's memory are BigInts
    px: isNumber,
    sound: isNumber,
    clock: isNumber,
  },
);
const isSave = (v: unknown): v is Bytes => v instanceof Uint8Array;
const anything = (_v: unknown): _v is unknown => true;
/** The moments of a game, oldest first, by their keys. Of a damaged one there is what is left of it, if only its key: it is still shown, and can be deleted. */
const kept = async (g: Game): Promise<[string, Saved][]> =>
  (await store.getByPrefix('states', g.id + '/', anything)).map(([k, v]) => [k, isSaved(v) ? v : {}]);
async function keep() {
  if (!player || player.isOver) return;
  try {
    await moment(false);
  } catch (e) {
    rest(true);
    await tell({
      title: 'The moment was not saved',
      text:
        errorName(e) === 'QuotaExceededError'
          ? 'This browser has no room left. Delete older moments or downloaded games, then try again.'
          : 'Something went wrong. Try again.',
    });
    rest(false);
    return;
  }
  say('Moment saved');
  note('Moment saved.', 'See them', () => {
    tab = 'Saves';
    panel(true);
  });
  if (!panelEl.hidden && tab === 'Saves') fill();
}
async function moment(auto: boolean) {
  const p = player;
  const g = game; // both may be others by the time it is packed
  if (!p || !g) throw new Error('the game is over');
  const ms = auto ? 4000 : 10000;
  const [shot, s, b] = await Promise.all([p.request('screenshot', ms), p.request('snapshot', ms), E.buildId()]);
  if (!shot || !s) throw new Error('the game does not answer');
  const small = await new Promise<Blob | null>((ok) => E.frame(shot).toBlob(ok, 'image/webp', 0.85));
  const { memory, ...state } = s;
  const id = `${g.id}/${Date.now()}`;
  await E.keep.putUserData('states', id, {
    when: Date.now(),
    thumb: small,
    build: b,
    auto,
    ...state,
    size: `${p.width}x${p.height}`,
    data: await zip(memory),
  } satisfies Saved);
  if (auto) await clearAuto(g, id); // only now, so that there always is one
  store.requestPersistence();
}
const autosave = () => moment(true).catch(() => {});
async function clearAuto(g = game, but?: string) {
  if (!g) return;
  for (const [k, s] of await kept(g)) if (s.auto && k !== but) await store.remove('states', k);
}
/** Makes the place left off a moment like any other, so that the next one does not replace it. */
async function stay(g: Game) {
  for (const [k, s] of await store.getByPrefix('states', g.id + '/', isRecord))
    if (s.auto) await store.put('states', k, { ...s, auto: false });
}
async function lastMoment(auto: boolean, g = game): Promise<Saved | undefined> {
  const all = g ? await kept(g).catch(() => []) : [];
  if (!all.length) return undefined;
  const b = await E.buildId();
  return all.filter(([, s]) => s.build === b && (!auto || s.auto)).pop()?.[1];
}
/** A kept moment as the emulator takes it, or undefined when it is not whole. */
async function opened(s: Saved): Promise<Moment | undefined> {
  const { width, height, h: at, px, sound, clock, data } = s;
  const number = (v: number | undefined): v is number => Number.isFinite(v);
  if (!number(width) || !number(height) || !number(px) || !number(sound) || !number(clock)) return undefined;
  if (at === undefined || !data) return undefined;
  try {
    return { width, height, h: at, px, sound, clock, memory: await unzip(data) };
  } catch {
    return undefined;
  }
}
async function goTo(s: Saved) {
  if (s.build !== (await E.buildId())) {
    await tell({
      title: 'This moment can’t be opened',
      text: 'It was saved by another version of the emulator. The game’s own saves still work.',
    });
    return;
  }
  const mine = visit;
  const state = await opened(s);
  if (mine !== visit) return;
  if (!state) {
    await tell({
      title: 'This moment can’t be opened',
      text: 'What this browser kept of it is damaged. The game’s own saves still work.',
    });
    return;
  }
  panel(false);
  wait('starting');
  try {
    if (await run(state, mine)) note('Back at the saved moment.');
  } catch (e) {
    if (mine === visit) broken(e);
  }
}
/** Notes the game for the Recent street, with a picture of where it was left. */
const isBefore = recordOf<Pick<PlayedGame, 'secs' | 'thumb'>>({}, { secs: isNumber, thumb: isBlob });
async function remember(): Promise<Blob | null> {
  const p = player;
  const g = game; // it may be over while this waits
  if (!p || !g) return null;
  const secs = (performance.now() - started) / 1000 - played;
  played += secs;
  const was = await store.get('games', 'seen/' + g.id, isBefore).catch(() => null);
  let small: Blob | null = was?.thumb ?? null;
  const s = await p.request('screenshot', 500);
  if (s && new Set(new Uint32Array(s.pixels.buffer).filter((_, i) => i % 37 === 0)).size > 12)
    small = await new Promise<Blob | null>((ok) => E.frame(s).toBlob(ok, 'image/webp', 0.9));
  // Without room for it the game is not among the recent ones, and that is all.
  await E.keep
    .putUserData('games', 'seen/' + g.id, {
      ...E.record({ ...g, turn: bent() }),
      last: Date.now(),
      secs: (was?.secs || 0) + secs,
      thumb: small,
    })
    .catch(() => {});
  return small;
}

// ---------------------------------------------------------------- settings
function panel(on: boolean) {
  if (on === !panelEl.hidden) return;
  panelEl.hidden = !on;
  $('#tune').setAttribute('aria-expanded', String(on));
  // It comes and goes dot by dot; while it goes it still stands there, but is out of reach.
  panelEl.classList.toggle('leaving', !on);
  panelEl.inert = !on;
  void dissolve(panelEl, on, on ? 360 : 300).then(() => {
    if (panelEl.hidden) panelEl.classList.remove('leaving');
  });
  letGo();
  if (on) fill();
  if (player && !player.isOver) player.pause(on);
  if (on) note('');
  layout();
  showBar();
  compare();
  if (on) focus(findElement('[aria-selected=true]', panelEl));
  else $('.glass', root).focus({ preventScroll: true, focusVisible: false });
}
/** These change the phone the game believes it runs on, or the program: it starts again. */
const AGAIN: readonly Setting[] = ['maker', 'screen', 'midlet'];
const LOST = 'The game goes back to its first screen. What you did since its last save is lost; saved moments stay.';
async function change<K extends Setting>(k: K, v: Settings[K]): Promise<void> {
  if (
    AGAIN.includes(k) &&
    player &&
    !player.isOver &&
    String(cfg[k]) !== String(v) &&
    !(await ask({ title: 'Start the game again?', text: `This change needs it. ${LOST}`, yes: 'Start again' }))
  )
    return;
  conf.set(k, v);
  apply(k);
  fill();
}
function apply(k: Setting) {
  if (k === 'volume') {
    E.volume(cfg.volume);
    loud();
  }
  if (k === 'keypad') keypad();
  if (k === 'fit') layout();
  if (k === 'tick') tick();
  if (/^(dead|diagonals|pad)$/.test(k)) hooks?.pads();
  if (k === 'pad') buttons();
  if (k === 'stats') stats(null);
  if (!player) return;
  if (k === 'turn' || k === 'bend') {
    player.setTurn(bent(), !cfg.bend);
    softs();
    layout();
    compare();
  }
  if (k === 'look') player.setPicture({ upscaler: cfg.look });
  if (k === 'speed') player.configure({ speed: cfg.speed });
  if (k === 'frameMs') player.configure({ frameMs: cfg.frameMs });
  if (k === 'background') player.configure({ runsInBackground: cfg.background });
  if (k === 'swift') player.configure({ mayUseFullCpu: cfg.swift });
  // It shows its first frame before the open settings hold it.
  if (AGAIN.includes(k)) {
    const mine = visit;
    void clearAuto()
      .catch(() => {})
      .then(() => {
        if (mine !== visit) return;
        wait('starting');
        return run(undefined, mine);
      })
      .catch((e: unknown) => {
        if (mine === visit) broken(e);
      })
      .then(() => drawn(player))
      .then(() => {
        if (player && !player.isOver) player.pause(!panelEl.hidden);
      });
  }
}
/** The settings that are on or off. */
type Flag = { [K in Setting]: Settings[K] extends boolean ? K : never }[Setting];
/** Those that are one of a few words or numbers. */
type Few = { [K in Setting]: Settings[K] extends string | number ? K : never }[Setting];
const pick = <K extends Few>(setting: K, options: readonly [value: Settings[K], words: string][], label: string) =>
  h(
    'fieldset',
    null,
    h('legend', null, label),
    h(
      'div.pick',
      { role: 'group' },
      options.map(([v, l]) =>
        h(
          'button.key',
          {
            type: 'button',
            'aria-pressed': String(String(cfg[setting]) === String(v)),
            'data-f': setting + v,
            onclick: () => change(setting, v),
          },
          l,
        ),
      ),
    ),
  );
const toggle = (setting: Flag, name: string) =>
  h(
    'button.toggle',
    {
      type: 'button',
      role: 'switch',
      'aria-checked': String(!!cfg[setting]),
      'data-f': setting,
      onclick: () => change(setting, !cfg[setting]),
    },
    name,
    h('i'),
  );
const slide = (
  setting: 'dead',
  name: string,
  min: number,
  max: number,
  stepBy: number,
  show: (v: number) => string,
) => {
  const out = h('output', null, show(cfg[setting]));
  const bar: HTMLInputElement = h('input', {
    type: 'range',
    min,
    max,
    step: stepBy,
    value: cfg[setting],
    'aria-label': name,
    'data-f': setting,
    oninput: () => {
      conf.set(setting, +bar.value);
      out.textContent = show(cfg[setting]);
      apply(setting);
    },
  });
  return h('fieldset', null, h('legend', null, name, out), bar);
};
/** The rarer settings of a group, behind "More" at its end; it stays open while the panel is redrawn. */
const rarer = (group: Tab, ...kids: Child[]) => {
  kids = kids.filter(Boolean);
  if (!kids.length) return null;
  const d: HTMLDetailsElement = h(
    'details.more',
    {
      ontoggle: () => {
        if (d.open) more.add(group);
        else more.delete(group);
      },
    },
    h('summary', { 'data-f': 'more' + group }, 'More'),
    h('div.more-in', null, ...kids),
  );
  d.open = more.has(group);
  return d;
};
/** The screen's size: chosen first, then used, because the game starts again and a controller goes through the list one by one. */
function screens() {
  const use = h(
    'button.key',
    {
      type: 'button',
      hidden: true,
      'data-f': 'resize',
      onclick: () => {
        if (list.value) void change('screen', list.value);
      },
    },
    'Start again at this size',
  );
  const list = sizeList({
    first: [['auto', `Automatic, ${shown(fitted)}`]],
    value: cfg.screen,
    label: 'Screen size',
    id: 'screen',
    change: (v) => {
      use.hidden = v === cfg.screen;
    },
  });
  return h('fieldset.sized', null, h('legend', null, 'Screen size'), list.el, use);
}
// ---------------------------------------------------------------- the language of a game
const EITHER = new Intl.ListFormat('en', { type: 'disjunction' });
const EVERY = new Intl.ListFormat('en');
const inWords = (o: LanguageChoice) => EITHER.format(o.languages.map((l) => words.languageName(l)));
/** The same for the list, which has room for three. */
const short = (o: LanguageChoice) =>
  o.languages.length < 4
    ? inWords(o)
    : `${words.languageName(o.languages[0] ?? '')} and ${o.languages.length - 1} more`;
/** The languages this game can be had in: chosen first, then used, like the screen's size. */
function tongues(): Child[] {
  const g = game;
  const now = speech.find((o) => o.now);
  if (!g || !now) return []; // a file the list has no more is in none of its languages
  const at = (v: string) => speech.find((o) => o.language === v);
  const use: HTMLButtonElement = h('button.key', {
    type: 'button',
    hidden: true,
    'data-f': 'speak',
    onclick: () => {
      const o = at(list.value);
      if (o) void speak(o, use);
    },
  });
  const about = h('p.aside', { role: 'status' });
  const list = h(
    'select',
    { 'aria-label': 'Language', 'data-f': 'tongue', onchange: () => turn() },
    speech.map((o) => h('option', { value: o.language }, short(o))),
  );
  const turn = () => {
    const o = at(list.value);
    if (!o) return;
    use.hidden = o === now;
    use.textContent = o.languages.length > 1 ? 'Play this copy' : `Play in ${inWords(o)}`;
    about.textContent =
      o.languages.length > 1
        ? `This copy is in ${EVERY.format(o.languages.map((l) => words.languageName(l)))}. Choose in the game, at its start or in its options.`
        : o === now
          ? E.told(g)
            ? 'You chose this for the game.'
            : o.languages.includes(E.tongue())
              ? 'Chosen to match your browser.'
              : 'There is no copy in your browser’s language.'
          : o.file === now.file
            ? 'The game starts again.'
            : 'This is another copy of the game, with saves of its own.';
  };
  list.value = now.language;
  turn();
  return [
    h('fieldset.sized', null, h('legend', null, 'Language'), h('div.key.choose', null, list, h('i')), use),
    about,
  ];
}
/** Changes to another language: the same file told another one, or another file, which is fetched before this one is left. */
async function speak(o: Spoken, button: HTMLButtonElement) {
  const g = game;
  if (!g || !hooks) return;
  const next = E.inLanguage(o);
  const same = next.id === g.id;
  const name = o.languages.length > 1 ? 'the other copy' : `in ${inWords(o)}`;
  const back = !same && (await kept(next).catch(() => [])).some(([, s]) => s.auto);
  if (
    !(await ask({
      title: `Play ${name}?`,
      text: same
        ? `The game starts again. ${LOST}`
        : `This is another copy of the game, with saves of its own. It ${back ? 'goes on where you left it' : 'starts from its beginning'}, and this one stays as it is for when you come back to it.`,
      yes: `Play ${name}`,
    }))
  )
    return;
  if (!same)
    try {
      button.disabled = true;
      await E.jar(next, (part) => {
        button.textContent = `Fetching, ${Math.round(part * 100)}%`;
      });
    } catch (e) {
      if (game === g) {
        fill();
        await tell({
          title: 'The other copy did not come',
          text: `${fault(errorKind(e), { title: next.title, message: errorMessage(e) }).head}. The game stays as it is.`,
        });
      }
      return;
    }
  if (game !== g) return;
  const into = E.speak(o);
  if (same) await clearAuto().catch(() => {});
  else {
    if (player && !player.isOver) {
      await remember();
      await autosave();
    }
    await conf.follow(g.id, into.id).catch((e: unknown) => console.warn(e)); // its settings are the shared ones then
  }
  visit++;
  const old = player;
  player = null;
  await old?.close();
  if (game !== g) return;
  const poster = hooks.turned(g, into);
  panel(false);
  prepare(into, poster, true);
  land();
  $('.glass', root).focus({ preventScroll: true, focusVisible: false });
  await start(into);
}
const alone = () =>
  h(
    'button.toggle',
    {
      type: 'button',
      role: 'switch',
      'aria-checked': String(conf.alone()),
      'data-f': 'alone',
      onclick: async () => {
        if (
          conf.alone() &&
          conf.differs() &&
          !(await ask({
            title: 'Use the shared settings?',
            text: 'What you chose for this game alone is forgotten. It then looks, sounds and plays as you set it for all games.',
            yes: 'Use shared',
          }))
        )
          return;
        conf.keepAlone(!conf.alone());
        for (const k of ['look', 'volume', 'keypad', 'fit', 'pad', 'stats'] as const) apply(k);
        fill();
      },
    },
    'Only for this game',
    h('i'),
  );
/** What the chosen upscaler does, or that another one stands in for it. */
function looked() {
  const { upscaler: using, fallbackReason: why } = player?.info ?? {};
  const now = findUpscaler(cfg.look) ?? UPSCALER_OPTIONS[0];
  const other = findUpscaler(using)?.name;
  if (why && using !== cfg.look)
    return why === 'slow'
      ? `This device cannot keep up with ${now.name}, so ${other} is shown.`
      : `${now.name} does not work in this browser, so ${other} is shown.`;
  return now.by ? `${now.short} By ${now.by}.` : now.short;
}
/** While an upscaler is chosen, a line over the held game: left of it the pixels the game drew. */
const halves = h('div.halves', { hidden: true });
const line = createDivider(halves, 'The line between the original and the upscaled picture', (split) =>
  player?.setPicture({ originalShare: split }),
);
function compare() {
  const on =
    !panelEl.hidden &&
    tab === 'Picture' &&
    !!player &&
    !player.isOver &&
    cfg.look !== 'pixels' &&
    player.info.upscaler !== 'pixels' &&
    !findElement('.ps:not([hidden])', holder);
  const tag = findElement('#halved');
  if (tag) tag.hidden = !on;
  if (on !== halves.hidden) return;
  halves.hidden = !on;
  let at = 0;
  if (on) {
    // In the middle of what the settings leave of the picture.
    holder.after(halves);
    const g = box(halves);
    const p = box(panelEl);
    const beside = p.left > g.left && p.top < g.top + g.height / 2;
    at = ((beside ? Math.min(g.right, p.left) : g.right) - g.left) / 2 / g.width;
    line(at);
  }
  player?.setPicture({ originalShare: at });
}
const PAGES: Record<Tab, () => Child[]> = {
  Game: () => [
    ...(speech.length ? tongues() : []),
    suite.length > 1 &&
      pick(
        'midlet',
        suite.map(([n, what], i) => [i ? n : 0, what.split(',')[0]?.trim() || `Program ${n}`]),
        'Program',
      ),
    suite.length > 1 && h('p.aside', null, 'This file holds more than one. The game starts again.'),
    pick(
      'speed',
      [
        [0.5, 'Half'],
        [1, 'Normal'],
        [2, 'Double'],
        [4, '4×'],
      ],
      'Speed',
    ),
    pick(
      'maker',
      [
        [0, 'Automatic'],
        [4, 'Nokia'],
        [1, 'Siemens'],
        [2, 'Motorola'],
      ],
      'Phone',
    ),
    h(
      'p.aside',
      null,
      'Whose keys the game expects. Try another if the arrows or soft keys do nothing. The game starts again.',
    ),
    screens(),
    h('p.aside', null, 'Automatic is the size this game was made for.'),
    pick(
      'turn',
      [
        ['auto', 'Automatic'],
        ['none', 'Not turned'],
        ['ccw', 'To the left'],
        ['cw', 'To the right'],
      ],
      'Turn the picture',
    ),
    h(
      'p.aside',
      null,
      natural
        ? `This game was drawn for a phone held sideways. Automatic turns it to the ${natural === 'cw' ? 'right' : 'left'}.`
        : 'For games that were drawn for a phone held sideways.',
    ),
    bent() && toggle('bend', 'Turn the arrows and digits with it'),
    h(
      'div.row2',
      null,
      h(
        'button.key',
        {
          type: 'button',
          'data-f': 'over',
          onclick: async () => {
            if (await ask({ title: 'Start over?', text: LOST, yes: 'Start over', grave: true })) {
              panel(false);
              void restart();
            }
          },
        },
        'Start over',
      ),
      h('button.key', { type: 'button', 'data-f': 'leave', onclick: () => hooks?.leave() }, 'Leave game'),
    ),
    rarer(
      'Game',
      pick(
        'frameMs',
        [
          [0, 'Automatic'],
          [16, '60'],
          [33, '30'],
          [50, '20'],
          [66, '15'],
        ],
        'Frames a second',
      ),
      h('p.aside', null, 'Fewer for games that run too fast.'),
      pick('maker', [[3, 'Older Motorola']], 'Other phones'),
      toggle('swift', 'Use the whole processor'),
      toggle('background', 'Run on when the page is hidden'),
    ),
  ],
  Saves: () => {
    const list = h('ul.moments');
    void moments(list);
    return [
      h('div.row2', null, h('button.key.lit', { type: 'button', 'data-f': 'keep', onclick: keep }, 'Save this moment')),
      h(
        'p.aside',
        null,
        `The game keeps its own saves without this.${controllerId() ? '' : ' B saves a moment, L goes back to the latest.'}`,
      ),
      list,
    ];
  },
  Controls: () => {
    const cell = (name: PhoneKey) => {
      const has = inputs(name);
      return h(
        'td',
        null,
        h(
          'button.key.bind',
          {
            type: 'button',
            'data-f': 'keyboard' + name,
            'aria-label': `Key for ${LABEL[name]}: ${has.join(', ') || 'none'}`,
            onclick: () => rebind(name),
          },
          has.join(', ') || 'None',
        ),
      );
    };
    const reset = h(
      'button.key',
      {
        type: 'button',
        'data-f': 'reset',
        onclick: async () => {
          if (
            !(await ask({
              title: 'Reset the controls?',
              text: `The keyboard and the controller go back to the keys they came with, for ${conf.alone() ? 'this game' : 'every game'}.`,
              yes: 'Reset',
              grave: true,
            }))
          )
            return;
          conf.set('keyboard', conf.DEFAULTS.keyboard);
          void change('pad', conf.DEFAULTS.pad);
        },
      },
      'Reset controls',
    );
    const diagonals = pick(
      'diagonals',
      [
        ['arrows', 'Two arrows'],
        ['numbers', '1 3 7 9'],
        ['off', 'None'],
      ],
      'Diagonals',
    );
    const keypadOn = pick(
      'keypad',
      [
        ['all', 'All'],
        ['few', 'Without digits'],
        ['none', 'None'],
      ],
      'Keypad on the screen',
    );
    const which =
      controllerId() &&
      h(
        'div.pick',
        { role: 'group', 'aria-label': 'Controls of' },
        (
          [
            ['pad', 'Controller'],
            ['keyboard', 'Keyboard'],
          ] as const
        ).map(([v, l]) =>
          h(
            'button.key',
            {
              type: 'button',
              'aria-pressed': String(board === v),
              'data-f': 'board' + v,
              onclick: () => {
                board = v;
                fill();
              },
            },
            l,
          ),
        ),
      );
    if (which && board === 'pad') {
      pic = hasStandardLayout() ? createControllerDrawing(controllerId()) : null;
      return [
        which,
        h(
          'div.pad-card',
          null,
          h('p', null, h('b', null, controllerName())),
          pic?.el,
          h('div.pad-rows', { 'data-grid': '' }, rows().map(row)),
        ),
        toggle(
          'rumble',
          coarsePointer.matches ? 'Vibrate when the game does' : 'Rumble the controller when the game vibrates',
        ),
        diagonals,
        reset,
        alone(),
        rarer(
          'Controls',
          slide('dead', 'Stick travel before it counts', 0.1, 0.8, 0.05, (v) => Math.round(v * 100) + '%'),
        ),
      ];
    }
    return [
      which,
      coarsePointer.matches &&
        'vibrate' in navigator &&
        pick(
          'tick',
          [
            [0, 'Off'],
            [12, 'Light'],
            [25, 'Strong'],
          ],
          'Vibrate when a key is pressed',
        ),
      keypadOn,
      !which && h('p.aside', null, 'To use a controller, connect it and press a button on it.'),
      h(
        'table.map',
        null,
        h('thead', null, h('tr', null, h('th', null, 'Phone key'), h('th', null, 'Keyboard'))),
        h(
          'tbody',
          null,
          KEYS.map((n) => h('tr', null, h('th', null, LABEL[n]), cell(n))),
        ),
      ),
      h('p.aside', null, 'Choose a key to change it.'),
      !which && diagonals,
      reset,
      alone(),
    ];
  },
  Picture: () => [
    h(
      'fieldset',
      null,
      h('legend', null, 'Upscaler'),
      createChooser({
        items: UPSCALER_OPTIONS.map((l) => [l.id, l.name, l.by] as const),
        value: cfg.look,
        label: 'Upscaler',
        focusIdPrefix: 'look',
        onChange: (v) => void change('look', v),
      }),
    ),
    h('p.aside', { id: 'said', role: 'status' }, looked()),
    h(
      'p.aside',
      { id: 'halved', hidden: true },
      controllerId()
        ? 'Left of the line is the original. Drag the line, or push the right stick sideways, to compare.'
        : 'Left of the line is the original. Drag the line to compare.',
    ),
    pick(
      'fit',
      [
        ['fill', 'Fill'],
        ['whole', 'Whole pixels'],
        ['half', 'Small'],
      ],
      'Size',
    ),
    h('p.aside', null, cfg.fit === 'half' ? 'Smaller than the room allows, with ground all round.' : fitNote),
    alone(),
    rarer('Picture', toggle('stats', 'Show frame rate')),
  ],
  Sound: () => {
    const out = h('output', null, Math.round(cfg.volume * 100) + '%');
    const bar: HTMLInputElement = h('input', {
      type: 'range',
      min: 0,
      max: 1,
      step: 0.05,
      value: cfg.volume,
      'aria-label': 'Volume',
      'data-f': 'volume',
      oninput: () => {
        conf.set('volume', +bar.value);
        out.textContent = Math.round(cfg.volume * 100) + '%';
        apply('volume');
      },
    });
    return [h('fieldset', null, h('legend', null, 'Volume ', out), bar), alone()];
  },
};
function fill() {
  const at = document.activeElement;
  const f = at instanceof HTMLElement ? at.dataset.f : undefined;
  const top = panelEl.scrollTop;
  pic = null;
  panelEl.replaceChildren(
    h(
      'div.tabs',
      { role: 'tablist', 'aria-label': 'Settings' },
      TABS.map((t) =>
        h(
          'button',
          {
            type: 'button',
            role: 'tab',
            'aria-selected': String(t === tab),
            'data-f': 'tab' + t,
            onclick: () => step(t),
          },
          t,
        ),
      ),
    ),
    h('div.tab', { role: 'tabpanel', 'aria-label': tab }, ...PAGES[tab]().filter(Boolean)),
    h(
      'button.key.done',
      { type: 'button', 'data-f': 'done', onclick: () => panel(false) },
      createButtonHint('b1'),
      'Back to the game',
    ),
  );
  if (f) focus(findElement(`[data-f="${f}"]`, panelEl));
  panelEl.scrollTop = top;
  compare();
}
function step(t: Tab | 1 | -1) {
  tab = typeof t === 'number' ? (TABS[(TABS.indexOf(tab) + t + TABS.length) % TABS.length] ?? tab) : t;
  fill();
  panelEl.scrollTop = 0;
  focus(findElement('[aria-selected=true]', panelEl));
}
/** The keys that work a phone key now, by the names on them. */
const inputs = (name: ControllerAction) =>
  Object.keys(cfg.keyboard)
    .filter((c) => cfg.keyboard[c] === name)
    .map(codeName);
/** A phone key in a sentence. */
const spoken = (name: PhoneKey) => (LABEL[name].length === 1 ? `the ${LABEL[name]} key` : LABEL[name]);
/** Asks for another key for a phone key. One that has a job already changes it only after a question. */
async function rebind(name: PhoneKey) {
  const has = inputs(name);
  const code = await catchKey({
    title: `Press a key for ${spoken(name)}`,
    clear: !!has.length,
    text: has.length
      ? `Now: ${has.join(', ')}. The new key takes ${has.length === 1 ? 'its' : 'their'} place.`
      : 'No key works it now.',
  });
  if (!code) return;
  const was = cfg.keyboard[code];
  if (
    was &&
    was !== name &&
    !(await ask({
      title: `Use ${codeName(code)} for ${spoken(name)}?`,
      text: `It works ${spoken(was)} now${inputs(was).length === 1 ? ', which is then left without a key' : ''}.`,
      yes: 'Use it',
    }))
  )
    return;
  const next = Object.fromEntries(Object.entries(cfg.keyboard).filter(([, n]) => n !== name));
  if (code !== 'clear') next[code] = name;
  conf.set('keyboard', next);
  fill();
}

// ---------------------------------------------------------------- the controller's buttons
// A button has one job, and any number of buttons may have the same. The cross and the sticks are
// changed as one: they are the arrows, or the digits round the 5.
const GROUPS = {
  d: ['b12', 'b13', 'b14', 'b15'],
  l: ['l-up', 'l-down', 'l-left', 'l-right'],
  r: ['r-up', 'r-down', 'r-left', 'r-right'],
};
const isGroup = oneOf('d', 'l', 'r');
const partsOf = (of: string) => (isGroup(of) ? GROUPS[of] : undefined);
const JOBS: Record<'arrows' | 'digits', PhoneKey[]> = {
  arrows: ['up', 'down', 'left', 'right'],
  digits: ['2', '8', '4', '6'],
};
type Job = ControllerAction | 'arrows' | 'digits' | 'own' | 'none';
const CORNERS: Partial<Record<ControllerAction, string>> = {
  1: 'up-left',
  3: 'up-right',
  7: 'down-left',
  9: 'down-right',
};
/** The digit in a corner, `up-left`, if there is one. */
const cornerAt = (dirs: string) =>
  Object.keys(CORNERS)
    .filter(isKey)
    .find((c) => CORNERS[c] === dirs);
const SHORT: Partial<Record<Job, string>> = {
  fire: 'OK',
  softl: 'Left soft key',
  softr: 'Right soft key',
  star: '*',
  hash: '#',
  up: 'Up',
  down: 'Down',
  left: 'Left',
  right: 'Right',
  pause: 'Pause',
  keep: 'Save moment',
  arrows: 'Arrows',
  digits: 'Digits',
  own: 'Mixed',
  none: 'Nothing',
};
let board: 'pad' | 'keyboard' = 'pad';
let pic: ReturnType<typeof createControllerDrawing> | null = null;
const axes = new Set<string>(); // what a controller of an unusual kind has besides buttons, once it was moved
function rows(): string[] {
  if (hasStandardLayout())
    return [
      'b0',
      'b1',
      'b2',
      'b3',
      'b4',
      'b5',
      'b6',
      'b7',
      'b8',
      'b9',
      'd',
      'l',
      'r',
      'b11',
      'b10',
      ...(/^Touch/.test(inputLabel('b17')) ? ['b17'] : []),
    ];
  const device = navigator.getGamepads().find((p) => p?.id === controllerId());
  const mapped = Object.keys(cfg.pad).filter((i) => /^a\d/.test(i));
  return ['l', ...(device?.buttons ?? []).map((_, i) => 'b' + i), ...new Set([...mapped, ...axes])];
}
const job = (of: string): Job => {
  const parts = partsOf(of);
  if (!parts) return cfg.pad[of] ?? 'none';
  const now = parts.map((i) => cfg.pad[i]);
  return (
    (['arrows', 'digits'] as const).find((j) => JOBS[j].every((n, i) => n === now[i])) ??
    (now.some(Boolean) ? 'own' : 'none')
  );
};
const pieces: Record<string, string> = { d: 'D-pad', l: 'Left stick', r: 'Right stick' };
const titled = (of: string) => pieces[of] ?? inputLabel(of);
const row = (of: string) =>
  h(
    'button.key',
    {
      type: 'button',
      'data-f': 'pad' + of,
      'aria-label': `${titled(of)}: ${SHORT[job(of)] ?? job(of)}`,
      onfocus: () => pic?.showFocused(partsOf(of) ?? [of]),
      onblur: () => pic?.showFocused([]),
      onclick: () => assign(of),
    },
    createButtonMark(of),
    h('span', null, SHORT[job(of)] ?? job(of)),
  );
/** Asks what a button is to do, on keys that lie as they do on a phone. */
async function assign(of: string) {
  const is = job(of);
  const name = titled(of);
  const parts = partsOf(of);
  const keyFor = (v: Job | '') =>
    v &&
    h(
      'button.key' + (v === is ? '.lit' : ''),
      { type: 'button', 'data-job': v, 'aria-pressed': String(v === is), onclick: () => dialog.end(v) },
      h('span', null, v === 'softl' ? 'Left soft' : v === 'softr' ? 'Right soft' : (SHORT[v] ?? v)),
    );
  const block = (...keys: (Job | '')[]) =>
    h(
      'div',
      null,
      keys.map((k) => keyFor(k) || h('i')),
    );
  const body = h(
    'div.jobs',
    { 'data-grid': '' },
    parts
      ? block('arrows', 'digits', 'none')
      : [
          block('softl', 'up', 'softr', 'left', 'fire', 'right', '', 'down', ''),
          block('1', '2', '3', '4', '5', '6', '7', '8', '9', 'star', '0', 'hash'),
          block('pause', 'keep', 'none'),
        ],
  );
  const dialog: Form<Job | null> = form<Job | null>({
    title: [
      createButtonMark(of),
      h('span.sr', null, `${name}: `),
      h('span', null, parts ? 'What should it do?' : 'Which phone key?'),
    ],
    text: conf.alone() ? 'Changes it for this game.' : 'Changes it for every game.',
    body,
    acts: [['Cancel', null]],
    first: findElement('.lit', body) ?? $('button', body),
  });
  const to = await dialog;
  if (!to || to === is) return;
  const next = { ...cfg.pad };
  for (const [i, input] of (parts ?? [of]).entries()) {
    const n = !parts ? to : to === 'arrows' || to === 'digits' ? JOBS[to][i] : undefined;
    if (isAct(n)) next[input] = n;
    else delete next[input];
  }
  void change('pad', next);
}
/** Writes on every key of the screen's keypad which button works it. */
const ORDER = [
  'b0',
  'b1',
  'b2',
  'b3',
  'b4',
  'b5',
  'b6',
  'b7',
  'b8',
  'b9',
  'b11',
  'b10',
  'b16',
  'b17',
  ...GROUPS.r,
  ...GROUPS.l,
  ...GROUPS.d,
];
function buttons() {
  const all = [...ORDER, ...Object.keys(cfg.pad).filter((i) => !ORDER.includes(i))];
  const inputsOf = (name: ControllerAction) => [
    ...all.filter((i) => cfg.pad[i] === name && (hasStandardLayout() || i[0] !== 'r')),
    ...['r', 'l']
      .filter((s) => hasStandardLayout() && CORNERS[name] && job(s) === 'digits')
      .map((s) => `${s}-${CORNERS[name]}`),
  ];
  for (const b of $$('.digits [data-key], .ring .ok', root)) {
    const name = b.dataset.key;
    if (isKey(name)) setButtonHint($('.pms', b), inputsOf(name)[0] ?? '');
  }
  for (const b of $$('.sill .soft', root)) {
    const name = b.dataset.key;
    if (!isKey(name)) continue;
    setButtonHint(
      $('.pms', b),
      inputsOf(name)
        .filter((i) => i[0] === 'b')
        .slice(0, 2)
        .join(' '),
    );
  }
  setButtonHint($('.tools > .pms', root), inputsOf('pause')[0] ?? '');
}
/** Another controller, or none any more. */
export function padChanged(): void {
  if (!controllerId()) {
    padded = false;
    letGo();
  }
  if (!isOpen) return;
  layout();
  if (!panelEl.hidden && tab === 'Controls') fill();
}
async function moments(list: HTMLElement) {
  const all = (game ? await kept(game).catch(() => []) : []).reverse();
  if (!all.length) {
    list.replaceChildren(h('li.none', null, 'No moments yet.'));
    return;
  }
  list.replaceChildren(
    ...all.map(([k, s]) =>
      h(
        'li',
        null,
        h(
          'button.moment',
          {
            type: 'button',
            onclick: async () => {
              if (
                s.build !== (await E.buildId()) ||
                !player ||
                player.isOver ||
                (await ask({
                  title: 'Go back to this moment?',
                  text: 'Where you are now is lost, unless you save it first.',
                  yes: 'Go back',
                }))
              )
                void goTo(s);
            },
          },
          h('img', { ...(s.thumb && { src: URL.createObjectURL(s.thumb) }), alt: '' }),
          h(
            'span',
            null,
            h('b', null, s.auto ? 'Where you left off' : 'Saved moment'),
            h(
              'small',
              null,
              new Date(s.when ?? NaN).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }),
            ),
          ),
        ),
        h(
          'button.key.small',
          {
            type: 'button',
            'aria-label': 'Delete this moment',
            onclick: async () => {
              if (
                await ask({
                  title: 'Delete this moment?',
                  text: 'It cannot be brought back. The game’s own saves stay.',
                  yes: 'Delete',
                  grave: true,
                })
              ) {
                await store.remove('states', k);
                fill();
              }
            },
          },
          'Delete',
        ),
      ),
    ),
  );
}

// ---------------------------------------------------------------- keyboard and controllers
const ARROWS: Record<string, Way> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
/** A key while the game is open; true when it was used here. */
export function key(e: KeyboardEvent): boolean {
  if (!isOpen) return true;
  const at = targetOf(e);
  if (e.code === 'Escape') {
    e.preventDefault();
    panel(!!panelEl.hidden);
    showBar();
    return true;
  }
  if (e.code === 'Tab') {
    showBar();
    // From the game, Tab goes into the bar: its first button, or with Shift its last.
    const bar = $('.bar', root);
    if (!bar.contains(at ?? null) && panelEl.hidden && !at?.closest('.wait, .sill-mark, .ps')) {
      e.preventDefault();
      const all = $$('button', bar).filter((b) => !b.hidden && b.getClientRects().length);
      const to = e.shiftKey ? all.at(-1) : all[0];
      to?.focus();
      return true;
    }
  }
  if (e.metaKey || e.altKey || (e.ctrlKey && e.code !== 'ControlLeft')) return true;
  const dir = ARROWS[e.code];
  if (!panelEl.hidden && dir && !at?.closest('input, select, [role=slider]')) {
    e.preventDefault();
    move(dir);
    return true;
  }
  if (!panelEl.hidden || at?.closest('input')) return true;
  // A focused button in the bar takes Enter and Space; everything else goes to the game.
  if (
    at?.closest('.bar button, .wait button, .sill-mark button') &&
    (e.code === 'Enter' || e.code === 'Space' || e.code === 'Tab')
  )
    return true;
  if (e.code === 'Tab') return true;
  const p = player;
  if (p?.info.isTyping && (e.key.length === 1 || e.key === 'Backspace')) {
    e.preventDefault();
    p.typeCharacter(e.key === 'Backspace' ? '\b' : e.key);
    return true;
  }
  if (typing.key(e)) return true;
  const k = cfg.keyboard[e.code];
  if (k) {
    e.preventDefault();
    if (!e.repeat) {
      light(k, true);
      p?.press(k, e.code, true);
    }
    return true;
  }
  if (e.code === 'KeyT' && !typing.button.hidden && !e.repeat) typing.set(true, true);
  if (e.code === 'KeyF') void full();
  if (e.code === 'KeyP') $('#pause').click();
  if (e.code === 'KeyM') $('#loud').click();
  if (e.code === 'KeyK') $('#keyset').click();
  if (e.code === 'KeyB' && !e.repeat) void keep();
  if (e.code === 'KeyL' && !e.repeat)
    void lastMoment(false).then((s) => (s ? goTo(s) : say('No saved moment yet. B saves one.')));
  return true;
}
export function keyup(e: KeyboardEvent): void {
  const k = cfg.keyboard[e.code];
  if (k) {
    light(k, false);
    player?.press(k, e.code, false);
  }
}
export function blur(): void {
  letGo();
  for (const k of $$('.on', root)) k.classList.remove('on');
}

// Which phone keys the controller holds down. They are worked out from all that is down at once, so
// that two directions of a stick can be one digit. What went down before `since` was meant for a
// menu, or for the library.
let down = new Set<PhoneKey>();
let since = 0;
function letGo() {
  for (const n of down) light(n, false);
  down = new Set();
  since = performance.now();
  player?.keyPresser.releaseAll();
}
function works(held: ReadonlyMap<string, number>): Set<PhoneKey> {
  const free = new Set([...held].filter(([i, t]) => t >= since && cfg.pad[i]).map(([i]) => i));
  const out = new Set<PhoneKey>();
  for (const g of Object.values(GROUPS)) {
    const on = g.filter((i) => free.has(i));
    const corner = cornerAt(on.map((i) => JOBS.arrows[JOBS.digits.findIndex((d) => d === cfg.pad[i])]).join('-'));
    if (corner) {
      out.add(corner);
      for (const i of on) free.delete(i);
    }
  }
  for (const i of free) {
    const n = cfg.pad[i];
    if (isKey(n)) out.add(n);
  }
  if (cfg.diagonals === 'numbers') {
    const both = JOBS.arrows.filter((d) => out.has(d));
    const corner = cornerAt(both.join('-'));
    if (corner) {
      for (const d of both) out.delete(d);
      out.add(corner);
    }
  }
  return out;
}
/** A step through the settings, or up from their tabs through the bar above, or through what is asked before the game is there. */
function move(dir: Way) {
  if (panelEl.hidden) {
    steer($('#wait'), dir);
    return;
  }
  const bar = $('.bar', root);
  if (!bar.contains(document.activeElement)) {
    if (steer(panelEl, dir) || dir !== 'up') return;
  } else if (dir === 'down') {
    focus(findElement('[aria-selected=true]', panelEl));
    return;
  }
  // On its side a phone has the settings over a part of the bar.
  const free = reach(bar).filter((b) => {
    const r = b.getBoundingClientRect();
    return b.contains(document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2));
  });
  if (bar.contains(document.activeElement)) steer(bar, dir, free);
  else focus(free.find((b) => b.id === 'tune') ?? free.at(-1));
}
const FIXED = 0x20000;
const NUMBERS = [2, 3, 5]; // rules of a text, as in js/screens.ts
/** As on the phone, a capital starts the text and every sentence. An address has none. */
function capital() {
  const f = faces?.screen?.items?.[typed ?? -1];
  if (typer && f) typer.capital(!((f.rule ?? 0) & 0xffff) && /(^|[.!?]\s+)$/.test(f.text ?? ''));
}
/** Where a game has text to write, A shows letters under it. True when the button was meant for them. */
function letters(input: string, on: boolean, again: boolean) {
  const f = faces?.root.hidden ? null : faces?.screen;
  const at = f?.items?.[f.focus ?? -1];
  if (f && f.menu != null) return false;
  if (typer && (!typer.el.isConnected || at?.kind !== 'field' || typed !== f?.focus)) {
    typer.el.remove();
    typer = null;
  }
  const rule = at?.rule ?? 0;
  if (!on || !faces || !f || at?.kind !== 'field' || rule & FIXED) return false;
  if (!typer) {
    if (input !== 'b0' || again) return false;
    letGo();
    typer = new Typer(
      h('div.typer', { role: 'group', 'aria-label': 'Letters to type with' }),
      (k) => player?.typeCharacter(k),
      {
        signs: true,
        number: NUMBERS.includes(rule & 0xffff),
      },
    );
    typed = f.focus;
    faces.root.append(typer.el);
    capital();
    typer.focus();
    faces.items[f.focus ?? -1]?.root.scrollIntoView({ block: 'nearest' });
  } else if (input === 'b1') {
    typer.el.remove();
    typer = null;
  } else if (!typer.pad(input, way(input), again) && !way(input)) return false;
  since = performance.now();
  return true;
}
/** A button of a controller. `held` has all that are down, and since when. Answers 'leave' when it leads back to the games. */
export function pad(
  input: string,
  on: boolean,
  _pad: Gamepad | undefined,
  held: ReadonlyMap<string, number>,
  repeated = false,
): 'leave' | void {
  if (!isOpen) return;
  if (/^a/.test(input) && !hasStandardLayout()) axes.add(input);
  const menu = !panelEl.hidden || !!root.querySelector('.wait:not(.gone) button');
  const work = cfg.pad[input];
  const moves = /^(b[0145]|b1[2-5]|l-.*)$/.test(input); // what a menu is worked with keeps its meaning there
  const both = held.has('b8') && held.has('b9') && !Object.values(cfg.pad).includes('pause');
  if (on && !repeated && (input === 'b16' || both || (work === 'pause' && !(menu && moves)))) {
    panel(!!panelEl.hidden);
    return;
  }
  if (menu) {
    since = performance.now();
    if (pic && !panelEl.hidden) pic.showPressed(held.keys());
    if (!on) return;
    const dir = way(input);
    if (dir) {
      move(dir);
      return;
    }
    if (/^r-(left|right)$/.test(input) && !halves.hidden && !panelEl.hidden) {
      const at = Math.min(
        1,
        Math.max(
          0,
          +(findElement('.divider', halves)?.getAttribute('aria-valuenow') ?? 0) / 100 +
            (input === 'r-left' ? -0.03 : 0.03),
        ),
      );
      line(at);
      player?.setPicture({ originalShare: at });
      return;
    }
    if (repeated) return;
    const list = findElement('.chooser-now[aria-expanded=true]', panelEl);
    const scope = panelEl.hidden ? $('#wait') : root;
    if (input === 'b1' && list && !panelEl.hidden) {
      list.click();
      return;
    }
    if (input === 'b1') {
      if (!panelEl.hidden) panel(false);
      else return 'leave';
    }
    if (input === 'b0') push(scope);
    if ((input === 'b4' || input === 'b5') && !panelEl.hidden) step(input === 'b4' ? -1 : 1);
    // Any other button leads to its own row.
    if (tab === 'Controls' && !moves && !panelEl.hidden) {
      if (!findElement(`[data-f="pad${input}"]`, panelEl) && axes.has(input) && board === 'pad') fill();
      focus(findElement(`[data-f="pad${/^r-/.test(input) ? 'r' : input}"]`, panelEl));
    }
    return;
  }
  if (typing.pad(input, on, repeated)) {
    since = performance.now();
    letGo();
    return;
  }
  if (letters(input, on, repeated)) return;
  if (repeated) return;
  if (on && !padded && coarsePointer.matches) {
    padded = true;
    layout();
  }
  if (on && work === 'keep') {
    void keep();
    return;
  }
  if (!player) return;
  const now = works(held);
  const was = down;
  down = now;
  for (const n of was)
    if (!now.has(n)) {
      light(n, false);
      player.press(n, 'pad', false);
    }
  for (const n of now)
    if (!was.has(n)) {
      light(n, true);
      player.press(n, 'pad', true);
    }
}
