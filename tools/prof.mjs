// Sums self time per function in a .cpuprofile. usage: node tools/prof.mjs FILE [rows]
import fs from 'node:fs';
const p = JSON.parse(fs.readFileSync(process.argv[2]));
const self = new Map();
const name = new Map(p.nodes.map((n) => [n.id, n.callFrame.functionName]));
p.samples.forEach((s, i) => self.set(name.get(s), (self.get(name.get(s)) ?? 0) + p.timeDeltas[i]));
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
