// Checks the built site in Chrome: the landing page, the library, the game view, links old and new,
// files of one's own, the phone's own screens, play without a connection, and that games come from
// nowhere but the list. The Internet Archive is played by this script, which answers every request
// with Red Route and gives each game of the list its fingerprint, so nothing is fetched from it.
// usage: python3 tools/selftest.py --screens .blood/screens.jar; python3 tools/selftest.py --letters .blood/letters.jar
//        npm --prefix web run build && node tools/serve.mjs 8123 &   node tools/app.mjs [http://localhost:8123] [--shots DIR] [--only NAME,NAME] [--not NAME,NAME]
// Needs playwright-core (npm install in the folder of the repository) and Chrome.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { chromium, webkit } from 'playwright-core';
const args = process.argv.slice(2);
const option = (n) => (args.includes(n) ? args.splice(args.indexOf(n), 2)[1] : null);
const shots = option('--shots');
const only = option('--only')?.split(',');
const not = option('--not')?.split(',');
const site = args[0] ?? 'http://localhost:8123';
const top = path.join(import.meta.dirname, '..');
const route = fs.readFileSync(top + '/web/demo/red-route.jar');
const forms = top + '/.blood/screens.jar';
const named = top + '/.blood/letters.jar';
const sum = createHash('sha256').update(route).digest().subarray(0, 16).toString('base64url');
// Another file for the copies in other languages: the same game with a byte of comment at the end of its ZIP.
const copy = Buffer.concat([route, Buffer.from('.')]);
copy.writeUInt16LE(1, route.length - 2);
const copySum = createHash('sha256').update(copy).digest().subarray(0, 16).toString('base64url');
const copies = new Set();
// A rented computer has few processors and draws WebGL by hand, seconds to a picture, and nothing else gets its turn meanwhile. There
// the site is played without WebGL, which it has to manage anyway, and the upscalers are left out: they need a graphics chip.
let b = await chromium.launch({ channel: 'chrome', headless: true });
const card = await (async () => {
  const p = await b.newPage();
  const n = await p.evaluate(() => {
    const g = document.createElement('canvas').getContext('webgl2');
    const x = g?.getExtension('WEBGL_debug_renderer_info');
    return g ? g.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : g.RENDERER) : 'none';
  });
  await p.close();
  return n;
})();
const drawn = /swiftshader|llvmpipe|software|^none$/i.test(card);
if (drawn) {
  await b.close();
  b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--disable-3d-apis'] });
}
const cores = os.availableParallelism();
const slow = cores < 6;
const WAIT = slow ? 45000 : 15000;
/** Looks again and again until something is so; for what a page needs a moment to do, which on a small computer is longer. */
const soon = async (so) => {
  for (const end = Date.now() + WAIT; ; await new Promise((r) => setTimeout(r, 100))) {
    try {
      if (await so()) return true;
    } catch (e) {
      if (Date.now() > end) throw e;
    }
    if (Date.now() > end) return false;
  }
};
console.log(`${cores} processors, ${card}`);
const safari = await webkit.launch().catch(() => null); // its engine; without it, one part is left out
let good = 0;
let bad = 0;
const WIDE = { viewport: { width: 1440, height: 900 } };
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };

