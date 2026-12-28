import { chromium, firefox, webkit } from 'playwright-core';
import type { Browser } from 'playwright-core';
import { Args } from '../../tools/lib/args.ts';
import { Checklist } from '../lib/checklist.ts';
import { errorMessage } from '../../web/src/shared/errors.ts';
import { command, commandInTab, commandWords } from './parts/command.ts';
import { embedElement, iframe, iframeRefusals } from './parts/embed.ts';
import { crashes, failures, missingFiles } from './parts/failures.ts';
import { browserStorage, failingStorage, saves } from './parts/keeping.ts';
import { packageItself } from './parts/package.ts';
import { playing, programmed, several } from './parts/playing.ts';
import { controllerAlone, dropping, embedding, touch } from './parts/reaching.ts';
import { options, settings } from './parts/settings.ts';
import { phoneScreens, sound, typing, typingByController, typingOnPhone } from './parts/typing.ts';
import { openVisit, shootInto } from './shopper.ts';
import type { Part, Visit } from './shopper.ts';
import { openSite } from './site.ts';

const USAGE = `usage: node tests/sdk/run.ts [--only NAME,NAME] [--in chrome,safari,firefox] [--shots FOLDER]
Plays Red Route with the package jasm-player on a small website of its own. Build it first: npm run build --prefix sdk`;
const PARTS: readonly Part[] = [
  packageItself,
  playing,
  programmed,
  several,
  failures,
  missingFiles,
  crashes,
  saves,
  failingStorage,
  browserStorage,
  settings,
  options,
  touch,
  controllerAlone,
  embedding,
  dropping,
  typing,
  typingOnPhone,
  typingByController,
  phoneScreens,
  sound,
  iframe,
  iframeRefusals,
  embedElement,
  commandWords,
  command,
  commandInTab,
];
const ENGINES: Record<string, () => Promise<Browser>> = {
  chrome: () => chromium.launch({ channel: 'chrome' }),
  safari: () => webkit.launch(),
  firefox: () => firefox.launch(),
};
const AT_ONCE = 4;
const PART_LIMIT_MS = 60_000;

const args = new Args(USAGE);
const only = args.value('--only')?.split(',');
const engines = (args.value('--in') ?? 'chrome').split(',');
const shots = args.value('--shots');
args.expectRest(0);
const site = await openSite();
const summary = new Checklist();

function withinLimit<Result>(work: Promise<Result>): Promise<Result> {
  let limit: NodeJS.Timeout | undefined;
  const isOver = new Promise<never>((_resolve, reject) => {
    limit = setTimeout(() => reject(new Error(`no answer in ${PART_LIMIT_MS / 1000} seconds`)), PART_LIMIT_MS);
  });
  return Promise.race([work, isOver]).finally(() => clearTimeout(limit));
}

async function runPart(part: Part, engine: string, browser: Browser) {
  const visits: Visit[] = [];
  const lines: Parameters<typeof summary.check>[] = [];
  const running = async () =>
    part.run({
      site,
      engine,
      check: (...line) => lines.push(line),
      async visit(address = '/', options = {}) {
        const visit = await openVisit(browser, site.address + address, options);
        visits.push(visit);
        return visit;
      },
      shoot: (page, name) => shootInto(shots, page, `${engine}-${name}`),
    });
  try {
    await withinLimit(running());
  } catch (e) {
    lines.push([
      'it runs to its end',
      false,
      `${errorMessage(e).slice(0, 400)} ${visits.flatMap(({ complaints }) => complaints).join(' | ')}`,
    ]);
  }
  await withinLimit(Promise.all(visits.map(({ context }) => context.close()))).catch(() => {});
  console.log(`\n${part.name} in ${engine}`);
  for (const line of lines) summary.check(...line);
}

const waiting: (() => Promise<void>)[] = [];
const browsers: Browser[] = [];
for (const engine of engines) {
  const browser = await (ENGINES[engine] ?? args.endWithUsage())();
  browsers.push(browser);
  for (const part of PARTS) if (!only || only.includes(part.name)) waiting.push(() => runPart(part, engine, browser));
}
const worker = async () => {
  for (let next = waiting.shift(); next; next = waiting.shift()) await next();
};
await Promise.all(Array.from({ length: AT_ONCE }, worker));
await withinLimit(Promise.all(browsers.map((browser) => browser.close()))).catch(() => {});
site.close();
summary.printSummary();
process.exit(summary.hasFailures ? 1 : 0);
