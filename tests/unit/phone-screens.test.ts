import assert from 'node:assert/strict';
import test from 'node:test';
import type { GameEvents } from '../../web/src/emulator/messages.ts';
import type { PhoneScreenAction, PhoneScreenItem } from '../../web/src/emulator/player/phone-screen-state.ts';
import { PhoneScreens } from '../../web/src/emulator/player/phone-screens.ts';

function phoneScreensWithoutPage() {
  const actions: PhoneScreenAction[] = [];
  const screens: unknown = Object.create(PhoneScreens.prototype);
  assert.ok(screens instanceof PhoneScreens);
  Object.assign(screens, {
    textRevision: 0,
    images: { add() {} },
    root: { hidden: true, style: { setProperty() {} } },
    player: { shownSize: [240, 320], actOnPhoneScreen: (action: PhoneScreenAction) => actions.push(action) },
    build() {},
    update() {},
  });
  return { screens, actions };
}

const form = (focus: number, ...items: PhoneScreenItem[]): GameEvents['phoneScreen'] => ({
  screen: { id: 7, kind: 'form', focus, items },
  images: [],
  textRevision: 0,
});
const text: PhoneScreenItem = { kind: 'text' };
const field: PhoneScreenItem = { kind: 'field' };

test('a form that has no focus yet gets one, and the emulator is told, or it would drop the first letter', () => {
  const { screens, actions } = phoneScreensWithoutPage();
  screens.show(form(-1, text, field, field));
  assert.equal(screens.screen?.focus, 1);
  assert.deepEqual(
    actions.map(({ id, what, item }) => ({ id, what, item })),
    [{ id: 7, what: 0, item: 1 }],
  );
});

test('a focus that is there, or a form with nothing to go to, is left alone', () => {
  const { screens, actions } = phoneScreensWithoutPage();
  screens.show(form(2, text, field, field));
  screens.show(form(-1, text, text));
  assert.deepEqual(actions, []);
});
