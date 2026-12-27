import { PHONE_SCREENS } from '../../emulator/discovery/phone-screen-sizes.ts';
import { h } from '../../shared/elements.ts';

export interface ScreenSizeList {
  readonly el: HTMLElement;
  get value(): string | null;
  set value(size: string);
}
export interface ScreenSizeListOptions {
  first?: [value: string, label: string][];
  value: string;
  label: string;
  id?: string;
  change?: (value: string) => void;
}

const SHORTEST_SIDE = 64;
const LONGEST_SIDE = 1024;
const OTHER_SIZE = 'other';

export const formatScreenSize = (size: string): string => size.replace('x', ' × ');
const isSize = (value: string) => /^\d+x\d+$/.test(value);

export function createScreenSizeList({ first = [], value, label, id, change }: ScreenSizeListOptions): ScreenSizeList {
  const firstValues = first.map(([firstValue]) => firstValue);
  const phoneScreens = PHONE_SCREENS.filter((size) => !firstValues.includes(size));
  let latestSize = '240x320';

  const createSideField = (name: string) =>
    h('input', {
      type: 'number',
      min: SHORTEST_SIDE,
      max: LONGEST_SIDE,
      step: 1,
      inputmode: 'numeric',
      'aria-label': name,
      onchange: () => reportChange(),
    });
  const widthField = createSideField('Width');
  const heightField = createSideField('Height');
  const list = h(
    'select',
    {
      'aria-label': label,
      'data-f': id,
      onchange: () => {
        showFieldsIfNeeded();
        if (list.value === OTHER_SIZE) widthField.focus();
        else reportChange();
      },
    },
    first.map(([firstValue, text]) => h('option', { value: firstValue }, text)),
    phoneScreens.map((size) => h('option', { value: size }, formatScreenSize(size))),
    h('option', { value: OTHER_SIZE }, 'Another size…'),
  );
  const fields = h('div.sides', { hidden: true }, widthField, h('span', { 'aria-hidden': 'true' }, '×'), heightField);

  const fillFields = (size: string) => {
    [widthField.value = '', heightField.value = ''] = size.split('x');
  };
  const sideIn = (field: HTMLInputElement) =>
    Math.min(LONGEST_SIDE, Math.max(SHORTEST_SIDE, Math.round(+field.value) || 0));
  const currentValue = () => {
    if (list.value !== OTHER_SIZE) return list.value;
    return +widthField.value && +heightField.value ? `${sideIn(widthField)}x${sideIn(heightField)}` : null;
  };
  const showFieldsIfNeeded = () => {
    fields.hidden = list.value !== OTHER_SIZE;
    if (!fields.hidden && !widthField.value) fillFields(latestSize);
  };
  function reportChange() {
    const chosen = currentValue();
    if (!chosen) return;
    if (list.value === OTHER_SIZE) fillFields(chosen);
    if (isSize(chosen)) latestSize = chosen;
    change?.(chosen);
  }
  function setValue(chosen: string) {
    if (isSize(chosen)) latestSize = chosen;
    if (firstValues.includes(chosen) || phoneScreens.includes(chosen)) list.value = chosen;
    else {
      fillFields(chosen);
      list.value = OTHER_SIZE;
    }
    showFieldsIfNeeded();
  }

  setValue(value);
  return {
    el: h('div.size', null, h('div.key.choose', null, list, h('i')), fields),
    get value(): string | null {
      return currentValue();
    },
    set value(size: string) {
      setValue(size);
    },
  };
}
