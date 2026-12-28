---
title: Troubleshooting
description: What to do when the player or a game does not start.
---

Visitors see a short sentence. The reason is in the browser's console, and on `localhost` it also stands below the sentence.

## The player did not load

The error is [`files-missing`](../errors/#files-missing): the worker or the emulator was not found. The console says which.

- With Vite 5, 6 or 7: [leave the package out](../installation/#vite-5-6-and-7) of the first bundling.
- With Angular: [copy the files](../installation/#angular).
- With a content security policy: [allow the worker and WebAssembly](../security/#content-security-policy).

## This game cannot be loaded

The error is [`jar-blocked`](../errors/#jar-blocked). The JAR is on another server that does not allow your site to read it. [Add the header](../loading-games/#from-another-website), or copy the game to your site.

## This file is not a phone game

Open the address of the JAR in the browser. If a page comes instead of a download, the server answered with something else, often its start page.

## No sound

Browsers play no sound before the visitor pressed something. With `autoplay` the game begins silent and is heard from the first press on. In an iframe the page has to add `allow="autoplay"`.

## The picture has the wrong size

The size was not found out. Set [`screen`](../settings/#screen), or change it in the settings under Game.

## The arrows or soft keys do nothing

The game expects the keys of one maker. Try [`phone`](../settings/#phone) with `nokia`, `siemens` or `motorola`.

## The keyboard does nothing

The player needs the focus. Click the picture, or call `play()` from a click.

## My styles do nothing

Rules in a cascade layer lose, and so do rules without a class. [Styling](../styling/) says what works.

## A game stops with an error

Not every game runs. Look for it in [JASM](https://jasm.devfunsho.me/play/), or [report it](https://github.com/funabab/jasm/issues) with its name and the message from the console.
