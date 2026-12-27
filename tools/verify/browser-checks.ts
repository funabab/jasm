import { spawn } from 'node:child_process';
import net from 'node:net';
import { errorMessage } from '../../web/src/shared/errors.ts';
import { root } from '../lib/paths.ts';
import { lastLine, runNode } from './commands.ts';

const PARTS_FOR_CI = 'pages,files,storage,moved,offline,adult,damaged,only the list,site down,app';
const PARTS_THAT_MEASURE_TIME = 'sound,controller,dropped,typing,typing by controller,in a hurry';

let server: Promise<string> | undefined;
const site = (): Promise<string> => (server ??= startServer());

function findFreePort(): Promise<number> {
  const { promise, resolve, reject } = Promise.withResolvers<number>();
  const probe = net.createServer().listen(0, '127.0.0.1', () => {
    const address = probe.address();
    probe.close(() => {
      if (address && typeof address === 'object') resolve(address.port);
      else reject(new Error('no port is free'));
    });
  });
  return promise;
}

async function startServer(): Promise<string> {
  const port = await findFreePort();
  const child = spawn(process.execPath, ['tools/website/serve.ts', String(port)], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  process.on('exit', () => child.kill());
  await new Promise<unknown>((resolve, reject) => {
    child.stdout.once('data', resolve);
    child.once('exit', () => reject(new Error('tools/website/serve.ts ended')));
  });
  return `http://localhost:${port}`;
}

const linesNotStarting = (output: string, start: string) =>
  output.split('\n').filter((line) => !line.startsWith(start));

async function playParts(option: '--only' | '--not', parts: string): Promise<string> {
  const output = await runNode('tests/browser/run.ts', await site(), option, parts).catch((e: unknown) => {
    throw new Error(linesNotStarting(errorMessage(e), 'ok ').join('\n'));
  });
  const leftOut = [...output.matchAll(/^left out ([^:]*)/gm)].map(([, name]) => name);
  return lastLine(output) + (leftOut.length ? `; left out here: ${leftOut.join(', ')}` : '');
}

export const playPartsForCi = (): Promise<string> => playParts('--only', PARTS_FOR_CI);
export const playAllParts = (): Promise<string> => playParts('--not', PARTS_THAT_MEASURE_TIME);

export async function playAllPartsWithSafari(): Promise<string> {
  const summary = await playAllParts();
  if (summary.includes('left out')) throw new Error('WebKit is missing: npx playwright-core install webkit');
  return summary;
}

export async function playPartsThatMeasureTime(): Promise<string> {
  try {
    return await playParts('--only', PARTS_THAT_MEASURE_TIME);
  } catch (e) {
    const failures = errorMessage(e)
      .split('\n')
      .filter((line) => line.startsWith('FAIL'));
    const summary = await playParts('--only', PARTS_THAT_MEASURE_TIME);
    return `${summary} the second time; the first time: ${failures.join('; ')}`;
  }
}

export const checkDownloadCache = async (): Promise<string> =>
  lastLine(await runNode('tests/browser/download-cache.ts', await site()));
