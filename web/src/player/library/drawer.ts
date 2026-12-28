import { $ } from '../../shared/dom.ts';
import type { Child } from '../../shared/elements.ts';
import { focus, focusableIn, isControllerInUse } from '../../shared/focus-navigation.ts';
import { getSheet, openSheet } from './sheet.ts';

export const drawer = getSheet('#drawer');
const title = $('#drawer-title');
const contents = $('.sheet-in > div', drawer);
$('.shut', drawer).onclick = () => drawer.close();

export function openDrawer(heading: string, parts: (Child | false)[]): void {
  title.textContent = heading;
  contents.replaceChildren(...parts.flat().filter((part) => part instanceof HTMLElement));
  openSheet(drawer);
  if (isControllerInUse()) focus(focusableIn(contents)[0]);
}
