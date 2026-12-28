---
title: Svelte
description: The JasmPlayer component for Svelte 5, with SvelteKit.
---

```svelte
<script>
  import { JasmPlayer } from 'jasm-player/svelte';
</script>

<JasmPlayer
  jar="/games/my-game.jar"
  title="My Game"
  onState={(state) => console.log(state)}
/>
```

Needs Svelte 5 or later.

## Props

Every [option](../options/) is a prop. `class` and `style` go to the element around the player.

## Events

They are props too: `onReady`, `onState`, `onError`, `onSettings`, `onMoment`, `onSave`, `onLink` and `onFps`. `onReady` comes once, with the [player](../player/); [Events](../events/) says when the others come.

## Methods

```svelte
<script>
  import { JasmPlayer } from 'jasm-player/svelte';

  let player;
</script>

<JasmPlayer jar="/games/my-game.jar" onReady={(ready) => (player = ready)} />
<button onclick={() => player?.restart()}>Start over</button>
```

## Saves

```svelte
<script>
  import { browserStorage } from 'jasm-player';
  import { JasmPlayer } from 'jasm-player/svelte';

  const storage = browserStorage();
</script>

<JasmPlayer jar="/games/my-game.jar" {storage} />
```

## SvelteKit

The page is drawn on the server, and the player appears in the browser. With Vite 5, 6 or 7 the development server needs [one line](../installation/#vite-5-6-and-7).
