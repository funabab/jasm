import path from 'node:path';

export const root: string = path.join(import.meta.dirname, '../..');
export const inRoot = (...parts: string[]): string => path.join(root, ...parts);
