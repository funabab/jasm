import {
  checkDownloadCache,
  playAllParts,
  playAllPartsWithSafari,
  playPartsForCi,
  playPartsThatMeasureTime,
} from './browser-checks.ts';
import { checkBudgets, checkPages } from './built-site-checks.ts';
import { run, runInstalled, runNode } from './commands.ts';
import {
  checkClassLibrary,
  checkDamagedGames,
  checkDecoders,
  checkEmulatorFromSource,
  checkHostRequests,
  checkPhoneScreens,
  checkTextEntry,
  lintEmulator,
} from './emulator-checks.ts';
import { buildPackage, playPackage, playPackageEverywhere, playPackageForCi } from './package-checks.ts';
import { checkDesign, checkRepository, checkSyntax, checkTypes } from './repository-checks.ts';

export const LEVELS = ['quick', 'ci', 'full', 'release'] as const;
export type Level = (typeof LEVELS)[number];
export interface Check {
  name: string;
  level: Level;
  run: (level: Level) => unknown;
  help: string;
  after?: string;
}

const PLAYED_IN_BROWSER = {
  quick: playAllParts,
  ci: playPartsForCi,
  full: playAllParts,
  release: playAllPartsWithSafari,
};

const PACKAGE_PLAYED = {
  quick: playPackage,
  ci: playPackageForCi,
  full: playPackage,
  release: playPackageEverywhere,
};

export const CHECKS: Check[] = [
  { name: 'syntax', level: 'quick', run: checkSyntax, help: 'mend the file it names' },
  { name: 'format', level: 'quick', run: () => runInstalled('oxfmt', '--check'), help: 'npm run format' },
  {
    name: 'types',
    level: 'quick',
    run: checkTypes,
    help: 'npx tsc -p web --runExternalCode; an `any` or a cast is no way out (AGENTS.md)',
  },
  {
    name: 'lint',
    level: 'quick',
    run: () => runInstalled('oxlint', '--format', 'unix'),
    help: 'mend the cause; docs/development.md says why a rule is off',
  },
  {
    name: 'blood',
    level: 'quick',
    run: lintEmulator,
    help: 'blood lint; mend the cause, and name a struct in blood-lint.json only when it is moved on purpose',
  },
  {
    name: 'comments',
    level: 'quick',
    run: () => runNode('tools/comments.ts'),
    help: 'let a name say it, or write the reason into docs/; see "No comments" in AGENTS.md',
  },
  {
    name: 'python',
    level: 'quick',
    run: () => runNode('tools/lib/ruff.ts'),
    help: 'npm run format mends the layout and the imports, the rest is by hand',
  },
  {
    name: 'unit',
    level: 'quick',
    run: () => runNode('--test', '--test-reporter=dot', 'tests/unit/*.test.ts'),
    help: "node --test 'tests/unit/*.test.ts' tells more",
  },
  {
    name: 'list',
    level: 'quick',
    run: () => runNode('tools/library/check.ts'),
    help: 'the list is written by tools/library/build.sh, never by hand; decisions go into tools/library/known.json and tools/library/doubles.txt',
  },
  { name: 'repository', level: 'quick', run: checkRepository, help: 'take the files out of the commit' },
  { name: 'design', level: 'quick', run: checkDesign, help: 'docs/design.md says how it is done instead' },
  {
    name: 'emulator',
    level: 'ci',
    run: () => runNode('tools/emulator/release-files.ts', 'check'),
    help: 'the site only builds with a released emulator: commit and push the source, then node tools/emulator/release-files.ts release core',
  },
  {
    name: 'build',
    level: 'ci',
    run: () => run('npm', ['run', 'build', '--prefix', 'web']),
    help: 'npm run build --prefix web',
  },
  {
    name: 'budgets',
    level: 'ci',
    run: checkBudgets,
    help: 'make it smaller, or agree on another limit with the owner',
    after: 'build',
  },
  {
    name: 'pages',
    level: 'ci',
    run: checkPages,
    help: 'see checkPages in tools/verify/built-site-checks.ts',
    after: 'build',
  },
  {
    name: 'java',
    level: 'ci',
    run: checkClassLibrary,
    help: 'the class library in the emulator does not do what tests/games/Checks.java expects',
    after: 'build',
  },
  {
    name: 'screens',
    level: 'ci',
    run: checkPhoneScreens,
    help: 'node tests/emulator/phone-screens.ts .blood/screens.jar',
    after: 'java',
  },
  {
    name: 'letters',
    level: 'ci',
    run: checkTextEntry,
    help: 'node tests/emulator/text-entry.ts .blood/letters.jar',
    after: 'screens',
  },
  {
    name: 'damage',
    level: 'full',
    run: checkDamagedGames,
    help: 'node tests/emulator/damaged-games.ts --case NUMBER --keep FILE.jar makes the damaged file again; --help says more',
    after: 'letters',
  },
  {
    name: 'requests',
    level: 'full',
    run: checkHostRequests,
    help: 'files and camera of a game: tests/browser/host-requests.ts --help says how to run it alone',
    after: 'timing',
  },
  {
    name: 'browser',
    level: 'ci',
    run: (level) => PLAYED_IN_BROWSER[level](),
    help: 'node tests/browser/run.ts --only NAME; --help says what it needs, and --shots FOLDER shows what it saw',
    after: 'letters',
  },
  {
    name: 'timing',
    level: 'full',
    run: playPartsThatMeasureTime,
    help: 'it failed twice: run it alone, node tools/verify.ts full --only timing, while the computer does nothing else',
    after: 'browser',
  },
  {
    name: 'storage',
    level: 'ci',
    run: checkDownloadCache,
    help: 'node tests/browser/download-cache.ts',
    after: 'timing',
  },
  {
    name: 'package',
    level: 'ci',
    run: buildPackage,
    help: 'node sdk/build/build.ts; its tools come with npm ci --prefix sdk',
    after: 'storage',
  },
  {
    name: 'players',
    level: 'ci',
    run: (level) => PACKAGE_PLAYED[level](),
    help: 'node tests/sdk/run.ts --only NAME, after node sdk/build/build.ts; --help says more',
    after: 'package',
  },
  {
    name: 'core',
    level: 'release',
    run: checkEmulatorFromSource,
    help: 'blood test; python3 tests/emulator/class_library.py',
    after: 'players',
  },
  {
    name: 'decoders',
    level: 'release',
    run: checkDecoders,
    help: 'python3 tests/emulator/image_decoders.py; python3 tests/emulator/sound_decoders.py',
    after: 'core',
  },
];
