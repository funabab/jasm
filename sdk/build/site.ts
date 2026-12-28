import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { bundleInto, createOwnFiles, inSdk } from './bundle.ts';

const FILES = inSdk('dist/files');
const SITE = inSdk('dist-site');
const EMBED = path.join(SITE, 'embed/v1');
const HASH_LENGTH = 12;
const DOCS = 'https://jasm.devfunsho.me/docs/';

if (!fs.existsSync(path.join(FILES, 'jasm.wasm'))) throw new Error('build the package first: node sdk/build/build.ts');
const hash = createHash('sha256');
for (const file of fs.readdirSync(FILES).toSorted()) hash.update(file).update(fs.readFileSync(path.join(FILES, file)));
const folder = `files/${hash.digest('hex').slice(0, HASH_LENGTH)}/`;

fs.rmSync(SITE, { recursive: true, force: true });
fs.mkdirSync(EMBED, { recursive: true });
fs.cpSync(FILES, path.join(EMBED, folder), { recursive: true, filter: (file) => !file.endsWith('.d.ts') });
const plugin = createOwnFiles();
const page = fs.readFileSync(inSdk('embed/index.html'), 'utf8').replace('data-files="FILES"', `data-files="${folder}"`);
fs.writeFileSync(path.join(EMBED, 'index.html'), page);
fs.copyFileSync(inSdk('embed/frame.css'), path.join(EMBED, 'frame.css'));
fs.copyFileSync(inSdk('embed/_headers'), path.join(SITE, '_headers'));
fs.writeFileSync(path.join(SITE, '_redirects'), `/ ${DOCS} 302\n`);
fs.writeFileSync(path.join(EMBED, 'frame.js'), await bundleInto(inSdk('src/embed/frame.ts'), { plugin }));
fs.writeFileSync(
  path.join(EMBED, 'embed.js'),
  await bundleInto(inSdk('src/embed/framed-player-element.ts'), { plugin, format: 'iife' }),
);
for (const file of ['frame.js', 'embed.js'])
  console.log(`${String(fs.statSync(path.join(EMBED, file)).size).padStart(8)}  ${file}`);
