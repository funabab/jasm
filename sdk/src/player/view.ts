import { DIGIT_KEYS } from '../../../web/src/emulator/controls/touch-keys.ts';
import { KEY_LABELS } from '../../../web/src/emulator/player/keys.ts';
import { h } from '../../../web/src/shared/elements.ts';
import { createIcon, createIconButton } from './icons.ts';
import type { Icon } from './icons.ts';

export interface PlayerView {
  root: HTMLElement;
  screen: HTMLElement;
  picture: HTMLElement;
  cover: HTMLElement;
  notice: HTMLElement;
  announcement: HTMLElement;
  bar: HTMLElement;
  buttons: Record<'pause' | 'sound' | 'type' | 'keep' | 'settings' | 'full' | 'close', HTMLButtonElement>;
  stage: HTMLElement;
  soft: { row: HTMLElement; left: HTMLButtonElement; right: HTMLButtonElement };
  arrows: HTMLElement;
  digits: HTMLElement;
  settings: HTMLElement;
}
export type BarActions = Record<keyof PlayerView['buttons'], () => unknown>;

const ARROWS: readonly Icon[] = ['up', 'left', 'right', 'down'];

const keyButton = (key: string, label: string, content: string | Node) =>
  h('button', { type: 'button', tabIndex: -1, dataset: { key }, 'aria-label': label }, content);

function createArrows() {
  const arrows = h('div.jasm-arrows', { role: 'group', 'aria-label': 'Arrows' });
  for (const name of ARROWS)
    arrows.append(keyButton(name, name.charAt(0).toUpperCase() + name.slice(1), createIcon(name)));
  arrows.append(keyButton('fire', 'OK', 'OK'));
  return arrows;
}

const createDigits = () =>
  h(
    'div.jasm-digits',
    { role: 'group', 'aria-label': 'Number keys' },
    DIGIT_KEYS.map((key) => keyButton(key, KEY_LABELS[key], KEY_LABELS[key])),
  );

export function createView(actions: BarActions): PlayerView {
  const picture = h('div.jasm-picture');
  const cover = h('div.jasm-cover');
  const notice = h('p.jasm-notice', { hidden: true });
  const announcement = h('p.jasm-announcement', { 'aria-live': 'polite' });
  const screen = h('div.jasm-screen', { tabIndex: 0, role: 'group' }, picture, notice, cover);
  const stage = h('div.jasm-stage', null, screen);
  const buttons: PlayerView['buttons'] = {
    pause: createIconButton('pause', 'Pause', actions.pause),
    sound: createIconButton('loud', 'Mute', actions.sound),
    type: createIconButton('type', 'Type letters', actions.type),
    keep: createIconButton('keep', 'Save this moment', actions.keep),
    settings: createIconButton('tune', 'Settings', actions.settings),
    full: createIconButton('full', 'Full screen', actions.full),
    close: createIconButton('close', 'Choose another game', actions.close),
  };
  for (const [name, button] of Object.entries(buttons)) button.classList.add(`jasm-button-${name}`);
  const bar = h(
    'div.jasm-bar',
    { role: 'toolbar', 'aria-label': 'Player' },
    buttons.pause,
    buttons.sound,
    buttons.type,
    h('span.jasm-gap'),
    buttons.keep,
    buttons.settings,
    buttons.full,
    buttons.close,
  );
  const left = keyButton('softl', 'Left soft key', '');
  const right = keyButton('softr', 'Right soft key', '');
  const row = h('div.jasm-soft', null, left, right);
  const arrows = createArrows();
  const digits = createDigits();
  const settings = h('div.jasm-settings', { hidden: true, role: 'group', 'aria-label': 'Settings' });
  const root = h('div.jasm', null, stage, bar, row, arrows, digits, settings, announcement);
  return {
    root,
    screen,
    picture,
    cover,
    notice,
    announcement,
    bar,
    buttons,
    stage,
    soft: { row, left, right },
    arrows,
    digits,
    settings,
  };
}
