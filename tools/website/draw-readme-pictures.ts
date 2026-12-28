import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import type { BrowserContextOptions, Page } from 'playwright-core';
import { FakeController } from '../../tests/browser/fake-controller.ts';
import { Args } from '../lib/args.ts';
import { inRoot } from '../lib/paths.ts';

const USAGE = `usage: node tools/website/draw-readme-pictures.ts [SITE] [--out DIR]
Takes the pictures of README.md from the built site at SITE, http://localhost:8080 if not said, into docs/pictures.
Only our own game Red Route is in them. Needs Chrome.`;
const RED_ROUTE = inRoot('web/demo/red-route.jar');
const WIDE: BrowserContextOptions = { viewport: { width: 1200, height: 700 }, deviceScaleFactor: 2 };
const PHONE: BrowserContextOptions = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 1.5,
  hasTouch: true,
  isMobile: true,
};
const ANIMATIONS_MS = 5000;
const TITLE_MS = 2500;
const DRIVE_MS = 2000;
const PANEL_MS = 1500;

const args = new Args(USAGE);
const out = path.resolve(args.value('--out') ?? inRoot('docs/pictures'));
const [site = 'http://localhost:8080'] = args.expectRest(0, 1);
const browser = await chromium.launch({ channel: 'chrome', headless: true });

async function takePicture(
  name: string,
  options: BrowserContextOptions,
  prepare: (page: Page) => Promise<void>,
): Promise<void> {
  const context = await browser.newContext({ ...options, locale: 'en-US', serviceWorkers: 'block' });
  const page = await context.newPage();
  await prepare(page);
  await page.screenshot({ path: path.join(out, `${name}.png`) });
  await context.close();
  console.log(`${name}.png`);
}

async function driveRedRoute(page: Page): Promise<void> {
  await page.goto(`${site}/play/?live=0`);
  await page.waitForSelector('html.ready #go');
  await page.setInputFiles('#files', RED_ROUTE);
  await page.click('#ask[open] button:last-of-type');
  await page.click('#ask:has(.fit-size) .key.lit');
  await page.waitForSelector('#ask', { state: 'hidden' });
  await page.click('#go');
  await page.waitForSelector('#play.shown #wait.gone', { state: 'attached' });
  await page.waitForTimeout(TITLE_MS);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(TITLE_MS);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(DRIVE_MS);
}

async function openSettings(page: Page, tab: 'Controls' | 'Picture'): Promise<void> {
  await page.click('#tune');
  await page.click(`#panel [data-f=tab${tab}]`);
  await page.waitForTimeout(PANEL_MS);
}

fs.mkdirSync(out, { recursive: true });
await takePicture('landing-page', WIDE, async (page) => {
  await page.goto(`${site}/`);
  await page.waitForTimeout(ANIMATIONS_MS);
});
await takePicture('game', PHONE, driveRedRoute);
await takePicture('upscalers', PHONE, async (page) => {
  await driveRedRoute(page);
  await openSettings(page, 'Picture');
});
await takePicture('controller', PHONE, async (page) => {
  await FakeController.bring(page, page.context());
  await driveRedRoute(page);
  await openSettings(page, 'Controls');
});
await browser.close();
