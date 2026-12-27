// The pictures of the games for shared links, as tools/library/cards.py made them; see src/pictures.js.
import fs from 'node:fs';
import { pictures, FOLDER } from '../../pictures.js';
import { games } from '../../list.js';
export const getStaticPaths = () =>
  [...new Set(games.map((g) => g.card))].filter((c) => pictures.has(c)).map((card) => ({ params: { card } }));
export const GET = ({ params }) =>
  new Response(fs.readFileSync(FOLDER + params.card + '.png'), { headers: { 'content-type': 'image/png' } });
