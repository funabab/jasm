<img src="web/public/icon.svg" width="64" height="64" alt="">

# Bloody JASM

Plays J2ME games in a browser tab. A port of [J2ME-Loader](https://github.com/nikita36078/J2ME-Loader) to [Blood](https://blood-lang.org/), compiled to WebAssembly for the web and to a C library for native apps.

The emulator is under 1 MB. The site is static and holds no games: its library lists 13,745 of them in the Internet Archive, which the visitor's browser fetches, and it plays files of one's own. Visitors read the name as JASM.

## Run it

```sh
npm --prefix web ci                  # once: Astro, which builds the site (Node 24 or later)
npm --prefix web run build           # the site, into web/dist/
node tools/website/serve.ts 8080     # then open http://localhost:8080/
```

This needs no Blood. The emulator is not in the repository but in [its releases](docs/development.md#releases-of-the-emulator), and the build fetches it. `npm --prefix web run dev` shows the site while it is being changed.

Browsers need WebAssembly SIMD and OffscreenCanvas: Safari 16.4, Chrome 91, Firefox 105.

## Build the emulator

| What | Command | Result |
| --- | --- | --- |
| Browser | `sh tools/emulator/build-wasm.sh` | `web/bin/jasm.wasm` |
| macOS player | `sh native/mac.sh` | `.blood/jasm-mac GAME.jar [240x320] [GAME.jad]` |
| Command line | `blood build jasm.cli.main -o .blood/jasm` | plays a JAR without a window, for tests |

Written for Blood 0.0.23. The browser build also needs `wasm-ld` (`brew install lld@21`); Binaryen's `wasm-opt` makes it a seventh smaller. [docs/development.md](docs/development.md#building) has the details.

## Put it online

Build the site with its address and upload `web/dist/` to any host with HTTPS:

```sh
SITE_URL=https://example.org npm --prefix web run build
```

The host has to send the headers of `web/public/_headers` and compress what it sends. [docs/website.md](docs/website.md#publishing) says why, and how the workflow puts the site on GitHub Pages.

## Check a change

```sh
npm install                      # once: the tools, and the check before every commit
npm run format                   # lays out the code
node tools/verify.ts quick       # seconds: layout, lint, types, unit tests
node tools/verify.ts full        # minutes: builds the site and plays it in Chrome; before pushing
```

[AGENTS.md](AGENTS.md) has the rules for changing things, for people and for agents.

## Where things are

| Folder | What |
| --- | --- |
| `core/` | the emulator, in Blood; `core/api/` declares the Java classes |
| `wasm/` | the 26 functions a host calls |
| `web/src/emulator/` | the browser host: workers, picture, sound, storage, downloads, translator |
| `web/src/` | the site: landing page, library, game view |
| `web/catalog/` | the list of games |
| `native/`, `cli/` | the macOS player and the command line |
| `demo/` | the source of Red Route, a game of our own |
| `tests/` | unit tests, emulator tests, browser tests, and games made for testing |
| `tools/` | building, checking, measuring, releasing, and making the list of games |
| `docs/` | [what to know before changing any of it](docs/README.md) |

## What works and what does not

Most of the phone's Java works: MIDP 2.0, sound, 3D (M3G and Mascot Capsule Micro3D), files, the camera, and the classes of Nokia, Siemens and others. Of 1,654 games in a test collection 1,648 reach play. Games can be saved at any moment, turned, enlarged with eight upscalers, and played by keyboard, touch or controller, also without a connection.

What does not work:

- online play in the browser: no server a game names lets a web page read it; the macOS player has HTTP and sockets
- Bluetooth outside the test host, datagrams
- wideband AMR and iMelody; SMAF tunes play with General MIDI instruments, not the ones a file describes for Yamaha's chip
- an Android app: Android phones use the web version

[docs/parity.md](docs/parity.md) has the whole list, next to J2ME-Loader. [docs/benchmarks.md](docs/benchmarks.md) compares speed, start and compatibility with it and with four emulators for the browser.

Nobody can make the site load a JAR from an address, neither by typing one nor with a link. [docs/website.md](docs/website.md#where-games-come-from-and-what-is-refused) says how that is held.

## Licence

Apache License 2.0, as J2ME-Loader: see [LICENSE](LICENSE). [NOTICE](NOTICE) credits J2ME-Loader and lists the parts that come from elsewhere, with their licences.
