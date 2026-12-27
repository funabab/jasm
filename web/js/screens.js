// The phone's own screens (forms, lists, alerts, text entry, menus) as part of the page.
//
// The core keeps their state and tells what is on them (core/face.blood); this puts it over the
// game's picture as HTML and hands back what the player does. Where nothing does this, the core
// draws the same screens into the picture. Only structure lives here; the look is screens.css.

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
const KIND = { 1: 'email', 2: 'numeric', 3: 'tel', 4: 'url', 5: 'decimal' };

const el = (tag, cls, ...kids) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids.filter((k) => k != null));
  return e;
};
/** Writes a property only when it differs, so that a caret, a scroll or a running animation is left alone. */
const set = (e, k, v) => {
  if (e[k] !== v) e[k] = v;
};
const attr = (e, k, v) => {
  if (v == null || v === false) e.removeAttribute(k);
  else if (e.getAttribute(k) !== String(v)) e.setAttribute(k, v);
};
const two = (n) => String(n).padStart(2, '0');

export class Screens {
  /** @param {HTMLElement} holder what the game's canvas is in @param {import('./player.js').Player} player opened with `screens: true` */
  constructor(holder, player) {
    this.player = player;
    this.holder = holder;
    this.sent = 0;
    this.root = el('div', 'ps');
    this.root.hidden = true;
    this.root.setAttribute('role', 'group');
    holder.append(this.root);
    const own = (e) => e.stopPropagation();
    // A key pressed in a field is the field's; everything else goes on to the game's keys.
    for (const t of ['keydown', 'keyup'])
      this.root.addEventListener(t, (e) => {
        if (e.target.matches('input, textarea') && !['Escape', 'F1', 'F2'].includes(e.key)) own(e);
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
      if (under) document.activeElement.scrollIntoView({ block: 'nearest' });
    };
    globalThis.visualViewport?.addEventListener('resize', this.above);
    this.root.addEventListener('focusin', this.above);
    this.root.addEventListener('focusout', () => setTimeout(this.above));
    player.addEventListener('screen', (this.hear = ({ detail }) => this.show(detail)));
    player.addEventListener('close', () => this.close(), { once: true });
  }
  close() {
    this.player.removeEventListener('screen', this.hear);
    globalThis.visualViewport?.removeEventListener('resize', this.above);
    this.root.remove();
  }
  /** Whether a field of the page is being written in, so the page keeps its keys to itself. */
  get writing() {
    return (
      !this.root.hidden &&
      this.root.contains(document.activeElement) &&
      document.activeElement.matches('input, textarea')
    );
  }
  act(what, item = -1, value = 0, text) {
    if (what === TEXT) this.sent++;
    this.player.act({ id: this.id, what, item, value, text, n: this.sent });
  }

  /** @param {{face: object | null, images: Map, n: number}} m */
  show({ face, images, n }) {
    this.pictures ??= new Map();
    for (const [id, p] of images ?? []) this.pictures.set(id, p);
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
      this.build(face);
      this.id = face.id;
      this.kind = face.kind;
    }
    // A form that was never drawn has no focus yet; it goes to the first item that takes one, as in the core.
    // The core is told at once: until it draws the form, it would drop a letter typed into it.
    if (face.kind === 'form' && face.focus < 0) {
      face.focus = face.items.findIndex(
        (i) => ['field', 'choice', 'date'].includes(i.kind) || i.live || i.commands?.length,
      );
      if (face.focus >= 0) this.act(FOCUS, face.focus);
    }
    this.root.hidden = false;
    this.root.style.setProperty('--gw', this.player.shape[0]);
    this.fill(face);
    this.now = face;
  }

