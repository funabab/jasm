import type { Program } from '../../../web/src/emulator/machine/programs.ts';
import type { PhoneScreens } from '../../../web/src/emulator/player/phone-screens.ts';
import type { Player } from '../../../web/src/emulator/player/player.ts';
import type { JasmPlayer, PlayerSettings, PlayerState } from '../types.ts';
import type { Notice } from './notice.ts';
import type { PlayerView } from './view.ts';

export interface PlayerHost {
  readonly view: PlayerView;
  readonly notice: Notice;
  readonly state: PlayerState;
  readonly api: JasmPlayer;
  readonly game: Player | null;
  readonly phoneScreens: PhoneScreens | null;
  readonly settings: Readonly<PlayerSettings>;
  readonly programs: readonly Program[];
  readonly hasStorage: boolean;
  readonly needsRestart: boolean;
  readonly isSettingsOpen: boolean;
  readonly isFull: boolean;
  chooseSettings(settings: Partial<PlayerSettings>): void;
  readonly toggleSettings: (on?: boolean) => void;
  readonly togglePause: () => void;
  readonly toggleSound: () => void;
  readonly toggleFullScreen: () => void;
  readonly toggleTyping: () => void;
  readonly restartForVisitor: () => void;
  saveMomentForVisitor(): Promise<void>;
  openMomentForVisitor(id: string): Promise<void>;
  reportStorageFailure(error: unknown): void;
  redrawSaves(): void;
  layOut(): void;
}

export const usesFingers = (): boolean => matchMedia('(pointer: coarse)').matches;
