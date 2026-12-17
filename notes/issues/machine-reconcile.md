# Machine — reconciliation notes

The machine (`src/machine/machine.js`, `mathlib.js`), its own tests
(`tests/unit/machine/`) and the independent black-box suite (`tests/spec/cpu/`, with its
spec model `refmachine.js`) were written from the same spec without sight of each
other. When they were first run together nothing failed. This file records where the
two readings nevertheless differed in places no test looked at, what was settled, and
what was changed so that implementation, spec model and tests now say the same thing.

Earlier notes from the two authors: `notes/issues/machine.md` (implementation) and
`notes/issues/spec-cpu.md` (tests). Where this file settles a point they left "not
tested" or "not pinned", this file is the current word.

## A. Differences found between the machine and the spec model

Found by reading both against the spec and probing the corners the differential fuzzer
deliberately avoided. None was covered by a test, so nothing had failed.

| # | Corner | Machine did | Spec model did | Settled |
|---|--------|-------------|----------------|---------|
| A1 | `RET` in a function when `FP = 4096` (zero-argument `CALL` on a full stack) | `STACK_OVERFLOW` at the `RET` | pushed a 4,097th cell (`SP = 4097`) — a bug in the model | machine was right; model fixed |
| A2 | Is a faulting instruction counted in `cycles`? | no | yes for most faults, no for `BAD_PC` / `BAD_OPCODE` | not counted; model fixed |
| A3 | `step()`: when is a finished frame presented? | by the step that runs draw's last `RET` — but one step late when draw is absent | lazily, by the next `step()` | by the step that runs the frame's last instruction; both changed |
| A4 | `step()` on a ROM with neither update nor draw | one frame per step, but latched input twice per step | returned `false`, presenting about four frames | one frame and one latch per step, returns `true`; both changed |
| A5 | `step()`: which buttons does the latch use? | those of the last `tick()` | 0, 0 | last `tick()`; model changed |
| A6 | `resume()` when not paused | nothing | armed "skip the breakpoint at the current pc" | nothing; model fixed |
| A7 | `resume()` after stepping out of an entry | next entry's first-instruction breakpoint still stops | skipped it when the next entry starts right after the `RET` | must stop; model fixed |

### A1. `RET` with `FP = 4096`

> `RET`: pop return value `v`; set `SP = FP`; pop `(PC, FP)` from the call stack; push `v`.
> — 01-machine.md §2, Calls

> `STACK_OVERFLOW` — Data stack would exceed 4,096 cells — fault table

Reachable with plain bytecode: fill the stack, `CALL f 0`, `f: RET`. `SP = FP` is 4,096
and the push of `v` is the 4,097th cell. The model wrote outside its array and carried
on with `SP = 4097`. Fixed in `refmachine.js`; test in `corners.test.js`
("RET into a full stack").

### A2. A faulting instruction is not counted

> `cycles` (instructions executed since boot) … Every instruction costs exactly
> **1 cycle** — 01-machine.md §2

> A fault stops the machine … The PC reported is the address of the faulting instruction.

The spec does not say whether an instruction that faults was "executed". Settled: it
was not. It has no effect at all — it is not counted, its operands are still on the
data stack, no call frame is pushed, and `cpu.pc` stays on it (equal to `fault.pc`).
This is the only reading that treats all eight faults alike: a byte that is not an
opcode, or a PC outside the ROM, is no instruction to count in the first place. `HALT`
is an instruction that does execute and is counted.

The model now restores `cycles` when an instruction traps. The differential fuzzer used
to skip `cycles`, the registers and the stack once a machine had faulted; it now
compares all of them.

### A3–A5. `step()` and the firmware

> `step()` — execute exactly one instruction (debugger); returns false if not running
> — 07-interfaces.md §1

The interface says nothing about the firmware work of 01-machine.md §3 that surrounds
an instruction. Settled, and now identical in machine and model:

1. Work that is due *before* the next instruction is done first: a pending present, the
   input latch, the start of the next entry (absent entries skipped).
2. The latch uses the buttons of the last `tick()` that did CPU work — `step()` takes
   none, and a debugger stepping through a frame should not see the pad let go.
3. A frame is presented by the step that executes its last instruction: the `RET` of
   draw, or the `RET` of update when draw is absent ("Absent entries are skipped").
   The machine did this for draw but not for a draw-less ROM, where the present waited
   for the next step; fixed in `machine.js`.
4. The `RET` of init presents nothing and latches nothing: the first frame has not
   started, so a `tick()` that follows still latches its own buttons.
5. A ROM with neither update nor draw has no instruction to execute once init is done.
   Each step then presents exactly one frame (one latch, one present) and returns
   `true`. The machine used to run the firmware on until the *next* present was due,
   which latched input a second time and left `BTNn_PREV` equal to `BTNn`; fixed.
6. `step()` returns `true` whenever it did something, including the step that halts or
   faults; `false` from then on.
7. `step()` ignores breakpoints and `paused`, and never steps the sound chip.

### A6–A7. `resume()`

> `breakpoints` — `tick()` stops before executing one. `paused` — true after `tick()`
> hit a breakpoint; cleared by `resume()`.

Settled: `resume()` lets the machine past the one instruction it is suspended at and
nothing else. Without a pause it is a no-op. If stepping has already finished the entry
there is no suspended instruction, so a breakpoint on the first instruction of the next
entry still stops — the model compared against a stale PC, which equals the next
entry's address whenever that entry is assembled right after the previous `RET`.

