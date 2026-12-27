// The phone's own screens (forms, lists, alerts, text entry, menus) as part of the page.
//
// The core keeps their state and tells what is on them (core/face.blood); this puts it over the
// game's picture as HTML and hands back what the player does. Where nothing does this, the core
// draws the same screens into the picture. Only structure lives here; the look is screens.css.
import type { Face, FaceImage, FaceItem, Pixels } from './phone-screen-state.ts';
import type { ToPage } from '../messages.ts';
import type { Player } from './player.ts';

// What the player did, by the numbers of `Vm.act`.
const FOCUS = 0;
const COMMAND = 1;
const TEXT = 2;
const PICK = 3;
const DROP = 4;
const GAUGE = 5;
const DATE = 6;
const CLOSE = 7;
const NUMERIC = 2;
const PHONE = 3;
const DECIMAL = 5;
const SECRET = 0x10000;
const FIXED = 0x20000;
const KIND: Record<number, string> = { 1: 'email', 2: 'numeric', 3: 'tel', 4: 'url', 5: 'decimal' };

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls = '',
  ...kids: (Node | null)[]
): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids.filter((k) => k != null));
  return e;
};
/** Writes a property only when it differs, so that a caret, a scroll or a running animation is left alone. */
const set = <E extends Element, K extends keyof E>(e: E, k: K, v: E[K]) => {
  if (e[k] !== v) e[k] = v;
};
const attr = (e: Element, k: string, v: string) => {
  if (e.getAttribute(k) !== v) e.setAttribute(k, v);
};
const two = (n: number) => String(n).padStart(2, '0');
/** What each canvas shows, so that it is drawn only once. */
const drawn = new WeakMap<Node, Pixels>();

/** An item as it stands on the page: `fill` brings it up to date, `spot` is what of it has to be in sight. */
interface Item {
  root: HTMLElement;
  fill(f: FaceItem): void;
  spot?(): Element | undefined;
  input?: HTMLInputElement | HTMLTextAreaElement;
}
/** What a screen is made of. `line` is the text in the ticker, `gone` holds the items; only an alert has a picture and a text. */
interface Parts {
  title: HTMLElement;
  ticker: HTMLElement;
  line: HTMLElement;
  bar: HTMLElement;
  menu: HTMLElement;
  shade: HTMLElement;
  gone: HTMLElement;
  alert: { picture: HTMLElement; text: HTMLElement } | null;
}
type SoftKey = [label: string, press: () => void] | null;

export class Screens {
  readonly root: HTMLElement;
  /** What is on the screen, or was last while `root` is hidden. */
  now: Face | undefined;
  items: Item[] = [];
  private readonly player: Player;
  private readonly ear = new AbortController();
  private readonly above: () => void;
  private under: number | undefined;
  /** How many times the player wrote something, and whether the game knows of the last. */
  private sent = 0;
  private settled = false;
  private pictures: Map<number, Pixels> | undefined;
  private id: number | null = null;
  private kind: Face['kind'] | undefined;
  private parts: Parts | undefined;
  /** What the items are, and where the focus is: when these change more has to be done. */
  private shape: string | null = null;
  private at: string | null = null;
  private keys: SoftKey[] = [];
  /** `holder` is what the game's canvas is in, `player` one opened with `screens: true`. */
  constructor(holder: Element, player: Player) {
    this.player = player;
    this.root = el('div', 'ps');
    this.root.hidden = true;
    this.root.setAttribute('role', 'group');
    holder.append(this.root);
    // A key pressed in a field is the field's; everything else goes on to the game's keys.
    for (const t of ['keydown', 'keyup'] as const)
      this.root.addEventListener(t, (e) => {
        const field = e.target instanceof Element && e.target.matches('input, textarea');
        if (field && !['Escape', 'F1', 'F2'].includes(e.key)) e.stopPropagation();
      });
    // A phone's keyboard takes the lower half of the page. What is written in stays above it.
    this.above = () => {
      const v = globalThis.visualViewport;
      const box = player.canvas.getBoundingClientRect();
      const under = v && this.writing ? Math.max(0, Math.round(box.bottom - v.offsetTop - v.height)) : 0;
      if (under === this.under) return;
      this.under = under;
      this.root.style.setProperty('--under', under + 'px');
      this.root.classList.toggle('raised', under > 0);
      if (under) document.activeElement?.scrollIntoView({ block: 'nearest' });
    };
    globalThis.visualViewport?.addEventListener('resize', this.above);
    this.root.addEventListener('focusin', this.above);
    this.root.addEventListener('focusout', () => setTimeout(this.above));
    player.on('screen', (m) => this.show(m), { signal: this.ear.signal });
    player.on('close', () => this.close(), { once: true });
  }
  close(): void {
    this.ear.abort();
    globalThis.visualViewport?.removeEventListener('resize', this.above);
    this.root.remove();
  }
  /** Whether a field of the page is being written in, so the page keeps its keys to itself. */
  get writing(): boolean {
    const at = document.activeElement;
    return !!at && !this.root.hidden && this.root.contains(at) && at.matches('input, textarea');
  }
  private act(what: number, item = -1, value = 0, text?: string) {
    if (what === TEXT) this.sent++;
    this.player.act({ id: this.id ?? 0, what, item, value, text, n: this.sent });
  }

