import { Gamepads } from '../../emulator/player/gamepads.ts';
import { DEFAULT_CONTROLLER, DEFAULT_KEYBOARD, isPhoneKey } from '../../emulator/player/keys.ts';
import type { PhoneKey } from '../../emulator/player/keys.ts';
import { $$ } from '../../shared/dom.ts';

interface GameInputOptions {
  hasGame: () => boolean;
  canPlay: () => boolean;
  hasFocus: () => boolean;
  onEscape: () => void;
  press: (key: PhoneKey, source: string, isDown: boolean) => void;
}

const REST_AFTER_SCROLL_MS = 500;
const HAS_KEYS_OF_ITS_OWN = 'a,input,select,dialog,summary,.snake,.picture';

const isActivation = ({ code }: KeyboardEvent) => code === 'Enter' || code === 'Space';

export function startGameInput(
  section: HTMLElement,
  { hasGame, canPlay, hasFocus, onEscape, press }: GameInputOptions,
): void {
  const heldKeys = new Set<string>();
  let scrolledAt = 0;

  function setPressed(key: PhoneKey, source: string, isDown: boolean) {
    const held = source + key;
    if (isDown && !hasGame()) return;
    if (isDown) heldKeys.add(held);
    else if (!heldKeys.delete(held)) return;
    for (const button of $$(`[data-key="${key}"]`, section)) button.classList.toggle('held', isDown);
    press(key, source, isDown);
  }

  const isPageAtRest = () => performance.now() - scrolledAt > REST_AFTER_SCROLL_MS;
  const isListening = () => canPlay() && (hasFocus() || isPageAtRest());

  function startKeyboard() {
    addEventListener(
      'scroll',
      () => {
        scrolledAt = performance.now();
      },
      { passive: true },
    );
    addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (hasFocus() && e.code === 'Escape') {
        e.preventDefault();
        onEscape();
        return;
      }
      const key = DEFAULT_KEYBOARD[e.code];
      if (!key || !(e.target instanceof Element)) return;
      const button = e.target.closest('button');
      const isPressOnSwitch = !!button && key === 'fire' && !button.dataset.key;
      if (isPressOnSwitch) return;
      if (e.repeat) {
        if (hasFocus() || heldKeys.has(e.code + key)) e.preventDefault();
        return;
      }
      const isForPage =
        (!!button && !section.contains(button)) || (!hasFocus() && !!e.target.closest(HAS_KEYS_OF_ITS_OWN));
      if (!isListening() || isForPage) return;
      e.preventDefault();
      setPressed(key, e.code, true);
    });
    addEventListener('keyup', (e) => {
      const key = DEFAULT_KEYBOARD[e.code];
      if (!key || !heldKeys.has(e.code + key)) return;
      e.preventDefault();
      setPressed(key, e.code, false);
    });
  }

  function startButton(button: HTMLElement, key: PhoneKey) {
    const FOCUS = 'focus';
    button.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      button.setPointerCapture(e.pointerId);
      setPressed(key, 'p' + e.pointerId, true);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
      button.addEventListener(type, (e) => setPressed(key, 'p' + e.pointerId, false));
    button.addEventListener('keydown', (e) => {
      if (!isActivation(e) || e.repeat) return;
      e.preventDefault();
      setPressed(key, FOCUS, true);
    });
    button.addEventListener('keyup', (e) => {
      if (isActivation(e)) setPressed(key, FOCUS, false);
    });
    button.addEventListener('blur', () => setPressed(key, FOCUS, false));
  }

  startKeyboard();
  for (const button of $$('[data-key]', section))
    if (isPhoneKey(button.dataset.key)) startButton(button, button.dataset.key);
  new Gamepads((input, isDown) => {
    const key = DEFAULT_CONTROLLER[input];
    if (isPhoneKey(key) && (isListening() || !isDown)) setPressed(key, input, isDown);
  });
}
