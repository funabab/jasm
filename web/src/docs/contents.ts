export interface Chapter {
  title: string;
  pages: readonly string[];
}

export const FIRST_PAGE = 'index';

export const CHAPTERS: readonly Chapter[] = [
  { title: 'Start', pages: [FIRST_PAGE, 'quick-start', 'installation'] },
  { title: 'Frameworks', pages: ['react', 'vue', 'svelte', 'angular', 'element'] },
  { title: 'Without code', pages: ['iframe', 'command-line'] },
  {
    title: 'Guides',
    pages: [
      'loading-games',
      'saving',
      'styling',
      'controls',
      'own-controls',
      'performance',
      'security',
      'troubleshooting',
    ],
  },
  { title: 'Reference', pages: ['options', 'player', 'events', 'settings', 'storage', 'css', 'errors'] },
];

export const folderOfPage = (name: string): string => (name === FIRST_PAGE ? '' : `${name}/`);
