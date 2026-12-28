# How the site looks, and how to make more of it

Everything needed to build another page or piece that belongs here. The rules came out of five rounds of drafts; what was tried and refused is at the end, so that nobody tries it again.

See all of it at once: `npm --prefix web run dev`, then `/design/`. That page reads the code, so it is never out of date. Where this text and the code differ, the code is right.

## The idea in five lines

1. A dark, quiet page of many greys, drawn as if on a phone from 2005: dots, square corners, steps.
2. The games bring the colour. The site itself has one muted red and uses it in few places.
3. Nothing but plain ground lies behind text.
4. One thing to look at in each view. Everything else is dimmer, smaller or not there.
5. Restraint. When something is liked, change it a little; do not start again.

## Values

They stand in [tokens.css](../web/src/styles/tokens.css) and nowhere else. A colour, typeface or corner used in two places belongs there.

**Greys.** Each section stands on a shade of its own, and one goes over into the next in dots (`blendSectionEdges` in `section-dither.ts`).

| Where | Ground |
| --- | --- |
| First screen, library, game view | #171717 |
| Try one here, Speed | #1f1f1f |
| Features; its cells | #262626; #1d1d1d to #343434 |
| For developers, docs | #171717 |
| Pick a game, foot of the docs | #121212 |
| Footer | #191919 |

