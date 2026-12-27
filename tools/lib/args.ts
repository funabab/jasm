export function must<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`missing: ${what}`);
  return value;
}

export class Args {
  readonly rest: string[] = process.argv.slice(2);
  readonly #usage: string;

  constructor(usage = '') {
    this.#usage = usage;
    if (usage && this.has('--help')) {
      console.log(usage);
      process.exit(0);
    }
  }

  value(name: string): string | null {
    const index = this.rest.indexOf(name);
    return index < 0 ? null : must(this.rest.splice(index, 2)[1], `what comes after ${name}`);
  }

  number(name: string, otherwise: number): number {
    const value = this.value(name);
    if (value === null) return otherwise;
    if (!Number.isFinite(+value)) throw new Error(`${name} takes a number, not ${value}`);
    return +value;
  }

  has(name: string): boolean {
    const index = this.rest.indexOf(name);
    if (index >= 0) this.rest.splice(index, 1);
    return index >= 0;
  }

  expectRest(fewest: number, most = fewest): string[] {
    const isWrong = this.rest.length < fewest || this.rest.length > most;
    if (isWrong || this.rest.some((word) => word.startsWith('--'))) this.endWithUsage();
    return this.rest;
  }

  endWithUsage(): never {
    console.error(this.#usage);
    process.exit(2);
  }
}
