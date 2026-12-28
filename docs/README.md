# Documentation

What the code cannot say by itself. The code has no comments; what somebody has to know before changing it stands here, each fact in one place.

| Document | Read it |
| --- | --- |
| [development.md](development.md) | to build, check, measure or release anything; for the reasons behind types and lint rules; for numbers that stand in two places |
| [testing.md](testing.md) | before writing or changing a test: where it belongs, the commands, how to wait, what each game made for testing is for |
| [emulator.md](emulator.md) | before changing `core/`: memory, register code, interpreter, heap, threads, screens, drawing, sound, the functions a host calls |
| [java-classes.md](java-classes.md) | before changing a native method (`core/nat_*.blood`): the rules, and the details games depend on |
| [translator.md](translator.md) | before changing `web/src/emulator/machine/`: how hot code becomes WebAssembly, and the memory of a running game |
| [browser-host.md](browser-host.md) | before changing the rest of `web/src/emulator/`: worker, picture, sound, keys, previews, screen sizes, downloads, storage |
| [website.md](website.md) | before changing a page, the docs for developers, the list in the browser, the service worker, the policy, or to put the site online; for what a visitor may load |
| [landing-page.md](landing-page.md) | before changing `web/src/landing/`: the sections, their scripts, what moves |
| [library-page.md](library-page.md) | before changing `web/src/player/library/` or `interface/`: the shelf, previews, covers, search, dialogs, the visitor's files |
| [game-view.md](game-view.md) | before changing `web/src/player/game/` or a setting: opening a game, saves, moments, layout, keys |
| [library.md](library.md) | to make the list of games again, or to correct a game in it |
| [ports.md](ports.md) | to write or change a host: network, files, camera, Bluetooth, the phone's own screens |
| [parity.md](parity.md) | to look up a Java class, a sound format or a setting: what works, and what differs from J2ME-Loader |
| [sdk.md](sdk.md) | before changing `sdk/`: the player other websites use, its styles, its files, how it is tested |
| [benchmarks.md](benchmarks.md) | for speed, start and compatibility next to other emulators |
| [design.md](design.md) | before changing how anything looks |

[AGENTS.md](../AGENTS.md) has the rules for changing things, for people and for agents.

## Where things are

| Folder | What |
| --- | --- |
| `core/` | the emulator: `translate`, `exec`, `sched`, `heap`, `nat_*` (the Java classes' native part); `api/*.api` declares the classes |
| `wasm/abi.blood` | the 26 functions a host calls |
| `web/src/emulator/` | the browser host: `machine/` (the module and the translator), `workers/`, `player/`, `picture/`, `audio/`, `controls/` (touch keys, controllers, typing), `games/` (list, downloads), `discovery/` (previews, screen sizes), `storage/`. Never imports from the pages |
| `web/src/shared/` | what pages and host both use |
| `web/src/landing/`, `web/src/player/` | the scripts of the two pages; `player/` has `game/`, `library/`, `interface/` |
| `web/src/docs/` | the docs for developers at `/docs/`: `pages/` has the texts |
| `web/src/pages/`, `components/`, `layouts/`, `styles/` | the markup, and the colours in `styles/tokens.css` |
| `web/src/build/`, `integrations/`, `service-worker/` | what runs when the site is built, and the offline part |
| `web/catalog/` | the list of games, written by `tools/library/build.sh` |
| `sdk/` | the npm package `jasm-player`: the same browser host as a player for other websites, in a page, in a frame or from the terminal. Of the site only the docs import from it |
| `native/`, `cli/`, `demo/` | the macOS player, the command line, our own game Red Route |
| `tests/unit/` | `node --test`; `tests/games/*.java` are games made for testing, `tests/emulator/` plays them |
| `tests/browser/` | the site in Chrome: one `part(...)` for each thing a visitor does |
| `tests/sdk/` | the package on a small website of its own, in Chrome, Safari's engine and Firefox |
| `tools/` | [building, checking, measuring, releasing](development.md#the-tools) |

A folder is named after what is in it, never after a language or a time (`js/`, `new/`, `old/`). Tests and tools stay as long as removing them would let a fault through that nothing else finds.

## How it fits together

A game is a JAR: Java class files, pictures and sounds. What happens between a visitor's press on Play and the picture:

1. **The list.** `web/catalog/archive.json` names 13,745 games in the Internet Archive, with a fingerprint, a screen size and the moment worth a picture for each. `tools/library/build.sh` makes it by playing the games. The site's build cuts it into pages of 100 and writes a page for each game.
2. **The library.** `web/src/player/library/` is the shelf, the search and the panels. Its preview pictures are made in the visitor's browser: the emulator plays the game out of sight.
3. **The download.** `web/src/emulator/games/` fetches the JAR from archive.org, compares its fingerprint and keeps it in IndexedDB. The visitor's own files and folders come in here too.
4. **The player.** The game view (`web/src/player/game/`) opens a `Player` (`web/src/emulator/player/player.ts`). It takes keys, touches and controllers, plays the sound, and shows the phone's forms and menus as HTML.
5. **The worker.** Each game runs in a worker of its own, which gives the emulator time in turns, draws the picture through an upscaler, and answers what the game asks of its host: files itself, the camera through the page.
6. **The core.** `core/`, written in Blood, reads the JAR, turns Java bytecode into register code and interprets it, in 64 MB of memory with its own garbage collector and threads. It does no input or output. A host reaches it through the 26 functions of `wasm/abi.blood`.
7. **The translator.** The core points out the loops and methods a game spends its time in, and `web/src/emulator/machine/translator/` makes WebAssembly of them while the game runs. The game plays the same either way.

The site is static. Two kinds of files are too large for the repository and stand in GitHub releases, named in `web/assets.json`: the emulator, `jasm.wasm`, and the pictures for shared links. The build fetches them, and refuses to go on when the emulator does not fit its source.

The core has two more hosts: the macOS player in `native/`, and the command line in `cli/`, which the tests and the library use.
