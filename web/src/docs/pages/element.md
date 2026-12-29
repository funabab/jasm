---
title: The element
description: The <jasm-player> element for plain HTML, in the page or in a frame.
---

```html
<jasm-player jar="/games/my-game.jar" game-title="My Game" saves></jasm-player>
```

It needs one script, and which one decides where the player runs.

## In your page or in a frame

<div class="tabs">

```html tab="In the page"
<script src="https://cdn.jsdelivr.net/npm/jasm-player@0.1.1"></script>
```

```html tab="In a frame"
<script src="https://jasmplayer.devfunsho.me/embed/v1/embed.js"></script>
```

```js tab="With npm"
import 'jasm-player/element';
```

</div>

In a frame the player is apart from the styles, scripts and content security policy of your page. Tag, attributes, methods and events stay the same.

| | In the page | In a frame |
| --- | --- | --- |
| Look | any rule of your page | takes colour, font and colour scheme of the element. More comes from the file in `stylesheet` |
| Game | from any website that allows it | from your own website |
| Saves | on your website | on your website |
| New versions | when you change the version | corrections come by themselves |

## Attributes

| Attribute | Option |
| --- | --- |
| `jar`, `poster`, `descriptor`, `language` | the [option](../options/) of that name |
| `game-title`, `game-id` | `title`, `gameId` |
| `autoplay`, `drop` | on when they are there |
| `controls="off"` | leaves the toolbar out |
| `layout` | `flow` or `fill` |
| `allow` | `files`, `camera` or both with a space between. Not in a frame |
| `saves` | keeps saves in the visitor's browser |
| `stylesheet` | the address of a CSS file for the player. Only in a frame |
| `upscaler`, `volume`, `muted`, `keypad`, `turn`, `screen` | the [setting](../settings/) of that name |

An attribute that changes changes the player.

## Methods

Each returns a promise.

```js
const element = document.querySelector('jasm-player');

await element.play();
await element.changeSettings({ volume: 0.5 });
```

| Method | What it does |
| --- | --- |
| `open(jar, { title })` | opens another game, from an address or a file |
| `play()`, `pause()`, `restart()` | as [in the player](../player/#playing) |
| `changeSettings(settings)` | changes settings as if the visitor had |
| `press(key, ms)`, `hold(key)`, `release(key)` | presses keys of the phone |
| `screenshot()` | the picture as a PNG `Blob` |

## Properties

`storage` takes a [storage](../storage/) of your own in place of `saves`. In the page there are two more: `options`, for [options](../options/) that have no attribute, and `player`, the whole [player](../player/).

## Events

The [events](../events/) have `jasm-` before their name, and their value is in `detail`:

```js
element.addEventListener('jasm-state', ({ detail }) => console.log(detail));
```
