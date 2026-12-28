import { isPhoneKey } from '../../../web/src/emulator/player/keys.ts';
import {
  isBoolean,
  isNumber,
  isRecord,
  isString,
  isStringList,
  oneOf,
  recordOf,
} from '../../../web/src/shared/guards.ts';
import { createPlayer } from '../create-player.ts';
import { JasmError } from '../player/jasm-error.ts';
import { validSettings } from '../player/settings/values.ts';
import type { JarDownload, JasmPlayer, JasmStorage, PhoneKey, PlayerEvents, PlayerOptions } from '../types.ts';
import { describeError, Line } from './line.ts';
import { isLook, wearLook } from './look.ts';

type FrameOptions = Omit<PlayerOptions, 'jar' | 'storage' | 'settings' | 'allow' | 'styles'>;

const EVENTS: readonly (keyof PlayerEvents)[] = ['state', 'settings', 'moment', 'save', 'link', 'fps'];

const isBytes = (v: unknown): v is Uint8Array => v instanceof Uint8Array;
const isFrameOptions = recordOf<FrameOptions>(
  {},
  {
    title: isString,
    gameId: isString,
    descriptor: isString,
    poster: isString,
    autoplay: isBoolean,
    controls: isBoolean,
    layout: oneOf('flow', 'fill'),
    drop: isBoolean,
    language: isString,
  },
);

function readOptions(values: unknown): PlayerOptions {
  if (!isRecord(values)) return {};
  const { settings, ...others } = values;
  return { ...(isFrameOptions(others) && others), settings: validSettings(settings) };
}

function readKey(key: unknown): PhoneKey {
  if (isPhoneKey(key)) return key;
  throw new JasmError('wrong-use', `There is no key "${String(key)}".`);
}

const storageOf = (line: Line): JasmStorage => ({
  async load(key) {
    const value = await line.ask('load', key);
    return isBytes(value) ? value : null;
  },
  save: (key, value) => line.ask('save', key, value),
  remove: (key) => line.ask('remove', key),
  async list(prefix) {
    const keys = await line.ask('list', prefix);
    return isStringList(keys) ? keys : [];
  },
});

function followHeight({ element }: JasmPlayer, line: Line) {
  let told = 0;
  const tell = () => {
    const height = Math.ceil(element.getBoundingClientRect().height);
    if (height === told || element.classList.contains('jasm-full')) return;
    told = height;
    line.tell('height', height);
  };
  new ResizeObserver(tell).observe(element);
}

function followFullScreen({ element }: JasmPlayer, line: Line) {
  let wasCovering = false;
  const tell = () => {
    const isCovering = element.classList.contains('jasm-full') && !document.fullscreenElement;
    if (isCovering !== wasCovering) line.tell('cover', isCovering);
    wasCovering = isCovering;
  };
  new MutationObserver(tell).observe(element, { attributeFilter: ['class'] });
}

export function playForWebsite(port: MessagePort, { options, look, hasGame, saves }: Record<string, unknown>): void {
  const line = new Line(port);
  let onProgress: JarDownload['onProgress'];
  const jar = async (download: JarDownload) => {
    onProgress = download.onProgress;
    const bytes = await line.ask('jar');
    if (bytes instanceof ArrayBuffer) return bytes;
    throw new Error('the website sent no file');
  };
  const player = createPlayer(document.body, {
    ...readOptions(options),
    jar: hasGame ? jar : undefined,
    storage: saves ? storageOf(line) : undefined,
  });
  line.answerWith({
    progress: (share) => onProgress?.(Number(share)),
    update: (changed) => player.update(readOptions(changed)),
    open: (choices) => player.open(jar, readOptions(choices)),
    play: () => player.play(),
    pause: () => player.pause(),
    restart: () => player.restart(),
    changeSettings: (settings) => player.changeSettings(isRecord(settings) ? settings : {}),
    screenshot: () => player.screenshot(),
    press: (key, ms) => player.press(readKey(key), isNumber(ms) ? ms : undefined),
    hold: (key) => player.hold(readKey(key)),
    release: (key) => player.release(readKey(key)),
  });
  if (isLook(look)) wearLook(look, player.element);
  for (const name of EVENTS) player.on(name, (event) => line.tell('event', name, event));
  player.on('error', (error) => line.tell('failure', describeError(error)));
  followHeight(player, line);
  followFullScreen(player, line);
  line.tell('ready');
}
