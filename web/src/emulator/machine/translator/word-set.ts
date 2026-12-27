export type WordSet = Uint32Array;

export const emptyWordSet = (words: number): WordSet => new Uint32Array((words + 31) >> 5);
export const hasWord = (set: WordSet, word: number): boolean => ((set[word >> 5]! >>> (word & 31)) & 1) === 1;
export const addWord = (set: WordSet, word: number): void => {
  set[word >> 5]! |= 1 << (word & 31);
};
export const removeWord = (set: WordSet, word: number): void => {
  set[word >> 5]! &= ~(1 << (word & 31));
};
