---
title: Options
description: Everything createPlayer and the components take.
---

```js
createPlayer(target, options);
```

`target` is an element or a selector. All options may be left out. In React, Vue, Svelte and Angular they are props, and `player.update(options)` changes them later.

## The game

### `jar`

`string | URL | File | Blob | ArrayBuffer | Uint8Array | function`

The game. [Loading games](../loading-games/) has an example of each. Without it the player waits for `player.open(jar)`, or for the visitor with `drop`.

### `title`

`string`, by default the name in the JAR

The name of the game, for screen readers and messages.

### `gameId`

`string`, by default a number made from the JAR

The name saves are kept under. Set it when you put out [new versions](../saving/#which-game-a-save-belongs-to) of a game.

### `descriptor`

`string`

The text of the `.jad` file, for games that need one.

### `language`

`string`, by default the browser's

The language the game is told, such as `'fr-FR'`. Many games choose their texts by it.

## Starting

### `autoplay`

`boolean`, by default `false`

Starts the game at once. There is no sound before the visitor pressed something.

### `poster`

`string`

The address of a picture to show before the game starts.

### `drop`

`boolean`, by default `false`

Visitors may choose or drop a JAR of their own.

## The player

### `controls`

`boolean`, by default `true`

`false` leaves the toolbar out, for [controls of your own](../own-controls/).

### `layout`

`'flow' | 'fill'`, by default `'flow'`

`'flow'` takes the width it gets and the height it needs. `'fill'` fills an element that has a height.

### `settings`

`Partial<PlayerSettings>`

Where a visitor begins. What they change wins from then on. [Settings](../settings/) lists them.

### `styles`

`boolean`, by default `true`

`false` leaves the player's styles out.

## Saves and rights

### `storage`

`JasmStorage`

Where saves go: `browserStorage()` or [one of your own](../storage/). Without it nothing is kept, and the buttons for it are not there.

### `allow`

`('files' | 'camera')[]`, by default `[]`

What a game may ask for: files of its own in the visitor's browser, and the camera.
