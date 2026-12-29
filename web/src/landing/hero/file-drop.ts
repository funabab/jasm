import { dissolve } from '../../shared/dither.ts';
import { $, $$, getElementOf } from '../../shared/dom.ts';
import { loadPatiently } from '../../shared/late-scripts.ts';
import { reducedMotion } from '../../shared/media-queries.ts';
import type { HeroScene } from './hero-scene.ts';

const APPEAR_MS = 280;
const DISAPPEAR_MS = 210;
const PROBLEM_SHOWN_MS = 5000;
const OPENING_SHOWN_MS = 700;
const SILENCE_BEFORE_FILE_COUNTS_AS_GONE_MS = 1000;
const GRACE_FOR_WAITING_EVENTS_MS = 250;

const isJar = ({ name }: File) => /\.jar$/i.test(name);
const isJarOrDescriptor = ({ name }: File) => /\.ja[rd]$/i.test(name);
const isPlayingGame = () => !!document.querySelector('.zen');
const draggedFiles = ({ dataTransfer }: DragEvent) => (dataTransfer?.types.includes('Files') ? dataTransfer : null);

function startSign(sign: HTMLElement): (problem?: string) => void {
  const labels = $$('span', sign).map((el) => ({ el, usualText: el.textContent }));
  let timer: ReturnType<typeof setTimeout> | undefined;
  return function showProblem(problem) {
    clearTimeout(timer);
    sign.classList.toggle('bad', !!problem);
    for (const { el, usualText } of labels) el.textContent = problem ?? usualText;
    if (problem) timer = setTimeout(() => showProblem(undefined), PROBLEM_SHOWN_MS);
  };
}

function letDissolveHide(el: HTMLElement): void {
  el.style.visibility = 'hidden';
  el.classList.remove('off');
}

export function startFileDrop(hero: HTMLElement, scene: HeroScene): void {
  const usualWords = $('.words', hero);
  const dropWords = $('.held-words', hero);
  const frame = $('.frame', hero);
  const headline = $('.held-big', dropWords);
  const lines = [headline.firstChild, headline.lastElementChild, $('small', dropWords)];
  const usualLines = lines.map((line) => line?.textContent ?? '');
  const sign = $('.sign', hero);
  const fileInput = getElementOf(HTMLInputElement, '#jar', hero);
  const showProblem = startSign(sign);
  letDissolveHide(frame);
  letDissolveHide(dropWords);

  let isInviting = false;
  let isOpening = false;
  let elementsEntered = 0;
  let scrollBefore: number | null = null;
  let goneTimer: ReturnType<typeof setTimeout> | undefined;

  const writeLines = (texts: string[]) => {
    for (const [i, line] of lines.entries()) if (line) line.textContent = texts[i] ?? '';
  };

  function bringFirstScreen() {
    scrollBefore = scrollY;
    scrollTo({ top: 0, behavior: 'instant' });
  }

  function returnToReadersPlace() {
    if (scrollBefore === null) return;
    scrollTo({ top: scrollBefore, behavior: 'instant' });
    scrollBefore = null;
  }

  function setInviting(shouldInvite: boolean) {
    if (shouldInvite === isInviting) return;
    isInviting = shouldInvite;
    hero.classList.toggle('holding', isInviting);
    scene.setFileHeld(isInviting);
    showProblem();
    dissolve(frame, isInviting, APPEAR_MS);
    const [leaving, coming] = isInviting ? [usualWords, dropWords] : [dropWords, usualWords];
    void dissolve(leaving, false, DISAPPEAR_MS).then(() =>
      isInviting === shouldInvite ? dissolve(coming, true, APPEAR_MS) : undefined,
    );
    if (isInviting) bringFirstScreen();
    else returnToReadersPlace();
  }

  function reset() {
    isOpening = false;
    elementsEntered = 0;
    scrollBefore = null;
    setInviting(false);
    writeLines(usualLines);
  }

  async function openFiles(files: File[], dropPoint?: DragEvent) {
    if (isOpening) return;
    const jars = files.filter(isJar);
    const [firstJar] = jars;
    if (!firstJar) {
      scrollBefore = null;
      setInviting(false);
      showProblem('That is not a .jar file');
      return;
    }
    isOpening = true;
    setInviting(true);
    writeLines(['Opening ', jars.length === 1 ? firstJar.name : `${jars.length} games`, '']);
    if (dropPoint) scene.sendRing(dropPoint);
    const handover = await loadPatiently(() => import('../../player/file-handover.ts')).catch(() => null);
    if (!handover) {
      reset();
      showProblem('The player did not load');
      return;
    }
    try {
      await Promise.all([
        handover.handOverFiles(files.filter(isJarOrDescriptor)),
        new Promise((resolve) => setTimeout(resolve, reducedMotion.matches ? 0 : OPENING_SHOWN_MS)),
      ]);
      location.href = 'play/';
    } catch {
      reset();
      showProblem('This browser has no room for it');
    }
  }

  const inviteUnlessPlaying = () => {
    if (!isPlayingGame()) setInviting(true);
  };
  const stopInviting = () => {
    elementsEntered = 0;
    setInviting(false);
  };
  const stopInvitingUnlessEventsFollow = () => {
    goneTimer = setTimeout(() => {
      if (!isOpening) stopInviting();
    }, GRACE_FOR_WAITING_EVENTS_MS);
  };

  addEventListener('dragenter', (e) => {
    if (!draggedFiles(e) || isOpening) return;
    elementsEntered++;
    inviteUnlessPlaying();
  });
  addEventListener('dragleave', (e) => {
    if (draggedFiles(e) && !isOpening && --elementsEntered <= 0) stopInviting();
  });
  addEventListener('dragover', (e) => {
    const dragged = draggedFiles(e);
    if (!dragged) return;
    e.preventDefault();
    dragged.dropEffect = 'copy';
    clearTimeout(goneTimer);
    goneTimer = setTimeout(stopInvitingUnlessEventsFollow, SILENCE_BEFORE_FILE_COUNTS_AS_GONE_MS);
    if (isOpening) return;
    elementsEntered ||= 1;
    inviteUnlessPlaying();
    if (isInviting) scene.followPointer({ pointerType: 'mouse', clientX: e.clientX, clientY: e.clientY });
  });
  addEventListener('drop', (e) => {
    const dropped = draggedFiles(e);
    if (!dropped) return;
    e.preventDefault();
    elementsEntered = 0;
    clearTimeout(goneTimer);
    void openFiles([...dropped.files], e);
  });
  sign.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    const files = [...(fileInput.files ?? [])];
    fileInput.value = '';
    if (files.length) void openFiles(files);
  });
  addEventListener('pageshow', (e) => {
    const isBackFromThePlayer = e.persisted;
    if (isBackFromThePlayer) reset();
  });
}
