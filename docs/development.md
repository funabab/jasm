# Building, checking, measuring, releasing

[AGENTS.md](../AGENTS.md) has the rules for changing things. This page has the commands and the reasons behind them.

## Building

| What | Command | Result |
| --- | --- | --- |
| The site | `npm --prefix web ci`, then `npm --prefix web run build` | `web/dist/`; it needs no Blood |
| The site while it is changed | `npm --prefix web run dev` | also `/design/`, every colour, key and icon |
| The package `jasm-player` | `npm --prefix sdk ci`, then `npm --prefix sdk run build` | `sdk/dist/`, and `sdk/dist-site/` for jasmplayer.devfunsho.me; it needs `web/bin/jasm.wasm`, which the site's build fetches |
| The emulator for the browser | `sh tools/emulator/build-wasm.sh` | `web/bin/jasm.wasm` |
| macOS player | `sh native/mac.sh` | `.blood/jasm-mac GAME.jar [240x320] [GAME.jad]`; with `JASM_LOG=1` it prints what the game says |
| Command line | `blood build jasm.cli.main -o .blood/jasm` | plays a JAR without a window, for tests |

Written for Blood 0.0.23, which does not build static libraries for Android; Android phones use the web version. Run one Blood build at a time. The site needs Node 24 or later.

`tools/emulator/build-wasm.sh`:

