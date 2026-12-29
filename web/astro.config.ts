import { satteri } from '@astrojs/markdown-satteri';
import { defineConfig } from 'astro/config';
import { createBuiltParts } from '../sdk/build/built-parts.ts';
import { codeTabs } from './src/build/docs-markdown.ts';
import { CSP_CONNECT_SOURCES } from './src/emulator/games/allowed-hosts.ts';
import offlineServiceWorker from './src/integrations/service-worker.ts';
import siteExtras from './src/integrations/site-extras.ts';

const FILES_SENT_TOGETHER = [
  {
    name: 'basics',
    test: /\/web\/src\/(shared\/(bayer|canvas|dither|dom|errors|events|guards|media-queries|numbers|pixels|pointer|runner|site-files)|emulator\/storage\/[\w-]+|player\/file-handover)\.ts$/,
  },
  {
    name: 'pieces',
    test: /\/web\/src\/(shared\/(comparison|controller-drawing|elements)|emulator\/picture\/upscaler-options)\.ts$/,
  },
];

const SHARED_BY_WORKERS = [{ name: 'translator', test: /\/emulator\/machine\/translator\// }];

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
  markdown: {
    syntaxHighlight: 'prism',
    processor: satteri({ mdastPlugins: [codeTabs], features: { smartPunctuation: false } }),
  },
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
    plugins: [createBuiltParts()],
    server: { fs: { allow: ['..'] } },
    build: {
      assetsInlineLimit: 0,
      target: 'es2022',
      rolldownOptions: { output: { codeSplitting: { groups: FILES_SENT_TOGETHER } } },
    },
    worker: { format: 'es', rolldownOptions: { output: { codeSplitting: { groups: SHARED_BY_WORKERS } } } },
  },
});
