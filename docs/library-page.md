# The library page

The shelf, the search, the sheets and the dialogs, in `web/src/player/library/` and `web/src/player/interface/`. [design.md](design.md#pages) says how it looks and is worked. How the list of games is made is in [library.md](library.md), how it is cut into pages in [website.md](website.md#the-list-in-the-browser).

## How the scripts hang together

- `library.ts` only starts the page. The shared state is in two places: `shelf` in `shelf-state.ts` (what stands on the shelf and where the visitor is) and `libraryGames` in `library-games.ts` (the games of all sources). Everything else keeps its state to itself.
- Imports go one way, and the linter refuses a circle. Where a lower file has to call a higher one it is given a function: `onMakerChosen` in `caption.ts`, `setUpShelfMap`.
- `library.ts` waits at its top level for the settings, the files handed over by the landing page and the first games. Then it sets `ready` on `<html>`, which `early-layout.js`, the styles and the tests wait for.
- `early-layout.js` places the name of the first game before the scripts have come, with the sums of `measureShelf()`. It also says that the library did not load, after an error or 12 seconds. The library's own scripts cannot, since they are what is missing.
- `?live=0` turns previews off, `?fresh` leaves out what was played before (`url-options.ts`). Only under `npm run dev`, `?state=fetching`, `starting`, `still` or `failed` shows one state of the preview without the game, and `&offline` makes the failure a missing connection.

## The shelf is a ring

- `shelf.target` and `shelf.camera` count on without end in both directions. `toShelfIndex` brings such a position back to a place in the list. The boards are kept by position, not by place.
- With six games or fewer the shelf has two ends (`isRing`), because the same game would be seen twice.
- One game can stand in several sections. `findOnShelf` looks from the last section to the first, so that All games wins over Popular. The section the visitor was in goes before both.
- `goTo` skips most of a long way and lets only the last three games be seen coming.
- The place is kept in `sessionStorage` under `jasm.at` as `{ id, nth, section }`. The names of the sections are part of it, so renaming a section loses the place of whoever has the tab open.

## What arrives late

- A game whose page of the list has not come is `pending`: a dark board without a name. `showArrivedGames` puts the real game in its place.
- After every wait the code asks whether the board is still the one it was for (`boards.get(position) === board`) and whether the visitor is still there (`position === shelf.target`).
- `startPreviewSoon` waits for 380 ms of rest. Nothing is fetched while a dialog is open or files are being taken in, so that nothing takes the line from what the visitor waits for.
- The picture of the game in focus is asked for first, since its preview needs the same JAR. The neighbours follow when it is done. Searches for games that were left behind are ended.
- The shelf waits 6 seconds at most for the popular games, and as long for the page the visitor was on (`PATIENCE_FOR_LISTS_MS`).
- Folders the visitor added may take long to read. The shelf stands without them first (`loadSources({ includesFolders: false })`) and takes them in later, unless a game is open or a filter is set.
- `isEntering` and `isLeaving` are reset in `finally`, or one error would leave every later press without effect.
- `ScreenSizeQuestion` counts the choices (`latestChoice`). A picture for a size that was chosen before the last one is thrown away.

## Pictures and previews

- No picture of a game for adults is shown unasked, on the shelf or in the search.
- A picture that is nearly black says less than the cover and is not used (`isNearlyBlack`). The last picture of a game that was just left is used all the same, so that the way back does not change what is seen.
- That game does not start its preview until the visitor has moved on (`setJustLeftGame`).
- The preview has no sound, camera or files (`abilities: 0`). A game that hardly changes is ended and shown as a still picture (`isMoving`). When the browser saves data, nothing is fetched for previews.
- Every board fits into the same box whatever the shape of its screen, so another shape moves nothing around it (`sizeBoard`).
- Pictures are drawn at the next whole scale, up to 8, and the browser smooths them down from there (`drawInWholePixels`).

## Covers

- The same title, maker and screen always give the same cover, to the pixel. Everything is decided by the bits of one number made from title and maker (`paintCover`). Another entry in `ENAMELS` or in a list of designs, or one more call of the seeded `random`, changes thousands of covers, and [the pictures for shared links](website.md#pictures-for-shared-links) with them.
- The fonts have capitals, digits and a few signs. A name without any of these gets the word GAME, and a name that fits in no layout its initials.

## Into a game and back

- The game view is in the same page. The board flies to the place of the game, and its picture stays as the poster until the game has drawn, so there is no moment without a picture.
- A game opened from the shelf gets an entry of its own in the history, and leaving goes back. A game opened by its address has no library behind it, so leaving replaces the entry (`hasOwnHistoryEntry`).
- The warning for adults comes before anything of the game is fetched. It is asked once for each game and tab (`jasm.grown` in `sessionStorage`), by the address of the game, so that another language does not ask again.
- `jasm.back` in `localStorage` tells `early-layout.js` that this visitor has played here. The first game on the shelf will then be another than the one written into the page.
- When the language of a game changes, `replaceGame` puts the new file in the place of the old one in every section.

## Files of the visitor

- `confirmFiles` asks before anything of a file is kept or run, and again only for files that are new.
- A file that is moved or deleted after it was chosen fails only when it is read, so reading stands inside a `try` that tells the visitor.
- The browser opens its window for files only after a click or a key. A press on a controller does not count, so `openFileChooser` asks `navigator.userActivation` and explains it.
- When the screen size cannot be found out, 240 × 320 stands there and the file can be added all the same (`sizesOrUsual`).
- `file-handover.ts` takes files from the landing page to the library. They lie in IndexedDB. The note `jasm.dropped` is in `sessionStorage` and so belongs to that tab: another open tab does not take them.

## Search

- `search.ts` is fetched when the search is first opened, with MiniSearch and the names of all games.
- First come the names that contain what was typed, letter by letter. When these are fewer than 40, MiniSearch adds names with slips, and words that are written together or apart. Only when both find nothing may single words count.
- The index is kept as long as the list of own games is the same array and `catalog.revision` is the same. Whoever changes `libraryGames.own` has to give it a new array.
- Chrome also sends `pointermove` when a list scrolls under a pointer at rest. `hasPointerMoved` compares the place on the screen, or the arrow keys would lose the marked line to the mouse.
- Enter waits for the search that is running (`latestSearch`), so that a quick typist does not open a hit of the search before.
- Escape is handled in the field, because a search field uses the first Escape to empty itself.

## The map in the bar

- A section has a dot for every game. All games, and Added from 41 games on, have one for every letter. Below 800 px one path stands for the whole shelf, with a mark for each section and letter.
- The runner hops over a name by where it is and not by time, so a hop can stop, turn and go back. It stays up until its trail is past the word.
- The dots are drawn on one canvas over the whole bar, at places measured from the names. The names also move when the bar keeps its size, for instance when the signs of a controller appear, so `shelf-map.ts` watches their row as well.
- Below 480 px the bar has no room for the name JASM beside the name of a maker or folder. While such a name stands there, only the logo is left, and a long name ends in dots.
- The width of 800 px stands in `shelf-map.ts`, in `top-bar.css` and in `settings-panel.ts`, where Add games moves into the settings. Change them together.

## Dialogs

- There is one dialog element (`dialog.ts`). A second question waits until the first is answered.
- The `close` event comes late, when the next dialog may be open already. So the handler looks whether the element is open before it answers for the visitor.
- Every way of closing gives an answer: Escape, the way back on a phone, a click beside it.
- With `startsLocked` the main button works only after `unlock()`.
- A key still held down from before is no answer. The dialog hears keys before the page does and stops them there. In `askForKey` the browser's own shortcuts go on working.

## Styles

- `player.css` names the files, and the order counts: where two rules weigh the same, the later one wins. The styles of a panel, a dialog or a control stand in the file named after its script. `panels.css` has what all sheets share, `page.css` the basics of the page.
- The lines of the caption have fixed heights (`caption.css`), so nothing moves with the length of a name. A long name is set smaller in two steps and cut only after that (`fontSizeFor`).

## Installing

Chrome and Edge offer an event for installing. Safari on phones has only a menu, and `navigator.standalone` gives it away, so the settings name that menu. Elsewhere they say nothing about it (`install.ts`).
