export type Check = (whatHolds: string, holds: unknown, found?: unknown) => void;

const MOST_OF_WHAT_WAS_FOUND = 600;

export class Checklist {
  #passed = 0;
  #failed = 0;

  readonly check: Check = (whatHolds, holds, found) => {
    if (holds) this.#passed++;
    else this.#failed++;
    console.log(holds ? 'ok  ' : 'FAIL', whatHolds);
    if (holds || found === undefined) return;
    const text = typeof found === 'string' ? found : JSON.stringify(found);
    console.log(`     found: ${text.slice(-MOST_OF_WHAT_WAS_FOUND)}`);
  };

  get hasFailures(): boolean {
    return this.#failed > 0;
  }

  printSummary(): void {
    console.log(`${this.#passed} passed, ${this.#failed} failed`);
  }
}
