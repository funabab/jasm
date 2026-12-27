const PAUSE_MS = 50;

export async function eventually(condition: () => Promise<unknown>, timeoutMs: number): Promise<boolean> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    try {
      if (await condition()) return true;
    } catch (e) {
      if (Date.now() > end) throw e;
    }
    if (Date.now() > end) return false;
    await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
  }
}
