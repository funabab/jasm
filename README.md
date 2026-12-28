<p align="center">
  <img src="docs/pictures/landing-page.png" alt="The JASM landing page: J2ME emulator under 1 MB">
</p>

<h1 align="center">Bloody JASM</h1>

<p align="center">
  Play the Java games of old phones in a browser tab.
</p>

<p align="center">
  <a href="https://jasm.devfunsho.me/"><b>Play</b></a> ·
  <a href="https://jasm.devfunsho.me/docs/"><b>Developer docs</b></a> ·
  <a href="#run-it-yourself">Run it yourself</a> ·
  <a href="#contribute">Contribute</a> ·
  <a href="docs/README.md">How it is built</a>
</p>

JASM is a J2ME emulator of less than 1 MB. It is a port of [J2ME-Loader](https://github.com/nikita36078/J2ME-Loader), the Android app, to the programming language [Blood](https://blood-lang.org/), compiled to WebAssembly. There is nothing to install and no server behind it: games run in your browser, and your saves stay there.

<table>
  <tr>
    <td width="33%"><img src="docs/pictures/game.png" alt="A game on a phone, with arrows and digits below it"></td>
    <td width="33%"><img src="docs/pictures/upscalers.png" alt="The same picture without and with an upscaler, left and right of a line"></td>
    <td width="33%"><img src="docs/pictures/controller.png" alt="The settings of a connected controller"></td>
  </tr>
  <tr>
    <td align="center">Touch, keyboard or controller</td>
    <td align="center">Eight upscalers to compare</td>
    <td align="center">Every button can be changed</td>
  </tr>
</table>

<p align="center"><sub>The game is Red Route, our own. Its source is in <a href="demo/">demo/</a>.</sub></p>

## What it does

- **Lists 13,745 games** of the Internet Archive, with search. Your browser fetches a game from there when you play it; this repository holds none of them.
- **Plays your own files.** Drop a `.jar` on the page, or open a folder where the browser allows it.
- **Saves at any moment**, and goes on where you left a game.
- **Works without a connection**, with the games you have played, and can be installed as an app.
- **Knows the phones' own extras**: 3D (M3G and Mascot Capsule), sound, the camera, files, and the classes of Nokia, Siemens and others.
- **Turns landscape games** upright, and lets you type in games that ask for a name.

It needs Safari 16.4, Chrome 91 or Firefox 114, or a later version.

## On your own website

`jasm-player` puts a phone game on any page. You give it a JAR file; it brings the emulator, the phone's keys, sound, controllers and saves.

```js
import { createPlayer } from 'jasm-player';

createPlayer('#game', { jar: '/games/my-game.jar' });
```

| You have | Start here |
| --- | --- |
| A site built with npm | [Quick start](https://jasm.devfunsho.me/docs/quick-start/) |
| A framework | [React](https://jasm.devfunsho.me/docs/react/), [Vue](https://jasm.devfunsho.me/docs/vue/), [Svelte](https://jasm.devfunsho.me/docs/svelte/), [Angular](https://jasm.devfunsho.me/docs/angular/) |
| Plain HTML | [One script and a tag](https://jasm.devfunsho.me/docs/installation/#without-npm), or [an iframe](https://jasm.devfunsho.me/docs/iframe/) |
| Only a JAR file and a terminal | [`npx jasm-player game.jar`](https://jasm.devfunsho.me/docs/command-line/) |

The [developer docs](https://jasm.devfunsho.me/docs/) also cover [saves](https://jasm.devfunsho.me/docs/saving/), [styling](https://jasm.devfunsho.me/docs/styling/) and [every option](https://jasm.devfunsho.me/docs/options/).

## How it compares

| | JASM | J2ME-Loader | Next best in a browser |
| --- | ---: | ---: | ---: |
| Test scenes drawn in a second, Android phone | **3,490** | 1,890 | 214 |
| The same on a MacBook | **21,138** | not on Mac | 1,605 |
| Download for a first game | **1.0 MB** | 10.8 MB | 6.0 MB |
| Games that start, of the same 60 | **60** | not tested | 56 |

JASM is not first in everything: J2ME-Loader needs less processor time, and one web emulator answers keys sooner. [docs/benchmarks.md](docs/benchmarks.md) has all figures, how they were measured, and what they do not say.

## What does not work

- Online play in the browser. Web pages may not reach the servers games ask for.
- Bluetooth between two phones.
- Some sounds: wideband AMR and iMelody. SMAF tunes play with other instruments than on a Yamaha chip.

[docs/parity.md](docs/parity.md) compares every class and setting with J2ME-Loader.

## Run it yourself

You need [Node](https://nodejs.org/) 24 or later. The build downloads the finished emulator, so you do not need Blood.

```sh
git clone https://github.com/funabab/jasm.git
cd jasm
npm ci
npm --prefix web ci
npm --prefix web run build
node tools/website/serve.ts 8080
```

Then open <http://localhost:8080/>. There is also a small player for macOS and one for the command line: see [Building](docs/development.md#building).

## Contribute

**A game does not work?** [Open an issue](https://github.com/funabab/jasm/issues) with its name, your browser and what you saw. Please do not attach the game.

**You want to change something?**

1. Read [how the parts fit together](docs/README.md#how-it-fits-together). The emulator (`core/`, `wasm/`) is written in Blood, the website (`web/`) in TypeScript and Astro. You need Blood only for the emulator.
2. Run `npm install` once. It brings the tools and checks every commit.
3. While you work, `npm --prefix web run dev` shows the site, and `node tools/verify.ts quick` checks your change in seconds.
4. Before a pull request, run `node tools/verify.ts full`. It plays the site in Chrome, takes a few minutes, and also needs Python and a JDK.

[AGENTS.md](AGENTS.md) has the rules for the code, for people and for coding agents. For something new, or a change of how the site looks, please open an issue first.

## Licence

[Apache License 2.0](LICENSE), like J2ME-Loader, whose authors did the work this is built on. [NOTICE](NOTICE) names them and everything else that comes from others.
