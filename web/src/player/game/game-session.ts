import { screenSizeFor } from '../../emulator/discovery/screen-size-check.ts';
import { fetchGame } from '../../emulator/games/download-cache.ts';
import type { Game } from '../../emulator/games/game.ts';
import { readAttributes } from '../../emulator/games/sources.ts';
import { emulatorReady } from '../../emulator/machine/core-file.ts';
import { probeJar } from '../../emulator/machine/machine.ts';
import type { GameState, Moment } from '../../emulator/messages.ts';
import { PhoneScreens } from '../../emulator/player/phone-screens.ts';
import { Player } from '../../emulator/player/player.ts';
import { setVolume } from '../../emulator/player/speaker.ts';
import * as store from '../../emulator/storage/database.ts';
import type { Bytes } from '../../shared/bytes.ts';
import { errorKind, errorMessage } from '../../shared/errors.ts';
import type { ErrorKind } from '../../shared/errors.ts';
import { oneOf } from '../../shared/guards.ts';
import { chosenLanguageOf, languagesOf, uprightTurnOf } from '../games/game-copies.ts';
import { adoptEarlierRecords } from '../games/played-games.ts';
import { loadGameSettings, settings } from '../settings.ts';
import { updateButtonHints } from './controller-assignments.ts';
import { keepDisplayOn } from './display-lock.ts';
import { showFrameRate } from './frame-rate.ts';
import { holder, root } from './game-elements.ts';
import { applyKeypadSetting, layOutGameView } from './game-layout.ts';
import { currentVisit, phoneScreenSize, pictureTurn, state } from './game-state.ts';
import type { Program, StillWanted } from './game-state.ts';
import { coverPlayer, isCoverState, showCover, showFailure } from './loading-cover.ts';
import type { GameFailure } from './loading-cover.ts';
import { followPlayer, keepSaves } from './player-events.ts';
import {
  findLatestMoment,
  keepLastPlaceAsMoment,
  recordPlay,
  removeLastPlace,
  startPlayTime,
  unpackMoment,
} from './saved-moments.ts';
import { drawPanelIfOpen, openPanelAt } from './settings-panel.ts';
import { hideNotice, showNotice } from './sill.ts';
import { textEntry } from './text-entry-mode.ts';
import { updatePauseButton, updateSoundButton } from './toolbar.ts';

const EARLY_END_MS = 5000;
const isErrorWhileRunning = oneOf<ErrorKind>('game-error', 'game-ended', 'emulator-crash', 'not-responding');
const isSave = (v: unknown): v is Bytes => v instanceof Uint8Array;
const isOfflineSimulated = import.meta.env.DEV && new URLSearchParams(location.search).has('offline');

let startCount = 0;

export async function startGame(game: Game, simulatedState?: string | false | null): Promise<void> {
  state.visit++;
  const isStillWanted = currentVisit();
  state.jar = null;
  state.attributes = '';
  await adoptEarlierRecords(game).catch(() => {});
  if (!isStillWanted()) return;
  await loadGameSettings(game.id);
  if (!isStillWanted()) return;
  updateSoundButton();
  applyKeypadSetting();
  state.library?.applyStickSettings();
  updateButtonHints();
  void loadLanguages(game);
  if (simulatedState && simulatedState !== 'playing') {
    simulateState(simulatedState);
    return;
  }
  try {
    await fetchAndRun(game, isStillWanted);
  } catch (e) {
    if (isStillWanted()) reportFailure(e);
  }
}

async function loadLanguages(game: Game) {
  const languages = await languagesOf(game);
  if (state.game !== game) return;
  state.languages = languages;
  drawPanelIfOpen('Game');
}

function simulateState(name: string) {
  if (name === 'failed') failGame({ kind: isOfflineSimulated ? 'offline' : 'game-error', message: 'It stopped' });
  else if (isCoverState(name)) showCover(name, 0.55);
}

async function fetchAndRun(game: Game, isStillWanted: StillWanted) {
  const jar = await fetchGame(game, {
    played: true,
    onProgress: (part) => {
      if (isStillWanted()) showCover('fetching', part);
    },
  });
  const attributes = await readAttributes(game);
  await emulatorReady();
  if (!isStillWanted()) return;
  state.jar = jar;
  state.attributes = attributes;
  showCover('starting');
  const ownScreen = await screenSizeFor(game, jar, attributes);
  const uprightTurn = await uprightTurnOf(game);
  const lastPlace = await findLatestMoment(game, { onlyLastPlace: true });
  if (!isStillWanted()) return;
  state.ownScreen = ownScreen;
  state.uprightTurn = uprightTurn;
  const hasOtherScreen = !!lastPlace?.size && lastPlace.size !== phoneScreenSize().join('x');
  if (hasOtherScreen) await keepLastPlaceAsMoment(game);
  const moment = lastPlace && !hasOtherScreen ? await unpackMoment(lastPlace) : undefined;
  if (!(await runGame(moment, isStillWanted))) return;
  if (moment) showNotice('Back where you left off.', { action: ['Start over', () => void restartGame()] });
  else if (hasOtherScreen)
    showNotice('The screen has its right size now. Where you left off is kept.', {
      action: ['See it', () => openPanelAt('Saves')],
    });
  else if (lastPlace) showNotice('Where you left off could not be read, so the game starts from its beginning.');
}

