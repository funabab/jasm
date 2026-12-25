// Two small things around the pages: while developing, /design/ shows every colour, key and icon
// (design.astro; it is not part of the built site); and once the site's address is known (SITE_URL)
// the built site gets a sitemap.
import fs from 'node:fs';

let site, base;
export default () => ({
  name: 'extras',
  hooks: {
    'astro:config:setup'({ command, injectRoute }) { if (command === 'dev') injectRoute({ pattern: '/design', entrypoint: new URL('./design.astro', import.meta.url) }); },
    'astro:config:done'({ config }) { ({ site, base } = config); },
    'astro:build:done'({ dir, pages }) {
      if (!site) return;
      const all = pages.map((p) => p.pathname).filter((p) => p !== '404/' && p !== '404'), at = (p) => new URL(base + p, site).href;
      fs.writeFileSync(new URL('sitemap.xml', dir), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${all.map((p) => `  <url><loc>${at(p)}</loc></url>\n`).join('')}</urlset>\n`);
      fs.appendFileSync(new URL('robots.txt', dir), `Sitemap: ${at('sitemap.xml')}\n`);
    },
  },
});
