export const IN_MEMORY = 0;
export const INT = 1;
export const FLOAT = 2;
export const LONG = 3;
export const LONG_HIGH = 4;
export const DOUBLE = 5;
export const DOUBLE_HIGH = 6;
export const DISAGREED = 7;

export const NONE = 0;

export const isHighHalf = (form: number | undefined): boolean => form === LONG_HIGH || form === DOUBLE_HIGH;
export const isLowHalf = (form: number | undefined): boolean => form === LONG || form === DOUBLE;

export const wordsOf = (form: number): number => (isLowHalf(form) ? 2 : form ? 1 : 0);
