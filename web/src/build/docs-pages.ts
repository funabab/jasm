import type { MarkdownInstance } from 'astro';
import { CHAPTERS, folderOfPage } from '../docs/contents.ts';
import type { SearchSection } from '../docs/search-index.ts';
import { isString, recordOf } from '../shared/guards.ts';

interface About {
  title: string;
  description: string;
}
export interface DocsPage extends About {
  name: string;
  address: string;
  chapter: string;
  source: MarkdownInstance<Record<string, unknown>>;
}
export interface DocsChapter {
  title: string;
  pages: DocsPage[];
}

const FENCE = /^```/;
const HEADING = /^#{2,3} /;
const LINK = /\[([^\]]+)\]\([^)]+\)/g;
const TAG_LINE = /^<\/?div[^>]*>(<\/div>)?$/gm;
const TAB_NAME = /^(```\w*) tab="([^"]+)"$/gm;

const isAbout = recordOf<About>({ title: isString, description: isString }, {});
const files = import.meta.glob<MarkdownInstance<Record<string, unknown>>>('../docs/pages/*.md', { eager: true });

function readPage(name: string, chapter: string): DocsPage {
  const source = files[`../docs/pages/${name}.md`];
  if (!source || !isAbout(source.frontmatter)) throw new Error(`docs/pages/${name}.md has no title and description`);
  const { title, description } = source.frontmatter;
  return { name, title, description, chapter, source, address: `docs/${folderOfPage(name)}` };
}

export const docsChapters: DocsChapter[] = CHAPTERS.map(({ title, pages }) => ({
  title,
  pages: pages.map((name) => readPage(name, title)),
}));
export const docsPages: DocsPage[] = docsChapters.flatMap(({ pages }) => pages);

const unlisted = Object.keys(files).length - docsPages.length;
if (unlisted) throw new Error(`${unlisted} pages of web/src/docs/pages are not in web/src/docs/contents.ts`);

export function asMarkdown({ title, description, source }: DocsPage): string {
  const text = source
    .rawContent()
    .replaceAll(TAG_LINE, '')
    .replaceAll(TAB_NAME, (_, fence: string, name: string) => `${name}:\n\n${fence}`)
    .replaceAll(/\n{3,}/g, '\n\n')
    .trim();
  return `# ${title}\n\n${description}\n\n${text}\n`;
}

const wordsOf = (line: string) =>
  line
    .replaceAll(LINK, '$1')
    .replaceAll(/^```.*$|<\/?div[^>]*>|^\|[ |-]+\|$/g, '')
    .replaceAll(/\*\*|`|^>/g, '')
    .replaceAll('|', ' ')
    .trim();

function sectionsOf({ title, address, source }: DocsPage): SearchSection[] {
  const headings = source.getHeadings();
  const sections = [{ page: title, heading: '', address, words: [''] }];
  let isInCode = false;
  for (const line of source.rawContent().split('\n')) {
    if (FENCE.test(line)) isInCode = !isInCode;
    if (!isInCode && HEADING.test(line)) {
      const { slug, text } = headings[sections.length - 1] ?? {};
      if (!slug || !text) throw new Error(`${title}: "${line}" has no address`);
      sections.push({ page: title, heading: text, address: `${address}#${slug}`, words: [] });
    } else sections.at(-1)?.words.push(wordsOf(line));
  }
  return sections.map(({ words, ...section }) => ({ ...section, text: words.filter(Boolean).join(' ') }));
}

export const searchSections = (): SearchSection[] =>
  docsPages.flatMap((page) => {
    const [first, ...others] = sectionsOf(page);
    return first ? [{ ...first, text: `${page.description} ${first.text}`.trim() }, ...others] : others;
  });
