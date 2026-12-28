export interface Look {
  name: string;
  page: Partial<CSSStyleDeclaration>;
  css: string;
}

export const LOOKS: readonly Look[] = [
  {
    name: 'Nothing',
    page: { background: '#ffffff', color: '#1d1f23', fontFamily: 'system-ui, sans-serif' },
    css: `/* The player takes the font
   and the text colour of the page.
   Write here and see it change. */

.jasm {
}
`,
  },
  {
    name: 'Toy shop',
    page: { background: '#ffe9a8', color: '#4a2560', fontFamily: 'ui-rounded, system-ui, sans-serif' },
    css: `.jasm {
  --jasm-radius: 20px;
  font-weight: 600;
}
.jasm-screen {
  border: 5px solid #4a2560;
}
.jasm-bar button {
  background: #ff9fc8;
  border: 3px solid #4a2560;
}
`,
  },
  {
    name: 'Newspaper',
    page: { background: '#f5f3ee', color: '#191919', fontFamily: 'Georgia, serif' },
    css: `.jasm {
  --jasm-radius: 0;
}
.jasm-bar {
  border-block: 1px solid;
  padding: 3px 0;
}
.jasm-picture {
  filter: grayscale(1);
}
`,
  },
  {
    name: 'Terminal',
    page: { background: '#04140a', color: '#58f08d', fontFamily: 'ui-monospace, Menlo, monospace' },
    css: `.jasm {
  --jasm-radius: 0;
  --jasm-key: none;
  --jasm-space: 12px;
}
.jasm-screen {
  outline: 1px solid;
  outline-offset: 5px;
}
.jasm-bar button {
  border: 1px solid;
}
`,
  },
];
