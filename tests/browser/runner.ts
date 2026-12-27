import type { BrowserContext } from 'playwright-core';
import { Checklist } from '../lib/checklist.ts';
import type { Check } from '../lib/checklist.ts';
import { errorMessage } from '../../web/src/shared/errors.ts';
import { closeBrowsers, hasGraphicsCard, hasSafari, openContext } from './browsers.ts';
import type { VisitorOptions } from './browsers.ts';
import { onlyParts, PARTS_AT_ONCE, partsLeftOut, shotsFolder } from './options.ts';
import { createVisitor } from './visitor.ts';
import type { Visitor } from './visitor.ts';

type Play = (visitor: Visitor, check: Check, context: BrowserContext) => Promise<void>;
export interface Part {
  name: string;
  options: VisitorOptions;
  play: Play;
}

export const part = (name: string, options: VisitorOptions, play: Play): Part => ({ name, options, play });

const checklist = new Checklist();

function describeFailure(error: unknown): string {
  const message = errorMessage(error);
  const stack = error instanceof Error ? (error.stack ?? '') : '';
  return [
    message.split('\n')[0],
    /waiting for .*/.exec(message)?.[0],
    /parts\/[\w-]+\.ts:\d+/.exec(stack)?.[0],
    /<[^>]*> (from .*)?intercepts pointer events/.exec(message)?.[0],
  ]
    .filter(Boolean)
    .join(', ');
}

async function playPart({ name, options, play }: Part): Promise<void> {
  const check: Check = (whatHolds, holds) => checklist.check(`${name}: ${whatHolds}`, holds);
  const { context, close } = await openContext(options);
  const visitor = await createVisitor(context, name);
  const playwrightStylesShots = options.usesSafari && shotsFolder !== null;
  if (playwrightStylesShots) visitor.mayBreakPolicy = true;
  try {
    await play(visitor, check, context);
  } catch (e) {
    check(describeFailure(e), false);
    await visitor.saveShot('fault');
  }
  const { foreignRequests, pageFaults } = visitor;
  check(['nothing was asked of anybody else', ...foreignRequests].join(' '), !foreignRequests.length);
  check(['no errors on the page', ...new Set(pageFaults)].join('; ').slice(0, 300), !pageFaults.length);
  await close();
}

const reasonToSkip = ({ name, options }: Part): string | null => {
  if (options.usesSafari && !hasSafari) return 'no WebKit (npx playwright-core install webkit)';
  if (name.startsWith('upscalers') && !hasGraphicsCard) return 'no graphics chip here';
  return null;
};

export async function playParts(all: readonly Part[]): Promise<{ hasFailures: boolean }> {
  const names = all.map(({ name }) => name);
  for (const name of [...(onlyParts ?? []), ...partsLeftOut])
    if (!names.includes(name)) throw new Error(`there is no part "${name}", only ${names.join(', ')}`);
  const waiting = all
    .filter(({ name }) => (onlyParts?.includes(name) ?? true) && !partsLeftOut.includes(name))
    .filter((candidate) => {
      const reason = reasonToSkip(candidate);
      if (reason) console.log(`left out ${candidate.name}: ${reason}`);
      return !reason;
    });
  const secondsOfPart: [name: string, seconds: number][] = [];
  const playOneAfterTheOther = async () => {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      const start = performance.now();
      await playPart(next);
      secondsOfPart.push([next.name, Math.round((performance.now() - start) / 1000)]);
    }
  };
  await Promise.all(Array.from({ length: PARTS_AT_ONCE }, playOneAfterTheOther));
  await closeBrowsers();
  secondsOfPart.sort((a, b) => b[1] - a[1]);
  console.log('seconds:', secondsOfPart.map(([name, seconds]) => `${name} ${seconds}`).join(', '));
  checklist.printSummary();
  return checklist;
}
