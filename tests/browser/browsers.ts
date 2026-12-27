import { mkdtempSync, rmSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import path from 'node:path';
import { chromium, webkit } from 'playwright-core';
import type { Browser, BrowserContext, BrowserContextOptions } from 'playwright-core';

export interface VisitorOptions extends BrowserContextOptions {
  hasProfileOnDisk?: boolean;
  usesSafari?: boolean;
}

export const WIDE: VisitorOptions = { viewport: { width: 1440, height: 900 } };
export const PHONE: VisitorOptions = {
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
  deviceScaleFactor: 2,
};

const CHROME = { channel: 'chrome', headless: true };
const WITHOUT_WEBGL = { ...CHROME, args: ['--disable-3d-apis'] };

async function nameOfGraphicsCard(browser: Browser): Promise<string> {
  const page = await browser.newPage();
  const name = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    return gl ? String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : 'none';
  });
  await page.close();
  return name;
}

let chrome = await chromium.launch(CHROME);
const graphicsCard = await nameOfGraphicsCard(chrome);
export const hasGraphicsCard: boolean = !/swiftshader|llvmpipe|software|^none$/i.test(graphicsCard);
if (!hasGraphicsCard) {
  await chrome.close();
  chrome = await chromium.launch(WITHOUT_WEBGL);
}
const safari = await webkit.launch().catch(() => null);
export const hasSafari: boolean = safari !== null;
console.log(`${availableParallelism()} processors, ${graphicsCard}`);

export async function openContext({
  hasProfileOnDisk,
  usesSafari,
  ...options
}: VisitorOptions): Promise<{ context: BrowserContext; close(): Promise<void> }> {
  if (!hasProfileOnDisk) {
    const browser = usesSafari ? safari : chrome;
    if (!browser) throw new Error('WebKit is missing');
    const context = await browser.newContext(options);
    return { context, close: () => context.close() };
  }
  const profile = mkdtempSync(path.join(tmpdir(), 'jasm-'));
  const launch = hasGraphicsCard ? CHROME : WITHOUT_WEBGL;
  const context = await chromium.launchPersistentContext(profile, { ...launch, ...options });
  return {
    context,
    async close() {
      await context.close();
      rmSync(profile, { recursive: true, force: true });
    },
  };
}

export async function closeBrowsers(): Promise<void> {
  await chrome.close();
  await safari?.close();
}
