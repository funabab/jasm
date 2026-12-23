<img src="assets/icon.svg" width="64" height="64" alt="">

# Bloody Jasm

Plays J2ME games in a browser tab. A port of [J2ME-Loader](https://github.com/nikita36078/J2ME-Loader) to [Blood](https://blood-lang.org/), compiled to WebAssembly for the web and to a C library for native apps.

## Run it

```sh
sh tools/wasm.sh              # builds web/bin/jasm.wasm, which is not in the repository
node tools/serve.mjs 8080     # then open http://localhost:8080/
```

Apart from that file, `web/` is a static site with no build step. Any static host will do, as long as it is served over HTTPS, which WebGPU, the File System API and offline use need.

## Build it

| What | Command | Result |
| --- | --- | --- |
| Browser | `sh tools/wasm.sh` | `web/bin/jasm.wasm` |
| macOS player | `sh native/mac.sh` | `.blood/jasm-mac GAME.jar` |
| Command line | `blood build jasm.cli.main -o .blood/jasm` | plays a JAR without a window, for tests |
| Tests | `blood test` | |

Written for Blood 0.0.19. The browser build also needs `wasm-ld` (`brew install lld@21`).

## Where things are

- `core/`: the emulator. Java bytecode is translated to register code, and runs in a 64 MB block of guest memory with its own garbage collector and green threads. The Java and MIDP classes are declared in `core/api/*.api`, which `tools/gen_api.py` turns into `core/gen_api.blood`.
- `wasm/abi.blood`: the 15 functions every host calls. `native/mac.m` is the shortest full example of a host.
- `web/js/`: the browser host. One worker per game, sound in an AudioWorklet, the picture in WebGPU.
- `web/play/`: the games page and the player. `web/index.html` is the landing page.
- `tools/upscaler/`: how the upscaler was trained. `frames.py` plays games and keeps pictures, `pack.sh` puts them in one zip with the scripts, and `colab.ipynb` trains both networks from that zip.

## Change where games come from

The site holds no games. `web/sources.json` lists the built-in sources:

```json
[
  { "id": "archive", "kind": "catalog", "name": "Internet Archive", "url": "catalog/archive.json" },
  { "id": "mine2",   "kind": "archive", "name": "Another item", "item": "java-games-collection-1" },
  { "id": "gh",      "kind": "github",  "name": "A repository", "repo": "someone/jars", "path": "games" }
]
```

Kinds are modules in `web/js/sources/`. To support another kind of place, write one with `list(source)` and `open(source, entry)` and add it to `KINDS` in `index.js`. Visitors can add their own sources on the page without any of this.

A `catalog` is a JSON file. Only `title` and `file` are needed:

```json
{ "name": "My games", "base": "https://example.org/jars/",
  "games": [{ "title": "Snake", "file": "snake.jar", "maker": "Nokia", "size": 61440, "screen": "240x320" }] }
```

Every game has an address, such as `play/#/play/bounce-tales`. For a source that is not built in, the address carries it: `?from=archive.org/details/ITEM`.

`web/catalog/archive.json` was made by `tools/survey.py`, which plays each JAR unattended, and `tools/catalog.py`, which keeps those that reached moving pictures.

## What does not work

Online play, Bluetooth, the camera, AMR and SMAF sound, and games that need Mascot Capsule 3D. Blood 0.0.19 does not build static libraries for Android, so Android phones use the web version.

## Licence

See [NOTICE](NOTICE).
