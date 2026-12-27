import { $, getElementOf } from '../../shared/dom.ts';
import { isGameOpen, pauseForDialog } from '../game/game-view.ts';
import { addFolder } from '../games/game-list.ts';
import { addIncomingGames } from '../games/incoming-games.ts';
import type { IncomingGame } from '../games/incoming-games.ts';
import { tell } from '../interface/dialog.ts';
import { announce } from './caption.ts';
import { drawer } from './drawer.ts';
import { confirmFiles } from './file-confirmation.ts';
import type { ConfirmedFiles } from './file-confirmation.ts';
import { enterGame, leaveGame } from './game-transition.ts';
import { libraryGames, loadSources } from './library-games.ts';
import { holdPreviewsDuring } from './preview.ts';
import { showSource } from './shelf-navigation.ts';
import { countGames } from './panels.ts';
import { describeStorageProblem, isStored } from './storage-problems.ts';

const fileInput = getElementOf(HTMLInputElement, '#files');
const dropNotice = $('#drop');
let draggedOverElements = 0;

async function storeGames(games: IncomingGame[], screens: Map<IncomingGame, string>): Promise<string[]> {
  if (!games.length) return [];
  try {
    return await addIncomingGames(games, screens);
  } catch (e) {
    console.warn(e);
    await tell({
      title: 'The files could not be added',
      text: describeStorageProblem(e, 'JASM keeps a copy of each file there.'),
    });
    return [];
  }
}

async function addToLibrary(
  { games, screens }: ConfirmedFiles,
  folders: FileSystemDirectoryHandle[] = [],
): Promise<string[]> {
  drawer.close();
  for (const folder of folders)
    if (!(await isStored(addFolder({ kind: 'folder', name: folder.name, handle: folder })))) return [];
  const ids = await storeGames(games, screens);
  await loadSources({ includesFolders: true });
  const { sources } = libraryGames;
  const added = ids.length
    ? sources.find(({ source }) => source.kind === 'mine')
    : folders.length
      ? sources.findLast(({ source }) => source.kind === 'folder')
      : undefined;
  if (added) {
    drawer.close();
    showSource(added.source, { id: ids[0] });
  }
  if (ids.length) announce(`Added ${countGames(ids.length)}`);
  return ids;
}

async function confirmAndAdd(files: File[], folders: FileSystemDirectoryHandle[] = []): Promise<void> {
  try {
    const confirmed = await confirmFiles(files, folders);
    if (confirmed) await addToLibrary(confirmed, folders);
  } catch (e) {
    console.warn(e);
    await tell({
      title: 'The files could not be read',
      text: 'They may have been moved or deleted since. Choose them again.',
    });
  }
}

async function confirmFilesFromOutside(files: File[] | Promise<File[]>): Promise<ConfirmedFiles | null> {
  try {
    return await confirmFiles(await files);
  } catch (e) {
    console.warn(e);
    await tell({
      title: 'The file could not be read',
      text: 'It may have been moved or deleted since. Choose it again.',
    });
    return null;
  }
}

async function playOrShow(files: File[] | Promise<File[]>) {
  pauseForDialog(true);
  const confirmed = await confirmFilesFromOutside(files);
  pauseForDialog(false);
  if (!confirmed) return;
  if (isGameOpen()) await leaveGame();
  const ids = await addToLibrary(confirmed);
  if (ids.length === 1) void enterGame();
}

export const openFilesFromOutside = (files: File[] | Promise<File[]>): Promise<void> =>
  holdPreviewsDuring(playOrShow(files));

async function addDropped(items: DataTransferItem[]) {
  const dropped = await Promise.all(
    items.map(async (item) => [item.getAsFile(), await item.getAsFileSystemHandle?.().catch(() => null)] as const),
  );
  const files: File[] = [];
  const folders: FileSystemDirectoryHandle[] = [];
  for (const [file, handle] of dropped)
    if (handle?.kind === 'directory') folders.push(handle);
    else if (file) files.push(file);
  if (files.length || folders.length) await confirmAndAdd(files, folders);
}

function endDrag() {
  draggedOverElements = 0;
  dropNotice.hidden = true;
}

export function listenForFiles(): void {
  fileInput.onchange = async () => {
    const files = [...(fileInput.files ?? [])];
    fileInput.value = '';
    await confirmAndAdd(files);
  };
  addEventListener('dragenter', (e) => {
    if (!e.dataTransfer?.types.includes('Files') || isGameOpen()) return;
    draggedOverElements++;
    dropNotice.hidden = false;
  });
  addEventListener('dragleave', () => {
    if (--draggedOverElements <= 0) endDrag();
  });
  addEventListener('dragover', (e) => e.preventDefault());
  addEventListener('drop', (e) => {
    e.preventDefault();
    endDrag();
    if (!isGameOpen()) void addDropped([...(e.dataTransfer?.items ?? [])]);
  });
}