  show({ face, images, n }: ToPage['screen']): void {
    this.pictures ??= new Map();
    for (const [id, p] of images) this.pictures.set(id, p);
    if (!face) {
      if (!this.root.hidden) {
        this.root.hidden = true;
        this.root.replaceChildren();
        this.id = null;
        this.pictures.clear();
      }
      return;
    }
    // Text the player has gone on writing since is newer than what the game had here.
    this.settled = n === this.sent;
    if (face.id !== this.id || face.kind !== this.kind) {
      this.parts = this.build(face);
      this.id = face.id;
      this.kind = face.kind;
    }
    // A form that was never drawn has no focus yet; it goes to the first item that takes one, as in the core.
    // The core is told at once: until it draws the form, it would drop a letter typed into it.
    if (face.kind === 'form' && face.focus !== undefined && face.focus < 0) {
      face.focus = (face.items ?? []).findIndex(
        (i) => ['field', 'choice', 'date'].includes(i.kind) || i.live || i.commands?.length,
      );
      if (face.focus >= 0) this.act(FOCUS, face.focus);
    }
    this.root.hidden = false;
    this.root.style.setProperty('--gw', String(this.player.shape[0]));
    if (this.parts) this.fill(face, this.parts);
    this.now = face;
  }

  // A screen is built once and then brought up to date, so what the player is doing stays.
  private build(f: Face): Parts {
    const r = this.root;
    r.dataset.kind = f.kind;
    r.replaceChildren();
    this.items = [];
    this.shape = this.at = null;
    const title = el('h2', 'ps-title');
    const line = el('span');
    const ticker = el('p', 'ps-ticker', line);
    const body = el('div', 'ps-body');
    const bar = el('div', 'ps-bar');
    const menu = el('div', 'ps-menu');
    menu.hidden = true;
    menu.setAttribute('role', 'menu');
    const shade = el('div', 'ps-shade');
    shade.hidden = true;
    shade.onclick = () => this.act(CLOSE);
    const parts: Parts = { title, ticker, line, bar, menu, shade, gone: body, alert: null };
    if (f.kind === 'canvas') {
      r.append(shade, menu);
      return parts;
    }
    if (f.kind === 'alert') {
      const picture = el('div', 'ps-picture');
      const text = el('p', 'ps-text');
      parts.alert = { picture, text };
      parts.gone = el('div', 'ps-items');
      body.append(picture, title, text, parts.gone);
      r.append(ticker, body, bar, shade, menu);
    } else r.append(el('header', '', title, ticker), body, bar, shade, menu);
    r.classList.remove('in');
    void r.offsetWidth;
    r.classList.add('in');
    return parts;
  }
  private fill(f: Face, { title, ticker, line, bar, menu, shade, gone, alert }: Parts) {
    const commands = f.commands ?? [];
    const right = f.back ? commands.length - 1 : -1;
    const left = commands.filter((_, i) => i !== right);
    // The menu behind the left soft key: the core opens it, here or by the key itself.
    menu.hidden = shade.hidden = f.menu == null;
    if (f.menu != null) {
      if (menu.childElementCount !== left.length)
        menu.replaceChildren(
          ...left.map((_, i) => {
            const b = el('button');
            b.type = 'button';
            b.tabIndex = -1;
            b.setAttribute('role', 'menuitem');
            b.onclick = () => this.act(COMMAND, -1, i);
            return b;
          }),
        );
      left.forEach((c, i) => {
        const b = menu.children[i];
        if (!b) return;
        set(b, 'textContent', c);
        const on = i === f.menu;
        if (on && !b.classList.contains('on')) b.scrollIntoView({ block: 'nearest' });
        b.classList.toggle('on', on);
      });
    }
    if (f.kind === 'canvas') return;
    set(title, 'textContent', f.title ?? '');
    title.hidden = !f.title;
    set(line, 'textContent', f.ticker ?? '');
    ticker.hidden = !f.ticker;
    if (f.ticker) ticker.style.setProperty('--n', Math.max(6, f.ticker.length * 0.22 + 5) + 's');
    if (alert) {
      set(alert.text, 'textContent', f.text ?? '');
      this.draw(alert.picture, f.image);
    }
    // The soft keys, where the phone had them.
    const [only] = left;
    const keys: SoftKey[] = [
      only !== undefined && left.length === 1
        ? [only, () => this.act(COMMAND, -1, 0)]
        : left.length
          ? [
              'Menu',
              () => {
                this.player.press('softl', 'screen', true);
                this.player.press('softl', 'screen', false);
              },
            ]
          : f.kind === 'alert' && right < 0
            ? ['OK', () => this.act(CLOSE)]
            : null,
      right < 0 ? null : [commands[right] ?? '', () => this.act(COMMAND, -1, right)],
    ];
    bar.hidden = !keys.some(Boolean);
    if (bar.childElementCount !== 2)
      bar.replaceChildren(
        ...[0, 1].map((i) => {
          const b = el('button');
          b.type = 'button';
          b.onclick = () => this.keys[i]?.[1]();
          return b;
        }),
      );
    this.keys = keys;
    keys.forEach((k, i) => {
      const b = bar.children[i];
      if (!(b instanceof HTMLButtonElement)) return;
      set(b, 'textContent', k?.[0] || (k ? '…' : ''));
      set(b, 'disabled', !k);
    });

    const items = f.items ?? [];
    const shape = items
      .map(
        (i) =>
          i.kind +
          (i.type ?? '') +
          (i.mode ?? '') +
          ((i.rule ?? 0) & (SECRET | FIXED)) +
          !!i.live +
          (i.commands?.length ?? 0),
      )
      .join();
    if (shape !== this.shape) {
      this.shape = shape;
      this.items = items.map((i, n) => this.make(i, n, f.kind, title));
      gone.replaceChildren(...this.items.map((i) => i.root));
    }
    items.forEach((i, n) => this.items[n]?.fill(i));
    const { focus = -1 } = f;
    const at = `${focus} ${items[focus]?.row}`;
    this.items.forEach((i, n) => i.root.classList.toggle('on', n === focus));
    if (at !== this.at) {
      this.at = at;
      const it = this.items[focus];
      (it?.spot?.() ?? it?.root)?.scrollIntoView({ block: 'nearest' });
      // The arrows moved the focus: the field it is on takes the keyboard. Not on a phone, where that would open one.
      if (it && matchMedia('(pointer: fine)').matches) {
        if (it.input) {
          if (document.activeElement !== it.input) it.input.focus({ preventScroll: true });
        } else if (this.writing && document.activeElement instanceof HTMLElement) document.activeElement.blur();
      }
    }
    this.above();
  }
  /** Puts an image of the game's into `box`, at the size its pixels have on the game's screen. */
  private draw(box: HTMLElement, image: FaceImage | undefined) {
    const p = image && this.pictures?.get(image[0]);
    box.hidden = !image;
    if (!p) {
      if (!image) box.replaceChildren();
      return;
    }
    if (box.firstChild && drawn.get(box.firstChild) === p) return;
    const c = el('canvas');
    c.width = p.w;
    c.height = p.h;
    drawn.set(c, p);
    c.style.setProperty('--iw', String(p.w));
    c.setAttribute('aria-hidden', 'true');
    if (p.w && p.h) c.getContext('2d')?.putImageData(new ImageData(p.px, p.w, p.h), 0, 0);
    box.replaceChildren(c);
  }
  /** Item `n` of a screen of this `kind` that has this `title`. */
  private make(i: FaceItem, n: number, kind: Face['kind'], title: HTMLElement): Item {
    const root = el('div', `ps-item is-${i.kind}`);
    const label = el('label', 'ps-label');
    const uid = `ps-${n}`;
    root.append(label);
    const it: Item = { root, fill: () => {} };
    const act = (what: number, item: number, value?: number, text?: string) => this.act(what, item, value, text);
    const labels = (f: FaceItem) => {
      set(label, 'textContent', f.label ?? '');
      label.hidden = !f.label;
      root.dataset.place = ['', 'left', 'right', 'center'][f.place ?? 0];
    };
    if (i.kind === 'text') {
      // With a command it is a button or a link; without, prose.
      const t = i.commands ? el('button', 'ps-text') : el('p', 'ps-text');
      if (t instanceof HTMLButtonElement) {
        t.type = 'button';
        t.onclick = () => act(COMMAND, n, 0);
      }
      root.append(t);
      it.fill = (f) => {
        labels(f);
        set(t, 'textContent', f.text ?? '');
        t.hidden = !f.text;
      };
    } else if (i.kind === 'image') {
      const b = i.commands ? el('button', 'ps-picture') : el('div', 'ps-picture');
      if (b instanceof HTMLButtonElement) {
        b.type = 'button';
        b.onclick = () => act(COMMAND, n, 0);
      }
      root.append(b);
      it.fill = (f) => {
        labels(f);
        this.draw(b, f.image);
      };
    } else if (i.kind === 'field') {
      const { rule: all = 0 } = i;
      const rule = all & 0xffff;
      const long = kind === 'text' && !(all & SECRET) && ![NUMERIC, PHONE, DECIMAL].includes(rule);
      const e = long ? el('textarea', 'ps-entry') : el('input', 'ps-entry');
      it.input = e;
      e.id = label.htmlFor = uid;
      if (e instanceof HTMLInputElement) e.type = all & SECRET ? 'password' : 'text';
      const mode = KIND[rule];
      if (mode) e.inputMode = mode;
      e.autocomplete = 'off';
      e.spellcheck = false;
      e.enterKeyHint = 'done';
      e.readOnly = !!(all & FIXED);
      if (rule) e.autocapitalize = 'off';
      e.addEventListener('focus', () => {
        if (this.now?.focus !== n) act(FOCUS, n);
      });
      e.addEventListener('input', () => act(TEXT, n, 0, e.value));
      const its: HTMLElement = e;
      its.addEventListener('keydown', (k) => {
        if (k.isComposing) return;
        // Up and down leave a line of text for the item above or below, as on the phone.
        if (!long && (k.key === 'ArrowUp' || k.key === 'ArrowDown')) {
          k.preventDefault();
          const d = k.key === 'ArrowUp' ? 'up' : 'down';
          this.player.press(d, 'field', true);
          this.player.press(d, 'field', false);
        }
        if (!long && k.key === 'Enter') {
          k.preventDefault();
          e.blur();
        }
      });
      root.append(e);
      it.fill = (f) => {
        labels(f);
        if (kind === 'text') e.setAttribute('aria-label', title.textContent);
        set(e, 'maxLength', f.max ?? 0);
        if (this.settled && !composing) set(e, 'value', f.text ?? '');
      };
      let composing = false;
      e.addEventListener('compositionstart', () => {
        composing = true;
      });
      e.addEventListener('compositionend', () => {
        composing = false;
      });
    } else if (i.kind === 'choice') {
      // 1 one of them, 2 any of them, 3 a menu of its own, 4 one of them in a pop-up.
      if (i.type === 4) {
        const s = el('select', 'ps-entry');
        s.id = label.htmlFor = uid;
        s.onchange = () => act(PICK, n, s.selectedIndex);
        s.onfocus = () => {
          if (this.now?.focus !== n) act(FOCUS, n);
        };
        root.append(s);
        it.fill = (f) => {
          labels(f);
          const { rows = [] } = f;
          if (s.options.length !== rows.length || rows.some((r, k) => s.options[k]?.text !== r.text))
            s.replaceChildren(...rows.map((r) => new Option(r.text)));
          set(
            s,
            'selectedIndex',
            rows.findIndex((r) => r.on),
          );
        };
      } else {
        const list = el('div', 'ps-rows');
        list.setAttribute('role', i.type === 3 ? 'list' : i.type === 1 ? 'radiogroup' : 'group');
        root.append(list);
        const made: { b: HTMLButtonElement; picture: HTMLElement; text: HTMLElement }[] = [];
        it.fill = (f) => {
          labels(f);
          const { rows = [] } = f;
          if (f.label) list.setAttribute('aria-label', f.label);
          while (made.length > rows.length) made.pop()?.b.remove();
          while (made.length < rows.length) {
            const k = made.length;
            const picture = el('span', 'ps-picture');
            const text = el('span');
            const b = el('button', 'ps-row', i.type === 3 ? null : el('i'), picture, text);
            b.type = 'button';
            b.onclick = () => act(i.type === 2 && this.now?.items?.[n]?.rows?.[k]?.on ? DROP : PICK, n, k);
            list.append(b);
            made.push({ b, picture, text });
          }
          made.forEach(({ b, picture, text }, k) => {
            const r = rows[k] ?? {};
            set(text, 'textContent', r.text ?? '');
            this.draw(picture, r.image);
            b.classList.toggle('at', k === f.row);
            if (i.type !== 3) {
              attr(b, 'role', i.type === 1 ? 'radio' : 'checkbox');
              attr(b, 'aria-checked', r.on ? 'true' : 'false');
            }
          });
          it.spot = () => made[f.row ?? -1]?.b;
        };
      }
    } else if (i.kind === 'gauge') {
      if (i.live) {
        const e = el('input', 'ps-range');
        e.type = 'range';
        e.id = label.htmlFor = uid;
        e.oninput = () => act(GAUGE, n, +e.value);
        root.append(e);
        it.fill = (f) => {
          labels(f);
          const { max = 0, value = 0 } = f;
          set(e, 'max', String(max));
          if (document.activeElement !== e || +e.value !== value) set(e, 'value', String(value));
          e.style.setProperty('--v', String(max > 0 ? value / max : 0));
        };
      } else {
        const e = el('progress', 'ps-progress');
        root.append(e);
        it.fill = (f) => {
          labels(f);
          const { max = 0, value = 0 } = f;
          if (max > 0) {
            e.max = max;
            e.value = value;
          } else e.removeAttribute('value');
        };
      }
    } else if (i.kind === 'date') {
      const e = el('input', 'ps-entry');
      e.type = ['', 'date', 'time', 'datetime-local'][i.mode ?? 0] || 'datetime-local';
      e.id = label.htmlFor = uid;
      root.append(e);
      e.onfocus = () => {
        if (this.now?.focus !== n) act(FOCUS, n);
      };
      e.onchange = () => {
        const v = i.mode === 2 ? `1970-01-01T${e.value}` : i.mode === 1 ? `${e.value}T00:00` : e.value;
        const t = Date.parse(v);
        if (!Number.isNaN(t)) act(DATE, n, t);
      };
      it.fill = (f) => {
        labels(f);
        const d = new Date(f.time ?? 0);
        const day = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
        const time = `${two(d.getHours())}:${two(d.getMinutes())}`;
        set(e, 'value', f.time == null ? '' : i.mode === 1 ? day : i.mode === 2 ? time : `${day}T${time}`);
      };
    } else
      it.fill = (f) => {
        root.style.setProperty('--sh', String(Math.max(f.height ?? 0, 0)));
      };
    // More than one command on an item: the first is the item itself, the others stand below it.
    const more = (i.commands ?? []).slice(i.kind === 'text' || i.kind === 'image' ? 1 : 0);
    const from = (i.commands?.length ?? 0) - more.length;
    if (more.length) {
      const row = el(
        'div',
        'ps-more',
        ...more.map((_, k) => {
          const b = el('button');
          b.type = 'button';
          b.onclick = () => act(COMMAND, n, from + k);
          return b;
        }),
      );
      root.append(row);
      const was = it.fill;
      it.fill = (f) => {
        was(f);
        f.commands?.slice(from).forEach((c, k) => {
          const b = row.children[k];
          if (b) set(b, 'textContent', c);
        });
      };
    }
    // An image with a command but no picture yet still needs something to press.
    if (i.commands && i.kind === 'text') {
      const was = it.fill;
      it.fill = (f) => {
        was(f);
        const t = root.querySelector('.ps-text');
        if (!f.text && t instanceof HTMLElement) {
          t.hidden = false;
          set(t, 'textContent', f.commands?.[0] ?? '');
        }
      };
    }
    return it;
  }
}
