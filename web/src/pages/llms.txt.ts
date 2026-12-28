import type { APIRoute } from 'astro';
import { docsChapters } from '../build/docs-pages.ts';

export const GET: APIRoute = ({ site }) => {
  const addressOf = (name: string) => {
    const path = `${import.meta.env.BASE_URL}docs/${name}.md`;
    return site ? new URL(path, site).href : path;
  };
  const chapters = docsChapters.map(({ title, pages }) => {
    const links = pages.map((page) => `- [${page.title}](${addressOf(page.name)}): ${page.description}`);
    return `## ${title}\n\n${links.join('\n')}\n`;
  });
  const text = [
    '# JASM Player\n',
    '> Runs Java phone games (J2ME) on a web page: an npm package, a script, an element, an iframe and a command.\n',
    ...chapters,
  ].join('\n');
  return new Response(text, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
};
