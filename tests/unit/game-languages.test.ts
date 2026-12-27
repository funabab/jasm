import assert from 'node:assert/strict';
import test from 'node:test';
import { editionFor, languageChoices } from '../../web/src/emulator/games/game-languages.ts';
import type { PublishedEntry } from '../../web/src/emulator/games/game.ts';

const bounce: PublishedEntry = {
  slug: 'bounce',
  title: 'Bounce',
  file: 'en.jar',
  sum: 'a',
  screen: '240x320',
  still: 'a1',
  turn: 'ccw',
  attrs: { A: '1' },
  in: {
    it: { title: 'Rimbalzo', file: 'it.jar', sum: 'b', screen: '128x160', still: '' },
    de: { file: 'de.jar', sum: 'c', screen: '240x320', still: 'a3', asks: true },
  },
};

test('another language brings its own file, and nothing of the first one', () => {
  const italian = editionFor(bounce, 'it');
  assert.equal(italian.title, 'Rimbalzo');
  assert.equal(italian.sum, 'b');
  assert.equal(italian.slug, 'bounce');
  assert.equal(italian.still, '');
  assert.equal(italian.turn, undefined);
  assert.equal(italian.attrs, undefined);
  assert.equal(editionFor(bounce, 'sv').file, 'en.jar');
  assert.equal(editionFor(bounce, 'de').title, 'Bounce');
});

test('files that ask for the language are one choice', () => {
  assert.deepEqual(languageChoices(bounce), [
    { language: 'en', languages: ['en'], file: 'en.jar' },
    { language: 'it', languages: ['it'], file: 'it.jar' },
    { language: 'de', languages: ['de'], file: 'de.jar' },
  ]);
  assert.deepEqual(
    languageChoices({ title: 'X', file: 'x', speaks: ['en', 'fr'], asks: true, in: { de: { file: 'x', asks: true } } }),
    [{ language: 'en', languages: ['en', 'fr', 'de'], file: 'x' }],
  );
});
