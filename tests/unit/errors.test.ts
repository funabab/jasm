import test from 'node:test';
import assert from 'node:assert/strict';
import { downloadFromArchive } from '../../web/src/emulator/games/archive-download.ts';
import { gameFaultKind, AppError } from '../../web/src/shared/errors.ts';
import { fetchSiteJson } from '../../web/src/shared/site-files.ts';
import { describeError, describeErrorBriefly } from '../../web/src/player/error-messages.ts';
import type { ErrorContext, ErrorDescription } from '../../web/src/player/error-messages.ts';
import type { CatalogSource } from '../../web/src/emulator/games/game.ts';

const game = { title: 'Zuma', file: 'zuma.jar', size: 10, sum: 'x' };
const source: CatalogSource = { kind: 'catalog', id: 'site', name: '', base: 'https://archive.org/download/a/b.zip/' };

const answer = (parts: (string | Error)[], status = 200, url = 'https://ia800100.us.archive.org/zuma.jar') => {
  const body = parts.join('');
  return async () => ({
    ok: status < 400,
    status,
    url,
    body: new ReadableStream({
      pull(stream) {
        const part = parts.shift();
        if (part === undefined) stream.close();
        else if (part instanceof Error) stream.error(part);
        else stream.enqueue(new TextEncoder().encode(part));
      },
    }),
    json: async (): Promise<unknown> => JSON.parse(body),
  });
};

const outcomeOf = async (
  fetch: () => Promise<unknown>,
  load: () => Promise<unknown> = () => downloadFromArchive(source, game),
) => {
  Object.assign(globalThis, { fetch });
  return load().then(
    () => 'loaded',
    (e: unknown) => {
      assert.ok(e instanceof AppError, String(e));
      return e.kind;
    },
  );
};

test('what the Archive does is told apart', async () => {
  assert.equal(await outcomeOf(answer(['0123456789'])), 'loaded');
  for (const status of [429, 500, 502, 503, 504])
    assert.equal(await outcomeOf(answer([''], status)), 'archive-unavailable', String(status));
  for (const status of [401, 403, 404, 410, 451])
    assert.equal(await outcomeOf(answer([''], status)), 'withdrawn', String(status));
  assert.equal(await outcomeOf(answer(['<!doctype html><h1>Offline</h1>'])), 'archive-unavailable');
  assert.equal(await outcomeOf(answer([' <p>'])), 'archive-unavailable');
  assert.equal(await outcomeOf(answer([])), 'archive-unavailable');
  assert.equal(
    await outcomeOf(async () => {
      throw new TypeError('Failed to fetch');
    }),
    'archive-unavailable',
  );
  assert.equal(await outcomeOf(answer(['01234', new TypeError('network error')])), 'download-interrupted');
  assert.equal(await outcomeOf(answer(['0123456789'], 200, 'https://evil.test/zuma.jar')), 'wrong-file');
});

test('a file that is another one is not read to its end', async () => {
  let pieces = 0;
  await outcomeOf(async () => ({
    ok: true,
    status: 200,
    url: 'https://archive.org/a',
    body: new ReadableStream({
      pull(stream) {
        pieces++;
        stream.enqueue(new Uint8Array(8));
      },
    }),
  }));
  assert.ok(pieces < 10, `${pieces} pieces`);
});

test('a file of this site that is something else does not count as come', async () => {
  const isList = (value: unknown): value is unknown[] => Array.isArray(value);
  const load = () => fetchSiteJson('https://site.test/a.json', isList);
  assert.equal(await outcomeOf(answer(['[1]']), load), 'loaded');
  for (const fetch of [
    answer(['{}']),
    answer(['<h1>Sign in</h1>']),
    answer(['[1]'], 404),
    async () => {
      throw new TypeError('Failed to fetch');
    },
  ])
    assert.equal(await outcomeOf(fetch, load), 'site-file-missing');
});

test('a file that cannot run is told from a game that stopped', () => {
  for (const message of [
    'This file is not a JAR.',
    "the game's main class A is missing",
    'RedRoute is not a MIDlet',
    'part of its code is damaged',
  ])
    assert.equal(gameFaultKind(message), 'damaged-file', message);
  assert.equal(gameFaultKind('java.lang.NullPointerException'), 'game-error');
});
const forAnyKind: {
  fault(kind: string | undefined, about: ErrorContext): ErrorDescription;
  short(kind?: string): ReturnType<typeof describeErrorBriefly>;
} = {
  fault: describeError,
  short: describeErrorBriefly,
};
test('every kind has its words, and none of them blames another', () => {
  const beforeTheGameRuns = [
    'offline',
    'archive-unavailable',
    'download-interrupted',
    'withdrawn',
    'wrong-file',
    'file-missing',
    'site-file-missing',
    'browser-too-old',
  ];
  const kinds = [
    ...beforeTheGameRuns,
    'damaged-file',
    'emulator-crash',
    'not-responding',
    'game-error',
    'game-ended',
    undefined,
    'a new one',
  ];
  for (const kind of kinds)
    for (const own of [true, false]) {
      const words = forAnyKind.fault(kind, { title: 'Zuma', own, message: 'It said this.' });
      const all = `${words.head} ${words.text}`;
      assert.ok(words.head && [null, 'again', 'reload'].includes(words.act), kind);
      assert.doesNotMatch(all, /undefined|null|\.\.|—/, kind);
      if (beforeTheGameRuns.includes(kind ?? '')) assert.doesNotMatch(all, /Power cut|stopped/, kind);
      const [text, act] = forAnyKind.short(kind);
      assert.match(text, /^[A-Z].*\.$/);
      assert.ok([null, 'again', 'reload'].includes(act));
    }
  assert.equal(describeError('damaged-file', { title: 'A', own: true }).act, null, 'to try again would not help');
  assert.match(
    describeError('game-ended', { title: 'Zuma', own: true, early: true }).text,
    /closed itself right after it started/,
  );
  assert.equal(describeError('game-ended', { title: 'Zuma' }).text, '');
});
