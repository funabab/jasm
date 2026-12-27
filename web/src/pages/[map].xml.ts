// The sitemap, once the site's address is known (SITE_URL): the two pages and every game that is to be listed.
import type { APIRoute } from 'astro';
import { games } from '../build/catalog-files.ts';
import { listed } from '../build/game-page.ts';
export const getStaticPaths = () => (import.meta.env.SITE ? [{ params: { map: 'sitemap' } }] : []);
export const GET: APIRoute = ({ site }) => {
  const at = (p: string) => new URL(import.meta.env.BASE_URL + p, site).href;
  const all = ['', 'play/', ...games.filter(listed).map((g) => `play/${encodeURIComponent(g.slug)}/`)];
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${all.map((p) => `  <url><loc>${at(p)}</loc></url>\n`).join('')}</urlset>\n`,
    { headers: { 'content-type': 'application/xml' } },
  );
};
