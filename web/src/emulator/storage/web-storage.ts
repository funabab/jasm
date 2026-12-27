import type { Guard } from '../../shared/guards.ts';

type StorageAccess = () => Storage;

export const localStore: StorageAccess = () => localStorage;
export const sessionStore: StorageAccess = () => sessionStorage;

export function readItem<T>(storage: StorageAccess, key: string, isExpected: Guard<T>): T | undefined {
  try {
    const value: unknown = JSON.parse(storage().getItem(key) ?? 'null');
    return isExpected(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

export function writeItem(storage: StorageAccess, key: string, value: unknown): boolean {
  try {
    storage().setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function removeItem(storage: StorageAccess, key: string): boolean {
  try {
    storage().removeItem(key);
    return true;
  } catch {
    return false;
  }
}
