import type { Game } from '../../emulator/games/game.ts';
import { emulatorReady } from '../../emulator/machine/core-file.ts';
import { readItem, sessionStore } from '../../emulator/storage/web-storage.ts';
import { addHoverWipe } from '../../shared/dither.ts';
import { $, $$ } from '../../shared/dom.ts';
import { setIcons, sleep } from '../../shared/elements.ts';
import { isNumber, isString, recordOf } from '../../shared/guards.ts';
import { LIBRARY_URL, requestedGame } from '../address.ts';
import { takeHandedOverFiles } from '../file-handover.ts';
import * as gameView from '../game/game-view.ts';
import { catalog, findRequestedGame, popularGames, sortByTitle } from '../games/game-list.ts';
import { downloadedGames, recentGames } from '../games/played-games.ts';
import { registerServiceWorker } from '../install.ts';
import { loadSettings } from '../settings.ts';
import { openAddGames } from './add-games-panel.ts';
import { needsAdultWarning } from './adult-warning.ts';
import { placeBoards, updateGlow } from './board-row.ts';
import { boards, sizeBoard } from './boards.ts';
import { showCaption } from './caption.ts';
import { applyStickSettings, gamepads } from './controller-input.ts';
import { enterGame, followGlass, followHistory, leaveGame, replaceGame, showRequestedGame } from './game-transition.ts';
import { listenForFiles, openFilesFromOutside } from './incoming-files.ts';
import { libraryGames, loadSources } from './library-games.ts';
import { showListProblem } from './nearby-games.ts';
import { openSearch } from './search-panel.ts';
import { openLibrarySettings } from './settings-panel.ts';
import { listenForShelfInput } from './shelf-input.ts';
import { measureShelf } from './shelf-layout.ts';
import { fillShelf, refillShelf } from './shelf-navigation.ts';
import { ALL_GAMES, shelf } from './shelf-state.ts';
import type { ShelfPlace } from './shelf-state.ts';
import { ignoresEarlierVisits } from './url-options.ts';

const PATIENCE_FOR_LISTS_MS = 6000;
const DELAY_OF_OFFLINE_COPY_MS = 6000;

const isShelfPlace = recordOf<ShelfPlace>(
  {},
  {
    id: isString,
    nth: (v): v is number => isNumber(v) && Number.isInteger(v) && v >= 0,
    title: isString,
    section: isString,
  },
);

function refitToWindow() {
  if (!shelf.gameCount) return;
  measureShelf();
  for (const board of boards.values()) sizeBoard(board);
  if (shelf.isBehindGame) followGlass();
  else {
    placeBoards();
    showCaption();
    updateGlow();
  }
  gameView.layOutGameView();
}

async function loadFirstGames() {
  await loadSources({ includesFolders: false });
  [libraryGames.popular, libraryGames.recent] = await Promise.all([
    Promise.race([popularGames(), sleep(PATIENCE_FOR_LISTS_MS).then(() => [])]),
    ignoresEarlierVisits ? [] : recentGames(),
  ]);
  if (!navigator.onLine)
    libraryGames.playableOffline = sortByTitle([...(await downloadedGames()), ...libraryGames.own]);
}

async function findGameOfAddress(): Promise<Game | undefined> {
  const request = requestedGame();
  if (!request) return undefined;
  const { popular, recent, playableOffline, own } = libraryGames;
  const known = [...popular, ...recent, ...playableOffline].find(
    (game) => game.source.kind === 'catalog' && game.slug === request.slug,
  );
  return known ?? (await findRequestedGame(request, own));
}

async function placeOfLastVisit(): Promise<ShelfPlace> {
  const place = readItem(sessionStore, 'jasm.at', isShelfPlace);
  if (!place) return {};
  if (place.section === ALL_GAMES && place.nth !== undefined && place.nth < catalog.length)
    await Promise.race([catalog.load(place.nth).catch(() => {}), sleep(PATIENCE_FOR_LISTS_MS)]);
  return ignoresEarlierVisits ? {} : place;
}

async function openAddress() {
  let game: Game | undefined;
  let problem: unknown;
  try {
    game = await findGameOfAddress();
  } catch (e) {
    problem = e;
  }
  fillShelf(null, game ? { id: game.id, nth: game.position } : await placeOfLastVisit());
  if (game && !needsAdultWarning(game)) {
    showRequestedGame(game);
    return;
  }
  if (requestedGame()) history.replaceState(null, '', LIBRARY_URL);
  if (game) {
    document.title = gameView.LIBRARY_TITLE;
    void enterGame();
  } else if (problem) showListProblem(problem);
}

async function addFolders() {
  await loadSources({ includesFolders: true });
  const hasFolderGames = libraryGames.own.some((game) => !game.source.fixed);
  if (hasFolderGames && !gameView.isGameOpen() && !shelf.filter) refillShelf();
}

setIcons($('#play'));
for (const el of $$('[data-wipe]')) addHoverWipe(el);
$('.search').onclick = () => openSearch();
$('.menu').onclick = openLibrarySettings;
$('.add').onclick = openAddGames;
listenForFiles();
listenForShelfInput();
addEventListener('popstate', () => void followHistory());
addEventListener('resize', refitToWindow);

await Promise.all([loadSettings(), document.fonts.load('800 44px "Bricolage Grotesque"').catch(() => {})]);
const handedOverFiles = await takeHandedOverFiles();
await loadFirstGames();
measureShelf();
gameView.setUpGameView({
  vibrateController: (ms) => gamepads.rumble(ms),
  leaveGame: () => void leaveGame(),
  replaceGame,
  glassMoved: followGlass,
  applyStickSettings,
});
await openAddress();
document.documentElement.classList.add('ready');
emulatorReady().catch(() => {});
if (handedOverFiles.length) void openFilesFromOutside(handedOverFiles);
void addFolders();
setTimeout(registerServiceWorker, DELAY_OF_OFFLINE_COPY_MS);
window.launchQueue?.setConsumer(({ files }) => {
  if (files.length) void openFilesFromOutside(Promise.all(files.map((file) => file.getFile())));
});
