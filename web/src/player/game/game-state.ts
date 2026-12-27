import { parseSize } from '../../emulator/discovery/phone-screen-sizes.ts';
import type { CatalogGame, Game } from '../../emulator/games/game.ts';
import type { PhoneScreens } from '../../emulator/player/phone-screens.ts';
import type { Player } from '../../emulator/player/player.ts';
import type { Pair, Turn } from '../../emulator/player/rotation.ts';
import type { GameLanguage } from '../games/game-copies.ts';
import { settings } from '../settings.ts';
import { settingsPanel } from './game-elements.ts';

export type Poster = HTMLCanvasElement | HTMLImageElement;

export interface LibraryHooks {
  leaveGame(): void;
  replaceGame(old: Game, replacement: CatalogGame): Poster;
  glassMoved(): void;
  vibrateController(ms: number): void;
  applyStickSettings(): void;
}

export const SETTINGS_TABS = ['Game', 'Saves', 'Controls', 'Picture', 'Sound'] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];

export interface Program {
  number: number;
  description: string;
}

interface GameViewState {
  library: LibraryHooks | null;
  isOpen: boolean;
  visit: number;
  game: Game | null;
  jar: ArrayBuffer | null;
  attributes: string;
  programs: Program[];
  languages: GameLanguage[];
  listedScreen: Pair;
  ownScreen: string;
  uprightTurn: Turn;
  player: Player | null;
  phoneScreens: PhoneScreens | null;
  isControllerUsed: boolean;
  isOnItsSide: boolean;
  settingsTab: SettingsTab;
}

export const DEFAULT_SCREEN: Pair = [240, 320];

export const state: GameViewState = {
  library: null,
  isOpen: false,
  visit: 0,
  game: null,
  jar: null,
  attributes: '',
  programs: [],
  languages: [],
  listedScreen: DEFAULT_SCREEN,
  ownScreen: DEFAULT_SCREEN.join('x'),
  uprightTurn: '',
  player: null,
  phoneScreens: null,
  isControllerUsed: false,
  isOnItsSide: false,
  settingsTab: 'Game',
};

export type StillWanted = () => boolean;
export function currentVisit(): StillWanted {
  const { visit } = state;
  return () => visit === state.visit;
}

export function runningPlayer(): Player | null {
  const { player } = state;
  return player && !player.isOver ? player : null;
}

export function pauseForDialog(on: boolean): void {
  if (state.isOpen && !isPanelOpen()) runningPlayer()?.pause(on);
}

export const isPanelOpen = (): boolean => !settingsPanel.hidden;
export const isTabOpen = (tab: SettingsTab): boolean => isPanelOpen() && state.settingsTab === tab;

export function pictureTurn(): Turn {
  if (settings.turn === 'auto') return state.uprightTurn;
  return settings.turn === 'none' ? '' : settings.turn;
}

export const phoneScreenSize = (): Pair =>
  parseSize(settings.screen === 'auto' ? state.ownScreen : settings.screen) ?? DEFAULT_SCREEN;
