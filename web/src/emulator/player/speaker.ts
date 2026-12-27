import type { Bytes } from '../../shared/bytes.ts';
import type { WorkerMessages } from '../messages.ts';
import { isSafari } from '../../shared/safari.ts';

type SpeakerState = Pick<WorkerMessages['setSpeaker'], 'isHeard' | 'isIdle'>;
interface Speaker {
  output: { context: AudioContext; gain: GainNode; node: Promise<AudioWorkletNode> } | null;
  isIdle: boolean;
  wasHeard: boolean;
  resume(): void;
  leaveIdle(): void;
}

const WORKLET_URL = new URL('../audio/audio-worklet.js', import.meta.url).href;
const SAMPLES_THROUGH_BUSY_PAGE = 5300;
const SAMPLES_STRAIGHT_FROM_WORKER = 2600;
const MIN_QUEUED_SAMPLES = isSafari ? SAMPLES_THROUGH_BUSY_PAGE : SAMPLES_STRAIGHT_FROM_WORKER;
const ACTIVATION_CHECK_MS = 250;
const FRESH_QUEUE_MS = 500;
const VOLUME_RAMP_SECONDS = 0.02;
const SILENT_SPEAKER: Speaker = { output: null, isIdle: false, wasHeard: true, resume() {}, leaveIdle() {} };

let sharedSpeaker: Speaker | null = null;
const changeListeners = new Set<() => void>();
const connectedGames = new Set<(state: SpeakerState) => void>();

const tellGames = (state: SpeakerState) => {
  for (const tellGame of connectedGames) tellGame(state);
};

function openSpeaker(): Speaker {
  let context: AudioContext;
  try {
    context = new AudioContext({ sampleRate: 44100, latencyHint: 'interactive' });
    if (!context.audioWorklet) throw new Error('no worklet');
  } catch (e) {
    console.warn('No sound:', e);
    return SILENT_SPEAKER;
  }
  const gain = context.createGain();
  gain.connect(context.destination);
  const suspendToSaveBattery = () => {
    speaker.isIdle = true;
    context.suspend().catch(() => {});
    tellGames({ isIdle: true });
  };
  const node = context.audioWorklet.addModule(WORKLET_URL).then(() => {
    const worklet = new AudioWorkletNode(context, 'speaker', {
      outputChannelCount: [2],
      processorOptions: { minQueued: MIN_QUEUED_SAMPLES },
    });
    worklet.connect(gain);
    worklet.port.onmessage = suspendToSaveBattery;
    return worklet;
  });
  node.catch((e: unknown) => console.warn('No sound:', e));
  let resumedAt = 0;
  const resume = () => {
    if (context.state !== 'running' && !speaker.isIdle && !document.hidden) context.resume().catch(() => {});
  };
  const speaker: Speaker = {
    output: { context, gain, node },
    isIdle: false,
    wasHeard: false,
    resume,
    leaveIdle() {
      if (!speaker.isIdle) return;
      speaker.isIdle = false;
      resumedAt = performance.now();
      context.resume().catch(() => {});
    },
  };
  resumeOnceVisitorActs(context, resume);
  document.addEventListener('visibilitychange', resume);
  context.addEventListener('statechange', () => {
    const isHeard = context.state === 'running';
    if (isHeard) speaker.wasHeard = true;
    for (const listener of changeListeners) listener();
    if (speaker.isIdle) return;
    const isQueueOutdated = isHeard && performance.now() - resumedAt > FRESH_QUEUE_MS;
    if (isQueueOutdated)
      node.then(
        (worklet) => worklet.port.postMessage('flush'),
        () => {},
      );
    tellGames({ isHeard });
  });
  return speaker;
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

export function getSpeaker(): Speaker {
  sharedSpeaker ??= openSpeaker();
  sharedSpeaker.resume();
  return sharedSpeaker;
}

export const resumeSpeaker = (): void => sharedSpeaker?.resume();
export const wakeIdleSpeaker = (): void => sharedSpeaker?.leaveIdle();

export const isSilencedByBrowser = (): boolean =>
  !!sharedSpeaker?.output && !sharedSpeaker.wasHeard && sharedSpeaker.output.context.state !== 'running';

export const onSpeakerChange = (listener: () => void): void => void changeListeners.add(listener);

export function setVolume(volume: number): void {
  const { output } = getSpeaker();
  output?.gain.gain.setTargetAtTime(volume * volume, output.context.currentTime, VOLUME_RAMP_SECONDS);
}

export function followSpeaker(tellGame: (state: SpeakerState) => void): () => void {
  connectedGames.add(tellGame);
  return () => connectedGames.delete(tellGame);
}

export async function openSpeakerPort(): Promise<Required<WorkerMessages['setSpeaker']> | null> {
  const speaker = getSpeaker();
  const worklet = await speaker.output?.node.catch(() => null);
  if (!speaker.output || !worklet) return null;
  const { port1, port2 } = new MessageChannel();
  worklet.port.postMessage('flush');
  worklet.port.postMessage({ port: port1 }, [port1]);
  const { isIdle } = speaker;
  return { port: port2, isHeard: speaker.output.context.state === 'running' || isIdle, isIdle };
}

export async function decodeSound(data: Bytes): Promise<Omit<WorkerMessages['decodedSound'], 'track'>> {
  try {
    const decoded = await getSpeaker().output?.context.decodeAudioData(data.buffer);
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
