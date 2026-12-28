---
title: Introduction
description: Run Java phone games (J2ME) on your own website. You give the player a JAR file, and it brings the screen, the phone's keys, sound, controllers and saves.
---

<div class="live" data-live="plain"></div>

This is the player itself, with our demo game Red Route. It takes the font and the text colour of the page it is on, and [CSS](styling/) changes the rest.

## Choose a way

| You want | Use |
| --- | --- |
| A player in an app or a website with npm | [the package](quick-start/), with versions for [React](react/), [Vue](vue/), [Svelte](svelte/) and [Angular](angular/) |
| A player on a page without a build step | [the script](installation/#without-npm) from a CDN |
| One tag in your HTML | [the element](element/) `<jasm-player>` |
| A place where you can only paste HTML | [the iframe](iframe/) |
| To try a JAR on your computer | [the command](command-line/) `npx jasm-player game.jar` |

They are the same player. Settings and events have the same names in all of them.

## What it does

- Plays games for MIDP 2.0 and many of the extras phone makers added: Nokia, Siemens, Motorola and Samsung.
- Plays 3D games made with M3G or Mascot Capsule.
- Finds out which screen size a game was made for.
- Takes a keyboard, touch and game controllers, and visitors can change every key.
- Keeps the game's own saves and moments a visitor saves, [where you say](saving/).
- Runs [several players](controls/#several-players) on one page.

## What it does not do

- It contains no games. You bring them, and you need the right to put them on your site.
- Games cannot reach the internet, so online play and high score lists on a server do not work.
- Nothing is kept until you ask for it.

## Browsers

Chrome and Edge 105, Safari 16.4 and Firefox 114, or later, on computers and phones.
