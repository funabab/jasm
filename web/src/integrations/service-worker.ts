import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AstroIntegration } from 'astro';

const LIBRARY_PAGE = 'play/index.html';
const INSTALLATION_FILES = ['icon.svg', 'app.webmanifest'];
const CATALOG_NAMES_FILE = /^catalog\/\w+\/names\.json$/;
const FILE_NAME = /[\w.-]+\.\w+/g;

function listFiles(folder: string): string[] {
  return fs
    .readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .map((file) => file.split(path.sep).join('/'))
    .filter((file) => fs.statSync(path.join(folder, file)).isFile());
}

function findFilesUsedByLibrary(folder: string, files: string[]): { used: string[]; contentHash: string } {
  const assetsByName = new Map(
    files.filter((file) => file.startsWith('_astro/')).map((file) => [path.posix.basename(file), file]),
  );
  const used = new Set([LIBRARY_PAGE]);
  const hash = createHash('sha256');
  for (const file of used) {
    const content = fs.readFileSync(path.join(folder, file));
    hash.update(file).update(content);
    if (!/\.(html|js|css)$/.test(file)) continue;
    for (const [name] of content.toString().matchAll(FILE_NAME)) {
      const asset = assetsByName.get(name);
      if (asset) used.add(asset);
    }
  }
  for (const file of files.filter((name) => CATALOG_NAMES_FILE.test(name))) {
    used.add(file);
    hash.update(file);
  }
  return { used: [...used], contentHash: hash.digest('hex') };
}

function fillIn(template: string, placeholder: string, value: string): string {
  if (!template.includes(placeholder)) throw new Error(`service-worker.js has no ${placeholder}`);
  return template.replace(placeholder, value);
}

export default (): AstroIntegration => ({
  name: 'offline',
  hooks: {
    'astro:build:done'({ dir, logger }) {
      const folder = fileURLToPath(dir);
      const { used, contentHash } = findFilesUsedByLibrary(folder, listFiles(folder));
      const urls = [...used.map((file) => file.replace(/index\.html$/, '')), ...INSTALLATION_FILES];
      const template = fs.readFileSync(new URL('../service-worker/service-worker.js', import.meta.url), 'utf8');
      const withVersion = fillIn(template, '__VERSION__', contentHash.slice(0, 12));
      fs.writeFileSync(path.join(folder, 'sw.js'), fillIn(withVersion, "['__FILES__']", JSON.stringify(urls)));
      const bytes = used.reduce((sum, file) => sum + fs.statSync(path.join(folder, file)).size, 0);
      logger.info(`${urls.length} files for playing without a connection, ${Math.round(bytes / 1024)} KB`);
    },
  },
});
