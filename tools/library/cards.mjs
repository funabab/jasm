// Draws the pictures of the games for shared links, for cards.py.
//   node cards.mjs list FOLDER     the games whose picture is not in FOLDER, one JSON line each
//   node cards.mjs draw FOLDER     reads {card, title, maker, screen, art} lines; draws FOLDER/CARD.png and answers its name.
//                                  `art` is the game's own picture; without one it is the cover the library paints.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { plain } from '../plain.mjs';
import { card } from '../../web/src/card.ts';
const web = path.join(import.meta.dirname, '../../web');
const [, , what, out] = process.argv;
const read = (f) => JSON.parse(fs.readFileSync(`${web}/catalog/${f}.json`, 'utf8'));
if (what === 'list') {
  const had = new Set(fs.readdirSync(out));
  const popular = new Map(read('showcase').map((s) => [s.sum, s.opening]));
  for (const g of read('archive').games) {
    const { title, maker, screen, turn, sum, still, attrs, adult } = g;
    const name = card(g);
    if (!had.has(name + '.png'))
      console.log(
        JSON.stringify({
          card: name,
          title,
          maker,
          screen,
          turn,
          sum,
          still: adult ? '' : still,
          attrs,
          ...(!adult && popular.get(sum)),
        }),
      );
  }
} else {
  const { chromium } = await import('playwright-core');
  const types = {
    '.js': 'text/javascript',
    '.ts': 'text/javascript',
    '.css': 'text/css',
    '.html': 'text/html',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.woff2': 'font/woff2',
  };
  const lines = readline.createInterface({ input: process.stdin })[Symbol.asyncIterator]();
  await Promise.all(
    Array.from({ length: 2 }, async () => {
      // a browser each: pages of one share a thread
      const b = await chromium.launch({ channel: 'chrome' });
      const p = await b.newPage();
      let art;
      await p.route('http://card.test/**', (r) => {
        const at = new URL(r.request().url()).pathname;
        const f = at === '/' ? import.meta.dirname + '/card.html' : at.startsWith('/art') ? art : web + at;
        try {
          return r.fulfill({ body: plain(f), contentType: types[path.extname(f)] ?? 'text/plain' });
        } catch {
          return r.fulfill({ status: 404, body: '' });
        }
      });
      await p.goto('http://card.test/');
      await p.waitForFunction(() => window.make);
      for (let n = 0; ; n++) {
        const { value, done } = await lines.next();
        if (done) break;
        const g = JSON.parse(value);
        art = g.art;
        try {
          fs.writeFileSync(
            `${out}/${g.card}.png`,
            Buffer.from(await p.evaluate((g) => window.make(g), { ...g, art: art && `/art${n}.png` }), 'base64'),
          );
          console.log(JSON.stringify({ card: g.card }));
        } catch (e) {
          console.log(JSON.stringify({ card: g.card, bad: e.message.slice(0, 200) }));
        }
      }
      await b.close();
    }),
  );
}
