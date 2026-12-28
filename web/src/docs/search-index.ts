import MiniSearch from 'minisearch';
import { isString, listOf, recordOf } from '../shared/guards.ts';
import { fetchSiteJson } from '../shared/site-files.ts';

export interface SearchSection {
  page: string;
  heading: string;
  address: string;
  text: string;
}

const MOST_SHOWN = 20;
const SHORTEST_INEXACT = 4;
const isSectionList = listOf(
  recordOf<SearchSection>({ page: isString, heading: isString, address: isString, text: isString }, {}),
);

export type Search = (words: string) => SearchSection[];

export function createSearch(content: SearchSection[]): Search {
  const index = new MiniSearch<SearchSection>({
    idField: 'address',
    fields: ['heading', 'page', 'text'],
    searchOptions: {
      boost: { heading: 4, page: 3 },
      prefix: true,
      fuzzy: (word) => (word.length < SHORTEST_INEXACT ? false : 0.2),
      combineWith: 'AND',
    },
  });
  index.addAll(content);
  const byAddress = new Map(content.map((section) => [section.address, section]));
  return (words) =>
    index
      .search(words)
      .slice(0, MOST_SHOWN)
      .flatMap(({ id }) => byAddress.get(String(id)) ?? []);
}

export const loadSearch = async (address: string): Promise<Search> =>
  createSearch(await fetchSiteJson(address, isSectionList));
