export interface ListenOptions {
  once?: boolean;
  signal?: AbortSignal;
}

export class Emitter<Events extends object> {
  #listeners: { [K in keyof Events]?: ((event: Events[K]) => void)[] } = {};

  on<K extends keyof Events>(
    name: K,
    listener: (event: Events[K]) => void,
    { once = false, signal }: ListenOptions = {},
  ): void {
    if (signal?.aborted) return;
    const remove = () => {
      this.#listeners[name] = this.#listeners[name]?.filter((x) => x !== added);
    };
    const added = (event: Events[K]) => {
      if (once) remove();
      listener(event);
    };
    this.#listeners[name] = [...(this.#listeners[name] ?? []), added];
    signal?.addEventListener('abort', remove, { once: true });
  }

  emit<K extends keyof Events>(name: K, event: Events[K]): void {
    for (const listener of this.#listeners[name] ?? [])
      try {
        listener(event);
      } catch (e) {
        reportError(e);
      }
  }
}
