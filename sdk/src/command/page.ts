import { isBoolean, isString, isStringList, recordOf } from '../../../web/src/shared/guards.ts';
import { createPlayer } from '../index.ts';
import type { JasmStorage } from '../types.ts';
import type { PageReport } from './server.ts';

const isAbout = recordOf<{ jar: string; saves: boolean }>({ jar: isString, saves: isBoolean }, {});
const LARGEST_KEPT_ALIVE = 60_000;

async function ask(address: string, init?: RequestInit): Promise<Response> {
  const answer = await fetch(address, init);
  if (!answer.ok && answer.status !== 404) throw new Error(await answer.text());
  return answer;
}

const addressOf = (key: string) => `saves/${encodeURIComponent(key)}`;

const savesFolder: JasmStorage = {
  async load(key) {
    const answer = await ask(addressOf(key));
    return answer.ok ? new Uint8Array(await answer.arrayBuffer()) : null;
  },
  save: (key, value) =>
    ask(addressOf(key), {
      method: 'PUT',
      body: new Uint8Array(value),
      keepalive: value.length < LARGEST_KEPT_ALIVE,
    }),
  remove: (key) => ask(addressOf(key), { method: 'DELETE' }),
  async list(prefix) {
    const keys: unknown = await (await ask(`saves?${new URLSearchParams({ prefix }).toString()}`)).json();
    return isStringList(keys) ? keys : [];
  },
};

function tell(report: PageReport) {
  fetch('report', { method: 'POST', body: JSON.stringify(report) }).catch((e: unknown) => console.error(e));
}

const commandIsThere = new EventSource('connection');
const about: unknown = await (await ask('about')).json();
if (isAbout(about)) {
  const player = createPlayer(document.body, {
    jar: about.jar,
    storage: about.saves ? savesFolder : undefined,
    autoplay: true,
    layout: 'fill',
    allow: ['camera'],
  });
  player.on('state', (state) => {
    document.title = player.title || 'JASM';
    if (state === 'running') tell({ what: 'running', text: player.title });
  });
  player.on('error', ({ message }) => tell({ what: 'error', text: message }));
  player.on('link', (address) => tell({ what: 'link', text: address }));
  commandIsThere.onerror = () => {
    if (commandIsThere.readyState === EventSource.CLOSED) player.pause();
  };
}
