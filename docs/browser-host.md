# The browser host

The TypeScript that plays one game in a page and brings games to it: `web/src/emulator/` and `web/src/shared/`. It knows nothing of the pages; the linter refuses an import from them. The package for other websites is built from it too ([sdk.md](sdk.md)), so nothing in it may take for granted that a page has only one player. Paths below begin in `web/src/emulator/`, those with `shared/` in `web/src/shared/`.

The translator and the emulator's memory are in [translator.md](translator.md). What a game asks of a host, and what a page can offer, is in [ports.md](ports.md).

## Contents

- Playing: [the worker](#a-game-runs-in-its-own-worker), [turns](#turns), [out of sight](#out-of-sight), [openings](#openings-and-demonstrations), [the picture](#the-picture-on-its-way-to-the-page), [upscalers](#upscalers), [shaders](#shaders), [sound](#sound), [keys](#keys), [controllers](#controllers), [the phone's own screens](#the-phones-own-screens), [typing](#typing-in-a-games-own-name-entry), [files and camera](#files-and-camera)
- Finding out about a game: [same clock, same portions](#same-clock-same-portions), [previews](#previews), [screen sizes](#which-screen-a-game-was-made-for), [the showcase](#the-showcase)
- Getting and keeping games: [downloads](#downloads), [IndexedDB](#indexeddb), [stored names](#stored-names), [folders](#folders)

## A game runs in its own worker

`Player` (`player/player.ts`) starts one worker for each game. It plays that game and is then ended; `Player` never opens a second game in it.

Nothing sent before `open` may overtake it. Whether the browser has a camera takes a moment to find out, and the game has to know from its first instruction. Until then messages wait in `messagesBehindOpen`.

The worker (`workers/player-worker.ts`) handles its messages one after the other. `init` fetches the emulator and `open` takes a while, and what comes in between has to wait for both. A file that cannot start is answered with its fault instead of `opened`, before anything is drawn: the page shows a game 400 ms after `opened`, and drawing can take longer than that.

The page asks the worker for a sign of life every second. It counts the questions without an answer and does not measure time, because a computer that slept proves nothing. After 12 of them a game counts as stuck, while it opens after 40, since a slow phone needs long for that. A worker that is silent for more than two seconds gets half a second for any other request, so that a visitor who leaves is not kept waiting.

A worker error without a message means that its script did not arrive. An error with a message is a crash of the emulator. After a crash its memory may hold anything, so nothing of it is saved (`endAfterCrash`).

The language a game is told follows the browser, as J2ME-Loader takes the phone's. While an opening runs it is always English, because the openings were recorded that way. Most phones say `de-DE`, and a game is told that. Nokia's games look for `lang.de` and `lang.fr` beside `lang.es-ES`, and speak English to a phone that says `de-DE`. So `localeOf` (`machine/locale.ts`) reads the names of the files in the JAR first.

`PlayerOptions.abilities` are the bits of [ports.md](ports.md#the-four-calls). The page offers files and the camera, and the phone's own screens only when `showsPhoneScreens` is set. Games that name no `filesFolder` share one.

## Turns

A game works in turns (`runTurn` in `workers/player-worker.ts`). A turn brings the game up to the present, shows what it drew, passes on its sound and decides when to look again. Nothing depends on the refresh rate of the display.

`WorkPacer` (`workers/work-pacer.ts`) hands out work in portions, counted in calls and loops:

- A portion has to take about a millisecond on this device, whatever the game does with it, since one call may draw a dot or the whole screen. So it doubles when the last one took less than 0.6 ms and is halved when it took more than 2.
- 20,000 units for each millisecond of the phone is several times what a fast phone managed. A game gets that much as long as the device keeps up. On a slower device it gets less, and then runs as on a slower phone, but on time and with its sound whole.
- A game that wants more than 20,000 units gets it only while it uses less than a tenth of a processor. Many games wait by going round in a circle, and that would empty a battery. With `mayUseFullCpu` the limit is 95%.
- A portion is never larger than 20,000 units. Without that limit it grew to a million while a game waited, and the next screen to load ran in one piece: 77 ms on a busy laptop, and the sound broke off.
- A turn ends after 12 ms so that keys are heard. What it did not get to is left to the next turns (`TurnClock`, `workers/turn-clock.ts`), or the speaker would never get the sound of that time.

With Chrome slowed four times this took JBall from 18% of real time and 9 pictures a second to 100% and 37; at six times, God of War: Betrayal from 65% to 96%. Slowed Chrome is a stand-in; [benchmarks.md](benchmarks.md) has numbers from a phone.

A pause that the game did not ask for, such as a breakpoint or a busy tab, is not caught up with. At most 80 ms more than the planned sleep are played. A key ends a sleep early, and the time slept until then still counts.

Timers under 4 ms cannot be relied on. `WakeTimer` uses the next picture of the display for those, or 20 ms when none comes, and a `MessageChannel` to go on at once. A hidden page gets no pictures, so there it uses the timer.

While sound plays, the worker wakes at least every 12 ms, or the speaker would run dry.

## Out of sight

A hidden game is told so in the way a phone tells it of a call (`Machine.isAside`). It gets a tenth of a second of its own time to react before it stands still, and its save is written out first.

## Openings and demonstrations

An opening (`Opening` in `discovery/game-opening.ts`) runs out of sight before the first picture. It has `keys` and `until`, the way into play, then `again`, pressed every `span` ms, `rounds` times: the game goes on by itself until somebody plays. After the rounds it returns to the moment where play began, since the game would be lost by then. The first key, touch or act on a phone screen ends this, which is the `takenOver` event.

Reading the vibration takes it away. After an opening and after typing letters it is read once and dropped, so that nobody feels what happened out of sight.

## The picture on its way to the page

Drawing happens in the worker, on a canvas the page gave it. Safari 17.5 loses such a picture as soon as something beside the canvas changes: the screen went black at a pause, and sometimes at a key. There the worker draws on its own canvas and sends finished pictures as `showPicture`.

Two pictures at most are on the way at once. If the page is busy, only the latest one waits (`PictureOutput`).

`firstPicture` comes when the screen shows more than one colour. `detailedPicture` comes when it shows at least six, because many games open on a black screen or one line of text.

Pixels from the emulator are blue first. `copyBgraAsRgba` (`shared/pixels.ts`) turns them round for the canvas. The shaders read them as they are.

## Upscalers

`picture/upscaler-options.ts` lists eight. Their names are kept in visitors' settings; one that is not known becomes the first of the list.

`picture/game-picture.ts` picks WebGL 2 or, without it, `PlainPicture`. Safari 16.4 draws in workers in two dimensions only. All upscalers but ArtCNN ask for the graphics card that uses less power.

An upscaler may take 90% of the time between two frames of the game, and never more than 30 ms. One that takes longer gives way to the next lighter one (`LIGHTER_UPSCALER` in `picture/webgl-picture.ts`). It is tried again after a minute, then after four, then sixteen. A new size of the canvas or of the game's picture forgets this. The first three measurements include its preparation and do not count. After that the middle one of seven counts, so that something else on the card for a moment does no harm.

Shaders are compiled while the game goes on. Until they are ready the picture keeps the upscaler it has, or shows plain pixels. After a reset of the graphics card everything is made again, and the last frame is drawn again.

ArtCNN is loaded only when it is chosen. `picture/artcnn.ts` must not import a value from a file that the worker also uses. In the built site that would be an import of the worker's own file, and Safari would then run the worker a second time. So it gets `shaderHeader` and the enlarging shader as arguments.

## Shaders

A pass (`Pass` in `picture/upscalers.ts`) draws into textures of a multiple of the game's size, or, without `outputs`, on the canvas. `game` is always the picture of the game. `isNeeded` leaves a pass out by how many times larger the canvas is. In every shader `p` is the texel that `T()` and `G()` count from, and `AT` is the place in the game's picture that this pixel of the screen shows.

ScaleFX, xBR, Super-xBR and OmniScale are written again from their authors' sources, with the same decisions and numbers. Reads and sums that change nothing were left out. What differs are sums that end in a tie and are rounded the other way. `node tests/browser/upscaler-accuracy.ts` compares each with its author's code.

- **ScaleFX** uses the preset `scalefx-hybrid`: threshold 0.5, corners filtered, no filter anti-aliasing, reverse anti-aliasing 2.0. Its first two passes need floating point. The pass `EDGE_LEVELS` says for each ninth of a texel which texel it shows: 0 itself, 1 and 2 left, 3 and 4 right, 5 and 6 up, 7 and 8 down.
- **xBR** uses corner rule C, equality below 0.32, slopes of 2.3 and blended edges. The source decides again for every pixel of the screen. Here each texel decides once, as in the author's version with several passes, and the screen looks the answer up. The four corners are worked out together: turning a distance by a quarter turns its vector.
- **Super-xBR** uses mode 1, edge strength 3, and a filter weight of 0 in the first pass and 1 in the others. A round has three passes and doubles the size: the texels at the crossings, those between, then all once more, shifted back by half a texel. The brightness travels in the alpha channel. A second round runs only when the canvas is more than 2.2 times as large as the game.
- **OmniScale** has the colour thresholds of its libretro version. The original ones are for a screen of four colours and find an edge between nearly any two texels of these games. It works out the top left quarter of a texel, and the others are that one turned over. When nine texels cannot tell a diagonal from a chequered surface, it reads seven more.
- **LCD** gives each pixel of the screen the part of a stripe that lies under it. Otherwise the stripes would tint the picture wherever their number does not go into the pixels.
- **Smooth** (`crisp` in settings) blends only over the one pixel where two texels meet.
- **ArtCNN** C4F16 has seven layers of sixteen channels and doubles the brightness only. Colour is stretched as it is. The original uses compute shaders. Here each layer is one pass that writes four textures, and its weights are in a uniform block, which every WebGL 2 has room for. The last layer's four channels are the four quarters of a texel. A picture of only twice the size would show its texels, so it is enlarged with a cubic filter.

## Sound

The page has one `AudioContext` (`player/speaker.ts`), and each game a `Speaker` with its own queue and volume. Browsers limit the number of contexts, and it may only start after the visitor did something. Browsers do not agree on what counts, a controller's button for example, so `navigator.userActivation` is also asked four times a second until sound is on. A game that starts before that plays silently, and its sound joins in where it is.

Sound that is on costs a phone about a fifth of a processor, heard or not. After five seconds of nothing to play the worklet says `idle`, and once every game's has said so the context is suspended. The worker sends `soundNeeded` when there is sound again.

A phone takes the speaker away for a call or an alarm. Safari then says `interrupted`. It comes back with the next touch or when the page is shown again, and what was queued before is dropped as too old.

The volume is squared, because the ear does not hear in a straight line.

MP3 and AAC are decoded by the page (`decodeSound`), since only the page has the browser's decoders. What the browser cannot decode becomes silence.

`audio/audio-worklet.js` holds a short queue, because the sound comes in uneven pieces. It bends the pitch by up to 0.4% to keep the queue level.

The queue starts at 4400 samples, 100 ms, since a new screen, a translation or a copy of the machine can hold the worker up for tens of milliseconds on a phone. When sound arrives and fewer than 880 samples are left, 20 ms, it grows by half, up to 9000 samples, 0.2 s. That is mostly before anybody hears a gap. Every 20 seconds it shrinks by a tenth, if at least 1200 samples would have been left all the time. When the game itself fell silent (`rest`), running dry is no fault.

In Safari each piece of sound goes from the worker through the page to the speaker. Opening the settings keeps the page busy for 70 ms. So the queue starts at 5300 samples there, 120 ms. Safari is known by `GestureEvent` (`shared/safari.ts`), which only WebKit has.

## Keys

A key keeps the meaning it had when it went down until it comes up, whatever has changed meanwhile (`createKeyPresser`). This holds for a turned picture and for arrows used as digits. `KeyPresser` counts who holds a key. It goes up when the last finger, keyboard key or button lets go.

The number pad of a keyboard is mapped by position: its top row 7 8 9 is the phone's top row 1 2 3.

When a picture is turned (`player/rotation.ts`), the arrows, the digits, the soft keys and touches turn with it; the game knows nothing of it. Digits do not turn while they write letters. The phone's own screens always stand upright, so keys are not turned while one is shown.

## Controllers

A browser tells of a controller only after one of its buttons was pressed. `Gamepads` (`player/gamepads.ts`) looks at the state in every frame, since there are no events for buttons.

Inputs have names: `b0` for a button, `l-up` or `r-down` for a stick, `a5+` for one end of another axis, and `d`, `l`, `r` for the whole cross or stick. These names are in visitors' settings.

A stick counts from its dead zone on, 0.35 unless the visitor chose another, and stops counting at 0.7 of that, or it would flicker at the edge. Axis 9 may be a cross in one number, and a value outside of -1 to 1 means that it rests.

The DualShock 4 has Share where the DualSense has Create.

## The phone's own screens

`PhoneScreens` (`player/phone-screens.ts`) shows the forms, lists, alerts and menus the core describes. A screen is built once and then brought up to date, so that a caret, a scroll or an animation stays. A property is written only when it differs.

A new form has no focus. The page chooses the first item that takes one, as the core would, and tells the core at once. Until the core has drawn the form it would drop a letter typed into it.

`textRevision` counts what the visitor wrote. When a screen arrives with an older number, its text is older than what is in the field and is not used. The number goes back even when the game refused the text, so the page always hears.

The keyboard of a phone covers the lower half of the page. `--under` says by how much, and the field stays above it. Moving the focus gives a field the keyboard only with a mouse or trackpad. On a phone that would open the on-screen keyboard.

The up and down keys leave a field of one line for the item above or below, as on a phone. A key pressed in a field belongs to the field, except Escape, F1 and F2.

The sizes in `player/phone-screens.css` follow the picture and not the window, with a lower limit so that text can be read and pressed. The file has to load after the styles of the page, since it resets the page's buttons.

A game may draw on an image that is already on the screen, or free one and get its number again. So `PhoneScreenOutput` compares the pixels and not only the numbers.

## Typing in a game's own name entry

Many games hold a table, ABC for the 2, DEF for the 3 and so on, and draw their own name entry. `hasLetterTable` (`player/letter-table.ts`) looks for it in the files of the game. All keys have to be in one file, as single ones occur by chance. In class files the letters are found as `bipush` instructions, one after the other.

`LetterTyping.look` (`player/letter-typing.ts`) finds out whether the game takes letters at this moment. It copies the machine twice, puts other letters into the table of one copy, and presses 2 in both. If the two pictures differ, a letter is on the screen. The game itself notices nothing. It presses twice, because in some games the digit comes before the letters. When a name was being typed before, it also tries after erasing one letter, because the name may be full.

The first time it says yes it learns how to type in this game: how many presses come before the first letter, in which case the letters are, how long a press must be, how long to wait before another key and before the same key again, and which key erases. Two letters in a row have to come out. If they do not, the first press did something else, such as closing a message, and the next look tries again.

A quick press has to count at any point of the game's own rhythm, so it is tried at three offsets. Presses quicker than 150 ms are not tried. The game's time runs ahead for them anyway, and one letter lost in thirty names is too many. Every learned wait gets a fifth on top.

Typing runs the game's clock ahead. The sound of that time is dropped.

The worker looks only when no key was pressed for 450 ms, then less and less often, up to every 12 seconds (`workers/letter-input.ts`). Looking happens in a worker of its own (`workers/letter-worker.ts`), started only for games with a letter table. The game's worker hands over a copy of the machine and later gets the answer, and what was learned as `TypingHabits` (`player/letter-writer.ts`). When both were done in one worker, picture and sound stood still for 40 to 70 ms each time.

## Files and camera

`GameFiles` (`workers/game-files.ts`) keeps a game's files in the browser's private file system. Only a worker may write to a file in place there. A drive is a folder that is made when it is first named. Requests are served one at a time in the order they came. A private window of Safari refuses the file system, and then each request fails on its own. Browsers without `move` copy a file to rename it. They cannot rename a folder.

Workers have no camera, so the page answers these requests (`player/camera.ts`). The viewfinder is as fast as the camera's own pictures.

## Same clock, same portions

A game does the same thing on every device only because its clock starts at a fixed date (`OPENING_START_TIME`, from which games take their random numbers) and work is handed out in fixed portions (`WORK_PER_TURN`, `MAX_TURNS_PER_STEP`, `MIN_STEP_MS`, `TAP_MS` in `discovery/game-opening.ts`). `workers/preview-finder-worker.ts` has to use the same constants. Change one and every `still` in the list and every `opening` in `web/catalog/showcase.json` points at another moment.

Keys are written as for `jasm --keys`: `3000:-5` taps fire at 3 s, `4000:d-4` and `5000:u-4` hold right for a second. Times are milliseconds of the phone's clock.

`still` in the list is a letter of `STANDARD_KEYS` and a time: `a12500` is 12.5 seconds in, by the keys called `a`. `z` is no key at all. Empty means the game shows nothing worth a picture. The letters are part of `web/catalog/archive.json`, so their key sequences must not change.

A game makes sound even when nobody listens. `playScript` has to fetch it (`discardSound`), or it piles up in the emulator.

## Previews

The library's pictures are taken in the visitor's browser: `discovery/preview-finder.ts` runs the game out of sight as fast as the device allows, up to the moment `still` names, and keeps the picture in IndexedDB. A known moment is tried first, and dropped if the game ends in it. Without one, `workers/preview-search.ts` looks for the best moment. It has four seconds, and 60 seconds of the game's time.

- Raise `FINDER_VERSION` when the finder, its keys or its scores change. It is stored in each note as `v`; notes of another version are searched again. The fields of `PreviewNote` are stored in IndexedDB and cannot be renamed.
- `kind` is `play`, `moving` (an intro or a moving title), `still` or `title`. A note without `kind` is a result too: nothing was better than the painted cover.
- Most of the wait is for the Internet Archive, so more searches (`MAX_PARALLEL_SEARCHES`) are on their way than workers run (`MAX_WORKERS`). The one asked for last goes first, because the visitor has scrolled there.
- One search serves everybody who asks for the same game. It is stopped only when all of them have aborted.
- The worker has time limits of its own. `WORKER_TIMEOUT_MS` is for a game that never gives the processor back and so never reaches them.

How the search decides:

- `PreviewRun` must step the game exactly as `playScript` does: the same clock, the same portions, and a key only at a moment the clock reaches by itself. Only then do the keys it notes lead the player to the same picture.
- The screen is compared in 12 by 16 cells (`workers/screen-cells.ts`). It stands still when few cells changed for a second, or when a few frames repeat, such as flames behind a question.
- A game that moves after a key may be in play, or in an animated menu. A second run from the same moment decides: with OK a menu becomes another screen, and play is still itself. If no key changes anything, it is an intro.
- In a still screen the search presses down. A wide change is the highlight of a menu. A small patch is a cursor or a piece in play, once a menu was left behind.
- A press that ends the game is taken back.

## Which screen a game was made for

`discovery/screen-size.ts` and `discovery/drawn-sizes.ts` ask the running game. The games of the list carry their sizes; a file the visitor adds is asked when it is added.

- The game runs on two screens no phone had (251 x 337 and 197 x 229). A size it draws on both is its own. Both numbers of both screens have to stay away from every real width and height.
- `certainty`: `own` the game draws at this size whatever the screen; `any` it fits itself to the screen, and the size is the one its pictures are for; `unsure` the first size is a guess. The likeliest size is first.
- The core writes down large drawings while `vm.ui.gathers_sizes` is on: [six numbers for each](java-classes.md#pictures-and-screens). `DrawKind` has the same numbers as the core.
- A buffer that never reaches the screen in one piece proves nothing about a game that fills any screen, so buffers alone are left out there.
- Two sizes with equal evidence: the larger wins, unless the game leaves the rest of it in one colour (`chooseLeastBare`). A smaller size also wins when the larger was only painted over.
- Games often draw a row or two more or less than the screen has. `nearestPhoneScreen` allows 3 pixels: 176x205 is a phone of 176x204.
- A title picture of 176x144 in the middle of the screen means a Nokia of 176x208, whose title bar takes the rest.
- A game that never pauses gets little done in much real time. `runTrial` therefore looks at the real clock every 100 ms of game time, more often than at the screen.
- `runTrial` always sets `microedition.locale` to `en-US`, so the result does not depend on the visitor's language.
- `captureStills` shows the same moment at each size, so that the visitor compares sizes and not scenes.
- `tools/library` uses the same functions for the list. A change here can change `screen` in the next build of the library.

## The showcase

`discovery/showcase.ts` plays the well-known games of `web/catalog/showcase.json` on the landing page, each with its `opening`.

- Phases: `fetching` and `starting` (with `progress` from 0 to 1), `playing`, `failed` (the next game is tried without being asked), `broken` (even Red Route did not run; `kind` and `error` say why). Red Route is part of the site and comes last, so this ends in `playing` whenever the emulator runs at all.
- When the Archive cannot be reached, the other games of the Archive are skipped, since they would come from the same place.
- While a game plays, the one for the next visit is downloaded and noted in `kv` under `showcase`. Not where the visitor asked the browser to save data.
- `fetching` is announced only after 60 ms, so a game that is in the browser already does not flash a loading message.
- The base address in `ARCHIVE` gives games the same ids as the library's list, so a game downloaded in one place is found in the other.

## Downloads

In `games/archive-download.ts`, `games/download-cache.ts` and `games/limited-cache.ts`. Which files may be opened at all is in [website.md](website.md#where-games-come-from-and-what-is-refused).

- The Archive hands requests on to machines of its own, such as `ia800100.us.archive.org`. That is why the address of the answer has its own test (`isAllowedResponseUrl`) and the policy allows subdomains.
- When the Archive is down it may send an HTML page with status 200. `looksLikeHtml` tells this from a file that was exchanged.
- The Archive takes about two seconds to unpack a game however small, so five downloads run at once. Browsers open six connections to a server; one stays free for the game somebody picks to play, which does not wait in the queue.
- A game is downloaded once. Whoever wants one that is on its way (a picture, the preview, play) waits for the same download. It goes on when whoever asked has left: the file is worth keeping.
- A kept JAR is compared with its fingerprint again before use. Older versions did not check, and disks go wrong.
- Games may take 150 MB, some 600 of them at the usual size; Settings in the library offers 50 and 500 as well. They never take more than a quarter of what the browser grants, whatever limit was chosen.
- Past the limit the games unused the longest go. One that was played counts as used 30 days later than it was.
- Entries for files kept before there was a limit are made when the cache is listed (`createMissingEntry`).
- Files the visitor added, saves and saved moments are never removed. Saves and moments go through `putUserData`: when the disk is full, downloads make room. Added files are stored next to downloads in `jars` under `mine/`, and `isForeignKey` is what protects them from being cleared.

Files of the site itself are fetched with `fetchSiteFile` and `fetchSiteJson` (`shared/site-files.ts`). They give up after 20 seconds without an answer and 120 seconds in all. A network with a sign-in page answers every address with that page, so JSON is checked before it is used.

## IndexedDB

`storage/indexed-database.ts` knows how browsers behave, `storage/database.ts` the site's tables.

- Opening may be refused or never be answered. After `OPEN_TIMEOUT_MS` everything fails, so the page goes on without storage. If the database opens later, it is used from then on.
- Safari keeps a page that was left together with its open transactions, and the next page then waits for them for ever. `pagehide` therefore aborts all of them; they run again if the visitor comes back.
- Only pure writes may call `commit()` early. After an early commit of a read, Chrome reports the transaction as complete while it still fetches a large value.
- After an early commit Safari reports success even when the write was refused. The error of the request has to be kept (`failure`).
- Safari refuses Blobs in private windows. `storage/blob-packing.ts` stores them as `{ blob: type, bytes }` and turns them back on reading. This happens for the value itself and for its direct fields, not deeper.

`storage/web-storage.ts` takes the storage as a function, because a browser that keeps nothing throws as soon as `localStorage` is named. `recordOf` (`shared/guards.ts`) drops an optional field that is damaged and keeps the rest of the record.

## Stored names

These are in visitors' browsers and cannot be renamed.

- The database is `bloody-jasm`, with the tables `jars`, `saves`, `states`, `games`, `kv`. In `games`: `file/` added files, `seen/` played games, `jar/` and `pic/` cache entries, `find/` preview notes. In `kv`: `keep` the cache limit in MB, `size/` screen sizes found.
- `StoredGame` and `PlayedGame` are stored as they are: `paper` is the `.jad` beside a JAR in a folder, `whole` the entry with all languages, `secs` the seconds played, `thumb` the last picture, `of` in a cache entry the game it belongs to. The source kind `mine` means added files.
- An added file without `sized` has its screen size from the file name, as older versions did it. That size is ignored and the game is asked.

## Folders

A folder on the visitor's disk is read in place (`games/folder.ts`), where the browser can do that. A `.jad` beside a JAR is found by its name.

The browser may ask for permission again after a restart, and only a click can start that question. So listing never asks; it throws `FolderPermissionError`, and the page offers a button.

## Where the files come from

`files/` says where the emulator, the workers and the sound worklet are. Vite needs the addresses written out there. The package replaces these three small files by its own (`sdk/src/files/`), so nothing else may name a worker's address.

## Shared pieces

- A listener of `Emitter` (`shared/events.ts`) that fails does not stop the others.
- `shared/browser.d.ts` lists what TypeScript does not know because only some browsers have it.
- `shared/dom.ts` is a file of its own so that the landing page does not load the rest of `shared/elements.ts`.
- A list opened by `createChooser` stops its keys from reaching the page. `createDivider` waits on a touch screen for a move to the side, since the finger may only want to scroll.
- `focusedElement` (`shared/dom.ts`) looks into shadow roots. `document.activeElement` names only the element around one.
- The display stays on while anybody wants it (`shared/display-lock.ts`), since two players may.
- The runner's trail is 0 when drawn in, 1 at rest and 2 at full speed (`shared/runner.ts`). `web/src/assets/logo.svg` is the runner at rest.
