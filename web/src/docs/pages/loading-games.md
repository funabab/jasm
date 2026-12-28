---
title: Loading games
description: Games from an address, a file, a visitor's disk or a function of your own.
---

## From your own site

```js
createPlayer('#game', { jar: '/games/my-game.jar' });
```

## From another website

The other server has to allow it, with a header for the JAR:

```http
Access-Control-Allow-Origin: https://your-site.example
```

Without it the browser refuses the file, and you get the error [`jar-blocked`](../errors/#jar-blocked).

## From a file

`jar` also takes a `File`, `Blob`, `ArrayBuffer` or `Uint8Array`:

```js
const [file] = document.querySelector('input[type=file]').files;
const player = createPlayer('#game', { jar: file });
```

## From the visitor's disk

With `drop` the player asks for a file. Visitors choose one or drop it on the player, and it stays in their browser.

```js
createPlayer('#game', { drop: true });
```

## With a function

When the game needs a login, or is packed in another way, load it yourself. The function is called when the visitor presses Play.

```js
createPlayer('#game', {
  jar: async ({ signal, onProgress }) => {
    onProgress?.(0);
    const answer = await fetch('/api/games/7', { credentials: 'include', signal });
    if (!answer.ok) throw new Error(`the server answered ${answer.status}`);
    return answer.arrayBuffer();
  },
});
```

`signal` ends the download when the visitor leaves the game, and `onProgress` takes a number from 0 to 1 for the bar.

## Another game in the same player

```js
await player.open('/games/other.jar', { title: 'Another Game' });
```

The game before it is closed, and its saves are written first.

## With a JAD file

Some games come with a `.jad` beside the JAR and read values from it. Pass its text:

```js
const descriptor = await (await fetch('/games/my-game.jad')).text();
createPlayer('#game', { jar: '/games/my-game.jar', descriptor });
```

## Several programs in one JAR

A visitor finds them in the settings, under Game. To choose one yourself, count from 0:

```js
createPlayer('#game', { jar: '/games/collection.jar', settings: { program: 1 } });
```
