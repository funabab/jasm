import type { APIRoute } from 'astro';
import { catalogFiles, catalogIndex } from '../../../build/catalog-files.ts';

export const getStaticPaths = () =>
  Object.entries(catalogFiles).map(([file, content]) => ({
    params: { version: catalogIndex.version, file },
    props: { content },
  }));

export const GET: APIRoute = ({ props }) =>
  new Response(JSON.stringify(props.content), { headers: { 'content-type': 'application/json' } });
