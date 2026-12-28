import path from 'node:path';
import { rolldown } from 'rolldown';
import type { Plugin } from 'rolldown';
import { inRoot } from '../../tools/lib/paths.ts';
import { createBuiltParts } from './built-parts.ts';

export interface BundleOptions {
  format?: 'esm' | 'iife';
  plugin?: Plugin;
  firstLine?: string;
  platform?: 'browser' | 'node';
}

export const HOST: string = inRoot('web/src/emulator');
export const inSdk = (...parts: string[]): string => inRoot('sdk', ...parts);

export const createOwnFiles = (): Plugin => ({
  ...createBuiltParts(),
  name: 'own-files',
  resolveId(source, importer) {
    if (!importer || !source.startsWith('.')) return null;
    const file = path.resolve(path.dirname(importer), source);
    return path.dirname(file) === `${HOST}/files` ? inSdk('src/files', path.basename(file)) : null;
  },
});

export const packageItself: Plugin = {
  name: 'package-itself',
  resolveId(source, importer) {
    const isIndex = importer && path.resolve(path.dirname(importer), source) === inSdk('src/index.ts');
    return isIndex ? { id: './index.js', external: true } : null;
  },
};

const literalForBundlers = (code: string) => code.replace(/new URL\(`([^`$]+)`,\s*import/g, 'new URL("$1",import');

export async function bundleInto(
  input: string,
  { format = 'esm', plugin, firstLine = '', platform = 'browser' }: BundleOptions,
): Promise<string> {
  const build = await rolldown({
    input,
    platform,
    external: ['react', 'vue', 'svelte'],
    plugins: plugin ? [plugin] : [],
    logLevel: 'warn',
    transform: format === 'iife' ? { define: { 'import.meta': '{"url":""}' } } : {},
  });
  const { output: files } = await build.generate({ format, name: 'JASM', minify: true, codeSplitting: false });
  await build.close();
  const [file] = files;
  if (files.length !== 1) throw new Error(`${input} came out in ${files.length} files`);
  return firstLine + literalForBundlers(file.code);
}
