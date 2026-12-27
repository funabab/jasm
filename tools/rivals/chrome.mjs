// A fresh Chrome with an empty profile for every measurement, so nothing is left over from the last.
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import { phone } from './phone.mjs';
/** For a page, before anything else runs there: `gameCanvas(selector)` finds the game's canvas, inside closed shadow roots too. */
const seek = () => {
  const attach = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (o) {
    return attach.call(this, { ...o, mode: 'open' });
  };
  // A picture drawn with WebGL is gone by the time anyone looks, unless it is asked for before.
  window.keepPictures = () => {
    const was = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (t, o) {
      return was.call(this, t, /webgl/.test(t) ? { ...o, preserveDrawingBuffer: true } : o);
    };
  };
  let all = [];
  let last = 0;
  const find = (r, view) =>
    [...r.querySelectorAll(view)]
      .filter((c) => c.getContext)
      .concat(...[...r.querySelectorAll('*')].filter((x) => x.shadowRoot).map((x) => find(x.shadowRoot, 'canvas')));
  window.gameCanvas = (view) => {
    if (performance.now() - last > 500 || !all[0]?.isConnected) {
      last = performance.now();
      all = find(document, view).sort((a, b) => b.width * b.height - a.width * a.height);
    }
    return all[0];
  };
};
/** `proxy` is the address of one everything goes through, this machine's own servers included. */
export async function launch(proxy) {
  if (process.env.PHONE) return phone(process.env.PHONE, seek);
  const b = await chromium.launch({
    channel: 'chrome',
    headless: true,
    ...(proxy && { proxy: { server: proxy, bypass: '<-loopback>' } }),
    args: [
      '--enable-unsafe-webgpu',
      '--use-angle=metal',
      '--mute-audio',
      '--autoplay-policy=no-user-gesture-required',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
    ],
  });
  const c = await b.newContext({ viewport: { width: 520, height: 760 }, locale: 'en-US' });
  const page = await c.newPage();
  const root = await b.newBrowserCDPSession();
  await c.addInitScript(seek);
  /** Processor seconds used so far and the memory held, by all of this Chrome together and by the page alone. */
  const cost = async () => {
    const { processInfo } = await root.send('SystemInfo.getProcessInfo');
    const held = (pid) => {
      const m = /Physical footprint:\s+([\d.]+)([KMG])/.exec(
        spawnSync('vmmap', ['-summary', pid], { encoding: 'utf8' }).stdout,
      );
      return m ? m[1] * { K: 1 / 1024, M: 1, G: 1024 }[m[2]] : 0;
    };
    return {
      cpu: processInfo.reduce((s, x) => s + x.cpuTime, 0),
      memory: (types = ['renderer', 'GPU']) =>
        Math.round(processInfo.filter((x) => types.includes(x.type)).reduce((s, x) => s + held(String(x.id)), 0)),
    };
  };
  return { browser: b, context: c, page, cost, close: () => b.close() };
}
