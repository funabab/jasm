// What the page of one game says of it, in its title and to search engines and chats. The page's title
// stays the same once the game plays (play/play.ts), so everybody sees the one that was found.
import { languages } from '../emulator/games/catalog.ts';
import type { Entry } from './catalog-files.ts';

const NAMES = new Intl.DisplayNames('en', { type: 'language', fallback: 'none' });
const AND = new Intl.ListFormat('en', { type: 'disjunction' });
/** `de` is German. The file of a few games speaks a language nobody could tell. */
export const tongue = (l: string): string => NAMES.of(l) ?? 'Another language';

export const title = (g: Pick<Entry, 'title'>): string => `${g.title} · Java phone game, play it in your browser`;
/** The languages its visitor can choose from, under Settings, Game or in the game itself: up to three by name, then how many. */
export function tongues(g: Entry): string {
  const all = [...new Set(languages(g).flatMap((o) => o.all))].filter((l) => l !== 'und');
  return all.length < 2
    ? ''
    : all.length > 3
      ? ` in ${all.length} languages,`
      : ` in ${AND.format(all.map(tongue).sort())},`;
}
export function says(g: Entry): string {
  if (g.adult) return `${g.title} is a Java (J2ME) phone game for adults, 18 or older.`;
  return `Play ${g.title}${g.maker ? ` by ${g.maker}` : ''}${tongues(g)} right in your browser, with touch, keys or a controller. A Java (J2ME) game for phones with a ${g.screen.replace('x', ' × ')} screen.`;
}
/** Whether search engines are asked to list it: only what there is something to say and to show of. Every page works, listed or not. */
export const listed = (g: Entry): boolean => !g.adult && !!g.maker && !!g.still;
/** What schema.org calls it. */
export const facts = (g: Entry, at: (path: string) => string, address: string, picture: string): object => ({
  '@type': 'VideoGame',
  '@id': address + '#game',
  name: g.title,
  url: address,
  image: picture,
  description: says(g),
  ...(g.maker && { publisher: { '@type': 'Organization', name: g.maker } }),
  gamePlatform: 'Java ME (J2ME)',
  operatingSystem: 'Any',
  applicationCategory: 'GameApplication',
  browserRequirements: 'Needs JavaScript and WebAssembly',
  isAccessibleForFree: true,
  isPartOf: { '@id': at('#site') },
});
