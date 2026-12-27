// The camera for a game, through getUserMedia: the host's side of the camera asks in
// core/port.blood. It runs in the page, since a worker has no camera.
const FAILED = -1;
const ABSENT = -2;
const DENIED = -3;
const ON = 30;
const SEE = 31;
const SHOT = 32;
const OFF = 33;

/** Whether this machine has a camera, as far as a browser tells before it has asked its user. */
export function hasCamera() {
  const m = globalThis.navigator?.mediaDevices;
  if (!m?.getUserMedia || !m.enumerateDevices) return Promise.resolve(false);
  return m.enumerateDevices().then(
    (l) => l.some((d) => d.kind === 'videoinput'),
    () => false,
  );
}

export class Camera {
  constructor() {
    this.waiting = new Set();
  }
  /** Turns the camera on, which is when the browser asks its user. A promise of the video. */
  open() {
    return (this.opening ??= (async () => {
      const stream = (this.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      }));
      const v = document.createElement('video');
      v.muted = true;
      v.playsInline = true;
      v.srcObject = stream;
      await v.play();
      if (!v.videoWidth) await new Promise((ok) => v.addEventListener('loadedmetadata', ok, { once: true }));
      return v;
    })().catch((e) => {
      this.close();
      throw e;
    }));
  }
  close() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = this.opening = null;
    for (const ok of this.waiting) ok();
    this.waiting.clear();
  }
  /** Waits for a picture newer than the last, which paces a viewfinder at the camera's own rate. */
  fresh(v) {
    return new Promise((ok) => {
      this.waiting.add(ok);
      const go = () => {
        this.waiting.delete(ok);
        ok();
      };
      if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(go);
      else requestAnimationFrame(go);
    });
  }
  /** What the camera sees as `w` by `h` pixels, cut to fill that shape. */
  draw(v, w, h, which) {
    const c = (this[which] ??= document.createElement('canvas'));
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    const k = Math.max(w / v.videoWidth, h / v.videoHeight);
    const sw = w / k;
    const sh = h / k;
    c.getContext('2d', { willReadFrequently: which === 'view' }).drawImage(
      v,
      (v.videoWidth - sw) / 2,
      (v.videoHeight - sh) / 2,
      sw,
      sh,
      0,
      0,
      w,
      h,
    );
    return c;
  }
  /** Answers one ask as `[status, bytes]`. */
  async serve({ what, a, b, name }) {
    if (what === OFF) {
      this.close();
      return [0];
    }
    let v;
    try {
      v = await this.open();
    } catch (e) {
      return [
        e?.name === 'NotAllowedError' || e?.name === 'SecurityError'
          ? DENIED
          : e?.name === 'NotFoundError'
            ? ABSENT
            : FAILED,
      ];
    }
    if (what === ON) return [0, new Uint8Array(new Uint32Array([v.videoWidth, v.videoHeight]).buffer)];
    if (what === SEE) {
      await this.fresh(v);
      if (!this.stream || a < 1 || b < 1) return [FAILED];
      // The screen's order of colours: blue first.
      const px = this.draw(v, a, b, 'view').getContext('2d').getImageData(0, 0, a, b).data;
      for (let i = 0; i < px.length; i += 4) {
        const r = px[i];
        px[i] = px[i + 2];
        px[i + 2] = r;
      }
      return [0, new Uint8Array(px.buffer)];
    }
    if (what !== SHOT) return [FAILED];
    // `encoding=jpeg&width=160&height=120`. A game that names no size gets one a phone of its day
    // would have given: the camera's own, brought down to fit 640 by 480.
    const want = Object.fromEntries(name.split('&').map((p) => p.split('=')));
    const fit = Math.min(1, 640 / v.videoWidth, 480 / v.videoHeight);
    const w = Math.min(+want.width || Math.round(v.videoWidth * fit), 4096);
    const h = Math.min(+want.height || Math.round(v.videoHeight * fit), 4096);
    const blob = await new Promise((ok) =>
      this.draw(v, w, h, 'photo').toBlob(ok, /jpe?g/i.test(want.encoding ?? '') ? 'image/jpeg' : 'image/png', 0.9),
    );
    return blob ? [0, new Uint8Array(await blob.arrayBuffer())] : [FAILED];
  }
}
