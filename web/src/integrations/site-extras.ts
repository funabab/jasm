// Two small things around the pages: while developing, /design/ shows every colour, key and icon
// (design.astro; it is not part of the built site); and once the site's address is known (SITE_URL)
// robots.txt says where the sitemap is (pages/[map].xml.ts).
import fs from 'node:fs';
import type { AstroIntegration } from 'astro';

let site: string | undefined;
let base = '/';
export default (): AstroIntegration => ({
  name: 'extras',
  hooks: {
    'astro:config:setup'({ command, injectRoute }) {
      if (command === 'dev')
        injectRoute({ pattern: '/design', entrypoint: new URL('./design-system.astro', import.meta.url) });
    },
    'astro:config:done'({ config }) {
      ({ site, base } = config);
    },
    'astro:build:done'({ dir }) {
      if (site)
        fs.appendFileSync(
          new URL('robots.txt', dir),
          `Sitemap: ${new URL(base + 'sitemap.xml', site).href}
`,
        );
    },
  },
});
