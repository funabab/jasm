import { spawnSync } from 'node:child_process';
import { Args } from '../lib/args.ts';
import { root } from '../lib/paths.ts';

const USAGE = `usage: node tools/website/build-for-cloudflare.ts website|player
The build command of the two Workers, for a fresh copy of the repository with the packages of its root installed.
It builds the emulator from its source and stops when that is not the released one.
  website   web/dist for jasm.devfunsho.me; links show the pictures of the bucket
  player    sdk/dist-site for jasmplayer.devfunsho.me
SITE_URL and SHARE_PICTURES are the addresses of the website and of the pictures, if they are others.`;
const SITE_URL = 'https://jasm.devfunsho.me';
const SHARE_PICTURES = 'https://jasm-assets.devfunsho.me/share-pictures';
const CHECKS_OF_THE_BUILD = 'emulator,budgets,pages';

const environment = { SITE_URL, SHARE_PICTURES, ASTRO_TELEMETRY_DISABLED: '1', ...process.env };
const run = (command: string, ...words: string[]) => {
  console.log(`\n> ${command} ${words.join(' ')}`);
  const { status, error } = spawnSync(command, words, { cwd: root, stdio: 'inherit', env: environment });
  if (error) throw error;
  if (status !== 0) process.exit(status ?? 1);
};

function buildEmulator(): void {
  run('sh', 'tools/emulator/build-wasm.sh');
  run('node', 'tools/emulator/release-files.ts', 'same');
}

function buildWebsite(): void {
  buildEmulator();
  run('npm', 'ci', '--prefix', 'web');
  run('node', 'tools/library/watch-packs.ts');
  run('npm', 'run', 'build', '--prefix', 'web');
  run('node', 'tools/verify.ts', 'full', '--only', CHECKS_OF_THE_BUILD);
}

function buildPlayer(): void {
  buildEmulator();
  run('npm', 'ci', '--prefix', 'sdk');
  run('npm', 'run', 'build', '--prefix', 'sdk');
}

const args = new Args(USAGE);
const [what] = args.expectRest(1);
if (what === 'website') buildWebsite();
else if (what === 'player') buildPlayer();
else args.endWithUsage();
