---
title: Security
description: The content security policy the player needs, and what a game can reach.
---

## Content security policy

From your own site:

```http
Content-Security-Policy: script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; img-src 'self' blob:
```

| Part | Why |
| --- | --- |
| `script-src 'wasm-unsafe-eval'` | the emulator is WebAssembly |
| `worker-src` | each game runs in a worker |
| `connect-src` | fetches the emulator, and your games. Add the address of other servers they come from |
| `img-src blob:` | the pictures of saved moments |

The player has no inline styles or scripts.

From a CDN, add its address to `script-src`, `worker-src` and `connect-src`, and `blob:` to `worker-src`. A browser starts no worker from another server, so the player makes a small one that loads it.

The [element in a frame](../element/) needs only `script-src` and `frame-src` with `https://jasmplayer.devfunsho.me`.

## What a game can do

A game runs inside WebAssembly, in a worker. It has no access to your page, to cookies or to the network.

- **Links.** An address a game wants to open is not opened. The visitor sees its name, and you get the event [`link`](../events/#link).
- **Files.** With `allow: ['files']` a game may keep files of its own, in the visitor's browser. It never sees the visitor's disk.
- **Camera.** With `allow: ['camera']` a game may ask for the camera. The browser asks the visitor.

Both are off by default.

## Files from visitors

With `drop` a visitor opens a file of their own. It is not uploaded, and it runs with the same limits.
