import fs from 'node:fs';
import type { AstroIntegration } from 'astro';

export default (): AstroIntegration => {
  let sitemapUrl: string | undefined;
  return {
    name: 'extras',
    hooks: {
      'astro:config:setup'({ command, injectRoute }) {
        if (command === 'dev')
          injectRoute({ pattern: '/design', entrypoint: new URL('./design-system.astro', import.meta.url) });
      },
      'astro:config:done'({ config }) {
        if (config.site) sitemapUrl = new URL(config.base + 'sitemap.xml', config.site).href;
      },
      'astro:build:done'({ dir }) {
        if (sitemapUrl) fs.appendFileSync(new URL('robots.txt', dir), `Sitemap: ${sitemapUrl}\n`);
      },
    },
  };
};
