---
title: Quick start
description: Install jasm-player and have a phone game running on your page in three steps.
---

## 1. Install the package

<div class="tabs">

```sh tab="npm"
npm install jasm-player
```

```sh tab="pnpm"
pnpm add jasm-player
```

```sh tab="Yarn"
yarn add jasm-player
```

```sh tab="Bun"
bun add jasm-player
```

</div>

No npm? [Load it as a script](../installation/#without-npm) instead.

## 2. Put a game on your site

Copy the JAR to the folder your site serves files from, for example `public/games/my-game.jar`. It should open as a download at `/games/my-game.jar`.

> **Rights.** Phone games belong to their makers, also the old ones. Use your own, or ones you have permission for.

## 3. Add the player

<div class="tabs">

```js tab="JavaScript"
import { createPlayer } from 'jasm-player';

createPlayer('#game', {
  jar: '/games/my-game.jar',
  title: 'My Game',
});
```

```jsx tab="React"
import { JasmPlayer } from 'jasm-player/react';

export function Game() {
  return <JasmPlayer jar="/games/my-game.jar" title="My Game" />;
}
```

```vue tab="Vue"
<script setup>
import { JasmPlayer } from 'jasm-player/vue';
</script>

<template>
  <JasmPlayer jar="/games/my-game.jar" title="My Game" />
</template>
```

```svelte tab="Svelte"
<script>
  import { JasmPlayer } from 'jasm-player/svelte';
</script>

<JasmPlayer jar="/games/my-game.jar" title="My Game" />
```

```ts tab="Angular"
import { Component } from '@angular/core';
import { JasmPlayer } from 'jasm-player/angular';

@Component({
  selector: 'app-game',
  imports: [JasmPlayer],
  template: `<jasm-player jar="/games/my-game.jar" title="My Game" />`,
})
export class Game {}
```

</div>

The player is as wide as the element it is in and as high as it needs to be. In plain JavaScript that is the element `#game`; give it a width:

```html
<div id="game" style="max-width: 320px"></div>
```

The page shows a Play button. The emulator is fetched when somebody presses it.

## Next

- Let visitors come back to their game: [Saving](../saving/)
- Make it look like your site: [Styling](../styling/)
- Everything you can set: [Options](../options/)
- It does not start: [Troubleshooting](../troubleshooting/)
