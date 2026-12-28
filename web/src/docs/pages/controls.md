---
title: Controls
description: Keyboard, touch and game controllers, and how visitors change them.
---

Visitors play with whatever they have. Every key can be changed in the settings, under Controls.

## Keyboard

The player listens while it has the focus, so your page keeps its own keys. A click on the picture gives it the focus, and so does Play.

| Phone | Keyboard |
| --- | --- |
| Arrows | arrow keys, or W A S D |
| OK (fire) | Enter or Space |
| Left soft key | Q or F1 |
| Right soft key | E, F2 or Backspace |
| 0 to 9 | 0 to 9. On a number pad, 7 8 9 are the phone's 1 2 3 |
| `*` and `#` | `-` and `=` |

P pauses, M turns the sound off, F is full screen, B saves a moment and T switches between game keys and letters.

## Touch

On a touch screen the phone's keys stand under the picture. `keypad: 'on'` shows them everywhere, `'off'` nowhere.

```js
createPlayer('#game', { jar: '/games/my-game.jar', settings: { keypad: 'off' } });
```

In full screen on a phone held sideways, the arrows are on one side and the digits on the other.

## Controllers

Any controller the browser knows works, and the whole player can be used with it: Play, settings and typing a name too. In a frame the page has to allow it with `allow="gamepad"`; `<jasm-player>` does that by itself.

## Your own keys

`keyboard` takes the [code](https://developer.mozilla.org/en-US/docs/Web/API/KeyboardEvent/code) of a key, `controller` the number of a button. They replace the whole list, so begin with the one that is there:

```js
player.changeSettings({
  keyboard: { ...player.settings.keyboard, KeyZ: 'fire' },
});
```

## Typing

When a game asks for a name, visitors type it with their keyboard, with the keyboard of their phone, or with letters on the screen when they hold a controller.

## Several players

Each has its own settings, sound and keys. The keyboard goes to the player with the focus, and a controller to the one that was used last.
