# Revision: syscall cycle costs (machine, gpu)

Spec text implemented: 01-machine.md §2 (table of extra cycles) and §3 step 2 (the
budget rule); 07-interfaces.md §1 (every syscall does host work in proportion to what it
is charged) and §2 (`gpu.cost`).

## What the code does

- `Gpu` leaves the extra cycles of each `clear / line / rect / fill / ring / disc /
  sprite / tiles / print` call in `gpu.cost`, worked out with integer arithmetic on the
  geometry after it has been cut to the clip rectangle. Every other call leaves it alone.
- The machine charges `gpu.cost`, and the memory and string costs it works out itself,
  when the `SYS` instruction completes. A syscall that faults (or whose host code throws,
  `INTERNAL`) adds nothing, not even its own cycle.
- `tick()`: an instruction starts only while fewer than 500,000 cycles have been used in
  this tick; the overrun of the last one is not carried. `step()` charges the same.

## Readings (where the text left a choice)

1. **`cycles` is no longer "instructions executed since boot".** 01-machine.md §2 still
   describes the register that way, but the same section adds the extra cycles to
   `cycles`, and the golden tests (`revisions.test.js`, "may overrun the budget") count
   them. Read: `cycles` = cycles used since boot. The description in the register list
   looks stale.
2. **"A syscall that faults costs nothing"**: not even the one cycle of `SYS`, matching
   the settled rule that a faulting instruction is not counted
   (notes/issues/machine-reconcile.md).
3. **"Inside the clip rectangle"** is the clip rectangle as drawing uses it: ∩ the
   screen. A `CLIP` register poked to reach past the screen adds nothing (a pixel is a
   thing on the screen).
4. **`sprite`: "on the sheet"** — cell (i, j) of the block is sheet cell
   (n % 16 + i, n >> 4 + j); flipping moves where a cell is drawn, not which cells exist.
5. **`print_int` / `print_fix`** count the characters of the formatted number ("1.50" is
   4); `print_str` of the null string has none.
6. **`len` / `trace_str` of a string with no NUL anywhere**: the search goes once round
   memory and stops at 65,536 bytes (2,048 extra cycles), as before.
7. **`disc` of radius 0** is one pixel: ⌊1 / 32⌋ = 0 extra. `ring` of radius 0: 1.

## Host time: the worst case per syscall

`node scripts/bench.js --only worst` runs, for every syscall, loops of nothing but one
call with the arguments that do the most host work per charged cycle (126 rows). Worst
row per syscall, processor ms per full-budget tick (Node 25, Apple arm64, 60 ticks):

| ms | syscall: worst call |
|---:|---|
| 6.97 | fill: 2 × 127 across a word boundary |
| 6.96 | disc: radius 32767, its side in a one-column clip |
| 6.60 | rndf (a 3-cycle loop) |
| 6.30 | music(0) (apu.js, not this area) |
| 6.05 | trace_fix: a new value every call, with a listener |
| 5.61 | memset: 31 bytes, wrapping (free) |
| 4.0–5.0 | line (wholly beside a one-pixel clip), memcpy, len, trace_int, rnd, atan2, silence |
| < 4 | everything else (clear 0.2) |
| **34.2** | **trace_str: 1,023 bytes over 0x7F, with an `onTrace` listener** |

Changes made to get there: `palette(-1)` and `remap(-1)` are one block move (palette
reset was 10 ms: 48 stores through nested arrays for a free call); `trace_fix` formats
with integer arithmetic (`traceFix`, checked digit for digit against `formatFix`; was
12 ms); a fill or disc part two words wide is written in one pass down the screen (was
7.5 and 8.1 ms).

## Not met: `trace_str` with a listener (spec question)

Every row meets the 8 ms target except `trace_str` when the host has set `onTrace`:

| string | ms per tick |
|---|---:|
| 31 ASCII characters (free) | 15.0 |
| 63 / 127 / 255 ASCII characters | 15.5 / 12.4 / 9.4 |
| 1,023 or more ASCII characters | ≤ 6 |
| 31 / 63 / 255 bytes over 0x7F | 15.2 / 17.9 / 24.9 |
| 1,023 / 8,191 bytes over 0x7F | 35.0 / 34.2 |

