// Two pieces for choosing between things by eye, used by the landing page and by the player's
// settings: a chooser for a list of any length, and a line between two versions of one picture.
// Their looks are styles/compare.css.
import { h } from './play/ui.js';
import ICONS from './icons.js';
import { within } from '../js/turn.js';

function drawn(name) {
  const [w, t, d] = ICONS[name];
  const NS = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(NS, 'svg');
  const p = document.createElementNS(NS, 'path');
  s.setAttribute('viewBox', `0 0 ${w} ${t}`);
  s.setAttribute('aria-hidden', 'true');
  p.setAttribute('d', d);
  s.append(p);
  return s;
}

/**
 * One of `items`, each `[value, name, note]`: a key with its name that opens the list, and a key on
 * either side for the one before and the one after. `change` hears of a choice. `mark` starts the
 * `data-f` of each part, by which the settings find the focus again after they were redrawn.
 */
export function chooser({ items, value, label, change, mark = 'choose' }) {
  let at = 0;
  const name = h('b');
  const count = h('i');
  const id = `${mark}-list`;
  const list = h(
    'div.chooser-list',
    { id, role: 'listbox', 'aria-label': label, hidden: true },
    items.map(([v, n, note], i) =>
      h(
        'button',
        {
          type: 'button',
          role: 'option',
          tabIndex: -1,
          'data-f': mark + v,
          onclick: () => {
            open(false);
            set(i);
            change(v);
          },
        },
        h('b', null, n),
        note && h('small', null, note),
      ),
    ),
  );
  const top = h(
    'button.key.chooser-now',
    {
      type: 'button',
      'aria-haspopup': 'listbox',
      'aria-expanded': 'false',
      'aria-controls': id,
      'data-f': mark,
      onclick: () => open(list.hidden),
    },
    name,
    count,
    h('s'),
  );
  const turn = (by) => {
    set((at + by + items.length) % items.length);
    change(items[at][0]);
  };
  const el = h(
    'div.chooser',
    { role: 'group', 'aria-label': label },
    h(
      'button.key',
      { type: 'button', 'aria-label': `${label}: the one before`, 'data-f': mark + '-before', onclick: () => turn(-1) },
      drawn('previous'),
    ),
    top,
    h(
      'button.key',
      { type: 'button', 'aria-label': `${label}: the next one`, 'data-f': mark + '-after', onclick: () => turn(1) },
      drawn('next'),
    ),
    list,
  );
  function set(i) {
    at = i;
    name.textContent = items[i][1];
    count.textContent = `${i + 1} of ${items.length}`;
    top.setAttribute('aria-label', `${label}: ${items[i][1]}, ${i + 1} of ${items.length}`);
    for (const [k, b] of [...list.children].entries()) b.setAttribute('aria-selected', k === i);
  }
  const outside = (e) => {
    if (!el.contains(e.target)) open(false);
  };
  function open(on) {
    if (on !== list.hidden) return;
    const inside = list.contains(document.activeElement);
    list.hidden = !on;
    top.setAttribute('aria-expanded', on);
    if (on) {
      list.children[at].focus({ preventScroll: true });
      list.scrollTop = list.children[at].offsetTop - list.clientHeight / 2;
      list.scrollIntoView({ block: 'nearest' });
      addEventListener('pointerdown', outside, true);
    } else {
      removeEventListener('pointerdown', outside, true);
      if (inside) top.focus();
    }
  }
  el.addEventListener('keydown', (e) => {
    if (list.hidden || e.metaKey || e.ctrlKey || e.altKey) return;
    const all = [...list.children];
    const i = all.indexOf(document.activeElement);
    const last = all.length - 1;
    const to =
      { ArrowDown: Math.min(i + 1, last), ArrowUp: Math.max(i - 1, 0), Home: 0, End: last }[e.key] ??
      (/^\S$/.test(e.key)
        ? [...all.keys()]
            .map((k) => (i + 1 + k) % all.length)
            .find((k) => items[k][1].toLowerCase().startsWith(e.key.toLowerCase()))
        : undefined);
    if (e.key === 'Tab') {
      open(false);
      return;
    }
    if (e.key === 'Escape') open(false);
    else if (to !== undefined) all[to].focus();
    else if (!/^( |Enter|\S)$/.test(e.key)) return;
    // The page's own keys rest while the list is open; Enter and Space press what has the focus.
    e.stopPropagation();
    if (!/^( |Enter)$/.test(e.key)) e.preventDefault();
  });
  set(
    Math.max(
      0,
      items.findIndex(([v]) => v === value),
    ),
  );
  return el;
}

/**
 * The line in `area` between two versions of a picture. It goes where it is dragged or tapped, or by
 * the arrow keys, and `move` hears how far from the left it stands, 0 to 1. Answers a function that puts it somewhere.
 */
export function divider(area, label, move) {
  let at = 0.5;
  const el = h('div.divider', {
    role: 'slider',
    tabIndex: 0,
    'aria-label': label,
    'aria-valuemin': '0',
    'aria-valuemax': '100',
  });
  const put = (v) => {
    at = Math.min(1, Math.max(0, v));
    el.style.left = at * 100 + '%';
    el.setAttribute('aria-valuenow', Math.round(at * 100));
  };
  const go = (v) => {
    put(v);
    move(at);
  };
  const to = (e) => {
    go(within(e, area)[0]);
  };
  let held = null;
  // A finger may be about to scroll the page, so the line waits until it moves sideways or lets go.
  area.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    held = e.pointerId;
    area.setPointerCapture(held);
    if (e.pointerType === 'mouse') to(e);
  });
  area.addEventListener('pointermove', (e) => {
    if (e.pointerId === held) to(e);
  });
  for (const t of ['pointerup', 'pointercancel'])
    area.addEventListener(t, (e) => {
      if (e.pointerId === held) held = null;
    });
  area.addEventListener('click', (e) => {
    if (e.detail) to(e);
  });
  el.addEventListener('keydown', (e) => {
    const v = { ArrowLeft: at - 0.02, ArrowRight: at + 0.02, Home: 0, End: 1 }[e.key];
    if (v !== undefined) {
      e.preventDefault();
      e.stopPropagation();
      go(v);
    }
  });
  area.append(el);
  put(at);
  return put;
}
