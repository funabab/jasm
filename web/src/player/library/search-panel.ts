import { createButtonHint } from '../../shared/button-marks.ts';
import { parseSize } from '../../emulator/discovery/phone-screen-sizes.ts';
import { isOutdatedCatalog } from '../../emulator/games/catalog.ts';
import { $, $$, findElement, getElementOf } from '../../shared/dom.ts';
import { h } from '../../shared/elements.ts';
import { catalog } from '../games/game-list.ts';
import { storedGamePicture } from '../games/live-preview.ts';
import { focus } from '../../shared/focus-navigation.ts';
import type { Direction } from '../../shared/focus-navigation.ts';
import { LetterPicker } from '../../shared/letter-picker.ts';
import { playButton } from './caption.ts';
import { paintCover } from './covers.ts';
import { libraryGames, makerOf } from './library-games.ts';
import type { FoundGame, MakerCount, SearchResult } from './search.ts';
import { countGames } from './panels.ts';
import { getSheet, openSheet } from './sheet.ts';
import { fillShelf, showGamesByMaker, showListedGame } from './shelf-navigation.ts';
import { OWN_GAMES } from './shelf-state.ts';

type Hit = MakerCount | FoundGame;

const PATIENCE_BEFORE_NOTICE_MS = 400;
const LONGER_THUMBNAIL_SIDE = 60;
const HITS_PER_SHOULDER_BUTTON = 8;

export const searchDialog = getSheet('#find');
const field = getElementOf(HTMLInputElement, '#q');
const hitList = $('#hits');
const notice = $('#none');
const index = $('#index');
const lettersOfIndex = $('#abc');
const letterPickerElement = $('#typer');

let hits: Hit[] = [];
let markedHit = 0;
let latestSearch: Promise<void> | undefined;
let latestSearchId = 0;
let lastPointerPlace = '';
let letterPicker: LetterPicker | null = null;

const isMaker = (hit: Hit): hit is MakerCount => 'gameCount' in hit;

function setNotice(text: string) {
  notice.hidden = !text;
  notice.textContent = text;
}

export function openSearch(query = ''): void {
  letterPickerElement.hidden = true;
  searchDialog.classList.remove('typed');
  openSheet(searchDialog);
  field.value = query;
  search();
  field.focus();
}

export function openSearchByController(query = ''): void {
  letterPicker ??= new LetterPicker(
    letterPickerElement,
    (letter) => {
      field.value = letter === '\b' ? field.value.slice(0, -1) : field.value + letter;
      search();
    },
    { createHint: createButtonHint },
  );
  letterPickerElement.hidden = false;
  searchDialog.classList.add('typed');
  openSheet(searchDialog);
  field.value = query;
  search();
  focusLetters();
}

function focusLetters() {
  searchDialog.classList.add('typing');
  letterPicker?.focus();
}

export function handleSearchInput(input: string, direction: Direction | undefined, isRepeat = false): void {
  if (!letterPicker || letterPickerElement.hidden) {
    openSearchByController(field.value);
    return;
  }
  const isTyping = searchDialog.classList.contains('typing');
  if (direction) {
    moveByController(letterPicker, input, direction, isTyping);
    return;
  }
  if (isTyping || input === 'b2' || input === 'b3') {
    const isUsed = letterPicker.handleInput(input, null, isRepeat);
    if (isUsed && !isTyping) focusLetters();
  } else if (input === 'b0' && !isRepeat) chooseHit(markedHit);
  else if (input === 'b4') markHit(markedHit - HITS_PER_SHOULDER_BUTTON);
  else if (input === 'b5') markHit(markedHit + HITS_PER_SHOULDER_BUTTON);
  if (input === 'b1' && !isRepeat) searchDialog.close();
}

function moveByController(picker: LetterPicker, input: string, direction: Direction, isTyping: boolean) {
  if (isTyping) {
    const hasMoved = picker.handleInput(input, direction);
    if (hasMoved || direction !== 'down' || !hits.length) return;
    searchDialog.classList.remove('typing');
    hitList.focus({ preventScroll: true });
    markHit(0);
  } else if (direction === 'up' && !markedHit) {
    searchDialog.scrollTop = 0;
    focusLetters();
  } else if (direction === 'up') markHit(markedHit - 1);
  else if (direction === 'down') markHit(markedHit + 1);
}

function search() {
  latestSearch = findAndShow(field.value.trim(), ++latestSearchId);
}

async function findAndShow(query: string, searchId: number) {
  const isLatest = () => searchId === latestSearchId;
  index.hidden = !!query;
  const patience = setTimeout(() => {
    if (!isLatest()) return;
    setNotice('Loading the names of all games…');
    hitList.replaceChildren();
  }, PATIENCE_BEFORE_NOTICE_MS);
  let result: SearchResult;
  try {
    const { searchGames } = await import('./search.ts');
    result = await searchGames(query, libraryGames.own);
  } catch (e) {
    if (isLatest()) {
      hits = [];
      hitList.replaceChildren();
      setNotice(
        isOutdatedCatalog(e)
          ? 'There is a newer list of games. Reload the page to search it.'
          : 'The names of the games could not be loaded. Check your connection, then type again.',
      );
    }
    return;
  } finally {
    clearTimeout(patience);
  }
  if (isLatest()) showResult(query, result);
}

