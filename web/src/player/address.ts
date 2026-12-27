import type { Game } from '../emulator/games/game.ts';

export type RequestedGame = { slug: string; id?: undefined } | { slug?: undefined; id: string };

export const SITE_ROOT = new URL(import.meta.env.BASE_URL, location.origin).href;
export const LIBRARY_URL = new URL('play/', SITE_ROOT).href;

export const gameUrl = (game: Pick<Game, 'id' | 'slug' | 'source'>): string =>
  game.source.kind === 'catalog' && game.slug
    ? `${LIBRARY_URL}${encodeURIComponent(game.slug)}/`
    : `${LIBRARY_URL}?${new URLSearchParams({ game: game.id })}`;

export function requestedGame(): RequestedGame | null {
  const slug = (location.origin + location.pathname).slice(LIBRARY_URL.length).replace(/\/$/, '');
  const id = new URLSearchParams(location.search).get('game');
  try {
    if (slug && slug !== 'index.html') return { slug: decodeURIComponent(slug) };
  } catch {
    return null;
  }
  return id ? { id } : null;
}
