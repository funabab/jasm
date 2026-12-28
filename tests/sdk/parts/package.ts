import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { promisify } from 'node:util';
import { isRecord, isString } from '../../../web/src/shared/guards.ts';
import { inRoot } from '../../../tools/lib/paths.ts';
import type { Part } from '../shopper.ts';

const PACKED_LIMIT_BYTES = 620_000;
const IN_BROWSER_ONLY = "require('node:assert/strict').equal(typeof document, 'undefined');";

const readPackage = (name: string) => fs.readFileSync(inRoot('sdk', name), 'utf8');

function filesNamedIn(exported: unknown): string[] {
  if (isString(exported)) return exported.includes('*') ? [] : [exported];
  return isRecord(exported) ? Object.values(exported).flatMap(filesNamedIn) : [];
}

export const packageItself: Part = {
  name: 'package',
  async run({ check }) {
    for (const name of ['index', 'element', 'react', 'vue']) {
      const script = `${IN_BROWSER_ONLY} import('./dist/${name}.js').then(() => console.log('loaded'))`;
      const { stdout } = await promisify(execFile)(process.execPath, ['-e', script], { cwd: inRoot('sdk') });
      check(`${name}.js can be loaded on a server`, stdout.trim() === 'loaded', stdout);
    }
    check('Next draws react.js in the browser', readPackage('dist/react.js').startsWith('"use client"'));
    const description: unknown = JSON.parse(readPackage('package.json'));
    const exported = isRecord(description) ? filesNamedIn(description.exports) : [];
    const missing = exported.filter((file) => !fs.existsSync(inRoot('sdk', file)));
    check('every file it names is there', exported.length > 5 && !missing.length, missing);
    const types = fs.readdirSync(inRoot('sdk/dist'), { recursive: true, encoding: 'utf8' });
    const leaking = types.filter(
      (name) => name.endsWith('.d.ts') && /\.ts['"]|web\/src/.test(readPackage(`dist/${name}`)),
    );
    check('its types name only files of the package', !leaking.length, leaking);
    const { stdout } = await promisify(execFile)('npm', ['pack', '--dry-run', '--json'], { cwd: inRoot('sdk') });
    const size = Number(/"size": (\d+)/.exec(stdout)?.[1]);
    check(`packed it takes less than ${PACKED_LIMIT_BYTES / 1000} KB`, size < PACKED_LIMIT_BYTES, size);
  },
};
