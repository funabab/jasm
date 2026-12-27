// Small modules without a page: which places games may come from, key presses, openings, and the
// language a game is told.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { allowed, answers } from '../../web/src/emulator/games/allowed-hosts.ts';
import { Presser, KEYS, CODE, KEYBOARD, PAD } from '../../web/src/emulator/player/keys.ts';
import { presses, TAP } from '../../web/src/emulator/discovery/game-opening.ts';
import { localeOf } from '../../web/src/emulator/machine/locale.ts';
import { LOOKS, known, FIRST } from '../../web/src/emulator/picture/upscaler-options.ts';
import { genuine, sumOf } from '../../web/src/emulator/games/sources.ts';
import { fromFile } from '../../web/src/emulator/games/game-addresses.ts';
import { examine } from '../../web/src/emulator/discovery/screen-size-check.ts';
import { painted } from '../../web/src/player/library/covers.ts';
import type { Facts } from '../../web/src/player/library/covers.ts';
import type { CatalogSource } from '../../web/src/emulator/games/game.ts';

test('games are asked for in the Internet Archive and nowhere else', () => {
  assert.ok(allowed('https://archive.org/download/x/y.zip/a.jar'));
  for (const u of [
    'http://archive.org/a.jar',
    'https://archive.org.evil.test/a.jar',
    'https://evil.test/archive.org',
    'https://archive.org:8443/a',
    'https://me@archive.org/a',
    'https://ia800100.us.archive.org/a',
    '//archive.org/a',
    'a.jar',
    '',
  ])
    assert.ok(!allowed(u), u);
  assert.ok(answers('https://ia800100.us.archive.org/a'));
  assert.ok(!answers('https://notarchive.org/a'));
  assert.ok(!answers('http://ia800100.us.archive.org/a'));
});
test('a file is what the list means only if it is that very file', async () => {
  const jar = Uint8Array.from(Buffer.from('jar')).buffer;
  const source: CatalogSource = { kind: 'catalog', id: 'site', name: '' };
  const site = { source };
  const sum = await sumOf(jar);
  assert.equal(sum.length, 22);
  assert.ok(await genuine({ ...site, sum }, jar));
  assert.ok(!(await genuine({ ...site, sum: 'x' }, jar)));
  assert.ok(!(await genuine(site, jar)));
  assert.ok(await genuine({ source: { kind: 'mine', id: 'mine', name: '' } }, jar));
  for (const what of [undefined, null, {}, 'jar', new Uint8Array(jar)])
    assert.ok(!(await genuine({ ...site, sum }, what)), 'something else was kept in its place');
});
test('every game gets a cover, whatever its name', () => {
  // A canvas is only asked for its context here, and the sign takes whatever has one.
  const sign: { painted(g: Facts, canvas: object, w: number, h: number): string } = { painted };
  const canvas = { getContext: () => ({ fillRect() {} }) };
  for (const title of ['Snake', 'Чёрный - Белый', '- : -', '::', '...', '!', '', undefined, 'A'.repeat(300)])
    assert.match(sign.painted({ title, maker: 'x' }, canvas, 90, 120), /^[a-z]+$/, title);
});
test('a key goes up when the last finger lets go', () => {
  const said: string[] = [];
  const p = new Presser((n, d) => said.push(n + (d ? '+' : '-')));
  p.set('up', 'a', true);
  p.set('up', 'b', true);
  p.set('up', 'a', false);
  assert.deepEqual(said, ['up+']);
  p.set('up', 'b', false);
  p.set('5', 'a', true);
  p.clear();
  p.clear();
  assert.deepEqual(said, ['up+', 'up-', '5+', '5-']);
});
test('keyboard and controller press only keys there are', () => {
  const all = new Set([...KEYS.map(([n]) => n), 'pause', 'keep']);
  for (const v of [...Object.values(KEYBOARD), ...Object.values(PAD)]) assert.ok(all.has(v), v);
  assert.equal(CODE.softl, -6);
});
test('an opening is written as presses', () =>
  assert.deepEqual(presses('200:d-4 100:-5 900:u-4 150:53'), [
    [100, -5, true],
    [150, 53, true],
    [100 + TAP, -5, false],
    [200, -4, true],
    [150 + TAP, 53, false],
    [900, -4, false],
  ]));
test('a look from another version is the first one', () => {
  assert.equal(known('gone'), FIRST);
  assert.equal(known('lcd'), 'lcd');
  assert.equal(new Set(LOOKS.map((l) => l.id)).size, LOOKS.length);
});
test('without the emulator a new game gets no pictures, and its dialog goes on', async () => {
  const x = examine(new ArrayBuffer(8));
  await assert.rejects(x.size);
  assert.deepEqual(await x.shots([[176, 208]]), [{ size: [176, 208], px: null }]);
});
test('a title is read from a file name', () =>
  assert.deepEqual(
    ['Bounce_Tales_(240x320).jar', 'a/b/SnakeXenzia.JAR', '(240x320).jar'].map((f) => fromFile(f).title),
    ['Bounce Tales', 'Snake Xenzia', '(240x320)'],
  ));

/** A ZIP with nothing but its directory: that is all localeOf looks at. */
function zip(...names: string[]) {
  const parts = names.map((n) => {
    const t = Buffer.from(n);
    const h = Buffer.alloc(46);
    h.writeUInt32LE(0x02014b50);
    h.writeUInt16LE(t.length, 28);
    return Buffer.concat([h, t]);
  });
  const dir = Buffer.concat(parts);
  const e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50);
  e.writeUInt16LE(names.length, 10);
  const all = Buffer.concat([dir, e]);
  return all.buffer.slice(all.byteOffset, all.byteOffset + all.length);
}
test('a game is told the language it knows', () => {
  assert.equal(localeOf(zip('a.class'), 'de'), 'de-DE');
  assert.equal(localeOf(zip('lang.de', 'lang.es-ES'), 'de'), 'de');
  assert.equal(localeOf(zip('lang.de', 'lang.es-ES'), 'es-MX'), 'es-ES');
  assert.equal(localeOf(zip('lang.de'), 'fr'), 'fr-FR');
  assert.equal(localeOf(new ArrayBuffer(3), 'pt-BR'), 'pt-BR');
  assert.equal(localeOf(zip(), '!!'), 'en-US');
});
test('Red Route is a JAR that can be read', () => {
  const b = fs.readFileSync(path.join(import.meta.dirname, '../../web/demo/red-route.jar'));
  assert.equal(localeOf(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), 'it'), 'it-IT');
});
