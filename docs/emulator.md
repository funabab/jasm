# The emulator

How the core works inside. It is written in Blood: `core/` is the emulator, `wasm/abi.blood` the functions a host calls. The core performs no input or output of its own and runs in a browser, on a desktop and on a phone from the same source.

Elsewhere: [ports.md](ports.md) says what the core asks of its host, [translator.md](translator.md) how the browser turns hot code into WebAssembly, [java-classes.md](java-classes.md) what the Java classes do, [development.md](development.md) how to build, compare and release.

What a game goes through: `core/zip.blood` reads the JAR, `core/vm.blood` and `core/class.blood` find and read its classes, `core/translate.blood` makes register code of a method when it first runs, `core/exec.blood` interprets it, `core/sched.blood` shares the time among threads, `core/heap.blood` keeps the objects, and `core/display.blood` handles screen, keys and events.

## Guest memory

Everything a Java program can touch lies in one block of 64 MB (`mem.SIZE`, 0x4000000). Saving a moment of a game copies this block. An address is masked before it is used, and the helpers of `core/mem.blood` ask first whether the memory has exactly this size. From both the compiler knows that every address is in range and drops the bounds check, which makes the helpers small enough to be built into the interpreter at every setting. A memory of another size reads as 0 and is not written; only tests can make one, so they need `mem.SIZE` too.

