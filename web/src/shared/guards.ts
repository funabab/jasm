export type Guard<T> = (v: unknown) => v is T;

type RequiredFields<T> = { [K in keyof T as undefined extends T[K] ? never : K]: Guard<T[K]> };
type OptionalFields<T> = { [K in keyof T as undefined extends T[K] ? K : never]-?: Guard<Exclude<T[K], undefined>> };

export const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
export const isString = (v: unknown): v is string => typeof v === 'string';
export const isNumber = (v: unknown): v is number => typeof v === 'number';
export const isBoolean = (v: unknown): v is boolean => typeof v === 'boolean';
export const isArrayBuffer = (v: unknown): v is ArrayBuffer => v instanceof ArrayBuffer;
export const isBlob = (v: unknown): v is Blob => v instanceof Blob;
export const isAnything = (_v: unknown): _v is unknown => true;

export const listOf =
  <T>(isItem: Guard<T>): Guard<T[]> =>
  (v): v is T[] =>
    Array.isArray(v) && v.every(isItem);
export const isStringList = listOf(isString);

export const mapOf =
  <T>(isValue: Guard<T>): Guard<Record<string, T>> =>
  (v): v is Record<string, T> =>
    isRecord(v) && Object.values(v).every(isValue);

export const oneOf =
  <T extends string>(...allowed: readonly T[]): Guard<T> =>
  (v): v is T =>
    allowed.some((x) => x === v);

export const recordOf =
  <T extends object>(required: RequiredFields<T>, optional: OptionalFields<T>): Guard<T> =>
  (v): v is T => {
    if (!isRecord(v)) return false;
    for (const [name, isValid] of Object.entries<Guard<unknown>>(required)) if (!isValid(v[name])) return false;
    for (const [name, isValid] of Object.entries<Guard<unknown>>(optional))
      if (v[name] !== undefined && !isValid(v[name])) delete v[name];
    return true;
  };
