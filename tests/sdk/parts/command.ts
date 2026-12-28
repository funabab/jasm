import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Page } from 'playwright-core';
import { inRoot } from '../../../tools/lib/paths.ts';
import { eventually } from '../../lib/eventually.ts';
import { PATIENCE_MS } from '../shopper.ts';
import type { Part } from '../shopper.ts';

const COMMAND = inRoot('sdk/dist/command.js');
const GAME = inRoot('web/demo/red-route.jar');
const PRETEND_BROWSER = inRoot('tests/sdk/pretend-browser.ts');

const startedPrograms = new Set<ChildProcess>();
process.once('exit', () => {
  for (const program of startedPrograms) program.kill('SIGINT');
});

function createPlace() {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jasm-command-test-'));
  const home = path.join(folder, 'home');
  const programs = path.join(folder, 'programs');
  const temporary = path.join(folder, 'temporary');
  for (const part of [home, programs, temporary]) fs.mkdirSync(part);
  for (const opener of ['open', 'xdg-open']) fs.symlinkSync(PRETEND_BROWSER, path.join(programs, opener));
  return { folder, home, programs, temporary, remove: () => fs.rmSync(folder, { recursive: true, force: true }) };
}
type Place = ReturnType<typeof createPlace>;

function start(place: Place, words: string[], environment: NodeJS.ProcessEnv = {}) {
  const addressFile = path.join(place.folder, `address-${fs.readdirSync(place.folder).length}`);
  const program = spawn(process.execPath, [COMMAND, ...words], {
    env: {
      ...process.env,
      HOME: place.home,
      XDG_DATA_HOME: '',
      TMPDIR: place.temporary,
      PATH: `${place.programs}:${process.env.PATH}`,
      ADDRESS_FILE: addressFile,
      ...environment,
    },
  });
  startedPrograms.add(program);
  let said = '';
  program.stdout.on('data', (words: Buffer) => (said += words.toString()));
  program.stderr.on('data', (words: Buffer) => (said += words.toString()));
  const ending = new Promise<number | null>((resolve) => {
    program.once('close', resolve);
    program.once('close', () => startedPrograms.delete(program));
  });
  return {
    program,
    ending,
    says: (text: string) => eventually(async () => said.includes(text), PATIENCE_MS),
    said: () => said,
    async address(): Promise<string> {
      await eventually(async () => fs.existsSync(addressFile) && fs.statSync(addressFile).size > 0, PATIENCE_MS);
      return fs.readFileSync(addressFile, 'utf8');
    },
  };
}

const isIn = (page: Page, state: string) =>
  page.waitForSelector(`.jasm[data-state="${state}"]`).then(
    () => true,
    () => false,
  );

export const commandWords: Part = {
  name: 'command words',
  async run({ check }) {
    const place = createPlace();
    const photo = path.join(place.folder, 'photo.jpg');
    const archive = path.join(place.folder, 'archive.zip');
    fs.writeFileSync(photo, 'no archive');
    fs.writeFileSync(archive, 'PK\u0003\u0004 and no game');
    const refusals: [what: string, words: string[], says: string, exitCode: number][] = [
      ['no file', [], 'Which game? Name a JAR file.\nUsage: npx jasm-player game.jar', 2],
      ['two files', [GAME, GAME], 'One game at a time.', 2],
      ['an option that is not there', ['--loud', GAME], "Unknown option '--loud'", 2],
      ['a missing file', ['missing.jar'], 'missing.jar does not exist.', 1],
      ['a folder', [place.folder], 'is a folder, not a JAR file.', 1],
      ['another file', [photo], 'photo.jpg is not a JAR file.', 1],
      ['an archive without a game', [archive], 'archive.zip is not a phone game', 1],
      ['a browser that is not there', ['--browser', '/missing', GAME], 'There is no browser at /missing.', 1],
      ['--help', ['--help'], place.home, 0],
      ['--version', ['--version'], '0.1.0', 0],
    ];
    await Promise.all(
      refusals.map(async ([what, words, says, exitCode]) => {
        const command = start(place, words);
        const code = await command.ending;
        check(`it answers ${what}`, code === exitCode && command.said().includes(says), `${code}: ${command.said()}`);
      }),
    );
    place.remove();
  },
};

export const command: Part = {
  name: 'command',
  async run({ check, shoot, visit }) {
    const place = createPlace();
    const { page, complaints } = await visit('/');
    const open = async (...words: string[]) => {
      const started = start(place, ['--browser', PRETEND_BROWSER, ...words]);
      await page.goto(await started.address());
      return started;
    };

    let started = await open(GAME);
    check('it plays at once', await isIn(page, 'running'), complaints);
    check('and says so', await started.says('Red Route is running. Close its window to stop.'), started.said());
    check('the window has the name of the game', (await page.title()) === 'Red Route', await page.title());
    await page.setViewportSize({ width: 440, height: 670 });
    await shoot(page, 'command');
    const address = new URL(page.url());
    const guessed = await fetch(`${address.origin}/`);
    const secret = await fetch(new URL('/about', address));
    check('only its own page is let in', guessed.status === 403 && secret.status === 403);
    await page.click('.jasm-button-keep');
    await page.waitForSelector('text=Moment saved');
    await page.reload();
    check('it survives a reload', await isIn(page, 'running'));
    await page.goto('about:blank');
    check('closing the window ends it', (await started.ending) === 0, started.said());
    check('it leaves no temporary files', !fs.readdirSync(place.temporary).length);

    started = await open(GAME);
    await isIn(page, 'running');
    await page.click('.jasm-button-settings');
    await page.click('text=Saves');
    check('the moment is there the next time', await page.waitForSelector('.jasm-moment').then(() => true));
    started.program.kill('SIGINT');
    check('it can be interrupted', (await started.ending) === 130, started.said());

    started = await open('--no-saves', GAME);
    await isIn(page, 'running');
    check('without saves there is no button for it', await page.isHidden('.jasm-button-keep'));
    await page.goto('about:blank');
    await started.ending;

    const damaged = path.join(place.folder, 'damaged.jar');
    fs.writeFileSync(damaged, 'PK\u0003\u0004 META-INF/MANIFEST.MF');
    started = await open(damaged);
    check('a damaged game is told in both places', await isIn(page, 'failed'));
    await page.goto('about:blank');
    check('and in the exit code', (await started.ending) === 1, started.said());
    place.remove();
  },
};

export const commandInTab: Part = {
  name: 'command in a tab',
  async run({ check, visit }) {
    const place = createPlace();
    const { page } = await visit('/');
    const started = start(place, ['--browser', PRETEND_BROWSER, GAME], { BROWSER_FAILS: 'yes' });
    check('without a window it opens a tab', await started.says('in a tab of your browser'), started.said());
    await page.goto(await started.address());
    check('the game runs there', await isIn(page, 'running'));
    check('and it says how to stop', await started.says('Close its tab to stop.'), started.said());
    await page.close();
    check('closing the tab ends it', (await started.ending) === 0);
    place.remove();
  },
};
