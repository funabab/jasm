import { startNavigation } from '../landing/navigation/navigation.ts';
import { startPhoneMenu } from '../landing/navigation/phone-menu.ts';
import { setScrollFade } from '../landing/section-dither.ts';
import { $, $$, findElement } from '../shared/dom.ts';
import { loadPatiently } from '../shared/late-scripts.ts';
import { fetchSiteFile } from '../shared/site-files.ts';
import { startCodeBoxes } from './code-boxes.ts';
import { copyFrom } from './copy.ts';
import { followReadingPlace } from './reading-place.ts';
import { startSearch } from './search.ts';

function startCopyingPage(link: HTMLElement): void {
  if (!(link instanceof HTMLAnchorElement) || !navigator.clipboard) return;
  link.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    void copyFrom(link, async () => (await fetchSiteFile(link.href)).text());
  });
}

function startLivePlayers(): void {
  const observer = new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting || !(target instanceof HTMLElement)) continue;
        observer.unobserve(target);
        void loadPatiently(() => import('./live-player.ts')).then(
          ({ startLivePlayer }) => startLivePlayer(target),
          (e: unknown) => console.warn('The player did not load:', e),
        );
      }
    },
    { rootMargin: '300px 0px' },
  );
  for (const place of $$('.live')) observer.observe(place);
}

document.documentElement.classList.add('js');
startPhoneMenu();
setScrollFade();
startNavigation($('.bar'));
startCodeBoxes();
startSearch($('.bar-open'));
startLivePlayers();
followReadingPlace();
startCopyingPage($('[data-copy-page]'));
const currentPage = findElement('.side [aria-current]');
if (currentPage && currentPage.offsetTop > innerHeight / 2) $('.side').scrollTop = currentPage.offsetTop / 2;
