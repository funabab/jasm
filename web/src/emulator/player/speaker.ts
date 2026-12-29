import type { Bytes } from '../../shared/bytes.ts';
import { isSafari } from '../../shared/safari.ts';
import { workletUrl } from '../files/player-files.ts';
import type { WorkerMessages } from '../messages.ts';

type SpeakerState = Pick<WorkerMessages['setSpeaker'], 'isHeard' | 'isIdle'>;
interface SoundCard {
  context: AudioContext | null;
  worklet: Promise<void>;
  isAsleep: boolean;
  wasHeard: boolean;
  resume(): void;
  wake(): void;
}

const SAMPLES_THROUGH_BUSY_PAGE = 5300;
const SAMPLES_STRAIGHT_FROM_WORKER = 4400;
const MIN_QUEUED_SAMPLES = isSafari ? SAMPLES_THROUGH_BUSY_PAGE : SAMPLES_STRAIGHT_FROM_WORKER;
const ACTIVATION_CHECK_MS = 250;
const FRESH_QUEUE_MS = 500;
const VOLUME_RAMP_SECONDS = 0.02;
const NO_SOUND_CARD: SoundCard = {
  context: null,
  worklet: Promise.resolve(),
  isAsleep: false,
  wasHeard: true,
  resume() {},
  wake() {},
};

let sharedCard: SoundCard | null = null;
const changeListeners = new Set<() => void>();
const speakers = new Set<Speaker>();

const loudness = (volume: number) => volume * volume;

function openSoundCard(): SoundCard {
  let context: AudioContext;
  try {
    context = new AudioContext({ sampleRate: 44100, latencyHint: 'interactive' });
    if (!context.audioWorklet) throw new Error('no worklet');
  } catch (e) {
    console.warn('No sound:', e);
    return NO_SOUND_CARD;
  }
  const worklet = context.audioWorklet.addModule(workletUrl());
  worklet.catch((e: unknown) => console.warn('No sound:', e));
  let resumedAt = 0;
  const resume = () => {
    if (context.state !== 'running' && !card.isAsleep && !document.hidden) context.resume().catch(() => {});
  };
  const card: SoundCard = {
    context,
    worklet,
    isAsleep: false,
    wasHeard: false,
    resume,
    wake() {
      if (!card.isAsleep) return;
      card.isAsleep = false;
      resumedAt = performance.now();
      context.resume().catch(() => {});
    },
  };
  resumeOnceVisitorActs(context, resume);
  document.addEventListener('visibilitychange', resume);
  context.addEventListener('statechange', () => {
    const isHeard = context.state === 'running';
    if (isHeard) card.wasHeard = true;
    for (const listener of changeListeners) listener();
    if (card.isAsleep) return;
    const isQueueOutdated = isHeard && performance.now() - resumedAt > FRESH_QUEUE_MS;
    for (const speaker of speakers) speaker.followSoundCard(isHeard, isQueueOutdated);
  });
  return card;
}

function resumeOnceVisitorActs(context: AudioContext, resume: () => void) {
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) addEventListener(type, resume, true);
  const activationCheck = setInterval(() => {
    if (context.state === 'running') {
      clearInterval(activationCheck);
      return;
    }
    if (navigator.userActivation?.hasBeenActive) resume();
  }, ACTIVATION_CHECK_MS);
}

function soundCard(): SoundCard {
  sharedCard ??= openSoundCard();
  return sharedCard;
}

export function startSound(): void {
  soundCard().resume();
}

export const isSilencedByBrowser = (): boolean =>
  !!sharedCard?.context && !sharedCard.wasHeard && sharedCard.context.state !== 'running';

export function onSpeakerChange(listener: () => void): () => void {
  changeListeners.add(listener);
  return () => changeListeners.delete(listener);
}

export class Speaker {
  private readonly tellGame: (state: SpeakerState) => void;
  private output: { node: AudioWorkletNode; gain: GainNode } | null = null;
  private volume: number;
  private isIdle = false;
  private isClosed = false;

  constructor(volume: number, tellGame: (state: SpeakerState) => void) {
    this.volume = volume;
    this.tellGame = tellGame;
    speakers.add(this);
  }

  async open(): Promise<Required<WorkerMessages['setSpeaker']> | null> {
    const card = soundCard();
    card.resume();
    const { context } = card;
    const canPlay = await card.worklet.then(
      () => true,
      () => false,
    );
    if (!context || !canPlay || this.isClosed) return null;
    const gain = context.createGain();
    gain.gain.value = loudness(this.volume);
    const node = new AudioWorkletNode(context, 'speaker', {
      outputChannelCount: [2],
      processorOptions: { minQueued: MIN_QUEUED_SAMPLES },
    });
    node.connect(gain).connect(context.destination);
    node.port.onmessage = () => this.rest();
    this.output = { node, gain };
    card.wake();
    const { port1, port2 } = new MessageChannel();
    node.port.postMessage({ port: port1 }, [port1]);
    return { port: port2, isHeard: context.state === 'running', isIdle: false };
  }

  setVolume(volume: number): void {
    this.volume = volume;
    const { context } = soundCard();
    if (context) this.output?.gain.gain.setTargetAtTime(loudness(volume), context.currentTime, VOLUME_RAMP_SECONDS);
  }

  resume(): void {
    sharedCard?.resume();
  }

  leaveIdle(): void {
    this.isIdle = false;
    sharedCard?.wake();
  }

  followSoundCard(isHeard: boolean, isQueueOutdated: boolean): void {
    if (isQueueOutdated) this.output?.node.port.postMessage('flush');
    this.tellGame({ isHeard });
  }

  close(): void {
    this.isClosed = true;
    speakers.delete(this);
    this.output?.node.port.postMessage('close');
    this.output?.node.disconnect();
    this.output?.gain.disconnect();
    this.output = null;
    sleepWhenNobodyPlays();
  }

  get isResting(): boolean {
    return this.isIdle || !this.output;
  }

  private rest() {
    this.isIdle = true;
    this.tellGame({ isIdle: true });
    sleepWhenNobodyPlays();
  }
}

function sleepWhenNobodyPlays(): void {
  const isAnybodyPlaying = [...speakers].some((speaker) => !speaker.isResting);
  if (!sharedCard?.context || sharedCard.isAsleep || isAnybodyPlaying) return;
  sharedCard.isAsleep = true;
  sharedCard.context.suspend().catch(() => {});
}

export async function decodeSound(data: Bytes): Promise<Omit<WorkerMessages['decodedSound'], 'track'>> {
  try {
    const decoded = await soundCard().context?.decodeAudioData(data.buffer);
    if (!decoded) throw new Error('no sound');
    const channels = Math.min(decoded.numberOfChannels, 2);
    const channelData = Array.from({ length: channels }, (_, i) => decoded.getChannelData(i));
    const samples = new Int16Array(decoded.length * channels);
    for (let i = 0; i < decoded.length; i++)
      for (let c = 0; c < channels; c++)
        samples[i * channels + c] = Math.max(-1, Math.min(1, channelData[c]?.[i] ?? 0)) * 32767;
    return { samples, channels, rate: decoded.sampleRate };
  } catch {
    return { samples: new Int16Array(0), channels: 1, rate: 44100 };
  }
}
