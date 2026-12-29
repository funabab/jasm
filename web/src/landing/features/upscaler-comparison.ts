import type { openGamePicture } from '../../emulator/picture/game-picture.ts';
import {
  DEFAULT_UPSCALER,
  UPSCALER_OPTIONS,
  findUpscaler,
  toUpscalerId,
} from '../../emulator/picture/upscaler-options.ts';
import type { UpscalerId, UpscalerInfo } from '../../emulator/picture/upscaler-options.ts';
import { getContext2d } from '../../shared/canvas.ts';
import { createChooser, createDivider } from '../../shared/comparison.ts';
import { $, $$, getElementOf } from '../../shared/dom.ts';
import { loadPatiently } from '../../shared/late-scripts.ts';
import { copyBgraAsRgba } from '../../shared/pixels.ts';

const PICTURE_WIDTH = 240;
const PICTURE_HEIGHT = 160;
const PICTURE_ASPECT = PICTURE_WIDTH / PICTURE_HEIGHT;
const MAX_SCALE = 10.5;
const LOAD_DISTANCE = '600px';
const FIRST_ZOOM = 2;
const FIRST_CENTRE = { x: 0.38, y: 0.64 };
const KEY_STEPS: Record<string, readonly [x: number, y: number]> = {
  ArrowLeft: [-0.05, 0],
  ArrowRight: [0.05, 0],
  ArrowUp: [0, -0.07],
  ArrowDown: [0, 0.07],
};

const clamp = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value));
const toDevicePixels = (px: number) => Math.round(px * devicePixelRatio) / devicePixelRatio;
const infoOf = (id: UpscalerId): UpscalerInfo => findUpscaler(id) ?? UPSCALER_OPTIONS[0];
const describe = ({ short, by }: UpscalerInfo) => (by ? `${short} By ${by}.` : short);

async function readPictureAsBgra(picture: HTMLImageElement): Promise<Uint8Array<ArrayBuffer>> {
  await picture.decode();
  const { naturalWidth: width, naturalHeight: height } = picture;
  const context = getContext2d(Object.assign(document.createElement('canvas'), { width, height }));
  context.drawImage(picture, 0, 0);
  const pixels = new Uint8Array(context.getImageData(0, 0, width, height).data.buffer);
  const swapRedAndBlue = copyBgraAsRgba;
  swapRedAndBlue(pixels, pixels, true);
  return pixels;
}

export function startUpscalerComparison(cell: HTMLElement): void {
  const view = $('.halves', cell);
  const original = getElementOf(HTMLImageElement, 'img', view);
  const upscaledSide = $('.made', view);
  const upscaled = getElementOf(HTMLCanvasElement, 'canvas', upscaledSide);
  const description = $('.look-say', cell);
  const map = $('.whole', cell);
  const mapFrame = $('i', map);
  const zoomButtons = $$('[data-zoom]', cell);
  let zoom = FIRST_ZOOM;
  let centre = FIRST_CENTRE;
  let split = 0.5;
  let chosen: UpscalerId = DEFAULT_UPSCALER;
  let upscaledPicture: ReturnType<typeof openGamePicture> | null = null;

  const shownWidth = () => Math.max(view.clientWidth, view.clientHeight * PICTURE_ASPECT) * zoom;

  function place() {
    const viewWidth = view.clientWidth;
    const viewHeight = view.clientHeight;
    const width = shownWidth();
    const height = width / PICTURE_ASPECT;
    const halfX = viewWidth / width / 2;
    const halfY = viewHeight / height / 2;
    centre = { x: clamp(centre.x, halfX, 1 - halfX), y: clamp(centre.y, halfY, 1 - halfY) };
    const left = toDevicePixels(viewWidth / 2 - centre.x * width);
    const top = toDevicePixels(viewHeight / 2 - centre.y * height);
    for (const el of [original, upscaled])
      Object.assign(el.style, {
        width: `${width}px`,
        height: `${height}px`,
        transform: `translate(${left}px, ${top}px)`,
      });
    upscaledSide.style.clipPath = `inset(0 0 0 ${split * 100}%)`;
    Object.assign(mapFrame.style, {
      left: `${(centre.x - halfX) * 100}%`,
      top: `${(centre.y - halfY) * 100}%`,
      width: `${halfX * 200}%`,
      height: `${halfY * 200}%`,
    });
  }

  function fitUpscaledPicture() {
    const scale = Math.min(MAX_SCALE, (shownWidth() * devicePixelRatio) / PICTURE_WIDTH);
    upscaledPicture?.resize(Math.round(PICTURE_WIDTH * scale), Math.round(PICTURE_HEIGHT * scale));
  }

  function moveTo(x: number, y: number) {
    centre = { x, y };
    place();
  }

  async function openUpscaledPicture() {
    const { openGamePicture: open } = await loadPatiently(() => import('../../emulator/picture/game-picture.ts'));
    const pixels = await readPictureAsBgra(original);
    upscaledPicture = open(upscaled, chosen, (used, problem) => {
      upscaled.style.imageRendering = used === 'pixels' ? 'pixelated' : 'auto';
      description.textContent = problem
        ? `${infoOf(chosen).name} does not work in this browser. This is ${infoOf(used).name}.`
        : describe(infoOf(chosen));
    });
    fitUpscaledPicture();
    upscaledPicture.showFrame(pixels, original.naturalWidth, original.naturalHeight);
  }

  function startChooser() {
    const choices = UPSCALER_OPTIONS.filter(({ id }) => id !== 'pixels');
    const chooser = createChooser({
      items: choices.map(({ id, name, by }) => [id, name, by]),
      value: chosen,
      label: 'Upscaler',
      onChange(id) {
        chosen = toUpscalerId(id);
        description.textContent = describe(infoOf(chosen));
        upscaledPicture?.setOptions({ upscaler: chosen });
      },
    });
    $('.upscalers', cell).append(chooser);
  }

  function startZooms() {
    for (const button of zoomButtons)
      button.addEventListener('click', () => {
        zoom = Number(button.dataset.zoom);
        for (const other of zoomButtons) other.setAttribute('aria-pressed', String(other === button));
        place();
        fitUpscaledPicture();
      });
  }

  function startMap() {
    const moveToPointer = ({ clientX, clientY }: PointerEvent) => {
      const box = map.getBoundingClientRect();
      moveTo((clientX - box.left) / box.width, (clientY - box.top) / box.height);
    };
    map.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      map.setPointerCapture(e.pointerId);
      moveToPointer(e);
    });
    map.addEventListener('pointermove', (e) => {
      if (map.hasPointerCapture(e.pointerId)) moveToPointer(e);
    });
    map.addEventListener('keydown', (e) => {
      const step = KEY_STEPS[e.key];
      if (!step) return;
      e.preventDefault();
      moveTo(centre.x + step[0], centre.y + step[1]);
    });
  }

  startChooser();
  createDivider(view, 'The line between the original and the upscaled picture', (position) => {
    split = position;
    place();
  });
  startZooms();
  startMap();
  new ResizeObserver(() => {
    place();
    fitUpscaledPicture();
  }).observe(view);
  place();
  new IntersectionObserver(
    ([entry], observer) => {
      if (!entry?.isIntersecting) return;
      observer.disconnect();
      openUpscaledPicture().catch((e: unknown) => console.warn('The upscalers did not load:', e));
    },
    { rootMargin: LOAD_DISTANCE },
  ).observe(view);
}