/** One part of the check, in a browser of its own; six run side by side, four when the computer is busy with something else. With more, games and timers fall behind and checks fail for that alone. */
const took = [];
let free = slow ? 2 : os.loadavg()[0] > cores ? 4 : 6;
const line = [];
async function part(name, how, f) {
  if ((only && !only.includes(name)) || not?.includes(name)) return;
  if (drawn && /^upscalers/.test(name)) {
    console.log('left out', name + ': no graphics chip here');
    return;
  }
  if (free) free--;
  else await new Promise((go) => line.push(go));
  const from = performance.now();
  try {
    await run(name, how, f);
  } finally {
    took.push([name, Math.round((performance.now() - from) / 1000)]);
    if (line.length) line.shift()();
    else free++;
  }
}
async function run(name, how, f) {
  // Storage in a browser's own profile behaves in other ways than in a passing one: large values come from the disk.
  const { disk, apple, ...rest } = how;
  if (apple && !safari) {
    console.log('left out', name + ': no WebKit (npx playwright-core install webkit)');
    return;
  }
  const dir = disk && fs.mkdtempSync(path.join(os.tmpdir(), 'jasm-'));
  const c = disk
    ? await chromium.launchPersistentContext(dir, {
        channel: 'chrome',
        headless: true,
        ...(drawn && { args: ['--disable-3d-apis'] }),
        ...rest,
      })
    : await (apple ? safari : b).newContext(rest);
  const p = await c.newPage();
  const said = [];
  c.setDefaultTimeout(WAIT);
  // A controller plugged into this computer takes no part; the parts that need one bring their own.
  await c.addInitScript(() => {
    navigator.getGamepads = () => [];
  });
  const ok = (what, v) => {
    v ? good++ : bad++;
    console.log(v ? 'ok  ' : 'FAIL', `${name}: ${what}`);
  };
  p.on('pageerror', (e) => p.mayFail || said.push(`${e.message} ${/[\w.-]+\.js:\d+:\d+/.exec(e.stack)?.[0] ?? ''}`));
  p.on('response', (r) => {
    if (r.status() >= 400 && r.url().startsWith(site) && !p.mayMiss) said.push(`${r.status()} ${r.url()}`);
  });
  p.on('console', (m) => {
    if (/Content Security Policy/.test(m.text()) && !p.mayBlock) said.push(m.text());
  });
  // Nothing is ever asked of anybody else.
  p.elsewhere = [];
  await c.route(
    (u) => /^http/.test(u.protocol) && u.origin !== new URL(site).origin && u.hostname !== 'archive.org',
    (r) => {
      p.elsewhere.push(r.request().url());
      return r.abort();
    },
  );
  p.archive = 0;
  p.parts = new Set();
  const lists = async (r) => {
    const a = await r.fetch();
    const d = await a.json();
    p.parts.add(r.request().url());
    for (const g of d) {
      Object.assign(g, { size: route.length, sum }, p.adult && g.slug === p.adult && { adult: true });
      if (p.other && g.slug === p.other) {
        Object.assign(g, { size: copy.length, sum: copySum });
        copies.add(g.file);
      }
      for (const e of Object.values(g.in ?? {})) {
        Object.assign(e, { size: copy.length, sum: copySum });
        copies.add(e.file);
      }
    }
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
  // For a picture WebKit is given a stylesheet by Playwright, which the site rightly refuses.
  p.shot = (n) => shots && ((p.mayBlock ||= !!apple), p).screenshot({ path: `${shots}/${name}-${n}.png` });
  p.until = (g, a) =>
    p.waitForFunction(g, a).then(
      () => true,
      () => false,
    );
  // The bar goes after two seconds and comes back for a pointer near the top.
  // One click may take longer than that on a busy computer; while something in it has the focus, the bar stays.
  p.bar = async (what) => {
    for (let i = 0; i < 20; i++) {
      await p.mouse.move(700, 20 + (i % 2));
      if (
        await p.evaluate((q) => {
          const e = document.querySelector(q);
          e.focus({ focusVisible: false });
          return document.activeElement === e;
        }, what)
      )
        break;
    }
    await p.click(what);
  };
  p.leave = () => p.bar('#leave');
  p.left = async () => {
    await p.leave();
    await p.until(() => document.querySelector('#play').hidden);
  }; // gone, and the place kept
  // The dialog that asks: waits for it, answers yes, and says what it asked.
  p.sized = async () => {
    await p.waitForSelector('#ask .fit-size', { timeout: WAIT + 5000 });
    const t = await p.textContent('#ask .fit');
    await p.click('#ask .key.lit');
    await p.waitForSelector('#ask', { state: 'hidden' });
    return t;
  }; // the step after "Open file"
  p.yes = async () => {
    await p.waitForSelector('#ask[open]');
    const t = await p.textContent('#ask h2');
    await p.click('#ask button:last-of-type');
    await p.waitForFunction(
      (t) =>
        !document.querySelector('#ask').open ||
        document.querySelector('#ask h2').textContent !== t ||
        document.querySelector('#ask .fit'),
      t,
    );
    return t;
  };
  // Whether the line of the search that is chosen is to be seen: below the field, which stays at the top, and above the end of the window.
  p.chosen = () =>
    p.evaluate(() => {
      const r = document.querySelector('#hits [aria-selected=true]').getBoundingClientRect();
      return (
        r.top >= document.querySelector('.find header').getBoundingClientRect().bottom - 0.5 &&
        r.bottom <= innerHeight + 0.5
      );
    });
  p.playing = () => p.until(() => document.querySelector('#play.shown #wait.gone'));
  try {
    await f(p, ok, c);
  } catch (e) {
    ok(
      [
        e.message.split('\n')[0],
        /waiting for .*/.exec(e.message)?.[0],
        /app\.mjs:\d+/.exec(
          e.stack
            .split('\n')
            .filter((l) => !/at (p|c)\./.test(l))
            .join('\n'),
        )?.[0],
        /<[^>]*> (from .*)?intercepts pointer events/.exec(e.message)?.[0],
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
const base = new URL(site).pathname.replace(/\/$/, '');
const query = (p) => {
  const u = new URL(p.url());
  return u.pathname.slice(base.length) + u.search;
};

await Promise.all([
  part('landing', WIDE, async (p, ok) => {
    await p.goto(site);
    await p.shot('top');
    await p.locator('#play').scrollIntoViewIfNeeded();
    ok('a game plays by itself', await p.until(() => document.querySelector('#play').dataset.state === 'playing'));
    await p.shot('game');
    const cells = () =>
      p.evaluate(() =>
        [...document.querySelectorAll('.board [data-art]')].map((c) => {
          const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
          let drawn = false;
          for (let i = 0; i < d.length && !drawn; i += 4) drawn = d[i] > 170;
          return (
            drawn &&
            [c, ...c.closest('article').querySelectorAll('h3, p')].every(
              (e) =>
                getComputedStyle(e).opacity === '1' && getComputedStyle(e).visibility === 'visible' && !e.style.mask,
            )
          );
        }),
      );
    await p.evaluate(() => document.querySelector('#play').scrollIntoView({ behavior: 'instant', block: 'end' }));
    await p.until(() => document.querySelector('.pad-place canvas'));
    const early = await cells();
    const pic = () => p.evaluate(() => document.querySelector('.pad-place canvas').toDataURL());
    const make = () => p.textContent('[data-make][aria-pressed=true]');
    await p.evaluate(() => document.querySelector('.by-pad').scrollIntoView({ behavior: 'instant', block: 'center' }));
    const was = await pic();
    ok(
      'the controller plays by itself',
      await p.until((was) => document.querySelector('.pad-place canvas').toDataURL() !== was, was),
    );
    const shapes = new Set();
    for (const m of ['PlayStation', 'Xbox', 'Nintendo', 'Controller']) {
      await p.click(`[data-make=${m}]`);
      shapes.add(await p.evaluate(() => document.querySelector('.pad-place canvas').toDataURL()));
    }
    ok('it is drawn in four kinds', shapes.size === 4 && (await make()) === 'Generic');
    const pad = (id, ...down) =>
      p.evaluate(
        ([id, down]) => {
          const all = id
            ? [
                {
                  id,
                  index: 0,
                  connected: true,
                  mapping: 'standard',
                  axes: [0, 0, 0, 0],
                  buttons: Array.from({ length: 17 }, (_, i) => ({
                    pressed: down.includes(i),
                    value: +down.includes(i),
                  })),
                },
              ]
            : [];
          navigator.getGamepads = () => all;
          dispatchEvent(
            Object.assign(new Event(id ? 'gamepadconnected' : 'gamepaddisconnected'), { gamepad: { index: 0 } }),
          );
        },
        [id, down],
      );
    await pad('Wireless Controller (Vendor: 054c)', 1);
    await p.waitForTimeout(250);
    const held = await pic();
    await p.waitForTimeout(900);
    const holds = held === (await pic()) && (await make()) === 'PlayStation';
    await pad('Wireless Controller (Vendor: 054c)', 3);
    await p.waitForTimeout(250);
    ok("the visitor's own controller takes its place", holds && held !== (await pic()));
    await pad(null);
    for (let i = 0; i < 6; i++) {
      await p.evaluate(
        (n) =>
          document.querySelectorAll('.board [data-art]')[n].scrollIntoView({ behavior: 'instant', block: 'center' }),
        i,
      );
      await p.waitForTimeout(150);
    }
    let come = [];
    for (let i = 0; i < 20 && !(come.length && come.every(Boolean)); i++) {
      await p.waitForTimeout(200);
      come = await cells();
    }
    ok(
      'the six features wait to be seen, then all come',
      !early.some(Boolean) && come.length === 6 && come.every(Boolean),
    );
    for (const q of ['#features', '#speed', '#start', '.foot']) {
      await p.evaluate((x) => document.querySelector(x).scrollIntoView(), q);
      await p.waitForTimeout(500);
    }
    ok(
      'its links lead to games that are there',
      await p.evaluate(async () => {
        const { GAMES } = await import('/raw/src/landing/games.ts');
        const { address } = await import('/raw/js/sources/names.ts');
        const all = new Set(
          address((await (await fetch('/raw/catalog/archive.json')).json()).games).map((g) => g.slug),
        );
        return GAMES.length > 5 && GAMES.every((g) => all.has(/^play\/([^/]+)\/$/.exec(g.href)?.[1]));
      }),
    );
    const field = () => p.evaluate(() => document.querySelector('.snake').toDataURL());
    const foot = () => p.evaluate(() => scrollTo({ top: 1e6, behavior: 'instant' }));
    const away = async () => {
      await p.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
      return p.until(
        () =>
          parseInt(document.querySelector('.snake-score').textContent) === 0 &&
          document.activeElement === document.body,
      );
    };
    const eats = () => p.until(() => parseInt(document.querySelector('.snake-score').textContent) > 2);
    await foot();
    const ran = await eats();
    await p.focus('.snake');
    await p.keyboard.press('ArrowUp');
    await p.waitForTimeout(300);
    const back = await away();
    const one = await field();
    await p.waitForTimeout(500);
    const still = (await field()) === one;
    ok(
      `the snake stops out of sight and is back at its beginning (ran ${ran}, back ${back}, still ${still})`,
      ran && back && still,
    );
    await foot();
    ok('seen again it starts anew', (await eats()) && (await field()) !== one);
    ok('and every dot is back', (await away()) && (await field()) === one);
    await p.click('.hero .cta');
    await p.waitForSelector('#go');
    ok('Open game library opens the library', query(p) === '/play/');
  }),
  part('library', WIDE, async (p, ok) => {
    await p.goto(site + '/play/');
    ok('the game in the middle plays', await p.until(() => document.querySelector('.board.live')));
    await p.shot('shelf');
    const name = await p.textContent('#name');
    await p.click('#go');
    ok('Play takes it over', await p.playing());
    const at = query(p);
    ok(`its address is short (${at})`, /^\/play\/[a-z0-9-]+\/$/.test(at));
    await p.waitForTimeout(500);
    await p.shot('game');
    await p.keyboard.press('Escape');
    ok('Escape opens the settings', await p.isVisible('#panel'));
    await p.keyboard.press('Escape');
    await p.left();
    await p.waitForTimeout(1200);
    ok(
      'leaving puts the library back',
      query(p) === '/play/' && (await p.textContent('#name')) === name && (await p.isVisible('#go')),
    );
    await p.goForward();
    ok('the way forward opens the game again', (await p.playing()) && query(p) === at);
    await p.goBack();
    ok(
      'the way back leaves it',
      (await p.until(
        () => document.querySelector('#play').hidden && document.querySelector('#go').checkVisibility(),
      )) && query(p) === '/play/',
    );
    await p.keyboard.press('ArrowRight');
    await p.waitForTimeout(600);
    ok('an arrow moves along', await soon(async () => (await p.textContent('#name')) !== name));
    await p.keyboard.type('zuma');
    await p.waitForTimeout(300);
    await p.keyboard.press('Enter');
    await p.waitForTimeout(600);
    ok('typing searches', (await p.textContent('#name')) === 'Zuma');
    await p.click('.menu');
    ok(
      'Settings tell what is kept',
      await p.until(() => /games? takes? /.test(document.querySelector('#drawer').textContent)),
    );
    await p.click('text=500 MB');
    await p.waitForTimeout(300);
    await p.shot('settings');
    ok('and change the limit', (await p.evaluate(async () => (await import('/raw/js/keep.ts')).limit())) === 500);
    await p.click('text=Remove downloaded games');
    await p.yes();
    ok('and remove them', await p.until(() => /None yet/.test(document.querySelector('#drawer').textContent)));
  }),
  ...[
    ['Italian', 'it-IT', '1Contro 100', /1Contro100/],
    ['English', 'en-GB', '1 vs 100', /1_vs_100/],
    ['Swedish', 'sv-SE', '1 vs 100', /1_vs_100/],
  ].map(([name, locale, title, file]) =>
    part(name, { ...WIDE, locale }, async (p, ok) => {
      const asked = [];
      p.on('request', (r) => {
        if (/archive\.org/.test(r.url())) asked.push(decodeURIComponent(r.url()));
      });
      await p.goto(site + '/play/1-vs-100/');
      await p.waitForSelector('html.ready', { state: 'attached' });
      ok(
        'the game comes in the language of the browser',
        (await p.until(
          (t) =>
            document.querySelector('#name').textContent === t ||
            document.querySelector('#game-title')?.textContent === t,
          title,
        )) &&
          (await p.until(() => document.querySelector('#play.shown #wait.gone'))) &&
          asked.some((u) => file.test(u)),
      );
      ok('under one address', query(p) === '/play/1-vs-100/');
      await p.left();
      await p.waitForTimeout(800);
      await p.shot('shelf');
      const found = async (q) => {
        await p.keyboard.type(q);
        await p.waitForTimeout(500);
        const t = await p.evaluate(() => [...document.querySelectorAll('#hits li')].map((e) => e.textContent));
        await p.keyboard.press('Escape');
        await p.waitForTimeout(400);
        return t;
      };
      const one = await found('1 vs 100');
      const two = await found('1contro');
      ok(
        `and is found by either name, once (${one.length}, ${two.length})`,
        one.filter((t) => t.includes(title)).length === 1 &&
          two[0]?.includes(title) &&
          two.filter((t) => t.includes(title)).length === 1,
      );
    }),
  ),
  // Red Route stands in for a game drawn sideways: it is upright itself, so here it is seen lying down.
  part('sideways', PHONE, async (p, ok, c) => {
    await c.addInitScript(() => {
      const send = Worker.prototype.postMessage;
      self.sent = [];
      Worker.prototype.postMessage = function (m, ...a) {
        if (m?.t === 'key' && m.down === true) sent.push(m.code);
        if (m?.t === 'pointer') sent.push([m.what, Math.round(m.x), Math.round(m.y)]);
        return send.call(this, m, ...a);
      };
    });
    await p.goto(site + '/play/amazing-cowboy/');
    await p.playing();
    await p.waitForTimeout(800);
    const box = (q) =>
      p.evaluate((q) => {
        const r = document.querySelector(q).getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height, r: r.right, b: r.bottom };
      }, q);
    const sent = async (f) => {
      await p.evaluate(() => {
        sent.length = 0;
      });
      await f();
      await p.waitForTimeout(120);
      return p.evaluate(() => JSON.stringify(sent));
    };
    const key = (k) => sent(() => p.keyboard.press(k, { delay: 60 }));
    const up = await box('.glass');
    ok('a game drawn sideways stands upright, and wide', Math.abs(up.w / up.h - 4 / 3) < 0.02 && up.w > 370);
    await p.shot('upright');
    ok(
      'its arrows are turned with it',
      (await key('ArrowUp')) + (await key('ArrowRight')) + (await key('ArrowDown')) + (await key('ArrowLeft')) ===
        '[-4][-2][-3][-1]',
    );
    ok('and its digits', (await key('2')) + (await key('1')) + (await key('5')) === '[54][51][53]');
    ok('the soft keys change places', (await key('q')) + (await key('e')) === '[-7][-6]');
    // The upper left of what is seen is the upper right of what the game draws.
    const touch = async (x, y) => JSON.parse(await sent(() => p.mouse.click(x, y)))[0]?.slice(1);
    const near = (a, x, y) => !!a && Math.hypot(a[0] - x, a[1] - y) < 4;
    ok('a touch lands where it is seen', near(await touch(up.x + up.w * 0.1, up.y + up.h * 0.1), 216, 32));
    ok('a phone that has no full screen for pages has the button all the same', await p.isVisible('#full'));
    await p.tap('#full');
    await p.waitForTimeout(500);
    const wide = await box('.glass');
    const all = await Promise.all(
      [
        '.ring',
        '.digits',
        '[data-key=softl]',
        '[data-key=softr]',
        '#leave',
        '#pause',
        '#keep',
        '#loud',
        '#tune',
        '#full',
      ].map(box),
    );
    ok(
      'in full screen it lies across the whole display',
      (await p.evaluate(() => document.documentElement.classList.contains('spun'))) && wide.h > up.w * 1.2,
    );
    await p.shot('across');
    ok(
      'with every key and tool beside the game and on the page',
      all.every(
        (r) =>
          r.w > 20 &&
          r.x >= -0.5 &&
          r.y >= -0.5 &&
          r.r <= 390.5 &&
          r.b <= 844.5 &&
          (r.b <= wide.y + 1 || r.y >= wide.y + wide.h - 1),
      ),
    );
    ok(
      'arrows and soft keys on one side, digits on the other',
      [0, 2, 3].every((i) => all[i].b <= wide.y + 1) && all[1].y >= wide.y + wide.h - 1,
    );
    ok(
      'a touch still lands where it is seen',
      near(await touch(wide.r - wide.w * 0.1, wide.y + wide.h * 0.1), 216, 32),
    );
    ok(
      'the arrows on the screen too',
      (await sent(() => p.touchscreen.tap(all[0].r - 14, all[0].y + all[0].h / 2))) === '[-4]',
    );
    await p.tap('#tune');
    await p.waitForTimeout(500);
    await p.locator('[data-f=over]').click();
    await p.waitForSelector('#ask[open]');
    await p.waitForTimeout(300);
    const dlg = await box('#ask');
    ok('a question lies the same way', dlg.h > dlg.w && dlg.x >= 0 && dlg.r <= 390 && dlg.y >= 0 && dlg.b <= 844);
    await p.shot('asked');
    await p.click('#ask button:first-of-type');
    await p.locator('[data-f=turnnone]').click();
    await p.waitForTimeout(400);
    ok(
      'turned off by hand it is as it was drawn',
      await p.evaluate(() => {
        const g = document.querySelector('.glass');
        return g.offsetWidth < g.offsetHeight;
      }),
    );
    await p.locator('[data-f=done]').click();
    await p.waitForTimeout(300);
    ok('with the keys of the phone', (await key('ArrowUp')) + (await key('q')) === '[-1][-6]');
    await p.tap('#full');
    await p.waitForTimeout(400);
    ok(
      'back out of full screen',
      await soon(async () => !(await p.evaluate(() => document.documentElement.classList.contains('spun')))),
    );
    await p.reload();
    await p.playing();
    await p.waitForTimeout(500);
    ok(
      'the choice is kept',
      await soon(
        async () =>
          await p.evaluate(() => {
            const g = document.querySelector('.glass');
            return g.offsetWidth < g.offsetHeight;
          }),
      ),
    );
    // A file of one's own, about which nobody knows anything.
    await p.goto(site + '/play/');
    await p.setInputFiles('#files', forms);
    await p.yes();
    await p.sized();
    await p.until(() => /^mine/.test(JSON.parse(sessionStorage['jasm.at'] ?? '{}').id));
    await p.click('#go');
    await p.playing();
    await p.waitForTimeout(500);
    await p.tap('#tune');
    await p.waitForTimeout(400);
    await p.locator('[data-f=turncw]').click();
    await p.waitForTimeout(300);
    ok(
      'one of one’s own is turned by hand',
      await p.evaluate(() => {
        const g = document.querySelector('.glass');
        return g.offsetWidth > g.offsetHeight;
      }),
    );
    await p.locator('[data-f=done]').click();
    await p.waitForTimeout(200);
    ok('the phone’s own screens keep their keys', (await key('ArrowUp')) === '[-1]');
    await p.shot('own');
  }),
  part('language', { ...WIDE, locale: 'en-GB' }, async (p, ok) => {
    const asked = [];
    const row = '#panel select[data-f=tongue]';
    const is = () =>
      p.evaluate((q) => {
        const s = document.querySelector(q);
        return s && s.options[s.selectedIndex].text;
      }, row);
    const title = (t) => p.until((t) => document.querySelector('#game-title').textContent === t, t);
    p.on('request', (r) => {
      if (/archive\.org/.test(r.url())) asked.push(decodeURIComponent(r.url()));
    });
    const tune = async () => {
      await p.bar('#tune');
      await p.waitForTimeout(300);
    };
    const turn = async (l, yes = true) => {
      await p.selectOption(row, l);
      await p.click('[data-f=speak]');
      await p.waitForSelector('#ask[open]');
      const t = await p.textContent('#ask');
      await p.click(yes ? '#ask .key.lit' : '#ask .key:not(.lit)');
      return t;
    };
    await p.goto(site + '/play/driver-vegas/');
    await p.playing();
    await tune();
    await p.waitForTimeout(400);
    ok('a game in one language offers none', !(await p.$(row)));
    await p.goto(site + '/play/1-vs-100/');
    await p.playing();
    await tune();
    await p.waitForSelector(row);
    ok(
      `one in several says which it is in (${await is()})`,
      (await is()) === 'English' && !(await p.isVisible('[data-f=speak]')),
    );
    await p.shot('row');
    asked.length = 0;
    const said = await turn('it', false);
    await p.waitForTimeout(300);
    ok(
      'another is another copy, and that is said first',
      /in Italian/.test(said) &&
        /saves of its own/.test(said) &&
        /beginning/.test(said) &&
        !asked.length &&
        (await title('1 vs 100')),
    );
    await turn('it');
    const now = [
      await title('1Contro 100'),
      await p.playing(),
      asked.some((u) => /1Contro100/.test(u)),
      await p.until(() => document.querySelector('#panel').hidden),
    ];
    ok(`it plays then (${now})`, now.every(Boolean));
    ok('under the same address', query(p) === '/play/1-vs-100/');
    await p.waitForTimeout(1500);
    await tune();
    await p.waitForSelector(row);
    ok('and is what the row says', (await is()) === 'Italian');
    const back = await turn('en');
    const again = [
      /goes on where/.test(back),
      await title('1 vs 100'),
      await p.until(() => /Back where you left off/.test(document.querySelector('.sill-mark').textContent)),
    ];
    ok(`the first goes on where it was left (${again})`, again.every(Boolean));
    await tune();
    await p.waitForSelector(row);
    await turn('it');
    await title('1Contro 100');
    await p.playing();
    await p.waitForTimeout(600);
    await p.left();
    await p.waitForTimeout(1200);
    const shelf = await p.evaluate(() => document.querySelector('#name').textContent);
    ok('the shelf has that one too', shelf === '1Contro 100');
    await p.goto(site + '/play/');
    await p.waitForSelector('html.ready #go');
    await p.waitForTimeout(500);
    ok(
      'and Recent has the game once',
      (await p.evaluate(async () => (await indexedDB.databases()).length > 0)) &&
        (await p.textContent('#name')) === '1Contro 100' &&
        !/1 vs 100/.test((await p.getAttribute('#next', 'aria-label')) ?? ''),
    );
    await p.goto(site + '/play/1-vs-100/');
    ok('its address leads to it from now on', (await title('1Contro 100')) && (await p.playing()));
    await p.goto(site + '/play/snake-iii/');
    await p.playing();
    await tune();
    await p.waitForSelector(row);
    asked.length = 0;
    const again2 = await turn('de');
    await p.waitForTimeout(400);
    ok(
      'a file with several languages starts again in another',
      /starts again/.test(again2) &&
        (await p.playing()) &&
        !asked.length &&
        (await p.evaluate(() => /"snake-iii":"de"/.test(localStorage.getItem('jasm.languages')))),
    );
    await tune();
    await p.waitForSelector(row);
    ok('and says so', (await is()) === 'German');
    ok(
      'a game is told the language as its files spell it',
      (await p.evaluate(async () => {
        const { localeOf } = await import('/raw/js/locale.ts');
        const zip = (...names) => {
          // no more than a directory of names
          const all = names
            .map((n) => {
              const b = new Uint8Array(46 + n.length);
              new DataView(b.buffer).setUint32(0, 0x02014b50, true);
              new DataView(b.buffer).setUint16(28, n.length, true);
              b.set(new TextEncoder().encode(n), 46);
              return [...b];
            })
            .flat();
          const end = new DataView(new ArrayBuffer(22));
          end.setUint32(0, 0x06054b50, true);
          end.setUint16(10, names.length, true);
          return new Uint8Array([...all, ...new Uint8Array(end.buffer)]).buffer;
        };
        const nokia = zip('A.class', 'lang.de', 'lang.es-ES', 'lang.pt-PT', 'lang.xx');
        return [
          localeOf(nokia, 'de'),
          localeOf(nokia, 'de-AT'),
          localeOf(nokia, 'es'),
          localeOf(nokia, 'pt-BR'),
          localeOf(nokia, 'fr'),
          localeOf(zip('A.class'), 'de'),
          localeOf(new ArrayBuffer(3), 'en-GB'),
        ].join(' ');
      })) === 'de de es-ES pt-PT fr-FR de-DE en-GB',
    );
    await p.goto(site + '/play/driver-la-undercover/');
    await p.playing();
    await tune();
    await p.waitForSelector(row);
    p.gone = true;
    await turn('ru');
    ok(
      'a copy that cannot be fetched leaves the game as it is',
      await p.until(() => /did not come/.test(document.querySelector('#ask h2')?.textContent)),
    );
    await p.click('#ask .key.lit');
    await p.waitForTimeout(300);
    ok(
      'with the panel as before',
      await soon(
        async () =>
          (await is()) === 'English' &&
          (await p.isVisible('#panel')) &&
          !(await p.evaluate(() => /driver/.test(localStorage.getItem('jasm.languages')))),
      ),
    );
  }),
  // Without the worker that keeps pages of the list for days without a connection: here some are to be missing.
  part('list', { ...WIDE, serviceWorkers: 'block' }, async (p, ok, c) => {
    await p.goto(site + '/play/?live=0');
    await p.waitForSelector('html.ready #go');
    await p.waitForTimeout(600);
    const name = async () => (await p.textContent('#name')).trim();
    const index = JSON.parse(await p.textContent('#list'));
    const pages = () => [...p.parts].filter((u) => /\/\d+\.json$/.test(u)).length;
    const total = index.total;
    ok(
      `at first almost nothing of the list is fetched (${pages()} of ${index.first.length} pages)`,
      pages() <= 2 && total > 1000,
    );
    await p.click('.top nav .word >> text=All games');
    await p.waitForTimeout(700);
    const first = await name();
    for (let i = 0; i < 12; i++) {
      await p.keyboard.press('PageDown');
      await p.waitForTimeout(30);
    }
    ok(
      'letters lead far into it',
      await p.until((was) => {
        const t = document.querySelector('#name').textContent.trim();
        return t && t !== was && /^[KLM]/i.test(t.replace(/^the /i, ''));
      }, first),
    );
    await p.waitForTimeout(500);
    ok(
      `and only what is near where it stopped was fetched (${pages()} of ${index.first.length})`,
      pages() <= 26 && (await p.evaluate(() => document.querySelectorAll('.board').length)) >= 7,
    );
    const here = await name();
    await p.reload();
    await p.waitForSelector('html.ready #go');
    ok('a reload stands at the same game', (await name()) === here);
    // One by one over the end of a page: every game has its name, and none comes twice.
    const l = index.per * 3 - 4;
    await p.evaluate((at) => sessionStorage.setItem('jasm.at', JSON.stringify({ nth: at, section: 'All games' })), l);
    await p.reload();
    await p.waitForSelector('html.ready #go');
    const got = [];
    for (let i = 0; i < 8; i++) {
      got.push(await name());
      await p.keyboard.press('ArrowRight');
      await p.waitForTimeout(90);
    }
    const want = await p.evaluate(
      async ([v, at]) => (await (await fetch(`/catalog/${v}/names.json`)).json()).titles.slice(at, at + 8),
      [index.version, l],
    );
    ok('from page to page there is no seam', got.join('|') === want.join('|'));
    await p.keyboard.press('/');
    await p.waitForSelector('#hits li');
    await p.waitForTimeout(400);
    await p.mouse.move(700, 600);
    await p.mouse.move(700, 610);
    let behind = 0;
    const line = () => p.evaluate(() => +document.querySelector('#hits [aria-selected=true]').id.slice(3));
    const was = await line();
    for (const [key, times] of [
      ['ArrowDown', 14],
      ['ArrowUp', 9],
    ])
      for (let i = 0; i < times; i++) {
        await p.keyboard.press(key);
        await p.waitForTimeout(25);
        behind += !(await p.chosen());
      }
    ok(
      `the arrow keys lead through the search in sight, whatever the mouse rests on (${behind} times out of it)`,
      !behind && (await line()) === was + 5,
    );
    await p.shot('in-sight');
    await p.keyboard.press('Escape');
    await p.waitForTimeout(400);
    for (const [typed, is] of [
      ['zuma', /^Zuma$/],
      ['bouncetales', /^Bounce Tales/],
      ['assasins cred', /^Assassin/],
      ['colin mcrea', /^Colin McRae/i],
      ['prnce persia', /^Prince of Persia/i],
    ]) {
      await p.keyboard.press('/');
      await p.fill('#q', typed);
      await p.keyboard.press('Enter');
      await p.waitForSelector('#find', { state: 'hidden' });
      await p.until((r) => new RegExp(r, 'i').test(document.querySelector('#name').textContent.trim()), is.source);
      ok(`“${typed}” finds ${await name()}`, is.test(await name()));
    }
    await p.keyboard.press('/');
    await p.fill('#q', 'qqqqqqqq');
    ok(
      'what is not there is said',
      await p.until(() => /No game is called/.test(document.querySelector('#none').textContent)),
    );
    await p.fill('#q', 'asphlt');
    await p.until(() => document.querySelectorAll('#hits li').length > 2);
    await p.waitForTimeout(400);
    await p.shot('close-names');
    // Words that every object in JavaScript has something under.
    for (const typed of ['constructor', '__proto__']) {
      await p.fill('#q', 'qqqqqqqq');
      await p.until(() => /No game is called/.test(document.querySelector('#none').textContent));
      await p.fill('#q', typed);
      ok(
        `“${typed}” is a word like any other`,
        await p.until(() => {
          const said = document.querySelector('#none').textContent;
          return document.querySelector('#hits li') || (/No game is called/.test(said) && !/qqqq/.test(said));
        }),
      );
    }
    // One with few games has no letters along its shelf, and is drawn in another way.
    const [few, its] = await p.evaluate(async (v) => {
      const { makers, by } = await (await fetch(`/catalog/${v}/names.json`)).json();
      const n = makers.map((_, i) => by.filter((x) => x === i).length);
      const i = makers.findIndex((m, k) => n[k] > 7 && n[k] < 30 && /^[A-Z][a-z]{6,}$/.test(m));
      return [makers[i], n[i]];
    }, index.version);
    await p.fill('#q', few);
    await p.until((m) => document.querySelector('#hits li')?.textContent.startsWith(m), few);
    await p.click('#hits li');
    ok(
      `a small maker shows its games: ${few}, ${its} of them`,
      await p.until((m) => document.querySelector('.top nav').textContent.includes(m), few),
    );
    const theirs = new Set();
    for (let i = 0; i < its; i++) {
      theirs.add(await name());
      await p.keyboard.press('ArrowRight');
      await p.waitForTimeout(90);
    }
    ok(`and its shelf holds them (${theirs.size})`, theirs.size === its);
    await p.keyboard.press('Escape');
    await p.until((m) => !document.querySelector('.top nav').textContent.includes(m), few);
    await p.keyboard.press('/');
    await p.fill('#q', 'gameloft');
    await p.until(() => /Gameloft/.test(document.querySelector('#hits li')?.textContent));
    await p.click('#hits li');
    await p.waitForTimeout(600);
    ok(
      'a maker shows its games',
      /Gameloft/.test(await p.textContent('.top nav')) && /Gameloft/.test(await p.textContent('#sub')),
    );
    await p.shot('maker');
    for (let i = 0; i < 9; i++) await p.keyboard.press('ArrowRight');
    await p.waitForTimeout(700);
    ok('all of them its own', await soon(async () => /Gameloft/.test(await p.textContent('#sub')) && !!(await name())));
    const game = await name();
    await p.keyboard.press('Escape');
    await p.waitForTimeout(500);
    ok(
      'and the way back stands at the same game',
      await soon(async () => (await name()) === game && !/Gameloft/.test(await p.textContent('.top nav'))),
    );
    // The list may be a newer one than the page, or out of reach.
    const last = `**/catalog/*/${index.first.length - 3}.json`;
    p.mayMiss = true;
    await c.route(last, (r) => r.fulfill({ status: 404 }));
    await Promise.all([
      p.waitForEvent('load'),
      p.evaluate(
        (nth) => {
          sessionStorage.setItem('jasm.at', JSON.stringify({ nth, section: 'All games' }));
          location.reload();
        },
        (index.first.length - 3) * index.per + 50,
      ),
    ]);
    await p.waitForSelector('html.ready #sub', { state: 'attached' });
    ok('a newer list is offered', await p.until(() => /newer list/.test(document.querySelector('#sub').textContent)));
  }),
  part('adult', WIDE, async (p, ok, c) => {
    const slug = await (async () => {
      await p.goto(site + '/play/?live=0');
      return JSON.parse(await p.textContent('#list')).first[4];
    })();
    p.adult = slug;
    const asked = p.archive;
    await p.goto(site + `/play/${slug}/`);
    await p.waitForSelector('#ask[open]');
    await p.waitForTimeout(300);
    await p.shot('warning');
    ok(
      'a link to a game for adults warns first',
      /is for adults/.test(await p.textContent('#ask h2')) &&
        /18/.test(await p.textContent('#ask')) &&
        !(await p.isVisible('#play.shown')) &&
        (await p.evaluate(() => document.activeElement.textContent)) === 'Back',
    );
    await p.keyboard.press('Escape');
    await p.waitForTimeout(1500);
    ok(
      'Back leaves it in the library, with its mark and no preview',
      !(await p.isVisible('#play.shown')) &&
        query(p) === '/play/' &&
        /18\+/.test(await p.textContent('#sub')) &&
        !(await p.evaluate(
          () =>
            document.querySelector('.board.focus').matches('.live') ||
            !!document.querySelector('.board.focus .photo.on'),
        )) &&
        p.archive - asked < 7,
    );
    await p.shot('mark');
    await p.click('#go');
    await p.yes();
    ok('who says so plays it', (await p.playing()) && query(p) === `/play/${slug}/`);
    const again = async (what, go) => {
      await go();
      ok(what, (await p.playing()) && !(await p.isVisible('#ask[open]')) && query(p) === `/play/${slug}/`);
    };
    await again('and is not asked again after a reload', () => p.reload());
    await p.left();
    await p.waitForTimeout(1200);
    await again('nor when it is opened from the library again', () => p.click('#go'));
    const other = await c.newPage();
    await other.goto(site + `/play/${slug}/`);
    ok(
      'a link to it in another tab warns again, before it starts',
      (await other.waitForSelector('#ask[open]').then(
        () => true,
        () => false,
      )) && !(await other.isVisible('#play.shown')),
    );
    await other.close();
  }),
  // Each game's own page: what it says to those who do not run its script, and that it is the player all the same.
  part('pages', WIDE, async (p, ok) => {
    await p.goto(site + '/play/zuma/');
    const title = await p.title();
    ok(
      'a game’s page plays the game at once',
      (await p.playing()) && /^Zuma · /.test(title) && (await p.title()) === title,
    );
    await p.leave();
    ok(
      'the library has its own title again',
      (await p.until(() => /Play J2ME games/.test(document.title))) && query(p) === '/play/',
    );
    await p.click('#go');
    await p.playing();
    ok('and a game opened there gets the title of its page', (await p.title()) === title);
    const got = await p.evaluate(async (base) => {
      const all = (await import('/raw/js/sources/names.ts')).address(
        (await (await fetch('/raw/catalog/archive.json')).json()).games,
      );
      const some = all.filter((g, i) => i % 457 === 0 || !/^[\x20-\x7e]*$/.test(g.title)).slice(0, 60);
      const adult = all.filter((g) => g.adult).slice(0, 5);
      const wrong = [];
      for (const g of [...some, ...adult]) {
        const r = await fetch(`${base}/play/${encodeURIComponent(g.slug)}/`);
        const d = new DOMParser().parseFromString(await r.text(), 'text/html');
        const says = d.querySelector('meta[name=description]')?.content ?? '';
        if (
          !r.ok ||
          !d.title.startsWith(g.title + ' · ') ||
          !says.includes(g.title) ||
          d.querySelector('#name').textContent !== g.title ||
          (!g.adult && g.maker && !says.includes(g.maker)) ||
          (g.adult && !(/for adults/.test(says) && d.querySelector('meta[name=robots]').content === 'noindex'))
        )
          wrong.push(g.slug);
      }
      return [some.length + adult.length, wrong];
    }, base);
    ok(
      `${got[0]} pages say what game they are${got[1].length ? ', not: ' + got[1].join(' ') : ''}`,
      got[0] > 30 && !got[1].length,
    );
    p.mayMiss = true;
    await p.goto(site + '/play/no-such-game-at-all/');
    await p.waitForURL(/\/play\/$/);
    await p.waitForSelector('html.ready #go');
    ok('a name that is not on the list leads to the library', query(p) === '/play/');
  }),
  // A game taken up where it was left plays at once, and the browser keeps it silent until somebody does something. What this
  // script asks a page counts as that, so here the page tells by itself how it is.
  part('sound', WIDE, async (p, ok, c) => {
    await p.goto(site + '/play/zuma/?live=0');
    await p.playing();
    await p.waitForTimeout(2500);
    await p.leave();
    await p.until(() => document.querySelector('#play').hidden);
    await p.close();
    for (const [what, act] of [
      ['a click on the game', (q) => q.mouse.click(720, 450)],
      ['a key', (q) => q.keyboard.press('ArrowLeft')],
      ['its button', null],
      ['the key M', (q) => q.keyboard.press('m')],
    ]) {
      const q = await c.newPage();
      let now = {};
      q.on('console', (m) => {
        if (m.text().startsWith('{"sound"')) now = JSON.parse(m.text());
      });
      await q.addInitScript(() => {
        let ear;
        let ctx;
        const connect = AudioNode.prototype.connect;
        AudioNode.prototype.connect = function (to, ...a) {
          if (to instanceof AudioDestinationNode && !ear) {
            ctx = this.context;
            ear = ctx.createAnalyser();
            connect.call(this, ear);
          }
          return connect.call(this, to, ...a);
        };
        setInterval(() => {
          const b = document.querySelector('#loud');
          const d = new Float32Array(2048);
          ear?.getFloatTimeDomainData(d);
          const r = b?.getBoundingClientRect();
          console.log(
            JSON.stringify({
              sound: ctx?.state,
              loud: Math.max(...d) > 0.001,
              does: b?.getAttribute('aria-label'),
              plays: !!document.querySelector('#play.shown #wait.gone'),
              back: /left off/.test(document.querySelector('.sill-mark')?.textContent),
              at: r && [r.x + r.width / 2, r.y + r.height / 2],
            }),
          );
        }, 100);
      });
      const until = async (f) => {
        for (let i = 0; i < WAIT / 150; i++) {
          if (f(now)) return true;
          await new Promise((go) => setTimeout(go, 100));
        }
        console.log(now);
        return false;
      };
      await q.goto(site + '/play/zuma/');
      const silent = await until((n) => n.plays && n.back && n.sound === 'suspended' && n.does === 'Sound on');
      await new Promise((go) => setTimeout(go, 700));
      const still = now.sound === 'suspended';
      if (act) await act(q);
      else {
        await q.mouse.move(700, 20);
        await new Promise((go) => setTimeout(go, 500));
        await q.mouse.click(...now.at);
      }
      ok(
        `a game gone on with is silent at first, and ${what} brings its sound`,
        silent && still && (await until((n) => n.sound === 'running' && n.does === 'Mute' && n.loud)),
      );
      await q.close();
    }
  }),
  part('links', WIDE, async (p, ok, c) => {
    const n = await c.newPage();
    n.until = p.until;
    for (const [what, to, title, then] of [['a game', '/play/zuma/', 'Zuma', '/play/zuma/']]) {
      await p.goto('about:blank');
      await p.goto(site + to);
      ok(what, (await p.playing()) && (await p.textContent('#game-title')) === title && query(p) === then);
    }
    // No other address leads to a game, least of all one that brings a place of its own.
    const asked = p.archive;
    for (const to of [
      '?game=zuma',
      '#/play/zuma',
      '?game=two-words&from=archive.org%2Fdetails%2Fshelf',
      '#/play/other?from=archive.org%2Fdetails%2Fshelf',
      '?game=zuma&from=github.com%2Fsomebody%2Fgames',
      '?game=https%3A%2F%2Fexample.com%2Fgame.jar',
      '?game=archive%2F..%2F..%2Fx.jar',
      '?jar=https%3A%2F%2Fexample.com%2Fgame.jar',
      '#https://example.com/game.jar',
    ]) {
      await p.goto('about:blank');
      await p.goto(site + '/play/' + to);
      await p.waitForSelector('html.ready', { state: 'attached' });
      await p.waitForTimeout(400);
      ok(
        `${to} opens the library and no game`,
        !(await p.isVisible('#play.shown')) && (await p.isVisible('#go')) && !/game=/.test(p.url()),
      );
    }
    ok('and asks nobody for one', p.archive - asked <= 9 * 5); // the previews of the popular games may
  }),
  part('files', WIDE, async (p, ok) => {
    await p.addInitScript(() => {
      Object.defineProperty(window, 'launchQueue', {
        value: {
          setConsumer(f) {
            window.launched = f;
          },
        },
      });
      const W = Worker;
      globalThis.Worker = class extends W {
        constructor(...a) {
          super(...a);
          if (/\/worker/.test(a[0]))
            this.addEventListener('message', ({ data }) => {
              if (data.t === 'opened') globalThis.began = performance.now();
            });
        }
      };
    });
    await p.goto(site + '/play/');
    await p.waitForSelector('#go');
    await p.setInputFiles('#files', { name: 'Notes.txt', mimeType: 'text/plain', buffer: Buffer.from('no') });
    ok('what is no .jar is refused', /Only \.jar/.test(await p.yes()));
    await p.setInputFiles('#files', {
      name: 'Fake.jar',
      mimeType: 'application/java-archive',
      buffer: Buffer.from('no'),
    });
    ok('so is what only has the name of one', /can’t be opened/.test(await p.yes()));
    await p.setInputFiles('#files', {
      name: 'Hollow.jar',
      mimeType: 'application/java-archive',
      buffer: Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), Buffer.alloc(3000, 9)]),
    });
    await p.yes();
    ok('and one with no game in it', /can’t be opened/.test(await p.yes()));
    await p.setInputFiles('#files', forms);
    await p.waitForSelector('#ask[open]');
    await p.waitForTimeout(300);
    await p.shot('warning');
    await p.keyboard.press('Escape');
    await p.waitForTimeout(300);
    const kept = () =>
      p.evaluate(
        async () => (await (await import('/raw/js/store.ts')).keys('jars')).filter((k) => k.startsWith('mine/')).length,
      );
    ok('a file is asked about, and Escape keeps it out', !(await p.isVisible('#ask')) && (await kept()) === 0);
    await p.setInputFiles('#files', forms);
    await p.yes();
    await p.waitForSelector('#ask .fit-size', { timeout: WAIT + 5000 });
    await p.waitForTimeout(300);
    await p.shot('size');
    await p.keyboard.press('Escape');
    await p.waitForTimeout(300);
    ok(
      'then comes the size of its screen, and Escape there keeps it out too',
      !(await p.isVisible('#ask')) && (await kept()) === 0,
    );
    await p.setInputFiles('#files', forms);
    await p.yes();
    await p.waitForSelector('#ask .fit-size', { timeout: WAIT + 5000 });
    await p.selectOption('#ask select', 'other');
    await p.fill('#ask .sides input >> nth=0', '200');
    await p.fill('#ask .sides input >> nth=1', '260');
    await p.keyboard.press('Tab');
    await p.selectOption('#ask select', '176x208');
    await p.waitForTimeout(700);
    ok(
      'another size is shown and used',
      await soon(async () =>
        /176 × 208/.test(await p.evaluate(() => document.querySelector('#ask select').selectedOptions[0].textContent)),
      ),
    );
    await p.sized();
    ok(
      'an added file is on the shelf',
      await p.until(
        () => document.querySelector('.board') && /^mine/.test(JSON.parse(sessionStorage['jasm.at'] ?? '{}').id),
      ),
    );
    ok(
      'and is what the file runs at',
      (await p.evaluate(async () =>
        (await (await import('/raw/js/store.ts')).under('games', 'file/', () => true)).map(([, g]) => g.screen).join(),
      )) === '176x208',
    );
    await p.evaluate(() => {
      const w = document.querySelector('#wait');
      const o = new MutationObserver(() => {
        if (w.classList.contains('gone')) {
          globalThis.bared = performance.now();
          o.disconnect();
        }
      });
      o.observe(w, { attributes: true });
    });
    await p.click('#go');
    ok('it plays', await p.playing());
    const late = await p.evaluate(() => Math.round(bared - began));
    ok(`and is not hidden by its picture once it runs (${late} ms)`, late < 700); // in between it may still be flying into place
    ok(
      'the phone’s own screens are part of the page',
      await p.until(() => {
        const r = document.querySelector('#holder > .ps:not([hidden])')?.getBoundingClientRect();
        const g = document.querySelector('.glass').getBoundingClientRect();
        return r && Math.abs(r.width - g.width) < 2 && Math.abs(r.height - g.height) < 2;
      }),
    );
    await p.waitForTimeout(600);
    await p.shot('form');
    await p.click('.ps-row >> nth=1');
    await p.waitForTimeout(500);
    await p.click('.sill [data-key=softl]');
    ok('a soft key opens their menu', await p.until(() => document.querySelector('.ps-menu')?.textContent));
    await p.waitForTimeout(300);
    await p.shot('menu');
    await p.left();
    await p.waitForTimeout(1000);
    await p.evaluate(() => {
      const gone = () => Promise.reject(new DOMException('it is gone', 'NotFoundError'));
      launched({ files: [{ getFile: gone }] });
    });
    ok(
      'one that is gone by then is told of',
      await p.until(() => /could not be read/.test(document.querySelector('#ask[open]')?.textContent)),
    );
    await p.keyboard.press('Escape');
    await p.until(() => !document.querySelector('#ask').open);
    await p.evaluate(async () => {
      const f = new File([await (await fetch('/raw/demo/red-route.jar')).arrayBuffer()], 'Red Route.jar');
      launched({ files: [{ getFile: async () => f }] });
    });
    await p.yes();
    ok('a game says which screen it was made for', /240 × 320/.test(await p.sized()));
    ok(
      'a file opened with the installed app plays',
      (await p.playing()) && /Red Route/.test(await p.textContent('#game-title')),
    );
    await p.reload();
    ok('and again after a reload', await p.playing());
    // The browser's own window for folders cannot be worked from here; a folder of its private files stands in for one.
    await p.goto(site + '/play/');
    await p.waitForSelector('#go');
    await p.evaluate(async () => {
      const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('Old phone', { create: true });
      const w = await (await d.getFileHandle('Red Route.jar', { create: true })).createWritable();
      await w.write(await (await fetch('/raw/demo/red-route.jar')).arrayBuffer());
      await w.close();
      globalThis.showDirectoryPicker = async () => d;
    });
    const row = p.locator('#drawer .rows li', { hasText: 'Old phone' });
    const open = async () => {
      if (!(await p.isVisible('#drawer'))) await p.click('.add');
      await p.waitForSelector('#drawer .rows');
    };
    await open();
    await p.click('#drawer >> text=Choose a folder');
    await p.yes();
    await p.waitForFunction(() => !document.querySelector('#drawer').open);
    await open();
    ok(
      'a folder is among the places games come from',
      (await row.count()) === 1 && /1 game/.test(await row.textContent()),
    );
    await row.locator('text=Remove').click();
    ok('and can be removed, once that is confirmed', /Remove .Old phone/.test(await p.yes()));
    await p.waitForTimeout(500);
    await open();
    ok('then it is gone', await soon(async () => (await row.count()) === 0));
  }),
  ...['from the beginning', 'from the beginning, by touch'].map((name, k) =>
    part(name, k ? PHONE : WIDE, async (p, ok, c) => {
      // The sign shows play, led there by keys pressed out of sight. Whoever presses Play begins at the title and the questions of the game.
      await c.addInitScript(() => {
        globalThis.opened = [];
        const post = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function (m, ...o) {
          if (m?.t === 'open') opened.push(m.opening ? 'led' : m.state ? 'left off' : 'new');
          return post.call(this, m, ...o);
        };
      });
      const last = () => p.evaluate(() => opened.at(-1));
      await p.goto(site + '/play/');
      ok(
        'the sign shows a game that plays',
        (await p.until(() => document.querySelector('.board.focus.live'))) && (await last()) === 'led',
      );
      await (k ? p.tap('#go') : p.click('#go'));
      ok('Play begins it anew', (await p.playing()) && (await last()) === 'new');
      await p.waitForTimeout(1500);
      await p.shot('begun');
      if (!k) await p.leave();
      else await p.tap('#leave');
      await p.waitForTimeout(1500);
      await p.click('#go');
      ok('left and opened again, it goes on where it was', (await p.playing()) && (await last()) === 'left off');
      await p.goto(site + '/play/metal-slug/');
      ok('a game opened by its address begins at its beginning', (await p.playing()) && (await last()) === 'new');
    }),
  ),
  part('controller', WIDE, async (p, ok, c) => {
    // A made-up controller and display, and the emulator's worker within reach, to send what a game would.
    await c.addInitScript(() => {
      const pad = {
        index: 0,
        id: 'Xbox',
        connected: true,
        mapping: 'standard',
        axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
        vibrationActuator: {
          playEffect: async (kind, o) => {
            test.rumbled = o.duration;
          },
        },
      };
      globalThis.test = {
        pad,
        lit: 0,
        workers: [],
        hold: (i, on) => {
          pad.buttons[i] = { pressed: on, value: +on };
        },
      };
      navigator.getGamepads = () => [pad];
      Object.defineProperty(navigator, 'wakeLock', {
        value: {
          request: async () => {
            test.lit++;
            const l = new EventTarget();
            l.release = async () => {
              test.lit--;
              l.dispatchEvent(new Event('release'));
            };
            return l;
          },
        },
      });
      const W = Worker;
      globalThis.Worker = class extends W {
        constructor(...a) {
          super(...a);
          if (/\/worker/.test(a[0])) test.workers.push(this);
        }
      };
      test.say = (data) => test.workers.at(-1).onmessage({ data });
    });
    // Controllers are read once a frame, and on a busy computer 80 ms may pass without one.
    const seen = (ms) =>
      p.evaluate(async (ms) => {
        await new Promise((go) => setTimeout(go, ms));
        for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
      }, ms);
    const press = async (i, ms = 80) => {
      await p.evaluate((n) => test.hold(n, true), i);
      await seen(ms);
      await p.evaluate((n) => test.hold(n, false), i);
      await seen(80);
    };
    await p.goto(site + '/play/zuma/?live=0');
    ok('a game plays', await p.playing());
    ok('the display stays on', (await p.evaluate(() => test.lit)) === 1);
    await press(0);
    await p.evaluate(() => {
      test.say({ t: 'buzz', ms: 90 });
      test.say({ t: 'url', url: 'https://example.com/more' });
    });
    ok('the controller rumbles', (await p.evaluate(() => test.rumbled)) === 90);
    ok(
      'a page the game asks for is named, not opened or linked',
      /example\.com/.test(await p.textContent('.sill-mark')) &&
        !(await p.locator('a[href*=example]').count()) &&
        c.pages().length === 1,
    );
    await press(16);
    ok(
      'its middle button opens the settings, and the display may go off',
      (await p.isVisible('#panel')) && (await p.evaluate(() => test.lit)) === 0,
    );
    const at = () => p.evaluate(() => document.activeElement.dataset.f);
    ok(
      'its marks are on the keys it works',
      await p.evaluate(
        () =>
          ['.word.search', '#go', '.digits [data-key="5"]', '.ring .ok', '.sill [data-key=softl]', '.tools'].every(
            (s) => document.querySelector(s + ' .pm'),
          ) && document.querySelector('.digits [data-key="2"] .pm').textContent === 'R',
      ),
    );
    const first = await at();
    await press(13, 900);
    const far = await at();
    ok(
      `a held direction goes on (${first} to ${far})`,
      await p.evaluate(
        ([a, b]) => {
          const all = [...document.querySelectorAll('#panel :is(button, input, select, summary)')]
            .filter((x) => x.checkVisibility())
            .map((x) => x.dataset.f);
          return all.indexOf(b) - all.indexOf(a) > 2;
        },
        [first, far],
      ),
    );
    for (let i = 0; i < 4; i++) await press(5);
    await p.focus('#panel input[type=range]');
    const was = +(await p.inputValue('#panel input[type=range]'));
    await press(14);
    ok(
      'left and right move a slider',
      +(await p.inputValue('#panel input[type=range]')) < was && (await at()) === 'volume',
    );
    await press(9);
    await p.waitForTimeout(500);
    ok('Menu closes the settings', await soon(async () => !(await p.isVisible('#panel'))));
    await press(9);
    await p.waitForTimeout(400);
    ok('and opens them', await soon(async () => await p.isVisible('#panel')));
    await press(1);
    await p.waitForTimeout(500);
    ok(
      'and B goes back to the game',
      await soon(async () => !(await p.isVisible('#panel')) && (await p.evaluate(() => test.lit)) === 1),
    );
    const keysOf = async (x, y) => {
      await p.evaluate(
        ([x, y]) => {
          test.keys = [];
          const w = test.workers.at(-1);
          w.own ??= w.postMessage.bind(w);
          w.postMessage = (m, t) => {
            if (m?.t === 'key') test.keys.push((m.down ? '' : '-') + m.code);
            w.own(m, t);
          };
          test.pad.axes[2] = x;
          test.pad.axes[3] = y;
        },
        [x, y],
      );
      await seen(60);
      await p.evaluate(() => {
        test.pad.axes[2] = test.pad.axes[3] = 0;
      });
      await seen(60);
      return p.evaluate(() => test.keys.join());
    };
    ok('the right stick is the digits', (await keysOf(0, -1)) === '50,-50' && (await keysOf(1, 0)) === '54,-54');
    ok(
      'and between two the one in the corner alone',
      (await keysOf(0.7, -0.7)) === '51,-51' && (await keysOf(-0.7, 0.7)) === '55,-55',
    );
    await p.evaluate(() => {
      navigator.getGamepads = () => [];
      const e = new Event('gamepaddisconnected');
      e.gamepad = test.pad;
      dispatchEvent(e);
    });
    ok('gone, it leaves no marks', await p.evaluate(() => !document.querySelector('.pm')));
    await p.left();
    await p.waitForTimeout(1200);
    ok('left, nothing keeps the display on', await soon(async () => (await p.evaluate(() => test.lit)) === 0));
  }),
  ...[
    ['typing', WIDE],
    ['typing on a phone', PHONE],
    ['typing by controller', WIDE],
    ['typing in Safari', { ...WIDE, apple: true }],
  ].map(([name, how]) =>
    part(name, how, async (p, ok, c) => {
      // A game that draws its own name entry (tests/Letters.java) and says each name in its log.
      await c.addInitScript(() => {
        const pad = {
          index: 0,
          id: 'Xbox',
          connected: true,
          mapping: 'standard',
          axes: [0, 0, 0, 0],
          buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
        };
        globalThis.test = { pad, pads: [], log: '' };
        navigator.getGamepads = () => test.pads;
        const W = Worker;
        globalThis.Worker = class extends W {
          constructor(...a) {
            super(...a);
            if (/\/worker/.test(a[0])) {
              test.worker = this;
              this.addEventListener('message', ({ data }) => {
                if (data.id === -7) test.log += data.value;
              });
            }
          }
        };
        setInterval(() => test.worker?.postMessage({ t: 'log', id: -7 }), 100);
      });
      const phone = how === PHONE;
      const pads = /controller/.test(name);
      const last = () =>
        test.log
          .split('\n')
          .filter((l) => /^(name|done)/.test(l))
          .at(-1);
      const says = (what, want) =>
        p
          .until(
            (w) =>
              test.log
                .split('\n')
                .filter((l) => /^(name|done)/.test(l))
                .at(-1)
                ?.trimEnd() === w,
            want,
          )
          .then(async (v) => ok(what + (v ? '' : `: ${await p.evaluate(last)}`), v));
      const mode = (on) =>
        p.until((on) => document.querySelector('#type').getAttribute('aria-pressed') === on, String(on));
      const away = () => p.evaluate(() => document.querySelector('.bar').classList.contains('away'));
      const digit = async (k) => {
        const b = await p.locator(`.digits [data-key="${k}"]`).boundingBox();
        if (phone) await p.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
        else await p.keyboard.press(String(k));
      };
      await p.goto(site + '/play/?live=0');
      await p.waitForSelector('html.ready #go');
      await p.setInputFiles('#files', named);
      await p.yes();
      await p.sized();
      if (!(await p.isVisible('#play.shown'))) await p.click('#go');
      ok('the game plays', await p.playing());
      ok(
        'it has a button for letters, not pressed',
        (await p.until(() => !document.querySelector('#type').hidden)) && (await mode(false)),
      );
      await p.waitForTimeout(1200);
      await digit(1);
      if (phone) {
        ok(
          'the button asks for a tap',
          (await p.until(() => document.querySelector('#type').classList.contains('asks'))) && (await mode(false)),
        );
        await p.shot('asks');
        await p.tap('#type');
        ok(
          "which opens the phone's keyboard",
          (await mode(true)) && (await p.until(() => document.activeElement.matches('.type-field'))),
        );
        await p.waitForTimeout(300);
        ok(
          'and keeps it open',
          await soon(async () => await p.evaluate(() => document.activeElement.matches('.type-field'))),
        );
        await p.keyboard.insertText('Ella');
        await says('a word goes into the game', 'name ELLA');
        await p.evaluate(() => {
          const f = document.querySelector('.type-field');
          f.value = 'Emma';
          f.dispatchEvent(new Event('input'));
        });
        await says('and one the keyboard puts in its place', 'name EMMA');
        await p.shot('typed');
        await p.keyboard.press('Enter');
        await says('Enter is the end of it', 'done EMMA');
      } else if (pads) {
        ok('letters come by themselves', await mode(true));
        await p.evaluate(() => {
          test.pads = [test.pad];
          dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: test.pad }));
        });
        const press = async (i) => {
          for (const on of [true, false]) {
            await p.evaluate(
              async ([i, on]) => {
                test.pad.buttons[i] = { pressed: on, value: +on };
                await new Promise((go) => setTimeout(go, 60));
                for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
              },
              [i, on],
            );
          }
        };
        await press(13);
        ok(
          "for a controller they stand in the keypad's place",
          await p.until(
            () =>
              document.activeElement.closest('.typer.spell') &&
              getComputedStyle(document.querySelector('#keypad')).visibility === 'hidden',
          ),
        );
        await press(0);
        await press(15);
        await press(0);
        await says('A writes the letter', 'name TY');
        await press(2);
        await says('X takes it away', 'name T');
        await p.shot('letters');
        await press(1);
        ok('B puts them away', (await mode(false)) && !(await p.locator('.typer.spell').count()));
        await press(0);
        await says("and A is the game's again", 'done T');
      } else {
        ok('letters come by themselves', await mode(true));
        await p.mouse.move(700, 450);
        await p.keyboard.type('Rosy');
        await says('what is typed goes into the game', 'name ROSY');
        await p.keyboard.press('Backspace');
        await p.keyboard.type('a');
        await says('Backspace erases', 'name ROSA');
        await p.waitForTimeout(3000);
        ok('the bar stays as long as keys are letters', !(await away()));
        await p.shot('typed');
        await p.click('#type');
        ok('its button ends it', await mode(false));
        await p.mouse.move(700, 450);
        ok('and then the bar goes', await p.until(() => document.querySelector('.bar').classList.contains('away')));
        await p.keyboard.press('2');
        await says("keys are the game's again", 'name ROSAA');
        await p.bar('#type');
        ok('and starts it again', await mode(true));
        await p.waitForTimeout(100);
        await p.keyboard.press('Enter');
        await says('Enter is the end of the name', 'done ROSAA');
        ok("after which keys are the game's by themselves", await mode(false));
      }
    }),
  ),
  ...[
    ['by controller alone', WIDE],
    ['by controller on a phone', PHONE],
    ['by controller on its side', { ...PHONE, viewport: { width: 844, height: 390 } }],
  ].map(([name, how]) =>
    part(name, how, async (p, ok, c) => {
      await c.addInitScript(() => {
        const pad = {
          index: 0,
          id: 'Xbox',
          connected: true,
          mapping: 'standard',
          axes: [0, 0, 0, 0],
          buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
        };
        globalThis.hold = (i, on) => {
          pad.buttons[i] = { pressed: on, value: +on };
        };
        globalThis.stick = (x) => {
          pad.axes[2] = x;
        };
        globalThis.reads = 0;
        navigator.getGamepads = () => {
          reads++;
          return [pad];
        };
      });
      const UP = 12;
      const DOWN = 13;
      const RIGHT = 15;
      const A = 0;
      const B = 1;
      const X = 2;
      const Y = 3;
      const R1 = 5;
      const START = 9;
      // Pressed and let go in one go, as soon as the page has looked: a direction held for longer counts as pressed again.
      const press = async (...all) => {
        for (const i of all)
          await p.evaluate(async (i) => {
            for (const on of [true, false]) {
              hold(i, on);
              const had = reads;
              do await new Promise(requestAnimationFrame);
              while (reads === had);
            }
          }, i);
      };
      const on = () =>
        p.evaluate(() => {
          const e = document.activeElement;
          return e.matches(':focus-visible')
            ? (e.dataset.f ?? e.dataset.k ?? e.id + e.className)
            : 'not shown: ' + e.outerHTML.slice(0, 60);
        });
      const is = (f) =>
        p.until((f) => {
          const e = document.activeElement;
          return [e.dataset.f, e.dataset.k, e.id].includes(f);
        }, f);
      // Goes from each control in all four directions, and says which ones nothing leads to.
      const lost = (scope) =>
        p.evaluate(async (scope) => {
          const { steer, reach } = await import('/raw/src/play/steer.ts');
          const at = document.querySelector(scope);
          const was = document.activeElement;
          const all = reach(at);
          const seen = new Set([all[0]]);
          for (const e of seen)
            for (const d of ['up', 'down', 'left', 'right']) {
              if (
                (d === 'left' || d === 'right') &&
                e.matches('select, [role=tab], input[type=range], input[type=number]')
              )
                continue;
              e.focus();
              steer(at, d);
              seen.add(document.activeElement);
            }
          was.focus({ focusVisible: true });
          return all.filter((e) => !seen.has(e)).map((e) => e.dataset.f ?? e.textContent.trim().slice(0, 30));
        }, scope);
      const whole = async (where, scope) => {
        const no = await lost(scope);
        ok(`every control ${where} can be reached` + (no.length ? ': not ' + no.join(', ') : ''), !no.length);
      };
      await p.goto(site + '/play/?live=0');
      await p.waitForSelector('html.ready #go');
      await p.waitForTimeout(400);
      // After a press of the mouse a browser marks no focus that comes by other means.
      await p.mouse.click(5, how.viewport.height - 5);
      await press(UP);
      await p.until(() => /maker/.test(document.activeElement.id + document.activeElement.className));
      const first = await on();
      ok(`up from the shelf is the maker (${first})`, /maker/.test(first));
      await press(UP);
      const nav = await on();
      ok(`then the bar at the top (${nav})`, !/^not shown|maker|go/.test(nav));
      await p.shot('bar');
      if (await p.isVisible('.top .add')) {
        for (let i = 0; i < 9 && !/add/.test(await on()); i++) await press(RIGHT);
        ok('and along it', /add/.test(await on()));
        await press(A);
      } else {
        await press(X);
        await p.waitForSelector('#drawer[open]');
        for (let i = 0; i < 20 && !/Add games/.test(await p.evaluate(() => document.activeElement.textContent)); i++)
          await press(DOWN);
        await press(A);
      }
      ok('Add games opens', await p.until(() => document.querySelector('#drawer').open));
      await whole('in it', '#drawer');
      await press(B);
      await p.until(() => !document.querySelector('#drawer').open);
      await press(DOWN);
      await press(DOWN);
      ok('down leads back to the shelf', await is('go'));
      await press(X);
      await p.waitForSelector('#drawer[open]');
      await whole('of the settings', '#drawer');
      await press(DOWN);
      ok('and what has the focus is marked', !/^not/.test(await on()));
      await p.shot('drawer');
      await press(B);
      await p.until(() => !document.querySelector('#drawer').open);
      await press(Y);
      await p.waitForSelector('#find[open]');
      ok('the search has letters', await is('t'));
      await press(A, UP, A, X, Y);
      ok('which write', (await p.inputValue('#q')) === 't ');
      await p.shot('search');
      await p.waitForSelector('#hits li:nth-child(20)');
      const typing = () => p.evaluate(() => document.querySelector('#find').classList.contains('typing'));
      for (let i = 0; i < 6 && (await typing()); i++) await press(DOWN);
      let behind = 0;
      for (const [way, times] of [
        [DOWN, 12],
        [UP, 9],
      ])
        for (let i = 0; i < times; i++) {
          await press(way);
          behind += !(await p.chosen());
        }
      ok(`what is chosen there stays in sight (${behind} times out of it)`, !behind && !(await typing()));
      for (let i = 0; i < 20 && !(await typing()); i++) await press(UP);
      ok(
        'up from the first are the letters again',
        (await typing()) && (await p.evaluate(() => document.querySelector('#find').scrollTop === 0)),
      );
      await press(DOWN, DOWN, DOWN, DOWN, DOWN);
      await p.waitForTimeout(100);
      const second = await p.evaluate(() =>
        [...document.querySelectorAll('#hits [aria-selected]')].findIndex(
          (e) => e.getAttribute('aria-selected') === 'true',
        ),
      );
      ok(`down from them are the games found (${second})`, second > 0);
      await press(B);
      await p.until(() => !document.querySelector('#find').open);
      await press(A);
      ok('A plays', await p.playing());
      await p.waitForTimeout(300);
      await p.mouse.click(5, 200);
      await press(START);
      await p.waitForSelector('#panel:not([hidden])');
      await p.waitForTimeout(400);
      ok('Menu opens the settings at the game', (await is('tabGame')) && (await on()) === 'tabGame');
      ok(
        'Picture stands between Controls and Sound',
        (await p.evaluate(() =>
          [...document.querySelectorAll('#panel [role=tab]')].map((e) => e.textContent).join(),
        )) === 'Game,Saves,Controls,Picture,Sound',
      );
      for (const t of ['Game', 'Saves', 'Controls', 'Picture', 'Sound']) {
        ok(`${t} has the focus`, await is('tab' + t));
        await whole('of ' + t, '#panel');
        if (t === 'Picture') {
          const at = () => p.getAttribute('#play .divider', 'aria-valuenow');
          const was = +(await at());
          await p.evaluate(() => stick(-1));
          await p.waitForTimeout(700);
          await p.evaluate(() => stick(0));
          ok(`the right stick moves the line (${was} to ${await at()})`, +(await at()) < was);
        }
        await p.shot(t);
        if (t !== 'Sound') await press(R1);
      }
      await press(UP);
      ok('up from the tabs is the bar of the game', await p.evaluate(() => !!document.activeElement.closest('.bar')));
      await press(DOWN);
      ok('and down leads back', await is('tabSound'));
      await press(R1);
      await is('tabGame');
      for (let i = 0; i < 30 && (await on()) !== 'over'; i++) await press(DOWN);
      await press(RIGHT); // beside Start over
      ok('Leave game is there', (await on()) === 'leave');
      await p.shot('leave');
      await press(A);
      ok(
        'and leads to the library',
        await p.until(() => !document.querySelector('#play.shown') && document.querySelector('#go').checkVisibility()),
      );
      await p.waitForTimeout(700);
      // A game that asks for a name.
      await p.setInputFiles('#files', forms);
      await p.waitForSelector('#ask[open]');
      await press(RIGHT, A);
      await p.waitForSelector('#ask .fit-size', { timeout: WAIT + 5000 });
      await whole('of the question for the size', '#ask');
      await press(RIGHT, A);
      await p.waitForSelector('#ask', { state: 'hidden' });
      await p.until(() => /^mine/.test(JSON.parse(sessionStorage['jasm.at'] ?? '{}').id));
      await press(A);
      await p.playing();
      await p.waitForSelector('.ps .ps-row');
      await press(DOWN, A);
      await p.waitForSelector('.ps[data-kind=form]');
      const name = () => p.inputValue('.ps-item.on input');
      await press(A);
      ok('A in a text of the game shows letters', (await p.isVisible('.ps .typer')) && (await is('t')));
      await press(A);
      await p.until(
        () =>
          document.querySelector('.ps-item.on input').value === 'T' &&
          document.querySelector('.ps .typer [data-k=t]').textContent === 't',
      );
      await press(RIGHT, A);
      await p.until(() => document.querySelector('.ps-item.on input').value.length === 2);
      ok(`a capital and then a small one (${await name()})`, (await name()) === 'Ty');
      await p.shot('name');
      await press(X);
      ok('X takes one away', await p.until(() => document.querySelector('.ps-item.on input').value === 'T'));
      await press(B);
      ok(
        'B puts the letters away, and the game is where it was',
        !(await p.locator('.ps .typer').count()) &&
          (await p.isVisible('.ps[data-kind=form]')) &&
          (await name()) === 'T',
      );
      await press(DOWN);
      await p.until(
        () =>
          document.querySelector('.ps-item.on input')?.value === '' && document.activeElement.closest('.ps-item.on'),
      );
      await press(A);
      ok(
        'a number has digits alone',
        await p.until(() => document.querySelector('.ps .typer.number')?.checkVisibility()),
      );
      await press(A);
      ok('which are written', await p.until(() => document.querySelector('.ps-item.on input')?.value === '5'));
      await press(B, B);
      ok('and B goes back in the game', await p.until(() => document.querySelector('.ps').dataset.kind === 'list'));
    }),
  ),
  part('dropped', WIDE, async (p, ok, c) => {
    // Chrome's own drag events, as a file from the desktop gives them.
    const s = await c.newCDPSession(p);
    const txt = top + '/README.md';
    const jar = top + '/web/demo/red-route.jar';
    const drag = (type, file, x = 900, y = 500) =>
      s.send('Input.dispatchDragEvent', { type, x, y, data: { items: [], files: [file], dragOperationsMask: 1 } });
    const hold = async (ms) => {
      for (let i = 0; i < ms / 100; i++) {
        await drag('dragOver', jar, 900 + i, 500);
        await p.waitForTimeout(100);
      }
    }; // it comes again and again while a file is held
    const held = () => p.evaluate(() => document.querySelector('.hero').classList.contains('holding'));
    await p.goto(site);
    await p.waitForTimeout(600);
    await drag('dragEnter', jar);
    await drag('dragOver', jar);
    for (const x of [700, 300, 160, 900]) await drag('dragOver', jar, x, 300);
    ok('a file held over the page changes the first screen', await held()); // the words change in dots, which takes longer on a busy computer
    const told = async () => (await p.isVisible('.held-big')) && !(await p.isVisible('#title'));
    for (let i = 0; i < 12 && !(await told()); i++) {
      if (i > 3) await drag('dragEnter', jar);
      await hold(400);
    } // Chrome sometimes loses a made-up drag; then it comes in again
    ok('to say what to do', await told());
    await p.shot('held');
    await drag('dragCancel', jar);
    ok(
      'taken away, all is as before',
      await p.until(() => !document.querySelector('.hero').classList.contains('holding')),
    );
    await p.waitForTimeout(700);
    ok('with its words', await soon(async () => (await p.isVisible('#title')) && !(await p.isVisible('.held-big'))));
    await p.evaluate(() => scrollTo({ top: 1800, behavior: 'instant' }));
    await drag('dragEnter', jar);
    let y;
    for (let i = 0; i < 10 && y !== 0; i++) {
      await hold(300);
      y = await p.evaluate(() => scrollY);
    }
    ok(`from further down the first screen comes (${y})`, (await held()) && y === 0);
    await drag('dragCancel', jar);
    ok('and goes', await p.until(() => scrollY === 1800));
    await p.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    await drag('dragEnter', txt);
    await drag('dragOver', txt);
    await drag('drop', txt);
    await p.waitForTimeout(700);
    ok(
      'what is no .jar is refused',
      /not a \.jar/.test(await p.textContent('.sign')) && query(p) === '/' && !(await held()),
    );
    await drag('dragEnter', jar);
    await drag('dragOver', jar);
    await drag('drop', jar);
    ok('a dropped .jar is asked about first', /^Open “.+\.jar”\?$/.test(await p.yes()));
    await p.sized();
    ok(
      'a .jar is played',
      (await p.playing()) && /Red Route/.test(await p.textContent('#game-title')) && /game=mine/.test(p.url()),
    );
    ok('and nothing of it was sent', p.archive === 0);
    await p.reload();
    ok('and again after a reload', await p.playing());
    await p.left();
    await p.waitForTimeout(1000);
    ok(
      'behind it is the library',
      await soon(async () => (await p.isVisible('#go')) && (await p.textContent('#name')) === 'Red Route'),
    );
    await p.goto(site);
    await p.waitForTimeout(600);
    let asked = 0;
    p.on('filechooser', () => asked++);
    for (const [x, y] of [
      [900, 500],
      [300, 300],
      [1000, 120],
      [700, 460],
      [100, 700],
    ])
      await p.mouse.click(x, y);
    await p.waitForTimeout(300);
    ok('a click beside the sign asks for no file', !asked && query(p) === '/');
    await p.click('.sign');
    await p.waitForTimeout(300);
    ok('a click on it does', await soon(async () => asked === 1));
    await p.setInputFiles('#jar', [jar, forms]);
    await p.waitForURL(/play/);
    await p.waitForSelector('html.ready #go');
    await p.waitForSelector('#ask[open]');
    ok('of two files only the new one is asked about', /screens\.jar/.test(await p.yes()));
    await p.sized();
    await p.waitForFunction(() => /Added files/.test(document.querySelector('.top nav').textContent)).catch(() => {});
    ok(
      'two files are put on the shelf',
      /Added files/.test(await p.textContent('.top nav')) && !(await p.isVisible('#play.shown')),
    );
  }),
  part('dialog', WIDE, async (p, ok, c) => {
    await c.addInitScript(() => {
      const pad = {
        index: 0,
        id: 'Xbox',
        connected: true,
        mapping: 'standard',
        axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
      };
      globalThis.hold = (i, on) => {
        pad.buttons[i] = { pressed: on, value: +on };
      };
      globalThis.reads = 0;
      navigator.getGamepads = () => {
        reads++;
        return [pad];
      };
    });
    const button = (i) =>
      p.evaluate(async (i) => {
        for (const on of [true, false]) {
          hold(i, on);
          const had = reads;
          do await new Promise(requestAnimationFrame);
          while (reads === had);
        }
      }, i);
    const cell = (f) => p.textContent(`#panel [data-f="${f}"]`);
    const is = (f, t) =>
      p.until(([f, t]) => document.querySelector(`#panel [data-f="${f}"]`)?.textContent === t, [f, t]);
    const open = (f) => p.click(`#panel [data-f="${f}"]`);
    const shut = () => p.until(() => !document.querySelector('#ask').open);
    await p.goto(site + '/play/zuma/?live=0');
    await p.playing();
    await p.click('#glass, .glass', { force: true });
    await p.keyboard.press('Escape');
    await p.click('text=Controls');
    await p.click('[data-f=boardkeyboard]');
    const had = await cell('keyboardsoftl');
    await open('keyboardsoftl');
    await p.waitForSelector('#ask[open]');
    await p.waitForTimeout(300);
    await p.shot('key');
    ok(
      'changing a key opens a dialog of its own',
      /Press a key for Left soft key/.test(await p.textContent('#ask')) &&
        (await p.evaluate(() => {
          const r = document.querySelector('#ask').getBoundingClientRect();
          const b = document.querySelector('#panel .bind').getBoundingClientRect();
          return r.height < 400 && b.height < 60;
        })),
    );
    await p.keyboard.press('Escape');
    ok(
      'Escape closes it and leaves the settings open, and the key as it was',
      (await shut()) && (await p.isVisible('#panel')) && (await cell('keyboardsoftl')) === had,
    );
    ok('back where one was', (await p.evaluate(() => document.activeElement.dataset.f)) === 'keyboardsoftl');
    await open('keyboardsoftl');
    await p.click('#ask >> text=Cancel');
    ok('Cancel does the same', (await shut()) && (await cell('keyboardsoftl')) === had);
    await open('keyboardsoftl');
    await p.keyboard.press('KeyZ');
    ok('a key takes the place', await is('keyboardsoftl', 'Z'));
    await open('keyboardsoftl');
    await p.keyboard.press('Tab');
    ok('so does Tab', await is('keyboardsoftl', 'Tab'));
    await open('keyboardsoftl');
    await p.keyboard.press('Digit5');
    await p.waitForFunction(() => /Use 5/.test(document.querySelector('#ask h2')?.textContent));
    await p.waitForTimeout(250);
    await p.shot('taken');
    await p.keyboard.press('Enter');
    ok(
      'one that has a job asks, and Enter alone changes nothing',
      (await shut()) && (await cell('keyboardsoftl')) === 'Tab',
    );
    await open('keyboardsoftl');
    await p.keyboard.press('Digit5');
    await p.waitForFunction(() => /Use 5/.test(document.querySelector('#ask h2')?.textContent));
    await p.yes();
    ok('and moves when told to', (await is('keyboardsoftl', '5')) && !/(^|, )5/.test(await cell('keyboard5')));
    await open('keyboardsoftl');
    await p.click('#ask >> text=Clear');
    ok('Clear leaves none', await is('keyboardsoftl', 'None'));
    // The controller's half: a button is chosen, then what it does.
    await open('boardpad');
    const does = async (f, t) => is(f, t);
    const now = () =>
      p.evaluate(() => {
        const e = document.activeElement;
        return e.dataset.job ?? e.dataset.f;
      });
    ok(
      'a controller has a drawing and a row for each button',
      (await p.isVisible('.pad-drawing')) && (await p.locator('.pad-rows button').count()) === 15,
    );
    await p.shot('pad');
    await button(2);
    ok('a button leads to its row', (await now()) === 'padb2');
    await button(13);
    ok('down from it is the row below', (await now()) === 'padb4');
    await button(12);
    await button(0);
    await p.waitForSelector('#ask[open]');
    await p.waitForTimeout(250);
    await p.shot('button');
    ok('the dialog begins at the key it works', await soon(async () => (await now()) === 'star'));
    await button(1);
    ok('B leaves it as it was', (await shut()) && (await does('padb2', '*')));
    await button(0);
    await p.waitForSelector('#ask[open]');
    for (const i of [12, 12, 12, 12, 12, 14, 12]) await button(i);
    ok('the keys lie as on a phone', (await now()) === 'softl');
    await button(0);
    ok('A takes one', (await shut()) && (await does('padb2', 'Left soft key')) && (await now()) === 'padb2');
    const on = (k) => p.evaluate((k) => [...document.querySelectorAll(`#play [data-key="${k}"] .pm`)].length, k);
    ok('and the keypad shows it', (await on('star')) === 0 && (await on('softl')) === 2);
    await open('padr');
    await p.click('#ask [data-job=arrows]');
    ok('a stick is changed as one', (await does('padr', 'Arrows')) && (await on('2')) === 0);
    await open('reset');
    await p.yes();
    ok('the controls can be reset', (await does('padb2', '*')) && (await on('2')) === 1);
    await open('boardkeyboard');
    ok('the keyboard too', await is('keyboardsoftl', had));
    await p.click('#panel >> text=Saves');
    await p.click('[data-f=keep]');
    await p.waitForSelector('.moments .moment');
    await p.click('.moments >> text=Delete');
    await p.waitForSelector('#ask[open]');
    await p.waitForTimeout(250);
    await p.shot('delete');
    await button(1);
    ok('a moment is not deleted by B', (await shut()) && (await p.locator('.moments .moment').count()) === 1);
    await p.click('.moments >> text=Delete');
    await p.yes();
    ok('but by Delete', await p.until(() => !document.querySelector('.moments .moment')));
    await p.click('#panel >> text=Game');
    await p.click('[data-f=over]');
    ok('starting over is asked', /Start over/.test(await p.yes()) && (await p.playing()));
    await p.keyboard.press('Escape');
    if (!(await p.isVisible('#panel'))) await p.keyboard.press('Escape');
    await p.click('#panel >> text=Game');
    ok('Automatic names its size', /Automatic, \d+ × \d+/.test(await p.textContent('#panel [data-f=screen] option')));
    await p.selectOption('#panel [data-f=screen]', '176x182');
    ok('a size waits for its button', (await p.isVisible('[data-f=resize]')) && !(await p.isVisible('#ask')));
    await p.locator('.sized', { hasText: 'Screen size' }).scrollIntoViewIfNeeded();
    await p.shot('screen');
    await p.click('[data-f=resize]');
    await p.yes();
    ok('and is kept', await p.until(() => document.querySelector('#panel [data-f=screen]')?.value === '176x182'));
  }),
  // What happens when somebody does not wait: a game is left, or another opened, while it is still on its way.
  part('in a hurry', WIDE, async (p, ok, c) => {
    // Every player there is, with the file it was given, until its worker is ended.
    await c.addInitScript(() => {
      globalThis.players = [];
      const W = Worker;
      globalThis.Worker = class extends W {
        constructor(...a) {
          super(...a);
          if (/\/worker/.test(a[0])) {
            this.is = {};
            players.push(this.is);
          }
        }
        postMessage(m, ...a) {
          if (this.is && m?.t === 'open') this.is.jar = m.jar.byteLength;
          return super.postMessage(m, ...a);
        }
        terminate() {
          if (this.is) this.is.gone = true;
          super.terminate();
        }
      };
    });
    const hold = () => {
      let go;
      p.held = new Promise((ok) => {
        go = ok;
      });
      return () => {
        p.held = null;
        go();
      };
    };
    const alive = () => p.evaluate(() => players.filter((x) => !x.gone && x.jar).length);
    const out = () => p.until(() => document.querySelector('#play').hidden);
    const find = async (name) => {
      await p.keyboard.type(name);
      await p.waitForTimeout(300);
      await p.keyboard.press('Enter');
      await p.waitForTimeout(600);
    };
    // The file comes at the very moment the game is left, which takes the screen half a second.
    p.other = 'bounce-tales'; // this one has another file than the rest
    let go = hold();
    await p.goto(site + '/play/zuma/?live=0');
    await p.waitForSelector('#play.shown');
    await p.waitForTimeout(700);
    await p.leave();
    go();
    await out();
    await p.waitForTimeout(1500);
    ok(
      `a game that is left before it starts does not start any more (${await alive()} running)`,
      (await alive()) === 0,
    );
    // One is left on its way, another is played, and the first one's file comes in the end.
    await find('bounce tales');
    go = hold();
    await p.click('#go');
    await p.waitForSelector('#play.shown');
    await p.waitForTimeout(300);
    await p.leave();
    await out();
    await p.waitForTimeout(600);
    p.held = null;
    await find('zuma');
    await p.click('#go');
    ok('another game plays meanwhile', await p.playing());
    go();
    await p.waitForTimeout(1500);
    await p.keyboard.press('Escape');
    await p.click('#panel >> text=Game');
    await p.click('[data-f=over]');
    await p.yes();
    await p.waitForTimeout(1500);
    ok(
      'starting over runs its own file, not the one that came late',
      (await p.evaluate(() =>
        players
          .filter((x) => !x.gone && x.jar)
          .map((x) => x.jar)
          .join(),
      )) === String(route.length),
    );
    // Twice in a row: the first start gives way.
    await p.evaluate(() => {
      const b = [...document.querySelectorAll('#panel [data-f^=maker]')];
      b[1]?.click();
      b[2]?.click();
      b[0]?.click();
    });
    await p.waitForTimeout(2500);
    ok(`settings changed quickly leave one game running (${await alive()})`, (await alive()) === 1);
  }),
  // What this browser kept may be damaged, or from a version that never was: the player still opens, with what it can use.
  part('damaged', WIDE, async (p, ok) => {
    await p.goto(site + '/play/?live=0');
    await p.waitForSelector('#go');
    await p.evaluate(async () => {
      localStorage.setItem('jasm.prefs', '{');
      localStorage.setItem('jasm.languages', '[1');
      sessionStorage.setItem('jasm.grown', 'no');
      sessionStorage.setItem('jasm.at', '[[');
      const store = await import('/raw/js/store.ts');
      await store.put('kv', 'settings', {
        volume: 'loud',
        look: 'none of these',
        dead: null,
        keyboard: 7,
        pad: 'x',
        speed: -4,
        keypad: 'digits',
      });
      await store.put('kv', 'sources', 'none');
      await store.put('kv', 'keep', 'much');
    });
    await p.reload();
    ok(
      'the library opens',
      await p.until(() => document.querySelector('html.ready') && document.querySelector('#name').textContent),
    );
    await p.click('#go');
    ok('and a game plays', await p.playing());
    for (const [k, v] of [
      ['jasm.grown', '{"a":1}'],
      ['jasm.at', '{"id":4,"section":[],"nth":"x"}'],
      ['jasm.at', '7'],
    ])
      await p.evaluate(([k, v]) => sessionStorage.setItem(k, v), [k, v]);
    await p.evaluate(() => localStorage.setItem('jasm.prefs', '"text"'));
    await p.goto(site + '/play/?live=0');
    ok(
      'also when it is whole, but something else',
      await p.until(() => document.querySelector('html.ready') && document.querySelector('#name').textContent),
    );
  }),
  // What the visitor reads when the Archive is down or sends something else: what happened, and never that the game stopped. The way out stays open.
  part('archive down', { ...WIDE, serviceWorkers: 'block' }, async (p, ok) => {
    const page = '<!doctype html><title>Internet Archive</title><h1>Temporarily offline</h1>';
    const says = (re) =>
      p
        .waitForFunction(
          (re) =>
            document.querySelector('#wait').dataset.state === 'failed' &&
            new RegExp(re).test(document.querySelector('#wait').innerText),
          re,
        )
        .then(
          () => true,
          () => false,
        );
    for (const [what, sick, re] of [
      ['it answers 503', { status: 503, body: page }, 'Archive is not available'],
      ['too many ask it', { status: 429, body: '' }, 'Archive is not available'],
      ['it sends a page in place of the game', { status: 200, body: page }, 'Archive is not available'],
      ['it sends nothing', { status: 200, body: '' }, 'Archive is not available'],
      ['it has the file no more', { status: 404, body: page }, 'does not give out the file of Zuma'],
      ['it sends another file', { status: 200, body: copy }, 'not the right file'],
      ['it sends half of it', { status: 200, body: route.subarray(0, 30000) }, 'not the right file'],
    ]) {
      p.sick = sick;
      await p.goto(site + '/play/zuma/?live=0');
      ok(`${what}: that is what is said`, (await says(re)) && !/stopped|undefined/.test(await p.innerText('#wait')));
    }
    p.sick = null;
    await p.click('.wait-act button');
    ok('Try again fetches it once it is back', await p.playing());
    p.gone = false;
    p.held = new Promise(() => {});
    await p.goto(site + '/play/bounce-tales/?live=0');
    await p.waitForSelector('#play.shown');
    await p.waitForTimeout(600);
    await p.leave();
    ok('a game that never comes can be left', await p.until(() => document.querySelector('#play').hidden));
    await p.goto(site);
    await p.locator('#play').scrollIntoViewIfNeeded();
    ok(
      'the landing page shows a game that is here when the Archive is silent',
      await p
        .waitForFunction(
          () =>
            document.querySelector('#play').dataset.state === 'playing' &&
            /Red Route|Zuma/.test(document.querySelector('#play').innerText),
          null,
          { timeout: WAIT + 10000 },
        )
        .then(
          () => true,
          () => false,
        ),
    );
  }),
  // The letters come late on a slow connection. What is drawn round them has to wait, and is there in the end.
  part('late letters', { ...WIDE, serviceWorkers: 'block' }, async (p, ok, c) => {
    await c.route(/\.woff2$/, async (r) => {
      await new Promise((go) => setTimeout(go, 1500));
      await r.continue().catch(() => {});
    });
    await p.goto(site);
    ok(
      'the streaks at the headline are drawn once its letters are there',
      await p.until(() => {
        const s = document.querySelector('.streaks');
        return s.width && s.getContext('2d').getImageData(0, 0, s.width, s.height).data.some(Boolean);
      }),
    );
  }),
  // A part of the site itself does not come, or a network that wants a sign-in answers with its own page.
  part('site down', { ...WIDE, serviceWorkers: 'block' }, async (p, ok, c) => {
    p.mayMiss = p.mayFail = true;
    const page = (r) => r.fulfill({ contentType: 'text/html', body: '<h1>Sign in to this network</h1>' });
    const gone = (r) => r.abort('connectionfailed');
    const index = /catalog\/\w+\/index\.json$/;
    const wasm = /jasm\.[\w-]+\.wasm$/;
    const names = /catalog\/\w+\/names\.json$/;
    for (const [what, how] of [
      ['does not come', gone],
      ['is another page', page],
      ['has another shape', (r) => r.fulfill({ json: { first: 1 } })],
    ]) {
      await c.route(index, how);
      await p.goto(site + '/play/zuma/?live=0');
      ok(
        `the list ${what}: the library says so`,
        await p.until(() => /did not load/.test(document.querySelector('#sub').textContent)),
      );
      await c.unroute(index);
    }
    await p.click('#sub button');
    ok('and loads again', await p.playing());
    await c.route(names, page);
    await p.goto(site + '/play/?live=0');
    await p.waitForSelector('html.ready', { state: 'attached' });
    await p.keyboard.type('zuma');
    ok(
      'the search says it when the names do not come',
      await p.until(() => /could not be loaded/.test(document.querySelector('#none')?.innerText)),
    );
    await c.unroute(names);
    await c.route(wasm, gone);
    await p.goto(site + '/play/zuma/?live=0');
    ok(
      'without the emulator that is what is said',
      await p.until(() => /emulator did not load/.test(document.querySelector('#wait').innerText)),
    );
    await c.unroute(wasm);
    await p.click('.wait-act button');
    ok('and loading again plays the game', await p.playing());
  }),
  // The browser keeps nothing, or has no room left: games play, and the visitor is told once.
  part('keeps nothing', { ...WIDE, serviceWorkers: 'block' }, async (p, ok) => {
    p.mayFail = true;
    const note = (re) =>
      p
        .waitForFunction(
          (re) =>
            new RegExp(re).test(document.querySelector('.sill-mark').textContent) &&
            !/undefined/.test(document.querySelector('.sill-mark').textContent),
          re,
        )
        .then(
          () => true,
          () => false,
        );
    const left = () => p.until(() => document.querySelector('#play').hidden);
    await p.addInitScript(() => {
      const how = new URLSearchParams(location.search).get('how');
      if (how === 'shut')
        for (const k of ['localStorage', 'sessionStorage', 'indexedDB'])
          Object.defineProperty(globalThis, k, {
            get() {
              throw new DOMException('Access is denied for this document.', 'SecurityError');
            },
          });
      if (how === 'full')
        IDBObjectStore.prototype.put = () => {
          throw new DOMException('Quota exceeded', 'QuotaExceededError');
        };
      if (how === 'never') IDBFactory.prototype.open = () => ({});
      if (how === 'mute')
        globalThis.AudioContext = class {
          constructor() {
            throw new DOMException('no more of them', 'NotSupportedError');
          }
        };
    });
    for (const [how, what, re] of [
      ['shut', 'storage is refused', 'no access to its storage'],
      ['never', 'its database never opens', 'no access to its storage'],
      ['full', 'the disk is full', 'no room left'],
      ['mute', 'there is no sound to be had', ''],
    ]) {
      await p.goto(`${site}/play/zuma/?live=0&how=${how}`);
      ok(`${what}: the game plays`, await p.playing());
      if (re) ok('and it is said', await note(re));
      await p.leave();
      ok('it can be left', await left());
    }
    // A place left off that cannot be read is no reason not to play. One that can be read has to be taken up.
    await p.goto(site + '/play/zuma/?live=0');
    await p.playing();
    await p.waitForTimeout(1200);
    await p.leave();
    await left();
    await p.goto(site + '/play/zuma/?live=0');
    ok('a whole moment is gone on with', await note('Back where you left off'));
    await p.leave();
    await left();
    await p.evaluate(async () => {
      const store = await import('/raw/js/store.ts');
      for (const k of await store.keys('states'))
        await store.put('states', k, { ...(await store.raw('states', k)), data: new Blob([new Uint8Array(3000)]) });
    });
    await p.goto(site + '/play/zuma/?live=0');
    ok('a damaged one is said, and the game begins anew', (await note('could not be read')) && (await p.playing()));
  }),
  // The emulator fails or never comes back, as damaged files make it do. The worker is told to do so here, whatever the emulator can stand by then.
  part('stuck', { ...WIDE, serviceWorkers: 'block' }, async (p, ok, c) => {
    p.mayFail = true;
    await c.route(/\/worker-[\w-]+\.js$/, async (r) => {
      const a = await r.fetch();
      await r.fulfill({
        response: a,
        body:
          (await a.text()) +
          `\n{ const now = performance.now.bind(performance); let fail; performance.now = () => { if (fail === 53) throw new WebAssembly.RuntimeError('unreachable'); if (fail === 55) for (;;); return now(); }; addEventListener('message', ({ data }) => { if (data.t === 'key' && data.down) fail = data.code; }); }`,
      });
    });
    const says = (re) =>
      p
        .waitForFunction(
          (re) =>
            document.querySelector('#wait').dataset.state === 'failed' &&
            new RegExp(re).test(document.querySelector('#wait').innerText),
          re,
          { timeout: WAIT + 15000 },
        )
        .then(
          () => true,
          () => false,
        );
    const out = () => p.until(() => document.querySelector('#play').hidden);
    await p.goto(site + '/play/zuma/?live=0');
    await p.playing();
    await p.keyboard.press('5');
    ok('when the emulator fails it is said', await says('emulator failed'));
    await p.click('.wait-act button');
    ok('and the game can be started again', await p.playing());
    await p.keyboard.press('7');
    await p.waitForTimeout(3500);
    const t = Date.now();
    await p.leave();
    await out();
    ok(`a game that hangs can be left (${Date.now() - t} ms)`, Date.now() - t < (slow ? 15000 : 5000));
    await p.click('#go');
    await p.playing();
    await p.keyboard.press('7');
    ok('and left alone, it is said that it stopped answering', await says('stopped answering'));
    await p.click('.wait-act button >> nth=1');
    ok('which can be left too', await out());
  }),
  // A cover that is no longer wanted and the preview of the same game share one download.
  part('shared', WIDE, async (p, ok) => {
    let go;
    p.held = new Promise((yes) => {
      go = yes;
    });
    await p.goto(site + '/raw/');
    const all = p.evaluate(
      async ({ size, sum }) => {
        const { find } = await import('/raw/js/finder.ts');
        const g = {
          id: 'site/a.jar',
          source: { kind: 'catalog', id: 'site', base: 'https://archive.org/download/x/' },
          file: 'https://archive.org/download/x/a.jar',
          title: 'A',
          size,
          sum,
          screen: '240x320',
        };
        const cover = new AbortController();
        const a = find(g, { signal: cover.signal });
        const b = find(g, { signal: new AbortController().signal });
        const end = (x) =>
          x.then(
            (n) => n.kind ?? 'nothing',
            (e) => e.name,
          );
        setTimeout(() => cover.abort(), 200);
        const ends = Promise.all([end(a), end(b)]);
        const late = new AbortController();
        late.abort();
        return [...(await ends), await end(find({ ...g, id: 'site/b.jar' }, { signal: late.signal }))];
      },
      { size: route.length, sum },
    );
    await p.waitForTimeout(600);
    go();
    const [a, b, late] = await all;
    ok(`whoever gives up is let go (${a})`, a === 'AbortError');
    ok(`and the other still gets the picture (${b})`, b === 'play' || b === 'moving' || b === 'title');
    ok('nobody looks for one that is not wanted from the start', late === 'AbortError');
  }),
  part('only the list', WIDE, async (p, ok) => {
    p.false = Buffer.concat([route.subarray(0, -1), Buffer.from([1])]);
    await p.goto(site + '/play/zuma/?live=0');
    ok(
      'a file that is not the one on the list is not opened',
      await p.until(() => /not the right file/.test(document.querySelector('#wait-say').textContent)),
    );
    ok('nor kept', await p.evaluate(async () => !(await (await import('/raw/js/store.ts')).keys('jars')).length));
    p.false = Buffer.concat([route, route]);
    await p.goto('about:blank');
    await p.goto(site + '/play/zuma/?live=0');
    ok(
      'nor one that is longer',
      await p.until(() => /not the right file/.test(document.querySelector('#wait-say').textContent)),
    );
    p.false = null;
    ok(
      'no address but the Archive’s is asked',
      await p.evaluate(async () => {
        const c = await import('/raw/js/sources/catalog.ts');
        const { answers } = await import('/raw/js/hosts.ts');
        const sum = 'x';
        const size = 9;
        const no = (file, base = 'https://archive.org/download/x/') =>
          c.open({ base }, { file, sum, size }).then(
            () => false,
            (e) => /not from a place/.test(e.message),
          );
        return (
          (
            await Promise.all([
              no('https://example.com/a.jar'),
              no('https://archive.org.example.com/a.jar'),
              no('https://archive.org@example.com/a.jar'),
              no('https://archive.org:8080/a.jar'),
              no('a.jar', 'http://archive.org/'),
              no('a.jar', 'https://example.com/'),
            ])
          ).every(Boolean) &&
          answers('https://ia800100.us.archive.org/x') &&
          !answers('https://notarchive.org/x') &&
          !answers('https://archive.org.example.com/x')
        );
      }),
    );
    // A place that somebody added while that was possible is not asked any more.
    await p.evaluate(async () => {
      const store = await import('/raw/js/store.ts');
      await store.put('kv', 'sources', [
        { id: 'bad', kind: 'github', name: 'bad', repo: 'x/y' },
        { id: 'worse', kind: 'catalog', name: 'worse', url: 'https://example.com/list.json' },
      ]);
    });
    await p.goto(site + '/play/?live=0');
    await p.waitForSelector('html.ready #go');
    await p.waitForTimeout(800);
    ok(
      'places of earlier versions are gone',
      !p.elsewhere.length && !/bad|worse/.test(await p.textContent('.top nav')),
    );
    p.mayBlock = true;
    ok(
      'and the browser itself refuses any other',
      (await p.evaluate(async () => {
        const no = (f) =>
          f().then(
            () => false,
            () => true,
          );
        const script = (s) =>
          new Promise((go) => {
            const e = document.createElement('script');
            Object.assign(e, s);
            e.onerror = () => go(true);
            e.onload = () => go(false);
            document.head.append(e);
            setTimeout(() => go(!globalThis.ran), 500);
          });
        return (
          (await no(() => fetch('https://example.com/a.jar'))) &&
          (await script({ src: 'https://example.com/a.js' })) &&
          (await script({ textContent: 'globalThis.ran = true' }))
        );
      })) && !p.elsewhere.length,
    );
    const r = await p.request.get(site + '/play/');
    const h = r.headers();
    ok(
      'and no other site may show this one in a frame',
      /frame-ancestors 'none'/.test(h['content-security-policy']) && h['x-content-type-options'] === 'nosniff',
    );
  }),
  part('phone', PHONE, async (p, ok) => {
    await p.goto(site + '/play/zuma/');
    ok('a game plays', await p.playing());
    await p.waitForTimeout(500);
    await p.shot('game');
    const share = await p.evaluate(() => document.querySelector('.glass').getBoundingClientRect().width / innerWidth);
    ok(`it is as wide as the phone (${Math.round(share * 100)}%)`, share > 0.94);
    await p.tap('#tune');
    await p.waitForTimeout(500);
    await p.shot('settings');
    await p.tap('text=Controls');
    await p.tap('[data-f=keyboardfire]');
    await p.waitForTimeout(400);
    await p.shot('dialog');
    ok(
      'the dialog fits',
      await soon(
        async () =>
          await p.evaluate(() => {
            const r = document.querySelector('#ask').getBoundingClientRect();
            return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
          }),
      ),
    );
    await p.tap('#ask >> text=Cancel');
    await p.tap('#tune');
    await p.tap('#leave');
    await p.waitForTimeout(1200);
    await p.shot('shelf');
    ok('nothing is wider than the page', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.goto(site);
    await p.waitForTimeout(800);
    await p.shot('landing');
    ok('nor on the landing page', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }),
  part('app', WIDE, async (p, ok, c) => {
    await p.goto(site + '/play/?live=0');
    await p.waitForSelector('html.ready #go');
    const cdp = await c.newCDPSession(p);
    const { errors, url } = await cdp.send('Page.getAppManifest');
    const m = await p.evaluate(async (u) => {
      const d = await (await fetch(u)).json();
      const at = (x) => new URL(x, u).href;
      const icons = await Promise.all(d.icons.map((i) => fetch(at(i.src)).then((r) => r.ok)));
      return {
        start: at(d.start_url),
        scope: at(d.scope),
        file: at(d.file_handlers[0].action),
        icons: icons.every(Boolean),
      };
    }, url);
    ok(
      'the manifest is right',
      !errors.length && m.icons && m.scope === site + '/' && m.start === site + '/play/' && m.file === m.start,
    );
    const { installabilityErrors: no } = await cdp.send('Page.getInstallabilityErrors');
    const other = no.filter((e) => e.errorId !== 'in-incognito'); // every page of this check is a private one
    ok('Chrome would install it' + (other.length ? ': ' + other.map((e) => e.errorId).join(' ') : ''), !other.length);
    await p.click('.top .menu');
    ok(
      'the settings are silent about it until the browser is ready',
      !(await p.locator('#drawer .install button').count()),
    );
    await p.evaluate(() =>
      dispatchEvent(
        Object.assign(new Event('beforeinstallprompt'), {
          prompt() {
            globalThis.asked = true;
          },
          userChoice: new Promise(() => {}),
        }),
      ),
    );
    await p.shot('install');
    await p.click('#drawer .install button');
    ok('then Install asks its question', await p.evaluate(() => globalThis.asked === true));
    await p.evaluate(() => dispatchEvent(new Event('appinstalled')));
    ok('and they say when it is done', /is installed/.test(await p.textContent('#drawer .install')));
    await p.shot('installed');
  }),
  ...[
    ['upscalers', WIDE],
    ['upscalers on a phone', PHONE],
  ].map(([name, how]) =>
    part(name, how, async (p, ok) => {
      // Safari runs a worker's own file a second time when a part it loads later imports from it, and that copy has no game.
      const built = path.join(import.meta.dirname, '../web/dist/_astro');
      const names = fs.readdirSync(built).filter((f) => f.endsWith('.js'));
      ok(
        'nothing imports a worker’s own file',
        !names.some((f) =>
          /from\s*["']\.\/(worker|opener|speaker|\w+-worker)-/.test(fs.readFileSync(path.join(built, f), 'utf8')),
        ),
      );
      // What a place on the screen looks like, as a number.
      const print = async (el) =>
        createHash('sha256')
          .update(await el.screenshot())
          .digest('hex');
      const fresh = async (el, seen) => {
        for (let i = 0; i < 40; i++) {
          const n = await print(el);
          if (!seen.has(n)) {
            seen.add(n);
            return;
          }
          await p.waitForTimeout(100);
        }
      };
      const drag = async (el, from, to) => {
        const r = await el.boundingBox();
        const y = r.y + r.height * 0.3;
        await p.mouse.move(r.x + r.width * from, y);
        await p.mouse.down();
        await p.mouse.move(r.x + r.width * to, y, { steps: 5 });
        await p.mouse.up();
      };
      await p.goto(site);
      const halves = p.locator('.picture .halves');
      const now = p.locator('.picture .chooser-now');
      const slider = p.locator('.picture .divider');
      const at = async () => +(await slider.getAttribute('aria-valuenow'));
      await halves.scrollIntoViewIfNeeded();
      await p.until(() => document.querySelector('.made canvas').width > 1000);
      await p.waitForTimeout(800);
      await p.shot('compared');
      if (how === WIDE) {
        await p.setViewportSize({ width: 1280, height: 640 });
        ok(
          'the picture and all that changes it fit a small laptop’s window',
          await p.evaluate(
            () =>
              document.querySelector('.picture').offsetHeight <=
                innerHeight - document.querySelector('.bar, header').offsetHeight &&
              ['.upscalers', '.part'].every(
                (q) =>
                  document.querySelector(q).getBoundingClientRect().left >=
                  document.querySelector('.halves').getBoundingClientRect().right,
              ),
          ),
        );
        await p.setViewportSize(WIDE.viewport);
        await p.waitForTimeout(300);
      }
      const count = await p.locator('.picture [role=option]').count();
      const seen = new Set();
      const view = await p.locator('.whole i').getAttribute('style');
      for (let i = 0; i < count; i++) {
        await fresh(halves, seen);
        await p.click('.picture .chooser > .key:nth-of-type(3)');
      }
      ok(`the landing page has seven, each its own picture (${seen.size})`, count === 7 && seen.size === 7);
      ok(
        'going through them leaves the line and the part shown',
        (await at()) === 50 &&
          (await p.locator('.whole i').getAttribute('style')) === view &&
          /^ScaleFX/.test(await now.textContent()),
      );
      await now.click();
      await p.waitForTimeout(100);
      await p.shot('list');
      await p.keyboard.press('x');
      await p.keyboard.press('Enter');
      ok(
        'the list is worked with the keyboard',
        /^xBR/.test(await now.textContent()) &&
          (await p.locator('.picture .chooser-list').isHidden()) &&
          (await now.evaluate((e) => e === document.activeElement)),
      );
      await now.click();
      await p.locator('.picture h3').click();
      ok('and goes at a press beside it', await p.locator('.picture .chooser-list').isHidden());
      await drag(halves, 0.7, 0.25);
      ok('the line goes where it is dragged', Math.abs((await at()) - 25) < 2);
      await slider.focus();
      await p.keyboard.press('ArrowRight');
      ok('and by the arrow keys', Math.abs((await at()) - 27) < 2);
      await p.click('[data-zoom="4"]');
      await drag(p.locator('.whole'), 0.5, 0.8);
      await p.waitForTimeout(300);
      await p.shot('close');
      ok(
        'a zoom and the map show another part',
        (await p.locator('.whole i').getAttribute('style')) !== view &&
          (await p
            .locator('.halves > img')
            .evaluate((e) => e.getBoundingClientRect().right >= e.parentElement.getBoundingClientRect().right - 1)),
      );
      // A setting kept from when the site had a network of its own.
      await p.evaluate(async () => {
        const store = await import('/raw/js/store.ts');
        await store.put('kv', 'settings', { look: 'detail', strength: 0.5, tier: 'high' });
      });
      await p.goto(site + '/play/zuma/?live=0');
      await p.playing();
      await p.waitForTimeout(500);
      await p.keyboard.press('Escape');
      await p.click('#panel [data-f=tabPicture]');
      const mine = p.locator('#panel .chooser-now');
      const over = p.locator('#play .halves');
      const split = p.locator('#play .divider');
      ok('the old setting becomes ScaleFX-Hybrid', /^ScaleFX-Hybrid1 of 8/.test(await mine.textContent()));
      ok(
        'the held game is compared with the original',
        (await over.evaluate((e) => e.offsetHeight > 0 && e.offsetHeight === e.parentElement.offsetHeight)) &&
          (await p.isVisible('#halved')),
      );
      await p.waitForTimeout(500);
      await p.shot('settings');
      await split.evaluate((e) => {
        e.style.opacity = 0;
      });
      await split.focus();
      await p.keyboard.press('Home');
      const whole = await print(over);
      await p.keyboard.press('End');
      const own = await print(over);
      ok('the line has the original on its left', whole !== own);
      await split.evaluate((e) => {
        e.style.opacity = '';
      });
      const says = [];
      for (let i = 0; i < 8; i++) {
        says.push(await p.textContent('#said'));
        if (/^The pixels/.test(says.at(-1)))
          ok('the original is not compared with itself', (await over.isHidden()) && (await p.isHidden('#halved')));
        await p.click('#panel [data-f=look-after]');
        await p.waitForTimeout(300);
      }
      ok(
        'the settings have eight, and all of them work here',
        new Set(says).size === 8 && !says.some((t) => /is shown/.test(t)),
      );
      await mine.click();
      await p.waitForTimeout(100);
      await p.shot('settings-list');
      await p.keyboard.press('Escape');
      ok(
        'Escape closes the list and not the settings',
        (await p.locator('#panel .chooser-list').isHidden()) && (await p.isVisible('#panel')),
      );
      await mine.click();
      await p.click('#panel [data-f=lookxbr]');
      await p.waitForTimeout(200);
      ok(
        'a choice from the list is used',
        /^xBR/.test(await mine.textContent()) && /xBR|Hyllian/.test(await p.textContent('#said')),
      );
      await p.click('#panel [data-f=tabSound]');
      ok('the line goes with its settings', await over.isHidden());
      await p.click('#panel [data-f=tabPicture]');
      await p.keyboard.press('Escape');
      await p.waitForTimeout(400);
      ok(
        'and with the settings, and the game goes on',
        await soon(
          async () =>
            (await over.isHidden()) &&
            !(await p.evaluate(() => document.querySelector('#play').classList.contains('held'))),
        ),
      );
    }),
  ),
  part('storage', { ...WIDE, disk: true }, async (p, ok) => {
    await p.goto(site + '/404.html');
    ok(
      'large values are read back, all of them',
      await p.evaluate(async () => {
        const s = await import('/raw/js/store.ts');
        const of = (n) => {
          const a = new Uint8Array(n);
          for (let i = 0; i < n; i += 65536) crypto.getRandomValues(a.subarray(i, i + 65536));
          return a.buffer;
        };
        const sizes = [1e3, 7e4, 3e5, 1e6, 5e6];
        await Promise.all(sizes.map((n) => s.put('states', 'big/' + n, of(n))));
        const all = Promise.all([
          ...sizes.map((n) => s.raw('states', 'big/' + n).then((v) => v.byteLength === n)),
          s.under('states', 'big/', () => true).then((v) => v.length === sizes.length),
          s
            .change('states', 'big/1000000', () => 1)
            .then(() => s.raw('states', 'big/1000000'))
            .then((v) => v === 1),
        ]);
        return Promise.race([all.then((v) => v.every(Boolean)), new Promise((no) => setTimeout(no, 5000, false))]);
      }),
    );
    // A game kept from the last visit, and a file left by the landing page for the player, both large.
    await p.goto(site);
    await p.evaluate(() => {
      const s = document.querySelector('#play');
      s.scrollIntoView();
    });
    ok(
      'a game plays on the first visit',
      await p.until(() => document.querySelector('#play').dataset.state === 'playing'),
    );
    await p.evaluate(async () => {
      const s = await import('/raw/js/store.ts');
      await s.put('kv', 'dropped', [{ name: 'large.jar', bytes: new Uint8Array(5e6).buffer }]);
      sessionStorage.setItem('jasm.dropped', '1');
    });
    await p.goto(site + '/play/');
    ok(
      'the player opens with a large file handed over',
      await p.until(() => document.documentElement.classList.contains('ready')),
    );
    await p.goto(site);
    await p.locator('#play').scrollIntoViewIfNeeded();
    ok(
      'and a game plays on the next visit',
      await p.until(() => document.querySelector('#play').dataset.state === 'playing'),
    );
  }),
  // Safari's engine: every page of a browser started like this is a private window.
  part('private Safari', { ...WIDE, apple: true }, async (p, ok) => {
    await p.goto(site + '/play/zuma/?live=0');
    ok('a game plays', await p.playing());
    await p.waitForTimeout(700);
    await p.keyboard.press('Escape');
    await p.click('#panel [data-f=tabSaves]');
    await p.click('[data-f=keep]');
    ok('a moment is kept', await p.until(() => document.querySelectorAll('.moments .moment').length === 1));
    ok('with its picture', await p.until(() => document.querySelector('.moments img').naturalWidth > 0));
    await p.click('.moments .moment');
    await p.yes();
    ok(
      'and can be gone back to',
      (await p.playing()) &&
        (await p.until(() => /Back at the saved/.test(document.querySelector('.sill-mark').textContent))),
    );
    await p.left();
    await p.waitForTimeout(1200);
    await p.goto(site + '/play/?live=0');
    await p.waitForSelector('html.ready #go');
    ok(
      'the game is among the recent ones',
      /Recent/.test(await p.textContent('.top nav')) && (await p.textContent('#name')).trim() === 'Zuma',
    );
    await p.click('#go');
    ok(
      'and goes on where it was left',
      (await p.playing()) &&
        (await p.until(() => /Back where you left/.test(document.querySelector('.sill-mark').textContent))),
    );
    ok(
      'a write that fails says so',
      /Error|refused/.test(
        await p.evaluate(async () => {
          const s = await import('/raw/js/store.ts');
          const was = IDBObjectStore.prototype.put;
          IDBObjectStore.prototype.put = function (v, k) {
            return was.call(this, new Blob(['x']), k);
          };
          try {
            return await s.put('kv', 'x', { a: 1 }).then(() => 'kept', String);
          } finally {
            IDBObjectStore.prototype.put = was;
          }
        }),
      ),
    );
  }),
  part('moved', { ...WIDE, disk: true }, async (p, ok) => {
    // A game that was played, kept a moment, and then left the list under its old name; and one of which nothing is known any more.
    await p.goto(site + '/play/zuma/?live=0');
    await p.playing();
    await p.waitForTimeout(600);
    await p.keyboard.press('Escape');
    await p.click('#panel [data-f=tabSaves]');
    await p.click('[data-f=keep]');
    await p.waitForSelector('.moments .moment');
    await p.keyboard.press('Escape');
    await p.left();
    await p.waitForTimeout(900);
    await p.evaluate(async () => {
      const s = await import('/raw/js/store.ts');
      const [[k, g]] = await s.under('games', 'seen/', () => true);
      const old = 'archive/Old/Gone.jar';
      const all = await s.under('states', g.id + '/', () => true);
      for (const [n, v] of all) {
        await s.put('states', old + n.slice(g.id.length), v);
        await s.del('states', n);
      }
      await s.put('jars', old, await s.raw('jars', g.id));
      await s.put('saves', old, new Uint8Array([1, 2, 3]));
      await s.put('games', 'seen/' + old, { ...g, id: old, title: 'Gone', file: 'Old/Gone.jar', last: Date.now() });
      await s.put('games', 'seen/archive/Old/Lost.jar', {
        ...g,
        id: 'archive/Old/Lost.jar',
        title: 'Lost',
        file: 'Old/Lost.jar',
        sum: undefined,
        last: Date.now() + 5,
      });
      await s.del('games', k);
      await s.del('jars', g.id);
      await s.del('saves', g.id);
      sessionStorage.clear();
      return g.id;
    });
    await p.goto(site + '/play/?live=0');
    await p.waitForSelector('html.ready #go');
    const name = (await p.textContent('#name')).trim();
    ok(
      `a game that left the list is still among the recent ones (${name})`,
      name === 'Gone' && /Recent/.test(await p.textContent('.top nav')),
    );
    const asked = p.archive;
    await p.goto(site + '/play/zuma/?live=0');
    ok('the entry that is the same file plays without another download', (await p.playing()) && p.archive === asked);
    const kept = await p.evaluate(async () => {
      const s = await import('/raw/js/store.ts');
      const seen = await s.under('games', 'seen/', () => true);
      const now = seen.find(([, g]) => g.title !== 'Lost')[1];
      return {
        n: seen.length,
        old: (
          await Promise.all(
            ['jars', 'saves', 'states'].map(async (t) =>
              (await s.keys(t)).filter((k) => /Gone/.test(k)).map((k) => t + ' ' + k),
            ),
          )
        ).flat(),
        save: (await s.raw('saves', now.id))?.length,
        moments: (await s.under('states', now.id + '/', () => true)).length,
        jar: !!(await s.raw('jars', now.id)),
        sum: now.sum,
      };
    });
    ok(
      `and has its save, its moments and its file (${JSON.stringify(kept)})`,
      kept.n === 2 && !kept.old.length && kept.save > 0 && kept.moments >= 1 && kept.jar && !!kept.sum,
    );
    await p.waitForTimeout(500);
    await p.keyboard.press('Escape');
    await p.click('#panel [data-f=tabSaves]');
    await p.click('.moments .moment >> nth=0');
    await p.yes();
    ok('from its moment too', (await p.playing()) && !(await p.isVisible('#wait b')));
    // Left off at a size the list has corrected since.
    await p.left();
    await p.waitForTimeout(1200);
    const size = await p.evaluate(async () => {
      const s = await import('/raw/js/store.ts');
      const all = (await s.under('states', '', () => true)).filter(([, x]) => x.auto);
      for (const [k, x] of all) await s.put('states', k, { ...x, size: '100x100' });
      return all.length;
    });
    await p.click('#go');
    ok(
      'a place left off at another size is not gone back to',
      size === 1 &&
        (await p.playing()) &&
        (await p.until(() => /right size/.test(document.querySelector('.sill-mark').textContent))),
    );
    ok(
      'but kept',
      (await p.evaluate(
        async () =>
          (await (await import('/raw/js/store.ts')).under('states', '', () => true)).filter(
            ([, x]) => !x.auto && x.size === '100x100',
          ).length,
      )) === 1,
    );
    await p.shot('size');
  }),
  part('offline', WIDE, async (p, ok, c) => {
    await p.goto(site + '/play/zuma/');
    await p.playing();
    await p.evaluate(() => caches.open('another-site')); // others may live at the same origin
    const kept = async () => {
      for (let i = 0; i < 60; i++) {
        if (
          await p.evaluate(
            async () =>
              !!navigator.serviceWorker.controller &&
              (await caches.keys()).filter((k) => k.startsWith('jasm-')).length === 1,
          )
        )
          return true;
        await p.waitForTimeout(250);
      }
      return false;
    };
    ok('the first visit keeps the player', await kept());
    const names = await p.evaluate(async () => {
      const all = await caches.keys();
      return [all, (await (await caches.open(all.find((k) => k.startsWith('jasm-')))).keys()).map((q) => q.url)];
    });
    ok(
      'the emulator with it',
      names[1].some((u) => /jasm\.[\w-]+\.wasm$/.test(u)),
    );
    ok('and leaves what other sites keep', names[0].includes('another-site'));
    await p.goto('about:blank');
    await c.setOffline(true);
    p.gone = true;
    const asked = p.archive;
    await p.goto(site + '/play/zuma/');
    ok('without a connection the game plays', await p.playing());
    await p.left();
    await p.waitForTimeout(800);
    ok('and the library is there', await soon(async () => (await p.isVisible('#go')) && p.archive === asked));
    await p.goto('about:blank');
    await p.goto(site + '/');
    await p.waitForSelector('html.ready #go');
    ok('the landing page’s address opens the library then', query(p) === '/play/');
    const first = await c.newPage();
    await first.goto(site + '/play/?live=0');
    await first.waitForSelector('html.ready #go'); // as an app that was just opened
    ok(
      'which begins with the games that are here',
      (await first.textContent('#name')).trim() === 'Zuma' && /Downloaded/.test(await first.textContent('.top nav')),
    );
    if (shots) await first.screenshot({ path: shots + '/offline-library.png' });
    await first.close();
    await p.goto('about:blank');
    await p.goto(site + '/play/metal-slug/');
    ok(
      'a game that is not here says so',
      await p.until(() =>
        /No connection/.test(
          document.querySelector('#wait-say').textContent + document.querySelector('#sub').textContent,
        ),
      ),
    );
  }),
]);
await b.close();
await safari?.close();
console.log(
  'seconds:',
  took
    .sort((a, b) => b[1] - a[1])
    .map(([n, s]) => `${n} ${s}`)
    .join(', '),
);
console.log(`${good} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
