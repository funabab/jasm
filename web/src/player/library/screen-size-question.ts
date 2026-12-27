import { DEFAULT_SCREEN, formatSize, parseSize } from '../../emulator/discovery/phone-screen-sizes.ts';
import type { ScreenSizeCheck } from '../../emulator/discovery/screen-size-check.ts';
import type { ScreenSizes } from '../../emulator/messages.ts';
import type { Pair } from '../../emulator/player/rotation.ts';
import type { Bytes } from '../../shared/bytes.ts';
import { h } from '../../shared/elements.ts';
import { openForm } from '../interface/dialog.ts';
import { createScreenSizeList, formatScreenSize } from '../interface/screen-size-choice.ts';
import type { ScreenSizeList } from '../interface/screen-size-choice.ts';

interface Preview {
  size: string;
  pixels: Bytes | null;
}
interface QuestionOptions {
  title: string;
  check: ScreenSizeCheck;
  numberText?: string;
  isOneOfSeveral?: boolean;
}

const SIZES_TRIED_WHEN_UNSURE = 3;

export const mostLikelySize = ({ sizes }: ScreenSizes): string => formatSize(sizes[0] ?? DEFAULT_SCREEN);

export const sizesOrUsual = (check: ScreenSizeCheck): Promise<ScreenSizes> =>
  check.sizes.catch((e: unknown): ScreenSizes => {
    console.warn(e);
    return { certainty: 'unsure', sizes: [DEFAULT_SCREEN] };
  });

function describeSizes(certainty: ScreenSizes['certainty'], size: string, canCompare: boolean) {
  if (certainty === 'own') return `This game draws at ${formatScreenSize(size)}.`;
  if (certainty === 'any') return `This game fits itself to the screen. Its pictures suit ${formatScreenSize(size)}.`;
  const unknown = 'The game does not say which screen it was made for.';
  return canCompare ? `${unknown} Pick the picture without gaps or cut edges.` : unknown;
}

function drawPreview(pixels: Bytes, [width, height]: Pair, tallest: number) {
  const canvas = h('canvas', { width, height });
  const image = new ImageData(new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.length), width, height);
  canvas.getContext('2d')?.putImageData(image, 0, 0);
  canvas.style.setProperty('--part', String(height / tallest));
  canvas.style.aspectRatio = `${width} / ${height}`;
  return canvas;
}

class ScreenSizeQuestion {
  readonly status = h('p', { role: 'status' }, 'Finding its screen size…');
  private readonly previewRow = h('div.fit-see', { hidden: true });
  readonly body = h('div.fit', null, this.status, this.previewRow);
  chosenSize: string | null = null;
  isClosed = false;
  private readonly check: ScreenSizeCheck;
  private list: ScreenSizeList | null = null;
  private previews: Preview[] = [];
  private latestChoice = 0;

  constructor(check: ScreenSizeCheck) {
    this.check = check;
  }

  async show(numberText: string, unlock: () => void): Promise<void> {
    const found = await sizesOrUsual(this.check);
    const isUnsure = found.certainty === 'unsure';
    const triedSizes = found.sizes.slice(0, isUnsure ? SIZES_TRIED_WHEN_UNSURE : 1);
    const best = mostLikelySize(found);
    this.chosenSize = best;
    const stills = await this.check.captureStills(triedSizes);
    if (this.isClosed) return;
    const canCompare = stills.some(({ pixels }) => pixels) && triedSizes.length > 1;
    this.status.textContent = numberText + describeSizes(found.certainty, best, canCompare);
    this.previews = stills.map(({ size, pixels }, i) => ({ size: formatSize(triedSizes[i] ?? size), pixels }));
    const firstPreviews = isUnsure ? this.previews.slice(0, triedSizes.length) : [];
    this.list = createScreenSizeList({
      first: isUnsure ? [] : [[best, `${formatScreenSize(best)}, detected`]],
      value: best,
      label: 'Screen size',
      change: (size) => void this.chooseFromList(size, firstPreviews, stills[0]?.at),
    });
    this.drawPreviews();
    this.body.append(h('div.fit-size', null, h('span', null, 'Screen size'), this.list.el));
    unlock();
  }

  private async chooseFromList(size: string, firstPreviews: Preview[], at: number | undefined) {
    this.chosenSize = size;
    const choice = ++this.latestChoice;
    const sides = parseSize(size);
    if (sides && !this.previews.some((preview) => preview.size === size)) {
      this.previewRow.classList.add('busy');
      const [still] = await this.check.captureStills([sides], at);
      if (this.isClosed || choice !== this.latestChoice) return;
      this.previews = [...firstPreviews, { size, pixels: still?.pixels ?? null }];
    }
    this.previewRow.classList.remove('busy');
    if (!firstPreviews.length) this.previews = this.previews.filter((preview) => preview.size === size);
    this.drawPreviews();
  }

  private chooseByPreview(size: string) {
    this.chosenSize = size;
    this.latestChoice++;
    this.previewRow.classList.remove('busy');
    if (this.list) this.list.value = size;
    for (const button of this.previewRow.children)
      button.setAttribute('aria-pressed', String(button.getAttribute('data-s') === size));
  }

  private drawPreviews() {
    const drawn = this.previews.flatMap(({ size, pixels }) =>
      pixels ? [{ size, pixels, sides: parseSize(size) ?? DEFAULT_SCREEN }] : [],
    );
    const tallest = Math.max(1, ...drawn.map(({ sides }) => sides[1]));
    const isOnlyOne = this.previews.length === 1;
    this.previewRow.hidden = !drawn.length;
    this.previewRow.replaceChildren(
      ...drawn.map(({ size, pixels, sides }) => {
        const canvas = drawPreview(pixels, sides, tallest);
        if (!isOnlyOne) return this.createPreviewButton(size, canvas);
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', `The game at ${formatScreenSize(size)}`);
        return canvas;
      }),
    );
  }

  private createPreviewButton(size: string, canvas: HTMLCanvasElement) {
    return h(
      'button.fit-pick',
      {
        type: 'button',
        'aria-pressed': String(size === this.chosenSize),
        onclick: () => this.chooseByPreview(size),
        'data-s': size,
      },
      canvas,
      h('span', null, formatScreenSize(size)),
    );
  }
}

export function askForScreenSize({
  title,
  check,
  numberText = '',
  isOneOfSeveral = false,
}: QuestionOptions): Promise<string | null> {
  const question = new ScreenSizeQuestion(check);
  const form = openForm({
    title,
    body: question.body,
    choices: [
      [isOneOfSeveral ? 'Skip' : 'Cancel', null],
      [isOneOfSeveral ? 'Use this size' : 'Add game', () => question.chosenSize, 'lit'],
    ],
    startsLocked: true,
  });
  void form.then(() => {
    question.isClosed = true;
    check.close();
  });
  void question.show(numberText, () => form.unlock());
  return form;
}
