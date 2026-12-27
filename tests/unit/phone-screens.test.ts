// The phone's own screens as the page shows them, without a page: what the emulator is told.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Screens } from '../../web/src/emulator/player/phone-screens.ts';
import type { Deed, FaceItem } from '../../web/src/emulator/player/phone-screen-state.ts';
import type { ToPage } from '../../web/src/emulator/messages.ts';

/** The part that hears from the emulator; what it draws is left out. */
function screens() {
  const told: Deed[] = [];
  const s: unknown = Object.create(Screens.prototype);
  assert.ok(s instanceof Screens);
  Object.assign(s, {
    sent: 0,
    root: { hidden: true, style: { setProperty() {} } },
    player: { shape: [240, 320], act: (a: Deed) => told.push(a) },
    build() {},
    fill() {},
  });
  return { s, told };
}
const form = (focus: number, ...items: FaceItem[]): ToPage['screen'] => ({
  face: { id: 7, kind: 'form', focus, items },
  images: [],
  n: 0,
});
const text: FaceItem = { kind: 'text' };
const field: FaceItem = { kind: 'field' };

test('a form that has no focus yet gets one, and the emulator is told, or it would drop the first letter', () => {
  const { s, told } = screens();
  s.show(form(-1, text, field, field));
  assert.equal(s.now?.focus, 1);
  assert.deepEqual(
    told.map(({ id, what, item }) => ({ id, what, item })),
    [{ id: 7, what: 0, item: 1 }],
  );
});

test('a focus that is there, or a form with nothing to go to, is left alone', () => {
  const { s, told } = screens();
  s.show(form(2, text, field, field));
  s.show(form(-1, text, text));
  assert.deepEqual(told, []);
});
