// Checks the site in Chrome: the landing page, the library, the game view, links old and new, files
// of one's own, the phone's own screens, and play without a connection. The Internet Archive is
// played by this script, which answers every request with Red Route, so nothing is fetched from it.
// usage: python3 tools/selftest.py --screens .blood/screens.jar
//        node tools/serve.mjs 8123 &   node tools/app.mjs [http://localhost:8123] [--shots DIR]
// Needs playwright-core (npm i --prefix tools/rivals playwright-core) and Chrome.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from './rivals/node_modules/playwright-core/index.mjs';
const args = process.argv.slice(2), shots = args.includes('--shots') ? args.splice(args.indexOf('--shots'), 2)[1] : null, site = args[0] ?? 'http://localhost:8123';
const top = path.join(import.meta.dirname, '..'), route = fs.readFileSync(top + '/web/demo/red-route.jar'), forms = top + '/.blood/screens.jar';
const b = await chromium.launch({ channel: 'chrome', headless: true });
let good = 0, bad = 0;
const WIDE = { viewport: { width: 1440, height: 900 } }, PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };

/** One part of the check, in a browser of its own; the parts run side by side. */
async function part(name, how, f) {
  const c = await b.newContext(how), p = await c.newPage(), said = [];
  c.setDefaultTimeout(15000);
  const ok = (what, v) => { v ? good++ : bad++; console.log(v ? 'ok  ' : 'FAIL', `${name}: ${what}`); };
  p.on('pageerror', (e) => said.push(e.message)); p.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(site)) said.push(`${r.status()} ${r.url()}`); });
  p.archive = 0;
  await c.route('https://archive.org/**', async (r) => {
    const u = decodeURIComponent(r.request().url()), headers = { 'access-control-allow-origin': '*' }; p.archive++;
    if (p.gone) return r.abort('internetdisconnected');
    if (u.includes('/metadata/')) return r.fulfill({ headers, json: u.endsWith('/shelf') ? { metadata: { title: 'A shelf' }, files: [{ name: 'Two Words.jar', size: '1' }, { name: 'Other.jar', size: '1' }] } : {} });
    await new Promise((go) => setTimeout(go, 100));
    return r.fulfill({ headers, body: route });
  });
  p.shot = (n) => shots && p.screenshot({ path: `${shots}/${name}-${n}.png` });
  p.until = (g, a) => p.waitForFunction(g, a).then(() => true, () => false);
  // The bar goes after two seconds and comes back for a pointer near the top.
  p.leave = async () => { await p.mouse.move(700, 20); await p.locator('#leave').click(); };
  p.playing =() => p.until(() => document.querySelector('#play.shown #wait.gone'));
  try { await f(p, ok, c); } catch (e) { ok(e.message.split('\n')[0], false); await p.shot('fault'); }
  ok('no errors on the page' + (said.length ? ': ' + [...new Set(said)].join('; ').slice(0, 300) : ''), !said.length);
  await c.close();
}
const query = (p) => { const u = new URL(p.url()); return u.pathname + u.search; };

