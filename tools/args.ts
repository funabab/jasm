// What the tools here share: what stands on their command line, and what has to be there.

/** `x`, which must be there: without it the tool ends and says what is missing. */
export function must<T>(x: T | null | undefined, what: string): T {
  if (x === null || x === undefined) throw new Error(`missing: ${what}`);
  return x;
}

/** The command line: options with a value (`--ms 200`), those without (`--json`), and what is left, in its order. */
export class Args {
  readonly rest: string[];
  constructor(all: readonly string[] = process.argv.slice(2)) {
    this.rest = [...all];
  }
  /** The value after `name`, or null. */
  value(name: string): string | null {
    const i = this.rest.indexOf(name);
    return i < 0 ? null : must(this.rest.splice(i, 2)[1], `what comes after ${name}`);
  }
  number(name: string, otherwise: number): number {
    const v = this.value(name);
    if (v === null) return otherwise;
    if (!Number.isFinite(+v)) throw new Error(`${name} takes a number, not ${v}`);
    return +v;
  }
  /** Whether `name` is there. */
  has(name: string): boolean {
    const i = this.rest.indexOf(name);
    if (i >= 0) this.rest.splice(i, 1);
    return i >= 0;
  }
}
