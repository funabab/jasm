import { h } from '../../../web/src/shared/elements.ts';

const PATHS = {
  play: 'M7 4l13 8-13 8z',
  pause: 'M7 4h3v16H7z M14 4h3v16h-3z',
  loud: 'M11 4 5.5 9H2v6h3.5l5.5 5z M15.5 9a4 4 0 0 1 0 6M18.5 6a8 8 0 0 1 0 12',
  muted: 'M11 4 5.5 9H2v6h3.5l5.5 5z M16 10l5 5m0-5-5 5',
  keep: 'M6 3h12v18l-6-4-6 4z',
  tune: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4v6M9 14v6',
  full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  small: 'M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5',
  type: 'M2.5 6h19v12h-19z M6 10h.1M10 10h.1M14 10h.1M18 10h.1M8 14h8',
  file: 'M6 3h8l4 4v14H6z M14 3v4h4',
  close: 'M5 5l14 14M19 5 5 19',
  up: 'M6 15l6-7 6 7z',
  down: 'M6 9l6 7 6-7z',
  left: 'M15 6l-7 6 7 6z',
  right: 'M9 6l7 6-7 6z',
};
export type Icon = keyof typeof PATHS;

const SVG = 'http://www.w3.org/2000/svg';

export function createIcon(name: Icon): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  const path = document.createElementNS(SVG, 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'jasm-icon');
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', PATHS[name]);
  svg.append(path);
  return svg;
}

export function createIconButton(name: Icon, label: string, onclick: () => unknown): HTMLButtonElement {
  const button = h('button', { type: 'button', onclick }, createIcon(name));
  labelIconButton(button, name, label);
  return button;
}

export function labelIconButton(button: HTMLButtonElement, name: Icon, label: string): void {
  if (button.title === label) return;
  button.replaceChildren(createIcon(name));
  button.title = label;
  button.setAttribute('aria-label', label);
}
