// What this browser remembers between visits as text (localStorage, sessionStorage). It may be from
// another version, damaged, or refused altogether, and nothing of that may keep the page from opening:
// whoever reads says what the value has to be, and gets undefined for anything else.
//
//   const at = read(passing, 'jasm.at', isRecord) ?? {}
export const isRecord = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
export const isTexts = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string');

/** `where` is a function, since a browser that keeps nothing refuses the very name. */
export function read(where, key, is) {
  try {
    const v = JSON.parse(where().getItem(key));
    return is(v) ? v : undefined;
  } catch {
    return undefined;
  }
}
/** Whether it could be kept. */
export function write(where, key, v) {
  try {
    where().setItem(key, JSON.stringify(v));
    return true;
  } catch {
    return false;
  }
}
/** Takes something out again. */
export function forget(where, key) {
  try {
    where().removeItem(key);
  } catch {
    // what a browser refuses to keep is not there
  }
}
export const lasting = () => localStorage;
export const passing = () => sessionStorage; // for good, and for this tab
