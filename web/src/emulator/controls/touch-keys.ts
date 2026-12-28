import { isPhoneKey } from '../player/keys.ts';
import type { PhoneKey } from '../player/keys.ts';
import { positionWithin } from '../../shared/pointer.ts';

export type Diagonals = 'arrows' | 'numbers' | 'off';
export type HoldKey = (key: PhoneKey, source: string, isDown: boolean) => void;

export const DIGIT_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'star', '0', 'hash'] as const;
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

export function holdWhileTouched(button: HTMLElement, hold: HoldKey): void {
  const { key } = button.dataset;
  if (!isPhoneKey(key)) return;
  followPointers(button, {
    onDown: (e) => hold(key, 'screen' + e.pointerId, true),
    onUp: (e) => hold(key, 'screen' + e.pointerId, false),
  });
}

function keysUnderThumb(e: PointerEvent, ring: HTMLElement, diagonals: Diagonals): PhoneKey[] {
  const [left, top] = positionWithin(e, ring);
  const x = left - 0.5;
  const y = top - 0.5;
  if (Math.hypot(x, y) < CENTRE_RADIUS) return ['fire'];
  const quarterTurns = Math.atan2(y, x) / (Math.PI / 2);
  const nearest = Math.round(quarterTurns);
  const offset = quarterTurns - nearest;
  const arrowAt = (turns: number) => ARROWS_CLOCKWISE[(turns + 4) % 4] ?? 'right';
  const arrows: PhoneKey[] = [arrowAt(nearest)];
  if (diagonals === 'off' || Math.abs(offset) <= DIAGONAL_FROM) return arrows;
  arrows.push(arrowAt(nearest + Math.sign(offset)));
  if (diagonals !== 'numbers') return arrows;
  const vertical = arrows.find((arrow) => arrow === 'up' || arrow === 'down');
  const horizontal = arrows.find((arrow) => arrow === 'left' || arrow === 'right');
  const digit = DIGIT_BETWEEN[`${vertical}-${horizontal}`];
  return digit ? [digit] : arrows;
}

export function followArrowRing(ring: HTMLElement, holdKey: HoldKey, diagonals: () => Diagonals): void {
  const keysByPointer = new Map<number, PhoneKey[]>();
  const hold = (pointerId: number, keys: PhoneKey[]) => {
    const heldKeys = keysByPointer.get(pointerId) ?? [];
    const source = 'ring' + pointerId;
    for (const key of heldKeys) if (!keys.includes(key)) holdKey(key, source, false);
    for (const key of keys) if (!heldKeys.includes(key)) holdKey(key, source, true);
    if (keys.length) keysByPointer.set(pointerId, keys);
    else keysByPointer.delete(pointerId);
  };
  followPointers(ring, {
    onDown: (e) => hold(e.pointerId, keysUnderThumb(e, ring, diagonals())),
    onMove: (e) => {
      const heldKeys = keysByPointer.get(e.pointerId);
      if (!heldKeys || heldKeys.includes('fire')) return;
      const keys = keysUnderThumb(e, ring, diagonals());
      if (!keys.includes('fire')) hold(e.pointerId, keys);
    },
    onUp: (e) => hold(e.pointerId, []),
  });
}

function digitUnderFinger(e: PointerEvent, digits: HTMLElement): PhoneKey | undefined {
  const root = digits.getRootNode();
  const page = root instanceof ShadowRoot ? root : document;
  const button = page.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-key]');
  const key = button && digits.contains(button) ? button.dataset.key : undefined;
  return isPhoneKey(key) ? key : undefined;
}

export function followDigitKeys(digits: HTMLElement, holdKey: HoldKey): void {
  const keyByPointer = new Map<number, PhoneKey | undefined>();
  const hold = (pointerId: number, key: PhoneKey | undefined) => {
    const heldKey = keyByPointer.get(pointerId);
    if (heldKey === key) return;
    if (heldKey) holdKey(heldKey, 'glide' + pointerId, false);
    if (key) holdKey(key, 'glide' + pointerId, true);
    keyByPointer.set(pointerId, key);
  };
  followPointers(digits, {
    onDown: (e) => hold(e.pointerId, digitUnderFinger(e, digits)),
    onMove: (e) => {
      if (!keyByPointer.has(e.pointerId)) return;
      const key = digitUnderFinger(e, digits);
      if (key) hold(e.pointerId, key);
    },
    onUp: (e) => {
      hold(e.pointerId, undefined);
      keyByPointer.delete(e.pointerId);
    },
  });
}
