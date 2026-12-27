import type { PhoneKey } from '../../emulator/player/keys.ts';
import { dissolve } from '../../shared/dither.ts';
import { $ } from '../../shared/dom.ts';

interface Keypad {
  toggle(): void;
  close(): void;
}

const APPEAR_MS = 420;
const KEY_ROWS: PhoneKey[][] = [
  ['softl', 'fire', 'softr'],
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['star', '0', 'hash'],
];
const SPOKEN_NAMES: Partial<Record<PhoneKey, string>> = {
  softl: 'Left soft key',
  softr: 'Right soft key',
  fire: 'OK',
  star: 'Star',
  hash: 'Hash',
};
const SIGNS: Partial<Record<PhoneKey, string>> = { fire: 'OK', star: '*', hash: '#' };

function createKey(key: PhoneKey): HTMLButtonElement {
  const button = document.createElement('button');
  button.className = 'key';
  button.type = 'button';
  button.dataset.key = key;
  button.setAttribute('aria-label', SPOKEN_NAMES[key] ?? key);
  if (key === 'softl' || key === 'softr') button.append(document.createElement('s'));
  else button.textContent = SIGNS[key] ?? key;
  return button;
}

export function createKeypad(section: HTMLElement): Keypad {
  const pad = $('.pad', section);
  const switchButton = $('.pad-open', section);
  const switchLabel = $('.pad-open > :last-child', section);
  const keysOnDemand: HTMLElement[] = [];
  for (const key of KEY_ROWS.flat()) {
    const button = createKey(key);
    if (key !== 'fire') {
      button.style.visibility = 'hidden';
      keysOnDemand.push(button);
    }
    pad.append(button);
  }

  const isOpen = () => section.classList.contains('padded');
  function setOpen(shouldOpen: boolean) {
    if (shouldOpen === isOpen()) return;
    section.classList.toggle('padded', shouldOpen);
    switchButton.setAttribute('aria-expanded', String(shouldOpen));
    switchLabel.textContent = shouldOpen ? 'Fewer keys' : 'All keys';
    for (const button of keysOnDemand) dissolve(button, shouldOpen, shouldOpen ? APPEAR_MS : 0);
  }
  return { toggle: () => setOpen(!isOpen()), close: () => setOpen(false) };
}
