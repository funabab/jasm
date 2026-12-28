---
title: Performance
description: What is loaded, when, and how to make the first start faster.
---

## What is loaded

| When | What | Packed |
| --- | --- | --- |
| With your page | the script | 43 KB |
| With Play | the emulator, its worker and sound | about 0.5 MB |
| With Play | your game | its size |

Browsers keep the emulator, so the next game needs only its own file.

## Find the screen size once

Games were made for one size of screen. The player finds it by asking the game, before the first start. When you know it, say so:

```js
createPlayer('#game', { jar: '/games/my-game.jar', settings: { screen: '240x320' } });
```

With a [storage](../saving/) the size is found once and then kept.

## Compress the emulator

`jasm.wasm` is 797 KB, and 396 KB with gzip. CDNs do this by themselves. On your own server switch compression on for `.wasm` and send the type `application/wasm`; then the browser prepares the emulator while it still arrives.

## Load it late

The player costs nothing while it waits for Play. When it is far down the page, you can leave its script for later too:

```js
const holder = document.querySelector('#game');

new IntersectionObserver(async ([entry], observer) => {
  if (!entry.isIntersecting) return;
  observer.disconnect();
  const { createPlayer } = await import('jasm-player');
  createPlayer(holder, { jar: '/games/my-game.jar' });
}).observe(holder);
```

## While it plays

Each game runs in a worker, so your page stays free. In a hidden tab the game stops; `runHidden: true` lets it go on. `fullProcessor: true` gives a slow game all the time it asks for, which costs battery.

The upscaler runs on the graphics chip. When a device is too slow for the chosen one, the player takes a simpler one by itself.
