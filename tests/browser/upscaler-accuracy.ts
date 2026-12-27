import path from 'node:path';
import { chromium } from 'playwright-core';
import { Args } from '../../tools/lib/args.ts';
import { inRoot } from '../../tools/lib/paths.ts';
import { Checklist } from '../lib/checklist.ts';
import { openSourceSite } from '../lib/source-site.ts';
import { AuthorsShaders, COMPARED_UPSCALERS } from './upscaler-accuracy/authors-shaders.ts';

const USAGE = `usage: node tests/browser/upscaler-accuracy.ts [PICTURE.png ...]
Tries the upscalers of web/src/emulator/picture in Chrome, on the graphics card of this computer:
  - ScaleFX, xBR, Super-xBR and OmniScale against the shaders of their authors, pixel by pixel, at whole and odd
    scales; those are fetched into .blood/upscalers
  - that an upscaler that is too slow, impossible or interrupted gives way and comes back
  - what a frame of 240 x 320 costs on the screen of a phone
Each PICTURE has the size of a phone game's screen.`;
const SCALES = [2, 4, 4.875];
const TOLERATED_SHARE = 0.0005;
const ALL_UPSCALERS = ['pixels', 'lcd', 'crisp', 'xbr', 'omniscale', 'scalefx', 'superxbr', 'artcnn'] as const;

const args = new Args(USAGE).expectRest(0, Infinity);
const pictures = args.length ? args : [inRoot('web/src/landing/art/still-pixels.png')];
const shaders = await AuthorsShaders.fetch();
const chrome = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: [...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await chrome.newPage();
page.on('console', (message) => console.log('  >', message.text().slice(0, 600)));
await openSourceSite(page, Object.fromEntries(pictures.map((file, i) => [`/picture-${i}.png`, path.resolve(file)])));

const checklist = new Checklist();
for (const upscaler of COMPARED_UPSCALERS)
  for (const [i, picture] of pictures.entries())
    for (const scale of SCALES) {
      const { largest, shareOfVisible, glError } = await page.evaluate(
        async ({ upscaler, url, scale, passes }) => {
          const { compareWithAuthor } = await import('/tests/browser/upscaler-accuracy/comparison.ts');
          return compareWithAuthor(upscaler, url, scale, passes);
        },
        { upscaler, url: `/picture-${i}.png`, scale, passes: shaders.passesOf(upscaler, scale) },
      );
      const percent = (shareOfVisible * 100).toFixed(4);
      checklist.check(
        `${upscaler.padEnd(10)}${path.basename(picture)} at ${scale}: differs by ${largest} of 255 at most, by more than 8 in ${percent}%`,
        shareOfVisible < TOLERATED_SHARE && !glError,
      );
    }
const results = await page.evaluate(async () =>
  (await import('/tests/browser/upscaler-accuracy/behaviour.ts')).checkBehaviour(),
);
for (const [whatHolds, holds] of results) checklist.check(whatHolds, holds);

console.log('\nA frame of 240x320 on 1080x1440:');
for (const upscaler of ALL_UPSCALERS) {
  const { ms, megabytes } = await page.evaluate(
    async (upscaler) => (await import('/tests/browser/upscaler-accuracy/cost.ts')).measureCost(upscaler),
    upscaler,
  );
  console.log(`  ${upscaler.padEnd(10)}${ms.toFixed(1).padStart(5)} ms ${megabytes.toFixed(1).padStart(5)} MB`);
}
await chrome.close();
checklist.printSummary();
process.exit(checklist.hasFailures ? 1 : 0);
