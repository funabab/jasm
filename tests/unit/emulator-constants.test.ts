// web/js/ and the emulator agree on numbers that stand in both: the opcodes, places in guest memory,
// and what each jm_ function takes. Nothing else would tell that they had come apart, only games that
// crash. The Blood source is the truth here.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { must } from '../../tools/lib/args.ts';
const top = path.join(import.meta.dirname, '../..');
const read = (f: string) => fs.readFileSync(path.join(top, f), 'utf8');
const consts = (f: string): Record<string, number> =>
  Object.fromEntries(
    [...read(f).matchAll(/^(?:pub )?const (\w+): u32 = (0x[\dA-Fa-f_]+|\d+)/gm)].map(([, n = '', v = '']) => [
      n,
      Number(v.replaceAll('_', '')),
    ]),
  );
const jit = read('web/src/emulator/machine/jit.ts');
const core = read('web/src/emulator/machine/machine.ts');
const abi = read('wasm/abi.blood');

test('the opcodes of the translator are those of core/op.blood', () => {
  const [, list = '', count = ''] = must(
    /const \[\s*(NOP[^\]]+)\] = Array\((\d+)\)\.keys\(\)/.exec(jit),
    'the opcodes in jit.ts',
  );
  const names = list
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  assert.equal(names.length, +count, 'as many names as numbers');
  assert.deepEqual(Object.fromEntries(names.map((n, i) => [n, i])), consts('core/op.blood'));
});

test('places in guest memory are those of the core', () => {
  const blood = { ...consts('core/mem.blood'), ...consts('core/class.blood'), ...consts('core/exec.blood') };
  const ours = jit.slice(0, jit.indexOf('// core/op.blood'));
  const found = [...ours.matchAll(/\b([RMC]_[A-Z]+|CHAIN) = (\d+)/g)].map(([, n = '', v = '']): [string, number] => [
    n,
    +v,
  ]);
  assert.ok(found.length >= 20, 'they are still written the way this test reads them');
  for (const [n, v] of found) assert.equal(v, blood[n === 'CHAIN' ? 'CHAIN_LEN' : n], n);
  assert.equal(+must(/G_COLOR = (\d+)/.exec(ours)?.[1], 'G_COLOR in jit.ts'), consts('core/nat_lcdui.blood').G_COLOR);
  const [, base = '', lines = ''] = must(/LINES = (0x[\dA-Fa-f]+) - (\d+) \* 16/.exec(ours), 'LINES in jit.ts');
  assert.equal(+lines, blood.LINES);
  const stack = (what: string) => must(blood[`STACK_${what}`], `STACK_${what} in core/`);
  assert.equal(+base, stack('BASE') + stack('COUNT') * stack('SIZE'));
});

// A slice is two numbers on the way: where it is and how long.
const wanted = new Map(
  [...abi.matchAll(/@export\("(\w+)"\)\s*(?:@\w+[^\n]*\s*)*pub fn \w+\(([^)]*)\)/g)].map(([, name = '', args = '']) => [
    name,
    args
      .split(',')
      .filter((a) => a.trim())
      .reduce((n, a) => n + (/\[/.test(a) ? 2 : 1), 0),
  ]),
);
/** The calls of jm_ functions in a source: the name and how many arguments. */
function* calls(src: string): Generator<[string, number]> {
  for (const m of src.matchAll(/\.(jm_\w+)\(/g)) {
    let deep = 1;
    let n = 0;
    let any = false;
    let i = m.index + m[0].length;
    for (; deep; i++) {
      const c = src.charAt(i);
      if (/[([{]/.test(c)) deep++;
      else if (/[)\]}]/.test(c)) deep--;
      else if (c === ',' && deep === 1) n++;
      if (deep && !/\s/.test(c)) any = true;
    }
    yield [m[1] ?? '', any ? n + 1 : 0];
  }
}
test('every jm_ function is called with what it takes', () => {
  assert.ok(wanted.size >= 25, `the exports are still written the way this test reads them (${wanted.size})`);
  let n = 0;
  for (const f of fs
    .readdirSync(path.join(top, 'web/src/emulator'), { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.ts')))
    for (const [name, args] of calls(read('web/src/emulator/' + f))) {
      n++;
      assert.ok(wanted.has(name), `${f}: ${name} is not exported`);
      assert.equal(args, wanted.get(name), `${f}: ${name}`);
    }
  assert.ok(n >= 40);
});

test('the numbers given to jm_state and jm_set mean something', () => {
  const body = (name: string) => {
    const at = abi.indexOf(`priv fn ${name}(`);
    return abi.slice(at, abi.indexOf('\n}', at));
  };
  const state = new Set([...body('state_of').matchAll(/^\s+(\d+) =>/gm)].map(([, n = '']) => +n));
  const set = new Set([...body('set_of').matchAll(/what == (\d+)/g)].map(([, n = '']) => +n));
  for (const [, n = ''] of (core + jit).matchAll(/jm_state\([^,]+, (\d+)\)/g))
    assert.ok(state.has(+n), `jm_state ${n}`);
  for (const [, n = ''] of (core + jit).matchAll(/jm_set\([^,]+, (\d+),/g)) assert.ok(set.has(+n), `jm_set ${n}`);
});

const module = path.join(top, 'web/bin/jasm.wasm');
test(
  'the emulator that is here has them all',
  { skip: !fs.existsSync(module) && 'no web/bin/jasm.wasm: node tools/emulator/release-files.ts' },
  async () => {
    const has = new Set(
      WebAssembly.Module.exports(await WebAssembly.compile(fs.readFileSync(module))).map((e) => e.name),
    );
    assert.deepEqual(
      [...wanted.keys()].filter((n) => !has.has(n)),
      [],
    );
  },
);
test('abi.ts lists only what the emulator exports, and what each function takes', () => {
  const ours = [...read('web/src/emulator/machine/abi.ts').matchAll(/^ {2}(jm_\w+)\(([^)]*)\): /gm)].map(
    ([, name = '', args = '']): [string, number] => [name, args.split(',').filter((a) => a.trim()).length],
  );
  assert.ok(ours.length >= 25, 'it is still written the way this test reads it');
  for (const [name, args] of ours) assert.equal(args, wanted.get(name), name);
});
