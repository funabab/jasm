---
title: Installation
description: npm, a CDN or your own server, and the line two bundlers need.
---

## With npm

```sh
npm install jasm-player
```

The package brings its types. It has one import for each framework:

| Import | What |
| --- | --- |
| `jasm-player` | `createPlayer`, `browserStorage`, `setFilesFolder`, `defineElement`, `JasmError` |
| `jasm-player/react` | the component for [React](../react/) |
| `jasm-player/vue` | the component for [Vue](../vue/) |
| `jasm-player/svelte` | the component for [Svelte](../svelte/) |
| `jasm-player/angular` | the component for [Angular](../angular/) |
| `jasm-player/element` | defines the element [`<jasm-player>`](../element/) |
| `jasm-player/player.css` | the player's styles as a file, for [a look of your own](../styling/#without-our-styles) |

## Bundlers

The player has a worker, a sound file and the emulator beside its script. webpack 5, Next, Nuxt, SvelteKit and Vite 8 find them by themselves. Two need help.

### Vite 5, 6 and 7

Their development server must not bundle the package beforehand:

```js
export default defineConfig({
  optimizeDeps: { exclude: ['jasm-player'] },
});
```

### Angular

Its build does not copy files that a package brings. Name them in `angular.json`, under `assets`:

```json
{ "glob": "*", "input": "node_modules/jasm-player/dist/files", "output": "/jasm" }
```

and tell the player where they are, before the first one:

```ts
import { setFilesFolder } from 'jasm-player';

setFilesFolder('/jasm/');
```

### Any other

Copy `node_modules/jasm-player/dist/files` to a folder your site serves and call `setFilesFolder` with its address, as above.

## Without npm

```html
<div id="game"></div>
<script src="https://cdn.jsdelivr.net/npm/jasm-player@0.1.1"></script>
<script>
  JASM.createPlayer('#game', { jar: '/games/my-game.jar' });
</script>
```

The script adds one global name, `JASM`, with everything that `jasm-player` exports, and defines `<jasm-player>`. unpkg.com works too.

> **Name an exact version**, as above. Without one, a new version reaches your visitors before you have seen it.

## From your own server

Copy the folder `dist` of the package to your site and load `jasm.js` from it. It finds its other files beside itself.

## Drawing on a server

Importing the package on a server does nothing and fails at nothing. In Next, Nuxt and SvelteKit the page comes with an empty element, and the player appears in it in the browser.
