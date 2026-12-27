// Plays what the emulator sends. The emulator makes sound in step with its own clock, so chunks
// come in unevenly; this holds a short queue and bends the pitch by under half a percent to keep it
// level. The queue starts at 59 ms, or at what the page says (`least`, in samples). Each time it runs dry in the middle of a sound, as it does on
// a phone that is short of breath, it is made half as long again, up to 0.2 s; after twenty
// seconds without trouble it shrinks back by a tenth. After five seconds with nothing to play it
// says `idle`, so that the page can switch the sound off until there is some again.
const MOST = 9000;
class Speaker extends AudioWorkletProcessor {
  /** @param {{ processorOptions?: { least?: number } }} o */
  constructor({ processorOptions: o } = {}) {
    super();
    this.least = o?.least ?? 2600;
    this.ring = new Float32Array(2 * 32768);
    this.r = 0;
    this.w = 0;
    this.playing = false;
    this.l = 0;
    this.rt = 0;
    this.want = this.least;
    this.calm = 0;
    this.resting = false;
    this.still = 0;
    /** What comes from the page or straight from the game: sound, a word, or the line to a game. */
    const take = (
      /** @type {MessageEvent<Int16Array | Float32Array | 'flush' | 'rest' | { port: MessagePort }>} */ e,
    ) => {
      const d = e.data;
      if (d === 'flush') {
        this.r = this.w = 0;
        this.playing = false;
        return;
      }
      // The game fell silent: what is queued plays out, and running dry then is no fault.
      if (d === 'rest') {
        this.resting = true;
        return;
      }
      if ('port' in d) {
        d.port.onmessage = take;
        return;
      }
      this.resting = false;
      this.still = 0;
      if (this.w - this.r + d.length / 2 > 16384) this.r = this.w - this.want; // far behind: skip ahead
      for (let i = 0; i < d.length; i += 2) {
        const k = (this.w++ % 32768) * 2;
        this.ring[k] = d[i] ?? 0;
        this.ring[k + 1] = d[i + 1] ?? 0;
      }
    };
    this.port.onmessage = take;
  }
  /**
   * @param {Float32Array[][]} _
   * @param {Float32Array[][]} outs
   */
  process(_, outs) {
    const [left, right] = outs[0] ?? [];
    if (!left) return true;
    const n = left.length;
    const { ring, want } = this;
    const have = this.w - this.r;
    if (!this.playing && (have > want || (this.resting && have > 2))) this.playing = true;
    if (this.playing && ++this.calm > (20 * sampleRate) / n) {
      this.calm = 0;
      this.want = Math.max(this.least, this.want * 0.9);
    }
    if (!this.playing && have <= 2 && this.still >= 0 && (this.still += n) > 5 * sampleRate) {
      this.still = -1;
      this.port.postMessage('idle');
    }
    const step = (44100 / sampleRate) * (1 + Math.max(-0.004, Math.min(0.004, (have - want) / 200000)));
    for (let i = 0; i < n; i++) {
      if (this.playing && this.w - this.r > 2) {
        const f = Math.floor(this.r);
        const t = this.r - f;
        const a = (f % 32768) * 2;
        const b = ((f + 1) % 32768) * 2;
        this.l = (ring[a] ?? 0) * (1 - t) + (ring[b] ?? 0) * t;
        this.rt = (ring[a + 1] ?? 0) * (1 - t) + (ring[b + 1] ?? 0) * t;
        this.r += step;
      } else {
        if (this.playing) {
          this.playing = false;
          this.calm = 0;
          if (!this.resting) this.want = Math.min(MOST, this.want * 1.5);
        }
        this.l *= 0.995;
        this.rt *= 0.995; // fades instead of clicking
      }
      left[i] = this.l;
      if (right) right[i] = this.rt;
    }
    return true;
  }
}
registerProcessor('speaker', Speaker);
