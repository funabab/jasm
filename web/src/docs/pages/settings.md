---
title: Settings
description: Picture, sound, keys and speed. What a visitor can change, and where they begin.
---

```js
createPlayer('#game', {
  jar: '/games/my-game.jar',
  settings: { upscaler: 'pixels', volume: 0.5 },
});
```

These are where a visitor begins. What they change in the player wins from then on, and is kept when there is a [storage](../saving/). `player.changeSettings()` counts as a change by the visitor.

## Picture

### `upscaler`

How the small picture is drawn large. By default `'scalefx'`.

| Value | What it does |
| --- | --- |
| `scalefx` | redraws outlines at three times the size and leaves flat colour as it was |
| `xbr` | redraws edges as straight lines and curves |
| `artcnn` | a small neural network, best on shaded sprites and portraits, and the most work for a phone |
| `superxbr` | softer than `xbr`, for photographs and smooth shading |
| `omniscale` | rounds the corners of pixels |
| `crisp` | sharp squares of an even size |
| `lcd` | the stripes and the grid of a phone's screen |
| `pixels` | the pixels as they are |

### `size`

`'fill'` (default) takes all the room, `'whole'` a whole multiple of the game's pixels, `'small'` half the room.

### `turn`

`'none'` (default), `'left'` or `'right'`. Turns the picture, for games made to be played with the phone on its side.

### `screen`

`'auto'` (default) or a size such as `'240x320'`. The screen the game believes it is on. Works from the next start.

## Sound

### `volume`

0 to 1, by default 0.8.

### `muted`

`true` or `false` (default).

## Controls

### `keypad`

`'auto'` (default) shows the phone's keys on touch screens, `'on'` always, `'off'` never.

### `diagonals`

What lies between two arrows on the touch keys: `'arrows'` (default) presses both, `'numbers'` presses 1, 3, 7 or 9, `'off'` nothing.

### `keyboard`

Which key is which key of the phone: `{ KeyZ: 'fire' }`, by [`code`](https://developer.mozilla.org/en-US/docs/Web/API/KeyboardEvent/code). Replaces the whole list.

### `controller`

Which button is which: `{ b0: 'fire' }`. `b0` to `b15` are the buttons of the [standard gamepad](https://w3c.github.io/gamepad/#remapping), `l-up` and `r-left` the sticks. A button can also be `pause` or `keep`, which saves a moment. Replaces the whole list.

### `stickDeadZone`

0 to 0.95, by default 0.35. How far a stick has to move before it counts.

### `keyVibration`

0 to 100 milliseconds, by default 12. How long a phone buzzes for a touch key.

### `gameVibration`

`true` (default) or `false`. Whether the game itself may vibrate.

## Game

### `phone`

`'auto'` (default), `'nokia'`, `'siemens'`, `'motorola'` or `'old-motorola'`. Whose keys the game expects. Works from the next start.

### `speed`

0.1 to 8, by default 1.

### `frameRate`

The most pictures a second, up to 120. 0 (default) sets no limit.

### `program`

Which one, in a JAR with several, counted from 0. Works from the next start.

### `fullProcessor`

`true` lets a slow game use all the time it asks for. By default `false`.

### `runHidden`

`true` lets the game go on in a hidden tab. By default `false`.

## For one game or for all

`turn`, `screen`, `phone`, `speed`, `frameRate` and `program` are kept for each game, all others for every game on your site.
