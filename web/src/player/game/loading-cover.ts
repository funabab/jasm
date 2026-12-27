import type { Player } from '../../emulator/player/player.ts';
import { $, getElementOf } from '../../shared/dom.ts';
import { dissolve } from '../../shared/dither.ts';
import { h, setIcon } from '../../shared/elements.ts';
import type { ErrorKind } from '../../shared/errors.ts';
import { oneOf } from '../../shared/guards.ts';
import { describeError } from '../error-messages.ts';
import { announce, cover } from './game-elements.ts';
import { state } from './game-state.ts';
import type { Poster } from './game-state.ts';

export type CoverState = 'fetching' | 'starting' | 'failed' | 'leaving';
export const isCoverState = oneOf<CoverState>('fetching', 'starting', 'failed', 'leaving');

export interface GameFailure {
  kind?: ErrorKind;
  message?: string;
  early?: boolean;
}

const SLOW_AFTER_MS = 500;
const UNCOVER_MS = 280;
const poster = getElementOf(HTMLCanvasElement, '#poster');
const progressLine = $('#line');
const message = $('#wait-say');
const actions = $('.wait-act', cover);

let slowTimer: ReturnType<typeof setTimeout> | undefined;
let revealed: Promise<void> = Promise.resolve();
let resolveRevealed = () => {};
let coveredPlayer: Player | null = null;

export function drawPoster(picture: Poster | ImageBitmap): void {
  const isImage = picture instanceof HTMLImageElement;
  poster.width = (isImage && picture.naturalWidth) || picture.width;
  poster.height = (isImage && picture.naturalHeight) || picture.height;
  const isDrawable = isImage ? picture.complete && picture.naturalWidth > 0 : poster.width > 0 && poster.height > 0;
  if (isDrawable) poster.getContext('2d')?.drawImage(picture, 0, 0);
}

export function holdUntilRevealed(): void {
  revealed = new Promise((resolve) => {
    resolveRevealed = resolve;
  });
}
export const markRevealed = (): void => resolveRevealed();

export function coverPlayer(player: Player): void {
  coveredPlayer = player;
}

export function uncoverPlayer(player: Player): void {
  void revealed.then(() => {
    if (player !== state.player || player !== coveredPlayer) return;
    coveredPlayer = null;
    toggleCover(false);
    stopSlowTimer();
    announce(`${state.game?.title} is ready`);
  });
}

function toggleCover(on: boolean) {
  if (cover.classList.contains('gone') !== on) return;
  cover.classList.toggle('gone', !on);
  dissolve(cover, on, on ? 0 : UNCOVER_MS);
}

function stopSlowTimer() {
  clearTimeout(slowTimer);
  slowTimer = undefined;
  cover.classList.remove('slow');
}

function startSlowTimer() {
  if (slowTimer || cover.classList.contains('slow')) return;
  slowTimer = setTimeout(() => {
    slowTimer = undefined;
    if (cover.dataset.state !== 'failed' && !cover.classList.contains('gone')) cover.classList.add('slow');
  }, SLOW_AFTER_MS);
}

function showProgress(part: number) {
  progressLine.style.setProperty('--part', Math.max(0.02, part).toFixed(3));
  for (const [name, value] of Object.entries({
    role: 'progressbar',
    'aria-label': 'Fetching',
    'aria-valuenow': String(Math.round(part * 100)),
    'aria-valuemin': '0',
    'aria-valuemax': '100',
  }))
    progressLine.setAttribute(name, value);
}

export function showCover(coverState: CoverState, progress = 0): void {
  toggleCover(true);
  const previousState = cover.dataset.state;
  cover.dataset.state = coverState;
  if (coverState === 'fetching' || coverState === 'starting') startSlowTimer();
  else stopSlowTimer();
  if (coverState === 'fetching') showProgress(progress);
  else {
    progressLine.style.setProperty('--part', '1');
    progressLine.removeAttribute('role');
  }
  if (coverState === previousState) return;
  actions.replaceChildren();
  message.replaceChildren();
  const title = state.game?.title;
  if (!title) return;
  if (coverState === 'fetching') announce(`Fetching ${title}`);
  if (coverState === 'starting') announce(`Starting ${title}`);
}

export function showFailure({ kind, message: reason, early }: GameFailure, retry: () => void): void {
  showCover('failed');
  const { game } = state;
  if (!game) return;
  const { head, text, act } = describeError(kind, {
    title: game.title,
    own: game.source.kind !== 'catalog',
    message: reason,
    early,
  });
  message.replaceChildren(h('b', null, head), text && ` ${text}`);
  actions.replaceChildren();
  if (act) {
    const label = act === 'reload' ? 'Load again' : kind === 'game-ended' ? 'Start again' : 'Try again';
    const onclick = act === 'reload' ? () => location.reload() : retry;
    actions.append(
      h('button.key.lit', { type: 'button', onclick }, setIcon(h('button.inner'), 'retry').firstChild, label),
    );
  }
  actions.append(h('button.key', { type: 'button', onclick: () => state.library?.leaveGame() }, 'Back to the games'));
  announce(message.textContent ?? '');
  $('button', actions).focus({ preventScroll: true });
}
