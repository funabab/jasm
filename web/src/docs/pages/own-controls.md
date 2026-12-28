---
title: Your own controls
description: Leave our toolbar out and build buttons of your own.
---

`controls: false` leaves the toolbar out. Everything it does is a method of the [player](../player/).

<div class="live" data-live="own"></div>

```html
<div id="game"></div>
<button id="play">Play</button>
<button id="sound">Sound</button>
<p id="state"></p>
```

```js
import { createPlayer } from 'jasm-player';

const player = createPlayer('#game', { jar: '/games/my-game.jar', controls: false });
const play = document.querySelector('#play');
const sound = document.querySelector('#sound');

play.onclick = () => (player.state === 'running' ? player.pause() : player.play());
sound.onclick = () => player.changeSettings({ muted: !player.settings.muted });

player.on('state', (state) => {
  play.textContent = state === 'running' ? 'Pause' : 'Play';
  document.querySelector('#state').textContent = state;
});
```

## Pressing keys

`press` presses a key and lets go. `hold` and `release` are for buttons that are held down:

```js
await player.press('fire');

left.onpointerdown = () => player.hold('left');
left.onpointerup = () => player.release('left');
```

A script that plays by itself is made of these too: presses, and `screenshot()` to look at the result.

## Full screen

Browsers go to full screen only inside a click or a key press:

```js
button.onclick = () => player.enterFullScreen();
```

Where a page cannot have full screen, as on iPhones, the player covers the page instead.
