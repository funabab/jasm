import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { errorMessage } from '../../web/src/shared/errors.ts';
import { inRoot, root } from '../lib/paths.ts';

const AT_ONCE = 8;
const MOST_LINES_TOLD = 20;
const INSTALLED_TOOLS = {
  oxfmt: 'node_modules/oxfmt/bin/oxfmt',
  oxlint: 'node_modules/oxlint/bin/oxlint',
  typescript: 'node_modules/typescript/bin/tsc',
};

export function run(command: string, args: readonly string[] = []): Promise<string> {
  const { promise, resolve, reject } = Promise.withResolvers<string>();
  const child = spawn(command, args, { cwd: root, env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' } });
  let output = '';
  for (const stream of [child.stdout, child.stderr])
    stream.on('data', (data: Buffer) => {
      output += data.toString();
    });
  child.on('error', (e) => reject(new Error(`${command}: ${e.message}`)));
  child.on('close', (code) => {
    if (code) reject(new Error(output.trim() || `${command} ended with ${code}`));
    else resolve(output);
  });
  return promise;
}

export const runNode = (...args: string[]): Promise<string> => run(process.execPath, args);
export const runPython = (...args: string[]): Promise<string> => run('python3', args);

export function runInstalled(tool: keyof typeof INSTALLED_TOOLS, ...args: string[]): Promise<string> {
  const file = inRoot(INSTALLED_TOOLS[tool]);
  if (!fs.existsSync(file)) throw new Error(`${tool} is missing: run npm install in the folder of the repository`);
  return runNode(file, ...args);
}

export const isInstalled = (command: string, ...args: string[]): boolean => !spawnSync(command, args).error;

export const lastLine = (output: string): string => output.trim().split('\n').at(-1) ?? '';

export function failIfAny(found: readonly string[], why: string): void {
  if (found.length) throw new Error(`${why}:\n${found.slice(0, MOST_LINES_TOLD).join('\n')}`);
}

export async function runForEach(items: readonly string[], check: (item: string) => Promise<unknown>): Promise<void> {
  const waiting = [...items];
  const failures: string[] = [];
  const checkOneAfterTheOther = async () => {
    for (let item = waiting.shift(); item !== undefined; item = waiting.shift())
      await check(item).catch((e: unknown) => failures.push(errorMessage(e)));
  };
  await Promise.all(Array.from({ length: AT_ONCE }, checkOneAfterTheOther));
  failIfAny(failures, 'these fail');
}
