// A visitor in a browser of their own, for tests/browser/run.ts: how one is made, what they can do, and an
// Internet Archive that this script plays. It answers every request with Red Route and gives each
// game of the list its fingerprint, so nothing is fetched from the real one.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { chromium, webkit } from 'playwright-core';
import type { BrowserContext, BrowserContextOptions, Page, Route } from 'playwright-core';
import { isRecord } from '../../web/src/shared/guards.ts';
import { errorMessage } from '../../web/src/shared/errors.ts';
import { Args } from '../../tools/lib/args.ts';
import { inside } from './page-helpers.ts';

const args = new Args();
export const shots = args.value('--shots');
const only = args.value('--only')?.split(',');
const not = args.value('--not')?.split(',');
export const site = args.rest[0] ?? 'http://localhost:8123';

/** A file of the repository. */
export const at = (...p: string[]): string => path.join(import.meta.dirname, '../..', ...p);
export const forms = at('.blood/screens.jar');
export const named = at('.blood/letters.jar');
const print = (b: Buffer) => createHash('sha256').update(b).digest().subarray(0, 16).toString('base64url');
export const route = fs.readFileSync(at('web/demo/red-route.jar'));
export const sum = print(route);
// Another file for the copies in other languages: the same game with a byte of comment at the end of its ZIP.
export const copy = Buffer.concat([route, Buffer.from('.')]);
copy.writeUInt16LE(1, route.length - 2);
const copySum = print(copy);
const copies = new Set<unknown>();

// A rented computer has few processors and draws WebGL by hand, seconds to a picture, and nothing else gets its turn meanwhile. There
// the site is played without WebGL, which it has to manage anyway, and the upscalers are left out: they need a graphics chip.
let chrome = await chromium.launch({ channel: 'chrome', headless: true });
const card = await (async () => {
  const p = await chrome.newPage();
  const n = await p.evaluate(() => {
    const g = document.createElement('canvas').getContext('webgl2');
    const x = g?.getExtension('WEBGL_debug_renderer_info');
    return g ? String(g.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : g.RENDERER)) : 'none';
  });
  await p.close();
  return n;
})();
export const drawn = /swiftshader|llvmpipe|software|^none$/i.test(card);
const flat = drawn ? { args: ['--disable-3d-apis'] } : {};
if (drawn) {
  await chrome.close();
  chrome = await chromium.launch({ channel: 'chrome', headless: true, ...flat });
}
const safari = await webkit.launch().catch(() => null); // its engine; without it, some parts are left out
const cores = os.availableParallelism();
export const slow = cores < 6;
/** How long something may take, in milliseconds. */
export const WAIT = slow ? 45000 : 15000;
console.log(`${cores} processors, ${card}`);

export const WIDE = { viewport: { width: 1440, height: 900 } };
export const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };

/** Looks again and again until something is so; for what a page needs a moment to do, which on a small computer is longer. */
export async function soon(so: () => Promise<unknown>): Promise<boolean> {
  for (const end = Date.now() + WAIT; ; await new Promise((r) => setTimeout(r, 100))) {
    try {
      if (await so()) return true;
    } catch (e) {
      if (Date.now() > end) throw e;
    }
    if (Date.now() > end) return false;
  }
}

export const base = new URL(site).pathname.replace(/\/$/, '');
/** Where in the site a page is, with what stands behind the question mark. */
export function query(p: Page): string {
  const u = new URL(p.url());
  return u.pathname.slice(base.length) + u.search;
}

/** How the Archive behaves during a visit, what the page may do without that being a fault, and what was asked. */
interface Ways {
  /** It may throw, ask this site for what is not there, or break the content security policy. */
  mayFail: boolean;
  mayMiss: boolean;
  mayBlock: boolean;
  /** How often the Archive was asked, which parts of the list were, and what was asked of anybody else. */
  archive: number;
  parts: Set<string>;
  elsewhere: string[];
  /** There is no connection. */
  gone: boolean;
  /** The Archive answers when this is done. */
  held: Promise<unknown> | null;
  /** It answers this instead of a game, or another file. */
  sick: { status?: number; body?: string | Buffer } | null;
  false: Buffer | null;
  /** The address of a game that is to be for adults, and of one that is to be another file. */
  adult: string | null;
  other: string | null;
}

