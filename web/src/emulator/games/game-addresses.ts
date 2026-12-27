const APOSTROPHES_AND_ACCENTS = /[’']|[\u0300-\u036f]/g;

export const slugify = (title: string): string =>
  title
    .normalize('NFKD')
    .toLowerCase()
    .replace(APOSTROPHES_AND_ACCENTS, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '');

export function slugSortKey(slug: string): string {
  const withoutArticle = slug.replace(/^the-(?=.)/, '');
  const lettersLast = /^[a-z]/.test(withoutArticle) ? '1' : '0';
  return lettersLast + withoutArticle.replace(/\d+/g, (number) => number.padStart(8, '0'));
}

export function slugInitial(slug: string): string {
  const sortKey = slugSortKey(slug);
  return sortKey.startsWith('1') ? sortKey.charAt(1).toUpperCase() : '#';
}

export function assignSlugs<G extends { title: string; maker?: string }>(
  games: readonly G[],
): (G & { slug: string })[] {
  const taken = new Set<string>();
  return games.map((game) => {
    let slug = slugify(game.title) || 'game';
    if (taken.has(slug) && game.maker) slug += '-' + slugify(game.maker);
    for (let n = 2, base = slug; taken.has(slug); n++) slug = `${base}-${n}`;
    taken.add(slug);
    return { ...game, slug };
  });
}

export function titleFromPath(path: string): string {
  const fileName = path.replace(/^.*\//, '').replace(/\.jar$/i, '');
  const title = fileName
    .replace(/[([]?\d{3}\s?[xX*_]\s?\d{3}[)\]]?.*$/, '')
    .replace(/[_+]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .replace(/[\s([-]+$/, '')
    .trim();
  return title || fileName;
}
