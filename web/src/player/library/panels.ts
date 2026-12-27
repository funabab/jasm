import { h } from '../../shared/elements.ts';

export const countGames = (count: number): string => `${count.toLocaleString('en')} ${count === 1 ? 'game' : 'games'}`;

export const createSmallButton = (
  label: string,
  press: () => void,
  { isLit = false, ariaLabel }: { isLit?: boolean; ariaLabel?: string } = {},
): HTMLElement =>
  h(
    isLit ? 'button.key.small.lit' : 'button.key.small',
    { type: 'button', 'aria-label': ariaLabel, onclick: press },
    h('span', null, label),
  );
