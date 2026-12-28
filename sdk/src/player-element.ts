import { optionsFromAttributes, PLAYER_ATTRIBUTES } from './attribute-options.ts';
import { browserStorage } from './browser-storage.ts';
import { createPlayer } from './create-player.ts';
import { JasmError } from './player/jasm-error.ts';
import type {
  JarFile,
  JasmPlayer,
  JasmPlayerElement,
  JasmStorage,
  PhoneKey,
  PlayerEvents,
  PlayerOptions,
  PlayerSettings,
} from './types.ts';

export interface PagePlayerElement extends JasmPlayerElement {
  readonly player: JasmPlayer | null;
  options: PlayerOptions;
}

declare global {
  interface HTMLElementTagNameMap {
    'jasm-player': PagePlayerElement;
  }
}

const EVENTS: readonly (keyof PlayerEvents)[] = ['state', 'error', 'settings', 'moment', 'save', 'link', 'fps'];

export function defineElement(name = 'jasm-player'): void {
  if (!globalThis.customElements || customElements.get(name)) return;

  class PlayerElement extends HTMLElement implements PagePlayerElement {
    static readonly observedAttributes = PLAYER_ATTRIBUTES;
    player: JasmPlayer | null = null;
    private ownOptions: PlayerOptions = {};
    private readonly storageOfBrowser = browserStorage();

    get options(): PlayerOptions {
      return {
        ...optionsFromAttributes(this),
        ...this.ownOptions,
        storage: this.ownOptions.storage ?? (this.hasAttribute('saves') ? this.storageOfBrowser : undefined),
      };
    }

    set options(options: PlayerOptions) {
      this.ownOptions = options;
      this.player?.update(this.options);
    }

    get storage(): JasmStorage | null {
      return this.options.storage ?? null;
    }

    set storage(storage: JasmStorage | null) {
      this.options = { ...this.ownOptions, storage: storage ?? undefined };
    }

    private get opened(): JasmPlayer {
      if (this.player) return this.player;
      throw new JasmError('wrong-use', 'The element <jasm-player> is not on the page.');
    }

    open = async (jar: JarFile | string, options?: { title?: string }) => this.opened.open(jar, options);
    play = async () => this.opened.play();
    pause = async () => this.opened.pause();
    restart = async () => this.opened.restart();
    changeSettings = async (settings: Partial<PlayerSettings>) => this.opened.changeSettings(settings);
    press = async (key: PhoneKey, ms?: number) => this.opened.press(key, ms);
    hold = async (key: PhoneKey) => this.opened.hold(key);
    release = async (key: PhoneKey) => this.opened.release(key);
    screenshot = async () => this.opened.screenshot();

    connectedCallback() {
      if (this.player) return;
      if (getComputedStyle(this).display === 'inline') this.style.display = 'block';
      const player = createPlayer(this, this.options);
      this.player = player;
      for (const event of EVENTS)
        player.on(event, (detail) => this.dispatchEvent(new CustomEvent(`jasm-${event}`, { detail })));
    }

    disconnectedCallback() {
      queueMicrotask(() => {
        if (this.isConnected) return;
        void this.player?.close();
        this.player = null;
      });
    }

    attributeChangedCallback() {
      this.player?.update(this.options);
    }
  }
  customElements.define(name, PlayerElement);
}
