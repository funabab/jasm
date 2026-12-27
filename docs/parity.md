# Parity with J2ME-Loader

What this port does, item by item, next to what upstream does.

- This tree: branch `parity-speed-size`, read on 2026-12-23 at commit `e7b2630`, with the two small
  changes of the commit that added this file (manifest lines cannot set system properties; `NOTICE`). Line numbers are those
  of the committed files.
- Upstream: J2ME-Loader commit `4c6da84`. Upstream paths are relative to `app/src/main/java/` unless
  they start with `cpp/` or `assets/` (relative to `app/src/main/`). Short forms: `lcdui/` =
  `javax/microedition/lcdui/`, `shell/` = `javax/microedition/shell/`, `config/` =
  `ru/playsoftware/j2meloader/config/`, `cldc/` = `org/microemu/cldc/`.
- Paths in the "Here" column are relative to the repository root.

## How to read the tables

Status is one of:

- **done**: the handler is real code, and what was read of it matches upstream or MIDP. Known small
  differences are written in the row.
- **partial**: real code, but part of the item is a stub, is absent, or behaves differently in a way a
  game can see.
- **missing**: not declared, or declared with nothing behind it.
- **not applicable**: belongs to Android or to upstream's own shell, with the reason.
- **unknown**: could not be settled by reading; the row says what would settle it.

"How checked" uses these words and no others:

- **read handler**: the Blood (or JavaScript, or Objective-C) source of the handler was read.
- **read api**: the declaration in `core/api/*.api` was read and its handler name resolves to a
  defined function (`core/gen_api.blood` contains no `vm.unfinished` call); the body was not read
  line by line.
- **self-test "NAME"**: a check of that name in `tests/games/Checks.java`, a MIDlet of 39 checks (146 since the host interface) that
  `tests/emulator/class_library.py` compiles against classes generated from `core/api` and plays in the
  command-line build. The project reports that all 39 passed at the head of the branch (`f004256`;
  `e7b2630` after it changes only `tools/emulator/build-wasm.sh`). It was not run again for this document.
- **unit test "NAME"**: a test of that name exists in the named file. `blood test` runs all 25 of
  them; the project reports 25 of 25 passing at the same head. Not run again for this document.
