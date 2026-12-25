<img src="web/public/icon.svg" width="64" height="64" alt="">

# Bloody JASM

Plays J2ME games in a browser tab. A port of [J2ME-Loader](https://github.com/nikita36078/J2ME-Loader) to [Blood](https://blood-lang.org/), compiled to WebAssembly for the web and to a C library for native apps.

## Run it

```sh
npm --prefix web ci           # once: Astro, which builds the site (Node 22.23 or later)
npm --prefix web run build    # the site, into web/dist/
node tools/serve.mjs 8080     # then open http://localhost:8080/
```

This needs no Blood. The emulator and the upscaler's models are not in the repository but in its releases, and the build fetches them, see [Files of releases](#files-of-releases).

`npm --prefix web run dev` shows the site while it is being changed; `/design/` there shows every colour, key and icon.

## Put it online

The site is made with [Astro](https://astro.build/) and is static: upload `web/dist/` to any host with HTTPS, which WebGPU, the File System API and offline use need. Build it with its address, `SITE_URL=https://example.org npm --prefix web run build`, so that it gets canonical links, a sitemap and the picture for shared links. The address may have a folder (`https://example.org/jasm`); the build then works there and only there.

[.github/workflows/site.yml](.github/workflows/site.yml) does this for `https://funabab.github.io/jasm`: every push to `main` builds the site, and puts it on GitHub Pages once the repository's variable `PUBLISH` is `yes`. GitHub Pages sends no headers of ours, so there the two below are missing.

The player can be installed as an app. [sw.js](web/src/sw.js) keeps its page and all it uses, the emulator too, 2 MB in all, so games that were downloaded play without a connection. A file above 1 MB, which an upscaler model may be, is kept from its first use on; until it has come, the small model draws.

`web/public/_headers` holds the security headers. Cloudflare and Netlify read it as it is; elsewhere give the host the same headers, because two of them (nobody may frame the site, and what its workers may do) work only that way. JavaScript, WebAssembly, JSON and SVG have to be sent compressed, with gzip or Brotli.

## Files of releases

`web/assets.json` names two releases, one with the emulator and one with the upscaler's models, and the size and SHA-256 of each file. `tools/assets.mjs` fetches what is missing before every build and refuses a file that is not the one named, so a commit always gets the files it was made with. Both are served with the site: browsers may not load files from GitHub's releases, and playing without a connection needs them here.

| After changing | Do |
| --- | --- |
| The emulator (`core/`, `wasm/`) | `sh tools/wasm.sh` to try it here. To put it online: commit and push it to a branch, `node tools/assets.mjs release core`, and commit `web/assets.json`. |
| The models (`web/models/*.bin`) | Put the new files there to try them here. To put them online: `node tools/assets.mjs release models`, and commit `web/assets.json`. |

An emulator made here is used when it was built from the source as it is now. When the source has changed and there is neither such a build nor a release, the build of the site stops, on GitHub too: `web/js/` and the emulator have to fit each other.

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
| The built site: landing page, library, game view, links, files of one's own, play without a connection, and that games come from nowhere but the list | `npm --prefix web run build`, then `node tools/app.mjs [--shots DIR]` with `node tools/serve.mjs 8123` running and `.blood/screens.jar` made as above |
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
- `web/src/`: the site. `pages/` has the landing page (`index.astro`) and the player (`play.astro`), `components/` their parts, `styles/tokens.css` every shared colour, typeface and corner. `landing/` and `play/` hold their scripts: `play/library.js` is the shelf, `play/play.js` the game view, `play/engine.js` what both ask of `web/js/`. [docs/design.md](docs/design.md) is the design system: the rules, the pieces and how the pictures were made. Visitors read the name as JASM.
- `tools/upscaler/`: how the upscaler was trained. `pack.sh` makes a Colab notebook with every script inside it; the notebook fetches the games, plays them for pictures and trains both networks.

## Where games come from, and what is refused

The site holds no games. There are three places a game can come from:

- **The list that comes with the site**, `web/catalog/archive.json`: 1,361 games in the Internet Archive.
- **Files the visitor adds** from their own disk, in the library or by dropping them on the landing page. They stay in that browser, and what is in them is the visitor's own business.
- **A folder on the visitor's disk**, read in place where the browser can do that.

Nobody can make the site load a JAR from an address, neither by typing one nor with a link, so it cannot be used to pass on harmful files. This holds in four places, each without the others:

1. A link names a game of the list, `play/?game=bounce-tales`, and nothing else. Any other link opens the library.
2. `web/js/hosts.js` names the servers a game may be asked for. There is one, archive.org. Redirects count.
3. Each game of the list has a fingerprint, `sum`, the first half of the JAR's SHA-256. Whatever comes back is opened only if it is that very file, and so is a copy kept from an earlier visit. A file somebody swaps at the Archive is refused.
4. The browser holds the pages to a content security policy (`web/astro.config.mjs`): scripts only from the site, connections only to the site and the hosts of `hosts.js`, no forms, no frames.

A game itself runs in a worker, inside WebAssembly. In the browser it has no network at all and sees only the files that games here keep for themselves; an address it wants opened is shown as text. The camera needs the visitor's permission, and its pictures stay in the browser. `node tools/app.mjs` tries links, addresses, swapped files and the policy.

To add games, run `tools/survey.py` and `tools/catalog.py`, which write the list with its fingerprints. An entry:

```json
{ "title": "Snake", "file": "snake.jar", "size": 61440, "sum": "jA3NWRV9qPssU1jWMC8cCg", "maker": "Nokia", "screen": "240x320", "attrs": { "Level-Count": "9" } }
```

`file` is relative to the list's `base` or an address of its own, `attrs` is what the game's `.jad` file said that it needs. In a folder, the `.jad` beside a JAR is found by its name. To allow another server, add it to `hosts.js`. Addresses of the first version (`play/#/play/bounce-tales`) still work.

`web/catalog/archive.json` was made by `tools/survey.py`, which plays each JAR unattended, and `tools/catalog.py`, which keeps those that reached moving pictures. `tools/sizes.mjs` then asks each game for its screen (`web/js/size.js`), and that goes into the list as `screen`. `tools/known.json` has what neither can tell, such as the one screen size a game runs on, or a size that was put right by looking.

No pictures of the games are kept here either. `web/js/finder.js` takes them in the visitor's browser: it runs the game unseen, as fast as the device can, up to the moment `still` in the list names (`a12500` is 12.5 seconds in, by the keys called `a` in `web/js/opening.js`), and keeps the picture in IndexedDB. The clock and the portions of work are the same everywhere, so the picture is too. `tools/stills.mjs` found the moments; where it says `""` the game shows nothing worth a picture.

A game is downloaded once. `web/js/keep.js` keeps the JARs and the pictures in IndexedDB, and whoever wants a game that is on its way (a picture, the preview, play) waits for the same download. Games may take 150 MB, which holds the whole list; Settings in the library offers 50 and 500 as well. Past the limit the games unused the longest go, and one that was played counts as used a month later than it was. Files the visitor added, saves and saved moments are never removed. `node tools/keep.mjs` checks it.

`web/catalog/showcase.json` lists the well-known games the landing page picks from. Each comes with its `opening`: the keys that lead through its menus, pressed out of sight before the first picture, and those that show it off until the visitor presses one. `web/js/showcase.js` fetches, opens and falls back.

## Screens and keys

Phones had different screens, and Nokia, Siemens and Motorola sent different numbers for the arrows, fire and the soft keys. The core works the keys out from the JAR, from what `keyPressed` compares with (`core/keys.blood`). The size is asked of the running game: `web/js/size.js` plays it out of sight on two screens no phone ever had, and what it draws at the same size on both is its own idea of a screen. Where that says nothing, the manifest, the pictures and the numbers in the code do (`Jar.screen` in `core/zip.blood`). File names are never asked: they are often wrong. The games of the list carry their sizes; a file the visitor adds is asked when it is added, and the dialog shows the game at the size found and lets them choose another. The player's Game settings change either for one game.

## Slow devices

Each millisecond on the emulated phone allows 20,000 calls and loops. When a device cannot do that in time, `web/js/worker.js` lowers the number step by step, to 2,000 at the least: the game then runs as on a slower phone, on time and with its sound whole, and does not fall behind. With Chrome slowed four times, JBall went from 18% of real time and 9 pictures a second to 100% and 37; at six times, God of War: Betrayal went from 65% to 96%. Slowed Chrome is a stand-in; [docs/benchmarks.md](docs/benchmarks.md) has numbers from a real phone.

## What does not work

Online play in the browser (no server a game names lets a web page read it; the macOS player has HTTP and sockets), Bluetooth outside the test host, datagrams, wideband AMR, iMelody. SMAF tunes play with General MIDI instruments, not the ones a file describes for Yamaha's chip. [docs/parity.md](docs/parity.md) has the whole list. Blood 0.0.19 does not build static libraries for Android, so Android phones use the web version.

## Licence

Apache License 2.0, as J2ME-Loader: see [LICENSE](LICENSE). [NOTICE](NOTICE) credits J2ME-Loader and lists the parts that come from elsewhere, with their licences.
