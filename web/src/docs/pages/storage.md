---
title: Storage
description: The four functions behind saves, and the names they are called with.
---

```ts
interface JasmStorage {
  load(key: string): Promise<Uint8Array | null | undefined>;
  save(key: string, value: Uint8Array): Promise<unknown>;
  remove(key: string): Promise<unknown>;
  list(prefix: string): Promise<string[]>;
}
```

[Saving](../saving/) has a whole example with a server.

## `browserStorage(options)`

The one that comes with the package. It keeps everything in the visitor's browser. `name` is the name of the database, by default `'jasm-player'`. Choose another when two parts of your site should not share saves:

```js
const storage = browserStorage({ name: 'my-arcade' });
```

## `load(key)`

Returns the bytes, or `null` when there are none. Throw when you could not find out. The player then plays without saving, so that it never writes over a save it could not read.

## `save(key, value)`

Keeps the bytes. The promise is done when they are safe. The player saves one value at a time for each key, and skips those that are older than the newest.

## `remove(key)`

Removes the value. There may be none.

## `list(prefix)`

All keys that begin with `prefix`.

## Keys

| Key | What |
| --- | --- |
| `settings` | what the visitor chose for all games, JSON |
| `GAME/settings` | the same for one game |
| `GAME/screen` | the screen size that was found |
| `GAME/save` | the game's own save |
| `GAME/moments/TIME/note` | when and how a moment was saved |
| `GAME/moments/TIME/picture` | its picture |
| `GAME/moments/TIME/memory` | the moment itself |

`GAME` is the option [`gameId`](../options/#gameid), or the number made from the JAR. The names stay the same in later versions, so you may use them to move or count saves.
