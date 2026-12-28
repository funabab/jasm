import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { errorMessage } from '../../../web/src/shared/errors.ts';
import { findBrowser, openTab, openWindow } from './game-window.ts';
import { findSavesFolder, SavesFolder } from './saves-folder.ts';
import { serveGame } from './server.ts';
import type { PageReport } from './server.ts';

const USAGE = 'Usage: npx jasm-player game.jar';
const HELP = `${USAGE}

Plays a J2ME phone game in a window of its own.

  --no-saves        keep nothing
  --browser FILE    open the window with this browser, made from Chromium
  --version         say which version this is
  --help            say this

Saves are in ${findSavesFolder()}`;
const EXIT = { failure: 1, usage: 2, interrupted: 130 } as const;
const ZIP_SIGNATURE = Buffer.from('PK');
const MANIFEST = /META-INF[/\\]MANIFEST\.MF/i;
const LONGEST_START_MS = 20_000;

class Refusal extends Error {
  readonly exitCode: number;
  constructor(message: string, exitCode: number = EXIT.failure) {
    super(message);
    this.exitCode = exitCode;
  }
}

const refuseUse = (message: string) => new Refusal(`${message}\n${USAGE}`, EXIT.usage);
const codeOf = (e: unknown) => (e instanceof Error && 'code' in e ? e.code : null);

function readArguments() {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        'no-saves': { type: 'boolean' },
        browser: { type: 'string' },
        version: { type: 'boolean', short: 'v' },
        help: { type: 'boolean', short: 'h' },
      },
    });
  } catch (e) {
    throw refuseUse(errorMessage(e).split('. ')[0] ?? '');
  }
}

function readVersion(): string {
  const about: unknown = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../package.json'), 'utf8'));
  return about && typeof about === 'object' && 'version' in about ? String(about.version) : '';
}

function readGame(file: string): Buffer {
  let bytes: Buffer;
  try {
    bytes = fs.readFileSync(file);
  } catch (e) {
    const code = codeOf(e);
    if (code === 'ENOENT' || code === 'ENOTDIR') throw new Refusal(`${file} does not exist.`);
    if (code === 'EISDIR') throw new Refusal(`${file} is a folder, not a JAR file.`);
    if (code === 'EACCES' || code === 'EPERM') throw new Refusal(`You may not read ${file}.`);
    throw new Refusal(`${file} could not be read: ${errorMessage(e)}`);
  }
  if (!bytes.subarray(0, ZIP_SIGNATURE.length).equals(ZIP_SIGNATURE)) throw new Refusal(`${file} is not a JAR file.`);
  if (!MANIFEST.test(bytes.toString('latin1'))) throw new Refusal(`${file} is not a phone game: it has no manifest.`);
  return bytes;
}

function chooseBrowser(named: string | undefined): string | undefined {
  if (named && !fs.existsSync(named)) throw new Refusal(`There is no browser at ${named}.`);
  return named ?? findBrowser();
}

async function play(file: string, { browser, saves }: { browser: string | undefined; saves: SavesFolder | null }) {
  const jar = { name: path.basename(file), bytes: readGame(file) };
  let place = 'window';
  let isOpen = false;
  let hasRun = false;
  let hasFailed = false;
  let closeWindow = async () => {};

  const end = async (exitCode: number) => {
    clearTimeout(start);
    server.close();
    await closeWindow();
    process.exit(exitCode);
  };
  const nameAddress = () => console.log(`Open this address in a browser: ${server.address}`);
  const useTab = (why: string) => {
    place = 'tab';
    console.log(why);
    openTab(server.address, nameAddress);
  };
  const report = ({ what, text }: PageReport) => {
    if (what === 'error') {
      hasFailed = true;
      console.error(text);
    } else if (what === 'link') console.log(`The game wants to open ${text}`);
    else if (!hasRun) {
      hasRun = true;
      console.log(`${text || jar.name} is running. Close its ${place} to stop.`);
    }
  };

  const server = await serveGame({
    jar,
    saves,
    onOpen() {
      isOpen = true;
      clearTimeout(start);
    },
    onClose: () => void end(hasFailed && !hasRun ? EXIT.failure : 0),
    onReport: report,
  });
  const start = setTimeout(nameAddress, LONGEST_START_MS);
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(signal, () => void end(EXIT.interrupted));
  if (browser)
    closeWindow = openWindow(browser, server.address, () => {
      if (!isOpen) useTab(`${browser} did not open a window, so the game comes in a tab of your browser.`);
    });
  else useTab('There is no Chrome, Edge, Brave or Chromium, so the game comes in a tab of your browser.');
}

async function run() {
  const { values, positionals } = readArguments();
  if (values.help) return console.log(HELP);
  if (values.version) return console.log(readVersion());
  const [file, ...others] = positionals;
  if (!file) throw refuseUse('Which game? Name a JAR file.');
  if (others.length) throw refuseUse('One game at a time.');
  const saves = values['no-saves'] ? null : new SavesFolder(findSavesFolder());
  return play(file, { browser: chooseBrowser(values.browser), saves });
}

run().catch((e: unknown) => {
  console.error(errorMessage(e));
  process.exit(e instanceof Refusal ? e.exitCode : EXIT.failure);
});
