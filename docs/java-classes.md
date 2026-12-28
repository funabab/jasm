# The Java classes

What a maintainer of `core/nat_*.blood` has to know: the rules natives follow, and where games depend on a detail. [parity.md](parity.md) lists every class with its state and its differences from J2ME-Loader; nothing of that is repeated here. How the classes are declared is in [emulator.md](emulator.md#the-table-of-built-in-classes).

## Rules every native follows

- A native gets the address `a` of its first argument and writes its result to the same place. A String constructor has an empty receiver slot first: its arguments begin one word later, and it writes the new string into the receiver slot.
- No collection happens while a native runs, not even inside `Vm.call`. After it, an object lives only if a field, a static, a stack or `vm.pins` holds it; an address in a Blood variable or struct does not count.
- A native that waits for the host or for data puts its thread to sleep and is run again from the start (`vm.native_runs_again`). So `ready_or_sleep` and `link_wait_for` have to be asked before anything is taken from the stream, and `file_ask` and `http_send_and_wait` tell the caller to return at once.
- Fields are read by address: `vm.u(o + jasm.at.SPRITE_FRAME_WIDTH)`. The names come from `core/api/*.api` ([The table of built-in classes](emulator.md#the-table-of-built-in-classes)). The first field of an object is at 8 (`HDR`).
- Numbers that are not references may stand in a Vector only if they are odd, since the collector skips odd words. The notes of Siemens melodies do that (`melody_note_word`).

## Threads, clock and system

In `core/nat_lang.blood`.

- Identity hash codes are addresses, scrambled, because games use them as random numbers.
- `notify` works without holding the monitor. Phones allowed it, and some games never take it.
- A thread that has ended can be started again, as on a phone. Starting one that is running does nothing and does not throw: some games do it where two threads load.
- The clock moves only between time slices. A thread that keeps asking for the time without sleeping would wait for ever, so `count_busy_wait` counts the signs and puts it to sleep.
- `Runtime` describes a roomy phone and not the real heap, because games choose the size of their caches by it.
- `microedition.locale` is answered in the form the asking class has among its constants (`en`, `en-US` or `en_US`, `locale_the_caller_knows`). Many games have no text at all for a form they do not know.
- `microedition.platform` names a Siemens SL45i or a Nokia 7210 to a class that mentions one of them (`caller_mentions`), unless the host has set the property. Those games refuse to run on anything else.
- With Siemens keys `String.toUpperCase` leaves umlauts as they are. Games made for these phones look up their letters that way.

## Collections

In `core/nat_util.blood`.

- `Hashtable` has the buckets, growth and order of CLDC. Games depend on the order in which keys come back.
- `Vector.trimToSize` has to change `capacity`: games make arrays of that size afterwards.
- An enumeration of a Vector sees elements added while it runs.

## Pictures and screens

In `core/nat_lcdui.blood`, `core/nat_screen.blood` and `core/nat_game.blood`.

- A Graphics that a game kept from an earlier `paint` still draws on the screen (`vm.ui.undelivered_drawing`). A `paint` that drew nothing itself is not shown when the game had flushed a buffer of its own.
- `setFullScreenMode` posts `sizeChanged` although the size stays the same. Games wait for it before they lay out their screen.
- Decoding a picture lets a thread that was just started run first. On phones it took tens of milliseconds, and some games count on the other thread having begun.
- `Display.numColors` can be set by the host with the property `jasm.colors`, for games that run only with one certain number.
- In the rows of a list, `picked` holds the string itself for a picked row and null for the others.
- `count_large_draw` writes down large drawings while the host has set `jm_set` 6, six numbers for each: what it is (1 clip, 2 box, 3 picture, 4 buffer, 5 pixels, 6 frame), width, height, where it lies (0 corner, 1 middle), whether its target is as large as the screen, how often. The finder of screen sizes reads them.

## Network and files

In `core/nat_net.blood`, `core/nat_http.blood`, `core/nat_link.blood` and `core/nat_file.blood`.

- `RES_SIEMENS` marks a stream from Siemens' `resource:NAME`, without slashes, which answers 0 and not -1 at its end.
- A GET with a body goes out as POST, as on phones and in J2ME-Loader.
- A file is read whole when its stream is opened, and written when the stream is flushed or closed. `.` and `..` inside a path are refused, since they could lead out of the drive (`has_dot_parts`).

The fields of these classes hold:

- `http:`: `asked` the headers of the request, `reply` the reason and the headers of the answer, a line each. `state` is 1 once the answer is there; 2 is added when it is closed.
- `file:`: `host` is what stands between `file://` and the next slash, `root` the drive with its slash (`c:/`), `path` the folders under it, `name` the last part. `shut` is 1 once the connection is closed, `out` is the stream that writes to it, `at` where in the file the next byte belongs.
- `socket:`: `info` has the far address, far port, near address and near port, a line each. The five options follow one another in the order of their numbers.

## Sound and camera

In `core/nat_media.blood` and `core/nat_cam.blood`.

- Player states are the numbers of JSR-135: 100 unrealized, 200 realized, 300 prefetched, 400 started, 0 closed. Controls of a closed player stay valid but do nothing.
- When the host has no picture of the camera yet, it is asked again after 500 ms (`cam_request_picture`).
- For `capture://video` the player is its own `VideoControl`. `type` is what was opened, `shows` the `Canvas` the picture goes over or the `ImageItem` it goes into, `sw` and `sh` the size of the camera.

## Bluetooth

In `core/nat_blue.blood`.

- A UUID is kept as 32 hex digits in capitals and prints without zeros in front, as on a phone. Integers too wide for a `long` are byte arrays, as JSR-82 has them.
- The `value` of a `DataElement` is a `String`, a `UUID`, a byte array, or a `Vector` of elements for its two lists.
- A `ServiceRecord` has in `attrs` an id, its value, the next id and so on, in `head` the address to open without its options, and in `owner` the listener of a service this phone offers.
- A serial service carries the UUID 0x1101 and an RFCOMM channel in its record; a packet service names L2CAP only.
- Everything about a service came with the search, so `populateRecord` asks the host for nothing.
- `serviceSearchCompleted` gets 1 done, 4 nothing found, 6 device out of reach, 3 error.

## Classes of single makers

In `core/nat_vendor.blood`.

- Note C0 of Siemens' `MelodyComposer` is the C below middle C on real phones. Notes 58 and 59 are rests.
- In a Siemens `TiledBackground` tile 0 is transparent, 1 white, 2 black, and the game's own tiles start at 3. In pictures of two bits per pixel 0 is transparent, 1 white, 2 and 3 black. A mask cuts out what is white in it.
- Siemens' `File` keeps each file as a record store with one record.

## M3G

In `core/nat_m3g.blood`, `core/nat_m3g_draw.blood` and `core/nat_m3g_load.blood`. All state of `javax.microedition.m3g` and of Micro3D is in the fields of the objects, so the collector, `duplicate()` and the drawing see plain objects.

- A matrix is a `float[16]`; null stands for the identity.
- Image texels are ARGB words, whatever format the image was made with.
- Within a layer opaque things are drawn before blended ones, and things that are equal keep the order of the scene.
- Rotations of several tracks are added with the nearer of the two signs of a quaternion, since both signs mean the same rotation.
- In a `.m3g` file object 1 is the header. User parameters become a `Hashtable` from Integer to `byte[]`.
- `Group.pick` with a camera measures from the near plane to the far one, so a distance of 1 is the far plane.
- Copying a `SkinnedMesh` copies its skeleton, and the bones have to be moved to the copy.

## Micro3D

In `core/nat_micro.blood` and `core/nat_micro_draw.blood`. The figure format and the arithmetic are in [emulator.md](emulator.md#micro3d-figures). The corners, bones and triangles of a figure are guest arrays that `core/nat_micro.blood` fills.

- Commands of a list: 0x80 end, 0x81 skip, 0x82 flush, 0x83 attributes, 0x84 clip, 0x85 center, 0x86 texture, 0x87 matrix, 0x90 to 0x93 projection, 0xA0 ambient light, 0xA1 light direction, 0xAF toon shading. Bits of `attrs`: 1 lighting, 2 sphere map, 4 toon shading, 8 blending.
- Projections: 0x90 parallel by scale, 0x91 parallel by size, 0x92 perspective by angle, 0x93 perspective by size. Numbers that J2ME-Loader refuses leave the old projection in place.
- 0xA0 and 0xA1 keep the place of the numbers in the list and not the numbers. That is a mistake of J2ME-Loader, kept so that pictures match.
- A clip command that does not overlap the old clip leaves it as it was, as Android's rectangles do.
- Blending figures are drawn after all others, tested against depth but not written to it. What was queued and never flushed is lost when the Graphics is released.
- What a game draws in 2D after a flush stays above later flushes: a pixel that differs from the picture of the last flush gets the depth -1.
- A figure without textures draws none of its textured polygons. A polygon that names a texture the figure was not given is black.
