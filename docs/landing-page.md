# The landing page

Scripts and styles are in `web/src/landing/`, with a folder for each section. [design.md](design.md) says how it looks, moves and is worked, [browser-host.md](browser-host.md#the-showcase) which game it plays.

## How the page is put together

- `landing.css` only imports the styles of the sections, and the order counts: later files override earlier ones of the same weight, above all in the media queries. New styles go to the section they belong to, not to the end of the list.
- The styles are written into the HTML, so every rule counts against the 20,000 bytes the page may have when packed.
- `page.ts` starts only what the first screen needs. The other scripts are fetched when the reader comes near their section (`whenNear`), the one for the bars when the browser is idle.
- The game waits until its section is well inside the window (`WELL_INSIDE_WINDOW`). Touching the edge is not enough, because fetching a game must not slow down the first paint.
- The dots of a section's upper edge have z-index -1 and the bus ride -2. `.end` makes a stacking context of its own, so that both stay in front of its ground.

## Everything that moves

- The dot pattern stands still on a fixed grid while the light under it changes. So the light is worked out in greys first, and the whole picture is turned into dots last.
- On a phone the browser's toolbar changes the height of the window while the reader scrolls. The first screen and the bus ride ignore a new size when the width is the same and the pointer is coarse. Laying out anew would make the picture jump.
- What moves also stops in a hidden tab.

## The first screen

- `day.webp` holds the layers one under the other: tone in red, what is drawn in green. `LAYERS_AS_SHEET_ROW_TOP_HEIGHT` has the row in the sheet, the row in the scene and the height of each.
- The sheet is uploaded without colour conversion, since its values are data and not colours.
- `buildProgram` asks `KHR_parallel_shader_compile` whether the shader is ready before it asks for the result. Asking for the result at once makes the page wait for the compiler.
- Without WebGL, or when its context is lost, the finished picture `day.png` stands there.
- While a file is held over the page the sun grows less on a narrow window, where the words are close above it.
- The streaks of the speed tag start at its first letter, row by row (`speed-tag.ts`). They need the font, so they wait for it.

## A file held over the page

In `file-drop.ts`.

- `dragleave` comes for every element that is left, so the elements entered are counted. The count can go wrong. `dragover`, which comes several times a second while the file is there, puts it right.
- When no `dragover` came for a second, the file counts as gone. After the page was blocked for a while this timer may run before the events that waited, so they get another 250 ms.
- A file held over a lower part of the page brings the first screen. Taken away again, the page goes back to where it was. Nothing of this happens while a game is being played.
- When the visitor comes back from the player, a browser may show the page as it was left, so `pageshow` puts the words back.

## The bar

- The runner's place depends only on the place in the page (`navigation.ts`), and it hops as [in the library](library-page.md#the-map-in-the-bar). On phones there is one trail for the whole page instead of one between each two names.
- The leap into the button is the one thing that runs by time (`leap.ts`): crouch, flight, hit, and the red that fills the button.

## The game

- The demo ends with the release of a key that nobody held (`takeOver` in `game-demo.ts`). It counts as input of the visitor and does nothing in the game.
- Sound has to be asked for inside the click or key press that starts playing (`game-sound.ts`). Browsers give none if it is asked for later.
- Before the game has the focus, keys mean the game only when it is in view and the page has not scrolled for 500 ms (`game-input.ts`). Whoever scrolls with the arrow keys goes past it.
- A key held down repeats. The page must not get the repeats of a key that the game has, or it scrolls.
- The switches give the focus back to the game after a click. Otherwise Enter would press the switch again and not OK.
- Keys that the demo presses are shown for at least 170 ms (`demo-keys.ts`). They are often down for less than one picture.
- When the visitor stops playing, the last picture stays until the demo's new one is there. A download or a failure shows itself instead.
- A failure is shown for 1.6 seconds before the next game is tried (`phase-pacer.ts`).
- The light around the game reaches 168 px to the sides but 18 px up and down, because the words above and below stand on plain ground (`game-glow.ts`).
- On a phone the two groups of keys share the width in two equal columns, and the keys get narrower below 380 px. Nothing in the section may make a column wider, or everything in the middle moves aside; so a long name breaks into two lines.
- Both groups of keys have five rows, and the right one stands one row lower. That puts the middle of the arrows and OK on one line.
- Only under `npm run dev`, `?state=fetching`, `starting`, `failed` or `broken` shows one state of the loading screen without the emulator.

## The features

- A drawing counts steps of 83 ms up to `steps`. `AT_REST` is the picture before and after, and all that reduced motion shows.
- `keepSquaresWhole` takes the inner width of the element round a drawing, padding included. That element gets no padding at its sides, or the drawing stands aside.
- The comparison draws no larger than 10.5 times the original, for the memory it takes. The limit is not a whole number on purpose: at a whole scale the upscaler Smooth gives the same picture as the original.
- The emulator gives its pixels with blue first, so the upscalers expect that. `upscaler-comparison.ts` swaps red and blue of the still picture.
- The controller goes on playing by itself 6 seconds after the visitor's last press.
- Drawings and texts that are in the window when the script starts stay as they are. Only what is below comes in dots.

## For developers

`Developers.astro` shows `web/src/docs/ways.md`, with the code boxes and tabs of the [docs](website.md#the-docs). It says what the package is and leads there; everything else belongs into the docs.

## The bars

The front of loose dots in a bar moves by whole tiles of its pattern (16 px, animation `run` in `speed.css`). A dot that is lit then stays lit where it is.

## The bus ride

- `BILLBOARD_GAMES` has the order of the pictures in `boards.webp`. `tools/library/check.ts` rewrites the addresses in that file, so each entry keeps its form: title, then `href: 'play/NAME/'`.
- `ride.webp` holds the pieces like `day.webp`. `tools/website/art/ride.py` writes `ride-layout.ts`, whose field names are used in `ride-painter.ts`.
- The painter lays the pieces from far to near in greys, one byte a dot. A second buffer says which row of greys a dot takes, a third has the billboards' own colours.
- `CHANCES` is a table because the sky and the sea ask for a chance at every dot of every frame.
- The picture starts below the words and never goes behind them (`fit` in `bus-ride.ts`). The room is measured with the longest name of a game in the link, so the picture stays where it is when a name breaks into a second line.
- When the pictures cannot be loaded, the section gets the class `bare` and the words stand by themselves.

## The snake

- In the field `-1` is a bare cell, `0` a dot, and more is the number of steps until the dot is back.
- The end of the body does not count as an obstacle, because it moves on in the same step.
- Out of sight the snake goes back to its beginning and gives the arrow keys back to the page. In a hidden tab it only stops.
- The best score (`snake-best` in `localStorage`) counts only what was eaten with the arrow keys.
- With a mouse the snake waits at the cell that is pointed at. After a tap it goes on by itself.
