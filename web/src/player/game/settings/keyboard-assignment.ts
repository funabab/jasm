import { KEY_LABELS, keyboardKeyName, PHONE_KEYS } from '../../../emulator/player/keys.ts';
import type { PhoneKey } from '../../../emulator/player/keys.ts';
import { h } from '../../../shared/elements.ts';
import { ask, askForKey } from '../../interface/dialog.ts';
import { changeSetting, settings } from '../../settings.ts';
import { drawPanel } from '../settings-panel.ts';

const keyboardKeysFor = (key: PhoneKey): string[] =>
  Object.keys(settings.keyboard)
    .filter((code) => settings.keyboard[code] === key)
    .map(keyboardKeyName);

function keyInSentence(key: PhoneKey): string {
  const label = KEY_LABELS[key];
  return label.length === 1 ? `the ${label} key` : label;
}

async function askForKeyboardKey(key: PhoneKey) {
  const current = keyboardKeysFor(key);
  const code = await askForKey({
    title: `Press a key for ${keyInSentence(key)}`,
    canClear: !!current.length,
    text: current.length
      ? `Now: ${current.join(', ')}. The new key takes ${current.length === 1 ? 'its' : 'their'} place.`
      : 'No key works it now.',
  });
  if (!code) return;
  const replacedKey = settings.keyboard[code];
  if (
    replacedKey &&
    replacedKey !== key &&
    !(await ask({
      title: `Use ${keyboardKeyName(code)} for ${keyInSentence(key)}?`,
      text: `It works ${keyInSentence(replacedKey)} now${keyboardKeysFor(replacedKey).length === 1 ? ', which is then left without a key' : ''}.`,
      yes: 'Use it',
    }))
  )
    return;
  const keyboard = Object.fromEntries(Object.entries(settings.keyboard).filter(([, other]) => other !== key));
  if (code !== 'clear') keyboard[code] = key;
  changeSetting('keyboard', keyboard);
  drawPanel();
}

function keyRow(key: PhoneKey) {
  const names = keyboardKeysFor(key).join(', ');
  return h(
    'tr',
    null,
    h('th', null, KEY_LABELS[key]),
    h(
      'td',
      null,
      h(
        'button.key.bind',
        {
          type: 'button',
          'data-f': 'keyboard' + key,
          'aria-label': `Key for ${KEY_LABELS[key]}: ${names || 'none'}`,
          onclick: () => askForKeyboardKey(key),
        },
        names || 'None',
      ),
    ),
  );
}

export const keyboardTable = (): HTMLElement =>
  h(
    'table.map',
    null,
    h('thead', null, h('tr', null, h('th', null, 'Phone key'), h('th', null, 'Keyboard'))),
    h('tbody', null, PHONE_KEYS.map(keyRow)),
  );
