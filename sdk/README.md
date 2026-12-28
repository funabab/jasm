# jasm-player

Plays Java phone games (J2ME) on your website. You give it a JAR file. It brings the emulator, the screen, the phone's keys, sound, controllers and saves, with versions for React, Vue, Svelte and Angular.

**[Documentation](https://jasm.devfunsho.me/docs/)** · [Quick start](https://jasm.devfunsho.me/docs/quick-start/) · [Options](https://jasm.devfunsho.me/docs/options/) · [Styling](https://jasm.devfunsho.me/docs/styling/)

```sh
npm install jasm-player
```

```js
import { createPlayer } from 'jasm-player';

createPlayer('#game', { jar: '/games/my-game.jar', title: 'My Game' });
```

The game waits for a press on Play. Until then the page has loaded 43 KB of script. The emulator, about 0.5 MB packed, comes with the first game.

## In a framework

```jsx
import { JasmPlayer } from 'jasm-player/react';

<JasmPlayer jar="/games/my-game.jar" title="My Game" />;
```

[React](https://jasm.devfunsho.me/docs/react/), [Vue](https://jasm.devfunsho.me/docs/vue/), [Svelte](https://jasm.devfunsho.me/docs/svelte/) and [Angular](https://jasm.devfunsho.me/docs/angular/) each have a page. Vite 5 to 7 and Angular need [one more line](https://jasm.devfunsho.me/docs/installation/#bundlers).

## Without npm

```html
<script src="https://cdn.jsdelivr.net/npm/jasm-player@0.1.0"></script>
<jasm-player jar="/games/my-game.jar" game-title="My Game" saves></jasm-player>
```

Or [as an iframe](https://jasm.devfunsho.me/docs/iframe/), with no script at all.

## From the terminal

```sh
npx jasm-player game.jar
```

opens the game in a window of its own, on macOS, Windows and Linux.

## Before you use it

- It contains no games. You need the right to put a game on your site.
- Nothing is kept until you say [where](https://jasm.devfunsho.me/docs/saving/).
- It needs Chrome 105, Safari 16.4 or Firefox 114, or later.

## Licence

Apache 2.0. `NOTICE` and `licenses.txt` name the work of others that is in it.