await Promise.all([
  part('landing', WIDE, async (p, ok) => {
    await p.goto(site); await p.shot('top');
    await p.locator('#play').scrollIntoViewIfNeeded();
    ok('a game plays by itself', await p.until(() => document.querySelector('#play').dataset.state === 'playing'));
    await p.shot('game');
    for (const q of ['#features', '#speed', '#start', '.foot']) { await p.evaluate((x) => document.querySelector(x).scrollIntoView(), q); await p.waitForTimeout(500); }
    ok('its links lead to games that are there', await p.evaluate(async () => {
      const { GAMES } = await import('/landing/art/ride.js'), sources = await import('/js/sources/index.js');
      const all = new Set((await sources.list({ id: 'archive', kind: 'catalog', url: '/catalog/archive.json' })).map((g) => g.slug));
      return GAMES.length > 5 && GAMES.every((g) => all.has(new URL(g.href, location.href).searchParams.get('game')));
    }));
    await p.evaluate(() => scrollTo(0, 0)); await p.click('.hero .cta'); await p.waitForSelector('#go');
    ok('Open player opens the library', query(p) === '/play/');
  }),
  part('library', WIDE, async (p, ok) => {
    await p.goto(site + '/play/');
    ok('the game in the middle plays', await p.until(() => document.querySelector('.board.live')));
    await p.shot('shelf');
    const name = await p.textContent('#name');
    await p.click('#go');
    ok('Play takes it over', await p.playing());
    const at = query(p); ok(`its address is short (${at})`, /^\/play\/\?game=[a-z0-9-]+$/.test(at));
    await p.waitForTimeout(500); await p.shot('game');
    await p.keyboard.press('Escape'); ok('Escape opens the settings', await p.isVisible('#panel')); await p.keyboard.press('Escape');
    await p.leave(); await p.waitForTimeout(1200);
    ok('leaving puts the library back', query(p) === '/play/' && await p.textContent('#name') === name && await p.isVisible('#go'));
    await p.goForward(); ok('the way forward opens the game again', await p.playing() && query(p) === at);
    await p.goBack(); await p.waitForTimeout(1200); ok('the way back leaves it', query(p) === '/play/' && await p.isVisible('#go'));
    await p.keyboard.press('ArrowRight'); await p.waitForTimeout(600); ok('an arrow moves along', await p.textContent('#name') !== name);
    await p.keyboard.type('zuma'); await p.waitForTimeout(300); await p.keyboard.press('Enter'); await p.waitForTimeout(600);
    ok('typing searches', await p.textContent('#name') === 'Zuma');
    await p.click('.menu'); ok('Settings tell what is kept', await p.until(() => /games? takes? /.test(document.querySelector('#drawer').textContent)));
    await p.click('text=500 MB'); await p.waitForTimeout(300); await p.shot('settings');
    ok('and change the limit', await p.evaluate(async () => (await import('/js/keep.js')).limit()) === 500);
    await p.click('text=Remove downloaded games'); ok('and remove them', await p.until(() => /None yet/.test(document.querySelector('#drawer').textContent)));
  }),
  part('links', WIDE, async (p, ok, c) => {
    const n = await c.newPage(); n.until = p.until;
    for (const [what, to, title, then] of [
      ['a game', '/play/?game=zuma', 'Zuma', '/play/?game=zuma'],
      ['a game, as addresses were before', '/play/#/play/bounce-tales', 'Bounce Tales', '/play/?game=bounce-tales'],
      ['a game elsewhere', '/play/?game=two-words&from=archive.org%2Fdetails%2Fshelf', 'Two Words', '/play/?game=two-words&from=archive.org%2Fdetails%2Fshelf'],
      ['a game elsewhere, as before', '/play/#/play/other?from=archive.org%2Fdetails%2Fshelf', 'Other', '/play/?game=other&from=archive.org%2Fdetails%2Fshelf'],
    ]) {
      await p.goto('about:blank'); await p.goto(site + to);
      ok(what, await p.playing() && await p.textContent('#game-title') === title && query(p) === then);
    }
    await p.leave(); await p.waitForTimeout(1000); await p.shot('guest');
    ok('its shelf is shown behind it', await p.textContent('#name') === 'Other');
    await p.goto('about:blank'); await p.goto(site + '/play/?game=x&from=archive.org%2Fdetails%2Fnothing');
    ok('a source that is gone is said', await p.until(() => /no item called/.test(document.querySelector('#sub').textContent)));
  }),
  part('files', WIDE, async (p, ok) => {
    await p.addInitScript(() => { Object.defineProperty(window, 'launchQueue', { value: { setConsumer(f) { window.launched = f; } } }); });
    await p.goto(site + '/play/'); await p.waitForSelector('#go');
    await p.setInputFiles('#files', forms);
    ok('an added file is on the shelf', await p.until(() => document.querySelector('.board') && /^mine/.test(JSON.parse(sessionStorage['jasm.at'] ?? '{}').id)));
    await p.click('#go'); ok('it plays', await p.playing());
    ok('the phone’s own screens are part of the page', await p.until(() => { const r = document.querySelector('#holder > .ps:not([hidden])')?.getBoundingClientRect(), g = document.querySelector('.glass').getBoundingClientRect(); return r && Math.abs(r.width - g.width) < 2 && Math.abs(r.height - g.height) < 2; }));
    await p.waitForTimeout(600); await p.shot('form');
    await p.click('.ps-row >> nth=1'); await p.waitForTimeout(500); await p.click('.sill [data-key=softl]');
    ok('a soft key opens their menu', await p.until(() => document.querySelector('.ps-menu')?.textContent)); await p.waitForTimeout(300); await p.shot('menu');
    await p.leave(); await p.waitForTimeout(1000);
    await p.evaluate(async () => { const f = new File([await (await fetch('/demo/red-route.jar')).arrayBuffer()], 'Red Route.jar'); launched({ files: [{ getFile: async () => f }] }); });
    ok('a file opened with the installed app plays', await p.playing() && /Red Route/.test(await p.textContent('#game-title')));
    await p.reload(); ok('and again after a reload', await p.playing());
  }),
  part('taken over', WIDE, async (p, ok) => {
    // The preview draws the phone's own screens into the picture; whoever takes it over gets them as part of the page.
    await p.goto(site + '/play/?live=0'); await p.waitForSelector('html.ready #go');
    const late = await p.evaluate(() => { const early = new Set([...document.querySelectorAll('link[rel=modulepreload], script[src]')].map((l) => l.href || l.src)); return performance.getEntriesByType('resource').map((e) => e.name).filter((u) => /\.js$/.test(u) && !early.has(u)); });
    ok('its modules are all asked for at once' + (late.length ? ': not ' + late.join(' ') : ''), !late.length);
    ok('a running preview hands its screens over', await p.evaluate(async (jar) => {
      const { Player } = await import('/js/player.js'), { Screens } = await import('/js/screens.js'), core = await import('/js/core.js');
      await core.load(() => fetch('/bin/jasm.wasm'));
      const box = document.createElement('div'); document.body.append(box);
      const g = new Player(box, { jar: new Uint8Array(jar).buffer, width: 240, height: 320, silent: true, can: 0, look: { look: 'pixels' } }), s = new Screens(box, g);
      await new Promise((go) => g.addEventListener('lively', go, { once: true }));
      const before = s.root.hidden; g.allow({ screens: true });
      for (let i = 0; i < 60 && s.root.hidden; i++) await new Promise((go) => setTimeout(go, 50));
      return before && !s.root.hidden;
    }, [...fs.readFileSync(forms)]));
  }),
  part('controller', WIDE, async (p, ok, c) => {
    // A made-up controller and display, and the emulator's worker within reach, to send what a game would.
    await c.addInitScript(() => {
      const pad = { index: 0, id: 'Xbox', connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), vibrationActuator: { playEffect: async (kind, o) => { test.rumbled = o.duration; } } };
      globalThis.test = { pad, lit: 0, workers: [], hold: (i, on) => { pad.buttons[i] = { pressed: on, value: +on }; } };
      navigator.getGamepads = () => [pad];
      Object.defineProperty(navigator, 'wakeLock', { value: { request: async () => { test.lit++; const l = new EventTarget(); l.release = async () => { test.lit--; l.dispatchEvent(new Event('release')); }; return l; } } });
      const W = Worker; globalThis.Worker = class extends W { constructor(...a) { super(...a); if (/worker\.js/.test(a[0]) && !/finder/.test(a[0])) test.workers.push(this); } };
      test.say = (data) => test.workers.at(-1).onmessage({ data });
    });
    const press = async (i, ms = 80) => { await p.evaluate((n) => test.hold(n, true), i); await p.waitForTimeout(ms); await p.evaluate((n) => test.hold(n, false), i); await p.waitForTimeout(80); };
    await p.goto(site + '/play/?game=zuma&live=0'); ok('a game plays', await p.playing());
    ok('the display stays on', await p.evaluate(() => test.lit) === 1);
    await press(0); await p.evaluate(() => { test.say({ t: 'buzz', ms: 90 }); test.say({ t: 'url', url: 'https://example.com/more' }); });
    ok('the controller rumbles', await p.evaluate(() => test.rumbled) === 90);
    ok('a page the game asks for is offered, not opened', /example\.com/.test(await p.textContent('.sill-mark')) && c.pages().length === 1);
    await press(16); ok('its middle button opens the settings, and the display may go off', await p.isVisible('#panel') && await p.evaluate(() => test.lit) === 0);
    const at = () => p.evaluate(() => document.activeElement.dataset.f);
    const first = await at(); await press(13, 900); const far = await at();
    ok(`a held direction goes on (${first} to ${far})`, await p.evaluate(([a, b]) => { const all = [...document.querySelectorAll('#panel :is(button, input, summary)')].filter((x) => x.checkVisibility()).map((x) => x.dataset.f); return all.indexOf(b) - all.indexOf(a) > 2; }, [first, far]));
    for (let i = 0; i < 4; i++) await press(5);
    await p.focus('#panel input[type=range]'); const was = +await p.inputValue('#panel input[type=range]'); await press(14);
    ok('left and right move a slider', +await p.inputValue('#panel input[type=range]') < was && await at() === 'volume');
    await press(1); await p.waitForTimeout(500); ok('and B goes back to the game', !await p.isVisible('#panel') && await p.evaluate(() => test.lit) === 1);
    await p.leave(); await p.waitForTimeout(1200); ok('left, nothing keeps the display on', await p.evaluate(() => test.lit) === 0);
  }),
  part('phone', PHONE, async (p, ok) => {
    await p.goto(site + '/play/?game=zuma'); ok('a game plays', await p.playing());
    await p.waitForTimeout(500); await p.shot('game');
    const share = await p.evaluate(() => document.querySelector('.glass').getBoundingClientRect().width / innerWidth);
    ok(`it is as wide as the phone (${Math.round(share * 100)}%)`, share > 0.94);
    await p.tap('#tune'); await p.waitForTimeout(500); await p.shot('settings'); await p.tap('#tune');
    await p.tap('#leave'); await p.waitForTimeout(1200); await p.shot('shelf');
    ok('nothing is wider than the page', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.goto(site); await p.waitForTimeout(800); await p.shot('landing');
    ok('nor on the landing page', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }),
  part('offline', WIDE, async (p, ok, c) => {
    await p.goto(site + '/play/?game=zuma'); await p.playing();
    const kept = async () => { for (let i = 0; i < 60; i++) { if (await p.evaluate(async () => !!navigator.serviceWorker.controller && (await caches.keys()).length === 1)) return true; await p.waitForTimeout(250); } return false; };
    ok('the first visit keeps the player', await kept());
    await p.goto('about:blank');
    await c.setOffline(true); p.gone = true; const asked = p.archive;
    await p.goto(site + '/play/?game=zuma'); ok('without a connection the game plays', await p.playing());
    await p.leave(); await p.waitForTimeout(800); ok('and the library is there', await p.isVisible('#go') && p.archive === asked);
    await p.goto('about:blank'); await p.goto(site + '/play/?game=metal-slug');
    ok('a game that is not here says so', await p.until(() => /No connection/.test(document.querySelector('#wait-say').textContent)));
  }),
]);
await b.close();
console.log(`${good} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