function programsIn(jar: ArrayBuffer, attributes: string): Program[] {
  const programByClass = new Map<string, Program>();
  const lines = `${attributes}\n${probeJar(jar).manifest}`.matchAll(/^MIDlet-(\d+):[ \t]*(.+?)\s*$/gm);
  for (const [, number = '', description = ''] of lines) {
    const className = (description.split(',').at(-1) ?? '').trim();
    if (!programByClass.has(className)) programByClass.set(className, { number: +number, description });
  }
  return [...programByClass.values()].sort((a, b) => a.number - b.number);
}

async function readSave(game: Game | null): Promise<{ save?: Bytes; isStorageReadable: boolean }> {
  if (!game) return { isStorageReadable: true };
  try {
    return { save: await store.get('saves', game.id, isSave), isStorageReadable: true };
  } catch {
    return { isStorageReadable: false };
  }
}

export async function runGame(moment: Moment | undefined, isStillWanted: StillWanted): Promise<boolean> {
  const start = ++startCount;
  const { game } = state;
  await state.player?.close();
  const { save, isStorageReadable } = await readSave(game);
  if (start !== startCount || !isStillWanted()) return false;
  const { jar, attributes } = state;
  if (!game || !jar) throw new Error('there is no game to start');
  state.programs = programsIn(jar, attributes);
  const chosenProgram = state.programs.find(({ number }) => number === settings.midlet);
  const [width, height] = phoneScreenSize();
  const player = new Player(holder, {
    jar,
    attrs: chosenProgram ? `${attributes}\nMIDlet-1: ${chosenProgram.description}\n` : attributes,
    width,
    height,
    moment,
    save,
    showsPhoneScreens: true,
    runsInBackground: settings.background,
    mayUseFullCpu: settings.swift,
    maker: settings.maker,
    frameMs: settings.frameMs,
    upscaler: settings.look,
    turn: pictureTurn(),
    keepsKeysUpright: !settings.bend,
    language: chosenLanguageOf(game),
  });
  state.player = player;
  state.phoneScreens = new PhoneScreens(holder, player);
  coverPlayer(player);
  textEntry.reset();
  setVolume(settings.volume);
  updateSoundButton();
  keepDisplayOn(true);
  player.configure({ speed: settings.speed });
  startPlayTime();
  root.classList.remove('held');
  updatePauseButton(false);
  showFrameRate(null);
  followPlayer(player);
  keepSaves(player, game, isStorageReadable);
  followEnd(player);
  layOutGameView();
  return true;
}

function followEnd(player: Player) {
  const startedAt = performance.now();
  let wasTouched = false;
  player.on('press', () => {
    wasTouched = true;
  });
  player.on('state', (gameState) => {
    const isEarly = performance.now() - startedAt < EARLY_END_MS && !wasTouched;
    if (gameState.fault || gameState.hasEnded) void endGame(player, gameState, isEarly);
  });
}

async function endGame(player: Player, { errorKind: kind, fault, hasEnded }: GameState, isEarly: boolean) {
  const isStillShown = () => player === state.player && state.isOpen;
  if (player !== state.player || player.isOver) return;
  player.isOver = true;
  if (kind !== 'site-file-missing' && kind !== 'browser-too-old') await recordPlay();
  if (!isStillShown()) return;
  keepDisplayOn(false);
  textEntry.reset();
  await player.close();
  if (!isStillShown()) return;
  state.player = null;
  failGame({ kind: kind ?? (hasEnded ? 'game-ended' : 'game-error'), message: fault, early: isEarly });
}

function failGame(failure: GameFailure) {
  const { game } = state;
  showFailure(failure, () => {
    if (state.jar && isErrorWhileRunning(failure.kind)) void restartGame();
    else if (game) void startGame(game);
  });
}

export function reportFailure(e: unknown): void {
  console.warn(e);
  failGame({ kind: errorKind(e), message: errorMessage(e) });
}

export async function restartGame(): Promise<void> {
  const isStillWanted = currentVisit();
  hideNotice();
  await removeLastPlace(state.game).catch(() => {});
  if (!isStillWanted()) return;
  showCover('starting');
  await runGame(undefined, isStillWanted).catch((e: unknown) => {
    if (isStillWanted()) reportFailure(e);
  });
}