- `sh tools/emulator/build-wasm.sh [z|s|2|3]` sets how Blood optimizes; `z` is the default. Counted in instructions over six games, `s` is 88 KB larger and does 1% less work, and `2` is 347 KB larger, over the limit, and does 2% more. `z` did 13% more work than `s` until its hot loops were [written for it](emulator.md#making-hot-loops-small-and-fast).
- `tools/emulator/build-tools.ts` fetches Blood, Clang and `wasm-ld` (both from the WASI SDK) and Binaryen's `wasm-opt` into `.tools/`, 700 MB, for a Mac with Apple's processor and for Linux on x86-64. `build-tools.json` names their versions and checksums. With the same versions a Mac and Linux make the same bytes; Clang 21.1.8 instead of 21.1.4 made a file 42 bytes shorter.
- `wasm-opt` takes about a seventh off the size. `WASM_OPT=none` skips it, `WASM_OPT_LEVEL` sets another level.
- Without `--one-caller-inline-max-function-size=300` `wasm-opt` merges the thousand built-in methods into one function of 150 KB, which a phone takes seconds to compile. The limit keeps functions under 19 KB, and costs 5 KB.
- Only features that browsers have had since 2023 are switched on. The site needs WebAssembly SIMD and OffscreenCanvas: Safari 16.4, Chrome 91, Firefox 114.
- The build fails at a million bytes. `python3 tools/emulator/wasm_functions.py` on a build made with `--symbols` shows what grew; `wasm-objdump -h FILE` (WABT) shows the sections of any build. `core/plain.blood` is there because finding, splitting and sorting from the standard library weigh about 50 KB together, and `core/inflate.blood` because its decompressor weighs 39 KB more than ours. Ours needs twice as long for each byte, about a hundredth of the time a game takes to start.
- Blood can optimize with a profile (`--pgo`), but refuses it for WebAssembly.

## The command line

`cli/` runs a game on a clock of its own. Every step is 5 ms and gives the game a limited amount of work for each millisecond, as a slow phone would; the site allows 20,000 (`--work`). `--live` uses the real clock without a limit, for measuring.

- `--keys` takes `time:code` for a short press, `d` and `u` before the code to hold and let go, and `aside` and `back` for leaving the game and returning.
- `jasm FILE --play --sound OUT.wav` plays one sound file by itself.
- `--host BITS` gives the game a host made for tests (`cli/host.blood`), with the [bits of a host](ports.md#the-four-calls). It answers from memory and one step late, so that waiting is tested as well. Connections hand out three bytes at a time for the same reason. The server `echo` sends back what it gets, `moved` points there, `localhost` reaches a listener of the same game. The camera sees stripes; it refuses `capture://video?refuse` and takes no photo called `encoding=none`. Bluetooth has one other phone, which offers whatever the game offers.

## The macOS player

- The sound queue is kept at most a fifth of a second long. A longer one makes the sound late.
- The core cannot decode MP3 and the like. The player hands them to AudioToolbox and gives the samples back.
- Closing a socket or a Bluetooth link first sends what the game had written.

## Checks

```sh
npm install                      # once: the tools for all this, and the check before every commit
npm run format                   # lays out TypeScript, CSS, Astro and JSON with Oxfmt, Python with Ruff
node tools/verify.ts quick       # seconds: layout, lint, types, unit tests, the list of games, the repository
node tools/verify.ts full        # minutes: also builds the site and the package and plays them in Chrome
node tools/verify.ts release     # also Safari's engine, and the emulator from its source where Blood is installed
```

The checks need `npm ci` in `web/` and `sdk/` too. From `full` on they need Chrome, Python and a JDK; `release` also WebKit and Firefox (`npx playwright-core install webkit firefox`). `--only NAME,NAME` runs single checks. A check that fails says what to do about it. GitHub runs `full` for every pull request ([check.yml](../.github/workflows/check.yml)); its machine brings Chrome and a JDK. It publishes nothing: [Cloudflare builds the site](website.md#on-cloudflare).

`npm install` also switches on `tools/hooks/pre-commit` and tells git to skip the commits in `.git-blame-ignore-revs`, which changed only the layout. GitHub reads that file by itself.

`blood lint` has to stay without a finding. The structs in `blood-lint.json` hold a place in something, such as a reader; they are moved and not copied, since a copy would go on from an old place.

### Comments

The code has none. What somebody would want to write there goes elsewhere, in this order:

1. Into a name: of the value, the function or the block, or of a function it is taken out into.
2. Into the document of that part, when the code cannot show it: a browser's quirk, a game that needs it, where a number comes from, an order that must be kept. One place, a sentence or two. Look first whether it is there.
3. Nowhere, when something is not finished: finish it, or tell the owner.

In TypeScript and JavaScript the lint rule in `tools/lint/no-comments.ts` refuses them, in all other languages `node tools/comments.ts [PATH...]`. Both take their exceptions from `tools/lib/comment-exceptions.ts` (licences, headers of generated files, lines a tool reads) and from `tools/comments-allowed.json`, which names single files with the reason. That is for a file that cannot be read without a comment and where `docs/` is too far away, such as a table copied from a standard. The owner has to agree. The list is empty today.

## Tests

[testing.md](testing.md) has the commands of the single tests, how they wait, and what `tools/verify.ts` runs.

## Types

- A tool or test takes what has to be there with `must(x, 'what')` and its command line with `Args` (`tools/lib/args.ts`), and reads the list of games with `tools/library/list.ts`.
- What the page and its workers say to each other is in `web/src/emulator/messages.ts`, what is known of a game in `web/src/emulator/games/game.ts`, the emulator's functions in `web/src/emulator/machine/abi.ts`.
- `Player` and `Showcase` tell their news with `on(what, f)` (`web/src/shared/events.ts`); each kind of news has its type.
- A promise that is not awaited says `void`. Look first at what happens when it fails: somebody has to hear of it.
- `x[i]!` stands only in loops over pixels, samples and guest memory, in the files `.oxlintrc.jsonc` names.
- Three files are served as they are written, so they are JavaScript with their types in JSDoc: `web/src/player/early-layout.js`, `web/src/service-worker/service-worker.js`, `web/src/emulator/audio/audio-worklet.js`.
- There is a TypeScript project for each place code runs in, because each has other globals: pages, workers, sound worklet, service worker, Node. `web/tsconfig.astro.json` adds the `.astro` files, which only `tsc` can read, not the linter.
- `erasableSyntaxOnly`: Node runs `tools/` and `tests/unit/` without compiling, so types must be removable: no `enum`, no `namespace`, no parameter properties.
- `web/src/service-worker/service-worker.d.ts`: TypeScript's list for workers describes a dedicated worker. The file adds the events and `clients` of a service worker.

## Lint

Rules in `.oxlintrc.jsonc` that are off, and why:

| Rule | Why |
| --- | --- |
| `prefer-string-starts-ends-with` | its automatic repair changes behaviour: `/^x/.test(undefined)` is false, `undefined.startsWith` throws |
| `unbound-method` | methods are passed on in objects here, and none of them uses `this` |
| `no-misused-spread` | drawings written as text are split with `[...]`; they are ASCII |
| `no-meaningless-void-operator` | `void el.offsetWidth` makes the browser lay out the page |
| `no-non-null-assertion`, in the listed files only | loops over pixels, samples and guest memory, where `?? 0` costs time at each step |
| `no-shadow` in tools and tests | they hand functions to a page, where a name of the surroundings may be used again |
| `no-undef` in tools and tests | TypeScript knows better, also what exists only inside a page |
| `explicit-module-boundary-types` in `web/src/pages/` | Astro takes the types from what is returned |

`no-floating-promises` lets `dissolve` (only draws, never fails) and `test` of `node:test` (Node waits for it) through.

Look at what `--fix` did: it may change what the code does.

`node tools/lib/ruff.ts --write` makes only repairs that cannot change what a Python script does: the order of imports, and imports nobody uses. The rest is told and mended by hand.

## What has to change together

| Change | Also |
| --- | --- |
| `core/`, `wasm/` | `sh tools/emulator/build-wasm.sh` to try it, `node tools/verify.ts release`, then a [release of the emulator](#releases-of-the-emulator). Until then the site does not build, on purpose. Renaming a function, type or field there [changes the file too](#what-changes-the-bytes-of-the-module) |
| An opcode, an address in guest memory, a `jm_` function | [the same numbers](#numbers-that-stand-in-two-places) in `opcodes.ts` and `guest-layout.ts` of the translator, and `web/src/emulator/machine/abi.ts` |
| `core/api/*.api` | `python3 tools/emulator/generate_api.py`, never `core/gen_api.blood` itself |
| A function a host has to answer | [ports.md](ports.md), and `native/ports.m` where macOS can do it |
| A setting (`web/src/player/settings.ts`) | its line in `VALID_VALUES` and `tests/unit/settings.test.ts`. An older value has to become a valid one (`VALUES_OF_OLDER_VERSIONS`) |
| What the preview finder looks for (`preview-finder.ts`, `game-opening.ts`, `picture-score.ts` in `web/src/emulator/discovery/`, `preview-finder-worker.ts` in `workers/`) | raise `FINDER_VERSION`, or browsers keep the old pictures |
| The version of `jasm-player` (`sdk/package.json`) | `sdk/package-lock.json`, `sdk/README.md`, the script addresses in `web/src/docs/`, `tests/sdk/site.ts` and `tests/sdk/parts/command.ts`. Publish on npm first and merge after that, or the addresses in the docs lead nowhere |
| How share pictures look (`tools/library/share-picture.html`, `share-picture-canvas.ts`) | raise `DESIGN_VERSION` in `web/src/build/share-picture-name.ts` |
| The place of the first game's name (`measureShelf()` in `web/src/player/library/shelf-layout.ts`) | `web/src/player/early-layout.js`, which does the same before the page is ready |
| What can go wrong on the way to a game | [its kind, its words and its tests](website.md#errors) |
| An option, setting, event or error of the package (`sdk/src/types.ts`) | [sdk.md](sdk.md#what-has-to-change-together) |
| A colour | `web/src/styles/tokens.css`, nowhere else |
| Figures on the landing page | `docs/benchmarks.md` and `web/src/data/benchmarks.json`, both, and the table in the [README](../README.md) |
| How the landing page or the game view looks | the [README's pictures](#making-files-that-are-generated) |

## Numbers that stand in two places

- In `web/src/emulator/machine/translator/`, `opcodes.ts` repeats the opcodes of `core/op.blood`, and `guest-layout.ts` the addresses of `core/mem.blood`, the record offsets of `core/class.blood` (`C_*`, `M_*`, `CHAIN_LEN`), the size of the call cache and the longest array of `core/exec.blood`, and the place of the colour in a `Graphics`. They have the names they have in Blood.
- `tests/unit/emulator-constants.test.ts` compares them. It reads lines of the form `pub const NAME: u32 = NUMBER` and `export const NAME = NUMBER;`, so every such line in `core/op.blood` and `opcodes.ts` has to be an opcode. In `core/exec.blood` it looks for `if n > 0x3000000 {` and `- LINES * 16`, so these numbers have to stay as they are written.
- The same test reads `state_of`, `set_of` and `text_of` in `wasm/abi.blood`. Their cases have to stay plain numbers (`5 =>`, `what == 5`), and `@export("jm_...")` has to stand right before its function.
- `DONE_BY_THE_BROWSER` in `tools/emulator/generate_api.py` numbers the natives that the translator does by itself. `built-in-methods.ts` has the same numbers. The same test compares the two.
- The first colour in `core/screen.blood` (`PAPER`, 0xFF0C0C0C) is how the preview finder knows a menu of the phone (`PHONE_UI_BACKGROUND` in `web/src/emulator/discovery/picture-score.ts`). `display_color` in `core/nat_lcdui.blood` tells the same colours to games.
- The [six numbers for each drawing](java-classes.md#pictures-and-screens) are written by `count_large_draw` in `core/nat_lcdui.blood` and read as `DrawKind` by the search for screen sizes.

## What changes the bytes of the module

- Comments, blank lines, layout and the names of local variables and parameters leave `jasm.wasm` exactly the same, and so do plain numbers that get a name.
- The name of a function, a type, a field or a constant list, even a private one, can change it: Blood then puts the functions into another order, so the file differs, though it does the same. Do such a rename only together with a release of the emulator.
- The same source gives the same bytes in any folder and with any store, since Blood 0.0.21, as long as the versions of Blood, Clang, `wasm-ld` and `wasm-opt` are the same. So a release can be compared with a build of its commit.

## Comparing two builds

- `node tools/emulator/compare-builds.ts OLD.wasm NEW.wasm GAME.jar...` plays each game in both and compares pictures and sound. `:plain` behind a name plays it without the translator, `:all` with all code translated, so `X.wasm:plain X.wasm` compares interpreted with translated play. A folder in place of OLD keeps the results there, so the old build is played only once.
- `python3 tools/emulator/missing_api.py DIR...` lists what the games of a folder use that the class library lacks.

## Measuring speed

- `node tools/performance/emulator-speed.ts web/bin/jasm.wasm 20000 "$(cat tools/emulator/keys.txt)" GAME.jar...` counts processor time on a virtual clock. `--runs N` keeps the fastest run.
- `node tools/performance/compare-speed.ts OLD.wasm NEW.wasm...` runs the thirteen tests of [benchmarks.md](benchmarks.md#speed) in Node, the builds taking turns. Measure both ways: games spend little of their time in each kind of drawing, so they hid that release core-4 drew sprites 10% slower than core-3.
- `node tools/performance/slow-phone.ts GAME.jar...` measures the player in Chrome with the processor slowed down. Chrome does that to the page only and not to its workers, so the worker's code runs on the page's thread there (`slow-phone-page.ts`). It says nothing about memory, graphics or heat of a phone.
- `slice-probe.ts` wraps the timers of the page before anything else runs, so two versions of `web/` are measured alike. `--web DIR` takes another copy; its player has to have the same events and options.

### Against other emulators

`tools/rivals` makes the figures of [benchmarks.md](benchmarks.md), which has the commands.

- `bench.ts`, `measure.ts` and `reply.ts` need a machine that does nothing else. `compat.ts` can run in parts beside each other (`--part 0/4`), and only on a computer.
- Our own site is taken from `http://localhost:8123` (`node tools/website/serve.ts 8123`), or from the address in `JASM`. `LIVE=1` leaves its moving previews on; without it they are off, so that they do not take processor time from the game.
- j2me-web has to be served from a clone of `https://github.com/MyHoldFast/j2me-web` with `python3 server.py 8131`, or its address given in `J2ME_WEB`; `https://j2memu.onrender.com/` is its own. The others are opened at their own addresses. They change without notice; when one no longer starts, its entry in `emulators.ts` needs new selectors.
- `bench.ts` has our player use the whole processor (setting `swift`), because the others have no limit either. Its rates count real seconds: the benchmark tells the game's clock with every result, and the tool compares it with the real one. A game's clock runs late in our player when the game takes all the processor.
- `measure.ts` sends everything, local servers too, through `proxy.ts`: 20 Mbit/s and 50 ms there and back. FreeJ2ME-Plus lets nobody read its canvas while it plays, so its start is taken from its log and it has no pictures per second.
- Memory is the physical footprint from `vmmap` on macOS. `vmmap` takes minutes on a busy machine, and then `measure.ts` seems to hang.
- With `PHONE=<adb serial>` the tools use Chrome on an Android phone. What a site stored is removed afterwards, unless it had stored something before. A warm phone slows its processor by half and more: `COOL=46` waits before each start until the skin is below 46 degrees. Figures from a warm and a cool phone cannot stand in one table. Let the emulators take turns.
- Functions given to `page.evaluate` and `addInitScript` are sent as text. They cannot use anything outside themselves.
- `table.py bench ROUND.json ...` takes the best of several rounds, `table.py visit` and `table.py reply` one file. `sheet.py` lays the pictures of `compat.ts` side by side; whether a game plays is judged by eye.

## Releases of the emulator

The emulator is not in the repository but in its releases. `web/assets.json` names one, with the size and SHA-256 of the file and a fingerprint of the source it was built from: `core/`, `wasm/`, `workspace.blood`, `tools/emulator/build-wasm.sh` and `build-tools.json`. The site's build runs `node tools/emulator/release-files.ts`, which fetches the file when it is missing and refuses one that is not the one named. So a commit always gets the emulator it was made with. It is served with the site: browsers may not load files from GitHub's releases, and playing without a connection needs it there.

To put a change of the emulator online: commit it, push it to a branch, run `node tools/emulator/release-files.ts release core`, and commit `web/assets.json`.

- An emulator made here is used when it was built from the source as it is. When the source has changed and there is neither such a build nor a release, the build of the site stops, on GitHub too: `web/src/emulator/` and the emulator have to fit each other. `release-files.ts check` tells whether they do.
- A build writes the new fingerprint by itself when its bytes are those of the release.
- `.from.json` beside the files says where each came from, so that one made here is not taken for an old download, nor the other way round.
- Cloudflare builds the emulator itself, since a private repository gives it no releases. `release-files.ts same` then stops the build unless the bytes are those of the release, so visitors get the file that was tested.
- While the repository is private GitHub answers 404 to a plain download, so it falls back to `gh`.
- `JASM_ASSETS` takes the files from another address, for tests.

## Releases of share pictures

`node tools/emulator/release-files.ts release pictures` puts the pictures in `web/pictures` that are new into a release, and `node tools/emulator/release-files.ts pictures` fetches them all. After a release they also go [into the bucket](website.md#the-bucket-of-share-pictures). [library.md](library.md#pictures-for-links) says how they are drawn. The name of such a release is the time the newest was drawn, in UTC: year, month, day, hour and minute, two digits each.

## Making files that are generated

| File | Command |
| --- | --- |
| `core/gen_api.blood`, `core/gen_fields.blood` | `python3 tools/emulator/generate_api.py` |
| `core/gen_font.blood` | `python3 tools/emulator/generate_font.py` with Roboto's font file |
| `core/gen_amr.blood` | `python3 tools/emulator/generate_sound_tables.py`, needs `brew install opencore-amr` |
| `web/src/emulator/picture/artcnn-weights.ts` | `node tools/website/generate-artcnn-weights.ts ArtCNN_C4F16.glsl` |
| the icons and the main pages' pictures in `web/public/` | `node tools/website/draw-brand.ts` |
| the README's pictures in `docs/pictures/` | `node tools/website/draw-readme-pictures.ts` with `node tools/website/serve.ts 8080` running |
| the scenes in `web/src/landing/art/` | [design.md](design.md#the-pictures) |
| `web/catalog/archive.json`, `web/pictures/` | [library.md](library.md) |
| `web/demo/red-route.jar` | `python3 demo/art.py OUT_DIR FONT.ttf` makes the pictures and the tune, `python3 demo/build.py OUT_DIR [OUT.jar]` the game |

- `ArtCNN_C4F16.glsl` is in the folder `GLSL` of `https://github.com/Artoriuz/ArtCNN`. For each layer and group of four outputs the weights are written by input group, row and column, then the biases of all groups, as 16-bit floats.
- `draw-brand.ts` draws every icon from the squares of the runner. In a tab the trail is one square shorter, so that the mark is 8 squares wide and each is 2 whole pixels at 16.
- In the sheets that `shore.py` and `ride.py` write, red is the tone and green where something is drawn. `ride.py` also writes `ride-layout.ts`.
- Without `OUT.jar`, `demo/build.py` overwrites `web/demo/red-route.jar`. Every sprite of Red Route is stored at 14 sizes, since MIDP cannot scale a picture. The file `sizes` has for each one x in two bytes, then width and height in one byte each. Bends and hills are sums of whole waves, so that the end of a lap meets its beginning.

## The tools

| Folder | What |
| --- | --- |
| `tools/verify.ts`, `tools/verify/` | every check, with one command |
| `tools/emulator/` | building, comparing and releasing the emulator; what generates its tables |
| `tools/library/` | the list of games, see [library.md](library.md) |
| `tools/performance/` | speed of our own build |
| `tools/rivals/` | speed and compatibility of other emulators |
| `tools/website/` | the local server, the icons, the scenes, ArtCNN's weights |
| `tools/lib/`, `tools/lint/` | what the tools share; lint rules of our own |

Most tools tell their options with `--help`. `node tools/website/serve.ts` serves the built site with the headers of `web/public/_headers`. It also hands out `web/` as it stands under `/raw/`, with the types taken out of TypeScript, so a test can load a single module. `tools/lib/browser-files.ts` does that for all tools with a server of their own.
