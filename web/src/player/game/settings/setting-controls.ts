import { h } from '../../../shared/elements.ts';
import type { Child } from '../../../shared/elements.ts';
import { ask } from '../../interface/dialog.ts';
import {
  changeSetting,
  gameHasOwnSettings,
  hasOwnPreferences,
  setGameHasOwnSettings,
  settings,
} from '../../settings.ts';
import type { Setting, Settings } from '../../settings.ts';
import type { SettingsTab } from '../game-state.ts';
import { drawPanel } from '../settings-panel.ts';
import { applySetting, chooseSetting } from './apply-settings.ts';

type SettingOfType<T> = { [K in Setting]: Settings[K] extends T ? K : never }[Setting];

const LOOKS_AND_CONTROLS = ['look', 'volume', 'keypad', 'fit', 'pad', 'stats'] as const;
const tabsShowingMore = new Set<SettingsTab>();

export const explanation = (text: Child): HTMLElement => h('p.aside', null, text);

export const settingButton = (id: string, label: Child, onclick: () => unknown): HTMLButtonElement =>
  h('button.key', { type: 'button', 'data-f': id, onclick }, label);

export const optionGroup = <Value extends string | number>({
  options,
  isChosen,
  onChoose,
  idPrefix,
  label,
}: {
  options: readonly (readonly [value: Value, label: string])[];
  isChosen: (value: Value) => boolean;
  onChoose: (value: Value) => unknown;
  idPrefix: string;
  label?: string;
}): HTMLElement =>
  h(
    'div.pick',
    { role: 'group', 'aria-label': label },
    options.map(([value, name]) => {
      const button = settingButton(idPrefix + value, name, () => onChoose(value));
      button.setAttribute('aria-pressed', String(isChosen(value)));
      return button;
    }),
  );

export const choice = <K extends SettingOfType<string | number>>(
  setting: K,
  options: readonly (readonly [value: Settings[K] & (string | number), label: string])[],
  title: string,
): HTMLElement =>
  h(
    'fieldset',
    null,
    h('legend', null, title),
    optionGroup({
      options,
      isChosen: (value) => settings[setting] === value,
      onChoose: (value) => chooseSetting(setting, value),
      idPrefix: setting,
    }),
  );

const switchButton = (id: string, label: string, isOn: boolean, onclick: () => unknown): HTMLElement =>
  h(
    'button.toggle',
    { type: 'button', role: 'switch', 'aria-checked': String(isOn), 'data-f': id, onclick },
    label,
    h('i'),
  );

export const onOffSwitch = (setting: SettingOfType<boolean>, label: string): HTMLElement =>
  switchButton(setting, label, settings[setting], () => chooseSetting(setting, !settings[setting]));

export function percentSlider(setting: 'dead' | 'volume', label: string, min: number, max: number): HTMLElement {
  const percent = () => Math.round(settings[setting] * 100) + '%';
  const output = h('output', null, percent());
  const slider: HTMLInputElement = h('input', {
    type: 'range',
    min,
    max,
    step: 0.05,
    value: settings[setting],
    'aria-label': label,
    'data-f': setting,
    oninput: () => {
      changeSetting(setting, +slider.value);
      output.textContent = percent();
      applySetting(setting);
    },
  });
  return h('fieldset', null, h('legend', null, `${label} `, output), slider);
}

export function moreSettings(tab: SettingsTab, ...content: Child[]): HTMLElement {
  const details: HTMLDetailsElement = h(
    'details.more',
    {
      ontoggle: () => {
        if (details.open) tabsShowingMore.add(tab);
        else tabsShowingMore.delete(tab);
      },
    },
    h('summary', { 'data-f': 'more' + tab }, 'More'),
    h('div.more-in', null, content),
  );
  details.open = tabsShowingMore.has(tab);
  return details;
}

async function toggleOwnSettings() {
  if (
    gameHasOwnSettings() &&
    hasOwnPreferences() &&
    !(await ask({
      title: 'Use the shared settings?',
      text: 'What you chose for this game alone is forgotten. It then looks, sounds and plays as you set it for all games.',
      yes: 'Use shared',
    }))
  )
    return;
  setGameHasOwnSettings(!gameHasOwnSettings());
  for (const setting of LOOKS_AND_CONTROLS) applySetting(setting);
  drawPanel();
}

export const ownSettingsSwitch = (): HTMLElement =>
  switchButton('alone', 'Only for this game', gameHasOwnSettings(), toggleOwnSettings);
