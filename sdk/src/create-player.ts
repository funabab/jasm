import { isPhoneKey } from '../../web/src/emulator/player/keys.ts';
import type { Player } from '../../web/src/emulator/player/player.ts';
import { sleep } from '../../web/src/shared/elements.ts';
import { findElement } from '../../web/src/shared/dom.ts';
import { CORE_BUILD } from './built/core-build.ts';
import { PlayerCore } from './player/core.ts';
import { JasmError } from './player/jasm-error.ts';
import { saveMomentOf, takeScreenshot } from './player/moments.ts';
import { parseSize } from '../../web/src/emulator/discovery/phone-screen-sizes.ts';
import type { JasmPlayer, PhoneKey, PlayerOptions } from './types.ts';

const KEY_PRESS_MS = 80;
const KEY_SOURCE = 'page';

function runningGame({ game }: PlayerCore): Player {
  if (!game) throw new JasmError('not-running', 'No game is running.');
  return game;
}

function keptGame({ keeper, opened }: PlayerCore) {
  if (!keeper) throw new JasmError('wrong-use', 'This needs a storage. Pass one as the option "storage".');
  if (!opened) throw new JasmError('not-running', 'No game was opened yet.');
  return { keeper, gameId: opened.id };
}

function setKey(core: PlayerCore, key: PhoneKey, isDown: boolean) {
  if (!isPhoneKey(key)) throw new JasmError('wrong-use', `There is no key "${String(key)}".`);
  core.game?.press(key, KEY_SOURCE, isDown);
}

const createApi = (core: PlayerCore): JasmPlayer => ({
  get element() {
    return core.view.root;
  },
  get state() {
    return core.state;
  },
  get title() {
    return core.title;
  },
  get gameId() {
    return core.opened?.id ?? '';
  },
  get screen() {
    return core.game && { width: core.game.width, height: core.game.height };
  },
  get settings() {
    return core.settings;
  },
  open: (jar, options) => core.open(jar, options),
  play: () => core.play(),
  pause: () => core.setPaused(true),
  restart: () => core.start(),
  update: (options) => core.update(options),
  changeSettings: (settings) => core.chooseSettings(settings),
  hold: (key) => setKey(core, key, true),
  release: (key) => setKey(core, key, false),
  async press(key, ms = KEY_PRESS_MS) {
    setKey(core, key, true);
    await sleep(ms);
    setKey(core, key, false);
  },
  screenshot: async () => takeScreenshot(runningGame(core)),
  async saveMoment() {
    const { keeper, gameId } = keptGame(core);
    const moment = await saveMomentOf(runningGame(core), gameId, keeper);
    core.events.emit('moment', moment);
    return moment;
  },
  async moments() {
    const { keeper, gameId } = keptGame(core);
    return keeper.listMoments(gameId, CORE_BUILD);
  },
  async openMoment(id) {
    const { keeper, gameId } = keptGame(core);
    const { moment, screen } = await keeper.loadMoment(gameId, id, CORE_BUILD);
    await core.start({ moment, screen: parseSize(screen) ?? [moment.width, moment.height] });
  },
  async removeMoment(id) {
    const { keeper, gameId } = keptGame(core);
    await keeper.removeMoment(gameId, id);
  },
  enterFullScreen: () => core.fullScreen.enter(),
  leaveFullScreen: () => core.fullScreen.leave(),
  on(name, listener) {
    const listening = new AbortController();
    core.events.on(name, listener, { signal: listening.signal });
    return () => listening.abort();
  },
  close: () => core.close(),
});

function findTarget(target: string | HTMLElement): HTMLElement {
  const element = typeof target === 'string' ? findElement(target) : target;
  if (!(element instanceof HTMLElement)) throw new JasmError('wrong-use', `There is no element ${String(target)}.`);
  return element;
}

export function createPlayer(target: string | HTMLElement, options: PlayerOptions = {}): JasmPlayer {
  const core = new PlayerCore(findTarget(target), options, createApi);
  const { jar, title, gameId, descriptor, poster } = options;
  if (jar) core.open(jar, { title, gameId, descriptor, poster }).catch(() => {});
  return core.api;
}
