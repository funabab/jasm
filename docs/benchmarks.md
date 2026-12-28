# Next to other J2ME emulators

Measured on the same two machines. The first visit and the sixty games of the other emulators are from 24 December 2026, the Mac's table of processor time from 25 December. On 28 December, with release core-5 of the emulator (797 KB), the speed tests were made anew for everyone on both machines, processor time and key response for everyone on the phone, and Jasm's first visit. Every number can be made again with the tools in [tools/rivals](../tools/rivals); the last section says how.

Until 28 December Jasm's speeds stood here too high. Its player lets a game's clock run late when the game asks for all the processor there is, by 5% on the Mac and 5 to 16% on the phone, and the benchmark counted by that clock. It now counts real seconds for everyone. The clocks of the others run right.

## What was compared

| Emulator | What it is | Version |
| --- | --- | --- |
| Jasm | This one. An interpreter and class library in Blood, compiled to WebAssembly; `web/src/emulator/machine/translator/` translates hot code to more WebAssembly | this commit |
| [J2ME-Loader](https://github.com/nikita36078/J2ME-Loader) | The Android app this is a port of. Converts a game's classes to Android's own format, which Android compiles to machine code | 1.9.1-play, the newest on Google Play |
| [j2me-web](https://github.com/MyHoldFast/j2me-web) | Mozilla's pluotsorbet, a Java virtual machine in JavaScript with its own compiler, kept up to date | commit `159aa59`, served locally |
| [freej2me-web](https://github.com/zb3/freej2me-web) | FreeJ2ME, a desktop emulator in Java, run by CheerpJ | the page at zb3.me, 14 December 2026 |
| [FreeJ2ME-Plus](https://tasemulators.github.io/freej2me-plus/) | A continued FreeJ2ME, run by CheerpJ | the web player on its page, 7 December 2026 |
| [wie](https://github.com/dlunch/wie) | An emulator for Korean phone platforms, in Rust, that also plays J2ME | the page at wie.dlunch.net, 24 December 2026 |

Left out: [javagames.cc](https://javagames.cc/) plays only the games it hosts, on the same engine as j2me-web. [j2me.online](https://j2me.online/) answered with server errors. KEmulator is a closed program that others took apart and changed.

**Machines.** A MacBook with an M2, macOS 27.3.1, Chrome 159 without a window. A Tecno CL6k (Helio G99, 8 GB, Android 16) with Chrome 159. The phone ran on its battery, and every run on it began with its surface between 39.2 and 39.5 °C, the emulators taking turns. A warm phone gives lower numbers to everyone: on 24 December, charging and at 46.6 °C, J2ME-Loader drew 1,792 scenes a second instead of 1,890.

## The first visit

What someone goes through who has never opened the page: an empty Chrome on the Mac, a connection of 20 Mbit/s with 50 ms there and back, and one game (Food Fight, 240 × 320) given to the page's own file button. The middle one of three runs.

|  | Jasm | j2me-web | freej2me-web | FreeJ2ME-Plus | wie |
| --- | ---: | ---: | ---: | ---: | ---: |
| Page ready, s | 0.6 | **0.2** | 22.5 | 2.3 | 6.3 |
| JAR chosen to first picture, s | **1.0** | 3.5 | 13.9 | 49.3 | 1.8 |
| Downloaded, MB | **1.0** | 6.0 | 29.7 | 24.4 | 8.9 |
| Memory, MB | 216 | **181** | 348 | 450 | 318 |

`Downloaded` is everything the page fetched in the whole run, which ends 15 seconds after the game's first picture, packed as a server sends it. Of Jasm's 1.0 MB (1,018,922 bytes) the module is 396 KB, unpacked 797 KB; 0.7 MB are there before the first picture. The preview of a game in the library was off (`play/?live=0`), because it downloads a second game; with it on, the first picture comes as soon. `Memory` is that of Chrome's page and graphics processes, the physical footprint as macOS counts it. J2ME-Loader takes 10.8 MB on the phone once it is installed.

## Processor time and key response

[tests/games/Reply.java](../tests/games/Reply.java) draws 30 simple pictures a second and flips the upper half of its screen at every key press. Ninety presses at random moments, thirty in the Mac's table; the middle one counts. The processor time is that of all of Chrome's processes over 12 seconds without a key press. On the Mac the emulators took turns for five rounds, and the middle value of each is shown. Jasm used its `Pixels` look, which does what the others do: enlarge the picture and nothing more.

On the Mac:

|  | Jasm | j2me-web | freej2me-web | FreeJ2ME-Plus | wie |
| --- | ---: | ---: | ---: | ---: | ---: |
| Processor, % of one core | **18** | **21** | 51 | 53 | 27 |
| Key to picture, ms | 21 | 26 | 27 | 41 | **11** |
| Longest gap between pictures, ms | 52 | 52 | 53 | 55 | **51** |
| Memory, MB | **179** | **172** | 439 | 384 | 305 |

Jasm and j2me-web are level in processor time and memory: the rounds differ by more than the two do. Jasm took 11 to 21% and 172 to 216 MB, j2me-web 17 to 21% and 166 to 178 MB. Jasm's memory comes out near 175 or near 217 MB, by what Chrome's graphics process holds; in single runs on the same day the higher figure was the usual one.

A repeat on 28 December, two rounds of ninety presses, gave Jasm 18% and 23 ms.

On the phone (two rounds, one for FreeJ2ME-Plus; J2ME-Loader's figure is that of the process the game runs in; Chrome's hold the whole browser, so memory is left out):

|  | Jasm | j2me-web | freej2me-web | FreeJ2ME-Plus | wie | J2ME-Loader |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Processor, % of one core | 65 | 71 | 123 | 183 | 103 | **26** |
| Key to picture, ms | 34 | 31 | 49 | – | **16** | – |
| Longest gap between pictures, ms | 71 | 52 | 73 | – | **52** | – |

## Speed

[tests/games/Bench.java](../tests/games/Bench.java) is one JAR with thirteen kinds of work, the same for everyone, using nothing outside CLDC 1.1 and MIDP 2.0. The numbers are pieces of work in a real second, so more is better. Every piece has a known answer that is checked. Each test warms up for as long as it is measured, because all of these emulators but wie compile code while it runs. The best round is shown: of two on the Mac, of three on the phone, of two there for FreeJ2ME-Plus and one for freej2me-web.

| Test | A piece of work |
| --- | --- |
| ints | 20,000 rounds of multiplying, shifting and branching |
| arrays | a sieve over 8,192 flags, then 4,096 bytes packed into ints |
| calls | Fibonacci of 16 by recursion and 4,000 virtual calls |
| objects | 20 lists of 100 nodes, made and walked |
| longs | 60 products of 3 × 3 matrices in 16.16 fixed point, as 3D games did them |
| floats | 4,000 rounds of float arithmetic |
| strings | 40 strings joined, put in a `Hashtable` and a `Vector`, read back |
| fill | 40 rectangles of 100 × 120 and 40 lines |
| sprites | 101 images of 32 × 32 with transparent corners |
| turned | the same through `drawRegion`, mirrored and rotated |
| pixels | 21 blocks of 64 × 64 through `drawRGB`, most of them half transparent |
| text | 20 lines of text |
| scene | a game's picture: 240 × 320 of tiles, 40 sprites, a line of text |

On the Mac:

|  | Jasm | j2me-web | freej2me-web | FreeJ2ME-Plus | wie |
| --- | ---: | ---: | ---: | ---: | ---: |
| ints | 49,329 | 52,068 | **52,974** | 51,405 | 127 |
| arrays | 30,632 | 7,952 | **35,525** | 35,293 | 55 |
| calls | **41,181** | 17,792 | 35,187 | 35,222 | 196 |
| objects | **87,331** | 22,761 | 85,419 | 85,220 | 264 |
| longs | **480,312** | 25,753 | 73,678 | 74,989 | 550 |
| floats | **72,118** | 11,234 | 28,940 | 28,672 | 408 |
| strings | 35,764 | 31,810 | **42,313** | 37,632 | 1,405 |
| fill | **9,489** | 4,921 | 483 | 1,767 | 845 |
| sprites | **27,081** | 6,784 | 41 | 3,617 | 1,187 |
| turned | **18,415** | 1,388 | 22 | 506 | 771 |
| pixels | **17,349** | 221 | 873 | 4,196 | 1,225 |
| text | **15,680** | 2,350 | 703 | 1,788 | 1,179 |
| scene | **21,138** | 1,605 | 28 | 1,091 | 1,057 |

On the phone:

|  | Jasm | j2me-web | freej2me-web | FreeJ2ME-Plus | wie | J2ME-Loader |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| ints | 13,806 | 26,129 | 25,116 | 24,175 | 13 | **32,127** |
| arrays | 5,968 | 2,552 | 9,325 | 9,237 | 11 | **16,080** |
| calls | 5,003 | 4,760 | 8,337 | 8,202 | 50 | **73,728** |
| objects | 14,646 | 5,792 | **16,021** | 13,394 | 47 | 15,329 |
| longs | 92,647 | 7,092 | 1,822 | 1,809 | 70 | **168,791** |
| floats | 29,252 | 4,631 | 12,355 | 12,416 | 38 | **40,327** |
| strings | 6,612 | 5,337 | 7,559 | 6,253 | 196 | **47,616** |
| fill | 1,926 | 1,155 | 59 | 409 | 195 | **3,808** |
| sprites | **4,563** | 1,027 | 23 | 942 | 251 | 3,264 |
| turned | **3,096** | 290 | 9 | 20 | 160 | 1,052 |
| pixels | **2,608** | 34 | 7 | 1,147 | 257 | 969 |
| text | **3,234** | 164 | 90 | 45 | 253 | 2,573 |
| scene | **3,490** | 123 | 3 | 60 | 214 | 1,890 |

Jasm leads in drawing, on the phone also against the native app, except for plain rectangles and lines. It is behind in these:

- **Method calls, strings and arrays on the phone.** J2ME-Loader makes 15 times as many calls, 7 times as many strings and 2.7 times as many array passes. Android compiles a game to machine code of its own; Jasm's code goes through WebAssembly and checks more on the way.
- **Arrays and strings on the Mac.** The two emulators on CheerpJ are ahead by up to 16% and 18%. They run Java on the browser's own garbage collector and compiler, where Jasm keeps its objects in a block of memory.
- **Key response.** wie answers a key about 12 ms sooner on the Mac and 18 ms sooner on the phone. The likely reason is that Jasm draws in a worker, whose pictures reach the page a refresh of the display later.
- **Processor time next to an app.** J2ME-Loader needs two fifths of what Jasm needs in Chrome.

## How many games start

Sixty games drawn at random from the Internet Archive's pack, the same sixty for each web emulator on the Mac. A game counts when it shows its title, its menu or play. A blank screen, an error or a maker's logo that never goes away does not count.

| Jasm | wie | freej2me-web | j2me-web | FreeJ2ME-Plus |
| ---: | ---: | ---: | ---: | ---: |
| **60** | 56 | 54 | 48 | 43 |

Jasm had one try of 25 seconds. The others got at least two more for each game they failed, of 40 to 100 seconds, and the best try counts. The pictures were judged by eye. What went wrong for the others:

- **FreeJ2ME-Plus:** eight games freeze its page, seven stay white and two JARs are not read. Five of the 43 run where a visitor cannot see them properly, because its page puts them out of view or leaves its loading picture in front. They are counted all the same.
- **j2me-web:** four games stay black, three stop at the Gameloft logo, two JARs are not read, one freezes the page, one never finishes loading and one ends in an error.
- **freej2me-web:** four games freeze its page, one stays white and one says that the phone is not the right one.
- **wie:** two JARs are not read, one game crashes and one stops at the Gameloft logo.

J2ME-Loader was not part of this, because it cannot be driven the same way.

## What these numbers do not say

- The benchmark was written for this comparison by the author of one of the emulators in it. Jasm was made faster with its help, the others were not. Its source is in the repository, so it can be checked and argued with.
- `scene` draws into an image, because emulators hold a game to a phone's pace on the screen. Real games gain less: at 30 pictures a second all that is left over is battery.
- The 60 games are a random draw from the Internet Archive's pack of 1,654, which is also what Jasm was developed against. That favours Jasm. A different collection would show more failures in it.
- The key response of FreeJ2ME-Plus is missing from the table for the phone.
- One phone, one computer, one browser. Firefox and Safari were not measured.

## The package for other websites

`package` in `tools/rivals/emulators.ts` is the player that `jasm-player` puts on a page. On 28 December 2026 it and the website's player, both with release core-6, took turns at the speed test on the phone: four full rounds of the website, five of the package, each from below 40.5 °C. The middle values of the 13 tests differ by 1.2% on average, in favour of the website; `floats` and `ints` are 7 to 8% lower in the package, `strings` 5% higher. The website's player was 1.6% below the table above, which was measured from below 39.5 °C.

## Making them again

```sh
sh tools/emulator/build-wasm.sh
node tools/website/serve.ts 8123 &
node tools/website/serve.ts 8132 --site sdk/dist &   # the package, after npm --prefix sdk run build
(cd j2me-web && python3 server.py 8131) &         # a clone of its repository
npm install
python3 tests/emulator/class_library.py --bench .blood/bench.jar
python3 tests/emulator/class_library.py --reply .blood/reply.jar
node tools/rivals/measure.ts GAME.jar visit.json --runs 3 --secs 10
node tools/rivals/bench.ts .blood/bench.jar bench1.json --secs 200
node tools/rivals/reply.ts .blood/reply.jar reply.json --look pixels     # several times, and the middle values
node tools/rivals/compat.ts GAMES.txt OUT --only jasm
python3 tools/rivals/sheet.py OUT GAMES.txt OUT/sheet- jasm j2meweb freej2me plus wie
python3 tools/rivals/table.py bench bench1.json bench2.json
```

For an Android phone connected with `adb`, open `http://localhost:8123/404#rivals` in its Chrome and put `PHONE=SERIAL COOL=39.5` before the `node` commands. Only that tab is used.
