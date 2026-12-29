# The translator and the machine around it

The browser host translates the loops and methods a game spends its time in from register code to WebAssembly, while the game runs. The core points them out and interprets everything else. A game plays the same to the last pixel either way.

This is about `web/src/emulator/machine/`: `machine.ts` is one running emulator with its memory, `abi.ts` the functions of the core, `translator/` the translator. Paths below begin there. Register code, the frame, `R_*`, `C_*` and `M_*` are explained in [emulator.md](emulator.md).

Opcodes, addresses and record offsets are repeated here from the core: see [Numbers that stand in two places](development.md#numbers-that-stand-in-two-places).

## What the core does for it

- `jm_set` 4 chooses how eagerly: 0 not at all, 1 what runs often, 2 all that has a loop or is called, as soon as it runs. A change forgets everything translated.
- With 1 the interpreter stops every 1500 budget (`PROBE_BUDGET`) and looks at what is running. A place seen 6 times (`SEEN_OFTEN`) is worth translating. The table has 256 places (`SEEN_SLOTS`); a place that keeps coming up pushes out one that no longer does.
- With 2 it stops every 2 budget (`EAGER_PROBE_BUDGET`), the shortest part in which a call still gets done. This is for tests.
- `jm_advance` then answers -1: `R_A` has the address, `R_B` the method record or 0 for a loop. The host runs the code and comes back through `jm_go`, with `R_PC`, `R_FP` and `R_LEFT` set.
- `Vm.install_host_code` puts an 8-byte `HOT` instruction in front of a method (`M_CODE` points to it), or points every `JBACK` of the method that leads to a loop at it.
- `Vm.quick_native` runs a native for translated code. It answers 0 only when the code may go straight on: no exception, no wait, no collection due, no work to pay for, and `R_PC` and `R_FP` as they were.
- `Vm.describe_for_host` answers what the host asks while it translates: 0 the shape of what a selector calls, 1 the method record around an address, 2 whether an object belongs to a class record, 3 which shortcut stands for a native.

## What a translated function is

- The signature is (frame, budget, four words of arguments) to (budget left, result). A budget of 0 means that the function left early. The guest's registers then say where the interpreter goes on.
- A function may leave before any instruction. So whatever is rare or complicated, such as an exception, a full heap or a class that is not initialised, is left to the interpreter. Nothing may have changed before a function leaves.
- An instruction that can leave has to store its own address first (`setResumeAddress` in `translator/code-writer.ts`). Without that the interpreter resumes at an earlier instruction and does it twice.
- The first four words of the arguments, and the result, are passed as WebAssembly's own. The processors of phones take about five times as long as a laptop's to read back what was just written.
- The return address and the caller's frame are written to the frame all the same. Exceptions and the interpreter need them.
- Budget is spent at the same places as in the interpreter. That is why a game plays the same with and without translation. `tools/emulator/compare-builds.ts` with `X.wasm:plain` checks it.
- When a method answers, its first result words lie where its arguments began. A native method puts its result there too, and then ends with `RET`.

## Going in and out

- Translated methods call each other through a table of the host. Its first three places hold one function for each number of result words. They find the method whose record is in `R_A`, translate it if need be, and call it. `M_HOT` of a method is 0 until it is translated, so a call goes there by itself (`translator/translator.ts`).
- Going from the interpreter into translated code and back costs as much as some tens of instructions. So the interpreter is pointed only at methods that call something or have at least 25 instructions. Translated code calls short ones all the same.
- Translating stops after 4 ms within one `advance`, or a new screen would hold up the sound. The function at hand is finished, nothing more joins its module, and the rest is interpreted until its next turn.
- Methods called from hot code join its module, 12 at most and until 3000 instructions are together. Calls inside one module are direct and need no table.
- One function takes 4000 instructions at most. Beyond that it leaves to the interpreter. A jump into the middle of a loop cannot be written in WebAssembly, so it leaves to the interpreter too.
- Guest memory begins somewhere inside the module's memory. `translator/guest.ts` finds it by a mark written with `jm_set` 5. It writes a second mark, because the module's own stack may still hold a copy of the first. The place stays the same afterwards, but the view has to be made again whenever the memory has grown (`refresh`).

## Steps of the translator

- The order is: read the code into blocks, order them, find which words are needed later, find what is known, agree on how words are held, write. `translator/function-body.ts` has the order, and each step relies on the ones before it.
- A word of the frame is held in memory or in a local as `int`, `float`, or half of a `long` or `double`. Blocks that meet have to agree on it. `agreeOnForms` in `translator/word-forms.ts` finds that out by writing all code without keeping it, until nothing changes. So everything that writes code has to do the same each time it is asked.
- Half of a pair without its other half goes through memory.
- An exception handler may read any variable of the method. So a method with handlers (bit 16 of `M_SHAPE`) has to have all of them in the frame before it leaves.
- `translator/known-values.ts` remembers which objects are not null, how long arrays are, which indices were found good, and what fields and statics hold. This is safe because threads take turns only where a function leaves, so nobody else writes in between. A call or a native makes it forget the fields and statics.
- Up to 12 of these values are read ahead of a loop that does not change them. At that point nobody has checked the object for null, so a `select` gives 0 for a null object. The check inside the loop still comes before any use.

## Java against WebAssembly

- The smallest `int` or `long` divided by -1 traps in WebAssembly and gives the same number in Java. `translator/arithmetic.ts` handles -1 on its own.
- `FCMPL` and `FCMPG`, and the same two for `double`, differ only in the answer when a side is not a number.
- `INIT` is translated as a check that leaves. The core turns the instruction into `NOP` when the class is ready.

## Memory of a machine

- Opening a game fills 64 MB of guest memory with zeros. A browser counts a page as used once it was written, whatever was written: about 100 MB for a game that touches 30. So `Machine` opens a game in a helper worker (`workers/snapshot-worker.ts`), takes it over as a snapshot without its empty pages, and ends that worker.
- Without workers, as in Node, the game is opened in place and then moved to a new instance.
- For the same reason only pages with content are cleared or written when a snapshot is laid into a memory (`snapshot.ts`).
- The workers for snapshots and letters must not import `machine.ts`. That would bring the translator along, 12 KB packed. Copies that only look for letters are a `MachineCopy` (`machine-copy.ts`), which interprets everything.
- A packed memory is `JSNP`, the number of pages, then for each run of used pages the first page, the length and the bytes. Only the build that made it can bring it back.
- The fields of `Snapshot` are stored in the visitor's saved moments. Do not rename them.
- After a machine is brought back, `changedPicture` changes a byte of its own copy, so that the picture counts as new. The host has not shown it yet.

## Instances

- Safari before 18 ends the page when two instances of one module have memories of different kinds (`jitCompileSIMDFunction` in WebKit). It also gives its faster memories to four instances at a time only. There every instance gets a module of its own, compiled again from the bytes. `machine.ts` tells these versions by `URL.parse`, which came with 18.
- What `loadCore` has loaded stays in `machine.ts` itself. `tools/emulator/compare-builds.ts` imports `machine.ts?...` twice to have two builds side by side, and only that file is loaded twice.
- After a failed download the next caller of `emulatorReady` tries again.
