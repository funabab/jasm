---
title: The iframe
description: A player with nothing but HTML, for pages where you cannot add a script.
---

```html
<iframe
  src="https://jasmplayer.devfunsho.me/embed/v1/?jar=/games/my-game.jar&game-title=My+Game"
  allow="autoplay; fullscreen; gamepad; screen-wake-lock"
  title="My Game"
  style="width: 300px; height: 460px; border: 0"
></iframe>
```

The game comes from the website the iframe is on, and the player from ours.

## Let the frame read your game

Your server has to send this header with the JAR:

```http
Access-Control-Allow-Origin: https://jasmplayer.devfunsho.me
```

The frame plays no game of another website and follows no redirects. This way nobody can use it to pass on files that a website did not offer.

> **No access to the headers?** Use [`<jasm-player>` in a frame](../element/#in-your-page-or-in-a-frame). It needs a script, and no header.

## Visitors bring their game

Without `jar` the frame asks for a file. It stays in the visitor's browser.

```html
<iframe
  src="https://jasmplayer.devfunsho.me/embed/v1/"
  allow="autoplay; fullscreen; gamepad; screen-wake-lock"
  title="Play a phone game"
  style="width: 300px; height: 460px; border: 0"
></iframe>
```

## What the address takes

| Name | Value |
| --- | --- |
| `jar` | the path of the game on your website |
| `game-title` | its name |
| `poster` | the path of a picture to show before it starts |
| `autoplay`, `muted` | on when they are there |
| `controls` | `off` leaves the toolbar out |
| `theme` | `light`, `dark` or `auto` |
| `accent` | a colour, such as `crimson` or `%23b8544e` |
| `radius` | round corners, 0 to 40 |
| `upscaler`, `volume`, `keypad`, `turn`, `screen` | the [setting](../settings/) of that name |
| `descriptor`, `game-id`, `language` | the [option](../options/) of that name |

## What `allow` is for

| Right | Without it |
| --- | --- |
| `autoplay` | no sound until the visitor has pressed something in the frame |
| `fullscreen` | no button for it |
| `gamepad` | controllers do nothing |
| `screen-wake-lock` | a phone may go dark during a game |

## It keeps nothing

When the page is closed, the progress is gone. For saves use [`<jasm-player saves>`](../element/).
