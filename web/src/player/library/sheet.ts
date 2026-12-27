import { dissolve } from '../../shared/dither.ts';
import { getElementOf } from '../../shared/dom.ts';
import { reducedMotion } from '../../shared/media-queries.ts';

const SHEET_APPEARS_MS = 300;

export function getSheet(selector: string): HTMLDialogElement {
  const dialog = getElementOf(HTMLDialogElement, selector);
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });
  return dialog;
}

export function openSheet(dialog: HTMLDialogElement): void {
  if (dialog.open) return;
  dialog.showModal();
  dissolve(dialog, true, reducedMotion.matches ? 0 : SHEET_APPEARS_MS);
}
