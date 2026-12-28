# The package for other websites

`sdk/` becomes the npm package `jasm-player`: a player that a developer puts on a page of their own, the same player in a frame from jasmplayer.devfunsho.me, and the command `npx jasm-player game.jar`. Those developers read [the docs on the site](website.md#the-docs), whose texts are in `web/src/docs/pages/`; [sdk/README.md](../sdk/README.md) is the short version that npm shows. This page is for whoever changes the package.

It is built from the site's own [browser host](browser-host.md): the same worker, translator, picture, sound, touch keys and controllers. What is new in `sdk/src/` is the player around them, and that nothing is taken for granted about the page. The play page of the site has a look of its own and does not use this player; the docs do, straight from the source.

## What it promises

- Nothing starts, downloads or is stored without the developer or the visitor asking for it. A game waits for Play unless `autoplay` is set.
- Nothing is kept without the option `storage`. `browserStorage()` keeps in the visitor's browser; a developer may pass four functions of their own instead.
- Everything can be restyled by an ordinary class rule.
- Several players run on one page, each with its own settings, sound and keys. Keys go to the player that has the focus, a controller to the one used last.
- Loading the package on a server does nothing and fails at nothing.
- There is no list of games in it, and it asks no server for anything but its own files and the game it was given.

## Parts

| Folder or file | What |
| --- | --- |
| `types.ts` | everything a developer can name: options, settings, events, errors |
| `create-player.ts`, `player-element.ts` | the player's methods, and the element `<jasm-player>` |
| `player/core.ts` | the states of a player and what leads from one to the next |
| `player/view.ts`, `layout.ts`, `cover.ts`, `toolbar.ts`, `settings-panel.ts` | what is seen |
| `player/keeper.ts` | what is stored under which name |
| `player/player.css`, `letters.css` | the look; the phone's own screens bring `phone-screens.css` of the host |
| `files/` | stand in place of `web/src/emulator/files/`: where the workers, the emulator and the sound worklet are |
| `attribute-options.ts` | the attributes of `<jasm-player>` and of the iframe's address |
| `embed/` | the player in a frame, see [below](#in-a-frame) |
| `command/` | `npx jasm-player`, see [below](#the-command) |
| `frameworks/` | React, Vue, Svelte and Angular, each a thin layer over `mounted-player.ts` |

## Building

`node sdk/build/build.ts` writes `sdk/dist/` in about three seconds: `index.js` for bundlers, `jasm.js` as a plain script with the global `JASM`, one file for each framework, the types, `player.css` and the folder `files/`. The package has its own `node_modules` because Angular's compiler needs an older TypeScript than the site. `lightningcss` alone comes from the root, since the site's build makes the player's styles too (`built-parts.ts`).

- `files/` is found from the address of `index.js`. Bundlers copy a file only when they see `new URL('./files/…', import.meta.url)` written out, so the build turns the templates that the minifier makes back into plain strings.
- Browsers refuse a worker from another server. When the package itself comes from one, such as a CDN, a small `blob:` module on the page imports the worker. This is decided by comparing addresses beforehand: Safari and Firefox tell of the refusal only later, as an error without a reason.
- In a frame with `sandbox`, Chrome starts no module worker at all. There a plain worker imports the module and holds back what arrives before it is ready.
- `react.js` begins with `"use client"`, or Next refuses it.

Tried with Vite 5, 6, 7 and 8, webpack 5, Next 16 with both of its bundlers, Nuxt 4, SvelteKit 3 and Angular 22, developing and built, in Chrome, Safari's engine and Firefox. Two need help, and the error message says which: Vite 5 to 7 must not bundle the package beforehand (`optimizeDeps.exclude`), and Angular's build does not copy files, so they are copied to a folder that `setFilesFolder` names.

## Styles

A rule of the page such as `button { padding: 2em }` must not reach the player, and one class of the developer must be enough to change it. So `sdk/build/style-sheet.ts` rewrites every selector to `:where(SELECTOR):not(x y z)`. It then weighs as much as three elements: more than the page's rules for elements, less than any class.

- All rules weigh the same, so the order in the file decides between them: `player.css`, then `phone-screens.css`, then `letters.css`.
- A cascade layer would have been shorter, but every rule of a page outside of layers beats one inside, also `button { … }`.
- The styles of Tailwind 4 are in layers and so lose against the player. A developer writes such a rule outside of a layer.
- The styles arrive as a constructed style sheet, which a policy without inline styles allows and which works in a shadow root. `styles: false` leaves them out; then `player.css` is loaded by the page.
- Lengths in `phone-screens.css` are turned from `rem` into pixels, since a page may have another size there.
- The class names and the variables `--jasm-…` are used by developers and can only be renamed in a new major version.

## Settings

The developer's `settings` are where a visitor begins. What the visitor chooses, or `changeSettings` sets, wins from then on and is stored. When the developer changes an option, only the settings that differ are taken over, so that a page drawn again does not undo a visitor's choice.

A choice is written as a change to what is stored, never as the whole. A player that has not read the storage yet, or a second one on the page, would otherwise remove what others stored.

`turn`, `screen`, `phone`, `speed`, `frameRate` and `program` belong to one game, all others to all games. `screen`, `phone` and `program` work from the next start on, and the panel offers that start.

## What is stored

| Name | What |
| --- | --- |
| `settings` | what the visitor chose for all games, JSON |
| `GAME/settings` | the same for one game |
| `GAME/screen` | the screen size that was found out |
| `GAME/save` | the game's own save |
| `GAME/moments/TIME/note`, `picture`, `memory` | a saved moment |

`GAME` is the option `gameId`, or a number made from the bytes of the JAR. These names are in visitors' browsers and developers' databases and cannot be renamed. A moment is written memory first and its note last, so one that was interrupted is never listed. A moment opens only in the version of the emulator that made it.

A save that cannot be read is never written over: the game runs, the visitor is told, and nothing is stored until the page is loaded again.

## In a frame

`node sdk/build/site.ts` takes the built package and writes `sdk/dist-site/`, the files for jasmplayer.devfunsho.me: the frame's page and script, `embed.js` with the element, and the player's files in a folder named after their content, which browsers may keep for a year. `sdk/embed/_headers` has the headers. The address without a path leads to the docs. Its policy names the address of the site beside `'self'`, which does not count in a sandboxed frame.

There are two ways in, and both end in the same player:

- **An iframe alone.** Everything comes from its address. `website-around.ts` finds the website around it (`ancestorOrigins`, or the referrer in Firefox) and takes only a path on it, without cookies and without redirects. The website's server has to allow our address to read the file, so nobody can use the frame to play what a server did not offer. Opened outside of a website it plays nothing. This is the only place where an address may name a JAR.
- **`embed.js`.** The element is called `<jasm-player>` like the one of the package and has the same attributes, methods and events (`JasmPlayerElement` in `types.ts`), so a page can change from one to the other. Whichever script comes first gets the name. It loads the game itself, on its own website, and hands the bytes over. So it needs no header.

The two sides of `embed.js` talk through a `MessagePort` (`line.ts`): questions with a number and an answer, and news without one. The frame asks for the game and the storage; the element asks for the methods. Errors keep their code on the way. The frame checks everything it receives, since any website may be on the other side.

The frame stores nothing itself. With `saves` the element answers for the storage, so saves lie on the website's own address, where the package would put them too.

## The command

`command/main.ts` reads the file, starts a server on 127.0.0.1 and opens a browser window without an address bar (`--app`) with a profile of its own in the temporary folder. The profile is removed at the end; the visitor's own browser is not touched. The page it shows is `command/page.ts` with the package's own `index.js`.

- The address has a free port and a random part. The server answers nothing without it, and nothing with another `Host`, so other websites cannot reach the game or the saves.
- The port differs each time, so saves cannot be kept in the browser. `saves-folder.ts` writes each one as a file: beside the old one first, then in its place. For the same reason a game is not offered its own files (`allow: ['files']`).
- The page holds a connection open. When it has been gone for a second and a half, the window counts as closed. The browser's process is no sign: on a Mac it goes on without windows.
- When no browser is found, or the one found ends before it asked for the page, the system opens the address in a tab.

Tried on a Mac with Chrome. Windows has not been tried; Linux runs the tests with a stand-in for the browser.

## What has to change together

| Change | Also |
| --- | --- |
| An option (`PlayerOptions`) | `frameworks/option-names.ts`, the inputs of `angular.ts`, `attribute-options.ts`, `play-for-website.ts`, its page in the docs |
| A method of `<jasm-player>` | `JasmPlayerElement` in `types.ts`, `player-element.ts`, `framed-player-element.ts` with `play-for-website.ts`, its page in the docs |
| An event (`PlayerEvents`) | `mounted-player.ts`, `vue.ts`, `angular.ts`, `player-element.ts`, `play-for-website.ts`, its page in the docs |
| A setting (`PlayerSettings`) | its value and guard in `player/settings/values.ts`, its row in the panel, its page in the docs |
| An error (`JasmErrorCode`) | its words in `player/errors.ts`, `tests/sdk/parts/failures.ts`, its page in the docs |
| A file in `web/src/emulator/files/` | the one of the same name in `sdk/src/files/`, and `sdk/build/build.ts` |

[testing.md](testing.md#the-packages-test) says how it is tested.
