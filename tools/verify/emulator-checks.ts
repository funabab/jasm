import fs from 'node:fs';
import { errorMessage } from '../../web/src/shared/errors.ts';
import { inRoot } from '../lib/paths.ts';
import { failIfAny, isInstalled, lastLine, run, runNode, runPython } from './commands.ts';

const DAMAGED_FILES = 1200;

async function buildTestGame(name: 'Screens' | 'Letters' | 'Probe'): Promise<string> {
  const option = name.toLowerCase();
  const jar = inRoot('.blood', `${option}.jar`);
  const source = inRoot('tests/games', `${name}.java`);
  fs.mkdirSync(inRoot('.blood'), { recursive: true });
  const isUpToDate = fs.existsSync(jar) && fs.statSync(jar).mtimeMs >= fs.statSync(source).mtimeMs;
  if (!isUpToDate) await runPython('tests/emulator/class_library.py', `--${option}`, jar);
  return jar;
}

export const checkClassLibrary = async (): Promise<string> =>
  lastLine(await runPython('tests/emulator/class_library.py', '--browser'));

export const checkPhoneScreens = async (): Promise<string> =>
  lastLine(await runNode('tests/emulator/phone-screens.ts', await buildTestGame('Screens')));

export const checkTextEntry = async (): Promise<string> =>
  lastLine(await runNode('tests/emulator/text-entry.ts', await buildTestGame('Letters')));

export const checkHostRequests = async (): Promise<string> =>
  lastLine(await runNode('tests/browser/host-requests.ts', await buildTestGame('Probe')));

export const checkDamagedGames = async (): Promise<string> =>
  lastLine(await runNode('tests/emulator/damaged-games.ts', '--count', String(DAMAGED_FILES)));

export async function lintEmulator(): Promise<string> {
  if (!isInstalled('blood', '--version')) return 'left out: Blood is not installed';
  const findings = (await run('blood', ['lint'])).split('\n').filter((line) => line.includes(' lint['));
  failIfAny(findings, 'blood lint found');
  return '';
}

export async function checkEmulatorFromSource(): Promise<string> {
  if (!isInstalled('blood', '--version')) return 'left out: Blood is not installed';
  await run('blood', ['test']);
  await run('blood', ['build', 'jasm.cli.main', '-o', '.blood/jasm']);
  return lastLine(await runPython('tests/emulator/class_library.py'));
}

export async function checkDecoders(): Promise<string> {
  if (!isInstalled('blood', '--version')) return 'left out: Blood is not installed';
  const summaries = ['image', 'sound'].map((kind) =>
    runPython(`tests/emulator/${kind}_decoders.py`).then(lastLine, (e: unknown) => {
      const message = errorMessage(e);
      if (/ (is|are) missing: /.test(message)) return `left out: ${message}`;
      throw e;
    }),
  );
  return (await Promise.all(summaries)).join('; ');
}
