// What this browser remembers between visits as text (localStorage, sessionStorage). It may be from
// another version, damaged, or refused altogether, and nothing of that may keep the page from opening:
// whoever reads says what the value has to be, and gets undefined for anything else.
//
//   const at = read(passing, 'jasm.at', isRecord) ?? {}
import type { Is } from '../../shared/guards.ts';

type Where = () => Storage;

/** `where` is a function, since a browser that keeps nothing refuses the very name. */
export function read<T>(where: Where, key: string, is: Is<T>): T | undefined {
  try {
    const v: unknown = JSON.parse(where().getItem(key) ?? 'null');
    return is(v) ? v : undefined;
  } catch {
    return undefined;
  }
}
/** Whether it could be kept. */
export function write(where: Where, key: string, v: unknown): boolean {
  try {
    where().setItem(key, JSON.stringify(v));
    return true;
  } catch {
    return false;
  }
}
/** Takes something out again. */
export function forget(where: Where, key: string): void {
  try {
    where().removeItem(key);
  } catch {
    // what a browser refuses to keep is not there
  }
}
export const lasting: Where = () => localStorage;
export const passing: Where = () => sessionStorage; // for good, and for this tab
