import assert from 'node:assert/strict';
import { test } from 'node:test';
import answerForMissingFile from '../../tools/website/missing-file.ts';

const KEPT_FOR_A_YEAR = 'public, max-age=31536000, immutable';
const siteThatAnswers = (status: number) => ({
  ASSETS: {
    fetch: () => Promise.resolve(new Response('text', { status, headers: { 'Cache-Control': KEPT_FOR_A_YEAR } })),
  },
});
const request = new Request('https://example.org/_astro/gone.js');

test('no browser keeps the answer that a file is missing', async () => {
  const answer = await answerForMissingFile.fetch(request, siteThatAnswers(404));
  assert.equal(answer.status, 404);
  assert.equal(await answer.text(), 'text');
  assert.equal(answer.headers.get('Cache-Control'), 'no-store');
});

test('a file that is there is kept as before', async () => {
  const answer = await answerForMissingFile.fetch(request, siteThatAnswers(200));
  assert.equal(answer.headers.get('Cache-Control'), KEPT_FOR_A_YEAR);
});
