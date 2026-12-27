import { $ } from '../../shared/dom.ts';

export const root = $('#play');
export const toolbar = $('.bar', root);
export const glass = $('.glass', root);
export const holder = $('#holder');
export const cover = $('#wait');
export const sill = $('.sill', root);
export const keypad = $('#keypad');
export const arrowRing = $('.ring', root);
export const digitKeys = $('.digits', root);
export const settingsPanel = $('#panel');

export const focusGame = (): void => glass.focus({ preventScroll: true, focusVisible: false });

const announcement = $('#play-said');
export function announce(text: string): void {
  announcement.textContent = '';
  setTimeout(() => {
    announcement.textContent = text;
  }, 30);
}
