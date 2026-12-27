// Choosing a screen size: a list of what phones had, and a width and height of one's own. Used by
// the settings of a game and by the step that adds a file (fitting.ts).
import { h } from '../../shared/elements.ts';
import { PHONE_SCREENS } from '../../emulator/discovery/phone-screen-sizes.ts';

export const shown = (s: string): string => s.replace('x', ' × ');
const LEAST = 64;
const MOST = 1024; // the core takes 64 to 2048
export interface SizeList {
  readonly el: HTMLElement;
  /** The choice, or null while a size of one's own is not whole. */
  get value(): string | null;
  set value(v: string);
}
export interface SizeChoice {
  first?: [value: string, words: string][];
  value: string;
  label: string;
  id?: string;
  change?: (v: string) => void;
}
/**
 * The list with its value. `first` are entries that stand before the phones,
 * as [value, words]; `change` hears every choice that is a size (or one of `first`).
 */
export function sizeList({ first = [], value, label, id, change }: SizeChoice): SizeList {
  const own = first.map(([v]) => v);
  const known = PHONE_SCREENS.filter((s) => !own.includes(s));
  const side = (name: string) =>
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
  const side_ = (el: HTMLInputElement) => Math.min(MOST, Math.max(LEAST, Math.round(+el.value) || 0));
  const both = (s: string) => {
    const [w = '', t = ''] = s.split('x');
    wide.value = w;
    high.value = t;
  };
  const now = () =>
    list.value !== 'other' ? list.value : +wide.value && +high.value ? `${side_(wide)}x${side_(high)}` : null;
  const turn = () => {
    free.hidden = list.value !== 'other';
    if (!free.hidden && !wide.value) both(last);
  };
  let last = '240x320';
  function told() {
    const v = now();
    if (!v) return;
    if (list.value === 'other') both(v);
    if (/^\d+x\d+$/.test(v)) last = v;
    change?.(v);
  }
  function put(v: string) {
    if (/^\d+x\d+$/.test(v)) last = v;
    if (own.includes(v) || known.includes(v)) list.value = v;
    else {
      both(v);
      list.value = 'other';
    }
    turn();
  }
  put(value);
  return {
    el: h('div.size', null, h('div.key.choose', null, list, h('i')), free),
    get value(): string | null {
      return now();
    },
    set value(v: string) {
      put(v);
    },
  };
}
