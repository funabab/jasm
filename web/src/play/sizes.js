// Choosing a screen size: a list of what phones had, and a width and height of one's own. Used by
// the settings of a game and by the step that adds a file (fitting.js).
import { h } from './ui.js';
import { PHONES } from '../../js/size.js';

export const shown = (s) => s.replace('x', ' × ');
const LEAST = 64;
const MOST = 1024; // the core takes 64 to 2048
/**
 * The list as `{ el, get value(), set value(v) }`. `first` are entries that stand before the phones,
 * as [value, words]; `change` hears every choice that is a size (or one of `first`).
 */
export function sizeList({ first = [], value, label, id, change }) {
  const own = first.map(([v]) => v);
  const known = PHONES.filter((s) => !own.includes(s));
  const side = (name) =>
    h('input', {
      type: 'number',
      min: LEAST,
      max: MOST,
      step: 1,
      inputmode: 'numeric',
      'aria-label': name,
      onchange: () => told(),
    });
  const wide = side('Width');
  const high = side('Height');
  const list = h(
    'select',
    {
      'aria-label': label,
      'data-f': id,
      onchange: () => {
        turn();
        if (list.value !== 'other') told();
        else wide.focus();
      },
    },
    ...first.map(([v, l]) => h('option', { value: v }, l)),
    ...known.map((s) => h('option', { value: s }, shown(s))),
    h('option', { value: 'other' }, 'Another size…'),
  );
  const free = h('div.sides', { hidden: true }, wide, h('span', { 'aria-hidden': 'true' }, '×'), high);
  const side_ = (el) => Math.min(MOST, Math.max(LEAST, Math.round(+el.value) || 0));
  const now = () =>
    list.value !== 'other' ? list.value : +wide.value && +high.value ? `${side_(wide)}x${side_(high)}` : null;
  const turn = () => {
    free.hidden = list.value !== 'other';
    if (!free.hidden && !wide.value) [wide.value, high.value] = last.split('x');
  };
  let last = '240x320';
  function told() {
    const v = now();
    if (!v) return;
    if (list.value === 'other') [wide.value, high.value] = v.split('x');
    if (/^\d+x\d+$/.test(v)) last = v;
    change?.(v);
  }
  function put(v) {
    if (/^\d+x\d+$/.test(v)) last = v;
    if (own.includes(v) || known.includes(v)) list.value = v;
    else {
      [wide.value, high.value] = v.split('x');
      list.value = 'other';
    }
    turn();
  }
  put(value);
  return {
    el: h('div.size', null, h('div.key.choose', null, list, h('i')), free),
    get value() {
      return now();
    },
    set value(v) {
      put(v);
    },
  };
}
