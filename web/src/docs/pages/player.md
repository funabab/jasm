---
title: Player
description: The methods and properties of the player that createPlayer returns.
---

```js
import { createPlayer } from 'jasm-player';

const player = createPlayer('#game', { jar: '/games/my-game.jar' });
```

The components of the frameworks give you the same player when it is ready.

## Playing

### `play()`

Starts the game, or goes on after a pause. The promise is done when the first picture is there and fails with a [`JasmError`](../errors/).

### `pause()`

Holds the game and its sound.

### `restart()`

Starts the game from its beginning. Its own save stays.

### `open(jar, options)`

Opens another game. `options` may have `title`, `gameId`, `descriptor` and `poster`. With `autoplay` it starts, and the promise is done when it plays; otherwise it waits for `play()`.

### `close()`

Ends the game, writes its save and removes the player from the page. The promise is done when all is written.

## Options and settings

### `update(options)`

Changes [options](../options/). Those you leave out stay.

### `changeSettings(settings)`

Changes [settings](../settings/) as if the visitor had: they win over the option `settings`, and a storage keeps them. A value that does not exist throws `wrong-use`.

## Keys

The keys are `up`, `down`, `left`, `right`, `fire`, `softl`, `softr`, `0` to `9`, `star` and `hash`.

### `press(key, ms)`

Presses a key and lets go, after `ms` milliseconds if you name them. The promise is done then.

### `hold(key)`, `release(key)`

Holds a key down until you release it.

## Moments

They need a [`storage`](../options/#storage).

### `saveMoment()`

Saves the running game and returns the moment:

| Field | What |
| --- | --- |
| `id` | its name, for the methods below |
| `when` | a `Date` |
| `picture` | a `Blob`, or `null` |
| `isOutdated` | `true` when another version saved it, so that it cannot be opened |

### `moments()`

All moments of this game, the newest first.

### `openMoment(id)`

Goes on from a moment.

### `removeMoment(id)`

Removes one.

## Picture and screen

### `screenshot()`

The picture the game shows now, as a PNG `Blob` in the game's own size.

### `enterFullScreen()`, `leaveFullScreen()`

Call the first one inside a click or a key press.

## Listening

### `on(event, listener)`

Calls `listener` for each [event](../events/) of that name. Returns a function that ends it.

```js
const stop = player.on('state', (state) => console.log(state));
stop();
```

## Properties

All of them can only be read.

| Property | What |
| --- | --- |
| `state` | the state, see [Events](../events/#state) |
| `title` | the name of the game |
| `gameId` | the name its saves are kept under |
| `screen` | `{ width, height }` of the game, or `null` before it starts |
| `settings` | all settings as they are now |
| `element` | the player's own element, with the class `jasm` |
