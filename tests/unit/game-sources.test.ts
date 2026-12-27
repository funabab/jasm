import assert from 'node:assert/strict';
import test from 'node:test';
import { checkScreenSize } from '../../web/src/emulator/discovery/screen-size-check.ts';
import { isAllowedResponseUrl, isAllowedUrl } from '../../web/src/emulator/games/allowed-hosts.ts';
import { downloadFromArchive } from '../../web/src/emulator/games/archive-download.ts';
import { titleFromPath } from '../../web/src/emulator/games/game-addresses.ts';
import type { CatalogSource } from '../../web/src/emulator/games/game.ts';
import { fingerprint, isGenuine } from '../../web/src/emulator/games/sources.ts';

test('games are asked for in the Internet Archive and nowhere else', () => {
  assert.ok(isAllowedUrl('https://archive.org/download/x/y.zip/a.jar'));
  for (const url of [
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
    assert.ok(!isAllowedUrl(url), url);
  assert.ok(isAllowedResponseUrl('https://ia800100.us.archive.org/a'));
  assert.ok(!isAllowedResponseUrl('https://notarchive.org/a'));
  assert.ok(!isAllowedResponseUrl('http://ia800100.us.archive.org/a'));
});

test('a list that names another place for a file is refused before anything is fetched', async (t) => {
  const fetching = t.mock.method(globalThis, 'fetch', () => Promise.reject(new Error('it was fetched')));
  const download = (base: string, file: string) => {
    const source: CatalogSource = { kind: 'catalog', id: 'site', name: '', base };
    return downloadFromArchive(source, { file, sum: 'x', size: 1 });
  };
  const archive = 'https://archive.org/download/x/';
  for (const [base, file] of [
    [archive, 'https://example.com/a.jar'],
    [archive, 'https://archive.org.example.com/a.jar'],
    [archive, 'https://archive.org@example.com/a.jar'],
    [archive, 'https://archive.org:8080/a.jar'],
    ['http://archive.org/download/x/', 'a.jar'],
    ['https://example.com/', 'a.jar'],
  ] as const)
    await assert.rejects(
      download(base, file),
      { kind: 'wrong-file', message: /not from a place this site trusts/ },
      file,
    );
  assert.equal(fetching.mock.callCount(), 0);
});

test('a file is what the list means only if it is that very file', async () => {
  const jar = Uint8Array.from(Buffer.from('jar')).buffer;
  const source: CatalogSource = { kind: 'catalog', id: 'site', name: '' };
  const sum = await fingerprint(jar);
  assert.equal(sum.length, 22);
  assert.ok(await isGenuine({ source, sum }, jar));
  assert.ok(!(await isGenuine({ source, sum: 'x' }, jar)));
  assert.ok(!(await isGenuine({ source }, jar)));
  assert.ok(await isGenuine({ source: { kind: 'mine', id: 'mine', name: '' } }, jar));
  for (const stored of [undefined, null, {}, 'jar', new Uint8Array(jar)])
    assert.ok(!(await isGenuine({ source, sum }, stored)), 'something else was kept in its place');
});

test('a title is read from a file name', () =>
  assert.deepEqual(
    ['Bounce_Tales_(240x320).jar', 'a/b/SnakeXenzia.JAR', '(240x320).jar'].map((path) => titleFromPath(path)),
    ['Bounce Tales', 'Snake Xenzia', '(240x320)'],
  ));

test('without the emulator a new game gets no pictures, and its dialog goes on', async () => {
  const check = checkScreenSize(new ArrayBuffer(8));
  await assert.rejects(check.sizes);
  assert.deepEqual(await check.captureStills([[176, 208]]), [{ size: [176, 208], pixels: null }]);
});
