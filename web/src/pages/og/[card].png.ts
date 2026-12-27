// The pictures of the games for shared links, as tools/library/cards.py made them; see src/pictures.ts.
import fs from 'node:fs';
import type { APIRoute } from 'astro';
import { pictures, FOLDER } from '../../build/share-pictures.ts';
import { games } from '../../build/catalog-files.ts';
export const getStaticPaths = () =>
  [...new Set(games.map((g) => g.card))].filter((c) => pictures.has(c)).map((card) => ({ params: { card } }));
export const GET: APIRoute = ({ params }) =>
  new Response(fs.readFileSync(FOLDER + params.card + '.png'), { headers: { 'content-type': 'image/png' } });
