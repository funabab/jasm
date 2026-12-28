import fs from 'node:fs';
import path from 'node:path';
import type { Browser, BrowserContext, BrowserContextOptions, Page } from 'playwright-core';
import type * as Package from '../../sdk/src/index.ts';
import type { Check } from '../lib/checklist.ts';
import { eventually } from '../lib/eventually.ts';
import type { Site } from './site.ts';

declare global {
  var JASM: typeof Package;
  var firstPlayer: Package.JasmPlayer;
  var secondPlayer: Package.JasmPlayer;
  var told: [name: string, detail: string][];
  var kept: Map<string, Uint8Array>;
  var memoryStorage: () => Package.JasmStorage;
}

export interface Visit {
  page: Page;
  context: BrowserContext;
  complaints: string[];
}
export interface PartTools {
  site: Site;
  check: Check;
  engine: string;
  visit(address?: string, options?: BrowserContextOptions): Promise<Visit>;
  shoot(page: Page, name: string): Promise<void>;
}
export interface Part {
  name: string;
  run(tools: PartTools): Promise<void>;
}

type GivenOptions = Omit<Package.PlayerOptions, 'jar' | 'storage'> & { jar?: string };

export const JAR = '/red-route.jar';
export const PATIENCE_MS = 15_000;
export const PHONE: BrowserContextOptions = { viewport: { width: 390, height: 844 }, hasTouch: true };

function prepare() {
  globalThis.told = [];
  globalThis.kept = new Map();
  globalThis.memoryStorage = () => ({
    load: async (key) => kept.get(key),
    save: async (key, value) => kept.set(key, value.slice()),
    remove: async (key) => kept.delete(key),
    list: async (prefix) => [...kept.keys()].filter((key) => key.startsWith(prefix)),
  });
}

export async function openVisit(browser: Browser, address: string, options: BrowserContextOptions): Promise<Visit> {
  const context = await browser.newContext(options);
  await context.addInitScript(prepare);
  const page = await context.newPage();
  page.setDefaultTimeout(PATIENCE_MS);
  const complaints: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' && !/favicon/.test(message.location().url)) complaints.push(message.text());
  });
  page.on('pageerror', (e) => complaints.push(e.message));
  await page.goto(address);
  const hasPackage = (await page.locator('#first').count()) > 0;
  if (hasPackage) await page.waitForFunction(() => !!globalThis.JASM);
  return { page, context, complaints };
}

export async function shootInto(folder: string | null, page: Page, name: string): Promise<void> {
  if (!folder) return;
  fs.mkdirSync(folder, { recursive: true });
  await page.screenshot({ path: path.join(folder, `${name}.png`) });
}

export async function open(page: Page, options: GivenOptions, { saves = false } = {}): Promise<void> {
  await page.evaluate(
    ({ options, saves }) => {
      globalThis.firstPlayer = JASM.createPlayer('#first', {
        ...options,
        ...(saves && { storage: globalThis.memoryStorage() }),
      });
      for (const name of ['state', 'error', 'save', 'settings', 'moment'] as const)
        firstPlayer.on(name, (event) => {
          const code = typeof event === 'object' && 'code' in event ? event.code : '';
          told.push([name, typeof event === 'string' ? event : code]);
        });
    },
    { options, saves },
  );
}

export const reaches = (page: Page, state: Package.PlayerState): Promise<boolean> =>
  page
    .waitForFunction((wanted) => firstPlayer.state === wanted, state)
    .then(
      () => true,
      () => false,
    );

export async function play(page: Page, options: GivenOptions = {}, how = {}): Promise<boolean> {
  await open(page, { jar: JAR, ...options }, how);
  await page.click('#first .jasm-cover button');
  return reaches(page, 'running');
}

export const hasNoWorkers = (page: Page): Promise<boolean> => eventually(async () => page.workers().length === 0, 2000);
