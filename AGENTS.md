# Working on JASM

JASM plays J2ME phone games in a browser tab. The emulator is written in Blood and compiled to WebAssembly (`core/`, `wasm/`); the website around it is Astro and TypeScript (`web/`). The site is static, has no server of its own, and holds no games.

## Read before you change something

What the code cannot show stands in `docs/`. It is shared by everybody who works here. Read the part you are about to change, and correct it when your change makes it wrong.

| You change | Read |
| --- | --- |
| anything, for the first time | [docs/README.md](docs/README.md): how the parts fit together |
| `core/`, `wasm/`, `cli/` | [docs/emulator.md](docs/emulator.md) |
| the Java classes: `core/nat_*`, `core/api/` | [docs/java-classes.md](docs/java-classes.md), [docs/parity.md](docs/parity.md) for what matches J2ME-Loader |
| `web/src/emulator/machine/` | [docs/translator.md](docs/translator.md) |
| the rest of `web/src/emulator/` | [docs/browser-host.md](docs/browser-host.md) |
| the pages: how they are built, served and kept offline, settings, errors | [docs/website.md](docs/website.md) |
| `web/src/landing/` | [docs/landing-page.md](docs/landing-page.md) |
| `web/src/player/library/`, `web/src/player/interface/` | [docs/library-page.md](docs/library-page.md) |
| `web/src/player/game/` | [docs/game-view.md](docs/game-view.md) |
| how anything looks | [docs/design.md](docs/design.md) |
| `tools/library/`, `web/catalog/` | [docs/library.md](docs/library.md) |
| tests | [docs/testing.md](docs/testing.md) |
| tools, checks, types, lint rules, releases | [docs/development.md](docs/development.md) |
| `native/`, or what a host has to answer | [docs/ports.md](docs/ports.md) |
| a figure about speed or size | [docs/benchmarks.md](docs/benchmarks.md) |

## Before you say it is done

1. `npm install` once, here and in `web/`. It also switches on the check before every commit.
   `npm run format` lays out what you wrote. Do it before you commit, and never lay out by hand.
2. `node tools/verify.ts quick` takes seconds. Every commit runs it; do not go around it with `--no-verify`.
3. `node tools/verify.ts full` takes minutes: it builds the site and plays it in Chrome. Run it before you push and before you report a change as finished: GitHub does not repeat it. Its line `timing` needs a computer that does nothing else.
4. A bug gets a test that fails before the fix and passes after it.
5. GitHub runs `node tools/verify.ts ci` for a pull request: whether everything works, in about two minutes, since its minutes cost money. What is about looks, animation, layout or time stays in `full`. A new browser part joins `PARTS_FOR_CI` in `tools/verify/browser-checks.ts` only if it is short and guards something a visitor would lose.
6. When a check fails, mend the cause. That goes for the linter and the types too (`.oxlintrc.jsonc`, `tsconfig.base.json`): no `oxlint-disable`, no `@ts-ignore`, and look at what `--fix` did, for it may change what the code does. Change a limit, a test or a rule only when the owner agreed to it, and say so in the commit.

## No comments

Do not write comments, in any language of this repository. Code has to be readable without them. The lint rule `jasm/no-comments` refuses them in TypeScript, JavaScript and Astro, the check `comments` in every other language, so a commit with one does not go through.

When you feel that a line needs a comment:

