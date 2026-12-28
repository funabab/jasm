import type { Player } from '../../emulator/player/player.ts';
import { localStore, readItem, writeItem } from '../../emulator/storage/web-storage.ts';
import { isNumber } from '../../shared/guards.ts';

interface GameSound {
  letHear(player: Player): void;
  silence(): void;
}

const VOLUME = 0.7;
const IS_MUTED_KEY = 'play-quiet';

export function createGameSound(muteButton: HTMLElement): GameSound {
  let heardPlayer: Player | null = null;
  let isMuted = readItem(localStore, IS_MUTED_KEY, isNumber) === 1;
  const applyVolume = () => heardPlayer?.setVolume(isMuted ? 0 : VOLUME);
  const showState = () => muteButton.setAttribute('aria-pressed', String(!isMuted));

  showState();
  muteButton.addEventListener('click', () => {
    isMuted = !isMuted;
    writeItem(localStore, IS_MUTED_KEY, +isMuted);
    showState();
    applyVolume();
  });
  return {
    letHear(player) {
      if (heardPlayer === player) return;
      heardPlayer = player;
      applyVolume();
      void player.listen();
    },
    silence() {
      heardPlayer?.setVolume(0);
    },
  };
}
