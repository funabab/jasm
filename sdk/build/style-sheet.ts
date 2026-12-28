import fs from 'node:fs';
import { transform } from 'lightningcss';
import type { Selector, SelectorComponent } from 'lightningcss';
import { inRoot } from '../../tools/lib/paths.ts';

const PIXELS_PER_REM = 16;
const WEIGHT_ABOVE_PLAIN_ELEMENTS: SelectorComponent = {
  type: 'pseudo-class',
  kind: 'not',
  selectors: [
    [
      { type: 'type', name: 'x' },
      { type: 'combinator', value: 'descendant' },
      { type: 'type', name: 'y' },
      { type: 'combinator', value: 'descendant' },
      { type: 'type', name: 'z' },
    ],
  ],
};

function weighAsThreeElements(selector: Selector): Selector {
  const pseudoElementAt = selector.findIndex(({ type }) => type === 'pseudo-element');
  const end = pseudoElementAt < 0 ? selector.length : pseudoElementAt;
  const element = selector.slice(0, end);
  if (element.at(-1)?.type === 'combinator') element.push({ type: 'universal' });
  return [
    { type: 'pseudo-class', kind: 'where', selectors: [element] },
    WEIGHT_ABOVE_PLAIN_ELEMENTS,
    ...selector.slice(end),
  ];
}

const inPixels = (css: string) =>
  css.replace(/(\d*\.?\d+)rem\b/g, (_, rems: string) => `${Number(rems) * PIXELS_PER_REM}px`);

function readStyles(): string {
  const read = (file: string) => fs.readFileSync(inRoot(file), 'utf8');
  const phoneScreens = inPixels(read('web/src/emulator/player/phone-screens.css'));
  const keyframes = /@keyframes ps-ticker \{[\s\S]*?\n\}\n/;
  return [
    read('sdk/src/player/player.css'),
    keyframes.exec(phoneScreens)?.[0] ?? '',
    `.jasm {\n${phoneScreens.replace(keyframes, '')}\n}\n`,
    read('sdk/src/player/letters.css'),
  ].join('\n');
}

export function buildStyleSheet({ minify }: { minify: boolean }): string {
  const flattened = transform({
    filename: 'player.css',
    code: Buffer.from(readStyles()),
    targets: { chrome: 105 << 16, safari: 16 << 16, firefox: 110 << 16 },
  });
  const { code } = transform({
    filename: 'player.css',
    code: flattened.code,
    minify,
    visitor: { Selector: weighAsThreeElements },
  });
  return code.toString();
}
