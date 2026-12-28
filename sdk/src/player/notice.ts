import type { PlayerView } from './view.ts';

const SHOWN_MS = 5000;

export class Notice {
  private readonly view: PlayerView;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(view: PlayerView) {
    this.view = view;
  }

  show(text: string, { isLasting = false } = {}): void {
    clearTimeout(this.timer);
    this.view.notice.textContent = text;
    this.view.notice.hidden = false;
    this.announce(text);
    if (!isLasting) this.timer = setTimeout(() => this.hide(), SHOWN_MS);
  }

  hide(): void {
    clearTimeout(this.timer);
    this.view.notice.hidden = true;
  }

  announce(text: string): void {
    this.view.announcement.textContent = text;
  }
}
