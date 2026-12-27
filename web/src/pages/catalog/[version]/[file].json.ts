// The list of games in parts; see src/list.ts.
import type { APIRoute } from 'astro';
import { files, index } from '../../../build/catalog-files.ts';

export const getStaticPaths = () =>
  Object.entries(files).map(([file, data]) => ({ params: { version: index.version, file }, props: { data } }));
export const GET: APIRoute = ({ props }) =>
  new Response(JSON.stringify(props.data), { headers: { 'content-type': 'application/json' } });
