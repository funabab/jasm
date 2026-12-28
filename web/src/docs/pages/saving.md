---
title: Saving
description: Nothing is kept until you say where. In the browser, or on your own server.
---

Two things can be kept:

- **The game's own save**, as it was on the phone: levels, scores, options.
- **Moments.** The visitor presses a button, and later goes on from exactly there.

With a storage the player also keeps what the visitor changed in the settings.

## In the visitor's browser

```js
import { browserStorage, createPlayer } from 'jasm-player';

createPlayer('#game', {
  jar: '/games/my-game.jar',
  storage: browserStorage(),
});
```

`browserStorage()` uses IndexedDB. Browsers may empty it when the disk is full, and Safari does so after seven days without a visit.

## On your server

A storage is four functions. Values are bytes, and you never have to look inside.

```js
const addressOf = (key) => `/api/saves/${encodeURIComponent(key)}`;

const storage = {
  async load(key) {
    const answer = await fetch(addressOf(key));
    if (answer.status === 404) return null;
    if (!answer.ok) throw new Error(`the server answered ${answer.status}`);
    return new Uint8Array(await answer.arrayBuffer());
  },
  async save(key, bytes) {
    const answer = await fetch(addressOf(key), { method: 'PUT', body: bytes });
    if (!answer.ok) throw new Error(`the server answered ${answer.status}`);
  },
  async remove(key) {
    await fetch(addressOf(key), { method: 'DELETE' });
  },
  async list(prefix) {
    const answer = await fetch(`/api/saves?prefix=${encodeURIComponent(prefix)}`);
    return answer.json();
  },
};

createPlayer('#game', { jar: '/games/my-game.jar', storage });
```

Your server knows from the login whose saves they are. [Storage](../storage/) describes each function and the names of the keys.

> **Throw when something fails.** The player then tells the visitor that nothing is kept, and you get the event `error`. The game goes on.

## Which game a save belongs to

Without `gameId` it is a number made from the JAR. A new version of the game has another number and begins without its saves. When you put out new versions, name the game yourself:

```js
createPlayer('#game', { jar: '/games/my-game-1.2.jar', gameId: 'my-game', storage });
```

## Moments from your own buttons

```js
const moment = await player.saveMoment();

for (const { id, when, picture, isOutdated } of await player.moments()) {
  console.log(id, when, picture, isOutdated);
}

await player.openMoment(moment.id);
await player.removeMoment(moment.id);
```

A moment opens only in the version of the emulator that saved it. After an update older ones have `isOutdated`. The game's own save is not affected.

## How much it is

A game's save is a few KB. A moment is a few hundred KB, in large games a few MB.
