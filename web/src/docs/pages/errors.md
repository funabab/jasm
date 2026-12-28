---
title: Errors
description: Every code of a JasmError, why it comes and what to do.
---

```js
import { JasmError } from 'jasm-player';

try {
  await player.play();
} catch (error) {
  if (error instanceof JasmError) console.log(error.code, error.message);
}
```

`message` is for you, and the visitor has already seen a shorter sentence. The same error comes with the event [`error`](../events/#error), also when the visitor pressed Play. `cause` has the error behind it, if there is one.

## The game's file

### `jar-missing`

The server answered with an error, such as 404.

### `jar-blocked`

The browser may not read the file. The other server has to send [`Access-Control-Allow-Origin`](../loading-games/#from-another-website).

### `jar-damaged`

The file is not a phone game, or a part of it is missing.

### `offline`

There is no connection.

## The player's files

### `files-missing`

The worker or the emulator was not found, or a policy refused it. The message says what your [bundler](../installation/#bundlers) needs.

### `browser-too-old`

The browser has no WebAssembly SIMD. The player needs Chrome 105, Safari 16.4 or Firefox 114.

## While playing

### `game-error`

The game stopped with an error of its own.

### `emulator-crash`

The emulator failed. Please [report it](https://github.com/funabab/jasm/issues).

### `not-responding`

The game stopped answering.

## Saves

### `storage-failed`

One of the functions of your [storage](../storage/) failed. The game goes on.

### `moment-outdated`

Another version of the emulator saved the moment.

## Your code

### `not-running`

The method needs a running game.

### `wrong-use`

A key, a setting or an address that does not exist, or no game to play.
