# What a game asks of its host

A phone gave its games a network, files, a camera and Bluetooth. The emulator core has none of
these: it is plain computation over the game's memory. When a game uses one of them the core
writes down an ask, and the program around the core (the host: the web player, the macOS player,
a phone app) carries it out with whatever its platform has and hands back an answer.

This page is for someone writing or changing a host. The definitions it describes are in
`core/port.blood`; the three hosts that exist are `cli/host.blood` (a pretend one for tests),
`web/src/emulator/workers/player-worker.ts` with `workers/game-files.ts` and `player/camera.ts`, and `native/ports.m`.

## The four calls

The core calls nothing. A host reaches it through four of the functions in `wasm/abi.blood`:

| Call | What it does |
|---|---|
| `jm_set(game, 3, bits)` | Says what the host can do: 1 HTTP, 2 sockets, 4 files, 8 a camera, 16 Bluetooth, 32 the phone's own screens. Call it after `jm_open`, and again after bringing a machine back from a snapshot. Until then the game is told that the phone has none of them. |
| `jm_state(game, 9)` | How many asks wait to be fetched. |
| `jm_ask(game, out, room)` | Copies the next ask into `out` and answers its length, 0 when there is none. An ask longer than `room` is not handed over; call again with that much room. |
| `jm_answer(game, id, status, data, length)` | Answers the ask with that id, at once or minutes later. |

