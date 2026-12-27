// What a value is that came from outside: out of the browser's store, from the net, from another
// version of this site. Such a value is `unknown` until one of these has looked at it, and has a type
// from then on, so that nothing is taken for what it is not.
//
//   interface Note { until: number; keys?: string }
//   const isNote = recordOf<Note>({ until: isNumber }, { keys: isText });

export type Is<T> = (v: unknown) => v is T;

export const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
export const isText = (v: unknown): v is string => typeof v === 'string';
export const isNumber = (v: unknown): v is number => typeof v === 'number';
export const isFlag = (v: unknown): v is boolean => typeof v === 'boolean';
export const isBuffer = (v: unknown): v is ArrayBuffer => v instanceof ArrayBuffer;
export const isBlob = (v: unknown): v is Blob => v instanceof Blob;
export const listOf =
  <T>(is: Is<T>): Is<T[]> =>
  (v): v is T[] =>
    Array.isArray(v) && v.every(is);
export const isTexts = listOf(isText);
/** A record with any keys whose values are all of one kind. */
export const mapOf =
  <T>(is: Is<T>): Is<Record<string, T>> =>
  (v): v is Record<string, T> =>
    isRecord(v) && Object.values(v).every(is);
export const oneOf =
  <T extends string>(...all: readonly T[]): Is<T> =>
  (v): v is T =>
    all.some((x) => x === v);

type Needed<T> = { [K in keyof T as undefined extends T[K] ? never : K]: Is<T[K]> };
type Spare<T> = { [K in keyof T as undefined extends T[K] ? K : never]-?: Is<Exclude<T[K], undefined>> };
/**
 * A record with these fields. One that lacks a field it `needs` is not one. A field it `may` have that is
 * not what it should be is taken out, so that one bad field does not cost the rest.
 */
export const recordOf =
  <T extends object>(needs: Needed<T>, may: Spare<T>): Is<T> =>
  (v): v is T => {
    if (!isRecord(v)) return false;
    for (const [k, is] of Object.entries<Is<unknown>>(needs)) if (!is(v[k])) return false;
    for (const [k, is] of Object.entries<Is<unknown>>(may)) if (v[k] !== undefined && !is(v[k])) delete v[k];
    return true;
  };
