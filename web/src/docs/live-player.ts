import { createPlayer } from '../../../sdk/src/index.ts';
import type { JasmPlayer, PlayerOptions } from '../../../sdk/src/index.ts';
import { h } from '../shared/elements.ts';
import poster from './red-route.webp?url';
import { LOOKS } from './looks.ts';
import type { Look } from './looks.ts';

const demoGame = () => new URL('../../demo/red-route.jar', import.meta.url);

function addPlayer(place: HTMLElement, options: PlayerOptions = {}): JasmPlayer {
  const holder = h('div.live-player');
  place.append(holder);
  return createPlayer(holder, { jar: demoGame(), title: 'Red Route', poster, ...options });
}

function showLooks(place: HTMLElement): void {
  const page = h('div.live-page');
  const editor = h('textarea', { spellcheck: false, autocapitalize: 'off', 'aria-label': 'CSS for the player' });
  const sheet = new CSSStyleSheet();
  document.adoptedStyleSheets.push(sheet);
  const apply = () => sheet.replaceSync(editor.value);
  const buttons = LOOKS.map(({ name }) => h('button.key', { type: 'button' }, name));
  const choose = (look: Look) => {
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.textContent === look.name));
    Object.assign(page.style, look.page);
    editor.value = look.css;
    apply();
  };
  for (const [i, look] of LOOKS.entries()) buttons[i]?.addEventListener('click', () => choose(look));
  editor.addEventListener('input', apply);
  place.append(
    h('div.live-choices', { role: 'group', 'aria-label': 'Looks' }, buttons),
    h('div.live-halves', null, page, editor),
  );
  addPlayer(page);
  const [first] = LOOKS;
  if (first) choose(first);
}

function showOwnControls(place: HTMLElement): void {
  const player = addPlayer(place, { controls: false });
  const play = h('button.key.lit', { type: 'button' }, 'Play');
  const sound = h('button.key', { type: 'button' }, 'Sound off');
  const state = h('p', { role: 'status' }, player.state);
  play.addEventListener('click', () => {
    if (player.state === 'running') player.pause();
    else player.play().catch(() => {});
  });
  sound.addEventListener('click', () => player.changeSettings({ muted: !player.settings.muted }));
  player.on('state', (now) => {
    play.textContent = now === 'running' ? 'Pause' : 'Play';
    state.textContent = now;
  });
  player.on('settings', ({ muted }) => (sound.textContent = muted ? 'Sound on' : 'Sound off'));
  place.append(h('div.live-controls', null, play, sound, state));
}

export function startLivePlayer(place: HTMLElement): void {
  if (place.dataset.live === 'looks') showLooks(place);
  else if (place.dataset.live === 'own') showOwnControls(place);
  else addPlayer(place);
}
