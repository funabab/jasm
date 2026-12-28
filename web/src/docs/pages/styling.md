---
title: Styling
description: Change every part of the player with ordinary CSS.
---

The player takes the font and the text colour of your page. The rest is plain on purpose, and any rule with a class changes it.

<div class="live" data-live="looks"></div>

## Variables

```css
.jasm {
  --jasm-accent: crimson;
  --jasm-radius: 0;
  --jasm-key: rgb(0 0 0 / 0.1);
}
```

[CSS](../css/) lists all of them.

## Parts

Every part has a class. One class in your rule is enough; `!important` is never needed.

```css
.jasm-screen {
  border: 2px solid;
}
.jasm-bar button {
  border-radius: 50%;
}
.jasm-button-full {
  display: none;
}
```

Rules for bare elements, such as `button { … }`, do not reach the player. So the styles your page already has cannot break it.

## By state

The player has its state in `data-state`:

```css
.jasm[data-state='paused'] .jasm-picture {
  opacity: 0.5;
}
```

## Size

By default (`layout: 'flow'`) the player is as wide as its element and as high as it needs to be. With `layout: 'fill'` it fills an element that has a height:

```css
#game {
  height: 100dvh;
}
```

```js
createPlayer('#game', { jar: '/games/my-game.jar', layout: 'fill' });
```

## Tailwind

Tailwind 4 puts its classes in a cascade layer, and rules in a layer lose against the player's. Write yours outside of a layer:

```css
@import 'tailwindcss';

.jasm-screen {
  @apply rounded-none;
}
```

## In a frame

The [element in a frame](../element/) takes colour, font and colour scheme from the page around it. Give it the rest as a file:

```html
<jasm-player jar="/games/my-game.jar" stylesheet="/my-player.css"></jasm-player>
```

## Without our styles

`styles: false` leaves all of them out. Begin with a copy of `jasm-player/player.css`:

```js
import 'jasm-player/player.css';
import { createPlayer } from 'jasm-player';

createPlayer('#game', { jar: '/games/my-game.jar', styles: false });
```
