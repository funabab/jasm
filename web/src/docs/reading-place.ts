import { $$ } from '../shared/dom.ts';

const READING_LINE_PX = 140;

export function followReadingPlace(): void {
  const links = $$('.here a').filter((link) => link instanceof HTMLAnchorElement);
  const headings = links.flatMap((link) => document.getElementById(decodeURIComponent(link.hash.slice(1))) ?? []);
  let shown = -1;
  const update = () => {
    const isAtEnd = scrollY > 0 && scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
    const passed = headings.findLastIndex((heading) => heading.getBoundingClientRect().top < READING_LINE_PX);
    const current = isAtEnd ? headings.length - 1 : passed;
    if (current === shown) return;
    links[shown]?.removeAttribute('aria-current');
    shown = current;
    const link = links[current];
    link?.setAttribute('aria-current', 'location');
    link?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  };
  if (!links.length) return;
  addEventListener('scroll', update, { passive: true });
  update();
}
