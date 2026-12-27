// The player's addresses. The library is play/, and each game of the site's list has a page of its own
// below it, play/bounce-tales/. A game only this browser has cannot have one: that is play/?game=mine/….
// All these pages are the same player; what differs is what they say of themselves (src/game.ts).
import type { Game } from '../emulator/games/game.ts';

export const TOP = new URL(import.meta.env.BASE_URL, location.origin).href;
export const PLAY = new URL('play/', TOP).href;
export const link = (g: Pick<Game, 'id' | 'slug' | 'source'>): string =>
  g.source.kind === 'catalog' && g.slug
    ? `${PLAY}${encodeURIComponent(g.slug)}/`
    : `${PLAY}?${new URLSearchParams({ game: g.id })}`;
/** What the address asks for: `{ slug }` of the list, `{ id }` of a game only this browser has, or null. */
export type Asked = { slug: string; id?: undefined } | { slug?: undefined; id: string };
export function asked(): Asked | null {
  const slug = (location.origin + location.pathname).slice(PLAY.length).replace(/\/$/, '');
  const id = new URLSearchParams(location.search).get('game');
  try {
    return slug && slug !== 'index.html' ? { slug: decodeURIComponent(slug) } : id ? { id } : null;
  } catch {
    return null;
  }
}