## B. Corners both sides already read the same way, now pinned by tests

Both authors had flagged these as open and the black-box suite had left them untested
"because the spec does not decide them". The two independent readings agree, so they
are now asserted in `tests/spec/cpu/corners.test.js` (and the fuzzer no longer avoids
them).

- **B1. `RET` at entry level with `SP = 0`** is `STACK_UNDERFLOW`. "`RET ( v -- )`" and
  "Pop with `SP = 0`" apply; "`SP` is reset to 0" describes what follows the pop.
- **B2. `CALL addr, nargs` with `nargs > SP`** is `STACK_UNDERFLOW` at the `CALL`, with
  no frame pushed ("set `FP = SP - nargs`" cannot go below the stack). If the call stack
  is also full, `CALL_OVERFLOW` wins in both.
- **B3. `ceil` / `round` near the top of the range.** "`(raw + 65535) >> 16`" and
  "`(raw + 32768) >> 16`" are 32-bit sums, like `ADD`, and wrap: `ceil(32767.5)` and
  `round(32767.5)` are −32768. The compiler's constant folder must do the same.
- **B4. An instruction cut off by the end of the ROM** is `BAD_PC` with `pc` = the
  address of its opcode ("the address of the faulting instruction"), for every opcode
  and every number of missing operand bytes.
- **B5. `onTrace` after the 10,000-entry limit** is still called for every trace; only
  `traceLog` stops growing ("called for each trace").
- **B6. `lerp`** with a `b − a` that overflows wraps like `SUB` (already tested); the
  fuzzer now feeds it the whole range.

## C. Left open on purpose

- **`cpu.pc` between entries.** After the `RET` that ends an entry the machine leaves
  `pc` on that `RET`; the model leaves it after. No entry is in progress, so the
  register means nothing; tests do not compare it.
- **Order of checks when two faults apply** (for example `DIV` by zero with one cell on
  the stack). Machine and model agree everywhere the fuzzer and the tests reach
  (underflow before `DIV_ZERO`, `BAD_SYSCALL` before underflow, `BAD_PC` for a cut-off
  instruction before anything else), but the spec does not rank the faults.
- **`tick()` while `paused`** does nothing at all, the sound step included, although
  01 §3 step 4 says the sound chip advances "every tick, whatever the CPU did". A paused
  machine is a debugger state outside that algorithm, and a host that keeps calling
  `tick()` on a paused machine should not hear the music run on. The tick that *hits*
  the breakpoint does take its sound step. (Unit-tested with a spy APU.)
- **A throwing `onTrace`** is swallowed by the machine so that a host listener cannot
  corrupt a tick half-way through an instruction. The model lets it propagate. A host
  that wants to see its own listener's errors must catch them itself.
- **Re-entering the machine from `onTrace`.** The listener runs in the middle of a
  `SYS` instruction. It may read anything (`cpu.pc` is the address of the trace call),
  and it may change `breakpoints`, which take effect at the next `tick()`. It must not
  call `load()`, `reset()`, `tick()` or `step()`: the interrupted tick would carry on
  with the old entry on top of the rebooted state. Nothing throws, but the result is
  not meaningful. A host that wants "restart on trace" should set a flag and act after
  `tick()` returns. 07-interfaces.md does not say this and probably should.
- **Cross-engine `atan2`.** `round(atan2(dy, dx) / 2π × 65536)` depends on the host's
  `Math.atan2`, which ECMAScript does not require to be correctly rounded. A result
  that lands within one ulp of a rounding boundary could differ between engines by one
  unit (1/65536 of a turn). The sine table has no such risk: its closest approach to a
  rounding boundary is 5.5 × 10⁻⁴ (index 2243), many orders of magnitude more than any
  `Math.sin` error (unit-tested). `sqrt` is corrected to the exact integer root. If
  bit-exact `atan2` across browsers ever matters, the spec needs an integer algorithm.

## D. What changed

- `src/machine/machine.js`: `step()` only (A3 item 3, A4 item 5).
- `tests/spec/cpu/refmachine.js`: A1, A2, A3–A7; comments mark each settled reading.
- `tests/spec/cpu/differential.test.js`: compares cycles, registers and stack after a
  fault; no longer masks `ceil`, `round` and `lerp` inputs; two new hazards
  (`CALL` with too many arguments, popping an empty stack).
- `tests/spec/cpu/corners.test.js` (new): sections A and B above.
- `tests/unit/machine/reconcile.test.js` (new): the `step()` changes; a table-driven
  check, straight from `SYSCALLS`, that every `coord` parameter of every graphics
  syscall is clamped to −32768 … 32767 and no other parameter is touched (the existing
  test covered five of the fourteen calls with coordinates); the sine table's rounding
  margin; a rejected `load()` leaves a running machine exactly as it was; long strings
  (9,000 bytes, and 250 bytes running through the top of memory) reach `trace` and
  `print` whole.

No expectation was weakened or removed. The new black-box tests were checked the same
way as the originals: they pass against the spec model
(`LANTERN_CPU_TARGET=reference`), and fifteen deliberately broken copies of the model —
one settled rule undone in each — are each rejected by `corners.test.js`
(`node out/machine-reconcile/mutate.mjs`; `out/` is git-ignored).
