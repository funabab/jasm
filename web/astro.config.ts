import { defineConfig } from 'astro/config';
import { CONNECT } from './src/emulator/games/allowed-hosts.ts';
import offline from './src/integrations/service-worker.ts';
import extras from './src/integrations/site-extras.ts';

// The site's address, for the links that need a whole one (canonical, sitemap, the picture shown
// with a shared link): SITE_URL=https://example.org npm run build. Without it those are left out.
// It may have a folder, https://example.org/jasm; the site then works there and only there.
const site = process.env.SITE_URL ? new URL(process.env.SITE_URL.replace(/\/*$/, '/')) : undefined;

export default defineConfig({
  site: site?.origin,
  base: site?.pathname ?? '/',
  output: 'static',
  trailingSlash: 'always',
  // The styles travel with the page, so that nothing has to be asked for before the first picture.
  build: { inlineStylesheets: 'always' },
  devToolbar: { enabled: false },
  integrations: [offline(), extras()],
  security: {
    // What the browser lets the pages do. Astro adds the fingerprint of every script and style.
    // Workers and other sites' frames are dealt with in public/_headers, where the browser looks for that.
    csp: {
      directives: [
        "default-src 'none'",
        `connect-src 'self' ${CONNECT.join(' ')}`,
        "img-src 'self' blob: data:",
        "font-src 'self'",
        "worker-src 'self'",
        "manifest-src 'self'",
        "base-uri 'none'",
        "form-action 'none'",
      ],
      scriptDirective: { resources: ["'self'", "'wasm-unsafe-eval'"] },
      styleDirective: { resources: ["'self'"] },
    },
  },
  vite: {
    // Models, the emulator and small modules are files of their own, never `data:` addresses, which the policy above forbids.
    build: { assetsInlineLimit: 0, target: 'es2022' },
    worker: { format: 'es' },
  },
});
