import { spawnSync } from 'node:child_process';
import { Args } from '../lib/args.ts';
import { root } from '../lib/paths.ts';

const USAGE = `usage: node tools/website/build-for-cloudflare.ts website|player
The build command of the two Workers, for a fresh copy of the repository with the packages of its root installed.
  website   web/dist for jasm.devfunsho.me; with SHARE_PICTURES=https://... links show the pictures of that bucket
  player    sdk/dist-site for jasmplayer.devfunsho.me
SITE_URL is the website's address, if it is another one.`;
const SITE_URL = 'https://jasm.devfunsho.me';
const CHECKS_OF_THE_BUILD = 'emulator,budgets,pages';

const environment = { SITE_URL, ASTRO_TELEMETRY_DISABLED: '1', ...process.env };
const run = (command: string, ...words: string[]) => {
  console.log(`\n> ${command} ${words.join(' ')}`);
  const { status, error } = spawnSync(command, words, { cwd: root, stdio: 'inherit', env: environment });
  if (error) throw error;
  if (status !== 0) process.exit(status ?? 1);
};

function buildWebsite(): void {
  run('npm', 'ci', '--prefix', 'web');
  run('node', 'tools/library/watch-packs.ts');
  run('npm', 'run', 'build', '--prefix', 'web');
  run('node', 'tools/verify.ts', 'full', '--only', CHECKS_OF_THE_BUILD);
}

function buildPlayer(): void {
  run('npm', 'ci', '--prefix', 'sdk');
  run('node', 'tools/emulator/release-files.ts');
  run('npm', 'run', 'build', '--prefix', 'sdk');
}

const args = new Args(USAGE);
const [what] = args.expectRest(1);
if (what === 'website') buildWebsite();
else if (what === 'player') buildPlayer();
else args.endWithUsage();
