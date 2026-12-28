import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { PLAYER_ATTRIBUTES } from '../../sdk/src/attribute-options.ts';
import { DEFAULT_SETTINGS } from '../../sdk/src/player/settings/values.ts';
import { inRoot } from '../../tools/lib/paths.ts';
import { isRecord, isString, recordOf } from '../../web/src/shared/guards.ts';

const isPackage = recordOf<{ exports: Record<string, unknown>; version: string }>(
  { exports: isRecord, version: isString },
  {},
);
const PAGES = inRoot('web/src/docs/pages');
const read = (file: string) => fs.readFileSync(inRoot(file), 'utf8');
const readPage = (name: string) => read(`web/src/docs/pages/${name}.md`);
const types = read('sdk/src/types.ts');

function membersOf(interfaceName: string): string[] {
  const body = new RegExp(`interface ${interfaceName}\\b[^{]*\\{\\n([\\s\\S]*?)\\n\\}`).exec(types)?.[1] ?? '';
  const names = [...body.matchAll(/^ {2}(?:readonly )?(\w+)/gm)].map(([, name = '']) => name);
  assert.ok(names.length, `types.ts has no ${interfaceName}`);
  return names;
}

function choicesOf(typeName: string): string[] {
  const body = new RegExp(`type ${typeName} =([^;]+);`).exec(types)?.[1] ?? '';
  const names = [...body.matchAll(/'([^']+)'/g)].map(([, name = '']) => name);
  assert.ok(names.length, `types.ts has no ${typeName}`);
  return names;
}

function headingsOf(name: string): string {
  return readPage(name)
    .split('\n')
    .filter((line) => /^#{2,3} /.test(line))
    .join('\n');
}

const missingIn = (text: string, names: readonly string[], form: (name: string) => string) =>
  names.filter((name) => !text.includes(form(name)));

test('the reference has every option, method, event, setting and error', () => {
  const heading = (name: string) => `\`${name}\``;
  assert.deepEqual(missingIn(headingsOf('options'), membersOf('PlayerOptions'), heading), []);
  assert.deepEqual(missingIn(headingsOf('events'), membersOf('PlayerEvents'), heading), []);
  assert.deepEqual(missingIn(headingsOf('settings'), Object.keys(DEFAULT_SETTINGS), heading), []);
  assert.deepEqual(missingIn(headingsOf('errors'), choicesOf('JasmErrorCode'), heading), []);
  assert.deepEqual(
    missingIn(headingsOf('storage'), membersOf('JasmStorage'), (name) => `\`${name}(`),
    [],
  );
  const player = readPage('player');
  assert.deepEqual(
    membersOf('JasmPlayer').filter((name) => !player.includes(`\`${name}(`) && !player.includes(`| \`${name}\` |`)),
    [],
  );
});

test('the reference has every choice', () => {
  assert.deepEqual(
    missingIn(readPage('settings'), choicesOf('Upscaler'), (name) => `| \`${name}\` |`),
    [],
  );
  assert.deepEqual(
    missingIn(readPage('events'), choicesOf('PlayerState'), (name) => `| \`${name}\` |`),
    [],
  );
  assert.deepEqual(
    missingIn(readPage('player'), membersOf('SavedMoment'), (name) => `| \`${name}\` |`),
    [],
  );
});

test('the page of the element has every attribute and method', () => {
  const page = readPage('element');
  const inCode = (name: string) => `\`${name}`;
  assert.deepEqual(missingIn(page, [...PLAYER_ATTRIBUTES], inCode), []);
  assert.deepEqual(missingIn(page, membersOf('JasmPlayerElement'), inCode), []);
});

test('classes and variables of the docs are in the player', () => {
  const page = readPage('css');
  const styles = `${read('sdk/src/player/player.css')}${read('sdk/src/player/letters.css')}`;
  const named = [...page.matchAll(/`(-{0,2}jasm-[\w-]+)`/g)].map(([, name = '']) => name);
  assert.ok(named.length > 30);
  const view = read('sdk/src/player/view.ts');
  const isThere = (name: string) => {
    const button = /^jasm-button-(\w+)$/.exec(name)?.[1];
    return button
      ? view.includes(`${button}: createIconButton`)
      : styles.includes(name.startsWith('--') ? name : `.${name}`);
  };
  assert.deepEqual(
    named.filter((name) => !isThere(name)),
    [],
  );
  const variables = [...(/^\.jasm \{([^}]+)\}/m.exec(styles)?.[1] ?? '').matchAll(/(--jasm-\w+):/g)];
  assert.deepEqual(
    variables.map(([, name = '']) => name).filter((name) => !page.includes(`\`${name}\``)),
    [],
  );
});

test('what the examples import is in the package', () => {
  const about: unknown = JSON.parse(read('sdk/package.json'));
  assert.ok(isPackage(about));
  const { exports: entries, version } = about;
  const index = read('sdk/src/index.ts') + types;
  for (const name of fs.readdirSync(PAGES)) {
    const page = read(`web/src/docs/pages/${name}`);
    for (const [, names, path = ''] of page.matchAll(/import (?:\{([^}]+)\} from )?'jasm-player(\/[\w./]+)?'/g)) {
      assert.ok(`.${path}` in entries, `${name}: jasm-player${path}`);
      if (path || !names) continue;
      const imported = names.split(',').map((part) => part.replace(/^\s*(type )?/, '').replace(/ as .*/, ''));
      for (const one of imported) assert.match(index, new RegExp(`\\b${one.trim()}\\b`), `${name}: ${one}`);
    }
    for (const [, named] of page.matchAll(/jasm-player@([\d.]+)/g)) assert.equal(named, version, name);
  }
  for (const [, named] of read('web/src/docs/ways.md').matchAll(/jasm-player@([\d.]+)/g)) assert.equal(named, version);
});
