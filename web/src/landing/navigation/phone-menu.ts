import { $, getElementOf } from '../../shared/dom.ts';

export function startPhoneMenu(): void {
  const menu = getElementOf(HTMLDialogElement, '#menu');
  $('.menu-open').addEventListener('click', () => menu.showModal());
  menu.addEventListener('click', ({ target }) => {
    const isBackdrop = target === menu;
    const isLink = target instanceof Element && !!target.closest('a');
    if (isBackdrop || isLink) menu.close();
  });
}
