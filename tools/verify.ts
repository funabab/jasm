import { Args } from './lib/args.ts';
import { LEVELS } from './verify/checks.ts';
import { switchOnHook } from './verify/hook.ts';
import { Runner } from './verify/runner.ts';

const USAGE = `usage: node tools/verify.ts [quick|ci|full|release] [--only NAME,NAME]
       node tools/verify.ts hook
Says whether a change is all right. Each line is a check, and one that fails says what to do about it.
  quick     seconds: before every commit, by tools/hooks/pre-commit
  ci        about two minutes: also builds the site and sees that games play; GitHub runs it for every pull request
  full      minutes: also how everything looks, moves and is reached, in Chrome; before pushing
  release   also Safari's engine and, where Blood is installed, the emulator from its source; before a release
  hook      switches on the check before every commit
Needs npm install here and in web/, and from ci on Chrome, Python and a JDK.`;

const args = new Args(USAGE);
const only = args.value('--only')?.split(',');
const [wanted = 'quick'] = args.expectRest(0, 1);
if (wanted === 'hook') switchOnHook();
else {
  const level = LEVELS.find((name) => name === wanted) ?? args.endWithUsage();
  const hasPassed = await new Runner(level, only).run();
  process.exit(hasPassed ? 0 : 1);
}
