// Writes the service worker once the site is built: the names of the files it has to keep are
// known only then. What the player needs is found by following names from its page: a file is
// needed when a needed file names it. So the landing page's pictures stay out by themselves.
// A large one, which an upscaler model may be, is not fetched with the rest: it is kept once the
// player has asked for it.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const LARGE = 1e6;

export default () => ({
  name: 'offline',
  hooks: {
    'astro:build:done'({ dir, logger }) {
      const top = fileURLToPath(dir), all = fs.readdirSync(top, { recursive: true }).map((f) => f.split(path.sep).join('/')).filter((f) => fs.statSync(path.join(top, f)).isFile());
      const named = new Map(all.filter((f) => f.startsWith('_astro/')).map((f) => [path.posix.basename(f), f]));
      const need = new Set(['play/index.html']), print = createHash('sha256');
      for (const f of need) {
        const b = fs.readFileSync(path.join(top, f)); print.update(f).update(b);
        if (/\.(html|js|css)$/.test(f)) for (const m of b.toString().matchAll(/[\w.-]+\.\w+/g)) if (named.has(m[0])) need.add(named.get(m[0]));
      }
      const weigh = (f) => fs.statSync(path.join(top, f)).size, large = [...need].filter((f) => f.startsWith('_astro/') && weigh(f) > LARGE);
      for (const f of large) need.delete(f);
      const files = [...need].map((f) => f.replace(/index\.html$/, ''));
      for (const f of ['icon.svg', 'app.webmanifest']) files.push(f);
      const code = fs.readFileSync(new URL('./sw.js', import.meta.url), 'utf8').replace('VERSION', print.digest('hex').slice(0, 12)).replace('[/* FILES */]', JSON.stringify(files)).replace('[/* LARGE */]', JSON.stringify(large));
      fs.writeFileSync(path.join(top, 'sw.js'), code);
      logger.info(`${files.length} files for playing without a connection, ${Math.round([...need].reduce((n, f) => n + weigh(f), 0) / 1024)} KB${large.length ? `; ${large.length} kept once used, ${Math.round(large.reduce((n, f) => n + weigh(f), 0) / 1024)} KB` : ''}`);
    },
  },
});
