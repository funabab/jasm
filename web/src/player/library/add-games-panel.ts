import { canOpenFolders, hasFolderPermission, pickFolder } from '../../emulator/games/folder.ts';
import type { Source } from '../../emulator/games/game.ts';
import { $ } from '../../shared/dom.ts';
import { h } from '../../shared/elements.ts';
import { errorMessage, errorName } from '../../shared/errors.ts';
import { addFolder, removeFolder } from '../games/game-list.ts';
import { ask, tell } from '../interface/dialog.ts';
import { drawer, openDrawer } from './drawer.ts';
import { confirmFiles } from './file-confirmation.ts';
import { libraryGames, loadSources } from './library-games.ts';
import { countGames, createSmallButton } from './panels.ts';
import { refillShelf, showSource } from './shelf-navigation.ts';
import { isStored } from './storage-problems.ts';

type LoadedSource = (typeof libraryGames.sources)[number];

const reloadSources = () => loadSources({ includesFolders: true });

function openFileChooser() {
  if (navigator.userActivation?.isActive === false)
    void tell({
      title: 'Choose files with the mouse or keyboard',
      text: 'This browser does not let a controller open its window for files.',
    });
  else $('#files').click();
}

function leaveFor(source: Source) {
  drawer.close();
  showSource(source);
}

async function chooseFolder() {
  const folder = await pickFolder();
  if (!(await confirmFiles([], [folder]))) return;
  const source = await addFolder(folder);
  await reloadSources();
  leaveFor(source);
}

async function removeSource({ id, name }: Source) {
  const isConfirmed = await ask({
    title: `Remove “${name}”?`,
    text: 'Its games leave the library. The files on your disk stay, and so do your saves.',
    yes: 'Remove',
  });
  if (!isConfirmed || !(await isStored(removeFolder(id)))) return;
  await reloadSources();
  refillShelf();
  openAddGames();
}

function sourceRow({ source, games, error, needsPermission }: LoadedSource) {
  const allowReading = async () => {
    if (source.kind !== 'folder' || !(await hasFolderPermission(source, true))) return;
    await reloadSources();
    openAddGames();
  };
  return h(
    'li',
    null,
    h(
      'button.row',
      { type: 'button', onclick: () => leaveFor(source), disabled: !games.length },
      h('b', null, source.name),
      h('small', { className: error ? 'bad' : '' }, error || (games.length ? countGames(games.length) : 'None yet')),
    ),
    needsPermission && source.kind === 'folder' && createSmallButton('Allow', () => void allowReading()),
    !source.fixed &&
      createSmallButton('Remove', () => void removeSource(source), { ariaLabel: `Remove ${source.name}` }),
  );
}

export function openAddGames(): void {
  const problem = h('p.out', { role: 'status' });
  const chooseFolderOrExplain = () =>
    void chooseFolder().catch((e: unknown) => {
      if (errorName(e) === 'AbortError') return;
      problem.textContent = errorMessage(e);
      problem.className = 'out bad';
    });
  openDrawer('Add games', [
    h(
      'div.pair',
      null,
      createSmallButton('Choose .jar files', openFileChooser, { isLit: true }),
      canOpenFolders && createSmallButton('Choose a folder', chooseFolderOrExplain),
    ),
    h(
      'p.aside',
      null,
      'Files are copied into this browser and go nowhere else. You can also drop them anywhere on the shelf.',
    ),
    problem,
    h('h3', null, 'Where the games come from'),
    h('ul.rows', null, libraryGames.sources.map(sourceRow)),
  ]);
}
