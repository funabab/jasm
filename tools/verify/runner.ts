import { errorMessage } from '../../web/src/shared/errors.ts';
import { CHECKS, LEVELS } from './checks.ts';
import type { Check, Level } from './checks.ts';

const MOST_LINES_OF_A_FAILURE = 40;
const LONGEST_SUMMARY = 600;

const summaryOf = (result: unknown) => {
  const text = typeof result === 'string' ? result.trim() : '';
  return text && text.length < LONGEST_SUMMARY && !text.includes('\n') ? `: ${text}` : '';
};
const indent = (text: string) =>
  text
    .split('\n')
    .slice(-MOST_LINES_OF_A_FAILURE)
    .map((line) => `      ${line}`)
    .join('\n');

export class Runner {
  readonly #level: Level;
  readonly #chosen: Check[];
  readonly #outcomes = new Map<string, Promise<boolean>>();
  #hasNoSite = false;

  constructor(level: Level, only: readonly string[] | undefined) {
    const unknown = only?.filter((name) => !CHECKS.some((check) => check.name === name)) ?? [];
    if (unknown.length) throw new Error(`there is no check ${unknown.join(', ')}`);
    this.#level = level;
    this.#chosen = CHECKS.filter((check) =>
      only ? only.includes(check.name) : LEVELS.indexOf(check.level) <= LEVELS.indexOf(level),
    );
  }

  async run(): Promise<boolean> {
    for (const check of this.#chosen) this.#outcomes.set(check.name, this.#runInTurn(check));
    const passed = await Promise.all(this.#outcomes.values());
    const failures = passed.filter((hasPassed) => !hasPassed).length;
    console.log(failures ? `${failures} of ${passed.length} checks failed` : `all ${passed.length} checks passed`);
    return failures === 0;
  }

  #chosenBefore({ after }: Check): string | undefined {
    const before = CHECKS.find(({ name }) => name === after);
    return !before || this.#outcomes.has(before.name) ? before?.name : this.#chosenBefore(before);
  }

  async #runInTurn(check: Check): Promise<boolean> {
    const before = this.#chosenBefore(check);
    const hasPassedBefore = before === undefined || (await this.#outcomes.get(before));
    if (!hasPassedBefore && (this.#hasNoSite || before === 'java')) {
      console.log(`--    ${check.name}: left out, since ${this.#hasNoSite ? 'build' : before} failed`);
      return false;
    }
    const start = performance.now();
    const seconds = () => `${((performance.now() - start) / 1000).toFixed(1)} s`;
    try {
      const result = await check.run(this.#level);
      console.log(`ok    ${check.name}, ${seconds()}${summaryOf(result)}`);
      return true;
    } catch (e) {
      if (check.name === 'build') this.#hasNoSite = true;
      console.log(`FAIL  ${check.name}, ${seconds()}\n${indent(errorMessage(e))}\n      What to do: ${check.help}`);
      return false;
    }
  }
}
