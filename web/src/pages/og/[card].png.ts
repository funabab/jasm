import type { APIRoute } from 'astro';
import { games } from '../../build/catalog-files.ts';
import { readSharePicture, sharePictures } from '../../build/share-pictures.ts';

interface Props {
  name: string;
}

export const getStaticPaths = () => {
  const names = new Set(games.map((game) => game.sharePicture));
  return [...names]
    .filter((name) => sharePictures.has(name))
    .map((name) => ({ params: { card: name }, props: { name } satisfies Props }));
};

export const GET: APIRoute<Props> = ({ props }) =>
  new Response(readSharePicture(props.name), { headers: { 'content-type': 'image/png' } });
