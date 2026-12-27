// What goes wrong on the way to a game has a kind, and each kind has words of its own: a visitor
// is never told that the game stopped when it was the Internet Archive that did not answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { open } from '../../web/src/emulator/games/catalog.ts';
import { faultKind, json, Trouble } from '../../web/src/shared/errors.ts';
import { fault, short } from '../../web/src/player/error-messages.ts';
import type { About, Fault } from '../../web/src/player/error-messages.ts';
import type { CatalogSource } from '../../web/src/emulator/games/game.ts';
const g = { title: 'Zuma', file: 'zuma.jar', size: 10, sum: 'x' };
const s: CatalogSource = { kind: 'catalog', id: 'site', name: '', base: 'https://archive.org/download/a/b.zip/' };
/** An answer whose body comes in `parts`; one that is an error breaks the connection there. */
const answer = (parts: (string | Error)[], status = 200, url = 'https://ia800100.us.archive.org/zuma.jar') => {
  const text = parts.join('');
  return async () => ({
    ok: status < 400,
    status,
    url,
    body: new ReadableStream({
      pull(c) {
        const p = parts.shift();
        if (p === undefined) c.close();
        else if (p instanceof Error) c.error(p);
        else c.enqueue(new TextEncoder().encode(p));
      },
    }),
    json: async (): Promise<unknown> => JSON.parse(text),
  });
};
const kind = async (f: () => Promise<unknown>, how: () => Promise<unknown> = () => open(s, g)) => {
  Object.assign(globalThis, { fetch: f });
  return how().then(
    () => 'came',
    (e: unknown) => {
      assert.ok(e instanceof Trouble, String(e));
      return e.kind;
    },
  );
};

test('what the Archive does is told apart', async () => {
  assert.equal(await kind(answer(['0123456789'])), 'came');
  for (const n of [429, 500, 502, 503, 504]) assert.equal(await kind(answer([''], n)), 'away', String(n));
  for (const n of [401, 403, 404, 410, 451]) assert.equal(await kind(answer([''], n)), 'gone', String(n));
  assert.equal(await kind(answer(['<!doctype html><h1>Offline</h1>'])), 'away');
  assert.equal(await kind(answer([' <p>'])), 'away');
  assert.equal(await kind(answer([])), 'away');
  assert.equal(
    await kind(async () => {
      throw new TypeError('Failed to fetch');
    }),
    'away',
  );
  assert.equal(await kind(answer(['01234', new TypeError('network error')])), 'cut');
  assert.equal(await kind(answer(['0123456789'], 200, 'https://evil.test/zuma.jar')), 'other');
});
test('a file that is another one is not read to its end', async () => {
  let n = 0;
  await kind(async () => ({
    ok: true,
    status: 200,
    url: 'https://archive.org/a',
    body: new ReadableStream({
      pull(c) {
        n++;
        c.enqueue(new Uint8Array(8));
      },
    }),
  }));
  assert.ok(n < 10, `${n} pieces`);
});
test('a file of this site that is something else does not count as come', async () => {
  const is = (v: unknown): v is unknown[] => Array.isArray(v);
  const get = () => json('https://site.test/a.json', is);
  assert.equal(await kind(answer(['[1]']), get), 'came');
  for (const f of [
    answer(['{}']),
    answer(['<h1>Sign in</h1>']),
    answer(['[1]'], 404),
    async () => {
      throw new TypeError('Failed to fetch');
    },
  ])
    assert.equal(await kind(f, get), 'part');
});
test('a file that cannot run is told from a game that stopped', () => {
  for (const t of [
    'This file is not a JAR.',
    "the game's main class A is missing",
    'RedRoute is not a MIDlet',
    'part of its code is damaged',
  ])
    assert.equal(faultKind(t), 'damaged', t);
  assert.equal(faultKind('java.lang.NullPointerException'), 'game');
});
/** The two as somebody calls them who has a kind they do not know. */
const loose: { fault(kind: string | undefined, a: About): Fault; short(kind?: string): ReturnType<typeof short> } = {
  fault,
  short,
};
test('every kind has its words, and none of them blames another', () => {
  const kinds = [
    'offline',
    'away',
    'cut',
    'gone',
    'other',
    'lost',
    'part',
    'old',
    'damaged',
    'crash',
    'hung',
    'game',
    'ended',
    undefined,
    'a new one',
  ];
  for (const k of kinds)
    for (const own of [true, false]) {
      const f = loose.fault(k, { title: 'Zuma', own, message: 'It said this.' });
      const all = `${f.head} ${f.text}`;
      assert.ok(f.head && [null, 'again', 'reload'].includes(f.act), k);
      assert.doesNotMatch(all, /undefined|null|\.\.|—/, k);
      if (['offline', 'away', 'cut', 'gone', 'other', 'lost', 'part', 'old'].includes(k ?? ''))
        assert.doesNotMatch(all, /Power cut|stopped/, k);
      const [text, act] = loose.short(k);
      assert.match(text, /^[A-Z].*\.$/);
      assert.ok([null, 'again', 'reload'].includes(act));
    }
  assert.equal(fault('damaged', { title: 'A', own: true }).act, null, 'to try again would not help');
  assert.match(fault('ended', { title: 'Zuma', own: true, early: true }).text, /closed itself right after it started/);
  assert.equal(fault('ended', { title: 'Zuma' }).text, '');
});
