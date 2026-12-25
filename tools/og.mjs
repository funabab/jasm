// The picture shown with a shared link: the top of the landing page, 1200 x 630, as web/public/og.png.
// Make it again when the first screen changes.
// usage: node tools/serve.mjs 8123 &   node tools/og.mjs [http://localhost:8123] [OUT.png]
// Needs playwright-core (npm i --prefix tools/rivals playwright-core) and Chrome.
import { chromium } from './rivals/node_modules/playwright-core/index.mjs';
const [site = 'http://localhost:8123', out = new URL('../web/public/og.png', import.meta.url).pathname] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'chrome' }), p = await b.newPage({ viewport: { width: 1200, height: 630 }, reducedMotion: 'reduce' });
await p.goto(site);
await p.evaluate(() => { for (const q of ['.bar', '.hero .actions']) document.querySelector(q).style.visibility = 'hidden'; });
await p.waitForTimeout(3000); await p.screenshot({ path: out }); await b.close();
