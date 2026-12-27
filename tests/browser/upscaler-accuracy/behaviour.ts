import { openGamePicture } from '../../../web/src/emulator/picture/game-picture.ts';
import type { GamePicture } from '../../../web/src/emulator/picture/game-picture.ts';
import type { UpscalerId } from '../../../web/src/emulator/picture/upscaler-options.ts';
import { drawnPixels, openPicture, pause, phoneScreenFrame, show, until } from './opened-picture.ts';
import type { OpenedPicture } from './opened-picture.ts';
import { loseContext, mustHave } from './shader-chain.ts';

type Result = [whatHolds: string, holds: boolean];

const WIDTH = 480;
const HEIGHT = 640;
const SLOW_DRAWING_MS = 40;
const SECOND_REST_MS = 240_000;
const frame = phoneScreenFrame();

function drawSlowlyWith(upscaler: UpscalerId, picture: OpenedPicture): void {
  const { gl } = picture;
  const getSyncParameter: (sync: WebGLSync, name: number) => unknown = gl.getSyncParameter.bind(gl);
  const askedSince = new WeakMap<WebGLSync, number>();
  gl.getSyncParameter = (sync: WebGLSync, name: number) => {
    const since = askedSince.get(sync) ?? performance.now();
    askedSince.set(sync, since);
    const isStillDrawing = picture.upscaler === upscaler && performance.now() - since < SLOW_DRAWING_MS;
    return isStillDrawing ? gl.UNSIGNALED : getSyncParameter(sync, name);
  };
}

async function playUntil(picture: OpenedPicture, condition: () => boolean, patienceMs = 6000): Promise<boolean> {
  const end = performance.now() + patienceMs;
  while (performance.now() < end) {
    show(picture, frame);
    if (condition()) return true;
    await pause(16);
  }
  return false;
}

async function checkSlowUpscaler(): Promise<Result[]> {
  const changes: string[] = [];
  const picture = openPicture(new OffscreenCanvas(WIDTH, HEIGHT), 'artcnn', (upscaler, reason) =>
    changes.push(`${upscaler} ${reason}`),
  );
  drawSlowlyWith('artcnn', picture);
  const givesWay = await playUntil(picture, () => picture.upscaler === 'scalefx' && changes.at(-1) === 'scalefx slow');
  const comesBackAtOnce = await playUntil(picture, () => picture.upscaler === 'artcnn', 500);
  mustHave(picture.tooSlow.artcnn, 'what was too slow').until = 0;
  const isTriedAgain = await playUntil(picture, () => picture.upscaler === 'artcnn');
  const givesWayAgain = await playUntil(picture, () => picture.upscaler === 'scalefx');
  const rest = picture.tooSlow.artcnn?.restMs;
  picture.close();
  return [
    ['an upscaler that is too slow gives way to a lighter one', givesWay && changes.includes('artcnn ')],
    ['and stays away', !comesBackAtOnce],
    ['it is tried again after a rest', isTriedAgain],
    ['and rests longer if it is still too slow', givesWayAgain && rest === SECOND_REST_MS],
  ];
}

async function checkReset(picture: OpenedPicture): Promise<Result> {
  const before = drawnPixels(picture).join();
  const extension = loseContext(picture.gl);
  await until(() => picture.isContextLost);
  show(picture, frame);
  extension.restoreContext();
  const isBack = await until(() => !picture.isContextLost && picture.upscaler === 'xbr');
  return ['the picture comes back after the graphics card was reset', isBack && drawnPixels(picture).join() === before];
}

async function checkHalves(picture: OpenedPicture): Promise<Result> {
  const width = 720;
  const drawnWith = async (upscaler: UpscalerId, originalShare: number) => {
    picture.setOptions({ upscaler, originalShare });
    await until(() => picture.upscaler === upscaler);
    return drawnPixels(picture);
  };
  picture.resize(width, 960);
  const upscaled = await drawnWith('xbr', 0);
  const original = await drawnWith('pixels', 0);
  const both = await drawnWith('xbr', 0.5);
  const isRight = both.every((value, i) => {
    const isLeftOfLine = (i >> 2) % width < width / 2;
    return value === (isLeftOfLine ? original : upscaled)[i];
  });
  return ["a comparison has the game's own pixels left of the line, and the upscaler's right of it", isRight];
}

async function checkChanges(): Promise<Result[]> {
  const picture = openPicture(new OffscreenCanvas(WIDTH, HEIGHT), 'scalefx');
  show(picture, frame);
  await until(() => picture.upscaler === 'scalefx');
  picture.setOptions({ upscaler: 'xbr' });
  const isDrawn = await until(() => picture.upscaler === 'xbr');
  const texturesOfXbr = 'game,a';
  const results: Result[] = [
    ['another upscaler is drawn without a new frame', isDrawn],
    ['and the textures of the one before are gone', Object.keys(picture.textures).join() === texturesOfXbr],
    await checkReset(picture),
    await checkHalves(picture),
  ];
  picture.showFrame(frame.bgra.subarray(0, 128 * 128 * 4), 128, 128);
  results.push([
    'a game may change the size of its screen',
    picture.textures.game?.width === 128 && picture.gl.getError() === 0,
  ]);
  picture.close();
  return results;
}

function openWithout(
  missing: 'float textures' | 'WebGL 2',
  upscaler: UpscalerId,
): { picture: GamePicture; changes: string[]; gl: WebGL2RenderingContext | null } {
  const canvas = new OffscreenCanvas(WIDTH, HEIGHT);
  const changes: string[] = [];
  let gl: WebGL2RenderingContext | null = null;
  const getContext = canvas.getContext.bind(canvas);
  Object.assign(canvas, {
    getContext(kind: OffscreenRenderingContextId, options?: object) {
      if (kind === 'webgl2' && missing === 'WebGL 2') return null;
      const context = getContext(kind, options);
      if (!(context instanceof WebGL2RenderingContext)) return context;
      const getExtension: (name: string) => unknown = context.getExtension.bind(context);
      Object.assign(context, { getExtension: (name: string) => (/float/.test(name) ? null : getExtension(name)) });
      gl = context;
      return context;
    },
  });
  const picture = openGamePicture(canvas, upscaler, (used, reason) => changes.push(`${used} ${reason}`));
  show(picture, frame);
  return { picture, changes, gl };
}

async function checkPoorBrowsers(): Promise<Result[]> {
  const withoutFloats = openWithout('float textures', 'artcnn');
  const usesScaleFx = await until(() => withoutFloats.changes.at(-1) === 'scalefx cannot');
  const error = withoutFloats.gl?.getError();
  withoutFloats.picture.close();
  const withoutWebGl = openWithout('WebGL 2', 'scalefx');
  return [
    ['without float textures ScaleFX stands in for the network', usesScaleFx && error === 0],
    ['without WebGL 2 the picture is smooth, and it says so', withoutWebGl.changes.at(-1) === 'crisp cannot'],
  ];
}

export async function checkBehaviour(): Promise<Result[]> {
  return [...(await checkSlowUpscaler()), ...(await checkChanges()), ...(await checkPoorBrowsers())];
}
