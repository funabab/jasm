<img src="web/icon.svg" width="64" height="64" alt="">

# Bloody Jasm

Plays J2ME games in a browser tab. A port of [J2ME-Loader](https://github.com/nikita36078/J2ME-Loader) to [Blood](https://blood-lang.org/), compiled to WebAssembly for the web and to a C library for native apps.

## Run it

```sh
sh tools/wasm.sh              # builds web/bin/jasm.wasm, which is not in the repository
node tools/serve.mjs 8080     # then open http://localhost:8080/
```

Apart from that file, `web/` is a static site with no build step. Any static host will do, as long as it is served over HTTPS, which WebGPU, the File System API and offline use need.

## Build it

| What | Command | Result |
| --- | --- | --- |
| Browser | `sh tools/wasm.sh` | `web/bin/jasm.wasm` |
| macOS player | `sh native/mac.sh` | `.blood/jasm-mac GAME.jar [240x320] [GAME.jad]`; with `JASM_LOG=1` it prints what the game says |
| Command line | `blood build jasm.cli.main -o .blood/jasm` | plays a JAR without a window, for tests |
| Tests | `blood test`, `python3 tools/selftest.py` | |

Written for Blood 0.0.19. The browser build also needs `wasm-ld` (`brew install lld@21`). If Binaryen's `wasm-opt` is installed, `tools/wasm.sh` runs the module through it, which takes a tenth off its size; without it the build is the same, only larger.

Browsers need WebAssembly SIMD and OffscreenCanvas: Safari 16.4, Chrome 91, Firefox 105.

## Check a change

| What | Command |
| --- | --- |
| Unit tests | `blood test` |
| The class library, from a MIDlet run in the emulator (needs a JDK to compile it). It is played four times: with a test host that has a network, files, a camera and Bluetooth, with a host that has none, and with none in the browser build, interpreted and then with all its code translated, when `web/bin/jasm.wasm` and Node are there | `python3 tools/selftest.py` |
| A real host: files and the camera in headless Chrome | `python3 tools/selftest.py --probe .blood/probe.jar`, then `node tools/webhost.mjs .blood/probe.jar` |
| The phone's own screens (forms, lists, alerts, menus), shown by a host and drawn by the core | `python3 tools/selftest.py --screens .blood/screens.jar`, then `node tools/screens.mjs .blood/screens.jar [OUT.png]` |
| AMR and SMAF decoding, against OpenCORE and ffmpeg (`brew install opencore-amr ffmpeg`) | `python3 tools/sounds_test.py [FILE.amr FILE.mmf ...]` |
| Same pictures and sound from two builds | `python3 tools/same.py OLD NEW GAME.jar...`, and `node tools/same.mjs OLD.wasm NEW.wasm GAME.jar...` for the browser build. `node tools/same.mjs X.wasm:plain X.wasm GAME.jar...` compares interpreted with translated play |
| How many games of a folder play | `python3 tools/survey.py .blood/jasm DIR OUT.json --work 20000`, then `--report` |
| Speed, start, load and compatibility against other emulators, in Chrome on this machine or on an Android phone | [tools/rivals](tools/rivals), as [docs/benchmarks.md](docs/benchmarks.md) says |
| The keys that lead a game into play, and the moment worth a picture | `node tools/opening.mjs GAME.jar OUT.png --keys "3000:-5 ..."` lays its pictures out; `node tools/stills.mjs GAMES.json OUT.jsonl` finds the moments |
| The site: landing page, library, game view, links, files of one's own, play without a connection | `node tools/app.mjs [--shots DIR]`, with `node tools/serve.mjs 8123` running and `.blood/screens.jar` made as above |
| What games use that the class library lacks | `python3 tools/refs.py DIR...` |
| Speed of the browser build | `node tools/bench.mjs web/bin/jasm.wasm 20000 "$(cat tools/keys.txt)" GAME.jar...`, and `node tools/phone.mjs GAME.jar...` for Chrome with its CPU throttled as a rough stand-in for a phone |
| What the browser build is made of | `python3 tools/wasm_sections.py web/bin/jasm.wasm` |

What matches J2ME-Loader and what does not is in [docs/parity.md](docs/parity.md). How Jasm compares with it and with four emulators for the browser, in numbers, is in [docs/benchmarks.md](docs/benchmarks.md).

## The network, files, the camera, Bluetooth

The core does none of these itself. It asks the program around it, which answers with what its platform has: the web player keeps a game's files in the browser and shows it the camera through `getUserMedia`; the macOS player also gives it HTTP and sockets. A build carries only what its platform can do, so the browser build has no code for HTTP, sockets or Bluetooth; a game that asks for them there is told that the network is down or that Bluetooth is off, as on a phone. Forms, lists, alerts and text entry, which the phone drew for its games, are drawn by the core; a program with an interface of its own can show them itself, as the web player does in HTML. [docs/ports.md](docs/ports.md) lists every ask and says how to write a host.

## Where things are

- `core/`: the emulator. Java bytecode is translated to register code, and runs in a 64 MB block of guest memory with its own garbage collector and green threads. Only the pages a game touches are used: natively the system sees to that, and the web player opens a game in a helper worker and keeps the pages that hold something (`Machine.open` in `web/js/core.js`). The Java and MIDP classes are declared in `core/api/*.api`, which `tools/gen_api.py` turns into `core/gen_api.blood`.
- `wasm/abi.blood`: the 23 functions a host calls; five of them are only for a host that translates code. `native/mac.m` is the shortest full example of a host, and `native/ports.m` is its network, files and camera.
- `web/js/`: the browser host. One worker per game, sound in an AudioWorklet, the picture in WebGPU while the network redraws it and in WebGL for the other looks. `jit.js` translates the loops and methods a game spends its time in from register code to WebAssembly while it runs; the core points them out, and interprets everything else. Play is the same to the last pixel either way.
- `web/play/`: the games library and the game view, one page. `library.js` is the shelf, `play.js` the game view, `engine.js` what both ask of `web/js/`. `web/index.html` and `web/landing/` are the landing page. [docs/design.md](docs/design.md) has the rules they follow. Visitors read the name as JASM.
- `tools/upscaler/`: how the upscaler was trained. `pack.sh` makes a Colab notebook with every script inside it; the notebook fetches the games, plays them for pictures and trains both networks.

## Change where games come from

The site holds no games. `web/sources.json` lists the built-in sources:

```json
[
  { "id": "archive", "kind": "catalog", "name": "Internet Archive", "url": "catalog/archive.json" },
  { "id": "mine2",   "kind": "archive", "name": "Another item", "item": "java-games-collection-1" },
  { "id": "gh",      "kind": "github",  "name": "A repository", "repo": "someone/jars", "path": "games" }
]
```

Kinds are modules in `web/js/sources/`. To support another kind of place, write one with `list(source)` and `open(source, entry)` and add it to `KINDS` in `index.js`. Visitors can add their own sources on the page without any of this.

A `catalog` is a JSON file. Only `title` and `file` are needed:

```json
{ "name": "My games", "base": "https://example.org/jars/",
  "games": [{ "title": "Snake", "file": "snake.jar", "maker": "Nokia", "size": 61440, "screen": "240x320", "jad": "snake.jad" }] }
```

A game with a `.jad` file may need it: some keep settings there. In a folder, a repository or an Internet Archive item the `.jad` beside the JAR is found by its name. A `catalog` names it in `jad`, or holds what it says in `attrs`.

Every game has an address, such as `play/?game=bounce-tales`. For a source that is not built in, the address carries it: `play/?game=NAME&from=archive.org/details/ITEM`. Addresses of the first version (`play/#/play/bounce-tales`) still work.

`web/catalog/archive.json` was made by `tools/survey.py`, which plays each JAR unattended, and `tools/catalog.py`, which keeps those that reached moving pictures. `tools/known.json` has what cannot be read from a JAR, such as the one screen size a game runs on.

No pictures of the games are kept here either. `web/js/finder.js` takes them in the visitor's browser: it runs the game unseen, as fast as the device can, up to the moment `still` in the list names (`a12500` is 12.5 seconds in, by the keys called `a` in `web/js/opening.js`), and keeps the picture in IndexedDB. The clock and the portions of work are the same everywhere, so the picture is too. `tools/stills.mjs` found the moments; where it says `""` the game shows nothing worth a picture.

A game is downloaded once. `web/js/keep.js` keeps the JARs and the pictures in IndexedDB, and whoever wants a game that is on its way (a picture, the preview, play) waits for the same download. Games may take 150 MB, which holds the whole list; Settings in the library offers 50 and 500 as well. Past the limit the games unused the longest go, and one that was played counts as used a month later than it was. Files the visitor added, saves and saved moments are never removed. `node tools/keep.mjs` checks it.

`web/catalog/showcase.json` lists the well-known games the landing page picks from. Each comes with its `opening`: the keys that lead through its menus, pressed out of sight before the first picture, and those that show it off until the visitor presses one. `web/js/showcase.js` fetches, opens and falls back.

## Screens and keys

Phones had different screens, and Nokia, Siemens and Motorola sent different numbers for the arrows, fire and the soft keys. The core works both out from the JAR: the size from the manifest, the pictures and numbers in the code (`Jar.screen` in `core/zip.blood`), the keys from what `keyPressed` compares with (`core/keys.blood`). The player's Game settings change either for one game.

## Slow devices

Each millisecond on the emulated phone allows 20,000 calls and loops. When a device cannot do that in time, `web/js/worker.js` lowers the number step by step, to 2,000 at the least: the game then runs as on a slower phone, on time and with its sound whole, and does not fall behind. With Chrome slowed four times, JBall went from 18% of real time and 9 pictures a second to 100% and 37; at six times, God of War: Betrayal went from 65% to 96%. Slowed Chrome is a stand-in; [docs/benchmarks.md](docs/benchmarks.md) has numbers from a real phone.

## What does not work

Online play in the browser (no server a game names lets a web page read it; the macOS player has HTTP and sockets), Bluetooth outside the test host, datagrams, wideband AMR, iMelody. SMAF tunes play with General MIDI instruments, not the ones a file describes for Yamaha's chip. [docs/parity.md](docs/parity.md) has the whole list. Blood 0.0.19 does not build static libraries for Android, so Android phones use the web version.

## Licence

See [NOTICE](NOTICE).
