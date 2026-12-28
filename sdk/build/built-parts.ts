import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { inRoot } from '../../tools/lib/paths.ts';
import { buildStyleSheet } from './style-sheet.ts';

export const CORE: string = inRoot('web/bin/jasm.wasm');
const BUILD_ID_LENGTH = 12;

interface BuiltParts {
  name: string;
  load(id: string): string | null;
}

export function createBuiltParts(): BuiltParts {
  let contents: Record<string, string> | undefined;
  const build = () => {
    const buildId = createHash('sha1').update(fs.readFileSync(CORE)).digest('hex').slice(0, BUILD_ID_LENGTH);
    const styleSheet = buildStyleSheet({ minify: true });
    return {
      [inRoot('sdk/src/built/core-build.ts')]: `export const CORE_BUILD = ${JSON.stringify(buildId)};`,
      [inRoot('sdk/src/built/style-sheet.ts')]: `export const STYLE_SHEET = ${JSON.stringify(styleSheet)};`,
    };
  };
  return {
    name: 'built-parts',
    load(id) {
      if (!id.startsWith(inRoot('sdk/src/built/'))) return null;
      contents ??= build();
      return contents[id] ?? null;
    },
  };
}