  // A screen is built once and then brought up to date, so what the player is doing stays.
  build(f) {
    const r = this.root;
    r.dataset.kind = f.kind;
    r.replaceChildren();
    this.items = [];
    this.shape = this.at = null;
    this.title = el('h2', 'ps-title');
    this.ticker = el('p', 'ps-ticker', el('span'));
    this.body = el('div', 'ps-body');
    this.bar = el('div', 'ps-bar');
    this.menu = el('div', 'ps-menu');
    this.menu.hidden = true;
    this.menu.setAttribute('role', 'menu');
    this.shade = el('div', 'ps-shade');
    this.shade.hidden = true;
    this.shade.onclick = () => this.act(CLOSE);
    if (f.kind === 'canvas') {
      r.append(this.shade, this.menu);
      return;
    }
    if (f.kind === 'alert') {
      this.picture = el('div', 'ps-picture');
      this.text = el('p', 'ps-text');
      this.body.append(this.picture, this.title, this.text);
      r.append(this.ticker, this.body, this.bar, this.shade, this.menu);
      this.gone = el('div', 'ps-items');
      this.body.append(this.gone);
    } else {
      this.gone = this.body;
      r.append(el('header', '', this.title, this.ticker), this.body, this.bar, this.shade, this.menu);
    }
    r.classList.remove('in');
    void r.offsetWidth;
    r.classList.add('in');
  }
  fill(f) {
    const commands = f.commands ?? [];
    const right = f.back ? commands.length - 1 : -1;
    const left = commands.map((c, i) => [c, i]).filter(([, i]) => i !== right);
    // The menu behind the left soft key: the core opens it, here or by the key itself.
    this.menu.hidden = this.shade.hidden = f.menu == null;
    if (f.menu != null) {
      if (this.menu.childElementCount !== left.length)
        this.menu.replaceChildren(
          ...left.map((_, i) => {
            const b = el('button');
            b.type = 'button';
            b.tabIndex = -1;
            b.setAttribute('role', 'menuitem');
            b.onclick = () => this.act(COMMAND, -1, i);
            return b;
          }),
        );
      left.forEach(([c], i) => {
        const b = this.menu.children[i];
        set(b, 'textContent', c);
        const on = i === f.menu;
        if (on && !b.classList.contains('on')) b.scrollIntoView({ block: 'nearest' });
        b.classList.toggle('on', on);
      });
    }
    if (f.kind === 'canvas') return;
    set(this.title, 'textContent', f.title ?? '');
    this.title.hidden = !f.title;
    set(this.ticker.firstChild, 'textContent', f.ticker ?? '');
    this.ticker.hidden = !f.ticker;
    if (f.ticker) this.ticker.style.setProperty('--n', Math.max(6, f.ticker.length * 0.22 + 5) + 's');
    if (f.kind === 'alert') {
      set(this.text, 'textContent', f.text ?? '');
      this.draw(this.picture, f.image);
    }
    // The soft keys, where the phone had them.
    const keys = [
      left.length === 1
        ? [left[0][0], () => this.act(COMMAND, -1, 0)]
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
      right < 0 ? null : [commands[right], () => this.act(COMMAND, -1, right)],
    ];
    this.bar.hidden = !keys.some(Boolean);
    if (this.bar.childElementCount !== 2)
      this.bar.replaceChildren(
        ...[0, 1].map((i) => {
          const b = el('button');
          b.type = 'button';
          b.onclick = () => this.keys[i]?.[1]();
          return b;
        }),
      );
    this.keys = keys;
    keys.forEach((k, i) => {
      const b = this.bar.children[i];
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
      this.items = items.map((i, n) => this.make(i, n, f.kind));
      this.gone.replaceChildren(...this.items.map((i) => i.root));
    }
    items.forEach((i, n) => this.items[n].fill(i));
    const at = `${f.focus} ${items[f.focus]?.row}`;
    this.items.forEach((i, n) => i.root.classList.toggle('on', n === f.focus));
    if (at !== this.at) {
      this.at = at;
      const it = this.items[f.focus];
      (it?.spot?.() ?? it?.root)?.scrollIntoView({ block: 'nearest' });
      // The arrows moved the focus: the field it is on takes the keyboard. Not on a phone, where that would open one.
      if (it && matchMedia('(pointer: fine)').matches) {
        if (it.input) {
          if (document.activeElement !== it.input) it.input.focus({ preventScroll: true });
        } else if (this.writing) document.activeElement.blur();
      }
    }
    this.above();
  }
  /** Puts an image of the game's into `box`, at the size its pixels have on the game's screen. */
  draw(box, image) {
    const id = image?.[0];
    const p = image && this.pictures.get(id);
    box.hidden = !image;
    if (!p) {
      if (!image) box.replaceChildren();
      return;
    }
    if (box.firstChild?.of === p) return;
    const c = el('canvas');
    c.width = p.w;
    c.height = p.h;
    c.of = p;
    c.style.setProperty('--iw', p.w);
    c.setAttribute('aria-hidden', 'true');
    if (p.w && p.h) c.getContext('2d').putImageData(new ImageData(p.px, p.w, p.h), 0, 0);
    box.replaceChildren(c);
  }
  make(i, n, kind) {
    const root = el('div', `ps-item is-${i.kind}`);
    const label = el('label', 'ps-label');
    const uid = `ps-${n}`;
    root.append(label);
    const it = { root, fill: () => {} };
    const act = (...a) => this.act(...a);
    const labels = (f) => {
      set(label, 'textContent', f.label ?? '');
      label.hidden = !f.label;
      root.dataset.place = ['', 'left', 'right', 'center'][f.place ?? 0];
    };
    if (i.kind === 'text') {
      // With a command it is a button or a link; without, prose.
      const t = el(i.commands ? 'button' : 'p', 'ps-text');
      if (i.commands) {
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
      const b = el(i.commands ? 'button' : 'div', 'ps-picture');
      if (i.commands) {
        b.type = 'button';
        b.onclick = () => act(COMMAND, n, 0);
      }
      root.append(b);
      it.fill = (f) => {
        labels(f);
        this.draw(b, f.image);
      };
    } else if (i.kind === 'field') {
      const rule = i.rule & 0xffff;
      const long = kind === 'text' && !(i.rule & SECRET) && ![NUMERIC, PHONE, DECIMAL].includes(rule);
      const e = (it.input = el(long ? 'textarea' : 'input', 'ps-entry'));
      e.id = label.htmlFor = uid;
      if (!long) e.type = i.rule & SECRET ? 'password' : 'text';
      if (KIND[rule]) e.inputMode = KIND[rule];
      e.autocomplete = 'off';
      e.spellcheck = false;
      e.enterKeyHint = 'done';
      e.readOnly = !!(i.rule & FIXED);
      if (rule) e.autocapitalize = 'off';
      e.addEventListener('focus', () => {
        if (this.now?.focus !== n) act(FOCUS, n);
      });
      e.addEventListener('input', () => act(TEXT, n, 0, e.value));
      e.addEventListener('keydown', (k) => {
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
        if (kind === 'text') e.setAttribute('aria-label', this.title.textContent);
        set(e, 'maxLength', f.max);
        if (this.settled && !e.composing) set(e, 'value', f.text ?? '');
      };
      e.addEventListener('compositionstart', () => {
        e.composing = true;
      });
      e.addEventListener('compositionend', () => {
        e.composing = false;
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
          if (s.options.length !== f.rows.length || f.rows.some((r, k) => s.options[k].text !== r.text))
            s.replaceChildren(...f.rows.map((r) => new Option(r.text)));
          set(
            s,
            'selectedIndex',
            f.rows.findIndex((r) => r.on),
          );
        };
      } else {
        const list = el('div', 'ps-rows');
        list.setAttribute('role', i.type === 3 ? 'list' : i.type === 1 ? 'radiogroup' : 'group');
        root.append(list);
        it.fill = (f) => {
          labels(f);
          if (f.label) list.setAttribute('aria-label', f.label);
          while (list.childElementCount > f.rows.length) list.lastChild.remove();
          while (list.childElementCount < f.rows.length) {
            const k = list.childElementCount;
            const b = el('button', 'ps-row', i.type === 3 ? null : el('i'), el('span', 'ps-picture'), el('span'));
            b.type = 'button';
            b.onclick = () => act(i.type === 2 && this.now.items[n].rows[k].on ? DROP : PICK, n, k);
            list.append(b);
          }
          f.rows.forEach((r, k) => {
            const b = list.children[k];
            set(b.lastChild, 'textContent', r.text ?? '');
            this.draw(b.querySelector('.ps-picture'), r.image);
            b.classList.toggle('at', k === f.row);
            if (i.type !== 3) {
              attr(b, 'role', i.type === 1 ? 'radio' : 'checkbox');
              attr(b, 'aria-checked', r.on ? 'true' : 'false');
            }
          });
          it.spot = () => list.children[f.row];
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
          set(e, 'max', String(f.max));
          if (document.activeElement !== e || +e.value !== f.value) set(e, 'value', String(f.value));
          e.style.setProperty('--v', f.max > 0 ? f.value / f.max : 0);
        };
      } else {
        const e = el('progress', 'ps-progress');
        root.append(e);
        it.fill = (f) => {
          labels(f);
          if (f.max > 0) {
            e.max = f.max;
            e.value = f.value;
          } else e.removeAttribute('value');
        };
      }
    } else if (i.kind === 'date') {
      const e = el('input', 'ps-entry');
      e.type = ['', 'date', 'time', 'datetime-local'][i.mode] || 'datetime-local';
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
        const d = new Date(f.time);
        const day = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
        const time = `${two(d.getHours())}:${two(d.getMinutes())}`;
        set(e, 'value', f.time == null ? '' : i.mode === 1 ? day : i.mode === 2 ? time : `${day}T${time}`);
      };
    } else
      it.fill = (f) => {
        root.style.setProperty('--sh', Math.max(f.height, 0));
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
        f.commands.slice(from).forEach((c, k) => set(row.children[k], 'textContent', c));
      };
    }
    // An image with a command but no picture yet still needs something to press.
    if (i.commands && i.kind === 'text') {
      const was = it.fill;
      it.fill = (f) => {
        was(f);
        const t = root.querySelector('.ps-text');
        if (!f.text) {
          t.hidden = false;
          set(t, 'textContent', f.commands[0]);
        }
      };
    }
    return it;
  }
}
