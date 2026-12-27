import { copyBgraAsRgba } from '../../shared/pixels.ts';
import type { Bytes } from '../../shared/bytes.ts';
import type { Machine } from '../machine/machine.ts';
import { imagesOf, isPhoneScreen } from '../player/phone-screen-state.ts';
import type { ImagePixels, PhoneScreen, PhoneScreenAction } from '../player/phone-screen-state.ts';
import { sendToPage } from './page-messages.ts';

export class PhoneScreenOutput {
  private screenRevision = 0;
  private sentScreen = '';
  private textRevision = 0;
  private sentTextRevision = 0;
  private readonly sentImages = new Map<number, Bytes>();

  noteAction({ text, textRevision }: PhoneScreenAction): void {
    if (text !== undefined) this.textRevision = textRevision ?? this.textRevision;
  }

  sendChanges(machine: Machine): void {
    if (machine.screenVersion === this.screenRevision) return;
    this.screenRevision = machine.screenVersion;
    const description = this.screenRevision ? machine.screenJson : '';
    if (description === this.sentScreen && this.textRevision === this.sentTextRevision) return;
    this.sentScreen = description;
    this.sentTextRevision = this.textRevision;
    const parsed: unknown = description ? JSON.parse(description) : null;
    const screen = isPhoneScreen(parsed) ? parsed : null;
    const images = this.takeNewImages(machine, screen);
    sendToPage('phoneScreen', { screen, images, textRevision: this.textRevision });
  }

  private takeNewImages(machine: Machine, screen: PhoneScreen | null) {
    const newImages: [number, ImagePixels][] = [];
    const used = new Set<number>();
    for (const [id, width, height] of screen ? imagesOf(screen) : []) {
      if (used.has(id)) continue;
      used.add(id);
      const bgra = machine.screenImage(id, width * height * 4);
      const sent = this.sentImages.get(id);
      const isUnchanged = sent?.length === bgra.length && sent.every((byte, i) => byte === bgra[i]);
      if (isUnchanged) continue;
      this.sentImages.set(id, bgra);
      const rgba = new Uint8ClampedArray(bgra.length);
      copyBgraAsRgba(bgra, rgba, true);
      newImages.push([id, { width, height, rgba }]);
    }
    for (const id of this.sentImages.keys()) if (!used.has(id)) this.sentImages.delete(id);
    return newImages;
  }
}