1. Give the value, function or block the name that says it, or take it out into a function that has one.
2. If there is a reason the code cannot show (a browser's quirk, a game that needs it, where a number comes from, an order that must be kept), write it into the file of `docs/` that the table above names. One place, a sentence or two. Look first whether it is there.
3. If something is not finished, finish it or tell the owner. There are no notes for later in the code.

These may stay, and both know them (`tools/lib/comment-exceptions.ts`): licences and copyright, the header of a generated file, `#!`, and lines a tool reads (`/// <reference`, `@vite-ignore`, `@__PURE__`, `# noqa`, the types in the three `.js` files below).

A file that needs any other comment has to be named in `tools/comments-allowed.json` with its reason. That is for a file that cannot be read without one and where `docs/` is too far away, such as a table copied from a standard. It is an exception for this one file, and the owner has to agree to it. The list is empty today.

## Structure

| Folder | What |
| --- | --- |
| `core/` | the emulator: `translate`, `exec`, `sched`, `heap`, `nat_*` (the Java classes' native part); `api/*.api` declares the classes |
| `wasm/abi.blood` | the functions a host calls |
| `web/src/emulator/` | the browser host: `machine/` (the module and the translator), `workers/`, `player/`, `picture/`, `audio/`, `games/` (list, downloads), `discovery/` (previews, screen sizes), `storage/`. Never imports from the pages |
| `web/src/shared/` | what pages and host both use |
| `web/src/landing/`, `web/src/player/` | the scripts of the two pages; `player/` has `game/`, `library/`, `interface/` |
| `web/src/pages/`, `components/`, `layouts/`, `styles/` | the markup, and the colours in `styles/tokens.css` |
| `web/src/build/`, `integrations/`, `service-worker/` | what runs when the site is built, and the offline part |
| `web/catalog/` | the list of games, written by `tools/library/build.sh` |
| `native/`, `cli/`, `demo/` | the macOS player, the command line, our own game Red Route |
| `tests/unit/` | `node --test`; `tests/games/*.java` are games made for testing, `tests/emulator/` plays them |
| `tests/browser/` | the site in Chrome: one `part(...)` for each thing a visitor does |
| `tools/` | `verify.ts`, `lib/`, `lint/` (rules of our own), `emulator/`, `library/`, `performance/`, `rivals/`, `website/` |

- A file has one purpose, and its name says which. Past about 500 lines, part it.
- Names are whole words a new reader understands: verbs for functions, nouns for values, `isX` and `hasX` for yes or no.
- Look in `web/src/shared/` and `tools/lib/` before you write a helper. What nothing uses is removed, not kept.
- A folder is named after what is in it, never after a language or a time (`js/`, `new/`, `old/`).
- Tests and tools stay as long as removing them would let a fault through that nothing else finds.

## Types

- No `any`, and no `as` except `as const`: nothing has a type because somebody said so. What comes from storage, the net, a file or JSON is `unknown` until a guard of `web/src/shared/guards.ts` has looked at it.
- A tool or test takes what has to be there with `must(x, 'what')` and its command line with `Args` (`tools/lib/args.ts`), and reads the list with `tools/library/list.ts`.
- What the page and its workers say to each other is in `web/src/emulator/messages.ts`, what is known of a game in `web/src/emulator/games/game.ts`, the emulator's functions in `web/src/emulator/machine/abi.ts`.
- `Player` and `Showcase` tell their news with `on(what, f)` (`web/src/shared/events.ts`); each kind of news has its type.
- A promise that is not awaited says `void`. Look first at what happens when it fails: somebody has to hear of it.
- `x[i]!` only in loops over pixels, samples and guest memory, in the files `.oxlintrc.jsonc` names.
- The types are crossed out, not compiled; Node runs `tools/` and `tests/` as they stand: no `enum`, no `namespace`, no parameter properties.
- Three files are served as they are written, so they are JavaScript with their types in JSDoc: `web/src/player/early-layout.js`, `web/src/service-worker/service-worker.js`, `web/src/emulator/audio/audio-worklet.js`.

## Never

- Commit a game, a picture of one, or a file of more than a megabyte. Games are fetched from the Internet Archive by the visitor's browser. Tests use Red Route, `web/demo/red-route.jar`, which is our own.
- Let a link or a typed address load a JAR, or add a server outside `web/src/emulator/games/allowed-hosts.ts`.
- Write `web/catalog/archive.json` by hand. The whole library has to come out of `sh tools/library/build.sh WORK` again. What a person decided goes into `tools/library/known.json` or `tools/library/doubles.txt`.
- Change the address of a game. `tests/unit/catalog.test.ts` holds them; people will have shared them.
- Read `localStorage`, `sessionStorage` or IndexedDB without checking what comes back. `web/src/emulator/storage/web-storage.ts` does it for the first two, and the linter holds you to it. What a browser kept may be damaged or years old, and the player has to open all the same.
- Delete or overwrite saves, saved moments or files a visitor added. There is no other copy. Write the new one first, then remove the old.
- Take the screen size of a game from its file name. The game is asked (`web/src/emulator/discovery/screen-size.ts`).
- Let the emulator reach a megabyte, or add a package that visitors download. MiniSearch is the only one.
- Run two Blood builds at once.
- Publish, make a release or push to `main` without the owner's word.

## When you change this, also change that

| Change | Also |
| --- | --- |
| Something a file of `docs/` tells | that file |
| `core/`, `wasm/` | `sh tools/emulator/build-wasm.sh` to try it, `node tools/verify.ts release`; then a [release of the emulator](docs/development.md#releases-of-the-emulator). Until then the site does not build, on purpose. Renaming a function, type or field there changes the file too |
| An opcode, an address in guest memory, a `jm_` function | the same numbers in `opcodes.ts` and `guest-layout.ts` of `web/src/emulator/machine/translator/`, and `web/src/emulator/machine/abi.ts`. `tests/unit/emulator-constants.test.ts` compares them |
| `core/api/*.api` | `python3 tools/emulator/generate_api.py`, never `core/gen_api.blood` itself |
| A setting (`web/src/player/settings.ts`) | its line in `VALID_VALUES`, which says what a stored value may be, and `tests/unit/settings.test.ts`. An older value has to become a valid one (`VALUES_OF_OLDER_VERSIONS`) |
| What the preview finder looks for (`web/src/emulator/discovery/preview-finder.ts`, `game-opening.ts`, `picture-score.ts`, `web/src/emulator/workers/preview-finder-worker.ts`) | raise `FINDER_VERSION`, or browsers keep the old pictures |
| How share pictures look (`tools/library/share-picture.html`, `share-picture-canvas.ts`) | raise `DESIGN_VERSION` in `web/src/build/share-picture-name.ts` |
| The place of the first game's name (`measureShelf()` in `web/src/player/library/shelf-layout.ts`) | `web/src/player/early-layout.js`, which does the same before the page is ready |
| What can go wrong on the way to a game | a kind in `web/src/shared/errors.ts`, words in `web/src/player/error-messages.ts`, `tests/unit/errors.test.ts`, and `tests/browser/parts/errors.ts` |
| A colour | `web/src/styles/tokens.css` |
| Figures on the landing page | `docs/benchmarks.md` and `web/src/data/benchmarks.json`, both |
| A function a host has to answer | `docs/ports.md`, and `native/ports.m` where macOS can do it |

## Things that go wrong here

- **Everything waits for something.** After each `await` the visitor may have left the game or opened another. Ask `currentVisit()` (`web/src/player/game/game-state.ts`) for a function before you wait; keep what came in a local variable, call the function, and only then store it.
- **Everything can fail, and the visitor has to be told what did.** An error gets its kind where it happens (`AppError` in `web/src/shared/errors.ts`) and its words in `web/src/player/error-messages.ts`; an error without one says only that the game did not start. Files of this site are fetched with `fetchSiteFile` or `fetchSiteJson`, which give up after a while and check what came. Saves and moments are written with `putUserData` (`web/src/emulator/games/download-cache.ts`), which makes room for them. A worker may be stuck for good, so nothing waits for it without an end.
- **Several may ask for one thing.** Downloads (`fetchGame`) and searches (`findPreview`) are shared. One that loses interest must not end it for the others.
- **Chrome is not all.** Safari has frozen, crashed and shown an empty page where Chrome was fine, and browsers with a profile on disk behave in other ways than those that keep it in memory (`hasProfileOnDisk` in `tests/browser/browsers.ts`).
- **A test that waits a fixed time** fails on a busy computer. Wait for what should happen: `until(...)`. [docs/testing.md](docs/testing.md) has more.

## What the owner cares about

- Every control can be reached with a keyboard, by touch and with a controller alone. The focus is shown in the shape of the control.
- Nothing floats over the game, and nothing hides the arrows or the digits on a phone.
- Library games start at their beginning, or where the visitor left them. Only the landing page skips menus.
- One entry per game in the list, with its languages inside it. Games for adults stay, with a warning.
- Visitors read "JASM". "Bloody JASM" is only in the snake's letters at the foot of the landing page and in this repository.
- The site promises only what a visitor gets. Short sentences, facts, figures; no em dashes.
- New features and anything that changes how the site looks are shown to the owner before they are built. [docs/design.md](docs/design.md) is the design system.
