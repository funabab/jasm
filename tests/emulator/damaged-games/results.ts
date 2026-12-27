import type { DamagedGame } from './damage.ts';

interface Tally {
  count: number;
  damages: Set<string>;
  firstNumbers: number[];
  games: Set<string>;
}

const FIRST_NUMBERS_KEPT = 4;
const LONGEST_LINE = 700;
const SLOW_MS = 2500;
const SLOW_ONES_TOLD = 10;
const isBad = (result: string) => /^(CRASH|HANG)/.test(result);

const withoutDetails = (result: string) => {
  const startOfFault = result.replace(/(fault: .{0,40}).*/s, '$1');
  return result.startsWith('CRASH') ? startOfFault : startOfFault.replace(/\d+(?!\])/g, '#');
};

export class Results {
  readonly #tallies = new Map<string, Tally>();
  readonly #slow: string[] = [];
  readonly #keepsDetails: boolean;

  constructor({ keepsDetails }: { keepsDetails: boolean }) {
    this.#keepsDetails = keepsDetails;
  }

  add(result: string, number: number, { damage, game }: DamagedGame, tookMs: number): void {
    if (tookMs > SLOW_MS && !result.startsWith('HANG'))
      this.#slow.push(`${number} ${Math.round(tookMs)} ms, ${damage}: ${result.slice(0, 80)}`);
    const key = this.#keepsDetails ? result : withoutDetails(result);
    const tally = this.#tallies.get(key) ?? { count: 0, damages: new Set(), firstNumbers: [], games: new Set() };
    tally.count++;
    tally.damages.add(damage);
    tally.games.add(game);
    if (tally.firstNumbers.length < FIRST_NUMBERS_KEPT) tally.firstNumbers.push(number);
    this.#tallies.set(key, tally);
  }

  get hasFailures(): boolean {
    return [...this.#tallies.keys()].some(isBad);
  }

  print({ all }: { all: boolean }): void {
    const sorted = [...this.#tallies].sort(([, a], [, b]) => b.count - a.count);
    for (const [result, { count, damages, firstNumbers, games }] of sorted) {
      if (!all && !isBad(result)) continue;
      const where = `cases ${firstNumbers.join(' ')} · ${[...damages].join(', ')} · ${[...games].join(' ')}`;
      console.log(`${String(count).padStart(5)}  ${result}\n         ${where}`.slice(0, LONGEST_LINE));
    }
    if (this.#slow.length) console.log(`slow: ${this.#slow.slice(0, SLOW_ONES_TOLD).join('; ')}`);
    const countOf = (start: string) =>
      sorted.reduce((sum, [result, { count }]) => sum + (result.startsWith(start) ? count : 0), 0);
    console.log(
      `${countOf('')} damaged files: ${countOf('runs')} run, ${countOf('ended')} end, ${countOf('fault')} stop with a reason, ${countOf('CRASH')} crash, ${countOf('HANG')} hang`,
    );
  }
}
