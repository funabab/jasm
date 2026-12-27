import { Machine } from '../machine/machine.ts';
import type { MachineOptions } from '../messages.ts';
import type { Pair } from '../player/rotation.ts';
import { OPENING_START_TIME, STANDARD_KEYS, playScript } from './game-opening.ts';

export type TrialGame = Pick<MachineOptions, 'jar' | 'attrs'>;

interface TrialOptions {
  keys: string;
  maxRealMs: number;
  onLook?: (machine: Machine, at: number) => void;
  recordsDrawnSizes?: boolean;
}

const TRIAL_GAME_MS = 20000;
const LOOK_INTERVAL_GAME_MS = 500;
const DEADLINE_CHECK_GAME_MS = 100;

export function withEnglishLocale(attributes: string | undefined): string {
  const lines = attributes ? attributes.replace(/\s*$/, '\n') : '';
  return lines + '@microedition.locale: en-US\n';
}

export function runTrial(
  { jar, attrs }: TrialGame,
  [width, height]: Pair,
  { keys, maxRealMs, onLook, recordsDrawnSizes = false }: TrialOptions,
): Machine {
  const machine = new Machine({ jar, attrs: withEnglishLocale(attrs), width, height, now: OPENING_START_TIME });
  const startedAt = performance.now();
  if (recordsDrawnSizes) machine.watchesSizes = true;
  let nextLook = LOOK_INTERVAL_GAME_MS;
  const script = { keys: STANDARD_KEYS[keys], until: TRIAL_GAME_MS };
  for (const at of playScript(machine, script, { yieldEveryGameMs: DEADLINE_CHECK_GAME_MS })) {
    if (at >= nextLook) {
      onLook?.(machine, at);
      nextLook += LOOK_INTERVAL_GAME_MS;
    }
    if (performance.now() - startedAt > maxRealMs) break;
  }
  return machine;
}
