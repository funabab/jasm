import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { must } from '../../tools/lib/args.ts';
import { inRoot } from '../../tools/lib/paths.ts';
import * as guestLayout from '../../web/src/emulator/machine/translator/guest-layout.ts';

type Numbers = Record<string, number>;

const machineFolder = 'web/src/emulator/machine';
const emulatorFile = inRoot('web/bin/jasm.wasm');

const read = (file: string): string => fs.readFileSync(inRoot(file), 'utf8');

const numbersMatching = (source: string, pattern: RegExp): Numbers =>
  Object.fromEntries(
    [...source.matchAll(pattern)].map(([, name = '', value = '']) => [name, Number(value.replaceAll('_', ''))]),
  );

const bloodNumbers = (file: string): Numbers =>
  numbersMatching(read(file), /^(?:pub )?const (\w+): u(?:32|64) = (0x[\dA-Fa-f_]+|\d+)$/gm);

const hostNumbers = (file: string): Numbers =>
  numbersMatching(read(`${machineFolder}/${file}`), /^export const (\w+) = (0x[\da-f]+|\d+);$/gm);

const bloodFunction = (source: string, name: string): string => {
  const start = source.search(new RegExp(`\\bfn ${name}\\(`));
  assert.ok(start >= 0, `${name} is in the Blood source`);
  return source.slice(start, source.indexOf('\n}', start));
};

const matchedNumbers = (body: string): number[] =>
  [...body.matchAll(/^\s+(\d+) =>|\bwhat == (\d+)/gm)].map(([, inMatch, inIf]) => Number(inMatch ?? inIf));

const wordsOfParameters = (parameters: string): number =>
  parameters
    .split(',')
    .filter((parameter) => parameter.trim())
    .reduce((words, parameter) => words + (parameter.includes('[') ? 2 : 1), 0);

const abiSource = read('wasm/abi.blood');
const exportedFunctions: Numbers = Object.fromEntries(
  [...abiSource.matchAll(/@export\("(\w+)"\)\s*(?:@\w+[^\n]*\s*)*pub fn \w+\(([^)]*)\)/g)].map(
    ([, name = '', parameters = '']) => [name, wordsOfParameters(parameters)],
  ),
);

test('the opcodes of the translator are those of core/op.blood', () => {
  const opcodes = hostNumbers('translator/opcodes.ts');
  assert.ok(Object.keys(opcodes).length > 100);
  assert.deepEqual(opcodes, bloodNumbers('core/op.blood'));
});

test('the registers and the fields of methods and classes are where the core has them', () => {
  const core = { ...bloodNumbers('core/mem.blood'), ...bloodNumbers('core/class.blood') };
  const shared = Object.entries(guestLayout).filter(([name]) => /^([RMC]_|CHAIN_LEN$)/.test(name));
  assert.ok(shared.length >= 20);
  for (const [name, value] of shared) assert.equal(value, core[name], name);
});

