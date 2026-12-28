# Working on JASM

JASM plays J2ME phone games in a browser tab. The emulator is written in Blood and compiled to WebAssembly; the website is Astro and TypeScript, static, without a server, and holds no games.

## Read first

Read the document of the part you change. When your change makes it wrong, correct it in the same commit.

| Part | Document |
| --- | --- |
| how it fits together, what is in which folder | [docs/README.md](docs/README.md) |
| `core/`, `wasm/`, `cli/` | [docs/emulator.md](docs/emulator.md) |
| `core/nat_*`, `core/api/` | [docs/java-classes.md](docs/java-classes.md), [docs/parity.md](docs/parity.md) |
| `native/`, what a host answers | [docs/ports.md](docs/ports.md) |
| `web/src/emulator/machine/` | [docs/translator.md](docs/translator.md) |
| `web/src/emulator/`, `web/src/shared/` | [docs/browser-host.md](docs/browser-host.md) |
| `web/src/pages/`, `build/`, `service-worker/`, errors | [docs/website.md](docs/website.md) |
| `web/src/landing/` | [docs/landing-page.md](docs/landing-page.md) |
| `web/src/player/library/`, `interface/` | [docs/library-page.md](docs/library-page.md) |
| `web/src/player/game/`, settings | [docs/game-view.md](docs/game-view.md) |
| how anything looks, words on the site | [docs/design.md](docs/design.md) |
| `sdk/` | [docs/sdk.md](docs/sdk.md) |
| `web/src/docs/` | [docs/website.md](docs/website.md#the-docs) |
| `tools/library/`, `web/catalog/` | [docs/library.md](docs/library.md) |
| `tests/` | [docs/testing.md](docs/testing.md) |
| `tools/`, types, lint, releases | [docs/development.md](docs/development.md) |
| speed and size | [docs/benchmarks.md](docs/benchmarks.md) |

Some changes need a second one elsewhere: [docs/development.md](docs/development.md#what-has-to-change-together) lists them.

## Commands

```sh
npm install                   # once, here, in web/ and in sdk/
npm run format                # before every commit; never lay out by hand
node tools/verify.ts quick    # seconds; every commit runs it, never use --no-verify
node tools/verify.ts full     # minutes; before a push and before you call a change finished
```

## Code

- A bug gets a test that fails before the fix and passes after it.
- When a check fails, mend the cause. No `oxlint-disable`, no `@ts-ignore`. A limit, a test or a rule changes only when the owner agreed; say so in the commit.
- No `any`, and no `as` except `as const`. What comes from storage, the net, a file or JSON is `unknown` until a guard of `web/src/shared/guards.ts` has looked at it.
- After an `await` the visitor may be elsewhere, and everything can fail: the visitor has to be told what did.
- A file has one purpose and at most about 500 lines. Names are whole words that say what a thing is. Look in `web/src/shared/` and `tools/lib/` before you write a helper. Remove what nothing uses.

## No comments

Write none, in any language; the checks refuse them. Let a name say it. A reason the code cannot show goes into the document of that part, in a sentence or two. [Exceptions](docs/development.md#comments) are rare and need the owner.

## Never

- Commit a game, a picture of one, or a file of more than a megabyte. Tests use our own game, `web/demo/red-route.jar`.
- Let an address load a JAR, or allow another server for games. The one exception is the [frame for other websites](docs/sdk.md#in-a-frame), which plays only games of the website around it.
- Delete or overwrite saves, moments or files a visitor added. Write the new one first, then remove the old.
- Edit `web/catalog/archive.json` by hand, or change the address of a game.
- Let the emulator reach a megabyte, or add a package that visitors download.
- Run two Blood builds at once.

## Ask the owner first

- Before you publish, make a release or push to `main`.
- Before you build something new or change how the site looks: show it first.

Whatever you build works with a keyboard, by touch and with a controller alone. Visitors read "JASM", never "Bloody JASM". Texts are short sentences with facts, promise only what a visitor gets, and have no em dashes.
