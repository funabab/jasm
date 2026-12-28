let lock: WakeLockSentinel | null = null;
const users = new Set<object>();
const PAGE = {};

export function keepDisplayOn(on: boolean, user: object = PAGE): void {
  if (on) users.add(user);
  else users.delete(user);
  restoreDisplayLock();
}

export function restoreDisplayLock(): void {
  updateLock().catch(() => {});
}

const isRefusedByWebsiteAround = () => document.featurePolicy?.allowsFeature('screen-wake-lock') === false;

async function updateLock() {
  if (users.size && !lock && !isRefusedByWebsiteAround()) {
    lock = (await navigator.wakeLock?.request('screen')) ?? null;
    lock?.addEventListener('release', () => {
      lock = null;
    });
  }
  if (!users.size) await lock?.release();
}
