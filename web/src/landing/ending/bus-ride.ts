import { $, getElementOf } from '../../shared/dom.ts';
import { coarsePointer, reducedMotion } from '../../shared/media-queries.ts';
import { RIDE_LAYOUT } from '../art/ride-layout.ts';
import { BILLBOARD_GAMES } from './billboard-games.ts';
import { loadRidePictures, PANEL_HEIGHT, PANEL_WIDTH } from './ride-pieces.ts';
import type { RidePictures } from './ride-pieces.ts';
import { FULL_COLOUR, NARROW_COLUMNS, RidePainter } from './ride-painter.ts';
import type { Board } from './ride-painter.ts';

type Dot = [x: number, y: number];

const FRAME_MS = 42;
const SHORTEST_PAUSE_MS = 8;
const LONGEST_FRAME_SECONDS = 0.12;
const DOTS_PER_SECOND = 62;
const START_OF_THE_WAY = 120;
const NARROW_PX = 700;
const DOTS_BELOW_THE_WORDS = 14;
const DOTS_ROUND_A_BOARD = 4;
const STILL_PICTURE_ROUNDS = 9;
const LONGEST_TITLE = BILLBOARD_GAMES.map(({ title }) => title).reduce((a, b) => (b.length > a.length ? b : a));

const isOnLink = (event: Event): boolean => event.target instanceof Element && event.target.closest('a') !== null;

class BusRide {
  private readonly host: HTMLElement;
  private readonly link: HTMLAnchorElement;
  private readonly painter: RidePainter;
  private dotPx = 1;
  private windowWidth = 0;

  private isVisible = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private lastFrameAt = 0;
  private seconds = 0;
  private travelled = START_OF_THE_WAY;
  private pace = 1;

  private pointer: Dot | null = null;
  private pointedBoard: Board | null = null;
  private linkedGame = -1;
  private readonly colourLevels = new Map<number, number>();

  constructor(el: HTMLElement, host: HTMLElement, pictures: RidePictures) {
    this.host = host;
    this.link = getElementOf(HTMLAnchorElement, '.passing', host);
    this.painter = new RidePainter(pictures);
    el.append(this.painter.canvas);
    host.addEventListener('pointermove', (event) => this.followPointer(event));
    host.addEventListener('pointerleave', () => {
      this.pointer = null;
    });
    host.addEventListener('click', (event) => this.openGameAt(event));
    new IntersectionObserver(
      ([entry]) => {
        this.isVisible = entry?.isIntersecting ?? false;
        this.wake();
      },
      { rootMargin: '80px 0px' },
    ).observe(host);
    document.addEventListener('visibilitychange', () => this.wake());
    reducedMotion.addEventListener('change', () => this.wake());
    new ResizeObserver(() => {
      const isOnlyPhoneToolbar = coarsePointer.matches && innerWidth === this.windowWidth;
      if (isOnlyPhoneToolbar) return;
      this.windowWidth = innerWidth;
      this.fit();
    }).observe(host);
  }

  private fit(): void {
    const { host, painter } = this;
    const pixelRatio = devicePixelRatio || 1;
    const width = host.clientWidth;
    const height = host.clientHeight;
    const isNarrow = width < NARROW_PX;
    const wantedDotPx = isNarrow ? width / 215 : Math.max(1.9, height / 440);
    this.dotPx = Math.max(1, Math.round(wantedDotPx * pixelRatio)) / pixelRatio;
    const columns = Math.ceil(width / this.dotPx);
    const rows = Math.ceil(height / this.dotPx);
    painter.resize({
      columns,
      rows,
      top: Math.max(rows - RIDE_LAYOUT.height, Math.ceil(this.lowestEndOfWords() / this.dotPx) + DOTS_BELOW_THE_WORDS),
      seatX: Math.round(columns * (isNarrow ? 0.76 : 0.7)),
    });
    painter.canvas.style.width = `${columns * this.dotPx}px`;
    painter.canvas.style.height = `${rows * this.dotPx}px`;
    this.lastFrameAt = 0;
    this.draw();
    this.wake();
  }

  private lowestEndOfWords(): number {
    const { host, link } = this;
    const { textContent, hidden } = link;
    link.textContent = `Play ${LONGEST_TITLE}`;
    link.hidden = false;
    const { bottom } = $('.actions', host).getBoundingClientRect();
    link.textContent = textContent;
    link.hidden = hidden;
    return bottom - host.getBoundingClientRect().top;
  }

