---
title: Vue
description: The JasmPlayer component for Vue 3.4 and later, with Nuxt.
---

```vue
<script setup>
import { JasmPlayer } from 'jasm-player/vue';
</script>

<template>
  <JasmPlayer jar="/games/my-game.jar" title="My Game" @state="(state) => console.log(state)" />
</template>
```

Needs Vue 3.4 or later.

## Props

Every [option](../options/) is a prop. Names with two words are written as usual in templates, `game-id`. A prop without a value counts as `true`: `<JasmPlayer autoplay />`.

## Events

`@ready`, `@state`, `@error`, `@settings`, `@moment`, `@save`, `@link` and `@fps`. `@ready` comes once, with the [player](../player/); [Events](../events/) says when the others come.

## Methods

```vue
<script setup>
import { shallowRef } from 'vue';
import { JasmPlayer } from 'jasm-player/vue';

const player = shallowRef();
</script>

<template>
  <JasmPlayer jar="/games/my-game.jar" @ready="(ready) => (player = ready)" />
  <button @click="player?.restart()">Start over</button>
</template>
```

Use `shallowRef`, not `ref`: the player should not be made reactive.

## Saves

```vue
<script setup>
import { browserStorage } from 'jasm-player';
import { JasmPlayer } from 'jasm-player/vue';

const storage = browserStorage();
</script>

<template>
  <JasmPlayer jar="/games/my-game.jar" :storage="storage" />
</template>
```

## Nuxt

It works without a plugin and without `<ClientOnly>`. The page is drawn on the server, and the player appears in the browser.
