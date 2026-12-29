const RING_FRAMES = 32768;
const MAX_FRAMES_BEHIND = 16384;
const DEFAULT_MIN_QUEUED = 4400;
const MAX_QUEUED = 9000;
const NEARLY_DRY = 880;
const COMFORTABLE = 1200;
const QUEUE_GROWTH_WHEN_SHORT = 1.5;
const QUEUE_SHRINK_WHEN_CALM = 0.9;
const CALM_SECONDS = 20;
const IDLE_SECONDS = 5;
const MAX_PITCH_CHANGE = 0.004;
const FRAMES_PER_PITCH_CHANGE = 200000;
const FADE_PER_SAMPLE = 0.995;
const GAME_SAMPLE_RATE = 44100;
const REPORTED_IDLE = -1;

class Speaker extends AudioWorkletProcessor {
  /** @param {{ processorOptions?: { minQueued?: number } }} options */
  constructor({ processorOptions } = {}) {
    super();
    this.minQueued = processorOptions?.minQueued ?? DEFAULT_MIN_QUEUED;
    this.targetQueued = this.minQueued;
    this.ring = new Float32Array(2 * RING_FRAMES);
    this.readAt = 0;
    this.writtenTo = 0;
    this.isPlaying = false;
    this.isGameSilent = false;
    this.isClosed = false;
    this.isRecovering = true;
    this.lowestQueued = Infinity;
    this.calmBlocks = 0;
    this.idleFrames = 0;
    this.lastLeft = 0;
    this.lastRight = 0;
    const receive = (
      /** @type {MessageEvent<Int16Array | Float32Array | 'flush' | 'rest' | 'close' | { port: MessagePort }>} */ {
        data,
      },
    ) => {
      if (data === 'flush') {
        this.readAt = this.writtenTo = 0;
        this.isPlaying = false;
      } else if (data === 'rest') this.isGameSilent = this.isRecovering = true;
      else if (data === 'close') this.isClosed = true;
      else if ('port' in data) data.port.onmessage = receive;
      else this.queue(data);
    };
    this.port.onmessage = receive;
  }

  /** @param {Int16Array | Float32Array} samples */
  queue(samples) {
    if (!this.isGameSilent && !this.isRecovering) this.noteReserve(this.writtenTo - this.readAt);
    this.isGameSilent = false;
    this.idleFrames = 0;
    if (this.writtenTo - this.readAt + samples.length / 2 > MAX_FRAMES_BEHIND)
      this.readAt = this.writtenTo - this.targetQueued;
    for (let i = 0; i < samples.length; i += 2) {
      const at = (this.writtenTo++ % RING_FRAMES) * 2;
      this.ring[at] = samples[i] ?? 0;
      this.ring[at + 1] = samples[i + 1] ?? 0;
    }
  }

  /** @param {number} frames */
  updateState(frames) {
    const queued = this.writtenTo - this.readAt;
    if (!this.isPlaying && (queued > this.targetQueued || (this.isGameSilent && queued > 2))) this.isPlaying = true;
    if (this.isPlaying) this.fitQueue(queued, frames);
    if (this.isPlaying || queued > 2 || this.idleFrames === REPORTED_IDLE) return;
    this.idleFrames += frames;
    if (this.idleFrames > IDLE_SECONDS * sampleRate) {
      this.idleFrames = REPORTED_IDLE;
      this.port.postMessage('idle');
    }
  }

  /**
   * @param {number} queued
   * @param {number} frames
   */
  fitQueue(queued, frames) {
    if (this.isRecovering) this.isRecovering = queued < this.targetQueued / 2;
    if (++this.calmBlocks <= (CALM_SECONDS * sampleRate) / frames) return;
    const shorter = Math.max(this.minQueued, this.targetQueued * QUEUE_SHRINK_WHEN_CALM);
    if (this.lowestQueued - (this.targetQueued - shorter) > COMFORTABLE) this.targetQueued = shorter;
    this.calmBlocks = 0;
    this.lowestQueued = Infinity;
  }

  /** @param {number} queued */
  noteReserve(queued) {
    this.lowestQueued = Math.min(this.lowestQueued, queued);
    if (queued >= NEARLY_DRY) return;
    this.targetQueued = Math.min(MAX_QUEUED, this.targetQueued * QUEUE_GROWTH_WHEN_SHORT);
    this.isRecovering = true;
    this.calmBlocks = 0;
    this.lowestQueued = Infinity;
  }

  /**
   * @param {Float32Array[][]} _
   * @param {Float32Array[][]} outputs
   */
  process(_, outputs) {
    const [left, right] = outputs[0] ?? [];
    if (this.isClosed) return false;
    if (!left) return true;
    const { ring } = this;
    const surplus = this.writtenTo - this.readAt - this.targetQueued;
    this.updateState(left.length);
    const pitchChange = Math.max(-MAX_PITCH_CHANGE, Math.min(MAX_PITCH_CHANGE, surplus / FRAMES_PER_PITCH_CHANGE));
    const step = (GAME_SAMPLE_RATE / sampleRate) * (1 + pitchChange);
    for (let i = 0; i < left.length; i++) {
      if (this.isPlaying && this.writtenTo - this.readAt > 2) {
        const frame = Math.floor(this.readAt);
        const nextShare = this.readAt - frame;
        const a = (frame % RING_FRAMES) * 2;
        const b = ((frame + 1) % RING_FRAMES) * 2;
        this.lastLeft = (ring[a] ?? 0) * (1 - nextShare) + (ring[b] ?? 0) * nextShare;
        this.lastRight = (ring[a + 1] ?? 0) * (1 - nextShare) + (ring[b + 1] ?? 0) * nextShare;
        this.readAt += step;
      } else {
        if (this.isPlaying) {
          this.isPlaying = false;
          this.calmBlocks = 0;
        }
        this.lastLeft *= FADE_PER_SAMPLE;
        this.lastRight *= FADE_PER_SAMPLE;
      }
      left[i] = this.lastLeft;
      if (right) right[i] = this.lastRight;
    }
    return true;
  }
}

registerProcessor('speaker', Speaker);
