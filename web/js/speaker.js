// Plays what the emulator sends. The emulator makes sound in step with the screen, so chunks come
// in unevenly; this holds a short queue and bends the pitch by under half a percent to keep it level.
class Speaker extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ring = new Float32Array(2 * 32768); this.r = 0; this.w = 0; this.playing = false; this.l = 0; this.rt = 0;
    const take = (e) => {
      if (e.data.port) { e.data.port.onmessage = take; return; }
      if (e.data === 'flush') { this.r = this.w = 0; this.playing = false; return; }
      const d = e.data;
      if (this.w - this.r + d.length / 2 > 16384) this.r = this.w - 2205; // far behind: skip ahead
      for (let i = 0; i < d.length; i += 2) { const k = (this.w++ % 32768) * 2; this.ring[k] = d[i]; this.ring[k + 1] = d[i + 1]; }
    };
    this.port.onmessage = take;
  }
  process(_, [out]) {
    const n = out[0].length, want = 2600, have = this.w - this.r;
    if (!this.playing && have > want) this.playing = true;
    const step = (44100 / sampleRate) * (1 + Math.max(-0.004, Math.min(0.004, (have - want) / 200000)));
    for (let i = 0; i < n; i++) {
      if (this.playing && this.w - this.r > 2) {
        const f = Math.floor(this.r), t = this.r - f, a = (f % 32768) * 2, b = ((f + 1) % 32768) * 2;
        this.l = this.ring[a] * (1 - t) + this.ring[b] * t; this.rt = this.ring[a + 1] * (1 - t) + this.ring[b + 1] * t;
        this.r += step;
      } else { this.playing = false; this.l *= 0.995; this.rt *= 0.995; } // fades instead of clicking
      out[0][i] = this.l; if (out[1]) out[1][i] = this.rt;
    }
    return true;
  }
}
registerProcessor('speaker', Speaker);