`jm_state(game, 10)` gives the bits this build of the core has code for (see "What each build
carries"). `jm_set` drops the others, so a host may always offer everything it has.

A host fetches asks after each `jm_advance`. The thread of the game that asked sleeps until the
answer comes; the rest of the game goes on. `jm_advance` answers how long the game can wait, and
a game with every thread asleep on its host waits until the host calls `jm_answer`.

## An ask

Five little-endian 32-bit words, then a name, then data to the end:

| Bytes | Holds |
|---|---|
| 0 to 3 | the id; 0 for an ask that wants no answer |
| 4 to 7 | what is asked, a number from the tables below |
| 8 to 11 | `a` |
| 12 to 15 | `b` |
| 16 to 19 | the length of the name in bytes |
| then | the name (UTF-8), then the data |

An answer is a status and bytes. A status of 0 or more means it worked, and some asks give it a
meaning of their own. Below zero: -1 failed (the bytes may hold a message for the game's
`IOException`), -2 there is no such thing, -3 the player refused. A camera refused reaches the
game as a `SecurityException`; elsewhere -3 fails as -1 does.

An ask with id 0 must not be answered. A host that does not know an ask answers -1.

## HTTP (bit 1)

| Number | Ask | Name | Data | Answer |
|---|---|---|---|---|
| 1 | HTTP | the method, a space, the address: `GET http://host/file` | the request's header lines, an empty line, the body | the status is the HTTP status code; the bytes are a line with the reason (`OK`), the response's header lines, an empty line, the body |

The host must not follow redirects. Games read the `Location` header and open the next address
themselves, and some count on seeing the 302.

## Connections (bit 2, and Bluetooth links under bit 16)

| Number | Ask | `a` | `b` | Name or data | Answer |
|---|---|---|---|---|---|
| 10 | OPEN | | | name: the whole address, `socket://host:80`, `ssl://host:443`, or `socket://:80` to listen (`socket://:` or port 0 for any free port) | a handle above zero as the status; four lines: the far address, the far port, the near address, the near port |
| 11 | READ | handle | the most bytes wanted | | the bytes that came, their count as the status; 0 when the other side has closed |
| 12 | WRITE | handle | | data: the bytes to send | none (id 0) |
| 13 | CLOSE | handle | | | none (id 0) |
| 14 | ACCEPT | a listening handle | | | as OPEN, once someone calls |

READ is answered when bytes have come, not before. The core asks for one READ at a time on a
handle and keeps what it got until the game reads it. CLOSE must still send what WRITE gave it
before: games write a last message and close at once.

Datagrams (`datagram:`) are not part of this yet. The core refuses them.

## Files (bit 4)

The name is the file as the game names it after `file://host/`, for example `c:/saves/one.dat`.
The host decides where a drive is. Both hosts that have files keep one folder per drive.

| Number | Ask | `a`, `b` | Answer |
|---|---|---|---|
| 20 | STAT | | bits as the status: 1 it exists, 2 a folder, 4 readable, 8 writable, 16 hidden; the bytes are its size and the time it was last changed (milliseconds since 1970), 64 bits each |
| 21 | LOAD | | the contents |
| 22 | SAVE | `a` the byte to write at; `b` 1 ends the file after the data | status 0 |
| 23 | MAKE | `a` 1 for a folder | status 0; -1 when it is there already |
| 24 | DROP | | status 0; -1 for a folder that holds something |
| 25 | LIST | `a` 1 includes hidden ones | the names in the folder, one a line, folders with a slash at the end |
| 26 | MOVE | data: the new name | status 0 |
| 27 | CUT | `a` the length to cut the file to | status 0 |
| 28 | ROOM | `a` 0 free bytes on the drive, 1 its size, 2 the files in the folder, 3 with the folders under it | a 64-bit count |
| 29 | MODE | `a` 0 readable, 1 writable, 2 hidden; `b` the new value | none (id 0). The web and macOS hosts do nothing with it: neither has such flags to set |

A name with nothing after the drive (`c:/`) is the drive itself. `FileSystemRegistry.listRoots`
is not an ask: with files offered the core lists `c:/` and `e:/`, the two drives J2ME-Loader
has, so a host must take both.

## The camera (bit 8)

| Number | Ask | `a`, `b` | Name | Answer |
|---|---|---|---|---|
| 30 | ON | | what the game opened, such as `capture://video` | the camera's width and height, two 32-bit words; -3 when the player says no |
| 31 | SEE | width and height wanted | | that many pixels of four bytes, blue first as `jm_pixels` gives the screen, cropped (not squeezed) to that shape |
| 32 | SHOT | | what the game wants, such as `encoding=jpeg&width=640&height=480`; PNG when it names no encoding | the picture as a PNG or JPEG file |
| 33 | OFF | | | none (id 0) |

The core sends the next SEE when the last was answered, so a host paces the viewfinder by
answering only when the camera has a new picture. The core draws the viewfinder itself, over the
game's screen or in a form item, so the host shows nothing of its own.

After a snapshot is brought back the game believes its camera is on and the host's is not. A host
that gets SEE or SHOT with its camera off turns it on then.

The system property `supports.video.capture` is `true` when the host said bit 8 and `false`
otherwise, and `video.snapshot.encodings` is set only then. A host should say bit 8 only when the
machine has a camera.

## Bluetooth (bit 16)

Bluetooth links are connections: OPEN, READ, WRITE, CLOSE and ACCEPT as above, with the address
the game gave (`btspp://0123456789AB:3;authenticate=false`, `btl2cap://...`, or
`btspp://localhost:UUID;name=...` to offer a service). For these the first line of the answer to
OPEN and ACCEPT is the far device's address as twelve hex digits, and the fourth is the channel or
PSM the service was given. On `btl2cap:` each READ answers one packet and each WRITE sends one.

| Number | Ask | `a` | Name or data | Answer |
|---|---|---|---|---|
| 40 | SELF | | | two lines: this device's address and its name; -3 when the player will not have Bluetooth used |
| 41 | SHOW | 0 to hide, else the access code (`0x9E8B33` general) | | status 0 |
| 42 | FIND | the access code | | once the search is over, a line for each device: address, class of device as a number, name, with tabs between |
| 43 | NAME | | name: a device's address | its name |
| 44 | SERVICES | | name: the device's address, or empty for any device nearby; data: the UUIDs wanted, 32 hex digits a line, an empty line, then the attribute numbers wanted, one a line | for each service a 32-bit length and the address to OPEN, without options (`btl2cap://0123456789AB:1001`), then a 32-bit length and its record as SDP writes an attribute list; -2 when the device cannot be reached |
| 45 | RECORD | a listening handle | data: the service's record, in that form | none (id 0) |
| 46 | STOP | the id of a FIND or SERVICES | | none (id 0); the search it stops needs no answer any more |

RECORD comes once when a service starts and again whenever the game changes its record.

## The phone's own screens (bit 32)

Forms, lists, alerts, text entry and command menus are not drawn by the game: the phone did that.
The core does it as well, into the game's picture, and handles their keys and touches. A host with
a user interface of its own can take them over by saying bit 32. The state stays in the game either
way, so a host may set or clear the bit at any time, and keys sent with `jm_key` go on working
while the host shows the screen.

| Call | What it does |
|---|---|
| `jm_state(game, 11)` | 0 while there is nothing for the host to show, else a number that changes when the screen may have. Ask after each `jm_advance`; it costs a fraction of a microsecond. |
| `jm_screen(game, out, room)` | The screen as JSON. |
| `jm_image(game, id, out, room)` | The pixels of an image the JSON names, blue first, with alpha. A game may draw on an image that is on the screen, so compare when the number has changed. |
| `jm_act(game, id, what, item, value, data, length)` | What the player did. `id` is the one in the JSON; with that of a screen that has gone the call does nothing. |

The answer is 0, and the core draws, while the game draws for itself, while a form holds a
`CustomItem` (which only the game can draw) and while the camera's viewfinder is on. A host needs no
code for these cases.

    {"id": 3, "kind": "form", "title": "High score", "ticker": "...", "focus": 1,
     "commands": ["Save", "Help", "Back"], "back": 1,
     "items": [{"kind": "field", "label": "Name", "text": "", "max": 12, "rule": 0}, ...]}

`kind` is `form`, `list` (one `choice` item), `text` (one `field` item), `alert` (with `text`,
`image` and perhaps a gauge) or `canvas` (only a menu, over the game's picture). With `back` the
last command belongs to the right soft key; the others are the left one's, behind a menu when there
is more than one. `menu` is there while that menu is open and is the row in focus. Fields with
nothing in them are left out.

| Item | Fields besides `label`, `commands` and `place` (1 left, 2 right, 3 centre) |
|---|---|
| `text` | `text` |
| `image` | `image`: id, width, height |
| `field` | `text`, `max` characters, `rule` as `TextField`'s constraints (2 numbers only, 65536 a password, 131072 not to be changed) |
| `choice` | `type` (1 one of them, 2 any of them, 3 a menu, 4 a pop-up), `row` in focus, `rows` with `on`, `text`, `image` |
| `gauge` | `value`, `max` (below 1: nobody knows how long), `live` 1 when the player sets it |
| `date` | `mode` (1 date, 2 time, 3 both), `time` in milliseconds since 1970 if set |
| `space` | `height` in pixels of the game's screen |

| `what` | The player | `item`, `value`, `data` |
|---|---|---|
| 0 | moved to an item | item |
| 1 | chose a command | `value` in the item's `commands`, or in the screen's with item -1 |
| 2 | wrote | item; the whole text as UTF-8. The core cuts it to what the field takes |
| 3, 4 | switched a row on, off | item, row |
| 5 | set a gauge | item, value |
| 6 | set a date | item, milliseconds since 1970 |
| 7 | closed the menu, or an alert without commands | |

A host that does not say bit 32 needs only `jm_key` and `jm_pointer`. Where text goes in, digits
sent as keys give letters as on a phone (2 pressed twice is `b`, `#` changes between small letters,
capitals and digits, holding a key gives its digit, left rubs out); a character from a real keyboard
is sent with `down` 2 instead.

## What each build carries

Code for a capability that a platform can never use is left out of the build for that platform.
`BUILT` in `core/port.blood` is a constant that depends on the target, and everything behind a
missing bit is dropped by the compiler: the natives and the classes that only the core uses.

| | HTTP | Sockets | Files | Camera | Bluetooth | Screens |
|---|---|---|---|---|---|---|
| WebAssembly (`sh tools/emulator/build-wasm.sh`) | no | no | yes | yes | no | yes |
| Native library and command line | yes | yes | yes | yes | yes | yes |

Handing out the screens takes 15 KB of the browser build, 6 KB once compressed.

A browser page cannot open a socket or speak classic Bluetooth, so the first build leaves those
out. HTTP was decided by a test on 2026-12-23. 214 JAR files of the test corpus name
`HttpConnection`, and the addresses in their code and manifests name 170 servers. 3 of those are
private addresses and 68 names no longer resolve. 75 servers still answer, and 25 give a page
of their own at the address a game uses. None of them sends an `Access-Control-Allow-Origin`
header, which a browser demands before a page may read an answer from another site. With no
proxy in the plan, HTTP in the browser build would be code that can only fail.

### Sounds the core cannot decode

`jm_state(game, 7)` names a track whose file the core does not understand, and `jm_track` gives its
bytes. The host answers with `jm_track_fill`: channels, rate and 16-bit samples. With nothing to give,
answer no samples. The web player asks the browser, the macOS player AudioToolbox.

### What a game sees without a capability

The same thing whether the build lacks it or the host does not offer it, and in both cases what
a phone without that part did:

| Without | A game gets |
|---|---|
| HTTP, sockets | `IOException` ("No network") from `Connector.open`, as on a phone out of reach of its network |
| Files | `ConnectionNotFoundException` for `file:`; `FileSystemRegistry.listRoots` is empty; the version property is null |
| A camera | `MediaException` from `Manager.createPlayer("capture://video")`; `supports.video.capture` is `false` |
| Bluetooth | `BluetoothStateException` from `LocalDevice.getLocalDevice`, false from `isPowerOn`, `ConnectionNotFoundException` for `btspp:` and `btl2cap:`: a phone with Bluetooth switched off |

The public classes of `javax.bluetooth` are therefore in every build, as a mock: a game that
only asks whether there is Bluetooth has to find them. One game of the test corpus stopped on its
first screen with "class not found" in the browser build before this and plays now. The code
behind the classes, apart from `UUID`, is in the native build only. In `core/api/port.api` this
is the difference between `names bluetooth` (classes everywhere, code where built) and
`needs socket` (neither). The mock costs the browser build 9.4 KB, 2.3 KB once compressed.

`tests/emulator/class_library.py` checks the table three times: in the command-line build with a host that
offers nothing, and in the browser build. To change what a build carries, edit `BUILT` and
build again.

## The hosts

**Test host** (`cli/host.blood`, `--host BITS` on the command line). All five capabilities, with
nothing real behind them: a web server and sockets that echo, files in memory, a camera that
shows stripes, one other Bluetooth phone that offers whatever the game offers. `tests/emulator/class_library.py`
plays `tests/games/Checks.java` with every bit and with none, and with none in the browser build.

**Web player** (`web/src/emulator/`). Files are kept in the browser's private file system (OPFS) under
`files/NAME/DRIVE/`, written from the worker; `NAME` is the `filesFolder` option of `Player`, so games
may share a folder or each have their own. The camera is `getUserMedia`, opened in the page when
the game first asks, which is when the browser asks its user; the camera facing away from the
player is preferred. Bit 8 is said only when `enumerateDevices` lists a camera. A photo without a
size in its ask is at most 640 by 480.
`node tests/browser/host-requests.ts PROBE.jar` runs `tests/games/Probe.java` in headless Chrome against these two,
with Chrome's test pattern for a camera.

The phone's own screens are shown by `phone-screens.ts` and `phone-screens.css` when `Player` is opened with
`showsPhoneScreens: true`; `python3 tests/emulator/class_library.py --screens OUT.jar && node tests/emulator/phone-screens.ts OUT.jar`
plays every kind of them through the interface and, drawn by the core, with keys and a finger.

**macOS player** (`native/ports.m`). It leaves the phone's own screens to the core. HTTP through `NSURLSession`, sockets and listening sockets
through Network.framework, files under `~/Library/Application Support/Bloody Jasm/files/GAME/`,
the camera through AVFoundation. The program carries an `Info.plist` so that games reach plain
`http:` servers and the camera prompt has a reason to show. The camera code has been compiled and
not yet run on a machine. Bluetooth is not plugged in: macOS offers classic Bluetooth through
IOBluetooth, and its side of asks 40 to 46 remains to be written.

## Adding a host

1. After `jm_open`, call `jm_set(game, 3, bits)` with what the platform has.
2. After each `jm_advance`, while `jm_state(game, 9)` is not 0, fetch an ask with `jm_ask` and
   start on it. Do not block: answer from a callback, a promise or a later frame.
3. Close every handle and turn the camera off when the game is closed.
4. Build `tests/games/Probe.java` (`python3 tests/emulator/class_library.py --probe OUT.jar`) and play it in the new
   host with a JAD that sets `probe.files`, `probe.camera`, `probe.http` (an address) or
   `probe.socket` (`host:port`). It prints `ok NAME` or `FAIL NAME` for each check.
