import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { listBrowsers } from '../../sdk/src/command/game-window.ts';
import { findSavesFolder, SavesFolder } from '../../sdk/src/command/saves-folder.ts';

test('saves are where each system keeps them', () => {
  assert.equal(findSavesFolder('darwin', {}, '/Users/a'), '/Users/a/Library/Application Support/jasm-player');
  assert.equal(findSavesFolder('linux', {}, '/home/a'), '/home/a/.local/share/jasm-player');
  assert.equal(findSavesFolder('linux', { XDG_DATA_HOME: '/data' }, '/home/a'), '/data/jasm-player');
  assert.equal(findSavesFolder('win32', { APPDATA: '/roaming' }, '/a'), '/roaming/jasm-player');
});

test('browsers are looked for where each system installs them', () => {
  assert.ok(
    listBrowsers('win32', { ProgramFiles: 'C:/Program Files' }, '').includes(
      'C:/Program Files/Google/Chrome/Application/chrome.exe',
    ),
  );
  assert.ok(listBrowsers('linux', { PATH: '/usr/bin:/snap/bin' }, '').includes('/snap/bin/chromium'));
  assert.ok(
    listBrowsers('darwin', {}, '/Users/a').includes(
      '/Users/a/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    ),
  );
  assert.deepEqual(listBrowsers('win32', {}, ''), []);
});

test('any name of a save becomes one file inside the folder', async (t) => {
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'jasm-saves-test-'));
  t.after(() => fs.rmSync(outside, { recursive: true }));
  const saves = new SavesFolder(path.join(outside, 'saves'));
  assert.deepEqual(await saves.list(''), []);
  assert.equal(await saves.load('game/save'), null);
  const names = ['settings', 'game/save', '../escaped', '..', 'game/moments/12/note', 'C:\\x', "a'(b)*é"];
  for (const name of names) await saves.save(name, Buffer.from(name));
  assert.deepEqual(fs.readdirSync(outside), ['saves']);
  assert.deepEqual((await saves.list('')).toSorted(), names.toSorted());
  assert.deepEqual((await saves.list('game/')).toSorted(), ['game/moments/12/note', 'game/save']);
  for (const name of names) assert.equal((await saves.load(name))?.toString(), name);
  await saves.remove('game/save');
  await saves.remove('game/save');
  assert.equal(await saves.load('game/save'), null);
});

test('a save that fails leaves the old one', async (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jasm-saves-test-'));
  t.after(() => {
    fs.chmodSync(folder, 0o700);
    fs.rmSync(folder, { recursive: true });
  });
  const saves = new SavesFolder(folder);
  await saves.save('game/save', Buffer.from('old'));
  fs.chmodSync(folder, 0o500);
  await assert.rejects(saves.save('game/save', Buffer.from('new')));
  assert.equal((await saves.load('game/save'))?.toString(), 'old');
});
