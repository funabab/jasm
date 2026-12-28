import { h } from '../../../../web/src/shared/elements.ts';
import type { Child } from '../../../../web/src/shared/elements.ts';
import type { PlayerSettings } from '../../types.ts';
import type { PlayerHost } from '../host.ts';
import type { Setting } from './values.ts';

type Options<Value> = readonly (readonly [value: Value, label: string])[];

function changeOf<K extends Setting>(name: K, value: PlayerSettings[K]): Partial<PlayerSettings> {
  const change: Partial<PlayerSettings> = {};
  change[name] = value;
  return change;
}

export const hint = (text: string): HTMLElement => h('p.jasm-hint', null, text);

export function segments<K extends Setting>(
  host: PlayerHost,
  name: K,
  label: string,
  options: Options<PlayerSettings[K]>,
): HTMLElement {
  const buttons = options.map(([value, text]) =>
    h(
      'button',
      {
        type: 'button',
        'aria-pressed': String(host.settings[name] === value),
        dataset: { focus: `${name} ${String(value)}` },
        onclick: () => host.chooseSettings(changeOf(name, value)),
      },
      text,
    ),
  );
  return h(
    'div.jasm-row',
    null,
    h('span', null, label),
    h('div.jasm-seg', { role: 'group', 'aria-label': label }, buttons),
  );
}

export function list<K extends Setting>(
  host: PlayerHost,
  name: K,
  label: string,
  options: Options<PlayerSettings[K]>,
): HTMLElement {
  const select = h(
    'select',
    { dataset: { focus: name } },
    options.map(([value, text]) => h('option', { selected: host.settings[name] === value }, text)),
  );
  select.addEventListener('change', () => {
    const chosen = options[select.selectedIndex];
    if (chosen) host.chooseSettings(changeOf(name, chosen[0]));
  });
  return h('label.jasm-row', null, h('span', null, label), select);
}

export function slider(
  label: string,
  { value, min, max, focus }: { value: number; min: number; max: number; focus: string },
  change: (value: number) => void,
): HTMLElement {
  const input = h('input', { type: 'range', min, max, step: 5, dataset: { focus } });
  input.value = String(value);
  input.addEventListener('input', () => change(input.valueAsNumber));
  return h('label.jasm-row', null, h('span', null, label), input);
}

export const action = (label: Child, onclick: () => unknown, focus: string): HTMLButtonElement =>
  h('button.jasm-action', { type: 'button', dataset: { focus }, onclick }, label);

export function confirmedAction(
  label: string,
  { question, confirm, focus }: { question: string; confirm: string; focus: string },
  run: () => unknown,
): HTMLElement {
  const place = h('div.jasm-confirm');
  const showLabel = () => {
    place.replaceChildren(action(label, ask, focus));
    place.querySelector('button')?.focus();
  };
  const ask = () => {
    const cancel = action('Cancel', showLabel, `${focus} cancel`);
    place.replaceChildren(hint(question), action(confirm, run, `${focus} confirm`), cancel);
    cancel.focus();
  };
  place.append(action(label, ask, focus));
  return place;
}
