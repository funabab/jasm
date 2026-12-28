import { h } from '../../../web/src/shared/elements.ts';
import type { Child } from '../../../web/src/shared/elements.ts';
import { TEXT_FOR_VISITORS } from './errors.ts';
import type { JasmError } from './jasm-error.ts';
import { createIcon } from './icons.ts';

type Cover = HTMLElement;
type Look = 'over-picture' | 'plain' | 'drop';

const CANNOT_BE_REPEATED = new Set(['jar-damaged', 'browser-too-old', 'wrong-use']);
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\]|.*\.localhost|.*\.test)$/;
const JAR_TYPES = '.jar,application/java-archive,application/x-java-archive';

let websiteAround: string | null = null;

export function nameWebsiteAround(hostname: string): void {
  websiteAround = hostname;
}

export const isBeingDeveloped = (): boolean => LOCAL_HOST.test(websiteAround ?? location.hostname);

function fill(cover: Cover, look: Look, ...content: Child[]) {
  cover.hidden = false;
  cover.dataset.look = look;
  cover.replaceChildren(h('div.jasm-message', null, content));
}

export function hideCover(cover: Cover): void {
  cover.hidden = true;
  cover.replaceChildren();
}

export function setPoster(cover: Cover, poster: string): void {
  cover.style.backgroundImage = poster ? `url(${JSON.stringify(poster)})` : '';
  cover.toggleAttribute('data-poster', !!poster);
}

const bigButton = (label: Child, onclick: () => unknown) => h('button', { type: 'button', onclick }, label);

export function offerPlay(cover: Cover, play: () => unknown): void {
  fill(cover, 'over-picture', bigButton([createIcon('play'), 'Play'], play));
}

export function showLoading(cover: Cover, share: number | null): void {
  const shown = cover.querySelector<HTMLProgressElement>('progress');
  if (shown && !cover.hidden) {
    if (share !== null) shown.value = share;
    else shown.removeAttribute('value');
    return;
  }
  fill(
    cover,
    'over-picture',
    h('p', null, 'Loading'),
    h('progress', { 'aria-label': 'Loading', value: share, max: 1 }),
  );
}

export function showEnded(cover: Cover, startAgain: () => unknown): void {
  fill(cover, 'over-picture', h('p', null, 'The game has ended.'), bigButton('Start again', startAgain));
}

export function showFailure(
  cover: Cover,
  error: JasmError,
  { retry, chooseFile, showsReason }: { retry(): unknown; chooseFile: (() => unknown) | null; showsReason: boolean },
): void {
  const stoppedWhilePlaying = ['game-error', 'emulator-crash', 'not-responding'].includes(error.code);
  const canRetry = !CANNOT_BE_REPEATED.has(error.code);
  fill(
    cover,
    stoppedWhilePlaying ? 'over-picture' : 'plain',
    h('p', null, TEXT_FOR_VISITORS[error.code]),
    showsReason && h('code', null, error.message),
    canRetry && bigButton(stoppedWhilePlaying ? 'Start again' : 'Try again', retry),
    chooseFile && bigButton('Choose another game', chooseFile),
  );
}

export function offerFileChoice(cover: Cover, open: (file: File) => unknown): void {
  const picker = h('input', { type: 'file', accept: JAR_TYPES, hidden: true, tabIndex: -1 });
  picker.addEventListener('change', () => {
    const file = picker.files?.[0];
    if (file) open(file);
  });
  fill(
    cover,
    'drop',
    createIcon('file'),
    h('p.jasm-drop-text', null, 'Drop a phone game here'),
    bigButton('Choose a JAR file', () => picker.click()),
    h('p.jasm-hint', null, 'The file stays in your browser. JASM has not checked it.'),
    picker,
  );
}

export function acceptDroppedFiles(root: HTMLElement, mayDrop: () => boolean, open: (file: File) => unknown): void {
  const mark = (isOver: boolean) => {
    if (root.classList.contains('jasm-over') === isOver) return;
    root.classList.toggle('jasm-over', isOver);
    const text = root.querySelector('.jasm-drop-text');
    if (text) text.textContent = isOver ? 'Let go to play' : 'Drop a phone game here';
  };
  const hasFile = (e: DragEvent) => mayDrop() && !!e.dataTransfer?.types.includes('Files');
  for (const type of ['dragenter', 'dragover'] as const)
    root.addEventListener(type, (e) => {
      if (!hasFile(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      mark(true);
    });
  root.addEventListener('dragleave', (e) => {
    const isStillInside = e.relatedTarget instanceof Node && root.contains(e.relatedTarget);
    if (!isStillInside) mark(false);
  });
  root.addEventListener('drop', (e) => {
    mark(false);
    if (!hasFile(e)) return;
    e.preventDefault();
    const file = e.dataTransfer?.files[0];
    if (file) open(file);
  });
}