function showResult(query: string, { makers, games, isInexact }: SearchResult) {
  hits = [...makers, ...games];
  markedHit = 0;
  const advice = games.length ? 'These names are close to it.' : 'Try a part of the name, or its maker.';
  setNotice(isInexact ? `No game is called “${query}”. ${advice}` : '');
  hitList.replaceChildren(...hits.map(createHitRow));
  hitList.classList.toggle('makers', !query);
  hitList.setAttribute('aria-label', !query ? 'Makers' : isInexact ? 'Close names' : `${hits.length} found`);
  field.setAttribute('aria-activedescendant', hits.length ? 'hit0' : '');
  searchDialog.scrollTop = 0;
  for (const thumbnail of $$('.thumb', hitList)) visibleThumbnails.observe(thumbnail);
}

function createHitRow(hit: Hit, k: number): HTMLElement {
  return h(
    'li',
    {
      id: `hit${k}`,
      role: 'option',
      'aria-selected': String(k === 0),
      onclick: () => chooseHit(k),
      onpointermove: (e) => {
        if (hasPointerMoved(e) && markedHit !== k) selectHit(k);
      },
    },
    isMaker(hit)
      ? [h('b', null, hit.maker), h('small', null, countGames(hit.gameCount))]
      : [
          h('span.thumb', { dataset: { k } }),
          h(
            'span.what',
            null,
            h('b', null, hit.title),
            h('small', null, makerOf(hit), hit.adult && h('span.adult', null, '18+')),
          ),
        ],
  );
}

function hasPointerMoved({ screenX, screenY }: PointerEvent): boolean {
  const place = `${screenX} ${screenY}`;
  const before = lastPointerPlace;
  lastPointerPlace = place;
  return !!before && before !== place;
}

function selectHit(k: number): HTMLElement | null {
  findElement(`#hit${markedHit}`)?.setAttribute('aria-selected', 'false');
  markedHit = Math.max(0, Math.min(hits.length - 1, k));
  const row = findElement(`#hit${markedHit}`);
  row?.setAttribute('aria-selected', 'true');
  field.setAttribute('aria-activedescendant', row?.id ?? '');
  return row;
}

function markHit(k: number) {
  const row = selectHit(k);
  if (!markedHit) searchDialog.scrollTop = 0;
  row?.scrollIntoView({ block: 'nearest' });
}

function chooseHit(k: number) {
  const hit = hits[k];
  if (!hit) return;
  searchDialog.close();
  if (isMaker(hit)) {
    void showGamesByMaker(hit.maker);
    return;
  }
  if (hit.position !== undefined) showListedGame(hit.position);
  else if ('id' in hit) fillShelf(null, { id: hit.id, section: OWN_GAMES });
  focus(playButton, { preventScroll: true });
}

function drawThumbnail(holder: HTMLElement, found: FoundGame) {
  const listed = found.position === undefined ? undefined : catalog.at(found.position);
  const game = listed && !listed.pending ? listed : found;
  const [width, height] = parseSize(('screen' in game && game.screen) || '') ?? [240, 320];
  const scale = LONGER_THUMBNAIL_SIDE / Math.max(width, height);
  const cover = h('canvas');
  paintCover(game, cover, Math.round(width * scale), Math.round(height * scale));
  holder.append(cover);
  if (!('id' in game) || game.adult) return;
  void storedGamePicture(game).then((blob) => {
    if (!blob) return;
    const picture = h('img', { alt: '', src: URL.createObjectURL(blob) });
    picture.onload = () => {
      cover.replaceWith(picture);
      URL.revokeObjectURL(picture.src);
    };
  });
}

const visibleThumbnails = new IntersectionObserver((entries) => {
  for (const { isIntersecting, target: holder } of entries) {
    if (!isIntersecting || holder.firstChild || !(holder instanceof HTMLElement)) continue;
    visibleThumbnails.unobserve(holder);
    const hit = hits[Number(holder.dataset.k)];
    if (hit && !isMaker(hit) && hit.title) drawThumbnail(holder, hit);
  }
});

function fillIndexOfLetters() {
  lettersOfIndex.replaceChildren(
    ...catalog.letters.map(([letter, position]) =>
      h(
        'button',
        {
          type: 'button',
          'aria-label': letter === '#' ? 'Games that start with a number' : `Games that start with ${letter}`,
          onclick: () => {
            searchDialog.close();
            showListedGame(position);
          },
        },
        letter,
      ),
    ),
  );
}

function handleFieldKey(e: KeyboardEvent) {
  const actions: Record<string, () => void> = {
    ArrowDown: () => markHit(markedHit + 1),
    ArrowUp: () => markHit(markedHit - 1),
    Enter: () => void latestSearch?.then(() => chooseHit(markedHit)),
    Escape: () => searchDialog.close(),
  };
  const action = actions[e.key];
  if (!action) return;
  e.preventDefault();
  action();
}

field.addEventListener('input', search);
field.addEventListener('keydown', handleFieldKey);
searchDialog.addEventListener('beforetoggle', (e) => {
  if (e.newState === 'open') fillIndexOfLetters();
});
