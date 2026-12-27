import { defineConfig } from 'astro/config';
import { CSP_CONNECT_SOURCES } from './src/emulator/games/allowed-hosts.ts';
import offlineServiceWorker from './src/integrations/service-worker.ts';
import siteExtras from './src/integrations/site-extras.ts';

const withTrailingSlash = (url: string) => url.replace(/\/*$/, '/');
const siteUrl = process.env.SITE_URL ? new URL(withTrailingSlash(process.env.SITE_URL)) : undefined;

export default defineConfig({
  site: siteUrl?.origin,
  base: siteUrl?.pathname ?? '/',
  output: 'static',
  trailingSlash: 'always',
  build: { inlineStylesheets: 'always' },
  devToolbar: { enabled: false },
  integrations: [offlineServiceWorker(), siteExtras()],
  security: {
    csp: {
      directives: [
        "default-src 'none'",
        `connect-src 'self' ${CSP_CONNECT_SOURCES.join(' ')}`,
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
    build: { assetsInlineLimit: 0, target: 'es2022' },
    worker: { format: 'es' },
  },
});
