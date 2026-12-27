import fs from 'node:fs';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { Args } from '../../tools/lib/args.ts';
import { inRoot } from '../../tools/lib/paths.ts';
import { DamagedGames } from './damaged-games/damage.ts';
import { Results } from './damaged-games/results.ts';
import { Trial } from './damaged-games/trial.ts';

const USAGE = `usage: node tests/emulator/damaged-games.ts [--count N] [--seconds N] [--from N] [--all] [--wasm FILE] [JAR ...]
       node tests/emulator/damaged-games.ts --case N [--keep FILE.jar] [JAR ...]
Damages games in many ways and opens each as the player does. Whatever a file holds, the game runs, ends, or stops with
a fault that says why; the emulator must not crash or stay in one call for good. Every damaged file has a number: the
same number and the same games give the same file again.
  --count, --from   how many, and from which number on; 1500 from 0 if not said
  --seconds         ends after this time, 600 if not said
  --all             prints how every file ended, not only the bad ones
  --case, --keep    plays one number alone, and writes its file
  --wasm            another build; one that was built with --symbols names the functions
Without a JAR it takes Red Route and the games for tests that are in .blood/.`;
const GAMES_FOR_TESTS = ['screens', 'letters', 'probe', 'reply', 'bench'];

const args = new Args(USAGE);
const isOneCase = args.rest.includes('--case');
const first = isOneCase ? args.number('--case', 0) : args.number('--from', 0);
const count = args.number('--count', isOneCase ? 1 : 1500);
const seconds = args.number('--seconds', 600);
const keptFile = args.value('--keep');
const wasm = path.resolve(args.value('--wasm') ?? inRoot('web/bin/jasm.wasm'));
const printsAll = args.has('--all') || isOneCase;
const givenJars = args.expectRest(0, Infinity);
const ownJars = GAMES_FOR_TESTS.map((name) => inRoot('.blood', `${name}.jar`)).filter((file) => fs.existsSync(file));
const games = new DamagedGames(givenJars.length ? givenJars : [inRoot('web/demo/red-route.jar'), ...ownJars]);
const results = new Results({ keepsDetails: isOneCase });

const end = Date.now() + seconds * 1000;
let next = first;
async function playOneAfterTheOther(): Promise<void> {
  const trial = new Trial(wasm);
  while (next < first + count && Date.now() < end) {
    const number = next++;
    const damaged = games.make(number);
    if (keptFile && isOneCase) fs.writeFileSync(keptFile, damaged.jar);
    const start = performance.now();
    const result = await trial.play(damaged.jar, number);
    results.add(result, number, damaged, performance.now() - start);
  }
  await trial.close();
}
const atOnce = Math.min(count, Math.max(1, availableParallelism() >> 1));
await Promise.all(Array.from({ length: atOnce }, playOneAfterTheOther));
results.print({ all: printsAll });
process.exit(results.hasFailures ? 1 : 0);
