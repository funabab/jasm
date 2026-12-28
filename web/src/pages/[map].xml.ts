import type { APIRoute } from 'astro';
import { games } from '../build/catalog-files.ts';
import { docsPages } from '../build/docs-pages.ts';
import { isForSearchEngines } from '../build/game-page.ts';

export const getStaticPaths = () => (import.meta.env.SITE ? [{ params: { map: 'sitemap' } }] : []);

export const GET: APIRoute = ({ site }) => {
  const gamePaths = games.filter(isForSearchEngines).map((game) => `play/${encodeURIComponent(game.slug)}/`);
  const docsPaths = docsPages.map(({ address }) => address);
  const urls = ['', 'play/', ...docsPaths, ...gamePaths].map(
    (path) => new URL(import.meta.env.BASE_URL + path, site).href,
  );
  const sitemap = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls.map((url) => `  <url><loc>${url}</loc></url>`),
    '</urlset>',
    '',
  ].join('\n');
  return new Response(sitemap, { headers: { 'content-type': 'application/xml' } });
};
