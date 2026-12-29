import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { inRoot } from '../../tools/lib/paths.ts';
import { CORE } from './built-parts.ts';
import { bundleInto, createOwnFiles, HOST, inSdk, packageItself } from './bundle.ts';
import type { BundleOptions } from './bundle.ts';
import { buildStyleSheet } from './style-sheet.ts';

const DIST = inSdk('dist');
const TYPES = inSdk('dist-types');
const PUBLISHED_TYPES = [
  'index',
  'types',
  'browser-storage',
  'create-player',
  'player-element',
  'element',
  'files/files-folder',
  'player/jasm-error',
];
const FRAMEWORK_TYPES = ['react', 'vue', 'mounted-player', 'option-names'];
const RUNS_IN_NODE = '#!/usr/bin/env node\n';
const RUNS_IN_THE_BROWSER = '"use client";\n';

function write(name: string, content: string | Buffer) {
  const file = path.join(DIST, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

const bundle = async (input: string, output: string, options: BundleOptions) =>
  write(output, await bundleInto(input, options));

const runInstalled = (tool: string, ...args: string[]) =>
  promisify(execFile)(inSdk('node_modules/.bin', tool), args, { cwd: inSdk() }).catch((e: { stdout?: string }) => {
    throw new Error(e.stdout || String(e));
  });

const pointToPackage = (code: string) =>
  code
    .replaceAll(/(['"])\.\.\/([\w/-]+)\.ts(['"])/g, '$1./$2.js$3')
    .replaceAll(/(['"]\.\/[\w-]+)\.ts(['"])/g, '$1.js$2');
const withoutSourceEndings = (types: string) => types.replaceAll(/(['"]\.[\w./-]+)\.ts(['"])/g, '$1.js$2');

async function buildTypes() {
  await runInstalled('tsc', '-p', 'tsconfig.types.json');
  const read = (name: string) => fs.readFileSync(path.join(TYPES, 'sdk/src', name), 'utf8');
  for (const name of PUBLISHED_TYPES) write(`${name}.d.ts`, withoutSourceEndings(read(`${name}.d.ts`)));
  for (const name of FRAMEWORK_TYPES) write(`${name}.d.ts`, pointToPackage(read(`frameworks/${name}.d.ts`)));
  fs.rmSync(TYPES, { recursive: true });
}

function buildSvelte() {
  write('JasmPlayer.svelte', pointToPackage(fs.readFileSync(inSdk('src/frameworks/JasmPlayer.svelte'), 'utf8')));
  write('svelte.js', "export { default as JasmPlayer } from './JasmPlayer.svelte';\n");
  write(
    'svelte.d.ts',
    `import type { Component } from 'svelte';
import type { PlayerOptions } from './index.js';
import type { PlayerListeners } from './mounted-player.js';
export declare const JasmPlayer: Component<PlayerOptions & PlayerListeners & { class?: string; style?: string }>;
`,
  );
}

async function buildAngular() {
  const source = path.join(DIST, 'angular.ts');
  fs.writeFileSync(source, pointToPackage(fs.readFileSync(inSdk('src/frameworks/angular.ts'), 'utf8')));
  try {
    await runInstalled('ngc', '-p', 'tsconfig.angular.json');
  } finally {
    fs.rmSync(source);
  }
}

fs.rmSync(DIST, { recursive: true, force: true });
const plugin = createOwnFiles();
await Promise.all([
  bundle(inSdk('src/index.ts'), 'index.js', { plugin }),
  bundle(inSdk('src/script.ts'), 'jasm.js', { plugin, format: 'iife' }),
  ...['player', 'snapshot', 'letter', 'screen-size'].map((name) =>
    bundle(`${HOST}/workers/${name}-worker.ts`, `files/${name}-worker.js`, { plugin }),
  ),
  bundle(`${HOST}/audio/audio-worklet.js`, 'files/audio-worklet.js', {}),
  bundle(inSdk('src/element.ts'), 'element.js', { plugin: packageItself }),
  bundle(inSdk('src/frameworks/react.ts'), 'react.js', { plugin: packageItself, firstLine: RUNS_IN_THE_BROWSER }),
  ...['vue', 'mounted-player', 'option-names'].map((name) =>
    bundle(inSdk(`src/frameworks/${name}.ts`), `${name}.js`, { plugin: packageItself }),
  ),
  bundle(inSdk('src/command/main.ts'), 'command.js', { platform: 'node', firstLine: RUNS_IN_NODE }),
  bundle(inSdk('src/command/page.ts'), 'command-page.js', { plugin: packageItself }),
  buildTypes(),
]);
fs.cpSync(inSdk('command'), path.join(DIST, 'command'), { recursive: true });
write('command/icon.svg', fs.readFileSync(inRoot('web/public/icon.svg')));
write('files/jasm.wasm', fs.readFileSync(CORE));
write('player.css', buildStyleSheet({ minify: false }));
for (const name of ['LICENSE', 'NOTICE', 'web/public/licenses.txt'])
  write(path.basename(name), fs.readFileSync(inRoot(name)));
buildSvelte();
await buildAngular();
for (const file of fs.readdirSync(DIST, { recursive: true, encoding: 'utf8' }).toSorted()) {
  const { size } = fs.statSync(path.join(DIST, file));
  if (/\.(js|wasm|css)$/.test(file)) console.log(`${String(size).padStart(8)}  ${file}`);
}