Black (under #121212) and white (over #e6e6e6) are kept for silhouettes and the brightest light in a picture. Text is `--ink`, second text `--ink-2`, notes `--ink-3`; the second line of a large heading is `--tone`. Every text keeps a contrast of 4.5:1 or more on its ground.

**Loading.** Where a game plays inside a page, the mark in dots fills with its colours from its trail to its face as the file arrives, and blinks while the game starts.

**Red.** `--red` for shapes: the mark, the sun, JASM's bar in a chart, a key held down. `--red-text` for the few red words. `--red-key` under white words. Never more saturated, never as a ground.

**Type.** Bricolage Grotesque 800 for headings, with tight letter spacing (-.035 to -.045em) and a line height near 1. DM Sans for everything else, 17 px, 16 on phones. IBM Plex Mono only for figures in the game view. Headings are one or two short lines. Font files are in `web/src/fonts/` with their licences.

**Corners.** Large pieces are square. Small ones lose their corners in steps of 3 px (`clip-path: var(--cut)`). A round thing is a disc with a rim of squares (`--disc`, `--disc-small`). `border-radius`, shadows, blurs and gradients that run smoothly are not used; `tools/verify.ts` refuses the first.

**Room.** Content is at most 1240 px wide (`.wrap`), with `clamp(20px, 4.5vw, 64px)` at the sides. The steps in width are 1100, 800 and 600 px. A finger gets at least 44 px.

## Dots

The pattern is the ordered one of 4 × 4 (Bayer): `0 8 2 10 / 12 4 14 6 / 3 11 1 9 / 15 7 13 5`. A tone between two greys is a share of dots of each. Pictures use its 8 × 8 version.

| What | Size of a dot | Beat |
| --- | --- | --- |
| Pictures (`hero-scene.ts`, `bus-ride.ts`) | 2 px on a wide window, always a whole number of screen pixels | 83 ms the shore, 42 ms the ride |
| Edges of keys, sliders, bars | 3 px | |
| A key filling with light, the light round a game | 6 px | 70 ms, 125 ms |
| What comes and goes (`dissolve`) | 4 px | 70 ms |
| The mark | 4 px, 3 px in the bars | |

The greys a picture is laid out in, darkest first: 23, 44, 64, 88, 116, 146, 178, 208, 236. The ride is a little deeper (18 to 236). Red has steps of its own: (74, 37, 35), (140, 68, 64), (190, 92, 86).

**Movement goes in steps.** Things made of dots move every 42 to 125 ms and never glide. Colours change in three steps (`--step`). Whatever comes, goes or changes does it dot by dot with [dither.ts](../web/src/shared/dither.ts), and on the landing page with [section-dither.ts](../web/src/landing/section-dither.ts):

| Call | Effect |
| --- | --- |
| `dissolve(el, true or false, ms)` | an element comes or goes |
| `addHoverWipe(button)` | a key lights up from where the pointer came in |
| `revealOnScroll(root)` | each `[data-come]` comes when it is first seen |
| `blendSectionEdges()` | one section's shade goes over into the next |
| `setScrollFade()` | the page goes in dots under the bar |

With reduced motion nothing moves by itself and every change is immediate. What is out of sight stands still.

## Pieces

**Key**, [Key.astro](../web/src/components/shared/Key.astro) and [key.css](../web/src/styles/key.css). Every button that has a face is one: a key of an old phone with one flat face and a lower edge that darkens in dots. Pressed, it goes down 3 px and the edge is gone.

```astro
<Key>Close</Key>
<Key lit wipe><span>Play</span></Key>      <!-- the main one of its place: at most one in view -->
<Key href="/play/">Games</Key>             <!-- a link that looks the same -->
<Key aria-pressed="true">On</Key>          <!-- the chosen one of a group -->
```

In scripts it is `h('button.key')`, with `.lit` and `.held`. Text on a key stays readable in all its states; check the one under the pointer. A key that does nothing is not drawn, and there are none for decoration.

**Word.** A button without a face: `.word` in the bars, `.quiet` (a dotted line below) next to a main key.

**Icon**, [Icon.astro](../web/src/components/shared/Icon.astro) and [icons.ts](../web/src/shared/icons.ts). Drawn on a board of about 11 × 11 dots with whole numbers and straight lines only: `h1v1h-1z` is one dot. Shown at a whole multiple of that, with `shape-rendering: crispEdges`. No icon where a word fits.

**Mark**, [logo.svg](../web/src/assets/logo.svg) and `.mark`. A runner: a red block with two pale eyes and the two darker shades it leaves behind, stepping down to the left like the hook of a J, 9 × 6 squares. At speed the steps become streaks, the lowest always the longest, so the hook stays; the faster it goes, the longer they are. It blinks now and then. It runs along the bar and eats its dots ([navigation.ts](../web/src/landing/navigation/navigation.ts), [shelf-map.ts](../web/src/player/library/shelf-map.ts)); its shape and movement are in [runner.ts](../web/src/shared/runner.ts) alone. The drop is the mark of Blood, the language, and is not used.

**Bar.** No box and no line below. The dots between the names are a map: of the page on the landing page, of the shelf in the library, where each dot of All games is a letter.

**Chart**, [BenchmarkBars.astro](../web/src/components/landing/BenchmarkBars.astro). One measure at a time, best first, names left and figures right. JASM is red, all others are grey. The figures are text in a table; the bar's loose end in dots is only drawn.

**Cover**, [covers.ts](../web/src/player/library/covers.ts). A poster in greys made from a game's name, in three pixel faces ([cover-fonts.ts](../web/src/player/library/cover-fonts.ts)). The same name always gives the same one. The library has to look finished with these alone.

**Dialog**, [dialog.ts](../web/src/player/interface/dialog.ts). One for the whole page, over the shelf and over a game: 460 px, a question as its heading, one or two sentences, two keys. It is asked before anything that cannot be taken back (deleting, starting again, resetting), before a visitor's own file is kept or run, and when a new key is wanted; it also says what went wrong. The key that changes nothing stands first and has the focus; Escape, B on a controller and a press beside it mean the same. The other key names what it does, and is red (`.key.grave`) only when something is lost for good. No question for what can be undone or is asked for by a key made for it (L goes back to the latest moment).

**A phone on its side**, [phone-layout.css](../web/src/player/game/phone-layout.css) `.flat`. The game has the whole height, and nothing lies over it. What is left is two columns: back, pause and save, the soft keys and the arrows on the left; sound, settings, full screen and the digits on the right. All keys stay, since there are games for each of them. A column is at least 146 px wide, and the keys grow with it. Full screen of a wide picture leads here also on a phone held upright: Android turns its display, and where a page cannot ask for that (every iPhone) it is drawn on its side, `spun`, until the phone itself is turned. Code that asks where something is uses `positionWithin()` of `web/src/shared/pointer.ts` or `boxOnScreen()` of `focus-navigation.ts`, which know about that.

**Controller marks**, [button-marks.ts](../web/src/shared/button-marks.ts). What is printed on a controller's button, in squares, on the thing that button works: Play, Search, Close, a dialog's first key, and in a game every key of the keypad, where they take the place of the letters. On a phone the first press of a controller takes the keypad away, so its keys have none there. Games speak of the phone ("press 5"), so the 5 says how to press it. Nothing explains the controller by itself, and nothing of this is there without one. They follow the kind of controller and what the visitor changed. In the settings [controller-drawing.ts](../web/src/shared/controller-drawing.ts) draws the controller: what is pressed is red, the button whose row has the focus has a ring.

**By controller alone**, [focus-navigation.ts](../web/src/shared/focus-navigation.ts). Everything in the library and in a game can be reached and worked without a mouse or a keyboard, so whatever is added has to be a `button`, `input`, `select` or `summary` that `moveFocus()` finds. Up and down go to the nearest row, left and right along it; on a slider, a number, a list or a tab, left and right change it. A presses, B goes back one step, L1 and R1 change tabs or jump a letter. In the library, up from the shelf leads to the maker and then to the bar at the top. In a game, Menu opens the settings on their first tab, up from the tabs leads to the bar, and the right stick moves the line of the comparison. What has the focus shows it in white: a key gets a ring of 3 px, 3 px off it and with the key's own stepped corners (`--ringed`, together with an outline), and what is flat (a tab, a letter, a row of a list) turns white itself. The keyboard's focus looks the same on keys. Browsers leave that out when a mouse was used before, so `by-pad` on `<html>` says that the controller was last. `node tests/browser/run.ts --only 'by controller alone'` goes from every control in all four directions and names those that nothing leads to.

**Letters**, [letter-picker.ts](../web/src/shared/letter-picker.ts). For a controller, in place of a keyboard: in the search, and under a text a game asks for, where A shows them and B puts them away. X deletes, Y is the space. A game's text begins with a capital, and R1 changes between small and large letters; a number has digits alone.

**Typing in a game**, [text-entry.ts](../web/src/emulator/controls/text-entry.ts). Many games have letters on the number keys and draw their own name entry. [letter-typing.ts](../web/src/emulator/player/letter-typing.ts) finds out when a game asks for one, and a button in the bar, only in games that have such letters, says whether keys are letters: red while they are. With a keyboard the mode comes on by itself, on a phone the button turns red and a tap opens the phone's keyboard, with a controller the letters stand where the keypad is. The arrows and Enter stay the game's. The same button ends the mode, and starts it where the game was not understood. The bar stays as long as the mode is on, so that its state can be seen.

**Chooser**, [comparison.ts](../web/src/shared/comparison.ts) and [compare.css](../web/src/styles/compare.css). One of a list that may grow: a key with the name of the choice and its place in the list, a key on either side for the one before and the one after, and the whole list, with a note to each entry, when the name is pressed. Up to four or five choices with short names stay a row of keys; more, or a list that will grow, is a chooser. It is worked by pointer, keyboard and controller, and Escape closes the list alone.

**Line between two versions**, `createDivider` in the same file. The same picture twice, the original left of a line that goes where it is dragged. On the landing page over a still picture, with a map and three zooms; in the player over the held game, while the settings are at Picture. All that changes the picture is in one view with it, and nothing that opens lies over it on a wide window. What is chosen changes the right side only: the line and the part shown stay.

**Code**, [code.css](../web/src/docs/code.css). On `--well`, with the stepped corners, Copy as a word at the upper right and below the code on a phone. Three greys, and red for what stands in quotes: that is what a reader replaces with their own. Tabs are flat words on `--raised`; the open one has the ground of the code.

**Docs**, [frame.css](../web/src/docs/frame.css). Pages at the side, text of at most 720 px, headings of the page on the right; below 1100 px the right goes, below 900 px the side is in the menu. The runner runs along the bar as the page is read. A red square stands before the open page, and nothing else in the frame is red.

**Sheet**, [panels.css](../web/src/player/library/panels.css). Search, Add games and Settings: plain ground, one column of 680 px, a heading and Close.

## Pages

**Landing page.**

- First screen: a small slanted tag, a headline of two lines, one sentence, one key and one sign. No more than that.
- The sign, "Drop a .jar anywhere to play it", is no key and has no box: the whole first screen takes the file, not the sign. While a file is held over the page, all of it says so: other words, a frame of dots around the screen, the greys go down, the sun rises to twice its size and light runs in to it ([file-drop.ts](../web/src/landing/hero/file-drop.ts)). Then the player opens and plays the file. On a phone the sign opens the list of files.
- The headline stays "J2ME emulator under 1 MB" as long as it is true: `jasm.wasm` is 797 KB, and a first visit with one game was 0.98 MB when the module still had 888 KB.
- The game plays by itself, silent, behind a 60 % shade with a large Play key on it. Whoever takes it gets the whole window, sound and every key; Close, Escape or the way back ends that.
- Figures come from [benchmarks.md](benchmarks.md) and stand in [benchmarks.json](../web/src/data/benchmarks.json). Change both.
- The billboards link to games of the list: [billboard-games.ts](../web/src/landing/ending/billboard-games.ts).

- The features are drawn, not photographed: the controller of the settings ([controller-drawing.ts](../web/src/shared/controller-drawing.ts)) and six more of 120 × 72 squares ([drawings/](../web/src/landing/features/drawings/all-drawings.ts)), in its five greys, five lighter ones for screens and paper, and the same 4 × 4 pattern. Red is only what is active. The controller alone keeps moving, and only in sight; one that the visitor holds takes over, in its own shape. The others move once when they are first seen and again when pointed at or touched. A square is always a whole number of the display's pixels ([whole-pixels.ts](../web/src/landing/features/whole-pixels.ts)).
- A feature gets a drawing when it matters to somebody who comes to play; the rest is one line below. What the browser build cannot do (connections of the games' own, Bluetooth) is not mentioned.
- The number of games comes from the list itself when the page is built.

**Library.** One game in the middle plays; its neighbours stand beside it in grey dots. Name, Previous, Play and Next keep their places for every game, however long its name. The name of the first game is in the page itself, and [early-layout.js](../web/src/player/early-layout.js) puts it where `measureShelf()` in `shelf-layout.ts` will: change both. Without a connection the shelf begins with Downloaded, the games that are in this browser; otherwise that section is not there. The visitor's own files stand under Added, before All games. All games is thousands of names, of which the page holds only what is near: a game that has not come yet is a plain dark board with no name for a moment, never a spinner. A game for adults keeps its painted cover, has a red 18+ beside its maker, never plays by itself, and Play asks first. Settings begin with Install JASM, only while the browser is ready to install it.

**Game view.** Nothing floats over the game, and nothing that opens moves or resizes it. On a phone held upright it is as wide as the screen. On a wide screen the bar goes after two seconds and comes back for the pointer or Tab; on a phone it has its own room and stays. The keypad on the screen, its ticks and the game's own vibration can each be switched off.

**Words.** Visitors read the name as JASM; only the snake's large letters at the foot of the page say Bloody JASM, after the language it is written in. The button to the games is called "Open game library" everywhere. Short sentences with facts in them; a figure instead of an adjective. "Bloody fast" is the tag over the headline and appears nowhere else. Say what a thing does: "Keep: 50 MB, 150 MB, 500 MB".

## The pictures

The finished files are in `web/src/landing/art/`, 130 KB in all, and that is all the artwork the repository holds. The drawn pieces they are made of are large and stay out. To change or replace a scene, have the pieces drawn again:

1. Give the texts in [tools/website/art/pieces.md](../tools/website/art/pieces.md) to an image model, and put the results where that file says.
2. `python3 tools/website/art/shore.py PIECES` makes the first screen, `python3 tools/website/art/ride.py PIECES` the bus. They need Pillow and NumPy. The scripts cut each piece out, bring it down to one pixel a dot, set its tones and lay the pieces under each other.
3. The scripts say where each piece lies. `ride.py` writes that itself; what `shore.py` prints goes into `LAYERS_AS_SHEET_ROW_TOP_HEIGHT` in [hero-scene.ts](../web/src/landing/hero/hero-scene.ts). Scales and places are numbers at the top of each script: another drawing of a palm will need other ones.
4. `node tools/website/draw-brand.ts` draws the tab icons, the app icons and the pictures for shared links of the two main pages again. Needed when the mark or their words change.
5. `sh tools/library/build.sh WORK -f pictures -u pictures` draws the pictures for links to single games ([share-picture-canvas.ts](../tools/library/share-picture-canvas.ts)): the name at the lower left, the game as high as the picture on the right, and the light it throws on the dark in dots of 10 pixels. After a change of their look, raise `DESIGN_VERSION` in [share-picture-name.ts](../web/src/build/share-picture-name.ts), and all are made again.

The page does the rest while it runs. A picture holds only tones, one byte a dot; the light, the red and the pattern come from [hero-scene.ts](../web/src/landing/hero/hero-scene.ts) and [ride-painter.ts](../web/src/landing/ending/ride-painter.ts). So a new scene needs no dots drawn by anybody, and nobody should draw them: a dithered picture that is scaled turns to noise.

What makes a scene fit: one light, low and behind; dark shapes in front with a thin edge of light; three depths that move apart; one red thing; plain dark ground where the words stand, at least 45 % of the height.

`still-pixels.png` is one frame of a game (Street Fighter II, 240 × 160 dots of it); the comparison draws it large with the player's own upscalers, right of the line. The games' pictures on the billboards are frames of play, cut to 84 × 95.

## Tried and refused

- A light or silver page, and only near black next to near white. The greys between carry the design.
- Colour in the site's own pictures, city scenes and windows behind the text: "overshadowing".
- A bar at the side, straight, wavy or liquid; a box or a line around the bar at the top.
- Buttons with smooth round corners, neumorphic relief, smooth hover effects.
- A phone's body or a made-up phone menu around the game: J2ME was no operating system.
- Cards with descriptions and numbers beside each game in the library. A second game that plays.
- Buttons that float over a running game.
- A link on the first screen to the section right below it: scrolling does that.
- A headline of three lines, or one that does not say what is fast.
