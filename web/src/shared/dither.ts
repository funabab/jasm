import { bayerThreshold } from './bayer.ts';
import { reducedMotion } from './media-queries.ts';

type GreyRamp = readonly [string, string, string];

const STEP_MS = 70;

const MASK_TILE_DOTS = 4;
const MASK_DOT_CSS_PX = 4;
const MASK_LEVELS = 16;

const WIPE_DOT_CSS_PX = 6;
const WIPE_STEPS = 6;
const WIPE_FRONT_DOTS = 10;
const LIT_KEY_RAMP: GreyRamp = ['#c6c6c6', '#d8d8d8', '#ececec'];
const DARK_KEY_RAMP: GreyRamp = ['#484848', '#535353', '#5e5e5e'];
const RED_KEY_RAMP: GreyRamp = ['#ad4b45', '#a2433d', '#973b36'];
const RAMP_BY_FACE: Record<string, GreyRamp> = { '#b4b4b4': LIT_KEY_RAMP, '#b8544e': RED_KEY_RAMP };

let masksByLevel: string[] | undefined;
const cancelRunningDissolve = new WeakMap<Element, () => void>();

const maskDotDevicePixels = () => Math.max(1, Math.round(MASK_DOT_CSS_PX * devicePixelRatio));

function getMasksByLevel(): string[] {
  if (masksByLevel) return masksByLevel;
  const dot = maskDotDevicePixels();
  masksByLevel = Array.from({ length: MASK_LEVELS + 1 }, (_, level) => {
    const { canvas, context } = createCanvas();
    canvas.width = canvas.height = MASK_TILE_DOTS * dot;
    for (let y = 0; y < MASK_TILE_DOTS; y++)
      for (let x = 0; x < MASK_TILE_DOTS; x++)
        if (bayerThreshold(x, y) < level / MASK_LEVELS) context.fillRect(x * dot, y * dot, dot, dot);
    return `url(${canvas.toDataURL()})`;
  });
  return masksByLevel;
}

export function createCanvas(): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('there is no room for another canvas');
  return { canvas, context };
}

export function dissolve(el: Element & ElementCSSInlineStyle, isAppearing: boolean, durationMs = 480): Promise<void> {
  cancelRunningDissolve.get(el)?.();
  const finish = () => {
    el.style.removeProperty('mask');
    el.style.removeProperty('opacity');
    el.style.removeProperty('visibility');
    if (!isAppearing) el.style.visibility = 'hidden';
    cancelRunningDissolve.delete(el);
  };
  if (reducedMotion.matches || durationMs <= 0) {
    finish();
    return Promise.resolve();
  }
  const masks = getMasksByLevel();
  const tileSize = `${(MASK_TILE_DOTS * maskDotDevicePixels()) / devicePixelRatio}px`;
  const steps = Math.min(8, Math.max(3, Math.round(durationMs / STEP_MS)));
  return new Promise((resolve) => {
    let step = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    cancelRunningDissolve.set(el, () => {
      clearTimeout(timer);
      resolve();
    });
    el.style.visibility = 'visible';
    el.style.removeProperty('opacity');
    const drawStep = () => {
      const progress = step / steps;
      const level = Math.round((isAppearing ? progress : 1 - progress) * MASK_LEVELS);
      if (step++ >= steps) {
        finish();
        resolve();
        return;
      }
      el.style.mask = `${masks[level]} 0 0 / ${tileSize} ${tileSize}`;
      timer = setTimeout(drawStep, durationMs / steps);
    };
    drawStep();
  });
}

export function addHoverWipe(el: HTMLElement): void {
  const canvas = document.createElement('canvas');
  canvas.className = 'wipe';
  canvas.setAttribute('aria-hidden', 'true');
  el.prepend(canvas);
  const context = canvas.getContext('2d');
  if (!context) return;
  let step = 0;
  let targetStep = 0;
  let timer: ReturnType<typeof setTimeout> | 0 = 0;
  let originX = 0;
  let originY = 0;
  let columns = 0;
  let rows = 0;

  const draw = () => {
    const ramp = RAMP_BY_FACE[getComputedStyle(el).getPropertyValue('--face').trim()] ?? DARK_KEY_RAMP;
    context.clearRect(0, 0, columns, rows);
    el.classList.toggle('wiping', step > 0 && step < WIPE_STEPS);
    el.classList.toggle('wiped', step === WIPE_STEPS);
    if (!step) return;
    if (step === WIPE_STEPS) {
      context.fillStyle = ramp[2];
      context.fillRect(0, 0, columns, rows);
      return;
    }
    const reach = Math.max(originX, columns - originX) + WIPE_FRONT_DOTS;
    const front = (step / WIPE_STEPS) * reach;
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < columns; x++) {
        const depth = (front - Math.hypot(x - originX, y - originY)) / WIPE_FRONT_DOTS - bayerThreshold(x, y);
        if (depth > 0) {
          context.fillStyle = ramp[depth > 0.7 ? 2 : depth > 0.3 ? 1 : 0];
          context.fillRect(x, y, 1, 1);
        }
      }
  };

  function advance() {
    step += Math.sign(targetStep - step);
    draw();
    timer = step === targetStep ? 0 : setTimeout(advance, STEP_MS);
  }

  function light(isLit: boolean, pointer?: PointerEvent) {
    if (isLit === !!targetStep) return;
    const box = el.getBoundingClientRect();
    columns = Math.ceil(box.width / WIPE_DOT_CSS_PX);
    rows = Math.ceil(box.height / WIPE_DOT_CSS_PX);
    if (canvas.width !== columns || canvas.height !== rows) {
      canvas.width = columns;
      canvas.height = rows;
      canvas.style.width = `${columns * WIPE_DOT_CSS_PX}px`;
      canvas.style.height = `${rows * WIPE_DOT_CSS_PX}px`;
    }
    if (step === 0 || step === WIPE_STEPS) {
      originX = Math.floor(pointer?.clientX ? (pointer.clientX - box.left) / WIPE_DOT_CSS_PX : columns / 2);
      originY = Math.floor(pointer?.clientY ? (pointer.clientY - box.top) / WIPE_DOT_CSS_PX : rows / 2);
    }
    targetStep = isLit ? WIPE_STEPS : 0;
    if (reducedMotion.matches) {
      step = targetStep;
      draw();
    } else if (!timer) advance();
  }

  el.addEventListener('relit', draw);
  el.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && light(true, e));
  el.addEventListener('pointerleave', (e) => !el.matches(':focus-visible') && light(false, e));
  el.addEventListener('focus', () => el.matches(':focus-visible') && light(true));
  el.addEventListener('blur', () => light(false));
}
