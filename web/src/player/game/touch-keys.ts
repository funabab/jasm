import { isPhoneKey, KEY_LABELS } from '../../emulator/player/keys.ts';
import type { PhoneKey } from '../../emulator/player/keys.ts';
import { createButtonHint } from '../../shared/button-marks.ts';
import { $, $$ } from '../../shared/dom.ts';
import { h } from '../../shared/elements.ts';
import { positionWithin } from '../../shared/pointer.ts';
import { settings } from '../settings.ts';
import { arrowRing, digitKeys, sill } from './game-elements.ts';
import { pressShownKey } from './key-presses.ts';

const DIGIT_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'star', '0', 'hash'] as const;
const LETTERS: Partial<Record<PhoneKey, string>> = {
  2: 'abc',
  3: 'def',
  4: 'ghi',
  5: 'jkl',
  6: 'mno',
  7: 'pqrs',
  8: 'tuv',
  9: 'wxyz',
  0: '␣',
};
const ARROWS_CLOCKWISE = ['right', 'down', 'left', 'up'] as const;
const DIGIT_BETWEEN: Record<string, PhoneKey> = {
  'up-left': '1',
  'up-right': '3',
  'down-left': '7',
  'down-right': '9',
};
const CENTRE_RADIUS = 0.17;
const DIAGONAL_FROM = 0.3;

const preventDefault = (e: Event) => e.preventDefault();

function followPointers(
  el: HTMLElement,
  { onDown, onMove, onUp }: Record<'onDown' | 'onUp', (e: PointerEvent) => void> & { onMove?(e: PointerEvent): void },
) {
  el.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    onDown(e);
  });
  if (onMove) el.addEventListener('pointermove', onMove);
  for (const type of ['pointerup', 'pointercancel'] as const) el.addEventListener(type, onUp);
  el.addEventListener('contextmenu', preventDefault);
}

function pressWhileHeld(button: HTMLElement) {
  const { key } = button.dataset;
  if (!isPhoneKey(key)) return;
  followPointers(button, {
    onDown: (e) => pressShownKey(key, 'screen' + e.pointerId, true),
    onUp: (e) => pressShownKey(key, 'screen' + e.pointerId, false),
  });
}

function keysUnderThumb(e: PointerEvent): PhoneKey[] {
  const [left, top] = positionWithin(e, arrowRing);
  const x = left - 0.5;
  const y = top - 0.5;
  if (Math.hypot(x, y) < CENTRE_RADIUS) return ['fire'];
  const quarterTurns = Math.atan2(y, x) / (Math.PI / 2);
  const nearest = Math.round(quarterTurns);
  const offset = quarterTurns - nearest;
  const arrowAt = (turns: number) => ARROWS_CLOCKWISE[(turns + 4) % 4] ?? 'right';
  const arrows: PhoneKey[] = [arrowAt(nearest)];
  if (settings.diagonals === 'off' || Math.abs(offset) <= DIAGONAL_FROM) return arrows;
  arrows.push(arrowAt(nearest + Math.sign(offset)));
  if (settings.diagonals !== 'numbers') return arrows;
  const vertical = arrows.find((arrow) => arrow === 'up' || arrow === 'down');
  const horizontal = arrows.find((arrow) => arrow === 'left' || arrow === 'right');
  const digit = DIGIT_BETWEEN[`${vertical}-${horizontal}`];
  return digit ? [digit] : arrows;
}

function setUpArrowRing() {
  const keysByPointer = new Map<number, PhoneKey[]>();
  const hold = (pointerId: number, keys: PhoneKey[]) => {
    const heldKeys = keysByPointer.get(pointerId) ?? [];
    const source = 'ring' + pointerId;
    for (const key of heldKeys) if (!keys.includes(key)) pressShownKey(key, source, false);
    for (const key of keys) if (!heldKeys.includes(key)) pressShownKey(key, source, true);
    if (keys.length) keysByPointer.set(pointerId, keys);
    else keysByPointer.delete(pointerId);
  };
  followPointers(arrowRing, {
    onDown: (e) => hold(e.pointerId, keysUnderThumb(e)),
    onMove: (e) => {
      const heldKeys = keysByPointer.get(e.pointerId);
      if (!heldKeys || heldKeys.includes('fire')) return;
      const keys = keysUnderThumb(e);
      if (!keys.includes('fire')) hold(e.pointerId, keys);
    },
    onUp: (e) => hold(e.pointerId, []),
  });
}

function digitUnderFinger(e: PointerEvent): PhoneKey | undefined {
  const button = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('.digits [data-key]');
  const key = button?.dataset.key;
  return isPhoneKey(key) ? key : undefined;
}

function setUpDigitKeys() {
  const keyByPointer = new Map<number, PhoneKey | undefined>();
  const hold = (pointerId: number, key: PhoneKey | undefined) => {
    const heldKey = keyByPointer.get(pointerId);
    if (heldKey === key) return;
    if (heldKey) pressShownKey(heldKey, 'glide' + pointerId, false);
    if (key) pressShownKey(key, 'glide' + pointerId, true);
    keyByPointer.set(pointerId, key);
  };
  digitKeys.append(
    ...DIGIT_KEYS.map((key) =>
      h(
        'button.key',
        { type: 'button', tabIndex: -1, 'aria-label': KEY_LABELS[key], dataset: { key } },
        h('b', null, KEY_LABELS[key]),
        h('small', null, LETTERS[key] ?? ''),
        createButtonHint(),
      ),
    ),
  );
  followPointers(digitKeys, {
    onDown: (e) => hold(e.pointerId, digitUnderFinger(e)),
    onMove: (e) => {
      if (!keyByPointer.has(e.pointerId)) return;
      const key = digitUnderFinger(e);
      if (key) hold(e.pointerId, key);
    },
    onUp: (e) => {
      hold(e.pointerId, undefined);
      keyByPointer.delete(e.pointerId);
    },
  });
}

export function setUpTouchKeys(): void {
  setUpDigitKeys();
  for (const button of $$('button', arrowRing)) button.tabIndex = -1;
  $('.ok', arrowRing).append(createButtonHint());
  setUpArrowRing();
  for (const button of $$('.soft', sill)) {
    button.tabIndex = -1;
    pressWhileHeld(button);
  }
}
