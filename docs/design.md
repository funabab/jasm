# How the site looks and behaves

The rules behind `web/landing/` and `web/play/`. They came out of five rounds of drafts.

## Everywhere

- **Ground.** Dark greys only, #121212 to #262626, with cells up to #343434. Nothing lies behind text except plain ground. One red, unsaturated: #be5c56 for the mark, #b8544e under white text (4.8:1).
- **Dots.** Whatever comes, goes or changes does it dot by dot: `dissolve` and its relatives in `web/js/dither.js`. Things made of dots move every 45 to 83 ms, never with every picture of the display.
- **Keys.** A button is a key of an old phone: corners cut in 3 px steps, one flat face, a lower edge that darkens in dots. It goes down when pressed. A key that does nothing is not drawn.
- **Reduced motion.** Nothing moves by itself, and every change is immediate.
- **Mark.** A heart with eyes and teeth, 11 × 10 dots (`web/logo.svg`, `web/icon.svg`). The drop belongs to Blood, the language.

## Landing page

- The headline stays "J2ME emulator under 1 MB" as long as the emulator is: `jasm.wasm` is 888 KB. A first visit with one game is 1.0 MB.
- The game plays by itself, silent. Whoever takes it gets the whole window, sound and every key; Close, Escape or the way back ends that.
- Numbers come from [benchmarks.md](benchmarks.md) and stand in `web/landing/bench.js`. Change both.
- The billboards of the ride link to games by their address (`GAMES` in `web/landing/art/ride.js`). `node tools/app.mjs` checks that the games are there.

## Library

- One game in the middle plays; the others stand beside it in grey dots. The library has to look finished without covers: `covers.js` paints one from the name.
- Name, Previous, Play and Next keep their places for every game.
- The bar is a map of the shelf: Recent, Popular, All games. In All games each dot is a letter.

## Game view

- Nothing floats over the game, and nothing that opens moves or resizes it. On a phone held upright it is as wide as the screen.
- On a wide screen the bar goes after two seconds and comes back for the pointer or Tab. On a phone it has its own room and stays.
- The keypad on the screen, its ticks and the game's own vibration can each be switched off.
