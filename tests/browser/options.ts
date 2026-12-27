import { availableParallelism, loadavg } from 'node:os';
import { Args } from '../../tools/lib/args.ts';

const USAGE = `usage: node tests/browser/run.ts [SITE] [--only NAME,NAME] [--not NAME,NAME] [--shots FOLDER]
Uses the built site in Chrome as a visitor does, one part after the other, each in a browser of its own.
SITE is http://localhost:8123 if not said. Before it:
  npm --prefix web run build && node tools/website/serve.ts 8123
  python3 tests/emulator/class_library.py --screens .blood/screens.jar
  python3 tests/emulator/class_library.py --letters .blood/letters.jar
  --only, --not   plays these parts alone, or leaves them out
  --shots         keeps a picture of each step in FOLDER
Needs Chrome. Two parts are for Safari's engine: npx playwright-core install webkit`;

const args = new Args(USAGE);
export const shotsFolder: string | null = args.value('--shots');
export const onlyParts: string[] | undefined = args.value('--only')?.split(',');
export const partsLeftOut: string[] = args.value('--not')?.split(',') ?? [];
export const site: string = args.expectRest(0, 1)[0] ?? 'http://localhost:8123';
export const sitePath: string = new URL(site).pathname.replace(/\/$/, '');

const processors = availableParallelism();
const isBusy = (loadavg()[0] ?? 0) > processors;
export const isSmallComputer: boolean = processors < 6;
export const PATIENCE_MS: number = isSmallComputer ? 45_000 : 15_000;
export const PARTS_AT_ONCE: number = isSmallComputer ? 2 : isBusy ? 4 : 6;
