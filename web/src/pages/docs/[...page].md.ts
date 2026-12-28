import type { APIRoute, GetStaticPaths } from 'astro';
import { asMarkdown, docsPages } from '../../build/docs-pages.ts';

export const getStaticPaths = (() =>
  docsPages.map(({ name }) => ({ params: { page: name } }))) satisfies GetStaticPaths;

export const GET: APIRoute = ({ params }) => {
  const page = docsPages.find(({ name }) => name === params.page);
  if (!page) throw new Error(`there is no page ${params.page}`);
  return new Response(asMarkdown(page), { headers: { 'content-type': 'text/markdown; charset=utf-8' } });
};
