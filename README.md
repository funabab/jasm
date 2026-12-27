<img src="web/public/icon.svg" width="64" height="64" alt="">

# Bloody JASM

Plays J2ME games in a browser tab. A port of [J2ME-Loader](https://github.com/nikita36078/J2ME-Loader) to [Blood](https://blood-lang.org/), compiled to WebAssembly for the web and to a C library for native apps.

## Run it

```sh
npm --prefix web ci           # once: Astro, which builds the site (Node 24 or later)
npm --prefix web run build    # the site, into web/dist/
node tools/website/serve.ts 8080     # then open http://localhost:8080/
```

This needs no Blood. The emulator is not in the repository but in its releases, and the build fetches it, see [The emulator's releases](#the-emulators-releases).

`npm --prefix web run dev` shows the site while it is being changed; `/design/` there shows every colour, key and icon.

## Put it online

The site is made with [Astro](https://astro.build/) and is static: upload `web/dist/` to any host with HTTPS, which the File System API and offline use need. Build it with its address, `SITE_URL=https://example.org npm --prefix web run build`, so that it gets canonical links, a sitemap and the picture for shared links. The address may have a folder (`https://example.org/jasm`); the build then works there and only there.

[.github/workflows/site.yml](.github/workflows/site.yml) does this for `https://funabab.github.io/jasm`: once the repository's variable `PUBLISH` is `yes`, every push to `main` builds the site and puts it on GitHub Pages. GitHub Pages sends no headers of ours, so there the two below are missing.

The player can be installed as an app. [sw.js](web/src/service-worker/service-worker.js) keeps its page and all it uses, the emulator too, 2 MB in all, so games that were downloaded play without a connection.

`web/public/_headers` holds the security headers. Cloudflare and Netlify read it as it is; elsewhere give the host the same headers, because two of them (nobody may frame the site, and what its workers may do) work only that way. JavaScript, WebAssembly, JSON and SVG have to be sent compressed, with gzip or Brotli.

## The emulator's releases

`web/assets.json` names a release and the size and SHA-256 of the emulator in it. `tools/emulator/release-files.ts` fetches it before a build when it is missing and refuses a file that is not the one named, so a commit always gets the emulator it was made with. It is served with the site: browsers may not load files from GitHub's releases, and playing without a connection needs it here.

After changing the emulator (`core/`, `wasm/`), `sh tools/emulator/build-wasm.sh` builds it to try it here. To put it online, commit and push it to a branch, run `node tools/emulator/release-files.ts release core`, and commit `web/assets.json`.

An emulator made here is used when it was built from the source as it is now. When the source has changed and there is neither such a build nor a release, the build of the site stops, on GitHub too: `web/js/` and the emulator have to fit each other.

## Build it

| What | Command | Result |
| --- | --- | --- |
| Browser | `sh tools/emulator/build-wasm.sh` | `web/bin/jasm.wasm` |
| macOS player | `sh native/mac.sh` | `.blood/jasm-mac GAME.jar [240x320] [GAME.jad]`; with `JASM_LOG=1` it prints what the game says |
| Command line | `blood build jasm.cli.main -o .blood/jasm` | plays a JAR without a window, for tests |
| Tests | `blood test`, `python3 tests/emulator/class_library.py` | |

Written for Blood 0.0.19. The browser build also needs `wasm-ld` (`brew install lld@21`). If Binaryen's `wasm-opt` is installed, `tools/emulator/build-wasm.sh` runs the module through it, which takes a tenth off its size; without it the build is the same, only larger.

Browsers need WebAssembly SIMD and OffscreenCanvas: Safari 16.4, Chrome 91, Firefox 105.

## Check a change

```sh
npm install                      # once: the tools for all this, and the check before every commit
npm run format                   # lays out TypeScript, CSS, Astro and JSON with Oxfmt, Python with Ruff
node tools/verify.ts quick      # seconds: layout, lint (Oxlint, Ruff), types, unit tests, the list of games, the repository
node tools/verify.ts ci         # a minute or two: also builds the site and sees that games play; needs Chrome, Python and a JDK
node tools/verify.ts full       # minutes: also how everything looks, moves and is reached in Chrome; before pushing
node tools/verify.ts release    # also Safari's engine, and the emulator from its source where Blood is installed
```

A check that fails says what to do about it. GitHub runs `ci` for every pull request ([check.yml](.github/workflows/check.yml)). [AGENTS.md](AGENTS.md) has the rules for changing things, for people and for agents. The parts one by one, and the tools that need games or a phone:

| What | Command |
| --- | --- |
| Unit tests | `npm test` for the website ([tests/web](tests/web)), `blood test` for the emulator |
| The class library, from a MIDlet run in the emulator (needs a JDK to compile it). It is played four times: with a test host that has a network, files, a camera and Bluetooth, with a host that has none, and with none in the browser build, interpreted and then with all its code translated, when `web/bin/jasm.wasm` and Node are there | `python3 tests/emulator/class_library.py` |
| A real host: files and the camera in headless Chrome | `python3 tests/emulator/class_library.py --probe .blood/probe.jar`, then `node tests/browser/host-requests.ts .blood/probe.jar` |
| The phone's own screens (forms, lists, alerts, menus), shown by a host and drawn by the core | `python3 tests/emulator/class_library.py --screens .blood/screens.jar`, then `node tests/emulator/phone-screens.ts .blood/screens.jar [OUT.png]` |
| AMR and SMAF decoding, against OpenCORE and ffmpeg (`brew install opencore-amr ffmpeg`) | `python3 tests/emulator/sound_decoders.py [FILE.amr FILE.mmf ...]` |
| Damaged games: none may crash the emulator or keep it busy for good | `node tests/emulator/damaged-games.ts [--seconds N] [GAME.jar...]`; `--case NUMBER --keep FILE.jar` makes one of the damaged files again |
| Same pictures and sound from two builds | `python3 tools/emulator/compare_builds.py OLD NEW GAME.jar...`, and `node tools/emulator/compare-builds.ts OLD.wasm NEW.wasm GAME.jar...` for the browser build. `node tools/emulator/compare-builds.ts X.wasm:plain X.wasm GAME.jar...` compares interpreted with translated play |
| How many games of a folder play | `python3 tools/library/survey.py .blood/jasm DIR OUT.json --work 20000`, then `--report` |
| Speed, start, load and compatibility against other emulators, in Chrome on this machine or on an Android phone | [tools/rivals](tools/rivals), as [docs/benchmarks.md](docs/benchmarks.md) says |
| Typing into a game's own name entry: found, found only there, and every letter as typed | `python3 tests/emulator/class_library.py --letters .blood/letters.jar`, then `node tests/emulator/text-entry.ts .blood/letters.jar` |
| The keys that lead a game into play, and the moment worth a picture | `node tools/library/show-opening.ts GAME.jar OUT.png --keys "3000:-5 ..."` lays its pictures out; `tools/library/ask.ts` finds the moments |
| The built site: landing page, library, game view, links, files of one's own, everything by controller alone, play without a connection, and that games come from nowhere but the list | `npm --prefix web run build`, then `node tests/browser/run.ts [--shots DIR] [--only NAME]` with `node tools/website/serve.ts 8123` running and `.blood/screens.jar` and `.blood/letters.jar` made as above |
| The upscalers: each against its author's own code, their speed, and what the player does on a device too slow for them | `node tests/browser/upscaler-accuracy.ts [PICTURE.png...]` |
| What games use that the class library lacks | `python3 tools/emulator/missing_api.py DIR...` |
| Speed of the browser build | `node tools/performance/emulator-speed.ts web/bin/jasm.wasm 20000 "$(cat tools/emulator/keys.txt)" GAME.jar...`, and `node tools/performance/slow-phone.ts GAME.jar...` for Chrome with its CPU throttled as a rough stand-in for a phone |
| What the browser build is made of | `python3 tools/emulator/wasm_sections.py web/bin/jasm.wasm` |

What matches J2ME-Loader and what does not is in [docs/parity.md](docs/parity.md). How Jasm compares with it and with four emulators for the browser, in numbers, is in [docs/benchmarks.md](docs/benchmarks.md).

## The network, files, the camera, Bluetooth

The core does none of these itself. It asks the program around it, which answers with what its platform has: the web player keeps a game's files in the browser and shows it the camera through `getUserMedia`; the macOS player also gives it HTTP and sockets. A build carries only what its platform can do, so the browser build has no code for HTTP, sockets or Bluetooth; a game that asks for them there is told that the network is down or that Bluetooth is off, as on a phone. Forms, lists, alerts and text entry, which the phone drew for its games, are drawn by the core; a program with an interface of its own can show them itself, as the web player does in HTML. [docs/ports.md](docs/ports.md) lists every ask and says how to write a host.

## Where things are

- `core/`: the emulator. Java bytecode is translated to register code, and runs in a 64 MB block of guest memory with its own garbage collector and green threads. Only the pages a game touches are used: natively the system sees to that, and the web player opens a game in a helper worker and keeps the pages that hold something (`Machine.open` in `web/src/emulator/machine/machine.ts`). The Java and MIDP classes are declared in `core/api/*.api`, which `tools/emulator/generate_api.py` turns into `core/gen_api.blood`.
- `wasm/abi.blood`: the 26 functions a host calls; five of them are only for a host that translates code. `native/mac.m` is the shortest full example of a host, and `native/ports.m` is its network, files and camera.
- `web/js/`: the browser host. One worker per game, sound in an AudioWorklet, the picture in WebGL. `looks.ts` lists the eight upscalers, `upscalers.ts` and `artcnn.ts` hold their shaders, and `screen.ts` runs the one that was chosen, or a lighter one on a device that cannot keep up. `web/src/emulator/machine/translator/` translates the loops and methods a game spends its time in from register code to WebAssembly while it runs; the core points them out, and interprets everything else. Play is the same to the last pixel either way.
- `web/src/`: the site. `pages/` has the landing page (`index.astro`) and the player (`play.astro`), which every game of the list also has a page of its own of (`play/[game].astro`), `components/` their parts, `styles/tokens.css` every shared colour, typeface and corner. `landing/` and `play/` hold their scripts: `play/library.ts` is the shelf, `play/play.ts` the game view, `play/engine.ts` what both ask of `web/js/`. [docs/design.md](docs/design.md) is the design system: the rules, the pieces and how the pictures were made. Visitors read the name as JASM.

## Where games come from, and what is refused

The site holds no games. There are three places a game can come from:

- **The list that comes with the site**, `web/catalog/archive.json`: 13,745 games in the Internet Archive.
- **Files the visitor adds** from their own disk, in the library or by dropping them on the landing page. They stay in that browser, and what is in them is the visitor's own business.
- **A folder on the visitor's disk**, read in place where the browser can do that.

Nobody can make the site load a JAR from an address, neither by typing one nor with a link, so it cannot be used to pass on harmful files. This holds in four places, each without the others:

1. A link names a game of the list, `play/bounce-tales/`, and nothing else. Any other link opens the library.
2. `web/src/emulator/games/allowed-hosts.ts` names the servers a game may be asked for. There is one, archive.org. Redirects count.
3. Each game of the list has a fingerprint, `sum`, the first half of the JAR's SHA-256. Whatever comes back is opened only if it is that very file, and so is a copy kept from an earlier visit. A file somebody swaps at the Archive is refused.
4. The browser holds the pages to a content security policy (`web/astro.config.ts`): scripts only from the site, connections only to the site and the hosts of `hosts.ts`, no forms, no frames.

A game itself runs in a worker, inside WebAssembly. In the browser it has no network at all and sees only the files that games here keep for themselves; an address it wants opened is shown as text. The camera needs the visitor's permission, and its pictures stay in the browser. `node tests/browser/run.ts` tries links, addresses, swapped files and the policy.

An entry of the list:

```json
{ "title": "Snake", "file": "snake.jar", "size": 61440, "sum": "jA3NWRV9qPssU1jWMC8cCg", "maker": "Nokia", "screen": "240x320", "attrs": { "Level-Count": "9" } }
```

`file` is relative to the list's `base` or an address of its own, `attrs` is what the game's `.jad` file said that it needs. In a folder, the `.jad` beside a JAR is found by its name. To allow another server, add it to `hosts.ts`.

`"in"` has the same game's files in other languages, `{ "it": { "title": "1Contro 100", "file": …, "size": …, "sum": …, "screen": …, "still": … } }`. The list has one entry for a game, in English where there is an English file. A visitor whose browser is in another language gets the edition of that language if there is one, with its title; the address stays the same, and the search finds both titles. `"speaks"` are the languages one file can be had in, where that is not English alone: it goes by the language of the phone, or, with `"asks"`, the visitor chooses inside the game. Where there is more than one to choose from, Settings, Game has them; the choice is kept in the browser for that game, and each file has saves of its own.

`"turn"` marks a game that was drawn lying on its side, for a phone held so: `"ccw"` has to be turned against the clock to stand upright, `"cw"` with it. The player then turns the picture, the arrows, the digits, the soft keys and touches (`web/src/emulator/player/rotation.ts`); the game knows nothing of it. `turn.py` finds such games by reading the text in their pictures upright and turned, a person looks at what it found, and `tools/library/known.json` has the decision. Anybody can turn a game by hand under Settings, Game, which is also the way for files of their own.

`sh tools/library/build.sh WORK` does the whole of it, from the Archive to the checked site, and says at its top what each step is for. `-f STEP` and `-u STEP` do a part of it. It downloads the collections and puts the files of one game together: files with the same name are the same game, and so are files with other names that share most of their pictures and sounds, unless a number or a season tells them apart. `doubles.py` looks a second time, for names that differ only by a phone or a publisher. `tongues.py` reads what language each file is in; a file may have words of a language that nobody gets to see, so after the playing `speak.py` starts each file with several of them once for every language and looks whether its pictures change. Then the best files of each game are played by a script, at the screen the game itself asks for (`web/src/emulator/discovery/screen-size.ts`), and one that reached moving pictures is kept, with one for each other language. At the end `check.ts` looks for doubles and missing data, compares a sample with the files in the Archive, and says which games are new and which are gone; then the site is built and used in Chrome.

Run in the same folder again, it only does what is new: a pack that changed is fetched and read again, and games it has not met are played. What a person decided is in files the steps read, not in the steps. `tools/library/looked.json` has the names and screens of the first 1,357 games, `tools/library/doubles.txt` says which names are one game (`compare.py` helps to find out), and `tools/library/known.json` has what no script can tell, such as the one screen size a game runs on, a better moment for its picture (`"still"`), or the language of a game that writes with pictures. No step reads the list it makes, so the same packs give the same list.

A game with `"adult": true` stays in the list; the library shows its cover and asks for the visitor's age before it starts. `write.py` gives it to games whose name or texts say so, and to those the collections keep in a folder for such games.

The page does not load the list whole. `web/src/build/catalog-files.ts` cuts it into pages of 100 games when the site is built, and the library fetches those that scroll into view. The names are one more file, fetched when the visitor first searches: `web/src/player/library/search.ts` looks for the words as typed and then, with MiniSearch, for near misses.

`packs` in the list has the size and SHA-1 of every file of the Archive that games come from. `node tools/library/watch-packs.ts` compares them with the Archive's own notes, and the workflow does so every day: when a pack was uploaded again, its games leave the site and an issue says what was added and what is gone. They come back when somebody has run `build.sh` again and committed the list.

Each game has a page, `play/bounce-tales/`. It is the player, which opens the game at once; what is its own is the title, the description and the picture that search engines and chats show ([game.ts](web/src/build/game-page.ts)). A page is 10 KB, and all of them share their styles, their scripts and the start of the list; the build writes them in a few seconds. Games without a known maker or picture, and those for adults, ask search engines not to list them.

The pictures for shared links are 1200 × 630, one for each game, with its name and the moment `still` stands for, or for adult games and those without such a moment the cover the library paints. `tools/library/cards.py` makes them in `web/pictures`, which is not in the repository: `node tools/emulator/release-files.ts release pictures` puts the new ones into a release, and `node tools/emulator/release-files.ts pictures` fetches them all, as the workflow does. A site built without them shows its own picture instead.

The library itself uses none of these. `web/src/emulator/discovery/preview-finder.ts` takes them in the visitor's browser: it runs the game unseen, as fast as the device can, up to the moment `still` in the list names (`a12500` is 12.5 seconds in, by the keys called `a` in `web/src/emulator/discovery/game-opening.ts`), and keeps the picture in IndexedDB. The clock and the portions of work are the same everywhere, so the picture is too. `tools/library/ask.ts` found the moments; where it says `""` the game shows nothing worth a picture.

A game is downloaded once. `web/src/emulator/games/download-cache.ts` keeps the JARs and the pictures in IndexedDB, and whoever wants a game that is on its way (a picture, the preview, play) waits for the same download. Games may take 150 MB, some 600 of them at the usual size; Settings in the library offers 50 and 500 as well. Past the limit the games unused the longest go, and one that was played counts as used a month later than it was. Files the visitor added, saves and saved moments are never removed. `node tests/browser/download-cache.ts` checks it.

`web/catalog/showcase.json` lists the well-known games the landing page picks from. Each comes with its `opening`: the keys that lead through its menus, pressed out of sight before the first picture, and those that show it off until the visitor presses one. `web/src/emulator/discovery/showcase.ts` fetches, opens and falls back.

## Screens and keys

Phones had different screens, and Nokia, Siemens and Motorola sent different numbers for the arrows, fire and the soft keys. The core works the keys out from the JAR, from what `keyPressed` compares with (`core/keys.blood`). The size is asked of the running game: `web/src/emulator/discovery/screen-size.ts` plays it out of sight on two screens no phone ever had, and what it draws at the same size on both is its own idea of a screen. Where that says nothing, the manifest, the pictures and the numbers in the code do (`Jar.screen` in `core/zip.blood`). File names are never asked: they are often wrong. The games of the list carry their sizes; a file the visitor adds is asked when it is added, and the dialog shows the game at the size found and lets them choose another. The player's Game settings change either for one game.

## Slow devices

Each millisecond on the emulated phone allows 20,000 calls and loops. When a device cannot do that in time, `web/src/emulator/workers/player-worker.ts` lowers the number step by step, to 2,000 at the least: the game then runs as on a slower phone, on time and with its sound whole, and does not fall behind. With Chrome slowed four times, JBall went from 18% of real time and 9 pictures a second to 100% and 37; at six times, God of War: Betrayal went from 65% to 96%. Slowed Chrome is a stand-in; [docs/benchmarks.md](docs/benchmarks.md) has numbers from a real phone.

## What does not work

Online play in the browser (no server a game names lets a web page read it; the macOS player has HTTP and sockets), Bluetooth outside the test host, datagrams, wideband AMR, iMelody. SMAF tunes play with General MIDI instruments, not the ones a file describes for Yamaha's chip. [docs/parity.md](docs/parity.md) has the whole list. Blood 0.0.19 does not build static libraries for Android, so Android phones use the web version.

## Licence

Apache License 2.0, as J2ME-Loader: see [LICENSE](LICENSE). [NOTICE](NOTICE) credits J2ME-Loader and lists the parts that come from elsewhere, with their licences.
