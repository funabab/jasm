import { BODY_HEIGHT, BODY_WIDTH, SQUARE_SIZE } from '../../shared/runner.ts';

export type Span = [from: number, to: number];
export interface BarLayout {
  columns: number;
  rows: number;
  middleRow: number;
  home: number;
  names: Span[];
  trails: Span[];
  buttonMiddle: number;
  buttonTop: number;
}
export interface BarElements {
  row: HTMLElement;
  mark: HTMLElement;
  brandName: HTMLElement;
  links: HTMLElement[];
  libraryButton: HTMLElement;
  menuButton: HTMLElement;
}

export const DOT_PX = 2;
export const RUNNER_WIDTH = (BODY_WIDTH * SQUARE_SIZE) / DOT_PX;
export const RUNNER_HEIGHT = (BODY_HEIGHT * SQUARE_SIZE) / DOT_PX;
const SPACE_AROUND_NAMES = 5;

export function measureBar({ row, mark, brandName, links, libraryButton, menuButton }: BarElements): BarLayout {
  const rowBox = row.getBoundingClientRect();
  const spanOf = (el: HTMLElement): Span => {
    const box = el.getBoundingClientRect();
    return [(box.left - rowBox.left) / DOT_PX, (box.right - rowBox.left) / DOT_PX];
  };
  const shownLinks = links.filter((link) => link.offsetWidth);
  const endOfRun = libraryButton.offsetWidth ? libraryButton : menuButton;
  const stops = [brandName, ...shownLinks, endOfRun].map(spanOf);
  const names = stops.slice(0, -1);
  const button = libraryButton.getBoundingClientRect();
  const rows = Math.ceil(rowBox.height / DOT_PX);
  return {
    columns: Math.ceil(rowBox.width / DOT_PX),
    rows,
    middleRow: Math.round(rows / 2),
    home: spanOf(mark)[1] - RUNNER_WIDTH,
    names,
    trails: names.map((name, i) => {
      const next = stops[i + 1] ?? name;
      return [Math.ceil(name[1] + SPACE_AROUND_NAMES), Math.floor(next[0] - SPACE_AROUND_NAMES)];
    }),
    buttonMiddle: Math.round((button.left - rowBox.left + button.width / 2) / DOT_PX),
    buttonTop: Math.round((button.top - rowBox.top) / DOT_PX),
  };
}
