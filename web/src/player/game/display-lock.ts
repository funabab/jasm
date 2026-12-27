let lock: WakeLockSentinel | null = null;
let isWanted = false;

export function keepDisplayOn(on: boolean): void {
  isWanted = on;
  updateLock().catch(() => {});
}

export const restoreDisplayLock = (): void => keepDisplayOn(isWanted);

async function updateLock() {
  if (isWanted && !lock) {
    lock = (await navigator.wakeLock?.request('screen')) ?? null;
    lock?.addEventListener('release', () => {
      lock = null;
    });
  }
  if (!isWanted) await lock?.release();
}
