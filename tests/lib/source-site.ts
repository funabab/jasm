import fs from 'node:fs';
import path from 'node:path';
import type { Page } from 'playwright-core';
import { contentTypeOf, readForBrowser } from '../../tools/lib/browser-files.ts';
import { inRoot } from '../../tools/lib/paths.ts';

const SITE = 'http://localhost/';
const SERVED = [inRoot('web'), inRoot('tests')];

export async function openSourceSite(page: Page, extraFiles: Record<string, string> = {}): Promise<void> {
  await page.route(`${SITE}**`, (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/')
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>test</title>' });
    const file = extraFiles[pathname] ?? inRoot(decodeURIComponent(pathname).replace(/^\/raw\//, 'web/'));
    const isServed = pathname in extraFiles || SERVED.some((folder) => file.startsWith(folder + path.sep));
    if (!isServed || !fs.existsSync(file)) return route.fulfill({ status: 404 });
    return route.fulfill({ contentType: contentTypeOf(file), body: readForBrowser(file) });
  });
  await page.goto(SITE);
}