/** What a visitor does over and over. */
const acts = (page: Page, name: string) => {
  // As a function, never as text: the policy of the site lets nothing evaluate text.
  type Inside<A> = Parameters<typeof page.waitForFunction<unknown, A>>[0];
  function until(f: () => unknown): Promise<boolean>;
  function until<A>(f: Inside<A>, a: A): Promise<boolean>;
  function until<A>(...all: [() => unknown] | [Inside<A>, A]): Promise<boolean> {
    return (all.length === 1 ? page.waitForFunction(all[0]) : page.waitForFunction<unknown, A>(all[0], all[1])).then(
      () => true,
      () => false,
    );
  }
  // The bar goes after two seconds and comes back for a pointer near the top.
  // One click may take longer than that on a busy computer; while something in it has the focus, the bar stays.
  const bar = async (what: string) => {
    for (let i = 0; i < 20; i++) {
      await page.mouse.move(700, 20 + (i % 2));
      const has = await page.evaluate((q) => {
        const e = el(q);
        e.focus({ focusVisible: false });
        return document.activeElement === e;
      }, what);
      if (has) break;
    }
    await page.click(what);
  };
  const leave = () => bar('#leave');
  return {
    /** Whether `f`, which runs in the page, comes true. `a` is handed to it as JSON. */
    until,
    /** Presses something in the bar over the game. */
    bar,
    leave,
    /** Leaves the game and waits until its place is kept. */
    left: async () => {
      await leave();
      await until(() => el('#play').hidden);
    },
    /** What an element says, without the space around it. */
    says: async (q: string) => ((await page.textContent(q)) ?? '').trim(),
    shot: async (n: string) => {
      if (shots) await page.screenshot({ path: `${shots}/${name}-${n}.png` });
    },
    /** Says yes to the screen size, the step after "Open file"; answers what stood there. */
    sized: async () => {
      await page.waitForSelector('#ask .fit-size', { timeout: WAIT + 5000 });
      const t = (await page.textContent('#ask .fit')) ?? '';
      await page.click('#ask .key.lit');
      await page.waitForSelector('#ask', { state: 'hidden' });
      return t;
    },
    /** The dialog that asks: waits for it, answers yes, and says what it asked. */
    yes: async () => {
      await page.waitForSelector('#ask[open]');
      const t = (await page.textContent('#ask h2')) ?? '';
      await page.click('#ask button:last-of-type');
      await page.waitForFunction(
        (was) =>
          !el('#ask', HTMLDialogElement).open ||
          document.querySelector('#ask h2')?.textContent !== was ||
          document.querySelector('#ask .fit') !== null,
        t,
      );
      return t;
    },
    /** Whether the line of the search that is chosen is to be seen: below the field, which stays at the top, and above the end of the window. */
    chosen: () =>
      page.evaluate(() => {
        const r = el('#hits [aria-selected=true]').getBoundingClientRect();
        return r.top >= el('.find header').getBoundingClientRect().bottom - 0.5 && r.bottom <= innerHeight + 0.5;
      }),
    playing: () => until(() => document.querySelector('#play.shown #wait.gone')),
  };
};
export type Visitor = Page & Ways & ReturnType<typeof acts>;
export type Ok = (what: string, yes: unknown) => void;

/** Gives the games of an answer the fingerprint of Red Route, or that of the copy. */
function pose(games: unknown, p: Ways): void {
  const be = (e: Record<string, unknown>, other: boolean) => {
    Object.assign(e, other ? { size: copy.length, sum: copySum } : { size: route.length, sum });
    if (other) copies.add(e.file);
  };
  if (!Array.isArray(games)) return;
  for (const g of games) {
    if (!isRecord(g)) continue;
    be(g, g.slug === p.other);
    if (g.slug === p.adult) g.adult = true;
    if (isRecord(g.in)) for (const e of Object.values(g.in)) if (isRecord(e)) be(e, true);
  }
}

interface How extends BrowserContextOptions {
  /** With a profile on the disk. Storage there behaves in other ways than in a passing one: large values come from the disk. */
  disk?: boolean;
  /** In Safari's engine. */
  apple?: boolean;
}
export interface Part {
  name: string;
  how: How;
  f: (p: Visitor, ok: Ok, c: BrowserContext) => Promise<void>;
}
/** One part of the check, in a browser of its own. */
export const part = (name: string, how: How, f: Part['f']): Part => ({ name, how, f });