Without a listener these rows are 4.6 ms: once the trace log holds its 10,000 entries the
machine no longer builds the text. With one, 07-interfaces.md §1 requires a JS string
per trace, and that string cannot be made fast enough for the charge:

- At the 8 ms target a cycle is worth 8 ms / 500,000 = 16 ns.
- A 31-byte trace in a loop (`PUSH32`, `SYS`, `DROP`, `JMP`) is charged 4 cycles = 64 ns.
  The fastest way found to make a 31-character string from bytes
  (`String.fromCharCode.apply` on a reused array; 7 methods measured) takes about 55 ns
  alone, before the interpreter and the NUL search (about 37 ns): measured 15 ms.
- Bytes over 0x7F (text is one character per byte) cost about 1.8 ns a byte with every
  method available to isomorphic code (`TextDecoder('latin1')` is windows-1252, which
  maps 0x80–0x9F elsewhere, and is slower still). The charge is one cycle per 32 bytes,
  16 ns / 32 = 0.5 ns a byte: 3.6 times too little whatever the length. A cache does not
  help: one `poke` per call (4 cycles) makes every string new.

Suggestion for the architect: charge `trace_str` like `print`, 16 cycles per character
(or at least 2 per byte plus a fixed 16). Then the 1,023-byte case is charged 16,368
cycles for its ~1.9 µs, and the 31-byte case 496 for its ~0.1 µs. `trace` is the
debugging tool and never visible to players, so a higher price costs games nothing.
Until then, a host that sets `onTrace` (the studio's console) can be made to spend up to
about 35 ms of processor time per tick by a program that traces long non-ASCII strings in
a loop.

## Tests

- `tests/unit/gpu/cost.test.js`: `gpu.cost` of every shape against a brute-force count
  (every screen pixel: inside the clip? part of the shape?) under 14 register set-ups
  and seeded fuzzing; discs and rings draw exactly the pixels they are charged for;
  a sweep of discs in narrow clips across word boundaries. (A brute-force key collision
  in the line count, `x · 65536 + y` aliasing (x, 32768) with (x + 1, −32768), was a test
  bug and is fixed.)
- `tests/unit/gpu/fuzz.test.js`, `support.js`: the slow model charges too; fuzzers compare
  costs as well as RAM.
- `tests/unit/machine/costs.test.js`: `traceFix`, `machine.gpu`, free after costly,
  faulting syscalls, overrun not carried, `step()` charges like `tick()`.
- `tests/spec/cpu/refmachine.js`: the spec model charges extra cycles (graphics through
  the graphics model of `tests/spec/gfx/model.js`, over a copy of RAM, so camera and
  clip are the program's) and follows the new budget rule; `clear` is now modelled.
  `tests/spec/cpu/costs.test.js` (new) checks the table and the budget rule; both
  targets (machine and `LANTERN_CPU_TARGET=reference`) pass.
- `tests/spec/gfx/harness.js`, `model.js`: the model counts extra cycles by brute force,
  and the harness compares `gpu.cost` after every call.
- `tests/integration`: the `memcpy` step count includes the extra cycles; the bench test
  checks the worst-case section covers every syscall.

## Failures this revision causes in other areas' tests (not edited: not mine)

`examples/hello.lantern` now uses 956 cycles per tick (its `clear` alone is 768 extra);
before the revision it was under 500. Two tests hard-code the old figure and fail with
the new spec, run alone or in `npm test`:

- `tests/unit/host/cli.test.js:211` "run: screenshots, summary and exit code for
  hello.lantern": `summary.cpu.avg < 0.1` (percent of the budget); it is now 0.19
  (956 / 500,000). Suggested bound: `< 0.5`.
- `tests/unit/web/runtime/runtime.test.js:165` "one tick per animation frame at 60 Hz…":
  `c.runtime.stats.cycles < 500`; it is now 956. Suggested bound: `< 2000`.
