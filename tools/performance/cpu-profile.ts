// Sums self time per function in a .cpuprofile. usage: node tools/performance/cpu-profile.ts FILE [rows]
import fs from 'node:fs';
import { isNumber, isText, listOf, recordOf } from '../../web/src/shared/guards.ts';
import { must } from '../lib/args.ts';
interface Node {
  id: number;
  callFrame: { functionName: string };
}
interface Profile {
  nodes: Node[];
  samples: number[];
  timeDeltas: number[];
}
const isNode = recordOf<Node>(
  { id: isNumber, callFrame: recordOf<Node['callFrame']>({ functionName: isText }, {}) },
  {},
);
const isProfile = recordOf<Profile>(
  { nodes: listOf(isNode), samples: listOf(isNumber), timeDeltas: listOf(isNumber) },
  {},
);
const file = must(process.argv[2], 'FILE');
const p: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
if (!isProfile(p)) throw new Error(`${file} is not a .cpuprofile`);
const { timeDeltas } = p;
const self = new Map<string, number>();
const name = new Map(p.nodes.map((n) => [n.id, n.callFrame.functionName]));
p.samples.forEach((s, i) => {
  const n = must(name.get(s), `the function of node ${s}`);
  self.set(n, (self.get(n) ?? 0) + must(timeDeltas[i], `the time of sample ${i}`));
});
const all = [...self.values()].reduce((a, b) => a + b, 0);
[...self]
  .sort((a, b) => b[1] - a[1])
  .slice(0, +(process.argv[3] ?? 14))
  .forEach(([n, t]) =>
    console.log(
      (t / 1000).toFixed(0).padStart(7),
      'ms',
      ((t / all) * 100).toFixed(1).padStart(5) + '%',
      n.slice(0, 90),
    ),
  );
