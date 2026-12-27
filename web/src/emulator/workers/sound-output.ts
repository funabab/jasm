import type { Machine } from '../machine/machine.ts';
import type { WorkerMessages } from '../messages.ts';
import { sendToPage } from './page-messages.ts';

const FASTEST_SPEED_WITH_SOUND = 1.01;

export class SoundOutput {
  private speaker: MessagePort | undefined;
  private isHeard = false;
  private isSpeakerIdle = false;
  private isPlaying = false;

  setSpeaker({ port, isHeard, isIdle }: WorkerMessages['setSpeaker']): void {
    if (port) this.speaker = port;
    this.isHeard = isHeard ?? this.isHeard;
    this.isSpeakerIdle = isIdle ?? this.isSpeakerIdle;
  }

  send(machine: Machine, speed: number): boolean {
    const samples = machine.audio();
    const canBeHeard = this.isHeard && speed <= FASTEST_SPEED_WITH_SOUND;
    const isSounding = machine.isSounding && canBeHeard;
    if (samples && this.speaker && canBeHeard) {
      if (this.isSpeakerIdle) {
        this.isSpeakerIdle = false;
        sendToPage('soundNeeded', {});
      }
      this.speaker.postMessage(samples, [samples.buffer]);
      this.isPlaying = true;
    } else if (!isSounding) this.stop();
    return isSounding;
  }

  stop(): void {
    if (!this.isPlaying) return;
    this.isPlaying = false;
    this.speaker?.postMessage('rest');
  }
}
