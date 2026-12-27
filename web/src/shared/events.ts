// Something that tells others what happens to it, as an EventTarget does, but each kind of news has a
// type of its own: `class Player extends Teller<{ pause: { on: boolean } }>`, and then
//
//   player.on('pause', ({ on }) => …, { signal })

export interface Hearing {
  once?: boolean;
  signal?: AbortSignal;
}
export class Teller<News extends object> {
  #hears: { [K in keyof News]?: ((news: News[K]) => void)[] } = {};
  /** `f` hears of every `what` from now on; with `once` of the next one only, with `signal` until that is given. */
  on<K extends keyof News>(what: K, f: (news: News[K]) => void, { once = false, signal }: Hearing = {}): void {
    if (signal?.aborted) return;
    const end = () => {
      this.#hears[what] = this.#hears[what]?.filter((x) => x !== hear);
    };
    const hear = (news: News[K]) => {
      if (once) end();
      f(news);
    };
    this.#hears[what] = [...(this.#hears[what] ?? []), hear];
    signal?.addEventListener('abort', end, { once: true });
  }
  /** Tells everybody who hears of `what` now. One that fails does not keep it from the others. */
  tell<K extends keyof News>(what: K, news: News[K]): void {
    for (const f of this.#hears[what] ?? [])
      try {
        f(news);
      } catch (e) {
        reportError(e);
      }
  }
}