- **corpus survey**: the unattended run of the 1,654 distinct games of the corpus folder `all` (40
  emulated seconds each, scripted keys, the browser's work budget; `tools/library/survey.py`). A game plays
  when the run ends without a fault and shows at least four different pictures. A game
  that stays on one screen is tried again with other keys, up to ten times, and the 43 JARs
  listed in `tools/library/known.json` start with the size or attributes written there. In December 2026
  1,648 of 1,654 play. The other six: `HiLow` waits in a menu that the
  scripted keys do not get past and plays by hand,
  `GetProp` is a tool that shows one page of text, the archive of `Splinter_Cell-PT_pl` lacks a file
  the game reads (`/sprites_fonts.pak`), `asteroids_src` holds source code and no classes, `Ah6Navy`
  is an empty file and `Dragon` is a RAR archive. Playing here means reaching a moving game, not
  finishing it.
  Earlier runs: 1,449 play after the host interface (150 one screen, 45 blank, 6 faults, 2 crashes, 2
  time-outs); 1,443 before the Micro3D merge; 1,320 at `80e40ec`.
- **game run (reported)**: the author of the code started the named game in this emulator and
  looked at the pictures. Not repeated here, and not compared with J2ME-Loader's pictures.
- **refs.py**: `tools/emulator/missing_api.py` was run over the corpus folders `all` and `col` (1,732 distinct JARs
  by MD5; the survey reads `all` only, hence its 1,654). It lists names that games use and
  `core/api` does not declare. It cannot see a declared name that does nothing.
- **corpus count**: scratch scripts (not in the repository) that read constant pools, entry names
  and resource headers the same way as `refs.py` and count the distinct JARs, out of the same 1,732,
  that name a class, bundle a class, hold a string constant, or carry a resource with a given
  signature. Resources packed inside a game's own archive format are not seen, so resource counts
  are lower bounds. The script that reads entry names uses Python's `zipfile`, which cannot open 6
  of the JARs.
- **cmp script**: scratch scripts (not in the repository) that compare upstream's Java sources with
  `core/api`: one lists upstream classes with no declaration here; one compares the four Micro3D
  packages member by member, by name and argument count.
- **not run**: nothing was executed.

Nothing was built and no game was started for this document. Every status below comes from reading
source; the self-test, the unit tests, the surveys and the two Micro3D game runs are the project's
runs, and the counts come from the scripts.

Revised on 2026-12-24 for the host interface (`docs/ports.md`): the rows about HTTP, sockets, files,
the camera, Bluetooth, the properties that follow them, pausing on a hidden page and the JAD on the
Mac. For those rows the code was built and run: `tests/emulator/class_library.py` plays the checks with a test host
that offers everything, with a host that offers nothing, and with nothing in the browser build
(237 checks passed in all); `tests/games/Probe.java` was played in headless Chrome
(`tests/browser/host-requests.ts`, 21 checks) and in the macOS player against servers on 127.0.0.1. The rest of the
document stands as it was read on 2026-12-23.

Handler names that are not real code, as used in `core/api/*.api`:

| Handler | What it does | Where |
|---|---|---|
| `.` | Nothing. The result of a native is whatever is left in its first argument slot, so `.` is right only for members that answer nothing or answer their own argument; the header of `core/api/java.api` says so. Of the 67 member lines that use it, four answer a value, on purpose: `Float.floatToIntBits`, `Float.intBitsToFloat`, `Double.doubleToLongBits`, `Double.longBitsToDouble` | `core/translate.blood` `Vm.compile`, `core/exec.blood` `RET`; self-test "float.bits", "double.bits" |
| `nothing` | Nothing; for `void` members | `core/nat_vendor.blood:5` |
| `yes` | Answers 1 | `core/nat_lang.blood:8` |
| `no`, `none`, `null`, `no_long` | Answer 0, false or null (`no_long` a 64-bit zero) | `core/nat_vendor.blood:7-13`; self-test "stream.available", "stream.markSupported", "zone.daylight" |
| `no_strings` | Empty `String[]` | `core/nat_rms.blood:65` |

## 1. Summary

### Counts

288 rows in sections 2 to 4, by status (a row is one item or one group of items that share a
status; section 5 is not counted):

| Status | Section 2 (class library) | Section 3 (media formats) | Section 4 (behaviour) | Total |
|---|---|---|---|---|
| done | 85 | 8 | 35 | 128 |
| partial | 59 | 4 | 25 | 88 |
| missing | 38 | 4 | 18 | 60 |
| not applicable | 5 | 1 | 4 | 10 |
| unknown | 2 | 0 | 0 | 2 |

### Gaps in the class library and codecs, by corpus games

Ordered by the number of distinct corpus JARs (of 1,732) that name the class or carry the resource.
A game that names a class does not necessarily need it to play; the counts do not say how many of
these games stop without it.

| Gap | Games | Measured as | Status here |
|---|---|---|---|
| HTTP: `Connector.open("http://…")`, `HttpConnection`, `ContentConnection` | 165 | corpus count: class `javax/microedition/io/HttpConnection` (169 hold an `http://` string constant, 5 an `https://` one) | partial: real in the native build, through the host; left out of the browser build, where no server a game names lets a page read it (2.6) |
| AMR sound | 18 | corpus count: resources starting `#!AMR` | partial: narrowband plays; one game with wideband AMR is silent |
| `com.siemens.mp.io.Connection` static listener | at most 10 | corpus count: class named (9 call `setListener`; a constant pool does not show whether the call is the static form) | partial: `send` reaches the connection's own listener only |
| SMAF/MMF sound | 10 | corpus count: resources starting `MMMD` | partial: notes and recordings play, with General MIDI instruments |
| iMelody sound | 7 | corpus count: resources containing `IMELODY` | missing: silent (upstream is also silent without a sound bank) |
| `socket://` connections | 6 | corpus count: `socket://` string constant (15 name `StreamConnection`) | partial: real in the native build, through the host; a browser page cannot open a socket (2.6) |
| MP3 sound outside the browser | 3 | corpus count: `ID3` header or `.mp3` name | partial: the browser and the Mac decode it, the command line is silent |
| Bluetooth (`javax.bluetooth`, `btl2cap://`) | 2 | refs.py: each of 11 classes named by 2 games | partial: the classes and both link kinds are real in the native build, and a mock that says Bluetooth is off in the browser build; no host has a radio behind them yet (2.10) |
| `FileConnection` (JSR-75) | 2 | corpus count: class named (9 hold a `file://` string) | partial: real in every build; the web and macOS players keep the files (2.6) |
| `VideoControl`, `capture://` | 2 | corpus count: class named; `capture://` string in 2 | done for the camera, in every build (2.8) |
| `com.siemens.mp.misc.Debug.breakpoint()` | 2 | refs.py | missing (class is not in upstream either) |
| `com.siemens.mp.color_game.Layer` constructors for a game's own subclass, `Sprite.getLayerImage()` | 1 | refs.py: three members named by 1 JAR | done since 2026-12-24 (upstream: the constructor is package-private, the other two are absent) |
| `com.sun.cldc.i18n.StreamReader` | 1 | refs.py | missing (not in upstream either) |
| `java.io.Reader.lock` field | 1 | refs.py | done since 2026-12-24 |
| `CustomItem` key and pointer input | 1 | corpus count: class named | partial: painted only |
| `DatagramConnection` | 1 | corpus count: class named | missing |

The Siemens `Layer` row corrects earlier versions of this document, which said that one JAR calls
package-private members of the game package through a copy of its own. That was wrong: the JAR
bundles no library class. It names `com.siemens.mp.color_game.Layer` and `Sprite`, which are renamed
to the MIDP classes at load, and subclasses `Layer` from its own package, which Siemens phones
allowed and MIDP does not (2.12).

`refs.py` also lists about twenty obfuscated names such as `FullCanvas.<init>(LEXBubble;LImg;)V` and
`Canvas.access$4(LTaxiCanvas;I)V` (1 or 2 games each). None is a MIDP member. The two JARs with the
first name bundle no library class either (corpus count), so these look like members of a game's
own subclass that `refs.py` puts down to the library superclass. They are not counted as gaps;
reading the class file that makes each call would settle them.

### Gaps in behaviour that no reference count can rank

These touch every game in principle. Details are in section 4.

| Gap | Context from the corpus count |
|---|---|
| `destroyApp()` is never called; the Mac host and the web pause button stop the clock without `pauseApp()`; `notifyPaused()` and `resumeRequest()` do nothing | all MIDlets define `destroyApp`; 129 games call `notifyPaused()` |
| Per-game system properties have no field on the games page (the core, the CLI and the `Player` option `props` take them; the Mac host takes `@name: value` lines in the JAD file given as its third argument); `microedition.locale` follows the browser on the web and stays `en-US` on the Mac | 375 games call `System.getProperty`; 271 read `microedition.locale`, 102 `microedition.platform` |
| A game's own copy of a `java.*` or `javax.*` class loses to the built-in one (upstream: it wins); a copy under `com/` wins since `f004256` | corpus count: no JAR bundles a `java/` or `javax/microedition/` class; 176 bundle `com/nokia/mid/ui` or `sound` classes |
| ~~The games page does not pass a JAD~~ It does since 2026-12-24: from the list (`attrs`), from a `.jad` beside the JAR in a folder, and from one dropped with the JAR. A JAR with several MIDlets gets a "Start" setting | 6 games hold more than one different MIDlet |
| No E62 or custom key-code layout | not counted |
| Vibration reaches a gamepad and an Android phone (web; Safari on an iPhone offers none); the Mac host does not read it | 266 games call `DeviceControl.startVibra`, 90 `Display.vibrate` |

## 2. Class library by package

### 2.1 CLDC: java.lang, java.io, java.util

Upstream ships no `java.*` classes: games run on Android's own runtime, so the "Upstream" column
names the rewrite rule where upstream changes behaviour (`AndroidMethodVisitor.java` under
`dexlib/src/main/java/org/microemu/android/asm/`). All CLDC 1.1 classes are declared here (class
list compared by hand with `core/api/java.api`). A grep for 85 CLDC member names found three
undeclared; they have their own rows.

| Item | Status | Here | Upstream | How checked |
|---|---|---|---|---|
| `Object` (incl. `wait`/`notify`), `Class` (`forName`, `newInstance`, `getName`, `isInstance`, `isAssignableFrom`, `isArray`, `isInterface`), `Runnable`, `Comparable`, `Cloneable` | done | `core/api/java.api`, `core/nat_lang.blood`, `core/sched.blood` | Android runtime | read api; `forName` and monitors read handler |
| `Class.getResourceAsStream` | partial | `core/nat_lang.blood`, `Vm.resource` in `core/host.blood`: `\` to `/`, slashes collapsed, relative names resolved beside the class, exact match first and then a case-insensitive one; null for a missing name | rewritten to `ContextHolder.getResourceAsStream`; lookup is case-sensitive only (`shell/AppClassLoader.java:63-148`) | read handler; self-test "resource.plain", "resource.backslash", "resource.slashes", "resource.missing" |
| `Class.desiredAssertionStatus` | done | `no`: false, so `assert` statements stay off | Android answers false | read api |
| `String`, `StringBuffer`; `StringBuilder` is renamed to `StringBuffer` at load | done | `core/api/java.api`, `core/nat_lang.blood`, `Vm.pool_utf` in `core/vm.blood:407` | Android runtime | read api; rename read handler |
| Default text encoding for `new String(byte[])`, `getBytes()`, `InputStreamReader`, `OutputStreamWriter`, `ByteArrayOutputStream.toString` | partial | `core/nat_lang.blood:193-230, 479`: bytes that are valid UTF-8 are read as UTF-8, otherwise as ISO-8859-1. Named encodings: UTF-8, UTF-16/UCS-2, windows-1251, everything else one byte per char | rewrite rules 3-8 add `microedition.encoding` (default ISO-8859-1, any Android charset per game) | read handler |
| `Math` (CLDC 1.1 set), `Boolean`, `Byte`, `Short`, `Character`, `Integer`, `Long`, `Float`, `Double`, `Number` | done | `core/api/java.api`, `core/nat_lang.blood`, `core/num.blood`; `floatToIntBits` and friends use `.` on purpose (the argument is the answer) | Android runtime | read api; self-test "float.bits", "double.bits"; unit test "remainder follows the dividend" in `core/num.blood` |
| `System` | partial | `currentTimeMillis`, `arraycopy`, `identityHashCode`, `getProperty` real; `gc` does nothing; `exit` ends the game; `out`/`err` go to the host log (`jm_text 1`) | `getProperty` rewritten to `MidletSystem.getProperty` (`shell/MidletSystem.java:23-32`) | read handler |
| `Runtime` | partial | `totalMemory` constant 16 MiB; `freeMemory` = max(4 MiB, 16 MiB minus live bytes); `gc` nothing; `exit` ends the game | Android runtime values | read handler |
| `Thread` | done | own scheduler in `core/sched.blood`; `sleep`, `yield`, `join`, `interrupt`, `isAlive`, `currentThread` real; `setPriority` is stored and has no effect | Android threads; `Thread.yield()` rewritten to `sleep(1)` (rule 2) | read api; scheduler read handler |
| `Throwable` and the 28 exception and error classes declared for `java.lang`, `ArrayIndexOutOfBoundsException(int)` | done | `throwable` lines in `core/api/java.api`; `throw_init`, `throw_init_msg`, `throw_init_index` in `core/nat_lang.blood` | Android runtime | read api; `throw_init_index` read handler; self-test "index.message" |
| Uncaught exception in a game thread | partial | `Vm.finish_thread` in `core/sched.blood:533`: logged as "uncaught …", that thread ends, the game goes on; the UI thread is parked and takes the next event | event thread: logged; other threads: the process dies (`shell/MidletThread.java:131-166`) | read handler |
| `java.lang.ref.Reference`, `WeakReference` | done | `core/api/java.api`, `core/nat_lang.blood` | Android runtime | read api |
| `InputStream`, `OutputStream` base classes | done | for game subclasses that do not override them, `available()` answers 0 and `markSupported()` false (`no`); `mark` and `close` do nothing; `reset` throws `IOException` | Android runtime | read api; self-test "stream.available", "stream.markSupported" |
| `ByteArrayInputStream`, `ByteArrayOutputStream`, `DataInput`, `DataOutput`, `DataInputStream` (incl. static `readUTF(DataInput)`), `DataOutputStream` | done | `core/api/java.api`, `core/nat_io.blood` | Android runtime | read api; `din_utf_of` read handler; self-test "data.utf", "data.long" |
| `Reader`, `Writer`, `InputStreamReader`, `OutputStreamWriter` | partial | readers real incl. `Reader.skip`; `Reader.ready()` and `markSupported()` answer false (`no`); the non-abstract `Writer` methods are `.`, so a game's own `Writer` subclass receives nothing through them; `OutputStreamWriter.flush` does nothing | Android runtime | read api; `reader_skip` read handler |
| `Reader.lock`, `Writer.lock` fields | partial | `Reader.lock` only | Android runtime | refs.py (1 game) |
| `PrintStream` | partial | `print`/`println` go to the host log; `PrintStream(OutputStream)` and `write(int)` do nothing, so a stream a game wraps receives no bytes; `checkError()` not declared | Android runtime; constructor rewritten with encoding (rule 8) | read api |
| `IOException`, `EOFException`, `InterruptedIOException`, `UTFDataFormatException`, `UnsupportedEncodingException` | done | `core/api/java.api` | Android runtime | read api |
| `Vector`, `Stack`, `Hashtable`, `Enumeration`, `Random`, `EmptyStackException`, `NoSuchElementException` | done | `core/api/java.api`, `core/nat_util.blood`; protected `Hashtable.rehash()` not declared | Android runtime | read api |
| `Date`, `Calendar`, `TimeZone` | partial | real; zone offset comes from the host (`jm_open` argument `zone`); `TimeZone.useDaylightTime()` always false (`no`); `TimeZone.getAvailableIDs()` not declared | Android runtime | read api; self-test "zone.daylight" |
| `Timer`, `TimerTask` incl. `schedule(task, Date, long)` | done | `core/nat_util.blood:629-670`; jobs run from `Vm.pump` in `core/host.blood` | replaced by `shell/custom/Timer.java` (rules 11-12) | read handler; self-test "timer.date", "timer.cancel" |
| `Timer` when a task throws | partial | the job is re-armed before its run ends, so a periodic task that throws runs again | that task is cancelled, the timer continues (`shell/custom/Timer.java:284-299`) | read handler; not run |

### 2.2 javax.microedition.midlet

| Item | Status | Here | Upstream | How checked |
|---|---|---|---|---|
| `MIDlet` construction and `startApp` | done | `Vm.start` in `core/display.blood:177`: class from `MIDlet-1`, else the first class in the JAR that extends `MIDlet`; constructor then `startApp` on the UI thread | `shell/MidletThread.java:127-152` | read handler; corpus survey |
| `pauseApp` when the player leaves, `startApp` again on return | done | `Vm.set_aside` in `core/display.blood:271` posts `hideNotify` (when a Canvas is current) and `pauseApp`, then on return `startApp` and `showNotify`, all on the UI thread. Which hosts call it is in 4.5 | `shell/MidletThread.java:94-167`, `shell/MicroActivity.java:226-242` | read handler; self-test "aside.pause", "aside.start", "aside.hide", "aside.show" |
| `destroyApp` | missing | never called (grep of `core/` finds only the declaration) | called on exit from the emulator menu (`shell/MidletThread.java:100-122, 168-182`) | read handler |
| `notifyDestroyed` | done | `core/nat_lcdui.blood`: ends the game (`jm_state 1`) without calling `destroyApp` | same (`shell/MidletThread.java:70-83`) | read handler |
| `notifyPaused`, `resumeRequest` | partial | `.`: nothing happens; they are not tied to `Vm.set_aside` | set state PAUSED; `resumeRequest` runs `startApp` again (`midlet/MIDlet.java:202-204`) | read api |
| `getAppProperty` | done | exact, case-sensitive lookup in manifest plus JAD (`core/host.blood:55-91`); null when absent | same (`midlet/MIDlet.java:53-57`) | read handler; self-test "property.jar", "property.missing", "property.jad" |
| `checkPermission` | done | `yes`: 1 | 1 (`MIDlet.java:198-200`) | read api |
| `platformRequest` | partial | stores the URL for the host (`jm_text 2`) and answers false; web shows a toast for http(s) links; no `javaapp:`/`localapp:` launch, no `ConnectionNotFoundException` | opens the URL with Android, launches other installed MIDlets (`MIDlet.java:96-196`) | read handler |
| `MIDletStateChangeException` | done | `core/api/lcdui.api` | class exists | read api |

### 2.3 javax.microedition.lcdui

Upstream draws screens with Android widgets; this port draws them itself on the game picture
(`core/screen.blood`). Rows say where a game can tell.

| Item | Status | Here | Upstream | How checked |
|---|---|---|---|---|
| `Display.getDisplay`, `getCurrent`, `setCurrent(Displayable)`, `setCurrent(Alert, Displayable)`, `callSerially`, `setCurrentItem` | partial | `core/nat_lcdui.blood`, `core/display.blood`; `setCurrent(null)` is ignored (upstream empties the screen) | `lcdui/Display.java:65-171` | read handler |
| `Display.numColors`, `numAlphaLevels`, `isColor` | done | 0x1000000 (upstream `Integer.MAX_VALUE`), 256, true | `Display.java:173-199` | read handler |
| `Display.vibrate` | partial | stores the duration for the host (`jm_state 2`), always answers true, no check for a negative duration | false when off or no vibrator; negative throws (`Display.java:163-165`) | read handler |
| `Display.flashBacklight` | done | answers true, does nothing | stub, answers false (`Display.java:156-158`) | read handler |
| `Display.getColor`, `getBestImageWidth/Height`, `getBorderStyle` | partial | own palette without alpha byte, no exception for a bad index; best size 16 or width/4 (upstream 0); `getBorderStyle` always 0, which is SOLID (`no`; upstream answers DOTTED when not highlighted) | `Display.java:44-52, 181-195` | read handler |
| `Displayable` (title, ticker, commands, listener, `getWidth`/`getHeight`, `isShown`), `Command` (a null label is accepted), `CommandListener`, `Ticker` | done | `core/nat_lcdui.blood`, `Vm.commands_of` and `Vm.soft_keys` in `core/display.blood` | `lcdui/Displayable.java`, `lcdui/Command.java` | read handler; self-test "command.null" |
| `Canvas`: `paint`, `repaint`, `serviceRepaints`, key and pointer callbacks, `showNotify`/`hideNotify`, `setFullScreenMode` | done | `core/display.blood`, `core/nat_lcdui.blood:1-287`; repaints merge into one bounding box; `serviceRepaints` paints at once | `lcdui/Canvas.java:656-756, 965-995` | read handler; self-test "aside.show", "aside.hide"; corpus survey |
| `Canvas.sizeChanged` | done | delivered once when a canvas first becomes current (`Vm.set_current` in `core/display.blood:348`, after `showNotify`) and when `setFullScreenMode` changes state on the current canvas (`canvas_full` in `core/nat_lcdui.blood:222`). The size reported is the same in both modes | once on the first show of every Canvas, on `setFullScreenMode` while shown, and on real size changes (`Canvas.java:614-626, 1238-1276`) | read handler; self-test "canvas.size", "canvas.full" |
| `Canvas.getWidth`/`getHeight` | partial | always the full screen; no room is taken for a soft-key bar | height minus the bar when not full-screen (`Canvas.java:509-520`) | read handler |
| `Canvas.getGameAction`, `getKeyCode`, `getKeyName`, `hasPointerEvents`, `hasPointerMotionEvents`, `hasRepeatEvents`, `isDoubleBuffered` | partial | `action_of` in `core/display.blood`; the four `has…`/`is…` are constant true; `getKeyName` never throws (unknown code gives `"KEY<n>"`) | `lcdui/keyboard/KeyMapper.java:111-143, 392-408`; `hasPointerEvents` follows the TouchInput setting | read handler |
| `GameCanvas` | done | `core/nat_lcdui.blood`, `Vm.quiet`; buffer white, `getKeyStates` = held or latched then clears, key suppression honoured; `flushGraphics` presents only when current (upstream does not check) | `lcdui/game/GameCanvas.java:41-146` | read handler |
| `Graphics`: colours, clip, translate, lines, rectangles, round rectangles, arcs, triangles, text, `drawImage`, `drawRGB` | done | `core/nat_lcdui.blood:539-896`, `core/gfx.blood`; anchors are not validated and VCENTER is accepted for text, as upstream; `getColor` masks the alpha byte (upstream returns ARGB); `setStrokeStyle` above 1 throws (upstream treats it as SOLID) | `lcdui/Graphics.java:45-538` | read handler; unit tests "shapes stay inside their clip and cover their corners", "blending meets both ends" in `core/gfx.blood` |
| `Graphics.drawRegion` | done | `g_region` in `core/nat_lcdui.blood:832`: a region that leaves the image is not an error, the part inside is drawn by `gfx.blit`; a transform above 7 throws `IllegalArgumentException` | the same: no bounds check, unknown transform throws (`Graphics.java:410-498`) | read handler; self-test "region.inside", "region.outside", "region.far", "region.transform"; unit test "transforms follow the Sprite constants" in `core/gfx.blood` |
| `Graphics.copyArea` | done | `g_copy` in `core/nat_lcdui.blood:883`: a source rectangle outside the target throws `IllegalArgumentException`; allowed on any target. The source position follows `translate` here; upstream reads it untranslated | Android's `Bitmap.getPixels` throws for a rectangle outside the bitmap (`Graphics.java:540-562`) | read handler; self-test "copy.outside" |
| `Image`: all `createImage` forms, `createRGBImage`, `getRGB`, `getGraphics`, `isMutable`, sizes | done | `core/nat_lcdui.blood:356-535`; `getGraphics` allowed on immutable images, as upstream; size limit 16,777,216 pixels then `OutOfMemoryError` | `lcdui/Image.java:51-132` | read handler |
| Image decoders: PNG (stale checksums and cut files accepted), JPEG baseline and progressive, GIF first frame, BMP 1/4/8/24/32-bit | done | `decode_image` in `core/display.blood:117`, `core/png.blood`, `core/jpeg.blood`, `core/gif.blood`; `tests/emulator/image_decoders.py` compares with Pillow | pngj with CRC off, else Android `BitmapFactory` (`ru/playsoftware/j2meloader/util/PNGUtils.java:37-133`) | read handler (entry points); `tests/emulator/image_decoders.py` not run |
| `Image.createImageFromBitmap(byte[],int,int)` (non-standard, Samsung) | done | `smn_bits` in `core/nat_vendor.blood:125` | not in upstream `lcdui/Image.java` | read handler |
| `Font` | partial | `core/nat_lcdui.blood:288-350`, `core/font.blood`, glyphs in `core/gen_font.blood`: one typeface for all three faces; bold, italic, underline; three sizes from the screen size (section 4) | Android typefaces per face (`lcdui/Font.java:78-215`) | read handler; unit test "letters have ink and spaces do not" in `core/font.blood` |
| `Alert`, `AlertType` | partial | `core/screen.blood`, `core/nat_screen.blood`: a long text scrolls; default timeout 3000 ms (upstream FOREVER); `AlertType.playSound` answers true without sound (upstream false without sound) | `lcdui/Alert.java:94-336`, `lcdui/AlertType.java:26-28` | read handler |
| `List`, `ChoiceGroup`, `Choice` | partial | selection, images, POPUP real; `setFitPolicy` and `setFont` do nothing (`.`); `getFitPolicy` always 0 (`no`); `getFont` always the default font | Android widgets (`lcdui/List.java`, `lcdui/ChoiceGroup.java`) | read handler |
| `TextBox`, `TextField` | partial | `core/nat_screen.blood`, `Vm.write_key` in `core/screen.blood`: letters from the number keys, a real keyboard (`jm_key` with 2), or an entry of the host's own (`Vm.act` in `core/face.blood`; the web player uses the browser's); maximum size enforced; PASSWORD shown as dots; `setInitialInputMode` is `.` | Android `EditText` | self-test tests/emulator/phone-screens.ts |
| Text constraints while typing (NUMERIC, DECIMAL, PHONENUMBER, EMAILADDR, URL) | done | `text_takes` in `core/nat_screen.blood` keeps letters out of numbers and telephone numbers; addresses take any character, and the web player brings up the keyboard made for them | enforced by Android input types | self-test tests/emulator/phone-screens.ts |
| `Form`, `Item`, `StringItem`, `ImageItem`, `Spacer`, `Gauge`, `ItemStateListener`, `ItemCommandListener` | partial | laid out and drawn by `core/screen.blood`, or shown by a host through `core/face.blood` (the web player does, as HTML); `StringItem.getAppearanceMode` always 0 (`no`); `ImageItem.setAltText` does nothing and `getAltText` answers null; `StringItem.getFont` always the default | Android widgets | read handler |
| `DateField` | done | the web player shows the browser's date and time entry; drawn by the core, left and right move it by a day, a minute or an hour | Android date and time pickers | self-test tests/emulator/phone-screens.ts; corpus count 5 |
| `CustomItem` | partial | `draw_custom` paints it into its own image; `getInteractionModes` 0xFF; key, pointer, `traverse`, show and hide callbacks are never called (the default `traverse` answers false) | `lcdui/CustomItem.java` | read handler; corpus count 1 |
| `Screen` | done | `core/api/lcdui.api` | `lcdui/Screen.java` | read api |
| `lcdui.VideoItem` (non-standard) | not applicable | not declared; `VideoControl.initDisplayMode(USE_GUI_PRIMITIVE)` answers an `ImageItem` that the camera paints into (`cam_mode` in `core/nat_cam.blood`) | `lcdui/VideoItem.java` | cmp script; self-test "camera.item" |

### 2.4 javax.microedition.lcdui.game

| Item | Status | Here | Upstream | How checked |
|---|---|---|---|---|
| `Layer`, `LayerManager` | done | `core/nat_game.blood` | `lcdui/game/` | read handler |
| `Sprite`: frames, sequences, eight transforms, reference pixel, collision rectangle, `collidesWith` Sprite/TiledLayer/Image at pixel level; `setCollisionRectangle` as an alias of `defineCollisionRectangle` | done | `core/nat_game.blood`, `sprite_bounds` at line 236 | `lcdui/game/Sprite.java` | read handler |
| `TiledLayer` incl. animated tiles | done | `core/nat_game.blood` | `lcdui/game/TiledLayer.java` | read handler |

### 2.5 javax.microedition.rms

| Item | Status | Here | Upstream | How checked |
|---|---|---|---|---|
| `RecordStore`: open with counts, close, delete, list, add/set/delete/get record, sizes, version, last modified, next id, listeners | done | `core/nat_rms.blood`, `core/rms.blood`; ids from 1, never reused; `getRecord` null for an empty record; `listRecordStores` null when none | `rms/RecordStore.java`, `rms/impl/RecordStoreImpl.java:58-432`, `rms/impl/AndroidRecordStoreManager.java:66-266` | read handler; unit test "stores survive a round trip" in `core/rms.blood` |
| Store names and limits | partial | empty name throws `IllegalArgumentException`; names are kept whole (no characters removed, no cut at 32); no 1 MiB record limit; `getSizeAvailable` constant 4 MiB (upstream 1 MiB) | `AndroidRecordStoreManager.java:85-151, 255-258`, `RecordStoreImpl.java:65-72, 266-296` | read handler |
| `openRecordStore(name, vendor, suite)`, `openRecordStore(name, create, authmode, writable)`, `setMode` | done | own store, never another suite's; `setMode` is `.` | same (`rms/RecordStore.java:48-61, 123-125`) | read handler |
| `RecordEnumeration`, `RecordFilter`, `RecordComparator`, `RecordListener` | done | `core/nat_rms.blood` (`jasm/Records`); without a comparator the order is insertion order (upstream: `HashMap` order); `previousRecord` from the start wraps to the end (upstream throws `ArrayIndexOutOfBoundsException`) | `rms/impl/RecordEnumerationImpl.java:69-202` | read handler |
| The five RMS exception classes | done | `core/api/more.api` | `rms/*.java` | read api |

### 2.6 javax.microedition.io and JSR-75 files

| Item | Status | Here | Upstream | How checked |
|---|---|---|---|---|
| `Connector.open` dispatch, `mode` and `timeouts` ignored | partial | `net_connect` in `core/nat_net.blood`: null name throws `IllegalArgumentException`; `resource:` and `sms:` are the core's own; `http:`, `https:`, `socket:`, `ssl:`, `file:`, `btspp:` and `btl2cap:` go to the host when the build has them and the host offers them (`docs/ports.md`). Without that, `http:`, `https:`, `socket:` and `ssl:` throw `IOException` as on a phone with no network, in every build; `file:`, the Bluetooth schemes and every other scheme throw `ConnectionNotFoundException` | class per scheme (`org/microemu/microedition/io/ConnectorImpl.java:51-76`) | read handler; self-test "connect.unknown", "alone.socket", "alone.http", "alone.file" (the refusals, in the command-line build and in the browser build) |
| `resource://path` and Siemens `resource:path` | done | `jasm/Res`, `jasm/Lenient` in `core/nat_net.blood`; single-colon form reads 0 at end of data; second `openInputStream` and missing file throw `IOException` | `cldc/resource/Connection.java:40-101` | read handler; self-test "connect.resource", "connect.stream" |
| `Connector.openInputStream`, `openDataInputStream` | partial | `net_in`: `resource:`, `file:`, and `http:`/`https:` in a build that has them; not `socket:` | any scheme | read handler |
| `Connector.openOutputStream`, `openDataOutputStream` | partial | `net_out`: `file:` only; any other scheme throws `ConnectionNotFoundException` | `org/microemu/microedition/io/ConnectorAdapter.java:61-78` | read handler |
| `http://`, `https://`; `HttpConnection`, `HttpsConnection`, `ContentConnection`, `SecurityInfo` | partial | `jasm/Http` in `core/nat_http.blood`: the three states, request properties, `GET`/`POST`/`HEAD`, a body, response code, message and headers by name and by number, `getDate`/`getExpiration`/`getLastModified`, the address parts; redirects are left to the game. The host does the request (ask 1 in `docs/ports.md`). In the native build only: the browser build leaves it out, because none of the 170 servers the corpus names lets a page read it. `SecurityInfo` answers names, no certificate | `cldc/http/Connection.java:51-421`, `cldc/https/Connection.java:57-102` | read handler; self-test "http.*", "https.*" (test host); `tests/games/Probe.java` "web.get", "web.post", "web.missing" in the macOS player against a local server; corpus count 165 |
| `socket://`, `ssl://`; `StreamConnection`, `SocketConnection`, `ServerSocketConnection`, `SecureConnection`, `StreamConnectionNotifier` | partial | `jasm/Link`, `jasm/Listener` in `core/nat_link.blood`: streams that sleep the reading thread until bytes come, `available`, addresses and ports, `setSocketOption` stored, `acceptAndOpen`. The host holds the socket (asks 10 to 14). Native build only. A host stream that a game wraps in a stream class of its own and then in a `DataInputStream` cannot wait for bytes | `cldc/socket/*.java`, `cldc/ssl/Connection.java:57-125` | read handler; self-test "socket.*", "server.*" (test host); `tests/games/Probe.java` "socket.echo", "socket.refused", "socket.server" in the macOS player; corpus count 6 (`socket://`) |
| `datagram://`; `DatagramConnection`, `UDPDatagramConnection`, `Datagram` | missing | interfaces only | `cldc/datagram/Connection.java:59-172` | read handler; corpus count 1 |
| `comm:`; `CommConnection` | done | interface only; opening throws `ConnectionNotFoundException` | the same: upstream has no `comm` scheme (`cldc/` has no such directory) | read handler; corpus count 1 (`comm:` string) |
| `file://`; `FileConnection`, `ConnectionClosedException` | partial | `jasm/File` in `core/nat_file.blood`: every method of JSR-75, with `list` filters, `openOutputStream(offset)`, `truncate`, `rename`, sizes and the three flags; the host keeps the files (asks 20 to 29). In every build. A write the host cannot do is not reported to the game, and `setReadable`, `setWritable` and `setHidden` reach the host but neither real host has such flags to change | `cldc/file/FileSystemFileConnection.java:64-554` | read handler; self-test "file.*" (test host); `tests/games/Probe.java` "files.*" in headless Chrome and in the macOS player; corpus count 2 |
| `FileSystemRegistry.listRoots` | done | `fc_roots`: `c:/` and `e:/` when the host has files, else empty | `c:/`, `e:/` (`FileSystemFileConnection.java:142-147`) | read handler; self-test "file.roots" |
| `FileSystemListener`, `IllegalModeException` | partial | declared in `core/api/more.api`; `addFileSystemListener` and `removeFileSystemListener` answer false and no listener is ever called, since no drive comes or goes | `javax/microedition/io/file/` | read api |
| `PushRegistry` | partial | `listConnections` empty array (as upstream); `registerAlarm` answers 0 (`no_long`; upstream throws `ConnectionNotFoundException`); `getFilter`, `getMIDlet`, `registerConnection`, `unregisterConnection` not declared | `org/microemu/microedition/io/PushRegistryImpl.java:44-73` | read api; corpus count 2 (`listConnections` only) |
| `ConnectionNotFoundException`, `Connection`, `InputConnection`, `OutputConnection` | done | `core/api/more.api` | `javax/microedition/io/` | read api |

### 2.7 javax.wireless.messaging

| Item | Status | Here | Upstream | How checked |
|---|---|---|---|---|
| `sms://[+digits][:port]`; `MessageConnection`, `Message`, `TextMessage`, `BinaryMessage`, `MessageListener` | done | `jasm/Sms`, `jasm/Note` in `core/nat_net.blood`: address checks, `newMessage` text or binary, `send` sends nothing and tells the listener, `numberOfSegments` 1 | `cldc/sms/Connection.java:40-144` | read handler; self-test "sms.text", "sms.listener", "sms.address"; corpus count 8 |
| `MessageConnection.receive` | partial | first call answers a text message "sms"; each later call sleeps the thread for an hour unless closed | later calls block in 60 s sleeps until `close()` (`cldc/sms/Connection.java:86-98`) | read handler |
| `MessagePart`, `MultipartMessage`, `SizeExceededException` | missing | not declared | `javax/wireless/messaging/MessagePart.java:27-125` (data class only; no `mms:`) | cmp script |

### 2.8 javax.microedition.media (JSR-135)

Formats are in section 3.

| Item | Status | Here | Upstream | How checked |
|---|---|---|---|---|
| `Manager.createPlayer(InputStream, type)` | done | `core/nat_media.blood`: drains the stream and decides by content; `type` is kept only for `getContentType` | cache file, plugins, then by type (`media/Manager.java:114-132`) | read handler; corpus count 392 |
| `Manager.createPlayer(String)` | partial | `device://…` gives a synth player; `resource:NAME`, `file://NAME` and a bare `NAME` (as Siemens games write it) load from the JAR; `capture://video` and `capture://image` give the camera player when the host has a camera; anything else (`http`, a `file://` that is not in the JAR, `capture://audio`, `rtsp`) throws `MediaException` | silent `BasePlayer` for unknown schemes; recorder and camera players for `capture://` (`Manager.java:66-90`) | read handler; self-test "camera.new", "alone.camera"; corpus count 18 |
| `Manager.createPlayer(DataSource)`, package `javax.microedition.media.protocol` | missing | not declared | `Manager.java:93-112` | cmp script |
| `Manager.playTone` | done | `core/nat_media.blood`, `core/synth.blood`; bad note or duration throws `IllegalArgumentException` | `media/tone/ToneManager.java:50-117` | read handler; corpus count 19 |
| `Manager.getSupportedContentTypes`, `getSupportedProtocols` | partial | argument ignored: always the same ten types (MIDI, WAV, tone, `audio/mpeg`, `audio/mp3`, `audio/amr`), two for SMAF when the JAR holds an `.mmf` file, and `device`, `resource`, with `capture` when the host has a camera. | answers depend on the argument (`Manager.java:134-168`) | read handler |
| `Player` state machine: `realize`, `prefetch`, `start`, `stop`, `deallocate`, `close`, `setLoopCount`, `setMediaTime`, `getMediaTime`, `getDuration`, `getState`, `getContentType` | done | `jasm/Player` in `core/nat_media.blood`, `core/audio.blood`; duration is `TIME_UNKNOWN` for host-decoded sound | `media/BasePlayer.java:47-277` | read handler |
| `PlayerListener` events | partial | `started`, `stopped`, `endOfMedia`, `closed` posted with event data null; `volumeChanged` never posted | data is `Long` media time; `volumeChanged` posted (`BasePlayer.java:73-296`) | read handler |
| `Player.setTimeBase`, `getTimeBase`, `TimeBase` | partial | `setTimeBase` is `.`; `jasm/Clock` gives the time | stores any time base (`BasePlayer.java:369-380`) | read api |
| `getControl`, `getControls`, `Controllable`, `Control` | done | one `jasm/Knobs` object answers seven control names on every player; before `realize` throws `IllegalStateException`; other names give null | `BasePlayer.java:88-101` | read handler |
| `VolumeControl` | done | level and mute applied in the mixer | `BasePlayer.java:279-346` | read handler; corpus count 133 |
| `ToneControl` | done | `setSequence` parsed by `core/midi.blood`; bad data throws `IllegalArgumentException`; available on every player and in any state (upstream: tone players only, not after prefetch) | `media/MicroPlayer.java:129-146` | read handler; unit test "a tone sequence repeats its blocks" in `core/midi.blood` |
| `MIDIControl` | partial | `shortMidiEvent`, `setProgram`, `setChannelVolume`, `getChannelVolume` real on synth players; `longMidiEvent` sends nothing and answers 0 (upstream writes it to the synth); `isBankQuerySupported` false, as upstream; `getProgram`, `getBankList`, `getProgramList`, `getProgramName`, `getKeyName` not declared (upstream: they throw `MediaException`) | `ru/woesss/j2me/mmapi/control/MIDIControlImpl.java:42-154` | read handler |
| `RateControl` | done | real, 10,000 to 400,000 | interface only, `getControl` gives null | read handler |
| `TempoControl`, `PitchControl`, `StopTimeControl` | partial | answered, but tempo is constant 120,000, pitch 0, stop time always `RESET`; setters change nothing | interfaces only, `getControl` gives null | read handler |
| `MetaDataControl` | missing | interface only, `getControl` gives null | `media/InternalMetaData.java:64-102` | read handler |
| `VideoControl`, `GUIControl`, `FramePositioningControl`, video playback | partial | `VideoControl` (and so `GUIControl`) on the camera player, as upstream: both display modes, location, size, full screen, visibility, source and display sizes, `getSnapshot`. Moving a visible viewfinder does not repaint where it was. `FramePositioningControl` is an interface only | `VideoControl` on the camera player only; no video playback upstream either | read handler; self-test "camera.*", "camera.viewfinder"; corpus count 2 |
| `RecordControl`, `capture://audio` | missing | interface only; `supports.audio.capture` and `supports.recording` answer false on purpose | `media/RecordPlayer.java:33-155` | read handler |
| Camera: `capture://video`, `capture://image`, snapshots | done | `jasm/Cam` in `core/nat_cam.blood`: the player states, a viewfinder drawn by the core over a `Canvas` or into a form item at the pace the host gives pictures, snapshots as PNG or JPEG in the size asked for (asks 30 to 33 in `docs/ports.md`). A player who refuses the camera gives the game a `SecurityException`. `supports.video.capture` is true only when the host has a camera | `media/CameraPlayer.java:36-145` | read handler; self-test "camera.*" (test host); `tests/games/Probe.java` "camera.*" and the viewfinder on the screen in headless Chrome with its test pattern (`tests/browser/host-requests.ts`); the macOS camera code was compiled and not run |
| `MediaException` | done | `core/api/more.api` | class exists | read api |

### 2.9 javax.microedition.m3g (JSR 184)

Upstream uses Nokia's `m3gcore` C library on OpenGL ES 1.1 (`cpp/m3g`, EPL 1.0). This port has its
own scene graph, software rasteriser and loader. All 30 public classes are declared. 21 corpus
games name the package and 17 carry `.m3g` files (corpus count).

| Item | Status | Here | Upstream | How checked |
|---|---|---|---|---|
| `Object3D`, `Transform`, `Transformable`, `Node` (alignment, scope, alpha), `Group`, `World`, `Camera`, `Light`, `Background`, `Fog` | done | `core/api/m3g.api`, `core/nat_m3g.blood`, `core/m3d.blood` | `javax/microedition/m3g/*.java`, `cpp/m3g/src/*.c` | read api; unit test "a matrix times its inverse is the identity" in `core/m3d.blood` |
| `Mesh`, `MorphingMesh`, `SkinnedMesh`, `Sprite3D`, `VertexArray`, `VertexBuffer`, `IndexBuffer`, `TriangleStripArray` | done | `core/nat_m3g.blood`, skinning and morphing in `core/nat_m3g_draw.blood:330-455` | same | read api |
| `Appearance`, `Material`, `CompositingMode`, `PolygonMode`, `Texture2D`, `Image2D` | done | `core/nat_m3g.blood`, `core/nat_m3g_draw.blood:475-590`, `core/raster.blood` (two texture units, fog, blend modes) | same | read api; unit test "triangles that share an edge cover each pixel once" in `core/raster.blood` |
| `AnimationController`, `AnimationTrack`, `KeyframeSequence`, `Object3D.animate` | done | `core/nat_m3g.blood:1164-1353` | same | read api |
| `RayIntersection`, `Group.pick` (ray and camera) | done | `core/nat_m3g_draw.blood:833-926` | same | read api |
| `Graphics3D`: bind, release, viewport, depth range, clear, four `render` forms, camera, lights | partial | `core/nat_m3g_draw.blood`: targets `Graphics` and `Image2D`; hints are stored and not acted on (no antialiasing, no dithering); no 4096 size checks; no mip-mapping | `javax/microedition/m3g/Graphics3D.java:139-336`, `cpp/m3g/src/m3g_rendercontext.c` | read handler (bind, properties); render path read api |
| `Graphics3D.getProperties` | partial | `m3_properties`: `supportTrueColor` true, `supportMipmapping` false, `supportLocalCameraLighting` true, sizes 1024; no `m3gRelease` key | false, true, false, 4096, plus `m3gRelease` (`Graphics3D.java:401-424`) | read handler |
| `Loader`: `.m3g` files (compressed sections, external references), PNG, JPEG, GIF and BMP as `Image2D`; by name or from bytes | partial | `core/nat_m3g_load.blood`: names are JAR resources only (no `http:` names); unreadable file throws `IOException("bad M3G file")` | `javax/microedition/m3g/Loader.java:35-833` | read handler (file framing); object readers read api |
| Pictures equal to upstream's for the same scene (lighting, blending, texture filtering, clipping) | unknown | never compared. Rendering the corpus's 17 `.m3g` games in both and comparing frames would settle it | OpenGL ES 1.1 fixed function | not run |
| Unlit-textures workaround (`M3GForceDisableLighting`) | missing | no equivalent switch | `Graphics3D.java:43, 117-123`, `cpp/m3g/src/m3g_material.c:89-94` | read handler (grep) |

### 2.10 Optional JSRs

| Item | Status | Here | Upstream | How checked |
|---|---|---|---|---|
| Bluetooth: `javax.bluetooth` (11 classes named by games), `btspp://`, `btl2cap://` | partial | `core/nat_blue.blood`: `LocalDevice`, `DiscoveryAgent` (inquiry, service search, `selectService`, cancelling both), `DiscoveryListener` events on the UI thread, `RemoteDevice`, `DeviceClass`, `UUID`, `DataElement`, `ServiceRecord` with the SDP attribute coding, serial links and L2CAP packets (asks 40 to 46 and the connection asks). The code is in the native build only; the browser build keeps the classes as a mock, where `LocalDevice.getLocalDevice` throws `BluetoothStateException` as on a phone with Bluetooth switched off, so that a game which only looks for Bluetooth goes on. Only the test host answers: the macOS player does not plug it in, so no game has spoken to a real radio. Authentication, encryption and `authorize` are not there | `javax/bluetooth/*.java`, `cldc/btspp/Connection.java:47-157`, `cldc/btl2cap/Connection.java:47-158` | read handler; self-test "bt.*" (29 checks, test host), "alone.bluetooth"; refs.py (2 games) |
| OBEX: `javax.obex` | missing | not declared | API types only, no connection (`javax/obex/*.java`) | cmp script |
| AMMS: `javax.microedition.amms` and controls | missing | not declared | `PanControl` real, the rest stubs (`javax/microedition/amms/GlobalManager.java:31-66`) | cmp script |
| Location: `javax.microedition.location` | missing | not declared | Android `LocationManager` (`javax/microedition/location/LocationProviderImpl.java:82-264`) | cmp script |
| PIM: `javax.microedition.pim` | missing | not declared | `PIM.getInstance()` throws `SecurityException`; nothing implemented (`javax/microedition/pim/PIM.java:34-36`) | cmp script |
| Sensor: `javax.microedition.sensor`, `sensor:` | missing | not declared | accelerometer (`cldc/sensor/Connection.java:42-190`) | cmp script |
| CHAPI: `javax.microedition.content` | missing | not declared | stub (`javax/microedition/content/Registry.java:21-109`) | cmp script |
| PKI: `javax.microedition.pki` | missing | not declared | `Certificate` for HTTPS (`javax/microedition/pki/Certificate.java:27-44`) | cmp script |

### 2.11 Nokia

| Item | Status | Here | Upstream | How checked |
|---|---|---|---|---|
| `com.nokia.mid.ui.FullCanvas` | partial | `core/nat_nokia.blood`: full-screen canvas with the key constants; `addCommand` and `setCommandListener` work instead of throwing `IllegalStateException` | `com/nokia/mid/ui/FullCanvas.java:35-71` | read handler; corpus count 722 |
| `DirectGraphics`: `setARGBColor`, `getAlphaComponent`, `drawImage` with manipulation, polygons and triangles, `drawPixels`/`getPixels` for byte (1-bit, both orders, with mask), short (4444, 444, 565) and int (888, 8888) | done | `jasm/Direct` in `core/nat_nokia.blood`; also accepts short formats 555 and 1555, which upstream rejects; native format constant 565 | `com/nokia/mid/ui/DirectGraphicsImp.java:43-493` | read handler; corpus count 349 |
| `DirectUtils` | partial | `getDirectGraphics`, both `createImage` forms, `getFont(face, style, height)` real; `getFont(int)` and `setHeader` not declared | `com/nokia/mid/ui/DirectUtils.java:58-111` | read handler; corpus count 359 |
| `DeviceControl` | partial | `startVibra` (no check of the frequency), `stopVibra` real; `setLights`, `flashLights` do nothing, as upstream; `getUserInactivityTime`, `resetUserInactivityTime` not declared | `com/nokia/mid/ui/DeviceControl.java:30-51` | read handler; corpus count 370 |
| `com.nokia.mid.sound.Sound`, `SoundListener` | done | `core/nat_media.blood:307-395`: tone by frequency, `FORMAT_TONE` parsed as a Nokia ringtone by `midi.ringtone`, `FORMAT_WAV`, play, loop, stop, resume, release, gain, listener events; no exceptions for a bad frequency or duration | `com/nokia/mid/sound/Sound.java:36-225` | read handler; corpus count 579 |
| `Clipboard`, `FreeSizeFontInvoker`, `SoftNotification*` | missing | not declared | `com/nokia/mid/ui/Clipboard.java`, `FreeSizeFontInvoker.java`, `SoftNotificationImpl.java` | cmp script; 0 corpus games |
| `com.nokia.mid.m3d` (`M3D`, `Texture`, `M3DException`) | missing | not declared | `com/nokia/mid/m3d/M3D.java:36-292` | cmp script; 0 corpus games |
| `com.nokia.mid.payment` | missing | not declared | stub that always fails (`com/nokia/mid/payment/IAPClientPaymentManager.java:184-339`) | cmp script; 0 corpus games |

### 2.12 Siemens

`com.siemens.mp.color_game.*` and `com.siemens.mp.media.*` are renamed at load to the MIDP game and
media packages (`alias` in `core/vm.blood:366`). Naming any `com/siemens/mp/` class also switches
the key layout to Siemens until the game's own key handler says otherwise (4.2).

| Item | Status | Here | Upstream | How checked |
|---|---|---|---|---|
| `color_game.GameCanvas`, `Layer`, `LayerManager`, `Sprite`, `TiledLayer` | done | the MIDP classes of 2.3 and 2.4. `flushGraphics` calls the game's own `paint`, as Siemens' does. 1 corpus JAR subclasses the Siemens `Layer` from its own package and calls `Layer(int, int)`, `Layer(Image)` and `Sprite.getLayerImage()`, which are declared for it | `com/siemens/mp/color_game/*.java`; its `Layer(int, int)` is package-private (`Layer.java:16`) and the other two members do not exist, so that JAR is not served upstream either | read handler (alias); corpus count 14; refs.py (the 1 JAR) |
| `media.Manager`, `Player`, `PlayerListener`, `Control`, `Controllable`, `MediaException`, `control.VolumeControl` | done | the working MMAPI of 2.8 | upstream's is a stub: every `createPlayer` throws (`com/siemens/mp/media/Manager.java:31-55`) | read handler (alias); corpus count 14 |
| `media.protocol.DataSource` | missing | not declared | empty class | cmp script |
| `game.ExtendedImage` | done | `core/nat_vendor.blood`: incl. `getPixel`, `setPixel`, `getPixelBytes`, which upstream stubs | `com/siemens/mp/game/ExtendedImage.java:33-75` | read handler; corpus count 53 |
| `game.GraphicObject`, `GraphicObjectManager`, `Sprite`, `TiledBackground` | done | `core/nat_vendor.blood`: drawn through the manager; `createTextureBits` real (upstream null); `Sprite.paint` and `TiledBackground.paint` not declared | `com/siemens/mp/game/*.java` | read handler; corpus count 41 |
| `game.Melody`, `MelodyComposer`, `game.Sound.playTone` | done | play through the built-in synth | stubs, silent (`com/siemens/mp/game/MelodyComposer.java:27-139`, `Melody.java:27`, `Sound.java:28`) | read handler; corpus count 72 |
| `game.Vibrator` | done | `startVibrator` 500 ms (upstream 3000), `stopVibrator`, `triggerVibrator` | `com/siemens/mp/game/Vibrator.java:29-41` | read handler; corpus count 97 |
| `game.Light` | done | `nothing` | stub (`com/siemens/mp/game/Light.java:26`) | read api |
| `ui.Image` | done | the five upstream factory methods plus `createRGBImage`, `getPixelColor`, `setPixelColor` and mirror methods upstream lacks | `com/siemens/mp/ui/Image.java:29-125` | read handler; corpus count 32 |
| `lcdui.Image.createImageFromFile` | done | plain load, no scaling, as upstream | `com/siemens/mp/lcdui/Image.java:23-28` | read handler |
| `lcdui.Canvas`, `Command`, `Displayable`, `Form`, `KeyDispatcher` | missing | not declared | thin subclasses (`com/siemens/mp/lcdui/*.java`) | cmp script; 0 corpus games name the classes |
| `io.File` | partial | `core/nat_vendor.blood`: open, close, read, write, seek, length, exists, delete, rename, copy, truncate, kept in record stores and seeded from a JAR file of the same name; `isDirectory` false; `spaceAvailable` 1,000,000; `buildPath`, `checkFileName`, `debugWrite`, `getIsHidden`, `getLastModified`, `list(path, boolean)` not declared | real files (`com/siemens/mp/io/File.java:34-173`) | read handler; corpus count 21 |
| `io.Connection`, `ConnectionListener` | partial | `siemens_send` in `core/nat_vendor.blood:737`: `send` calls `receiveData` of the listener set on that connection, at once and on the calling thread. The static listener is not here | `send` calls the static listener (set through `setListenerCompat`, which rewrite rule 9 substitutes for a static `setListener` call) and then the connection's own (`com/siemens/mp/io/Connection.java:29-58`) | read handler; self-test "siemens.loopback"; corpus count 10 |
| `io.file.FileConnection`, `FileSystemRegistry` | missing | not declared | aliases of JSR-75 | cmp script |
| `misc.NativeMem`, `NotAllowedException` | done | empty class, exception | same | read api |
| `m55.Ledcontrol`, `resource.Resource` | missing | not declared | stubs | cmp script; 0 corpus games |
| `misc.Debug`, `misc.StringConverter`, `gsm.SMS`, `gsm.Call`, `com.siemens.mp.MIDlet` | partial | stubs: `Debug.print`/`println` do nothing, `SMS.send` answers 1, `Call.start` does nothing; `StringConverter.Unicode2GSM` real; `Debug.breakpoint()` not declared | none: these classes are not in upstream | read api; refs.py (`breakpoint`, 2 games); corpus count 6 (`gsm.SMS`) |

### 2.13 Samsung, Sprint, Motorola, iDEN, LG

| Item | Status | Here | Upstream | How checked |
|---|---|---|---|---|
| `com.samsung.util.AudioClip` | partial | `core/nat_vendor.blood`: sound chosen by content, so MIDI, SMAF and (in the browser and on the Mac) MP3 play; no range check in `play(loop, volume)` | every type handed to `createPlayer` as `audio/midi` (`com/samsung/util/AudioClip.java:33-122`) | read handler; corpus count 1 |
| `com.samsung.util.Vibration` | done | seconds times 1000, capped at 10 s | `com/samsung/util/Vibration.java:22-31` | read handler |
| `com.samsung.util.LCDLight` | done | stub, as upstream | `com/samsung/util/LCDLight.java:20-27` | read api |
| `com.samsung.util.SM`, `SMS` | partial | `SM` setters do nothing and its getters are not declared (upstream keeps the values); `SMS.isSupported` false (upstream true); `send` does nothing, as upstream | `com/samsung/util/SM.java:19-55`, `SMS.java:20-24` | read api |
| `com.sprintpcs.media.Clip`, `Player` | missing | declared; constructors, `play`, `playBackground`, `stop` are all `nothing`; `Clip` getters not declared. No sound | plays through `Manager` (`com/sprintpcs/media/Player.java:26-57`, `Clip.java:33-77`) | read api; 0 corpus games name them |
| `com.sprintpcs.media.Vibrator`, `Vibration`, `com.sprintpcs.util.System`, `SystemEventListener` | done | `Vibrator.vibrate` real; the others stubs | none: not in upstream | read api; corpus count 1 |
| `com.motorola.funlight.FunLight` | partial | `setColor`, `getControl` answer 0 (upstream `QUEUED` = 1); `getRegion*` and the constants not declared; `Region`, `FunLightException` not declared | stub (`com/motorola/funlight/FunLight.java:20-90`) | read api |
| `com.motorola.midi.MidiPlayer` | missing | not declared | plays a resource as MIDI (`com/motorola/midi/MidiPlayer.java:28-60`) | cmp script |
| `com.motorola.multimedia.Vibrator`, `Lighting`, `com.motorola.extensions.ScalableImage` | done | `vibrateFor`, `vibratorOn`, `vibratorOff` real; the rest stubs; `ScalableImage` is an empty class | none: not in upstream | read api |
| `com.mot.iden.multimedia.Vibrator` | done | `vibrateFor`, `vibratorOn`, `vibratorOff` real; the periodic form does nothing; no 1..500 ms check | `com/mot/iden/multimedia/Vibrator.java:22-53` | read api; corpus count 2 |
| `com.mot.iden.multimedia.Lighting`, `FMRadio` | missing | not declared | stubs | cmp script |
| LG | not applicable | upstream ships no LG package. The manifest key `lge-midlet-targetlcd-size` is read by `Jar.screen` (`core/zip.blood`) | none | read handler |

### 2.14 Vodafone, J-Phone, JBlend, KDDI

| Item | Status | Here | Upstream | How checked |
|---|---|---|---|---|
| `com.vodafone.v10.system.device.DeviceControl`, `MailListener` | partial | `core/nat_vendor.blood`: `getDeviceState(3)` answers the GameCanvas key bits, not the Vodafone bit layout; other devices answer 100 without `IllegalStateException`; vibration 500 ms (upstream 2000); `blink` and key repeat answer true (upstream false); three listener setters not declared | `com/vodafone/v10/system/device/DeviceControl.java:24-93`, key bits `lcdui/keyboard/VirtualKeyboard.java:1160-1199` | read handler; corpus count 4 |
| `RingStateListener`, `ScheduledAlarmListener`, `TelephonyListener` | missing | not declared | interfaces, never called | cmp script |
| `com.vodafone.v10.sound.Sound`, `SoundTrack`, `SoundPlayer`, `SoundTrackListener` | partial | sound chosen by content, SMAF phrases (`MMMG`) included; an instrument the phrase describes itself is played as one General MIDI lead; `SoundTrack` play, stop, pause, resume and volume applied; `getVolume` and `Sound.getSize` constant 0; listener never called (as upstream); `SoundPlayer.pause`/`resume`/`kill` do nothing; no limit of 16 tracks | SMAF handed to `createPlayer` as `audio/xmf` (`com/vodafone/v10/sound/Sound.java:29-43`, `SoundTrack.java:23-95`) | read handler; corpus count 2 |
| `com.vodafone.v10.sound.SoundEventType` | missing | not declared | constants | cmp script |
| `com.vodafone.v10.graphics.sprite.SpriteCanvas` | missing | not declared | partial upstream (`com/vodafone/v10/graphics/sprite/SpriteCanvas.java:33-84`) | cmp script |
| `com.vodafone.v10.system.media.*`, `com.vodafone.util.ImageEncoder`, `com.vodafone.media.audio3d.*` | missing | not declared | stubs, except `ImageEncoder` (`com/vodafone/util/ImageEncoder.java:27-54`) | cmp script |
| `com.j_phone.system.DeviceControl` and listeners, `com.j_phone.io.FileUtility`, `com.j_phone.phonedata.*`, `com.j_phone.util.FixedPoint` | missing | not declared | `com/j_phone/system/DeviceControl.java:25-147`, `com/j_phone/util/FixedPoint.java:19-154` | cmp script; 0 corpus games |
| `com.jblend.media.*`, `com.jblend.media.smaf.phrase.*`, `com.jblend.io.j2me.events.*` | missing | not declared | abstract classes and silent stubs (`com/jblend/media/smaf/phrase/PhraseTrackBase.java:19-67`) | cmp script; 0 corpus games |
| `com.kddi.media.MediaResource`, `MediaPlayerBox`, `com.kddi.system.PhoneSystem` | missing | not declared | SMAF converted to MIDI (`com/kddi/media/MediaResource.java:41-106`) | cmp script; 0 corpus games |
| `mmpp.media.MediaPlayer`, `BackLight`, `Vibration` | missing | not declared | `mmpp/media/MediaPlayer.java:35-108` | cmp script; 0 corpus games |

### 2.15 Mascot Capsule, Mexa, Sony Ericsson, Sun

| Item | Status | Here | Upstream | How checked |
|---|---|---|---|---|
| Micro3D v3 maths: `Util3D`, `Vector3D`, `AffineTrans` | done | `core/api/micro3d.api`; maths in `core/micro.blood:8-147`, natives in `core/nat_micro.blood:35-144`. Every public member of the three upstream classes is declared. `sin` is worked out in double precision and rounded, `sqrt` reads its argument as unsigned, matrix products round with `+2048 >> 12`, `unit` shifts and truncates | `com/mascotcapsule/micro3d/v3/Util3D.java:22-35`, `Vector3D.java:21-144`, `AffineTrans.java:22-315`, `ru/woesss/j2me/micro3d/MathUtil.java:28-47` | read api; read handler for `mc_sqrt`, `mc_at_point` and the function list of `core/micro.blood`; cmp script; unit tests "sines, cosines and roots round as J2ME-Loader's do", "vectors come to length 4096 by shifting and truncating", "matrices multiply, turn and look with upstream's rounding" in `core/micro.blood` |
| Micro3D v3 `Light`, `Effect3D`, `FigureLayout` | done | state in guest fields; getters and setters are the generic field handlers, the rest is in `core/nat_micro.blood:149-278`. Both spellings of each upstream method are declared (`getShading` and `getShadingType`, and so on) | `com/mascotcapsule/micro3d/v3/Light.java:20-99`, `Effect3D.java:20-152`, `FigureLayout.java:20-150` | read api; cmp script; unit test "projections follow upstream's formulas" in `core/nat_micro_draw.blood` |
| Micro3D v3 `Figure` and the MBAC loader | done | `figure` in `core/micro.blood:292`, `skin` at `:475`, natives in `core/nat_micro.blood:388-511`. The author reports all MBAC vertex, normal and polygon formats, bones, patterns and skinning as complete. `setTexture` refuses null and a texture that is not for models, as upstream. A bad file throws `RuntimeException` and a missing resource `IOException`, as upstream | `ru/woesss/j2me/micro3d/Loader.java:45-230`, `FigureImpl.java:62-216`, `cpp/micro3d/src/utils.cpp:65-117` | read handler (function list, comments and the texture setters; the format code was not read line by line, so "all formats" is the author's report); unit tests "a byte-aligned figure loads, and its bone places the vertices", "a bit-packed figure loads with its normals, colors and patterns" in `core/micro.blood`; game run (reported) |
| Micro3D v3 `ActionTable` and the MTRA loader | done | `actions` in `core/micro.blood:536`, `pose` at `:682`, `switched` at `:743`: bone kinds 0 to 6, any other kind refused; the pattern switches of version 5; frames in 16.16 | `Loader.java:232-287`, `ru/woesss/j2me/micro3d/Action.java:49-294`, `ActTableImpl.java:81-87` | read handler (the two switches over the bone kinds and the comments); unit test "an action table loads and poses its bones between keys" in `core/micro.blood` |
| Micro3D v3 `Texture` | done | `texture` in `core/micro.blood:764`: 8-bit uncompressed BMP only, palette index 0 transparent, top-down when the height is negative; from bytes or from a resource (`core/nat_micro.blood:298-316`). `dispose()` is `nothing`; upstream's is empty too | `Loader.java:289-366`, `ru/woesss/j2me/micro3d/TextureImpl.java:107-108` | read handler; unit test "textures load from eight-bit bitmaps only, index 0 clear" in `core/micro.blood` |
| Micro3D v3 `Graphics3D`: `bind`, `release`, `renderFigure`, `drawFigure`, `flush`, `dispose`, 47 constants | partial | `core/nat_micro_draw.blood:628-709`; a software renderer through `core/raster.blood` where upstream uses OpenGL ES 2. Exceptions as upstream: null `Graphics`, "Target already bound", "No target is bound". `dispose()` is `nothing`, a stub upstream too. Each flush and each `drawFigure` writes straight into the target's pixels, so `release` has nothing left to copy: called with a `Graphics` other than the bound one it leaves the picture drawn, where upstream only empties its queue. `release` does not look at which `Graphics` it is given | `com/mascotcapsule/micro3d/v3/Graphics3D.java:24-222`, `ru/woesss/j2me/micro3d/Render.java:550-572` (`flush`), `783-792` (`postFigure`), `1086` (`drawFigure`) | read handler; unit test "a figure lands where the view and the projection put it, front faces only" in `core/nat_micro_draw.blood`; game run (reported): Splinter Cell Pandora Tomorrow 3D reaches level 1 in 3D. `renderFigure` followed by `flush` is not run by any test or game (reported) |
| Micro3D v3 `Graphics3D.renderPrimitives`: points, lines, triangles, quads, point sprites | done | `mc_primitives_on` in `core/nat_micro_draw.blood:681`, `mc_post` at `:511`, `mc_prims` at `:367`. Checks as upstream: null layout, effect or array throws `NullPointerException`; a negative command or a count outside 1 to 255 throws `IllegalArgumentException` | `com/mascotcapsule/micro3d/v3/Graphics3D.java`, `Render.java:794` (`postPrimitives`) | read handler (entry and checks); unit test "primitives: a quad, a line, a point and a sprite cover the pixels they should" in `core/nat_micro_draw.blood`; not seen in a game (reported) |
| Micro3D v3 `Graphics3D.drawCommandList`, both forms | done | `mc_list` in `core/nat_micro_draw.blood:557`: the same opcodes, operand counts and primitive layout as upstream's loop, the version word checked first; the two light commands store positions in the list and not values, as upstream does | `Render.java` (`drawCommandList`) | read handler, compared with upstream's loop case by case; not run: no unit test, self-test check or game executes a command list |
| Micro3D shading: lighting, toon shading, sphere map, half, additive and subtractive blends, colour key, depth | partial | light is worked out at each vertex and interpolated (`mc_shade` in `core/nat_micro_draw.blood:233`); upstream works it out for each pixel. The toon threshold is applied per pixel to the interpolated light (`shaded` in `core/raster.blood`). Texels are sampled nearest | fragment shaders `assets/shaders/tex.fsh`, `color.fsh:1-29` | read handler; unit test "Micro3D's blends, light and depth test do what their numbers say" in `core/raster.blood`; toon shading and sphere maps not seen in a game (reported) |
| Micro3D: 2D drawing mixed with 3D while a target is bound | partial | there is no separate 2D layer. `mc_run` in `core/nat_micro_draw.blood:448` compares the target with the picture the last flush left and keeps every pixel that differs, above later 3D. A 2D pixel drawn in the colour that was already there is not kept | the 2D canvas is copied under the 3D picture before the first flush and over it at `release` (`Render.java:550-572`, `release`) | read handler; not run |
| Micro3D pictures equal to upstream's for the same scene | unknown | never compared. Rendering the same frames of the two corpus games in J2ME-Loader and here would settle it | OpenGL ES 2.0 shaders | not run |
| System properties `micro3d.v3.texture.filter`, `micro3d.v3.background.filter`, `micro3d.v3.render.no-mix2D3D`, `micro3d.v3.render.background.ignore` | missing | nothing under `core/` reads them; a host may set them (4.1) without effect. The behaviour is fixed at upstream's defaults: nearest sampling, 2D mixed in | `TextureImpl.java:149`, `ru/woesss/j2me/micro3d/Program.java:247, 324`, `Render.java:74-75, 265` | read handler (search of `core/`, `web/`, `cli/`, `wasm/`, `native/`) |
| `com.vodafone.v10.graphics.j3d` | done | renamed to the v3 classes as a class file is read (`older` in `core/vm.blood:373`, called from `Vm.pool_utf` at `:402`); its `Graphics3D` becomes the interface `jasm/J3D`, which `javax.microedition.lcdui.Graphics` implements (`core/api/lcdui.api`, `j3_*` in `core/nat_micro_draw.blood:711-740`). The rename sets `vm.micro.old` for the rest of the run: `Util3D.sqrt` then throws on a negative number and `AffineTrans.transPoint` does not round, as in upstream's older packages. `jasm/J3D` has six methods where upstream's interface has `drawFigure` only | `com/vodafone/v10/graphics/j3d/*.java`, `lcdui/Graphics.java:582-587`, `MathUtil.java:49-57` | read handler; cmp script; unit test "the older Micro3D packages are read as version 3" in `core/vm.blood`; game run (reported): 3DBoxing reaches a match; corpus count 1 |
| `com.motorola.graphics.j3d` | done | the same rename, interface and flag as the Vodafone package | `com/motorola/graphics/j3d/RenderProxy.java:28-84`, `lcdui/Graphics.java:590-595` | read handler; cmp script; the same unit test; not run in a game: 0 corpus games |
| `com.jblend.graphics.j3d` | partial | the same rename, interface and flag. `Texture(Image, x, y, w, h, isForModel)` is declared on the v3 `Texture` (`mc_tex_image` in `core/nat_micro.blood:319`). One scene state serves every `Graphics` (upstream: one renderer per `Graphics`), and `drawFigure` writes to the target at once (upstream reads its buffer back into the `Graphics` in `flush`). The 47 constants of its `Graphics3D` interface are not declared on `jasm/J3D`; javac copies such constants into the class that uses them, so a compiled game does not look them up | `com/jblend/graphics/j3d/RenderProxy.java:31-152`, `Render.java:1430` (`flushToBuffer`) | read handler; cmp script; not run in a game: 0 corpus games |
| `com.motorola.iden.micro3d` (18 classes) | missing | not declared | `com/motorola/iden/micro3d/Renderer.java:30-80` | cmp script; 0 corpus games |
| `com.mexa.opgl` (OpenGL ES 1.1 pass-through and buffers) | missing | not declared | `com/mexa/opgl/OpglGraphics.java:22-1055` | cmp script; 0 corpus games |
| `com.sonyericsson.accelerometer.AccelerometerSensorConnection` | missing | not declared | `com/sonyericsson/accelerometer/AccelerometerSensorConnection.java:21` | cmp script |
| `com.sun.midp.midlet.Scheduler` | missing | not declared | stub (`com/sun/midp/midlet/Scheduler.java:24-33`) | cmp script |
| `com.sun.cldc.i18n.StreamReader` | missing | not declared | none: not in upstream | refs.py (1 game) |

### 2.16 Upstream classes with no counterpart by design

| Item | Status | Here | Upstream | How checked |
|---|---|---|---|---|
| Android shell and settings UI: `ru.playsoftware.j2meloader.*`, `javax.microedition.shell.*`, `javax.microedition.util.*`, `lcdui.event`, `lcdui.keyboard`, `lcdui.overlay`, `lcdui.graphics`, `lcdui.commands` | not applicable | the hosts (`web/`, `native/mac.m`, `cli/main.blood`) and `core/display.blood` take their place; behaviour is compared in section 4 | as named | cmp script (511 of 669 upstream classes have no declaration here; most are in this row) |
| Install pipeline: `dexlib` (dx, ASM rewriting), `ru.woesss.j2me.installer`, `ru.woesss.j2me.jar` | not applicable | class files are translated at load by `core/translate.blood`; no DEX step | `dexlib/`, `ru/woesss/j2me/installer/AppInstaller.java` | read handler |
| MicroEmulator connection classes `org.microemu.*` | not applicable | the two schemes that exist here are natives in `core/nat_net.blood` | `org/microemu/` | read handler |

## 3. Media formats and codecs

Upstream's default configuration (no sound bank chosen) hands almost everything to Android
`MediaPlayer`. With a sound bank, MIDI goes to Sonivox EAS (DLS) or TinySoundFont (SF2). This port
decodes MIDI, tone sequences, ringtones and WAV in the core and mixes them itself (stereo float,
44,100 Hz, `jm_audio`). Any other non-empty sound is "foreign": the core offers the bytes to the host
(`jm_state 7`, `jm_track`) and takes decoded samples back (`jm_track_fill`). The web host uses the
browser's `decodeAudioData`, `native/mac.m` AudioToolbox. The command line does neither, so foreign
sound is silent there. A sound that cannot be decoded counts as one second of silence.

AMR and SMAF are decoded in the core, because browsers do not decode them. That is 54 KB of
`jasm.wasm`, 35 KB compressed; half of it is the tables of the AMR standard.
`jasm FILE --play --sound OUT.wav` plays one sound file by itself.

| Item | Status | Here | Upstream | How checked |
|---|---|---|---|---|
| Standard MIDI files, formats 0 and 1 | done | `midi.parse` in `core/midi.blood`, General MIDI synth in `core/synth.blood` (computed patches, no sound bank, small reverb) | Android `MediaPlayer`; with a sound bank Sonivox EAS or TinySoundFont (`media/Manager.java:120-128`, `cpp/mmapi_eas/eas_player.cpp:152-190`) | read handler; unit test "a note sounds and then dies away" in `core/synth.blood`; corpus count 282 (files starting `MThd`) |
| MIDI sound banks (DLS, SF2) per game | missing | no way to load one | `ru/woesss/j2me/mmapi/synth/SynthPluginFactory.java:36-54` | read handler |
| Tone sequences: `device://tone` with `ToneControl`, and as a stream (`audio/x-tone-seq`) | done | `midi.sequence` in `core/midi.blood` | converted to a MIDI file for `MediaPlayer` (`media/tone/ToneSequence.java:49-150`); as a stream the raw bytes go to `MediaPlayer` unconverted | read handler; unit test "a tone sequence repeats its blocks" |
| `device://midi` with `MIDIControl` | done | synth player with an empty song | EAS interactive stream (`cpp/mmapi_eas/eas_player.cpp:17-55`) | read handler |
| Nokia ringtone (OTT/OTA, Smart Messaging) through `com.nokia.mid.sound.Sound` | done | `midi.ringtone` in `core/midi.blood` | bytes handed to `MediaPlayer` labelled `audio/midi` after `ToneVerifier.fix` (`com/nokia/mid/sound/Sound.java:116-142`); whether Android plays them depends on the device | read handler; corpus count 174 (`.ott` files) |
| Siemens `MelodyComposer` melodies | done | played by the synth | silent stub | read handler |
| WAV: PCM 8 and 16 bit, mu-law, A-law | done | `core/audio.blood` | Android `MediaPlayer` | read handler; unit test "wav samples come out as they went in" in `core/audio.blood`; corpus count 100 (RIFF WAVE files) |
| WAV: IMA ADPCM and Microsoft ADPCM | done | `core/audio.blood`; other ADPCM kinds (for example Yamaha) are not decoded | FFmpeg to 8-bit PCM at 16 kHz, then `MediaPlayer` (`media/InternalDataSource.java:67-95`) | read handler |
| MP3, AAC, MP4 audio | partial | foreign: decoded by the browser when it can, and by AudioToolbox on the Mac; silent on the command line | Android `MediaPlayer` (`Manager.java:53-55`) | read handler; corpus count 3 (MP3) |
| AMR, AMR-WB | partial | narrowband: `core/amr.blood`, all eight rates, in floating point; comfort noise and lost frames are silence. Wideband is silent | Android `MediaPlayer` | `tests/emulator/sound_decoders.py`: 164 clips from the corpus against OpenCORE, signal to noise 21 dB at the lowest and 38 dB in the middle; corpus count 18 |
| SMAF/MMF through `Manager`, Samsung `AudioClip`, Vodafone `Sound` | partial | `core/smaf.blood`: Handy Phone and MIDI-like sequences, Vodafone phrases, Yamaha ADPCM and PCM recordings. Notes get the General MIDI instrument of the same number, not the FM voice a file describes; sequences packed with Huffman codes are not read, and an effect made only of register writes to the chip is silent | handed to `MediaPlayer` unconverted (`Manager.java:53-55`); whether it plays depends on the device | `tests/emulator/sound_decoders.py`: 26 recordings the same as from ffmpeg, sample for sample; unit test "a phone's sequence of notes"; corpus count 10 |
| SMAF/MMF to MIDI conversion (`MMFConverter`) for `com.kddi.media.MediaResource` | missing | not ported | `media/MMFConverter.java:409-456`, `com/kddi/media/MediaResource.java:48-74` | cmp script |
| iMelody, RTTTL, XMF | missing | foreign and not decodable: silent | only with a sound bank, through EAS; silent by default (`cpp/sonivox/Android.mk:66-91`) | read handler; corpus count 7 (iMelody) |
| Video playback | not applicable | none | none upstream either: `video/*` gives a silent `BasePlayer` (`Manager.java:126-131`) | read handler |
| Audio capture and camera | partial | the camera through the host (2.8); no audio capture: `supports.audio.capture` and `supports.recording` answer false | `media/RecordPlayer.java:54-155`, `media/CameraPlayer.java:62-145` | read handler |
| Mixing several players, per-player volume and loop count, rate | done | `core/audio.blood`; `supports.mixing` true | one `MediaPlayer` per player | read handler |
| Pan (`amms` `PanControl`) | missing | not declared | `media/BasePlayer.java:348-367` | cmp script |

## 4. Emulator behaviour and per-game settings

"Here" names the place a host reaches the behaviour: an export of `wasm/abi.blood` (`jm_…`), a CLI
flag of `cli/main.blood`, or JavaScript under `web/`. Web settings are kept per game for `screen`,
`maker`, `frameMs` and `speed`, and for the rest either for all games or for one
(`web/src/player/settings.ts`).

### 4.1 Upstream per-game settings (`config/ProfileModel.java`)

| Item | Status | Here | Upstream | How checked |
|---|---|---|---|---|
| `ScreenWidth`, `ScreenHeight` | done | `jm_open` arguments `w`, `h` (64 to 2048); web setting "Screen size" (`web/src/player/interface/screen-size-choice.ts`): automatic, 31 sizes that phones had, or a width and height of one's own; asked as well when a file is added; CLI `--size WxH`. No "use the display size" | `lcdui/Displayable.java:74-87`, default 240x320 | read handler |
| Automatic screen size | done | `web/src/emulator/discovery/screen-size.ts` runs the game unseen on two made-up screens and compares the sizes of what it draws (`jm_set 6`, `jm_state 12`); the list of the site has the results (`tools/library`), files of the visitor's own are asked when added. Where a game does not tell, `Jar.screen` in `core/zip.blood`: six manifest keys, else a score over 18 known screens from the pictures in the JAR, pairs of numbers in its code that are a known size, Siemens packages (101x80), and the widest picture. On 105 games whose size is written in their file name it is right for 92; the rule before was right for 80. `tools/library/known.json` has the size of 40 games that this gets wrong, for the list of games only | none: upstream always uses the setting | read handler; corpus survey |
| `ScreenBackgroundColor` | missing | the page background is fixed by the style sheet | `lcdui/Canvas.java:194-196` | read handler |
| `ScreenScaleType` | partial | web setting `fit`: fill (keep aspect), whole pixels, small; no stretch without aspect, no "as is" | `lcdui/Canvas.java:449-477` | read handler |
| `ScreenScaleRatio`, `ScreenGravity` | missing | picture is always centred | `lcdui/Canvas.java:448-503` | read handler |
| `Orientation` | not applicable | the browser window decides | `shell/MicroActivity.java:260-276` | read handler |
| `ScreenFilter` | partial | web setting `look`: eight upscalers, `web/src/emulator/picture/upscaler-options.ts` (ScaleFX-Hybrid, xBR, ArtCNN, Super-xBR, OmniScale, smooth, lcd, pixels); the Mac host has no choice | bilinear on or off (`lcdui/Canvas.java:882-883`) | read handler |
| `Shader` (external shader packs) | missing | none | `config/ShaderInfo.java:28-207` | read handler |
| `GraphicsMode`, `ParallelRedrawScreen`, `HwAcceleration`, `FontApplyDimensions` | not applicable | Android surface and unit choices | `lcdui/Canvas.java:173-209` | read handler |
| `ImmediateMode` | missing | events always go through the queue on the UI thread | `lcdui/event/EventQueue.java:69-77` | read handler |
| `M3GForceDisableLighting` | missing | none | `shell/MicroLoader.java:283` | read handler (grep) |
| `ShowFps` | done | web setting `stats` (frame rate, load, upscaler cost) | `lcdui/overlay/FpsCounter.java:32-52` | read handler |
| `FpsLimit` | partial | `jm_set 0` = least milliseconds between frames (0 to 1000); web setting `frameMs` 0, 16, 33, 50, 66. With 0 the core still paces: 16 ms when the game sleeps by itself, else 33 ms (`Vm.shown` in `core/display.blood`). Upstream's 0 means unlimited | `lcdui/Canvas.java:708-717` | read handler |
| Game speed | done | web setting `speed` 0.5, 1, 2, 4 (the worker scales the clock) | none | read handler |
| `ForceFullscreen` | partial | no switch, but every Canvas already gets the full height and soft-key labels are drawn over it | `lcdui/Canvas.java:166-172` | read handler |
| `FontSizeSmall`, `FontSizeMedium`, `FontSizeLarge` | missing | no setting. Sizes follow the screen: `k = clamp(min(w*4/3, h), 160, 1280)`, small `max(9, k*13/320)`, medium `max(11, k*16/320)`, large `max(13, k*20/320)` px per em (`Vm.start` in `core/display.blood`) | line heights 18/22/26 by default, or a table by screen size (`lcdui/Font.java:180-215`) | read handler |
| `FontAntiAlias` | missing | text is always drawn with area coverage | `lcdui/Font.java:92` | read handler |
| `TouchInput` | missing | `hasPointerEvents` is always true and pointer events are always delivered | `lcdui/Canvas.java:628-634` | read handler |
| `ShowKeyboard`, `VirtualKeyboardType`, `ButtonShape`, `VirtualKeyboardAlpha`, `…ForceOpacity`, `…Feedback`, `…Delay`, the five colours | partial | web setting `keypad` shows one fixed on-screen phone keypad (arrows, fire, two soft keys, digits, star, hash) whole, without the digits, or not at all; setting `tick` vibrates at a key press, lightly, strongly or not; no layouts, shapes, colours or editing; no SEND, END, CLEAR, A or B keys | `lcdui/keyboard/VirtualKeyboard.java:72-1380` | read handler |
| `Layout` 1 (Siemens key codes) | done | `jm_set 1` value 1, web setting "Phone", or automatic (`core/keys.blood`). `Vm.code_on_phone` also turns FIRE into -26 and CLEAR into -12, where upstream keeps -5 and -8 | `lcdui/keyboard/KeyMapper.java:148-166` | read handler; corpus survey |
| `Layout` 2 (Motorola key codes) | done | `jm_set 1` value 2: arrows -1, -6, -2, -5, FIRE -20, soft keys -21 and -22. Value 3 is the same without the minus sign, for older Motorolas; upstream has no such layout | `KeyMapper.java:167-188` | read handler; corpus survey |
| Choosing the layout by itself | done | `Vm.learn_keys` in `core/keys.blood` reads the numbers that `keyPressed`, and what it calls, compare with, and picks Nokia, Siemens or one of the two Motorolas. Value 4 insists on Nokia | none: the player picks a layout for each game | read handler; corpus survey |
| `Layout` 3 (custom), `KeyCodeMap`; `Layout` 4 (Nokia E62) | missing | none | `KeyMapper.java:189-226` | read handler |
| `KeyMappings` (device key to phone key) | done | web settings `keyboard` and `pad`: every phone key can be bound to keyboard keys, and every controller button to a phone key, to pause or to saving a moment (`web/src/emulator/player/keys.ts`, `web/src/emulator/player/gamepads.ts`, Controls in `web/src/player/game/game-view.ts`); stick dead zone and diagonals settings | `KeyMapper.java:371-382` | read handler |
| `SoundBank` | missing | built-in synth only | `shell/MicroLoader.java:299-302` | read handler |
| `SystemProperties` | partial | a line `@name: value` in the attribute text given to `jm_open` sets a property (`Vm.attribute` in `core/host.blood:55`), and `system_property` (`:173`) asks those first. CLI: `--attrs FILE`. Web: `Player` option `props` (`web/src/emulator/player/player.ts:57-58`); the games page has no field for it. `native/mac.m` passes no attributes. A `@` line in the JAR's own manifest sets nothing (`Vm.read_manifest` clears the properties after reading it) | per-game setting (`config/ProfileModel.java:207`, `shell/MicroLoader.java:258-267`) | read handler; self-test "property.host" (CLI path) |
| `DisablePause` | partial | the web worker takes `aside: false` when a game is opened and then never tells the game it was put aside (`web/src/emulator/workers/player-worker.ts`, option of `Player` in `web/src/emulator/player/player.ts`). `web/src/player/game/game-view.ts` does not pass it and there is no setting for it. In the CLI the game is put aside only when the key script says so | `shell/MicroActivity.java:235-242` | read handler |
| Volume | done | web setting `volume`; applied to the mixed output | Android media volume | read handler |
| Save states | done | web: snapshot and restore of the whole machine, F5 and F8 (`web/src/emulator/machine/machine.ts`, table `states` in `web/src/emulator/storage/database.ts`) | none | read handler |

### 4.2 Keys

| Item | Status | Here | Upstream | How checked |
|---|---|---|---|---|
| Key codes of the default layout: arrows -1..-4, FIRE -5, soft keys -6 and -7, digits, star, hash | done | hosts send these codes to `jm_key(code, down)`; list in `web/src/emulator/player/keys.ts` | `lcdui/Canvas.java:86-108` | read handler |
| CLEAR (-8), SEND (-10), END (-11), virtual keys A and B (-13, -14) | partial | `jm_key` passes any code, and `getKeyName` knows SEND and END, but the web keypad and key list have none of them; -8 is sent only as "delete" while a text field wants input | `Canvas.java:106-108`, `KeyMapper.java:35-36` | read handler |
| `getGameAction` table | done | `action_of`: Nokia codes, Siemens -59..-62 and -26, digits 2/4/6/8/5, 7/9/star/hash as A/B/C/D, else 0 | `KeyMapper.java:111-133` | read handler |
| Key repeat | done | 400 ms, then every 100 ms, made by the core | 400 ms, then 200, 400, 128 ×5, then 80 ms (`VirtualKeyboard.java:1295-1304`) | read handler |
| Letters and typed text | partial | key codes 32 and above go to text fields while one wants input (`jm_state 3`); they are not sent to a Canvas as key events by the web player | every unmapped Android key is delivered with its character code (`KeyMapper.java:238-247`) | read handler |
| Controllers | done | web: buttons and sticks, remappable, rumble (`web/src/emulator/player/gamepads.ts`); the right stick is the digits round the 5; the page shows which button works what (`web/src/shared/button-marks.ts`) | sticks and triggers as pseudo keys (`KeyMapper.java:257-355`) | read handler |
| END key sent to the Canvas before exit | missing | closing a game just stops it | `shell/MidletThread.java:110-118` | read handler |
| Vodafone key-state bits | missing | `getDeviceState(3)` answers GameCanvas bits | `VirtualKeyboard.java:1160-1199` | read handler |

### 4.3 Touch

| Item | Status | Here | Upstream | How checked |
|---|---|---|---|---|
| Pointer pressed, dragged, released | done | `jm_pointer(x, y, what)`; the web player maps the canvas rectangle to game pixels; moves are merged in the queue | `lcdui/Canvas.java:1125-1225` | read handler |
| Multitouch (`Nokia-UI-Enhancement: EnableMultiPointTouchEvents`, `com.nokia.pointer.number`) | missing | one pointer | `lcdui/Canvas.java:778-806` | read handler |
| Touches outside the picture | partial | `touch()` in `web/src/emulator/player/player.ts:104-111`: a press must start on the canvas; the pointer is then captured, so drags and the release are delivered when the finger leaves the picture, with coordinates outside the screen (nothing clamps them, in JavaScript or in `Vm.pointer`) | presses, drags and releases outside the picture are dropped, so a release can go missing (`Canvas.java:1150-1209`) | read handler |

### 4.4 Screen, commands, events

| Item | Status | Here | Upstream | How checked |
|---|---|---|---|---|
| One UI thread for all callbacks, events in order | done | `core/display.blood` event queue (256 entries), `callSerially` after pending repaints | `lcdui/event/EventQueue.java:142-205` | read handler |
| Exceptions in callbacks | done | logged; the queue goes on. One thrown in `paint` ends that picture only, and `serviceRepaints` returns to its caller | same (`lcdui/event/CanvasEvent.java:88-162`) | read handler |
| Soft-key bar and command menu on a Canvas | partial | `Vm.soft_keys` and `Vm.menu_key` in `core/display.blood`: commands sorted by priority; right key = first BACK/CANCEL/STOP/EXIT; left key = the other command, or a "Menu" the port draws when there are several; labels also go to the host (`jm_text 3`, `4`). Same rule whether full-screen or not, and no height is reserved | different rules for full-screen and not, 3+ commands open a popup (`lcdui/Canvas.java:1352-1416`) | read handler |
| Commands on Form, List, TextBox | partial | same rule as for a Canvas | three Android buttons (`lcdui/commands/ScreenSoftBar.java:59-94`) | read handler |
| Drawing outside `paint` on the Graphics it was given | done | shown at the next turn of the event queue (`Ui.late` in `core/display.blood`) | not compared | read handler; corpus survey (1 game shows nothing without it) |
| `flushGraphics` inside `paint` | done | when the game drew nothing on the Graphics it was given, what it flushed stays | not compared | corpus survey (1 game stays white without it) |
| Off-screen buffer kept between paints | done | one back image per display, white at start | transparent at start (`lcdui/Canvas.java:525-534`) | read handler |
| Screenshot | partial | CLI `--every N --frames OUT.raw` writes raw frames; the web player has no screenshot action | menu action, PNG (`shell/MicroLoader.java:308-330`) | read handler |
| Wake lock, status bar, action bar, cut-out switches | not applicable | Android window options | `shell/MicroActivity.java:141-150` | read handler |

### 4.5 Lifecycle, manifest, JAD

| Item | Status | Here | Upstream | How checked |
|---|---|---|---|---|
| Pause and resume | partial | `jm_set(h, 2, 1)` puts the game aside (`hideNotify`, `pauseApp`), `jm_set(h, 2, 0)` brings it back (`startApp`, `showNotify`): `Vm.set_aside`. Web: `Machine.aside` in `web/src/emulator/machine/machine.ts`; the worker's `hide` message does it when the page goes out of sight, gives the game 100 ms of its own time to take the news, then stops the clock; with the `Player` option `background` (or `tune({ background: true })` later) a hidden page tells the game nothing and it runs on, by a timer since a hidden page gets no frames. The games page has no switch for it yet. The pause button only stops the clock, and a page hidden while paused tells the game nothing. CLI: `T:aside` and `T:back` in `--keys`. `native/mac.m` does not call it | `pauseApp` when the activity pauses, `startApp` again on resume (`shell/MicroActivity.java:226-242`) | read handler; self-test "aside.pause", "aside.start", "aside.hide", "aside.show" (CLI path) |
| Exit | partial | `jm_close`; no `destroyApp(true)`, no END key first | `shell/MidletThread.java:100-122` | read handler |
| A game that sleeps lets the host sleep | done | `jm_advance` answers the milliseconds until something is due | not a concern on Android | read handler |
| Manifest parsing | partial | `Vm.read_attributes` in `core/host.blood:60-78`: `Name: value`, keys case-sensitive, both sides trimmed; a continuation must start with a space (upstream: any line without a colon continues the value); no BOM handling seen | `ru/woesss/j2me/jar/Descriptor.java:156-187` | read handler |
| JAD | done | `jm_open` argument `attrs` overlays the manifest (JAD wins), `MIDlet-1` included. CLI: `--attrs FILE`. Web: `attrs` in `web/src/emulator/games/sources.ts`. `native/mac.m` reads one from the file given as its third argument | merged at install (`Descriptor.java:287-303`) | read handler; self-test "property.jad" (CLI path); the games page was tried with a JAD that sets a value the game shows |
| Required attributes (`MIDlet-Name`, `-Vendor`, `-Version`, JAR size and URL) | missing | not checked; a JAR without them still starts | `Descriptor.java:116-145` | read handler |
| Suites with several MIDlets (`MIDlet-2`, …) | missing | only `MIDlet-1` | chooser dialog (`shell/MicroActivity.java:278-313`) | read handler |
| MIDlet name and icon for the host | done | `jm_text 5`, `jm_probe 0` (manifest), `jm_probe 1` (icon) | `ru/playsoftware/j2meloader/util/AppUtils.java:87-104` | read handler |
| `.kjx` containers | missing | not read | `ru/woesss/j2me/installer/AppInstaller.java:173-221` | read handler |
| Damaged JARs | done | `Jar.open` in `core/zip.blood`: finds the central directory from the end record; when bytes were put in front of the archive or inside it, shifts the directory and each local header whose signature is found at the shifted place; skips CRC checks; stored and deflate only; when there is no end record, walks the local headers from the start and reads what is whole | own reader, `dexlib/src/main/java/ru/woesss/util/zip/ZipFile.java` (not read) | read handler; corpus survey |
| Launch arguments (`com.nokia.mid.cmdline`) | missing | none | `shell/MicroActivity.java:168-186` | read handler |

### 4.6 Class loading and conversion steps

| Item | Status | Here | Upstream | How checked |
|---|---|---|---|---|
| JAR to runnable code | done | class files are translated to register code at load and interpreted (`core/class.blood`, `core/translate.blood`, `core/exec.blood`); nothing is installed | dx to DEX at install (`ru/woesss/j2me/installer/AppInstaller.java:290-296`) | read handler; unit test "descriptors are measured in words" in `core/class.blood`; corpus survey |
| A game's own copy of a library class | partial | `Vm.find_class` in `core/vm.blood:286`: a class under `com/` that the JAR contains is loaded from the JAR; for any other name the built-in table is asked first, so `java/` and `javax/` classes come from the emulator even when the JAR has a copy | the game's copy always wins: `AppClassLoader` overrides `loadClass` to try its own `findClass` (the game's DEX) before `super.loadClass` (`shell/AppClassLoader.java:167-186`) | read handler; corpus count: 176 JARs bundle `com/nokia/mid/ui` or `com/nokia/mid/sound` classes (the project counts 177), 3 Siemens ones, 4 `com/sonyericsson`, 1 `com/sun`; none bundles a `java/` or `javax/microedition/` class. Project's survey of the 177 (reported): 5 more play, 3 more get past a blank screen, none is worse |
| Rewrite: `Thread.yield()` to `sleep(1)` | done | `yield` gives up the time slice in the scheduler | rule 2 | read handler |
| Rewrite: default encoding (rules 3-8) | partial | see "Default text encoding" in 2.1 | `AndroidMethodVisitor.java:102-146` | read handler |
| Rewrite: `Timer` replacement (rules 11-12) | done | own `Timer` natives | `AndroidMethodVisitor.java:158-200` | read handler |
| Rewrite: Siemens `Connection.setListener`, `ireturn & 1`, `Thread.stop/suspend/resume` renames (rules 9, 13, 14) | not applicable | workarounds for the Android verifier and for `final` methods of Android's `Thread` | `AndroidMethodVisitor.java:68-77, 147-151`, `MethodRenamer.java:43-158` | read handler |
| Resource lookup | partial | see `Class.getResourceAsStream` in 2.1: falls back to a case-insensitive match | case-sensitive (`shell/AppClassLoader.java:130-148`) | read handler |

### 4.7 System properties (`system_property`, `core/host.blood:173-197`)

| Item | Status | Here | Upstream | How checked |
|---|---|---|---|---|
| `microedition.configuration`, `.profiles`, `.encoding`, `.platform`, `.m3g.version`, `.media.version`, `supports.mixing`, Siemens folder and OS keys, the three IMEI keys, the two Nokia `visual_radio` keys, `DirectGraphics.PIXEL_FORMAT`, `wireless.messaging.sms.smsc` | done | same values as upstream's defaults | `assets/defaults/system.props:1-26` | read handler; self-test "property.platform" (not null) |
| `microedition.locale` | partial | `en-US` unless the host sets it. Web: the browser's language or the one chosen for the game, as language and country, `en-US` when that cannot be worked out; the bare language for a game whose files are named that way, as Nokia's `lang.de` (`web/src/emulator/machine/locale.ts`). CLI: only through `--attrs`. Mac host: always `en-US` | device language, with the country when it has two letters (`shell/MicroLoader.java:222-225`) | read handler; self-test "property.host" (CLI path; the browser path was not run); corpus count 271 |
| `supports.audio.capture`, `supports.video.capture`, `supports.recording` | done | `supports.video.capture` is true when the host has a camera and false otherwise; the other two are false, since there is no audio capture | true (`system.props:12-14`) | read handler; self-test "property.capture", "alone.camera" |
| `microedition.io.file.FileConnection.version`, `microedition.sensor.version`, `microedition.pim.version`, `microedition.location.version`, `video.snapshot.encodings`, `com.nokia.mid.ui.softnotification`, `fileconn.dir.*`, `user.home` | partial | `FileConnection.version` is `1.0` when the host has files and `video.snapshot.encodings` is `encoding=png encoding=jpeg` when it has a camera; the rest are null, in step with those APIs being missing | `system.props:5-25`, `shell/MicroLoader.java:227-234` | read handler; self-test "file.version", "property.snapshots" |
| Unknown keys | done | null | falls through to Android's `System.getProperty`, so JVM keys answer (`shell/MidletSystem.java:23-32`) | read handler |
| `device.model` | done | `6233`; extra | none | read handler |

### 4.8 Storage, vibration, network, other

| Item | Status | Here | Upstream | How checked |
|---|---|---|---|---|
| RMS storage | done | all stores of a game as one block: `jm_save` out, `jm_open` argument `save` in, `jm_state 4` says when it changed. Web: IndexedDB table `saves`, written at most every 1.5 s; Mac: a file; CLI: `--save FILE` | one header file and one file per record (`rms/impl/AndroidRecordStoreManager.java:233-266`) | read handler; unit test "stores survive a round trip" |
| Reading upstream's `.rsh`/`.rsr` save files | missing | no importer | `rms/impl/RecordStoreImpl.java:110-139` | read handler |
| Vibration | partial | `jm_state 2` gives the pending milliseconds. Web: controller rumble and `navigator.vibrate` on touch screens, with a `rumble` switch (`web/src/emulator/workers/player-worker.ts`, `web/src/emulator/player/gamepads.ts`, `web/src/player/game/game-view.ts`). `native/mac.m` never asks | phone or gamepad vibrator, global switch (`javax/microedition/util/VibrationController.java:30-54`) | read handler |
| Backlight and lights | done | every lights call does nothing | same | read api |
| Network access | partial | through the host, in the native build: `native/ports.m` does HTTP with `NSURLSession` and sockets with Network.framework. None in the browser (see 2.6 and `docs/ports.md`) | Android sockets and `HttpURLConnection` | read handler; `tests/games/Probe.java` in the macOS player against servers on 127.0.0.1 |
| Game file system (`fs/c`, `e:/`) | done | the host keeps a folder per drive: the browser's private file system under `files/NAME/c/` (`web/src/emulator/workers/game-files.ts`), `~/Library/Application Support/Bloody Jasm/files/GAME/c/` on the Mac. Siemens `File` still uses record stores | `config/Config.java:124-134` | read handler; `tests/games/Probe.java` "files.*" in both |
| Uncaught exception in `startApp` | partial | logged as "uncaught …"; the UI thread goes on and no fault is raised (`jm_text 0` is set only for a missing main class and machine faults), so the host sees a running game with whatever was drawn so far | process crashes into a report dialog (`shell/MidletThread.java:142-151`) | read handler |
| Log | done | `jm_text 1` hands the text printed by the game and the core's own messages to the host | logcat, "save log" menu | read handler |
| Determinism check between builds | done | `tools/emulator/compare_builds.py`, `tools/emulator/compare-builds.ts` | none | read handler (not run) |

## 5. Licences

Upstream as a whole is Apache-2.0 ("Copyright 2017-2026 Nikita Shakarun", `LICENSE` in the upstream
repository). This port is a rewrite in Blood: no upstream source file is included. What it follows,
component by component:

| Upstream component | Its licence (as stated upstream) | What this port did | Here |
|---|---|---|---|
| J2ME-Loader's own code: LCDUI, RMS, MMAPI state machine, vendor wrappers, shell behaviour | Apache-2.0 | behaviour ported; credited in `NOTICE` | `core/nat_*.blood`, `core/display.blood`, `core/screen.blood` |
| MicroEmulator (`org/microemu`): `Connector`, `resource:` and `sms:` connections, `PushRegistry` | LGPL 2.1 or later, or Apache-2.0 (dual), on 22 of 33 files; Apache-2.0 on the rest | behaviour of `resource:` and `sms:` reproduced; the other connection classes not ported | `core/nat_net.blood` |
| Nokia M3G core (`cpp/m3g`, `javax/microedition/m3g`) | Eclipse Public License 1.0 | **not ported**; replaced by an own renderer and loader | `core/nat_m3g*.blood`, `core/raster.blood`, `core/m3d.blood` |
| Nokia tone-to-MIDI converter (`javax/microedition/media/tone`) | Eclipse Public License 1.0 | **not ported**; own tone-sequence parser | `core/midi.blood` |
| Sonivox EAS (`cpp/sonivox`) and its wavetable | Apache-2.0, Sonic Network Inc. | **not ported**; own synth without samples | `core/synth.blood` |
| TinySoundFont | MIT (named in upstream's `licenses.html`; the submodule is empty in the checkout read) | not ported | none |
| micro3d by Yury Kharchenko (`ru/woesss/j2me/micro3d`, `com/mascotcapsule/micro3d/v3`, the `j3d` wrappers, shaders) | Apache-2.0; the file headers read say 2020 to 2023; the small native helper has no licence header | followed closely and rewritten in Blood: fixed-point maths, the three loaders, the scene and queue model and the command list; the OpenGL ES shaders are replaced by a software rasteriser. Credited in `NOTICE` and in the head comment of each file. The iDEN package is not ported | `core/micro.blood`, `core/nat_micro.blood`, `core/nat_micro_draw.blood`, `core/api/micro3d.api`, additions to `core/raster.blood` |
| `ru/woesss/j2me/mmapi` (synth player, `MIDIControlImpl`), `com/mexa/opgl` | Apache-2.0, Yury Kharchenko | `MIDIControl` behaviour partly reproduced; `opgl` not ported | `core/nat_media.blood` |
| MMF converter (`MMFConverter.java`) | Apache-2.0, "Copyright 2021 ohayoyogi" | not ported | none |
| Nokia M3D (`com/nokia/mid/m3d`) | Apache-2.0 (David Richardson, Yury Kharchenko) | not ported | none |
| Bluetooth and OBEX API | Apache-2.0 (cerg2010cerg2010; Motorola javadoc) | not ported | none |
| dx and dexlib | Apache-2.0, Android Open Source Project | not needed; class files are translated directly | `core/translate.blood` |
| `assets/Roboto-Regular.ttf` | not stated in the upstream repository | not taken from upstream | see below |

Third-party material in this tree that does not come from upstream (from `NOTICE`):

| Material | Licence | Here |
|---|---|---|
| Roboto glyph outlines, converted by `tools/emulator/generate_font.py` | SIL Open Font License 1.1 | `core/gen_font.blood` |
| Bricolage Grotesque, DM Sans and IBM Plex Mono web fonts | SIL Open Font License 1.1 | `web/src/fonts/` |
| Upscalers ScaleFX, xBR, Super-xBR, OmniScale, ArtCNN | MIT, texts in `web/public/licenses.txt` | `web/src/emulator/picture/upscalers.ts`, `web/src/emulator/picture/artcnn.ts` |

`NOTICE` at this commit names J2ME-Loader as the project ported ("Copyright the J2ME-Loader
contributors, licensed under the Apache License 2.0") and then lists four things the tree also
contains. The first is new: "Mascot Capsule Micro3D after J2ME-Loader's micro3d, Copyright 2020-2023
Yury Kharchenko, Apache License 2.0", with the five files it touches. The other three are the rows
of the table above. One thing is still owed: the tree has no copy of the Apache License text (the
root holds `NOTICE` and no `LICENSE` file), and which licence the project itself carries is the
owner's to decide.

## 6. Open points

Besides the rows marked **unknown** (text constraints in 2.3, M3G pictures in 2.9, Micro3D pictures
in 2.15), these statements
rest on thin reading:

| Point | What would settle it |
|---|---|
| M3G class rows marked "read api" (2.9) | only handler names, file comments and the bind, properties and file-framing code were read; the rest needs reading or tests |
| ADPCM kinds other than IMA and Microsoft in WAV files | read the format switch in `core/audio.blood` against a list of `wFormatTag` values, or test files |
| A periodic `TimerTask` that throws is run again (2.1) | read from `Vm.pump` only; a self-test check with a throwing task would settle it |
| `Graphics.copyArea` source position: translated here, untranslated upstream (2.3) | read on both sides, not run; decide which to follow, then add a self-test check |
| Micro3D rows (2.15) | the format code of the MBAC and MTRA loaders and the two drawing passes were read in outline only; command lists, `renderFigure` with `flush`, toon shading, sphere maps, primitives in a game, and the Motorola and JBlend packages have no run behind them. A test MIDlet that draws each, compared with J2ME-Loader's picture, would settle them |
| `vm.micro.old` is one flag for the whole run (2.15) | a game that names both a `j3d` package and `com.mascotcapsule.micro3d.v3` gets the older rounding in both; no corpus game does (corpus count: the one Vodafone game does not name the v3 package), not run |
