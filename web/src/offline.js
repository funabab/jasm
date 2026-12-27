// Writes the service worker once the site is built: the names of the files it has to keep are
// known only then. What the player needs is found by following names from its page: a file is
// needed when a needed file names it. So the landing page's pictures stay out by themselves.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export default () => ({
  name: 'offline',
  hooks: {
    'astro:build:done'({ dir, logger }) {
      const top = fileURLToPath(dir);
      const all = fs
        .readdirSync(top, { recursive: true })
        .map((f) => f.split(path.sep).join('/'))
        .filter((f) => fs.statSync(path.join(top, f)).isFile());
      const named = new Map(all.filter((f) => f.startsWith('_astro/')).map((f) => [path.posix.basename(f), f]));
      const need = new Set(['play/index.html']);
      const print = createHash('sha256');
      for (const f of need) {
        const b = fs.readFileSync(path.join(top, f));
        print.update(f).update(b);
        if (/\.(html|js|css)$/.test(f))
          for (const m of b.toString().matchAll(/[\w.-]+\.\w+/g)) if (named.has(m[0])) need.add(named.get(m[0]));
      }
      // The names of all games, so that the search works too. The pages of the list are kept as they are fetched (sw.js).
      for (const f of all)
        if (/^catalog\/\w+\/names\.json$/.test(f)) {
          need.add(f);
          print.update(f);
        }
      const weigh = (f) => fs.statSync(path.join(top, f)).size;
      const files = [...need].map((f) => f.replace(/index\.html$/, ''));
      for (const f of ['icon.svg', 'app.webmanifest']) files.push(f);
      const code = fs
        .readFileSync(new URL('./sw.js', import.meta.url), 'utf8')
        .replace('VERSION', print.digest('hex').slice(0, 12))
        .replace('[/* FILES */]', JSON.stringify(files));
      fs.writeFileSync(path.join(top, 'sw.js'), code);
      logger.info(
        `${files.length} files for playing without a connection, ${Math.round([...need].reduce((n, f) => n + weigh(f), 0) / 1024)} KB`,
      );
    },
  },
});
