// A JAR of the visitor's own, dropped anywhere on the page. A sign beside the main key says that
// this can be done; pressed, it opens the list of files, which is the way on a phone. While a file is held over the window the first screen is about nothing else: its words
// change, the greys go down and the sun rises as the place to let go. Then the player opens and
// plays it. The file goes from disk to this browser's store and nowhere else.
import { dissolve } from '../shared/dither.ts';
import { reducedMotion } from '../shared/media-queries.ts';
import { $, $$, getElementOf } from '../shared/dom.ts';
import type { Scene } from './hero-scene.ts';

export function start(hero: HTMLElement, scene: Scene): void {
  const words = $('.words', hero);
  const held = $('.held-words', hero);
  const frame = $('.frame', hero);
  const big = $('.held-big', held);
  const small = $('small', held);
  const sign = $('.sign', hero);
  const pick = getElementOf(HTMLInputElement, '#jar', hero);
  const say = $$('span', sign);
  const usual = say.map((el) => el.textContent);
  // The large words: a text and the span after it. Below them the small ones.
  const lines = [big.firstChild, big.lastElementChild, small];
  const first = lines.map((el) => el?.textContent ?? '');
  const write = (...text: string[]) =>
    lines.forEach((el, i) => {
      if (el) el.textContent = text[i] ?? '';
    });
  for (const el of [frame, held]) {
    el.style.visibility = 'hidden';
    el.classList.remove('off');
  } // from here on dissolve() does it
  let on = false;
  let busy = false;
  let over = 0;
  let from: number | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let gone: ReturnType<typeof setTimeout> | undefined;

  function show(yes: boolean) {
    if (yes === on) return;
    on = yes;
    hero.classList.toggle('holding', on);
    scene.hold(on);
    note();
    dissolve(frame, on, 280);
    const [out, come] = on ? [words, held] : [held, words];
    void dissolve(out, false, 210).then(() => (on === yes ? dissolve(come, true, 280) : undefined));
    // Held over a lower part of the page, the file brings the first screen; taken away again, the page goes back.
    if (on) {
      from = scrollY;
      scrollTo({ top: 0, behavior: 'instant' });
    } else if (from !== null) {
      scrollTo({ top: from, behavior: 'instant' });
      from = null;
    }
  }
  /** What went wrong, in the sign's own place; they come back by themselves. */
  function note(text?: string) {
    clearTimeout(timer);
    sign.classList.toggle('bad', !!text);
    say.forEach((el, i) => {
      el.textContent = text ?? usual[i] ?? '';
    });
    if (text) timer = setTimeout(() => note(), 5000);
  }
  async function take(files: File[], at?: DragEvent) {
    if (busy) return;
    const jars = files.filter((f) => /\.jar$/i.test(f.name));
    const [jar] = jars;
    if (!jar) {
      from = null;
      show(false);
      note('That is not a .jar file');
      return;
    }
    busy = true;
    show(true);
    write('Opening ', jars.length === 1 ? jar.name : `${jars.length} games`, '');
    if (at) scene.press(at);
    try {
      const { give } = await import('../player/file-handover.ts');
      await Promise.all([
        give(files.filter((f) => /\.ja[rd]$/i.test(f.name))),
        new Promise((ok) => setTimeout(ok, reducedMotion.matches ? 0 : 700)),
      ]);
      location.href = 'play/';
    } catch {
      reset();
      note('This browser has no room for it');
    }
  }
  function reset() {
    busy = false;
    over = 0;
    from = null;
    show(false);
    write(...first);
  }

  /** What is held over the page, if it is files. */
  const files = (e: DragEvent) => (e.dataTransfer?.types.includes('Files') ? e.dataTransfer : null);
  const here = () => {
    if (!document.querySelector('.zen')) show(true);
  }; // not over a game that is being played
  // `dragleave` comes for every element that is left, so the ones entered are counted. Should the
  // count go wrong, `dragover` puts it right: it comes several times a second while the file is here.
  // After a page has stood still this may run before the events that waited, so it gives them a moment.
  const left = () => {
    gone = setTimeout(() => {
      if (!busy) {
        over = 0;
        show(false);
      }
    }, 250);
  };
  addEventListener('dragenter', (e) => {
    if (files(e) && !busy) {
      over++;
      here();
    }
  });
  addEventListener('dragleave', (e) => {
    if (files(e) && !busy && --over <= 0) {
      over = 0;
      show(false);
    }
  });
  addEventListener('dragover', (e) => {
    const data = files(e);
    if (!data) return;
    e.preventDefault();
    data.dropEffect = 'copy';
    clearTimeout(gone);
    gone = setTimeout(left, 1000);
    if (busy) return;
    over ||= 1;
    here();
    if (on) scene.point({ pointerType: 'mouse', clientX: e.clientX, clientY: e.clientY });
  });
  addEventListener('drop', (e) => {
    const data = files(e);
    if (!data) return;
    e.preventDefault();
    over = 0;
    clearTimeout(gone);
    void take([...data.files], e);
  });
  sign.addEventListener('click', () => pick.click());
  pick.addEventListener('change', () => {
    const all = [...(pick.files ?? [])];
    pick.value = '';
    if (all.length) void take(all);
  });
  // Back from the player, the page may stand as it was left.
  addEventListener('pageshow', (e) => {
    if (e.persisted) reset();
  });
}