let good = 0;
let bad = 0;
async function run({ name, how, f }: Part): Promise<void> {
  const { disk, apple, ...rest } = how;
  const engine = apple ? safari : chrome;
  if (!engine) {
    console.log('left out', name + ': no WebKit (npx playwright-core install webkit)');
    return;
  }
  const dir = disk ? fs.mkdtempSync(path.join(os.tmpdir(), 'jasm-')) : null;
  const c = dir
    ? await chromium.launchPersistentContext(dir, { channel: 'chrome', headless: true, ...flat, ...rest })
    : await engine.newContext(rest);
  const page = await c.newPage();
  c.setDefaultTimeout(WAIT);
  await c.addInitScript(inside);
  // A controller plugged into this computer takes no part; the parts that need one bring their own.
  await c.addInitScript(() => playPads(() => []));
  const ok: Ok = (what, yes) => {
    if (yes) good++;
    else bad++;
    console.log(yes ? 'ok  ' : 'FAIL', `${name}: ${what}`);
  };
  const ways: Ways = {
    mayFail: false,
    mayMiss: false,
    // For a picture WebKit is given a stylesheet by Playwright, which the site rightly refuses.
    mayBlock: !!(apple && shots),
    archive: 0,
    parts: new Set(),
    elsewhere: [],
    gone: false,
    held: null,
    sick: null,
    false: null,
    adult: null,
    other: null,
  };
  const p: Visitor = Object.assign(page, ways, acts(page, name));
  const said: string[] = [];
  p.on('pageerror', (e) => {
    if (!p.mayFail) said.push(`${e.message} ${/[\w.-]+\.js:\d+:\d+/.exec(e.stack ?? '')?.[0] ?? ''}`);
  });
  p.on('response', (r) => {
    if (r.status() >= 400 && r.url().startsWith(site) && !p.mayMiss) said.push(`${r.status()} ${r.url()}`);
  });
  p.on('console', (m) => {
    if (/Content Security Policy/.test(m.text()) && !p.mayBlock) said.push(m.text());
  });
  // Nothing is ever asked of anybody else.
  await c.route(
    (u) => /^http/.test(u.protocol) && u.origin !== new URL(site).origin && u.hostname !== 'archive.org',
    (r) => {
      p.elsewhere.push(r.request().url());
      return r.abort();
    },
  );
  const lists = async (r: Route) => {
    const a = await r.fetch();
    const d: unknown = await a.json();
    p.parts.add(r.request().url());
    pose(d, p);
    return r.fulfill({ response: a, json: d });
  };
  await c.route(/\/(catalog\/\w+\/\d+|showcase\.[\w-]+)\.json$/, (r) =>
    p.gone ? r.abort('internetdisconnected') : lists(r).catch(() => {}),
  ); // a page may close while it asks
  await c.route('https://archive.org/**', async (r) => {
    const headers = { 'access-control-allow-origin': '*' };
    p.archive++;
    if (p.gone) return r.abort('internetdisconnected');
    await new Promise((go) => setTimeout(go, 100));
    await p.held;
    if (p.sick) return r.fulfill({ headers, contentType: 'text/html', ...p.sick });
    return r.fulfill({ headers, body: p.false ?? (copies.has(r.request().url()) ? copy : route) });
  });
  try {
    await f(p, ok, c);
  } catch (e) {
    const what = errorMessage(e);
    // The line of the part it stopped at, not that of the act it was busy with.
    const lines = (e instanceof Error ? (e.stack ?? '') : '').split('\n').filter((l) => !/visit\.ts/.test(l));
    ok(
      [
        what.split('\n')[0],
        /waiting for .*/.exec(what)?.[0],
        /app\/\w+\.ts:\d+/.exec(lines.join('\n'))?.[0],
        /<[^>]*> (from .*)?intercepts pointer events/.exec(what)?.[0],
      ]
        .filter(Boolean)
        .join(', '),
      false,
    );
    await p.shot('fault');
  }
  ok(
    'nothing was asked of anybody else' + (p.elsewhere.length ? ': ' + p.elsewhere.join(' ') : ''),
    !p.elsewhere.length,
  );
  ok('no errors on the page' + (said.length ? ': ' + [...new Set(said)].join('; ').slice(0, 300) : ''), !said.length);
  await c.close();
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
}

/** Six parts side by side, four when the computer is busy with something else. With more, games and timers fall behind and checks fail for that alone. */
const HANDS = slow ? 2 : (os.loadavg()[0] ?? 0) > cores ? 4 : 6;

/** Goes through the parts that were asked for, in their order, and answers how many checks failed. */
export async function go(all: readonly Part[]): Promise<number> {
  const names = new Set(all.map((p) => p.name));
  for (const n of [...(only ?? []), ...(not ?? [])]) if (!names.has(n)) throw new Error(`there is no part "${n}"`);
  const rest = all.filter(({ name }) => {
    if ((only && !only.includes(name)) || not?.includes(name)) return false;
    if (!drawn || !/^upscalers/.test(name)) return true;
    console.log('left out', name + ': no graphics chip here');
    return false;
  });
  const took: [string, number][] = [];
  await Promise.all(
    Array.from({ length: HANDS }, async () => {
      for (let p = rest.shift(); p; p = rest.shift()) {
        const from = performance.now();
        await run(p);
        took.push([p.name, Math.round((performance.now() - from) / 1000)]);
      }
    }),
  );
  await chrome.close();
  await safari?.close();
  took.sort((a, b) => b[1] - a[1]);
  console.log('seconds:', took.map(([n, s]) => `${n} ${s}`).join(', '));
  console.log(`${good} passed, ${bad} failed`);
  return bad;
}