  private wake(): void {
    if (this.timer || !this.isVisible || !this.painter.columns) return;
    this.lastFrameAt = 0;
    if (reducedMotion.matches) this.drawStill();
    else this.step();
  }

  private drawStill(): void {
    for (let i = 0; i < STILL_PICTURE_ROUNDS; i++) {
      this.draw();
      this.updateBoards();
    }
    this.draw();
  }

  private step(): void {
    this.timer = undefined;
    if (!this.isVisible || document.hidden || !this.painter.columns) return;
    const now = performance.now();
    const elapsed = Math.min(LONGEST_FRAME_SECONDS, (now - (this.lastFrameAt || now)) / 1000);
    this.lastFrameAt = now;
    this.seconds += elapsed;
    const isHeld = this.pointedBoard !== null || this.link.matches(':hover, :focus-visible');
    this.pace += ((isHeld ? 0 : 1) - this.pace) * 0.12;
    if (this.pace < 0.02) this.pace = 0;
    this.travelled += elapsed * DOTS_PER_SECOND * this.pace;
    this.draw();
    this.updateBoards();
    const pause = Math.max(SHORTEST_PAUSE_MS, FRAME_MS - (performance.now() - now));
    this.timer = setTimeout(() => this.step(), pause);
  }

  private draw(): void {
    const { seconds, travelled, colourLevels } = this;
    this.painter.draw({ seconds, travelled, colourLevels });
  }

  private updateBoards(): void {
    const { boards } = this.painter;
    this.pointedBoard = this.pointer && this.boardAt(this.pointer);
    const chosen = this.pointedBoard ?? this.boardInView();
    for (const { number } of boards) {
      const level = (this.colourLevels.get(number) ?? 0) + (number === chosen?.number ? 2 : -1);
      this.colourLevels.set(number, Math.max(0, Math.min(FULL_COLOUR, level)));
    }
    for (const number of this.colourLevels.keys())
      if (!boards.some((board) => board.number === number)) this.colourLevels.delete(number);
    if (chosen) this.linkTo(chosen.game);
    this.host.style.cursor = this.pointedBoard ? 'pointer' : '';
  }

  private boardAt([x, y]: Dot): Board | null {
    const isOn = (board: Board) =>
      x >= board.x - DOTS_ROUND_A_BOARD &&
      x < board.x + PANEL_WIDTH + DOTS_ROUND_A_BOARD &&
      y - this.painter.top >= board.y - DOTS_ROUND_A_BOARD &&
      y - this.painter.top < board.y + PANEL_HEIGHT + DOTS_ROUND_A_BOARD;
    return this.painter.boards.find(isOn) ?? null;
  }

  private boardInView(): Board | undefined {
    const { boards, columns, seatX } = this.painter;
    const middleOfWindows = columns < NARROW_COLUMNS ? columns * 0.26 : seatX * 0.55;
    const distance = (board: Board) => Math.abs(board.x + PANEL_WIDTH / 2 - middleOfWindows);
    return boards
      .filter((board) => board.x > -PANEL_WIDTH * 0.3 && board.x < columns - PANEL_WIDTH * 0.7)
      .sort((a, b) => distance(a) - distance(b))[0];
  }

  private linkTo(gameIndex: number): void {
    const game = BILLBOARD_GAMES[gameIndex];
    if (gameIndex === this.linkedGame || !game) return;
    this.linkedGame = gameIndex;
    this.link.href = game.href;
    this.link.textContent = `Play ${game.title}`;
    this.link.hidden = false;
  }

  private dotAt(event: MouseEvent): Dot {
    const { left, top } = this.painter.canvas.getBoundingClientRect();
    return [(event.clientX - left) / this.dotPx, (event.clientY - top) / this.dotPx];
  }

  private followPointer(event: PointerEvent): void {
    if (event.pointerType !== 'mouse' || isOnLink(event)) {
      this.pointer = null;
      return;
    }
    this.pointer = this.dotAt(event);
    if (reducedMotion.matches) {
      this.updateBoards();
      this.draw();
    }
  }

  private openGameAt(event: MouseEvent): void {
    if (isOnLink(event)) return;
    const board = this.boardAt(this.dotAt(event));
    const game = board && BILLBOARD_GAMES[board.game];
    if (game) location.href = game.href;
  }
}

export async function startBusRide(el: HTMLElement): Promise<void> {
  const host = el.parentElement;
  if (!host) throw new Error('the ride is not in a section');
  let pictures: RidePictures;
  try {
    pictures = await loadRidePictures();
  } catch {
    host.classList.add('bare');
    return;
  }
  new BusRide(el, host, pictures);
}
