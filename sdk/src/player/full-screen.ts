export class FullScreen {
  private readonly root: HTMLElement;
  private readonly tell: () => void;
  private coversPage = false;

  constructor(root: HTMLElement, tell: () => void, signal: AbortSignal) {
    this.root = root;
    this.tell = tell;
    document.addEventListener('fullscreenchange', tell, { signal });
  }

  private get isNative(): boolean {
    const page = this.root.getRootNode();
    const owner = page instanceof ShadowRoot ? page : document;
    return owner.fullscreenElement === this.root;
  }

  get isOn(): boolean {
    return this.coversPage || this.isNative;
  }

  async enter(): Promise<void> {
    if (this.isOn) return;
    try {
      if (!document.fullscreenEnabled) throw new Error('not allowed');
      await this.root.requestFullscreen({ navigationUI: 'hide' });
    } catch {
      this.coversPage = true;
      this.tell();
    }
  }

  async leave(): Promise<void> {
    if (this.isNative) await document.exitFullscreen().catch(() => {});
    if (!this.coversPage) return;
    this.coversPage = false;
    this.tell();
  }
}
