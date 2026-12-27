import { dissolve } from '../../shared/dither.ts';
import { $, $$ } from '../../shared/dom.ts';
import { reducedMotion } from '../../shared/media-queries.ts';

interface GameFocus {
  readonly isOpen: boolean;
  open(gameTitle: string): void;
  close(): void;
}

const APPEAR_MS = 420;
const DARK_DISAPPEAR_MS = 360;
const MOVE: KeyframeAnimationOptions = { duration: 300, easing: 'steps(5)' };
const DIALOG_ATTRIBUTES = ['role', 'aria-modal', 'aria-label'];

function everythingAround(section: HTMLElement): HTMLElement[] {
  const around: HTMLElement[] = [];
  for (let el = section, parent = el.parentElement; parent && el !== document.body; parent = el.parentElement) {
    const inside = el;
    around.push(...$$(':scope > *', parent).filter((sibling) => sibling !== inside && !sibling.inert));
    el = parent;
  }
  return around;
}

export function createGameFocus(section: HTMLElement, onBrowserBack: () => void): GameFocus {
  const page = document.documentElement;
  const screen = $('.screen', section);
  const dialog = $('.wrap', section);
  const dark = $('.dark', section);
  const controls = ['.close', '.pad-open', '.sound'].map((selector) => $(selector, section));
  const movedPieces = ['.cross', '.pad', '.now'].map((selector) => $(selector, section));
  let isOpen = false;
  let isInHistory = false;
  let madeInert: HTMLElement[] = [];

  function moveWith(changeLayout: () => void) {
    const before = screen.getBoundingClientRect();
    changeLayout();
    const after = screen.getBoundingClientRect();
    if (reducedMotion.matches) return;
    const transform = `translate(${before.x - after.x}px, ${before.y - after.y}px) scale(${before.width / after.width}, ${before.height / after.height})`;
    const transformOrigin = '0 0';
    screen.animate(
      [
        { transformOrigin, transform },
        { transformOrigin, transform: 'none' },
      ],
      MOVE,
    );
    for (const piece of movedPieces) dissolve(piece, true, APPEAR_MS);
  }

  function lockPage() {
    section.style.height = `${section.offsetHeight}px`;
    page.style.paddingRight = `${innerWidth - page.clientWidth}px`;
    page.classList.add('still');
  }

  function unlockPage() {
    page.classList.remove('still');
    page.style.removeProperty('padding-right');
  }

  function open(gameTitle: string) {
    if (isOpen) return;
    isOpen = true;
    lockPage();
    moveWith(() => section.classList.add('zen', 'above'));
    dark.hidden = false;
    dissolve(dark, true, APPEAR_MS);
    for (const control of controls) {
      control.hidden = false;
      dissolve(control, true, APPEAR_MS);
    }
    madeInert = everythingAround(section);
    for (const el of madeInert) el.inert = true;
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', gameTitle);
    history.pushState({ zen: true }, '');
    isInHistory = true;
    screen.focus({ preventScroll: true });
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    for (const el of madeInert) el.inert = false;
    for (const name of DIALOG_ATTRIBUTES) dialog.removeAttribute(name);
    for (const control of controls) control.hidden = true;
    moveWith(() => {
      section.classList.remove('zen');
      section.style.removeProperty('height');
    });
    unlockPage();
    void dissolve(dark, false, DARK_DISAPPEAR_MS).then(() => {
      if (isOpen) return;
      dark.hidden = true;
      section.classList.remove('above');
    });
    screen.focus({ preventScroll: true });
    if (!isInHistory) return;
    isInHistory = false;
    history.back();
  }

  addEventListener('popstate', () => {
    if (!isOpen) return;
    isInHistory = false;
    onBrowserBack();
  });

  return {
    get isOpen() {
      return isOpen;
    },
    open,
    close,
  };
}
