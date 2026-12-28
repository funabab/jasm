---
title: Events
description: What the player tells you, and when.
---

```js
player.on('state', (state) => console.log(state));
```

In [React](../react/#events) and [Svelte](../svelte/#events) they are called `onState`, in [Vue](../vue/#events) `@state`, in Angular they have [names of their own](../angular/#outputs), and the [element](../element/#events) says `jasm-state`.

## `state`

The state changed. Comes with one of these:

| State | What it means |
| --- | --- |
| `empty` | there is no game yet |
| `ready` | the game waits for Play |
| `loading` | the game and the emulator are fetched, and the game starts |
| `running` | the game plays |
| `paused` | the game is held |
| `ended` | the game ended by itself |
| `failed` | something went wrong; the event `error` says what |
| `closed` | the player was removed |

## `error`

Comes with a [`JasmError`](../errors/). The visitor was already told.

## `settings`

A setting changed, by the visitor or by you. Comes with all settings.

## `save`

The storage has taken a new save of the game. Comes with nothing.

## `moment`

A moment was saved. Comes with [the moment](../player/#savemoment).

## `link`

The game wants to open an address. Comes with it. The player never opens one by itself, so ask the visitor:

```js
player.on('link', (address) => {
  if (confirm(`Open ${address}?`)) open(address, '_blank', 'noopener');
});
```

## `fps`

Comes once a second with the number of pictures the game drew.
