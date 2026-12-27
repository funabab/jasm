import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import type { Page } from 'playwright-core';
import { launchOnPhone } from './phone.ts';
import type { LaunchedTab } from './tab.ts';

interface LocalTab extends LaunchedTab {
  readonly page: Page;
}

const MEGABYTES_PER_UNIT: Record<string, number> = { K: 1 / 1024, M: 1, G: 1024 };

const addCanvasFinder = () => {
  const attachShadow = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (options: ShadowRootInit) {
    return attachShadow.call(this, { ...options, mode: 'open' });
  };
  window.keepWebglPictures = () => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    Object.assign(HTMLCanvasElement.prototype, {
      getContext(this: HTMLCanvasElement, type: string, options?: object) {
        return getContext.call(this, type, /webgl/.test(type) ? { ...options, preserveDrawingBuffer: true } : options);
      },
    });
  };
  let canvases: HTMLCanvasElement[] = [];
  let lastSearch = 0;
  const findCanvases = (root: Document | ShadowRoot, selector: string): HTMLCanvasElement[] => [
    ...[...root.querySelectorAll(selector)].filter((element) => element instanceof HTMLCanvasElement),
    ...[...root.querySelectorAll('*')].flatMap(({ shadowRoot }) =>
      shadowRoot ? findCanvases(shadowRoot, 'canvas') : [],
    ),
  ];
  window.gameCanvas = (selector) => {
    if (performance.now() - lastSearch > 500 || !canvases[0]?.isConnected) {
      lastSearch = performance.now();
      canvases = findCanvases(document, selector).sort((a, b) => b.width * b.height - a.width * a.height);
    }
    return canvases[0];
  };
};

function footprintInMegabytes(pid: number): number {
  const summary = spawnSync('vmmap', ['-summary', String(pid)], { encoding: 'utf8' }).stdout;
  const [, amount = '0', unit = 'M'] = /Physical footprint:\s+([\d.]+)([KMG])/.exec(summary) ?? [];
  return +amount * (MEGABYTES_PER_UNIT[unit] ?? 1);
}

export async function launchLocally(proxy?: string): Promise<LocalTab> {
  const browser = await chromium.launch({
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
  const context = await browser.newContext({ viewport: { width: 520, height: 760 }, locale: 'en-US' });
  const page = await context.newPage();
  const devTools = await browser.newBrowserCDPSession();
  await context.addInitScript(addCanvasFinder);
  const cost = async () => {
    const { processInfo } = await devTools.send('SystemInfo.getProcessInfo');
    return {
      cpuSeconds: processInfo.reduce((sum, { cpuTime }) => sum + cpuTime, 0),
      memory(types = ['renderer', 'GPU']) {
        const processes = processInfo.filter(({ type }) => types.includes(type));
        return Math.round(processes.reduce((sum, { id }) => sum + footprintInMegabytes(id), 0));
      },
    };
  };
  return { page, cost, close: () => browser.close() };
}

export const launch = (proxy?: string): Promise<LaunchedTab> =>
  process.env.PHONE ? launchOnPhone(process.env.PHONE, addCanvasFinder) : launchLocally(proxy);
