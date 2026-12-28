import fs from 'node:fs';
import { errorMessage } from '../../web/src/shared/errors.ts';
import { inRoot } from '../lib/paths.ts';
import { lastLine, runNode } from './commands.ts';

const PARTS_FOR_CI = 'package,playing,failures,saves,embedding,iframe,command words,command';

async function playParts(...options: string[]): Promise<string> {
  const output = await runNode('tests/sdk/run.ts', ...options).catch((e: unknown) => {
    const lines = errorMessage(e).split('\n');
    throw new Error(lines.filter((line) => line && !line.startsWith('ok ')).join('\n'));
  });
  return lastLine(output);
}

export async function buildPackage(): Promise<string> {
  if (!fs.existsSync(inRoot('sdk/node_modules'))) throw new Error('its tools are missing: npm ci --prefix sdk');
  await runNode('sdk/build/build.ts');
  await runNode('sdk/build/site.ts');
  return 'sdk/dist';
}

export const playPackageForCi = (): Promise<string> => playParts('--only', PARTS_FOR_CI);
export const playPackage = (): Promise<string> => playParts();

export async function playPackageEverywhere(): Promise<string> {
  const results: string[] = [];
  for (const engine of ['chrome', 'safari', 'firefox']) results.push(`${engine} ${await playParts('--in', engine)}`);
  return results.join('; ');
}
