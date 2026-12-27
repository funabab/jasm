// Draws the pictures of the games for shared links, for cards.py.
//   node cards.ts list FOLDER     the games whose picture is not in FOLDER, one JSON line each
//   node cards.ts draw FOLDER     reads {card, title, maker, screen, art} lines; draws FOLDER/CARD.png and answers its name.
//                                  `art` is the game's own picture; without one it is the cover the library paints.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { plain } from '../lib/strip-types.ts';
import { card } from '../../web/src/build/share-picture-name.ts';
import { isText, recordOf } from '../../web/src/shared/guards.ts';
import { textOf } from '../../web/src/shared/errors.ts';
import { isTurn } from '../../web/src/emulator/games/game.ts';
import type { Facts } from '../../web/src/player/library/covers.ts';
import { must } from '../lib/args.ts';
import { readList, readShowcase } from './list.ts';
/** A picture to draw. */
interface Job extends Facts {
  card: string;
  title: string;
  art?: string;
}
const isJob = recordOf<Job>(
  { card: isText, title: isText },
  { maker: isText, screen: isText, turn: isTurn, art: isText },
);
declare global {
  /** What card.html has for this script: draws a card and answers its PNG in base64. */
  var make: (g: Job) => Promise<string>;
}
const web = path.join(import.meta.dirname, '../../web');
const [, , what, folder] = process.argv;
const out = must(folder, 'FOLDER');
if (what === 'list') {
  const had = new Set(fs.readdirSync(out));
  const popular = new Map(readShowcase().map((s) => [s.sum, s.opening]));
  for (const g of readList().games) {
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
          ...(!adult && sum && popular.get(sum)),
        }),
      );
  }
} else {
  const { chromium } = await import('playwright-core');
  const types: Record<string, string> = {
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
      let art: string | undefined;
      await p.route('http://card.test/**', (r) => {
        const at = new URL(r.request().url()).pathname;
        const f = at === '/' ? import.meta.dirname + '/card.html' : at.startsWith('/art') ? (art ?? '') : web + at;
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
        const g: unknown = JSON.parse(value);
        if (!isJob(g)) throw new Error(`this is no picture to draw: ${value}`);
        art = g.art;
        try {
          fs.writeFileSync(
            `${out}/${g.card}.png`,
            Buffer.from(await p.evaluate((g) => window.make(g), { ...g, art: art && `/art${n}.png` }), 'base64'),
          );
          console.log(JSON.stringify({ card: g.card }));
        } catch (e) {
          console.log(JSON.stringify({ card: g.card, bad: textOf(e).slice(0, 200) }));
        }
      }
      await b.close();
    }),
  );
}
