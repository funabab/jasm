# The game view

The part of the player page around a running game, in `web/src/player/game/`. [design.md](design.md#pieces) says how it looks and is worked, [browser-host.md](browser-host.md) what the `Player` inside it does.

## Shared state

- What the parts of the game view share is `state` in `game-state.ts`. `state.visit` goes up when a game is started, replaced or left. `currentVisit()` gives back a function to ask after each `await`: is this visit still on the page.
- One visit may start its game several times: for another screen size, a restart, a saved moment. `runGame` (`game-session.ts`) counts these starts by itself (`startCount`), and only the last one makes a player.
- A player that is no longer `state.player` may still send news. Each listener in `player-events.ts` that changes the page asks first.
- The pages of the settings need the game, and the game opens the settings. `registerSettingsPages` breaks that circle: `game-view.ts` hands the pages to the panel at the start. `LibraryHooks` does the same between the library and the game view.

## Opening a game

- A game of the library starts at its beginning, or where the visitor left it, never where its preview is. Only the landing page skips menus.
- The cover goes when two things have happened: the game view has finished appearing (`markRevealed`), and the game has drawn its first picture or a screen of the phone. Some games draw nothing for long, so it also goes 400 ms after the game was opened (`UNCOVER_AFTER_OPENING_MS`).
- Many games draw a black picture first. `waitForBrightPicture` waits up to 3 seconds for one worth looking at. After a restart from the settings the game is paused only then, so that the comparison has something to show.
- A game that ends within 5 seconds, before any key was pressed (`EARLY_END_MS`), is described in other words than one that ends later. For a file of the visitor's own, they add that it may be damaged.
- A game that failed while running starts again from the file in memory. After any other failure the file is fetched again (`failGame`).

## Saves and moments

- A save that cannot be read is not the same as no save. When the storage does not answer, the game starts without one, the visitor is told, and nothing the game saves is written, because it would replace the real save (`readSave`, `keepSaves`).
- Moments are in the table `states` under `GAME/TIME`. `auto` marks the place where the visitor left off. Each game has one, and the new one is written before the older one is removed (`saveMoment`).
- A moment is a copy of the emulator's memory, so it opens only in the build of the emulator that saved it (`build`). `h` is the machine's address in that memory, a BigInt, `px` the address of its picture, `size` the screen it was saved on.
- `readMoments` gives an empty record for a damaged moment instead of leaving it out, so that the visitor sees it and can delete it.
- When the game has another screen size than the place left off, that place becomes an ordinary moment and the game starts at its beginning (`keepLastPlaceAsMoment`).
- "Start over" removes the place left off before it starts the game. If the visitor closes the tab right after, the old place does not come back.
- Leaving waits 500 ms for the game's last picture and 4 seconds for its memory. A picture of fewer than 13 colours is probably a loading screen, and the one from the visit before is kept.
- The id of a library game holds the name of its file in the Archive. When a file moves to another pack, its saves, moments, settings and hours are still under the old id. `adoptEarlierRecords` (`played-games.ts`) finds them by the fingerprint and moves them, but only if the old file has left the list.

## Settings

The names in `web/src/player/settings.ts` are stored in visitors' browsers and cannot be renamed. Those that do not explain themselves:

| Name | What |
| --- | --- |
| `look`, `fit` | the upscaler; the size of the picture |
| `tick`, `rumble` | how long a touched key buzzes, in ms; whether the game may vibrate |
| `dead` | the dead zone of the sticks |
| `keypad` | how much of the keypad is shown |
| `turn`, `bend` | how the picture is turned; whether the keys turn with it |
| `swift` | the game may use almost a whole processor |
| `midlet` | the number of the program in the JAR |
| `maker` | whose key codes the game expects |
| `pad` | the buttons of the controller |

- They are in the table `kv`, under `settings` for all games and `settings/ID` for one. Those in `ALWAYS_PER_GAME` belong to one game. The others do only while `alone` is set, the switch "Only for this game".
- `VALID_VALUES` says what a stored value may be, and `VALUES_OF_OLDER_VERSIONS` turns values of earlier versions into valid ones. A damaged value counts as not set. In `keyboard` and `pad` a bad key is dropped without the others.
- Another language of a game is another file. It takes over the settings that were made only for this game, without those in `ALWAYS_PER_GAME`, unless it has some of its own (`copyGameSettings`).
- The panel is drawn anew after each change. Every control has a name of its own in `data-f`, by which the focus finds it again (`drawPanel`).

## Layout

- `layOutGameView` measures and sets lengths as custom properties; the style sheets only use them. `phone`, `tall`, `flat`, `cramped`, `small` and `narrow` on `#play` say which arrangement holds: `flat` is a phone on its side, `tall` one held upright.
- While the phone's own keyboard is open or a field of the phone's screens has the focus, a page drawn on its side (`spun`) stands upright, since the keyboard does.
- On a phone on its side the settings may cover part of the bar. `moveThroughMenu` leaves out buttons that something lies over, or the focus would be where nobody sees it.
- `phone-layout.css` is the last style sheet of the game view in `player.css`, because it changes what the others set. `controls.css` comes after all of them.
- `.type-field` has 16 px. Safari zooms into the page for a field with smaller letters.

## Keys and buttons

- A controller button that is down already when the game appears, or when a menu closes, does not count until it is pressed anew (`ignoreHeldButtons`). Otherwise the A that chose Play would also press OK in the game.
- When the keys turn with the picture, the labels of the soft keys change places (`labelSoftKeys`).
- A thumb on the arrows may slide from one direction to the next, but not onto OK, and from OK nowhere. A finger on the digits keeps its key while it passes a gap (`web/src/emulator/controls/touch-keys.ts`).
- A click on the bar with a mouse gives the keys back to the game. With the keyboard the focus stays where it is.
- When the browser holds the sound back until the first key or click (`isSilencedByBrowser`), the sound button only lets it start and does not mute it.

## Typing

- On a phone the letters button only lights up when a game wants letters, since the keyboard may open only after a touch.
- Android closes its keyboard without the field losing the focus. The only sign is the height of the visible page: a keyboard counts as open while it covers more than 120 px (`followTouchKeyboard`).
- Touching the letters button while the keyboard is open closes it first. The click that follows would open it again, so it is ignored for 400 ms.
- A visitor who switched typing off is not asked again until the game has left its name entry (`isRefused`). One who switched it on before the game asked keeps it (`wasChosenEarly`).

## Requests of the game

- An address the game wants opened is named but never linked. Most of these domains have expired, and somebody else may own them (`followPhoneRequests`).
- The browser takes back the lock that keeps the display on when the page is out of sight. It has to be asked for again when the page returns (`restoreDisplayLock`).
