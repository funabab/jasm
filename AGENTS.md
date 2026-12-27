# Working on JASM

JASM plays J2ME phone games in a browser tab. The emulator is written in Blood and compiled to WebAssembly (`core/`, `wasm/`); the website around it is Astro and TypeScript (`web/`). The site is static, has no server of its own, and holds no games. [README.md](README.md) explains how everything works.

## Before you say it is done

1. `npm install` once, here and in `web/`. It also switches on the check before every commit.
   `npm run format` lays out what you wrote. Do it before you commit, and never lay out by hand.
2. `node tools/verify.ts quick` takes seconds. Every commit runs it; do not go around it with `--no-verify`.
3. `node tools/verify.ts full` takes minutes: it builds the site and plays it in Chrome. Run it before you push and before you report a change as finished: GitHub does not repeat it. Its line `timing` needs a computer that does nothing else.
4. A bug gets a test that fails before the fix and passes after it.
5. GitHub runs `node tools/verify.ts ci` for a pull request: whether everything works, in about two minutes, since its minutes cost money. What is about looks, animation, layout or time stays in `full`. A new browser part joins `WORKS` in `tools/verify.ts` only if it is short and guards something a visitor would lose.
6. When a check fails, mend the cause. That goes for the linter and the types too (`.oxlintrc.jsonc`, `tsconfig.base.json`): no `oxlint-disable`, no `@ts-ignore`, and look at what `--fix` did, for it may change what the code does. Change a limit, a test or a rule only when the owner agreed to it, and say so in the commit.

## Where things are

| Folder | What |
| --- | --- |
| `core/` | the emulator: `translate`, `exec`, `sched`, `heap`, `nat_*` (the Java classes' native part); `api/*.api` declares the classes |
| `wasm/abi.blood` | the 26 functions a host calls |
| `web/js/` | the browser host: workers, picture, sound, storage, downloads. Knows nothing of the pages |
| `web/src/` | the pages: `landing/`, `play/` (library and game view), `components/`, `styles/` |
| `web/catalog/` | the list of games, written by `tools/library/build.sh` |
| `native/`, `cli/` | the macOS player and the command line |
| `tests/web/` | unit tests, `node --test`; `tests/*.java` are games made for testing |
| `tests/browser/run.ts`, `tools/app/` | the browser test: one `part(...)` for each thing a visitor does, `visit.ts` for what they share, `page.ts` for what they have inside a page (`el('#q')`) |

`web/js/` never imports from `web/src/`.

## Types

- No `any`, and no `as` except `as const`: nothing has a type because somebody said so. What comes from storage, the net, a file or JSON is `unknown` until a guard of `web/src/shared/guards.ts` has looked at it.
- A tool or test takes what has to be there with `must(x, 'what')` and its command line with `Args` (`tools/lib/args.ts`), and reads the list with `tools/library/list.ts`.
- What the page and its workers say to each other is in `web/src/emulator/messages.ts`, what is known of a game in `web/src/emulator/games/game.ts`, the emulator's functions in `web/src/emulator/machine/abi.ts`.
- `Player` and `Showcase` tell their news with `on(what, f)` (`web/src/shared/events.ts`); each kind of news has its type.
- A promise that is not awaited says `void`. Look first at what happens when it fails: somebody has to hear of it.
- `x[i]!` only in loops over pixels, samples and guest memory, in the files `.oxlintrc.jsonc` names.
- The types are crossed out, not compiled; Node runs `tools/` and `tests/web/` as they stand: no `enum`, no `namespace`, no parameter properties.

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
| `core/`, `wasm/` | `sh tools/emulator/build-wasm.sh` to try it, `node tools/verify.ts release`; then a release of the emulator (README, "The emulator's releases"). Until then the site does not build, on purpose |
| An opcode, an address in guest memory, a `jm_` function | the same numbers in `web/src/emulator/machine/translator/opcodes.ts`, `web/src/emulator/machine/translator/guest-layout.ts` and `web/src/emulator/machine/abi.ts`. `tests/unit/emulator-constants.test.ts` compares them |
| `core/api/*.api` | `python3 tools/emulator/generate_api.py`, never `core/gen_api.blood` itself |
| A setting (`web/src/player/settings.ts`) | its line in `MAY`, which says what a stored value may be, and `tests/unit/settings.test.ts`. An older value has to become a valid one |
| What the finder looks for (`web/src/emulator/discovery/preview-finder.ts`, `finder-worker.ts`, `opening.ts`) | raise `V` in `finder.ts`, or browsers keep the old pictures |
| How share pictures look (`tools/library/card.html`) | raise `LOOK` in `web/src/build/share-picture-name.ts` |
| The place of the first game's name (`measure()` in `play/library.ts`) | `web/src/player/early-layout.js`, which does the same before the page is ready |
| What can go wrong on the way to a game | a kind in `web/src/shared/errors.ts`, words in `web/src/player/error-messages.ts`, `tests/unit/errors.test.ts`, and the parts `archive down`, `site down`, `keeps nothing`, `stuck` of `tests/browser/run.ts` |
| A colour | `web/src/styles/tokens.css` |
| Figures on the landing page | `docs/benchmarks.md` and `web/src/data/benchmarks.json`, both |
| A function a host has to answer | `docs/ports.md`, and `native/ports.m` where macOS can do it |

These are served as they are written, so they are JavaScript with their types in comments: `web/src/player/early-layout.js`, `web/src/service-worker/service-worker.js`, `web/src/emulator/audio/audio-worklet.js`.

## Things that go wrong here

- **Everything waits for something.** After each `await` the visitor may have left the game or opened another. `play.ts` counts visits and starts (`visit`, `starts`): keep what came in a local variable, ask whether it is still wanted, and only then store it.
- **Everything can fail, and the visitor has to be told what did.** An error gets its kind where it happens (`Trouble` in `web/src/shared/errors.ts`) and its words in `web/src/player/error-messages.ts`; an error without one says only that the game did not start. Files of this site are fetched with `part` or `json`, which give up after a while and check what came. Saves and moments are written with `precious` (`keep.ts`), which makes room for them. A worker may be stuck for good, so nothing waits for it without an end.
- **Several may ask for one thing.** Downloads (`keep.ts`) and searches (`finder.ts`) are shared. One that loses interest must not end it for the others.
- **Chrome is not all.** Safari has frozen, crashed and shown an empty page where Chrome was fine, and browsers with a profile on disk behave in other ways than those that keep it in memory (`disk: true` in `app.ts`).
- **A test that waits a fixed time** fails on a busy computer. Wait for what should happen: `p.until(...)`, `p.playing()`.

## What the owner cares about

- Every control can be reached with a keyboard, by touch and with a controller alone. The focus is shown in the shape of the control.
- Nothing floats over the game, and nothing hides the arrows or the digits on a phone.
- Library games start at their beginning, or where the visitor left them. Only the landing page skips menus.
- One entry per game in the list, with its languages inside it. Games for adults stay, with a warning.
- Visitors read "JASM". "Bloody JASM" is only in the snake's letters at the foot of the landing page and in this repository.
- The site promises only what a visitor gets. Short sentences, facts, figures; no em dashes.
- New features and anything that changes how the site looks are shown to the owner before they are built. [docs/design.md](docs/design.md) is the design system.

More: [docs/ports.md](docs/ports.md) for writing a host, [docs/parity.md](docs/parity.md) for what matches J2ME-Loader, [docs/benchmarks.md](docs/benchmarks.md) for speed.
