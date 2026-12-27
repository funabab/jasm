import {
  CACHE_LIMITS_MB,
  cacheLimitMb,
  cacheUsage,
  clearDownloads,
  setCacheLimit,
} from '../../emulator/games/download-cache.ts';
import { formatSize, h } from '../../shared/elements.ts';
import { createInstallSection } from '../install.ts';
import { ask } from '../interface/dialog.ts';
import { changeSetting, settings } from '../settings.ts';
import { openAddGames } from './add-games-panel.ts';
import { openDrawer } from './drawer.ts';
import { createSmallButton } from './panels.ts';
import { enablePreview, isPreviewEnabled } from './preview.ts';
import { isStored, NO_STORAGE } from './storage-problems.ts';

const BYTES_PER_MB = 1048576;
const WIDTH_WITH_ADD_BUTTON_IN_BAR = 800;
const SHORTCUTS = [
  ['← →', 'Next or previous game'],
  ['Page Up, Page Down', 'Next or previous letter'],
  ['Enter', 'Play'],
  ['/ or any letter', 'Search'],
  ['Esc', 'Back'],
];

function createPicker<Value extends string | number | boolean>(
  name: string,
  current: Value,
  options: readonly (readonly [Value, string])[],
  change: (value: Value) => void,
): HTMLElement {
  const buttons = options.map(([value, label]) => {
    const button = h('button.key', { type: 'button', 'aria-pressed': String(value === current) }, label);
    button.onclick = () => {
      change(value);
      for (const other of buttons) other.setAttribute('aria-pressed', String(other === button));
    };
    return button;
  });
  return h('fieldset.pick', null, h('legend', null, name), h('div', { role: 'group' }, buttons));
}

async function changeCacheLimit(limitMb: number, usedBytes: number) {
  const isEnough = usedBytes <= limitMb * BYTES_PER_MB;
  if (
    isEnough ||
    (await ask({
      title: `Keep only ${limitMb} MB of games?`,
      text: 'The ones unused the longest are removed until the rest fit. You can download them again, and your saves stay.',
      yes: 'Remove games',
      isDestructive: true,
    }))
  )
    await isStored(setCacheLimit(limitMb));
}

async function removeDownloads(count: number): Promise<boolean> {
  const isConfirmed = await ask({
    title: `Remove ${count === 1 ? 'the downloaded game' : `all ${count} downloaded games`}?`,
    text: 'You can download them again, but not without a connection. Your saves and the files you added stay.',
    yes: 'Remove',
    isDestructive: true,
  });
  if (isConfirmed) await isStored(clearDownloads());
  return isConfirmed;
}

async function showDownloads(section: HTMLElement): Promise<void> {
  let used: { games: number; bytes: number };
  let limitMb: number;
  try {
    [used, limitMb] = await Promise.all([cacheUsage(), cacheLimitMb()]);
  } catch {
    section.replaceChildren(
      h('p.aside', null, `${NO_STORAGE} Games are downloaded each time, and saves are not kept.`),
    );
    return;
  }
  const { games, bytes } = used;
  const limits = CACHE_LIMITS_MB.map((mb) => [mb, `${mb} MB`] as const);
  section.replaceChildren(
    createPicker('Room for downloaded games', limitMb, limits, (chosenMb) => {
      void changeCacheLimit(chosenMb, bytes).then(() => showDownloads(section));
    }),
    h(
      'p.aside',
      null,
      games
        ? `${games === 1 ? 'One game takes' : `${games} games take`} ${formatSize(bytes)}. They open at once, even without a connection. Past the limit, the ones unused the longest go. Saves always stay.`
        : 'None yet. A game you open is kept here, so it is downloaded once.',
    ),
  );
  if (!games) return;
  const removeAndShow = async () => {
    if (await removeDownloads(games)) void showDownloads(section);
  };
  section.append(createSmallButton('Remove downloaded games', () => void removeAndShow()));
}

export function openLibrarySettings(): void {
  const downloads = h('div');
  void showDownloads(downloads);
  openDrawer('Settings', [
    innerWidth < WIDTH_WITH_ADD_BUTTON_IN_BAR && createSmallButton('Add games', openAddGames, { isLit: true }),
    createInstallSection(),
    createPicker(
      'Preview the game in the middle',
      isPreviewEnabled(),
      [
        [true, 'On'],
        [false, 'Off'],
      ],
      enablePreview,
    ),
    createPicker(
      'Vibrate when a key is pressed',
      settings.tick,
      [
        [0, 'Off'],
        [12, 'Light'],
        [25, 'Strong'],
      ],
      (strength) => changeSetting('tick', strength),
    ),
    downloads,
    matchMedia('(hover: hover)').matches && [
      h('h3', null, 'Keys'),
      h(
        'dl.keys',
        null,
        SHORTCUTS.map(([keys, action]) => [h('dt', null, keys), h('dd', null, action)]),
      ),
    ],
  ]);
}