test('other places and limits in guest memory are those of the core', () => {
  const memory = bloodNumbers('core/mem.blood');
  const executor = read('core/exec.blood');
  const lines = bloodNumbers('core/exec.blood').LINES;
  const memoryNumber = (name: string) => must(memory[name], `${name} in core/mem.blood`);
  const heapBase = memoryNumber('STACK_BASE') + memoryNumber('STACK_COUNT') * memoryNumber('STACK_SIZE');
  const lineBytes = Number(must(/- LINES \* (\d+)$/m.exec(executor)?.[1], 'the interface cache in core/exec.blood'));
  const mostElements = Number(must(/if n > (0x\d+) \{/.exec(executor)?.[1], 'the longest array in core/exec.blood'));
  assert.equal(guestLayout.GUEST_BYTES, memory.SIZE);
  assert.equal(guestLayout.INTERFACE_CACHE_LINES, lines);
  assert.equal(guestLayout.INTERFACE_CACHE, heapBase - must(lines, 'LINES in core/exec.blood') * lineBytes);
  assert.equal(guestLayout.MOST_ELEMENTS, mostElements);
  assert.equal(guestLayout.GRAPHICS_COLOR, bloodNumbers('core/gen_fields.blood').GRAPHICS_COLOR);
});

test('the emulator knows every number that jm_state, jm_set and jm_text are given', () => {
  const given = Object.entries(hostNumbers('abi.ts'));
  const known = {
    STATE_: matchedNumbers(bloodFunction(abiSource, 'state_of')),
    SET_: matchedNumbers(bloodFunction(abiSource, 'set_of')),
    TEXT_: matchedNumbers(bloodFunction(abiSource, 'text_of')),
  };
  assert.match(bloodFunction(abiSource, 'state_of'), /what >= 1000 /);
  known.STATE_.push(1000);
  for (const [prefix, numbers] of Object.entries(known)) {
    const used = given.filter(([name]) => name.startsWith(prefix));
    assert.ok(used.length >= 5, prefix);
    for (const [name, value] of used) assert.ok(numbers.includes(value), name);
  }
});

test('the translator knows the methods that generate_api.py leaves to it', () => {
  const builtInMethods = read(`${machineFolder}/translator/built-in-methods.ts`);
  const kinds = numbersMatching(builtInMethods, /^const (\w+) = (\d+);$/gm);
  const generator = read('tools/emulator/generate_api.py');
  const table = must(/^DONE_BY_THE_BROWSER = \{([^}]*)\}/m.exec(generator)?.[1], 'DONE_BY_THE_BROWSER');
  const expected = {
    str_length: kinds.LENGTH_OF_STRING,
    str_char_at: kinds.CHAR_OF_STRING,
    sb_length: kinds.COUNT_OF_BUFFER,
    vec_size: kinds.COUNT_OF_BUFFER,
    sb_char_at: kinds.CHAR_OF_BUFFER,
    sb_add_char: kinds.APPEND_CHAR,
    vec_at: kinds.ELEMENT_OF_VECTOR,
    vec_empty: kinds.IS_VECTOR_EMPTY,
    sys_copy: kinds.COPY_ARRAY,
    m_abs_i: kinds.ABSOLUTE,
    m_max_i: kinds.MAXIMUM,
    m_min_i: kinds.MINIMUM,
    g_set_color: kinds.SET_COLOR,
    box_i: kinds.UNBOX,
  };
  assert.deepEqual(numbersMatching(table, /"(\w+)": (\d+)/g), expected);
  const translated = [...builtInMethods.matchAll(/^ {4}case (\w+):$/gm)].map(([, name = '']) => kinds[name]);
  assert.deepEqual(new Set(translated), new Set(Object.values(expected)));
  const firstReadField = Number(must(/\{(0x\d+) \+ int/.exec(generator)?.[1], 'get_words in generate_api.py'));
  assert.equal(firstReadField >> 16, kinds.READ_FIELD);
});

test('abi.ts declares only what the emulator exports, and what each function takes', () => {
  const declared = [...read(`${machineFolder}/abi.ts`).matchAll(/^ {2}(jm_\w+)\(([^)]*)\): /gm)];
  assert.ok(declared.length >= 25);
  for (const [, name = '', parameters = ''] of declared)
    assert.equal(wordsOfParameters(parameters), exportedFunctions[name], name);
});

test(
  'the emulator that is here has them all',
  { skip: !fs.existsSync(emulatorFile) && 'no web/bin/jasm.wasm: node tools/emulator/release-files.ts' },
  async () => {
    const compiled = await WebAssembly.compile(fs.readFileSync(emulatorFile));
    const present = new Set(WebAssembly.Module.exports(compiled).map(({ name }) => name));
    assert.deepEqual(
      Object.keys(exportedFunctions).filter((name) => !present.has(name)),
      [],
    );
  },
);
