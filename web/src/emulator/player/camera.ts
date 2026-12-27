import { errorName } from '../../shared/errors.ts';
import type { HostReply, HostRequest } from '../messages.ts';

type Purpose = 'viewfinder' | 'photo';

const STATUS_FAILED = -1;
const STATUS_ABSENT = -2;
const STATUS_DENIED = -3;

const REQUEST_START = 30;
const REQUEST_FRAME = 31;
const REQUEST_PHOTO = 32;
const REQUEST_STOP = 33;

const DEFAULT_PHOTO_BOX = { width: 640, height: 480 };
const MAX_PHOTO_SIDE = 4096;
const JPEG_QUALITY = 0.9;

export function hasCamera(): Promise<boolean> {
  const devices = globalThis.navigator?.mediaDevices;
  if (!devices?.getUserMedia || !devices.enumerateDevices) return Promise.resolve(false);
  return devices.enumerateDevices().then(
    (list) => list.some((device) => device.kind === 'videoinput'),
    () => false,
  );
}

function statusOfOpenError(e: unknown): number {
  const name = errorName(e);
  if (name === 'NotAllowedError' || name === 'SecurityError') return STATUS_DENIED;
  return name === 'NotFoundError' ? STATUS_ABSENT : STATUS_FAILED;
}

function swapRedAndBlue(pixels: Uint8ClampedArray) {
  for (let i = 0; i < pixels.length; i += 4) {
    const red = pixels[i] ?? 0;
    pixels[i] = pixels[i + 2] ?? 0;
    pixels[i + 2] = red;
  }
}

function photoFormat(encoding: string, video: HTMLVideoElement) {
  const wanted = new URLSearchParams(encoding);
  const { videoWidth, videoHeight } = video;
  const scale = Math.min(1, DEFAULT_PHOTO_BOX.width / videoWidth, DEFAULT_PHOTO_BOX.height / videoHeight);
  const side = (name: string, own: number) =>
    Math.min(Number(wanted.get(name)) || Math.round(own * scale), MAX_PHOTO_SIDE);
  return {
    width: side('width', videoWidth),
    height: side('height', videoHeight),
    mimeType: /jpe?g/i.test(wanted.get('encoding') ?? '') ? 'image/jpeg' : 'image/png',
  };
}

export class Camera {
  private stream: MediaStream | null = null;
  private opening: Promise<HTMLVideoElement> | null = null;
  private readonly waitingForFrame = new Set<() => void>();
  private readonly canvases: Partial<Record<Purpose, HTMLCanvasElement>> = {};

  async serve({ what, a, b, name }: HostRequest): Promise<HostReply> {
    if (what === REQUEST_STOP) {
      this.close();
      return [0];
    }
    let video: HTMLVideoElement;
    try {
      video = await this.open();
    } catch (e) {
      return [statusOfOpenError(e)];
    }
    switch (what) {
      case REQUEST_START:
        return [0, new Uint8Array(new Uint32Array([video.videoWidth, video.videoHeight]).buffer)];
      case REQUEST_FRAME:
        return this.captureFrame(video, a, b);
      case REQUEST_PHOTO:
        return this.takePhoto(video, name);
      default:
        return [STATUS_FAILED];
    }
  }

  close(): void {
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = this.opening = null;
    for (const resolve of this.waitingForFrame) resolve();
    this.waitingForFrame.clear();
  }

  private open(): Promise<HTMLVideoElement> {
    this.opening ??= this.startVideo().catch((e: unknown) => {
      this.close();
      throw e;
    });
    return this.opening;
  }

  private async startVideo() {
    this.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = this.stream;
    await video.play();
    if (!video.videoWidth)
      await new Promise((resolve) => video.addEventListener('loadedmetadata', resolve, { once: true }));
    return video;
  }

  private async captureFrame(video: HTMLVideoElement, width: number, height: number): Promise<HostReply> {
    await this.nextFrame(video);
    if (!this.stream || width < 1 || height < 1) return [STATUS_FAILED];
    const { context } = this.drawCropped(video, width, height, 'viewfinder');
    const pixels = context?.getImageData(0, 0, width, height).data;
    if (!pixels) return [STATUS_FAILED];
    swapRedAndBlue(pixels);
    return [0, new Uint8Array(pixels.buffer)];
  }

  private async takePhoto(video: HTMLVideoElement, encoding: string): Promise<HostReply> {
    const { width, height, mimeType } = photoFormat(encoding, video);
    const { canvas } = this.drawCropped(video, width, height, 'photo');
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mimeType, JPEG_QUALITY));
    return blob ? [0, new Uint8Array(await blob.arrayBuffer())] : [STATUS_FAILED];
  }

  private nextFrame(video: HTMLVideoElement): Promise<void> {
    return new Promise((resolve) => {
      this.waitingForFrame.add(resolve);
      const onFrame = () => {
        this.waitingForFrame.delete(resolve);
        resolve();
      };
      if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(onFrame);
      else requestAnimationFrame(onFrame);
    });
  }

  private drawCropped(video: HTMLVideoElement, width: number, height: number, purpose: Purpose) {
    const canvas = (this.canvases[purpose] ??= document.createElement('canvas'));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const scale = Math.max(width / video.videoWidth, height / video.videoHeight);
    const sourceWidth = width / scale;
    const sourceHeight = height / scale;
    const sourceX = (video.videoWidth - sourceWidth) / 2;
    const sourceY = (video.videoHeight - sourceHeight) / 2;
    const context = canvas.getContext('2d', { willReadFrequently: purpose === 'viewfinder' });
    context?.drawImage(video, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, width, height);
    return { canvas, context };
  }
}
