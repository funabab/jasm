import { writeItem, sessionStore } from '../../emulator/storage/web-storage.ts';
import { getContext2d } from '../../shared/canvas.ts';
import { $, getElementOf } from '../../shared/dom.ts';
import { formatAge, h } from '../../shared/elements.ts';
import { makerOf } from './library-games.ts';
import type { GameOrPending } from './library-games.ts';
import { layout } from './shelf-layout.ts';
import { currentPlace, gameAt, isRing, shelf } from './shelf-state.ts';

const LETTER_SPACING_CORRECTION = 0.97;
const NOTHING_VISIBLE = '\u00a0';

const nameElement = $('#name');
export const subtitleElement = $('#sub');
const announcer = $('#said');
export const playButton = $('#go');
export const previousButton = getElementOf(HTMLButtonElement, '#prev');
export const nextButton = getElementOf(HTMLButtonElement, '#next');
type MakerListener = (maker: string | undefined, game: GameOrPending) => void;
let openMaker: MakerListener = () => {};
export const onMakerChosen = (listener: MakerListener): void => {
  openMaker = listener;
};
const ruler = getContext2d(document.createElement('canvas'));

export function announce(text: string): void {
  announcer.textContent = '';
  setTimeout(() => {
    announcer.textContent = text;
  }, 30);
}

function fontSizeFor(title: string): number {
  const [large, medium, small] = layout.isTall ? [30, 25, 21] : layout.isFlat ? [28, 23, 19] : [44, 36, 29];
  const room = layout.isFlat ? layout.width * 0.4 : Math.min(layout.width - 40, 860);
  const { fontFamily } = getComputedStyle(nameElement);
  const fits = (size: number) => {
    ruler.font = `800 ${size}px ${fontFamily}`;
    return ruler.measureText(title).width * LETTER_SPACING_CORRECTION <= room;
  };
  return [large, medium].find(fits) ?? small;
}

function labelStep(button: HTMLButtonElement, name: string, position: number) {
  const title = !button.disabled && gameAt(position)?.title;
  button.setAttribute('aria-label', `${name} game${title ? `: ${title}` : ''}`);
}

export function showCaption(): void {
  const game = gameAt(shelf.target);
  if (!game) return;
  const { title = '' } = game;
  nameElement.textContent = game.title ?? NOTHING_VISIBLE;
  nameElement.style.fontSize = `${fontSizeFor(title)}px`;
  showSubtitle(game);
  playButton.setAttribute('aria-label', title ? `Play ${title}` : 'Play');
  previousButton.disabled = !isRing() && shelf.target === 0;
  nextButton.disabled = !isRing() && shelf.target === shelf.gameCount - 1;
  labelStep(previousButton, 'Previous', shelf.target - 1);
  labelStep(nextButton, 'Next', shelf.target + 1);
  writeItem(sessionStore, 'jasm.at', currentPlace());
}

function showSubtitle(game: GameOrPending) {
  subtitleElement.className = 'sub';
  if (!game.title) {
    subtitleElement.replaceChildren();
    return;
  }
  const maker = makerOf(game);
  subtitleElement.replaceChildren(
    shelf.filter?.isMaker
      ? h('span', null, maker)
      : h(
          'button.maker',
          { type: 'button', 'aria-label': `All games by ${maker}`, onclick: () => openMaker(game.maker, game) },
          maker,
        ),
  );
  if (game.adult) subtitleElement.append(h('span.adult', { title: 'For adults' }, '18+'));
  if (!game.pending && game.last) subtitleElement.append(h('span', null, `Played ${formatAge(game.last)}`));
}

export function showProblem(text: string, remedy?: { label: string; apply: () => void }): void {
  subtitleElement.className = 'sub bad';
  subtitleElement.replaceChildren(h('span', null, text));
  if (remedy) subtitleElement.append(h('button.maker', { type: 'button', onclick: remedy.apply }, remedy.label));
}

export const announceSubtitle = (): void => announce(subtitleElement.textContent);

export function showListIsLoading(): void {
  subtitleElement.textContent = 'Loading the list of games…';
}

export const reloadPage = (label: string): { label: string; apply: () => void } => ({
  label,
  apply: () => location.reload(),
});