| Address | What |
| --- | --- |
| 16 `R_PC` | the next instruction |
| 20 `R_FP` | the frame of the running method |
| 24 `R_A`, 28 `R_B` | what the interpreter says when it leaves, see [The interpreter](#the-interpreter) |
| 32 `R_LIMIT` | how far up the thread's stack may reach: its end less 8192 |
| 36 `R_CUR`, 40 `R_END` | the free run objects are carved from, always filled with zeros |
| 44 `R_TID` | the running thread, counted from 1 |
| 48 | 8 bytes that nothing uses |
| 56 `R_LEFT` | budget left when control goes to or comes from code the host translated |
| 60 `R_DEEP` | how far the stack may grow within one stretch of translated code. Only the host uses it |
| 0x1000 to 0x900000 | class records, method records, register code, statics |
| 0x900000 to 0xF00000 | 96 stacks of 64 KB each |
| 0xEFF000 to 0xF00000 | the interface-call cache, inside the last stack |
| 0xF00000 to 0x4000000 | the heap |

- Only the pages a game touches cost memory. Natively the system sees to that; for the browser see [Memory of a machine](translator.md#memory-of-a-machine).
- Masks: 0x3FFFFFF for bytes, 0x3FFFFFE for 16 bits, 0x3FFFFFC for 32 bits, 0x3FFFFF8 for the program counter.
- 64-bit values lie at multiples of 4 only and are read as two words. The last word of memory could not be read that way, so the heap ends 16 bytes early.
- `allocate_code` hands out the code area in steps of 8 bytes and never takes any back. When it is full the game ends with "out of code memory".
- `jm_set` 5 writes a mark into `R_LEFT`, by which a host finds where guest memory lies inside the module's memory.

## Objects, classes and methods in memory

- Object: word 0 is the address of its class record. Word 4 is the lock: the owner's thread number in bits 0 to 7, the depth from bit 8. Fields start at 8 (`HDR`).
- Array: the length at 8, the elements from 12 (`ARR`). A string has the layout of a `char` array, with its UTF-16 units inside, so its size never changes.
- A `Throwable` has its message at 8 and the text of its stack trace at 12. A `Class` object has the class number at 8.
- A reference is the address of an object, or 0.

| Class record | |
| --- | --- |
| 0 `C_INDEX` | number of the class |
| 4 `C_SIZE` | bytes of an object |
| 8 `C_FLAGS` | flags of the class file |
| 12 `C_STATE` | static initialiser: 0 not run, 1 running, 2 done (`INIT_UNTOUCHED`, `INIT_RUNNING`, `INIT_DONE`) |
| 16 `C_ELEM` | record of the element class |
| 20 `C_SHIFT` | shift from index to bytes, 0 to 3. 99 (`SHIFT_NOT_AN_ARRAY`) when it is no array, which is how arrays are told from other objects |
| 24 `C_DEPTH` | number of ancestors |
| 28 `C_CHAIN` | 12 words: the ancestor at each depth, for a subclass check in one step |
| 76 `C_VTABLE` | method records, one word each |

| Method record, 24 bytes | |
| --- | --- |
| 0 `M_CODE` | address of the register code, 0 until the method runs for the first time |
| 4 `M_LOCALS` | bytes of local variables |
| 8 `M_FRAME` | bytes of the whole frame |
| 12 `M_INDEX` | number of the method |
| 16 `M_HOT` | the host's place for its translation, 0 without one |
| 20 `M_SHAPE` | argument words, result words from bit 8, bit 16 when an exception in the method needs its variables: it catches, or it is synchronized |

- Classes deeper than 12 and interfaces take the slow way through `Vm.is_a`.
- Offsets in `Field.off` are bytes in the object, or the absolute address of a static.

## The frame

- A frame is `max_locals` words of variables, one more word for the lock when the method is synchronized, then the return address, the caller's frame, the operand stack and a few spare registers.
- With `L` bytes of variables (`M_LOCALS`) the return address is at `L`, the caller's frame at `L + 4`. The first stack slot is at `L + 12`. A caught exception is put there.
- The arguments of a call are the first variables of the called method: the caller's register `a` becomes the new frame. The result is written over the first arguments, so a stub needs room for whichever is wider.
- Callers always lie below what they call. `Vm.unwind` takes anything else for a damaged stack, which could go round for ever, and ends the game with "lost frame".
- A register number has 16 bits. A method that needs more than 65000 registers is treated as damaged.

## Register code

An instruction has 64 bits: the opcode in 16 bits, then three operands `a`, `b`, `c` of 16 bits, or `a` and a number of 32 bits (`imm`) in place of `b` and `c`. Operands name words of the frame unless the table says otherwise.

| Opcodes | Meaning |
| --- | --- |
| 1, 2, 3 `MOV MOV2 CONST` | a = b, one or two words; a = imm |
| 4 to 14 `ADD` to `USHR` | a = b op c, `int` |
| 15 to 20 `ADDI` to `USHRI` | a = b op c, where c is a signed number |
| 21 `NEG` | a = -b |
| 22 to 45 | the same for `long`, `float` and `double` |
| 46 to 60 `I2L` to `I2S` | conversions, in the order of class files (133 to 147) |
| 61 to 65 | compare `long`, `float`, `double`, with both answers for NaN |
| 66 to 71 `JEQ JNE JLT JGE JGT JLE` | go on c instructions after the next one when a op b |
| 72 to 77 | the same with b a signed number |
| 78, 79 `JMP JBACK` | go to address imm. `JBACK` also costs budget |
| 80 to 84 `LD8` to `LD64` | a = b[c] |
| 85 to 88 `ST8` to `ST64` | b[c] = a |
| 89 `STA` | the same for references. Checks the type of the element |
| 90 `LEN` | a = length of b |
| 91 to 94 `GET GET2 PUT PUT2` | field of b at byte c, to a or from a |
| 95 to 98 `GETS` to `PUTS2` | static at address imm |
| 99 `CALL` | method record imm, first argument at a |
| 100 `CALLN` | the same, after a check that the receiver is not null |
| 101 `CALLV` | place b of the vtable. c has the argument words and from bit 8 the result words |
| 102 `CALLI` | selector imm, through the interface-call cache |
| 103 to 105 `RET RET1 RET2` | result at a; c is the number of variable words |
| 106 `NATIVE` | native imm |
| 107, 108 `NEW NEWA` | a = object, or array with its length in a, of class record imm |
| 109 `MULTI` | b lengths from a on, class record in register c |
| 110 to 114 | `CAST INST THROW ENTER LEAVE` |
| 115 `TSWITCH` | table at imm: lowest key, count, default, targets |
| 116 `LSWITCH` | table at imm: count, default, sorted pairs of key and target |
| 117 `INIT` | runs the static initialiser of class number imm, then becomes `NOP` |
| 118 `BAD` | throws a link error. imm is the symbol of its text, a is 1 when it stands for a whole method |
| 119, 120 | `JSUB RSUB`, for old `finally` blocks |
| 121, 122 `EXIT THREAD_END` | end of a call from a native, end of a thread |
| 123 `HOT` | stands in front of code the host translated. imm is that code, a is 1 for a method and 0 for a loop |

- The conditions pair up as equal and not equal, less and not less, greater and not greater. The opposite of one is its number within the group with the lowest bit changed. `Translator.branch` relies on it.

## Translating Java bytecode

In `core/translate.blood`.

- A method is translated as a whole, the first time it runs.
- Every slot of the operand stack has a home register. Within a block a slot may stand for a local variable or a constant instead, so most loads, pushes and stores make no code. Every slot is back in its home before control can leave the block.
- Before a local variable changes, slots that stand for it are written home (`keep_old_value`). A copy made by `dup` may go on naming a variable or a constant, never the home of another slot.
- `Translator.redirectable` is the register the last instruction wrote through its `a`. A store right after it changes that `a` instead of adding a `MOV`. Anything that code can jump to has to clear it.
- A backward condition becomes the opposite short jump over a `JBACK`, so that every loop costs budget.
- `STACK_EFFECT` holds the change of the stack per opcode as letters, where `e` is none. `WORDS_TAKEN` holds the words an opcode takes off. Field access, calls and `multianewarray` are worked out in code.
- `find_stack_depths` checks the bytecode before anything is made of it: it must not leave the method, use variables or constants that do not exist, or take more than the stack holds. All later code relies on that. A method that fails becomes one `BAD` instruction, "damaged code in ...". Its synchronized flag is cleared, because it takes no lock and so none may be let go.
- A jump into the middle of the last instruction would leave the method, so a `BAD` stands after the end. Offsets that nothing reaches point to whatever comes next.
- Strings never change size, so the constructor of a string makes the object. `new String` pushes 0. `<init>` gives the object back in the receiver's slot, and the copy left by `dup`, or by `dup_x1` and `swap`, is updated there (`unconstructed`). Shrinking tools keep the `new` in a variable instead; that variable is updated too.
- Calls to a final class or a final method go straight to it (`CALLN`). `super.m()` finds the nearest method, also when the class was compiled against an older hierarchy.
- The class word of a `MULTI` sits just past the lengths, in stack slots that are free there.
- A `catch` of a class that does not exist is left out. The class number `NONE` in a catch means any exception.

## The interpreter

`run` in `core/exec.blood` touches guest memory and nothing else. For all other work it leaves with a reason, `Vm.run_current_thread` in `core/sched.blood` does the work, and it comes back.

A `mut` parameter that is a slice arrives as an address, so its place and length are read again after every write. Where a loop writes much, it takes a copy of the slice first: `let m = jasm.mem.local(mut memory)`. In the interpreter this removed all 294 bounds checks.

| Why the interpreter leaves | `R_A` | `R_B` |
| --- | --- | --- |
| `Budget` | 1 before a call, 0 at the head of a loop | |
| `Compile` | method record without code | |
| `Native` | number of the native | |
| `Alloc` | class record | length or 0. The instruction runs again |
| `Lookup` | class record of the receiver | selector |
| `Throw` | exception | |
| `Bounds` | index | |
| `Cast`, `ArrayStore`, `Instance` | object | wanted class record |
| `Enter` | object of the monitor | |
| `Hot` | address of the code | 1 at the start of a method |
| `Init` | class number | |
| `Multi` | address of the lengths | how many |

- The interface-call cache has 256 lines of 16 bytes: class record, selector, method record. The line is `((record >> 3) ^ (selector * 31)) & 255`. `Lookup` fills it.

## Making hot loops small and fast

The module is built for the smallest size (`--opt=z`). At that setting Blood takes `@inline(always)` as a wish only: a helper that is called from several places stays a call, which in a loop over pixels or samples cost up to half the speed. What works instead:

- A function that takes a closure and is marked `@inline` is always written out where it is used. `lay_row` and `blend_row` in `core/gfx.blood` are the loops that draw a row, and each source of pixels (a picture forwards, mirrored or turned, one colour, the mask of a letter, guest memory) hands them two closures, one for four pixels and one for a single pixel. A closure may be named only once in such a function.
- A helper called from one place only is built in there. `run_comb` of the reverb and `edge_reach` of the triangles are called in a loop for that reason, not several times in a row.
- `std.num.min`, `max` and `clamp` on `f32` go through a general comparison that knows NaN. `smaller` and `larger` in `core/raster.blood` are one comparison.
- `std.slice.fill` sets byte by byte, and the vector conversions between `f32x4` and `i32x4` go lane by lane. New object space is cleared with vector stores.
- An array in a function that runs for every row is cleared for every row.

The host's handle is made with `std.hot.box_new_shared`. Only for such a handle the standard library has a short way to borrow it, and a game borrows the machine for every built-in method it calls.

## Heap and collector

In `core/heap.blood`.

- The heap is a list of free runs. Objects are cut from the current run by moving `R_CUR`, which the interpreter and translated code do themselves. `next_chunk` opens the next run, 256 KB at most at a time and more for one big object. Leftovers under 64 bytes at the front are not searched again.
- A gap has the word 1 where an object has its class record, then its size.
- Objects never move. So stacks can be searched without knowing what is in them, and natives may hold plain addresses.
- Collection happens only between instructions, never while a native runs. `Vm.alloc`, which natives use, never collects. It answers 0 when memory is gone.
- Fields and statics hold references only. A word on a stack may be anything, so it counts only when an object starts there. For objects alive at the last collection the mark bits tell, one for 8 bytes. For newer ones the run they lie in is walked from its start, and only runs that hold such a word. The marks of the last collection must stay until all words have been looked up.
- What lies between two marked objects is free. The time of a collection goes with what is alive, not with what is dead.
- The next collection is due after as many bytes as are alive, but at least 4 MB and at most 12 MB; the first after 6 MB. The pixels of images lie outside the heap but count as well, or a game that makes many pictures would never collect.
- A collection also frees the pixels of images and the sound tracks whose Java object is gone.
- After an `Alloc` a due collection is put off to the next run. Collecting at once would take the new run away before the object is in it, and for ever when the object alone is over the limit.
- An object over 0x3000000 bytes (48 MB) is refused, and so is an array made by a native with more than 0x1000000 elements.
- The `OutOfMemoryError` is made at start-up, since there may be no room when it is needed.
- `pins` keeps an object alive that only a native knows, such as one whose constructor is running.
- The sort is written by hand. The one in the standard library is faster for long lists and 17 KB larger.

## Threads and time

In `core/sched.blood`.

- `jm_advance` runs threads for a budget of calls and loops. A thread gets 30000 (`QUANTUM`) before the next one runs. Leaving a turn costs 20 on top, so threads that only yield still use the budget up.
- A call that ran out of budget starts over and is paid for then.
- `Vm.add_unpaid_work` makes a native that did heavy work pay like as many calls. Decoding a picture takes a phone milliseconds. At the price of one call, a game that decodes in a loop would do thousands of them in a millisecond.
- A native that has to wait sets `yielding` and returns. With `native_runs_again` it runs again from its start when the thread wakes, and gets its first two argument words back from `native_args`. It must not have changed anything before that. `Vm.run_native_again` and `Vm.answer_or_sleep` in `core/port.blood` do this.
- `Vm.call` runs a Java method from a native to its end. No other thread runs meanwhile and nothing can sleep, so it is for short callbacks only. It stops at 40 calls inside each other, and at 64 parts of 0x1000000 budget. `Vm.push_call` runs a method once the native has returned, and drops its result.
- Static initialisers run one per visit, the superclass first. An initialiser returns to the instruction that asked for it, not past it, so that the rest of the chain follows; `unwind` allows for that. `INIT` becomes `NOP` when all are done.
- A thread's place is stored only after its turn, because `has_new_thread` compares it with the start of the thread.
- A thread that leaves `Object.wait` takes its monitor back at the depth it had.
- `serial` tells threads apart that used the same slot.
- `start_due_jobs` starts timers and events between turns. A timer runs one task at a time.
- A thread waits at most 1000 ms before the host is asked to come back (`Vm.ms_until_next_wake`).
- If a game ends with an exception before it showed anything, and nothing is left that could, the visitor is told the exception (`failed_before_showing`).
- Games that wait by reading the clock are slowed down: `Host.clock_reads` counts readings since the host last moved the clock.

## Finding classes and resources

In `core/vm.blood`.

- The emulator's `java` and `javax` classes win over copies in the JAR. For names that start with `com/` the JAR wins, as in J2ME-Loader: such copies are often cut down or extended, and the game was written against its own.
- A class counts as missing while it is being loaded, since a damaged one may name itself as its ancestor. Loading an ancestor may add classes, so the number of a class is taken afterwards.
- Siemens shipped two packages of MIDP 2.0 early: `com/siemens/mp/color_game` is read as `javax/microedition/lcdui/game`, `com/siemens/mp/media` as `javax/microedition/media`.
- Vodafone, Motorola and JBlend had Micro3D under their own names. They are read as `com/mascotcapsule/micro3d/v3`, but for their `Graphics3D`, which was an interface of `Graphics` and becomes `jasm/J3D`.
- Phones had no `StringBuilder`, but newer compilers ask for it. It is read as `StringBuffer`.
- Resources: a backslash is a slash, several slashes are one, one in front is dropped. A name is tried as given, then without regard to case (`Vm.resource`).
- A later `MIDlet-1` wins, so that of a JAD wins over that of the manifest. An attribute that starts with `@` is a system property, and comes before the emulator's own answer. A game's manifest cannot set one.
- Without a usable manifest the first class that is a MIDlet is started.

## The table of built-in classes

`python3 tools/emulator/generate_api.py` turns `core/api/*.api` into `core/gen_api.blood` and `core/gen_fields.blood`.

- `class NAME [SUPER [INTERFACES]]`, `abstractclass`, `interface NAME [PARENTS]` or `throwable NAME SUPER` starts a class. Its members follow, two spaces in. `#` starts a remark on lines that are not members.
- `[flags] name(arguments)result handler` is a method. The handler is `pub fn` in `core/nat_*.blood` with `(mut vm: jasm.Vm, a: u32)`; `a` is the address of the arguments, and the result goes there too.
- The handler `.` does nothing. Whatever the first argument was is then the result, so it fits only methods that answer nothing or their own first argument.
- `f [static] name type [= number]` is a field. Fields start at offset 8. The core reaches them as `jasm.at.CLASS_FIELD`, such as `jasm.at.VECTOR_ELEMENT_COUNT`: `generate_api.py` writes the address of every field that some file names, so a new one needs a run of it. `MC_` stands before the classes of Micro3D, `SIEMENS_` before those of Siemens. `get:x` and `set:x,y` are handlers that read or write fields without code of their own.
- `needs http` (`socket`, `file`, `camera`, `bluetooth`) puts what follows behind that capability, up to `needs -` or the end of the file. A build without it has neither the rows nor the handlers.
- `names bluetooth` keeps the rows in every build and leaves out the handlers, for classes a game must find even where the thing is absent.
- `!` after a handler means that it is called in every build. It has to refuse by itself (`vm.can`).
- `generate_api.py` stops when a handler has no definition.
- Classes in `CLASSES_NO_GAME_EXTENDS` cannot be extended by a game, so calls to them need no lookup. A class belongs there only when that is true on phones too.
- The rows are packed with raw deflate, which makes 118 KB into 24. The handlers are split into functions of 128 cases, so that none grows out of hand.
- From `setARGBColor` on, the methods of `Graphics` are Nokia's `DirectGraphics`. Both are the same object.

## The phone: screen, keys, events

In `core/display.blood`.

- A `Displayable` keeps in `CANVAS_FULL` whether it is full screen (`FULL_SCREEN`) and whether `sizeChanged` was sent (`SIZE_WAS_SENT`). A canvas learns its size once, when it first comes to the screen, as in J2ME-Loader.
- A game that slept within the last 500 ms paces itself and may show a picture every 16 ms. One that draws as fast as it can was held back by the phone, so it gets one every 33 ms (`Vm.pace_frame`). `jm_set` 0 sets another time.
- A key held down repeats after 400 ms, then every 100.
- Events are delivered on one thread of their own. `callSerially` waits for repaints asked for before it. An empty default method is not called, since a change of threads costs more than it does.
- Painting runs through a method put together from register code at start-up: begin, `Canvas.paint`, end, and a second end for when `paint` throws.
- Names of player events are interned, because games compare them with `==`.
- Text sizes are 13, 16 and 20 pixels on a screen 320 high. They grow with the smaller of height and 4/3 of the width, held between 160 and 1280.
- Putting the game aside hides the canvas and pauses the game; coming back starts it and shows the canvas, as on a phone that takes a call.

## The phone's own screens

In `core/screen.blood` and `core/face.blood`. How a host shows them itself: [ports.md](ports.md#the-phones-own-screens-bit-32).

- Lists, forms and alerts are drawn straight into the picture on show, not into the image of the canvas. What the game had drawn must be there when its canvas comes back.
- The state is always in the game's objects, also when a host shows the screens. So a host may start or stop doing it at any moment, and keys go on working.
- `Vm.face_now` answers 0 for a screen only the core can draw: one with a `CustomItem`, or with a camera's picture.
- A digit pressed again within a second gives the next letter of its key, and held gives the digit itself. `*` has the signs, `#` changes between Abc, abc, ABC and digits. In a number that may be below zero `*` is the minus sign.
- `Vm.date_to` gives the game a new `Date`, since it may still hold the old one.

## Whose key codes

Nokia, Siemens and Motorola sent different numbers for arrows, fire and soft keys. Hosts always send Nokia's. Which ones a game wants, `core/keys.blood` reads from its code: the numbers that `keyPressed`, `keyReleased` and up to two levels of methods they call compare something with.

- `TELLING` lists the numbers. Bits 0 and 1 are Nokia's soft keys (-6, -7), 2 to 5 the arrows of Siemens (-59 to -62), 6 its right soft key (-4), 7 and 8 two more that only Siemens sent (-12, -11), 9 and 10 Nokia's -2 and -3, 11 to 13 Motorola's -20 to -22, 14 to 16 the same without the sign, 17 is -5.
- Both of Nokia's soft keys settle it for Nokia, whatever else the game knows.
- A method that starts with `if (code < 0) return` was made for the Motorolas whose codes have no minus sign. They also win only when the game knows none of the negative codes (`NEGATIVE_OF_OTHERS`).
- A switch that counts up from 0, or has two or more numbers no key sends, is over the states of the game and does not count.

## Damaged files

Phones never minded damaged files, and many games have been repacked badly. The readers take what they can get.

- JAR (`core/zip.blood`): the central directory is trusted, checksums are not looked at, and without a directory the local headers are walked. Bytes put in front of the archive move all offsets. An entry may give its length after its data. A cut download keeps what came before the cut.
- `core/inflate.blood` unpacks JAR entries and PNG pictures. It takes the expected length for the first allocation only and gives up at `limit`, so a false length costs no memory.
- PNG: checksums are ignored, since games patch palettes in place. A cut file shows the rows it has. JPEG, GIF (first picture) and BMP are read in the same spirit.
- MIDI files that were cut keep what they have.
- Record stores: `Shelf.load` keeps the stores before the damage. The block is `JRM1`, a count, then for each store its name, next id, version, time in two words, a count and its records. This format holds visitors' saves and must stay readable.

## The screen a JAR was made for

- A manifest entry of Nokia, LG or another maker wins. Otherwise pictures and code vote for the 18 sizes in `SCREENS`. Their order is how common they were, and the first that has the most votes wins. The last three are never full screens of the common phones and count differently.
- Pictures are searched inside data files as well. Powers of two on both sides are mostly textures and do not count, but for 128 by 128.
- Code votes with a width and a height loaded one after the other, as for `fillRect(0, 0, 176, 208)`. 96 by 65 does not count there, since both are letters, and 128 by 128 only for MIDP 1.0, since 128 is also a colour and a texture's side.
- MIDP 1.0 had no full screen, so on a phone of 128 by 160 such a game drew on 128 by 128, and some refuse anything taller. When both fit, 128 by 128 is taken.
- A JAR over 300000 bytes is not for a small screen, whatever its textures look like.
- The site asks the running game first ([Which screen a game was made for](browser-host.md#which-screen-a-game-was-made-for)). `Jar.screen` in `core/zip.blood` is for a start without that. File names are never asked: they are often wrong.

## Drawing

In `core/gfx.blood` (2D), `core/raster.blood` (triangles) and `core/font.blood`.

- Callers hand over a slice of pixels, its width and a clip. The clip must lie inside the slice; nothing checks it again. Pixels are ARGB, not multiplied by alpha.
- A picture is copied in one of three ways (`Ink`): blended, only its opaque pixels, or all of it. Most are one of the last two, which is much quicker.
- `PieSlice` decides for each pixel of an arc by the side of two lines it lies on, and asks for the angle only near an edge. The result is that of `atan2` for every pixel.
- Fills go 16 pixels at a time, which a phone does nearly twice as fast as 4.
- Lines are pulled in to coordinates within 20000 first. Wild numbers would loop for ages.
- A filled polygon counts the upper end of each edge; the lowest row takes the lower end as well. An outline of a rounded rectangle is what the filled one loses when it shrinks by a pixel on each side.
- The nine values of a corner (`ATTRS`) are u, v, s, t in texels, red, green, blue, alpha from 0 to 255, and how much shows through the fog. They are exact every 16 pixels and go in straight lines between.
- The numbers of `Paint.blend`, `Paint.cull` and of texture functions and formats are those of JSR 184. 69 (half of each) and 70 (subtract) are added for Micro3D.
- `Paint.lit` is not 0 when the alpha of a corner is how much light falls there. With bit 30 there are two levels only: light under the threshold in bits 0 to 8 becomes the level in bits 17 to 24, any other the level in bits 9 to 16.
- Whether a triangle faces the viewer is the sign of the determinant of x, y and w, which also works for corners behind the eye.
- `limited` does what `std.num.clamp` does. That one is a call with a check of its own, too much for every pixel.
- Matrices are stored row by row and multiply column vectors, as in JSR 184. Quaternions are x, y, z, w.
- Glyphs (`tools/emulator/generate_font.py`): sorted by code point, each `u16 code, u16 advance, u16 length`, then a count of contours and for each a count of points and pairs of dx and dy as zigzag varints. The lowest bit of dx says whether the point is on the curve. One unit is 1/512 em. The font is Roboto at width 92 and weight 450. Bold is the same shape smeared sideways.

## Micro3D figures

In `core/micro.blood`. The commands and the drawing are in [java-classes.md](java-classes.md#micro3d).

- 4096 is one and also a full turn. `Math.round` of Java is copied exactly, since games compare results.
- A triangle has 8 words: flags, pattern, texture number or 0xRRGGBB, three corners, u0 v0 u1 v1 and u2 v2 as bytes. A bone has 14: its number of corners, its parent or -1, and a matrix of three rows of four. An action has 4: frames, where its bones start, where its pattern switches start, how many of those.
- Bit fields in files come lowest bit first. Pattern 0 is always shown, pattern i when bit i of the figure's mask is set.
- Triangles are sorted by blending, then texture, then whether they have two sides. Equal ones keep their order.
- In an action a frame is 65536. After the last key its value holds. What one track of bones leaves is where the next one starts, as in J2ME-Loader.
- The loaders say no where J2ME-Loader throws. `decode_texture` tells the two exceptions apart: 1 for a `RuntimeException`, 2 where it reads outside the file.
- `transform` rounds with 2048, and with 0 for `transPoint` of the older packages.

## Sound

- `core/audio.blood` mixes at 44100 Hz stereo. Track numbers start at 1. A format the core does not know waits for the host (`Mixer.next_foreign` names each once, `Mixer.fill` takes the samples). When it arrives after the game started it, it plays from its start, because most sounds are shorter than the wait.
- Nothing is computed while nothing can be heard. The room around the synthesiser dies away in 3 seconds (60 dB a second), and the slow average that is taken out has to come to rest first.
- After a pause of more than a quarter of a second the mixer does not catch up. When nobody takes the sound, the newest half second is kept. Peaks are bent, not cut.
- Seeking skips notes but not changes of instrument and volume.
- `core/synth.blood` computes every sound, so no sample bank is shipped. High notes get less modulation, or they would shriek. Channel 9 is the drums.
- `core/midi.blood` keeps tempo as microseconds times ticks, which loses nothing. Tone sequences and Nokia's ringing tones become the same list of messages. In a tone sequence a block is stored where it stands and played where `PLAY_BLOCK` names it.
- `core/smaf.blood` (Yamaha, `.mmf`) plays notes with General MIDI instruments of the same numbers; the file's own voices are not computed. Packed sequences (format 1) are not read. `format` 0 has four channels, the others sixteen. ADPCM has the low 4 bits first.

## AMR speech

In `core/amr.blood`.

- `mode` 0 to 7 is 4.75, 5.15, 5.9, 6.7, 7.4, 7.95, 10.2 and 12.2 kbit/s.
- It follows 3GPP TS 26.090 but in floating point, where the standard's source has 16-bit integers. Samples differ in the last bits. Silence and lost frames play as silence.
- 0.5999756 (`WEAK_PITCH_GAIN`) is 9830/16384. This is also a gain that can be sent, so it has to be exact.
- Loud attacks run into the ends of the standard's 16-bit numbers, and coders reckoned with it. So the code gain stops at 2047.9375 (`LOUDEST_GAIN`) at 12.2 kbit/s. When the result is too loud for 16 bits, the excitation and all of its past are taken to a quarter and the filter runs once more.
- At 4.75 kbit/s one code holds two pitch gains and only the second is remembered. At 10.2 kbit/s only a pitch of 45 or shorter is stressed.
- Line spectral frequencies are kept in order and apart, or the filter would not be stable. Filters remember ten samples, newest first.

`tools/emulator/generate_sound_tables.py` reads the tables from OpenCORE's library (`brew install opencore-amr`) under the names the standard gives them. The units: spectral frequencies 32768 for 8000 Hz, `PRED3` in 32768ths, pitch gains 16384 for 1, code gains 4096 for 1 in pairs and 2048 for 1 alone.

| Table | Used at |
| --- | --- |
| `WIDTHS`, `ORDER` | every rate, one after the other: bits of each parameter, place of each bit sent |
| `MEAN3`, `PRED3`, `LSF3A`, `LSF3B`, `LSF3C` | all but 12.2 kbit/s: mean, carry-over, then residuals of 3, 3 and 4 frequencies |
| `LSF515` | the last four at 4.75 and 5.15 |
| `LSF795` | the first three at 7.95 |
| `MEAN5`, `LSF5` | 12.2: five books of pairs for the two halves of a frame |
| `GAIN475` | both gains of two parts at 4.75 |
| `GAINLOW`, `GAINHIGH` | both gains at 5.15 and 5.9; at 6.7, 7.4 and 10.2 |
| `PITCH`, `CODE` | gains at 7.95 and 12.2 |
| `SIXTHS` | low-pass filter read at sixths of a sample |
| `SPREAD`, `SPREAD795` | spread lone pulses, strong then medium; the same at 7.95 |

## The functions a host calls

26 functions in `wasm/abi.blood`. Five of them are only for a host that translates code: `jm_go`, `jm_hook`, `jm_native`, `jm_about`, `jm_rem`. `jm_root` answers 1 and does nothing. The asks, the answers and the phone's own screens (`jm_ask`, `jm_answer`, `jm_screen`, `jm_image`, `jm_act`) are described in [ports.md](ports.md).

- Times are milliseconds as doubles, which JavaScript has without `BigInt`. A function that fills a buffer answers how many bytes it has, which may be more than fit; the host asks again with more room.
- The handle holds the machine as the only element of a `Vec`. The machine is a few thousand bytes, every call takes it out and puts it back, and translated code comes through here millions of times a second. `KEY` saves working out the kind of handle each time.
- `jm_open` always gives a good handle. `jm_text` 0 says what went wrong.
- `jm_frame` changes the picture it is given and answers 1 only when something changed. Many games repaint the same picture, and a host that keeps it then has nothing to draw.
- `jm_audio` writes nothing while the game is silent, so a host can let its sound sleep.
- `jm_key`: digits, `*` and `#` are their characters, -1 to -4 the arrows (up, down, left, right), -5 fire, -6 and -7 the soft keys, -8 erases. `down` 2 says that the code is a character typed on a real keyboard. `jm_pointer`: 0 down, 1 up, 2 moved.
- `jm_track_fill` without samples gives up on the track. `jm_probe` reads a JAR without running it: 0 the manifest, 1 the icon, 2 the screen as `240x320`.

| `jm_state` | |
| --- | --- |
| 0, 1 | pictures so far; whether the game ended |
| 2 | milliseconds to vibrate. Reading clears it |
| 3 | whether typing goes into a text field |
| 4 | whether saves changed since `jm_save` |
| 5, 6 | KB alive; number of collections |
| 7, 8 | next track the host must decode; whether there is sound |
| 9, 10 | asks waiting; what this build can do with a host's help |
| 11 | number of the phone's own screen, 0 without one |
| 12, 1000 and up | how many numbers `jm_set` 6 gathered; those numbers |

| `jm_set` | |
| --- | --- |
| 0 | shortest time between pictures in milliseconds |
| 1 | whose key codes: 0 by the game, 1 Siemens, 2 Motorola, 3 Motorola without minus, 4 Nokia |
| 2 | 1 the player put the game aside, 0 came back |
| 3 | what the host can do. Again after a moment was brought back |
| 4 | how eagerly code is translated, see [translator.md](translator.md#what-the-core-does-for-it) |
| 5 | writes a mark into `R_LEFT` |
| 6 | 1 gathers the sizes a game draws at |

`jm_text`: 0 what went wrong, 1 the log since last asked, 2 a page to open, 3 and 4 the labels of the left and right soft key, 5 the title.
