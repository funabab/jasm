// How a game is named in an address, and the order of the list. The build (src/list.ts) and the
// player (catalog.ts) both go by this, so that the page of the list a name stands on can be told
// from the first name of each page.

/** `Bounce Tales` is `bounce-tales`. */
export const plain = (t: string): string =>
  t
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[’']|[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '');
/** What the list is sorted by: names that start with a letter come last, `the` does not count, and 9 comes before 10. */
export const key = (slug: string): string => {
  const s = slug.replace(/^the-(?=.)/, '');
  return (/^[a-z]/.test(s) ? '1' : '0') + s.replace(/\d+/g, (d) => d.padStart(8, '0'));
};
/** The letter a name stands under, `#` for all others. */
export const letter = (slug: string): string => {
  const k = key(slug);
  return k.startsWith('1') ? k.charAt(1).toUpperCase() : '#';
};
/** Gives each game an address of its own: a name that is taken gets its maker added, then a number. */
export function address<G extends { title: string; maker?: string }>(games: readonly G[]): (G & { slug: string })[] {
  const used = new Set<string>();
  return games.map((g) => {
    let slug = plain(g.title) || 'game';
    if (used.has(slug) && g.maker) slug += '-' + plain(g.maker);
    for (let n = 2, was = slug; used.has(slug); n++) slug = `${was}-${n}`;
    used.add(slug);
    return { ...g, slug };
  });
}

/** A readable title from a file name: `Bounce_Tales_(240x320).jar` is `Bounce Tales`. The size in a name is often wrong, so it is not used. */
export function fromFile(path: string): { title: string } {
  const name = path.replace(/^.*\//, '').replace(/\.jar$/i, '');
  const title = name
    .replace(/[([]?\d{3}\s?[xX*_]\s?\d{3}[)\]]?.*$/, '')
    .replace(/[_+]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .replace(/[\s([-]+$/, '')
    .trim();
  return { title: title || name };
}
