import { parseKeys } from '../../emulator/discovery/game-opening.ts';
import type { Opening } from '../../emulator/discovery/game-opening.ts';
import { KEY_CODES, PHONE_KEYS } from '../../emulator/player/keys.ts';
import type { PhoneKey } from '../../emulator/player/keys.ts';
import { $$ } from '../../shared/dom.ts';
import { reducedMotion } from '../../shared/media-queries.ts';

interface DemoKeys {
  start(opening: Opening | undefined): void;
  stop(): void;
}

const STEP_MS = 30;
const MAX_STEP_MS = 120;
const MIN_SHOWN_MS = 170;
const KEY_OF_CODE = new Map(PHONE_KEYS.map((key) => [KEY_CODES[key], key]));
const SAME_AS_DIGIT: Partial<Record<PhoneKey, PhoneKey>> = { 2: 'up', 4: 'left', 5: 'fire', 6: 'right', 8: 'down' };

export function createDemoKeys(section: HTMLElement, isVisible: () => boolean): DemoKeys {
  let events: ReturnType<typeof parseKeys> = [];
  let lapMs = 0;
  let elapsed = 0;
  let nextEvent = 0;
  let lastStepAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const litSince = new Map<number, number>();

  function setLit(code: number, isLit: boolean) {
    const key = KEY_OF_CODE.get(code);
    if (!key) return;
    for (const shown of [key, SAME_AS_DIGIT[key]])
      if (shown) for (const button of $$(`[data-key="${shown}"]`, section)) button.classList.toggle('demo', isLit);
  }

  function releaseWhenSeen(code: number, now: number) {
    const since = litSince.get(code);
    const missing = MIN_SHOWN_MS - (now - (since ?? 0));
    if (missing <= 0) {
      setLit(code, false);
      return;
    }
    setTimeout(() => {
      const wasPressedAgain = litSince.get(code) !== since;
      if (!wasPressedAgain) setLit(code, false);
    }, missing);
  }

  function advance() {
    const now = performance.now();
    if (isVisible() && !document.hidden) elapsed += Math.min(MAX_STEP_MS, now - lastStepAt);
    lastStepAt = now;
    if (elapsed >= lapMs) {
      elapsed -= lapMs;
      nextEvent = 0;
    }
    for (let event = events[nextEvent]; event && event[0] <= elapsed; event = events[++nextEvent]) {
      const [, code, isDown] = event;
      if (isDown) {
        setLit(code, true);
        litSince.set(code, now);
      } else releaseWhenSeen(code, now);
    }
    timer = setTimeout(advance, STEP_MS);
  }

  function stop() {
    clearTimeout(timer);
    litSince.clear();
    for (const button of $$('.demo', section)) button.classList.remove('demo');
  }

  return {
    start(opening) {
      stop();
      if (!opening?.again || reducedMotion.matches) return;
      events = parseKeys(opening.again);
      lapMs = opening.span ?? Infinity;
      elapsed = nextEvent = 0;
      lastStepAt = performance.now();
      advance();
    },
    stop,
  };
}
