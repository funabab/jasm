# Tests

[development.md](development.md#checks) has the one command that runs them all.

## Where a test belongs

- A rule that needs no page is a unit test in `tests/unit/`, run by Node as it stands. What needs a page is a check in `tests/browser/parts/`. What needs only the emulator is in `tests/emulator/`. Tests of the core are in `core/NAME_tests.blood` beside `core/NAME.blood`; a struct whose methods they call has to be `pub`, since private methods end at the file. Before a new one is written, look whether a larger run already goes through the same code.
- `tests/lib/` is shared by all of them: `Checklist` prints and counts, `eventually` waits, `TestPhone` plays a JAR in Node without a page, `openSourceSite` serves `web/` and `tests/` to Chrome without a server.
- `tests/unit/emulator-constants.test.ts` reads the Blood source, `generate_api.py` and the TypeScript as text. A constant that is written in another way (another indent, a sum in place of a number) is not found, and the test says so by a missing name.

## The commands

| What | Command |
| --- | --- |
| Unit tests | `npm test` for the website and the package (`tests/unit/`), `blood test` for the emulator |
| The class library, from a MIDlet run in the emulator. It is played four times: with a test host that has a network, files, a camera and Bluetooth, with a host that has none, and with none in the browser build, interpreted and then with all its code translated | `python3 tests/emulator/class_library.py`; `--browser` plays only the browser build and needs no Blood |
| A real host: files and the camera in headless Chrome | `python3 tests/emulator/class_library.py --probe .blood/probe.jar`, then `node tests/browser/host-requests.ts .blood/probe.jar` |
| The phone's own screens, shown by a host and drawn by the core | `python3 tests/emulator/class_library.py --screens .blood/screens.jar`, then `node tests/emulator/phone-screens.ts .blood/screens.jar [OUT.png]` |
| Typing into a game's own name entry: found, found only there, and every letter as typed | `python3 tests/emulator/class_library.py --letters .blood/letters.jar`, then `node tests/emulator/text-entry.ts .blood/letters.jar` |
| AMR and SMAF decoding, against OpenCORE and ffmpeg (`brew install opencore-amr ffmpeg`) | `python3 tests/emulator/sound_decoders.py [FILE.amr FILE.mmf ...]` |
| Pictures, against Pillow | `python3 tests/emulator/image_decoders.py .blood/jasm` |
| Damaged games: none may crash the emulator or keep it busy for good | `node tests/emulator/damaged-games.ts [--seconds N] [GAME.jar...]`; `--case NUMBER --keep FILE.jar` makes one of the damaged files again |
| The built site: every page, links, files of one's own, everything by controller alone, play without a connection, and that games come from nowhere but the list | `node tests/browser/run.ts [--shots DIR] [--only NAME]` with `node tools/website/serve.ts 8123` running and the JARs of screens and letters made as above |
| The package `jasm-player`, on a small website of its own | `node tests/sdk/run.ts [--in chrome,safari,firefox] [--only NAME] [--shots DIR]` after `npm run build --prefix sdk`, with the JARs of screens and letters made as above |
| What the browser keeps of downloads | `node tests/browser/download-cache.ts`, with the same server |
| The upscalers: each against its author's own code, their speed, and what the player does on a device too slow for them | `node tests/browser/upscaler-accuracy.ts [PICTURE.png...]` |

`tests/emulator/class_library.py` compiles with a JDK (`JAVA_HOME`, or the newest one macOS knows). No game is ever run on a real Java machine.

The games made for testing, in `tests/games/`:

- The tests read what these games print, word for word. Change the reader in `tests/emulator/` together with a text.
- `Bench` warms up as long as it measures and prints the better of two rounds. It reads a pixel back, since an emulator that draws late would otherwise measure nothing. `scene` draws into a picture, because emulators slow down what goes to the screen. `Bench-Millis` and `Bench-Only` in the manifest set the time and choose the parts.
- `Reply` turns its upper half over at each key press, and its bar moves 30 times a second. The delay from key to picture is measured on it from outside.
- `Letters` has two keypads. On key 1 a key gives its letters first and `#` rubs out; on key 2 the digit comes first and the clear key rubs out.
- `Checks` is played with and without the host's help, and is put aside and brought back while it runs.

Two of the unit tests' ways:

- `tests/unit/catalog.test.ts` reads `archive.json` without the site's guards on purpose: the guards drop fields that are wrong, and the test is there to find those.
- `installFakeIndexedDb` in `tests/unit/browser-storage.ts` takes a delay for each read, so a test can let two reads finish in the wrong order.

## The browser test

- `tests/browser/run.ts` lists the parts, `runner.ts` plays them, several at once, each in a browser context of its own. A part is `part(name, options, play)`; `play` gets the visitor, `check` and the context. The name is what `--only` takes.
- `visitor.ts` has what a visitor does (`openGame`, `leaveGame`, `openSettings`), `page-helpers.ts` what can be used inside a page (`el`, `els`, `focused`). A function that is given to `evaluate` or `until` is sent to the page as text: it sees nothing of the file it stands in, only its argument and these helpers.
- `import('/raw/src/...')` inside a page loads the module from `web/src` as it is now, not from the build. So such a check mixes the built page with the current source: after a change in `web/src`, build first.
- Every part ends with two checks of its own: nothing was asked of another host, and there was no error on the page. A part that causes errors on purpose sets `mayThrow`, `mayMissFiles` or `mayBreakPolicy`.
- `FakeArchive` answers in place of the Internet Archive and gives Red Route for every game. It writes Red Route's fingerprint into the lists on their way to the page, because the player refuses a file that is not the one on the list. Two different files are needed where a test has to see which game runs (`gameWithAnotherFile`, and every other language of a game).
- `watchGameWorkers` tells how a game was started (its beginning, a recorded opening, where it was left) and which keys reached it. It has to be called before the first page is opened. So has `FakeController.bring`.
- The parts with `serviceWorkers: 'block'` change answers of the site with `context.route`. A service worker would answer before that.

## Other browsers

Safari has frozen, crashed and shown an empty page where Chrome was fine; `node tools/verify.ts release` runs its engine. Browsers with a profile on disk behave in other ways than those that keep it in memory (`hasProfileOnDisk` in `tests/browser/browsers.ts`).

## Waiting

- `until` asks again and again with `evaluate`. Do not use Playwright's `waitForFunction` with an `async` function: this version takes the promise itself for a yes, and the check always passes.
- The settings are still drawn while they go. `isVisible('#panel')` is true for 300 ms after they were closed, so ask `settingsAreOpen()`.
- `gameStarts()` is true at once when a game was running already. For a game that starts again (another language, Start over) use `startsAgainAfter(action)`, which waits for the cover to come first.
- `clickInBar` moves the mouse and gives the button the focus first, since the bar of the game hides after a while.
- `FakeController.press` waits until the page has read the controller. The page reads it once a frame, so a press that is shorter is lost.
- A fixed wait is left only where a check says that something does not happen, or where time itself is measured. It has a name that says which.
- `PATIENCE_MS` is longer on a small computer. Give no shorter time of your own unless the time is what is tested.

## The package's test

- `tests/sdk/site.ts` is three servers: the website, another one, so that a page can take the package from there, and jasmplayer.devfunsho.me with the headers of `sdk/embed/_headers`. `/frame?NAME=VALUE` is a page with an iframe that has these attributes, `/embed?NAME=VALUE` one with `<jasm-player>` from `embed.js`. `/strict` has a policy without inline styles or `blob:` workers. `/closed/` answers without the header that lets another website read it.
- A part gets `visit()` for a page with the package in `JASM`, and `play()` for a running player in `firstPlayer`.
- The parts of the command start `sdk/dist/command.js` with a home folder of their own and `pretend-browser.ts` as the browser. It notes the address, and the test opens it in the browser under test.
- Every part has a browser of its own. Firefox can stop for good when games draw in several of its windows, and with one browser for all, the four parts running then failed together. Several players on one page do not do it, so close a page that still plays before the next one is opened.
- A browser that stops answering ends a part after a minute.
- Firefox with more than four parts at once is slow enough to fail. Run its parts in one process.

## What verify runs

- `tools/verify.ts` reads the command line. The table is in `tools/verify/checks.ts`: name, level, what to do when it fails, and which check it waits for (`after`). A check returns one line for its result or throws.
- `after` is for the order, mostly so that heavy checks do not run beside each other. A check is left out only when `build` failed before it, or `java` right before it.
- The job in `.github/workflows/site.yml` installs only what `web/` needs. What `tools/verify/` imports at its top must not need a package from the repository's own `node_modules`.
- The parts for GitHub and the parts that measure time are two lists in `tools/verify/browser-checks.ts`. Those that measure time need a computer that does nothing else, run alone after all others, and once more if they fail; then the line says what failed the first time. `run.ts` stops when a list names a part that is gone.
- The other checks read three things from the output of `tests/browser/run.ts`: the last line, the lines that begin with `left out`, and `ok ` or `FAIL` at the start of a line.
- `checkPages` looks for scripts that import the file of a worker. Safari runs such a file a second time, and that copy has no game. Vite does this when a module that the worker loads later shares code with the worker's own file.

## The emulator's tests

- `class_library.py` compiles `tests/games/*.java` against empty classes that `java_stubs.py` writes from `core/api/*.api`. A method that is missing there is an error of the compiler, not of the emulator. `test_jars.py` changes the version in the class files to the one phones knew, since other emulators refuse later ones.
- A new game that is not part of `Checks` goes into `GAMES_ALONE` in `test_jars.py`; that also gives it an option of the command line and keeps its classes out of the JAR of `Checks`.
- The browser build leaves out what a page can never do. So `class-library.ts` plays it with a host that offers nothing, and the same checks have to pass as in the command-line build with `--host 0`.
- In `damaged-games/damage.ts` a number gives the same file only as long as the random numbers are drawn in the same order. A new kind of damage, or one drawn earlier, gives every number another file; numbers in old reports then mean nothing. The first eight numbers are made by hand.
- `trial.ts` plays in a worker, because a call that never returns can only be ended from outside. The step the worker is at is kept in shared memory for the same reason.
- `text-entry.ts` tries each name entry three times, at different distances from the frames of the game. A wait that is too short in `letter-typing.ts` often fails at only one of them.
- `phone-screens.ts` with a second file name draws all screens into a picture, to compare before and after a change of the core.
- `sound_decoders.py`: OpenCORE drops the last three bits of every sample, an error of about 3. A quiet file therefore has few decibels and is right all the same; that is what `TOLERATED_SQUARED_ERROR` is for. ffmpeg reads only the recording in a SMAF file and not its sequence, so a pause before it is ours alone.

## Pictures and sound against others

- `tests/browser/upscaler-accuracy.ts` compares ScaleFX, xBR, Super-xBR and OmniScale with the shaders of their authors, which it fetches and rewrites for WebGL 2 (`upscaler-accuracy/shader-text.ts`). At odd scales it makes the picture a little larger until its size has no small divisor. Otherwise dots of the screen lie exactly between two texels, and both answers are right. Run it after every change in `web/src/emulator/picture`.
- `upscaler-accuracy.ts` reaches into private fields of `WebGlPicture` (`OpenedPicture` in `opened-picture.ts`). A rename there does not show in the types, only when it runs.
- `image_decoders.py` and `sound_decoders.py` are the check `decoders` in `release`. Without Pillow, OpenCORE or ffmpeg the line says `left out`.
