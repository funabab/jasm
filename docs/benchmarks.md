# Next to other J2ME emulators

Measured on 24 December 2026 on the same two machines. On 25 December Jasm was measured again on the Mac, after its module had shrunk from 1,032 to 888 KB: the speed tests came out as before, old and new version taking turns, and of the sixty games below all still start. The first visit was measured again the same day, last with the pages as Astro builds them. The table of processor time and key response for the Mac was made anew that day for every emulator, because its first version rested on a single run each. The phone was not measured again. On 28 December the module became 797 KB. In fifteen games it needed a tenth less processor time than the module of 25 December, and in the thirteen tests of [Speed](#speed), run in Node, it was level in six and 14 to 53% faster in seven: objects, strings, sprites, turned, pixels, text and scene. The tables stand as they were. Every number can be made again with the tools in [tools/rivals](../tools/rivals); the last section says how.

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

**Machines.** A MacBook with an M2, macOS 27.3.1, Chrome 159 without a window. A Tecno CL6k (Helio G99, 8 GB, Android 16) with Chrome 159. The phone was charging and warm, and Android had slowed its processor to 1.7 of 2.2 GHz; every run on it began with its surface just under 46.6 °C, so that all of them were slowed alike. A cool phone gives higher numbers to everyone.

## The first visit

What someone goes through who has never opened the page: an empty Chrome on the Mac, a connection of 20 Mbit/s with 50 ms there and back, and one game (Food Fight, 240 × 320) given to the page's own file button. The middle one of three runs.

|  | Jasm | j2me-web | freej2me-web | FreeJ2ME-Plus | wie |
| --- | ---: | ---: | ---: | ---: | ---: |
| Page ready, s | 0.5 | **0.2** | 22.5 | 2.3 | 6.3 |
| JAR chosen to first picture, s | **1.1** | 3.5 | 13.9 | 49.3 | 1.8 |
| Downloaded, MB | **1.0** | 6.0 | 29.7 | 24.4 | 8.9 |
| Memory, MB | 213 | **181** | 348 | 450 | 318 |

`Downloaded` is everything the page fetched until the game's first picture, packed as a server sends it. The module is 436 KB of Jasm's 1.0 MB (981,740 bytes); unpacked it is 888 KB. The preview of a game in the library was off (`play/?live=0`), because it downloads a second game; with it on, the first picture comes as soon. Built by Astro the page is ready in 0.5 instead of 0.9 seconds and the first picture there after 1.1 instead of 1.4, both versions measured in turns. `Memory` is that of Chrome's page and graphics processes, the physical footprint as macOS counts it. J2ME-Loader takes 10.8 MB on the phone once it is installed.

## Processor time and key response

[tests/games/Reply.java](../tests/games/Reply.java) draws 30 simple pictures a second and flips the upper half of its screen at every key press. Thirty presses; the middle one counts. The processor time is that of all of Chrome's processes over 12 seconds without a key press. On the Mac the emulators took turns for five rounds, and the middle value of each is shown. Jasm used its `Pixels` look, which does what the others do: enlarge the picture and nothing more.

On the Mac:

|  | Jasm | j2me-web | freej2me-web | FreeJ2ME-Plus | wie |
| --- | ---: | ---: | ---: | ---: | ---: |
| Processor, % of one core | **18** | **21** | 51 | 53 | 27 |
| Key to picture, ms | 21 | 26 | 27 | 41 | **11** |
| Longest gap between pictures, ms | 52 | 52 | 53 | 55 | **51** |
| Memory, MB | **179** | **172** | 439 | 384 | 305 |

Jasm and j2me-web are level in processor time and memory: the rounds differ by more than the two do. Jasm took 11 to 21% and 172 to 216 MB, j2me-web 17 to 21% and 166 to 178 MB. Jasm's memory comes out near 175 or near 217 MB, by what Chrome's graphics process holds; in single runs on the same day the higher figure was the usual one.

On the phone (a single run each, so read small differences as none; J2ME-Loader's figure is that of the process the game runs in; Chrome's hold the whole browser, so memory is left out):

|  | Jasm | j2me-web | freej2me-web | FreeJ2ME-Plus | wie | J2ME-Loader |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Processor, % of one core | 78 | 78 | 130 | 186 | 104 | **26** |
| Key to picture, ms | 27 | 30 | 66 | – | **15** | – |
| Longest gap between pictures, ms | 60 | 54 | 92 | – | **50** | – |

## Speed

[tests/games/Bench.java](../tests/games/Bench.java) is one JAR with thirteen kinds of work, the same for everyone, using nothing outside CLDC 1.1 and MIDP 2.0. The numbers are pieces of work a second, so more is better. Every piece has a known answer that is checked. Each test warms up for as long as it is measured, because all of these emulators but wie compile code while it runs. The better of two rounds is shown.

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
| ints | 50,386 | **51,813** | 51,149 | **51,813** | 120 |
| arrays | 31,783 | 8,088 | **35,768** | 35,442 | 54 |
| calls | **42,414** | 18,068 | 35,328 | 35,002 | 182 |
| objects | 78,076 | 23,273 | 83,800 | **86,693** | 252 |
| longs | **508,946** | 25,958 | 74,603 | 75,700 | 518 |
| floats | **75,549** | 11,381 | 28,558 | 28,800 | 383 |
| strings | 29,490 | 30,689 | **41,728** | 38,068 | 1,432 |
| fill | **10,270** | 4,840 | 491 | 1,785 | 894 |
| sprites | **25,849** | 6,873 | 41 | 3,669 | 1,219 |
| turned | **13,285** | 1,405 | 22 | 511 | 789 |
| pixels | **16,047** | 223 | 887 | 4,226 | 1,274 |
| text | **14,884** | 2,512 | 723 | 1,788 | 1,287 |
| scene | **19,596** | 1,637 | 29 | 1,068 | 1,068 |

On the phone:

|  | Jasm | j2me-web | freej2me-web | FreeJ2ME-Plus | wie | J2ME-Loader |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| ints | 20,251 | 22,183 | 21,632 | 20,695 | 13 | **30,336** |
| arrays | 6,044 | 1,970 | 7,920 | 7,648 | 9 | **15,232** |
| calls | 5,084 | 3,980 | 7,065 | 6,828 | 37 | **69,934** |
| objects | 14,066 | 4,818 | 14,095 | 12,072 | 44 | **14,534** |
| longs | 92,724 | 5,838 | 1,546 | 1,479 | 84 | **159,425** |
| floats | 28,972 | 3,920 | 11,017 | 10,432 | 38 | **38,285** |
| strings | 5,163 | 4,640 | 7,323 | 5,009 | 170 | **43,813** |
| fill | 1,957 | 959 | 49 | 345 | 169 | **3,552** |
| sprites | **4,216** | 847 | 21 | 826 | 202 | 3,104 |
| turned | **2,125** | 248 | 8 | 16 | 137 | 985 |
| pixels | **2,532** | 29 | 10 | 706 | 217 | 915 |
| text | **2,562** | 150 | 77 | 24 | 236 | 2,436 |
| scene | **3,178** | 140 | 3 | 47 | 184 | 1,792 |

Jasm leads in drawing, on the phone also against the native app, except for plain rectangles and lines. It is behind in these:

- **Method calls, strings and arrays on the phone.** J2ME-Loader makes 14 times as many calls, 8 times as many strings and 2.5 times as many array passes. Android compiles a game to machine code of its own; Jasm's code goes through WebAssembly and checks more on the way.
- **Arrays, objects and strings on the Mac.** The two emulators on CheerpJ are ahead by 13%, 11% and 41%. They run Java on the browser's own garbage collector and compiler, where Jasm keeps its objects in a block of memory.
- **Key response.** wie answers a key about 11 ms sooner on both machines. The likely reason is that Jasm draws in a worker, whose pictures reach the page a refresh of the display later.
- **Processor time next to an app.** J2ME-Loader needs a third of what Jasm needs in Chrome.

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

## Making them again

```sh
sh tools/emulator/build-wasm.sh
node tools/website/serve.ts 8123 &
(cd j2me-web && python3 server.py 8131) &         # a clone of its repository
npm install
python3 tests/emulator/class_library.py --bench .blood/bench.jar
python3 tests/emulator/class_library.py --reply .blood/reply.jar
node tools/rivals/measure.ts GAME.jar visit.json --runs 3 --secs 10
node tools/rivals/bench.ts .blood/bench.jar bench1.json --secs 200
node tools/rivals/reply.ts .blood/reply.jar reply.json --look pixels     # five times, and the middle values
node tools/rivals/compat.ts GAMES.txt OUT --only jasm
python3 tools/rivals/sheet.py OUT GAMES.txt OUT/sheet- jasm j2meweb freej2me plus wie
python3 tools/rivals/table.py bench bench1.json bench2.json
```

For an Android phone connected with `adb`, open `http://localhost:8123/404#rivals` in its Chrome and put `PHONE=SERIAL COOL=46.6` before the `node` commands. Only that tab is used.
