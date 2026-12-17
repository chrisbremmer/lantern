# Black-box machine tests (`tests/spec/cpu/`) — spec notes

> **Read `machine-reconcile.md` with this file.** These are the author's notes from before the two
> sides were reconciled. Where `machine-reconcile.md` says something different, it is
> the current word. The open questions from every area are collected in
> `notes/core-report.md`.

Written from `docs/spec/` alone, without reading `src/machine/machine.js` or
`mathlib.js`. Each item says where the spec is silent or can be read two ways, what the
tests assume, and whether a test depends on it. The same assumptions are encoded in the
spec model `tests/spec/cpu/refmachine.js`.

Items 1 and 4 are the ones where a reasonable implementation can differ from the
tests (an earlier build of the machine did, on both; the current one agrees). The rest
are either avoided by the tests or only pinned loosely.

How the tests were checked: all of `tests/spec/cpu/*.test.js` also pass against the
spec model (`LANTERN_CPU_TARGET=reference`), and 66 deliberately broken copies of the
model (one changed rule each, e.g. `MULF` truncating, `SHR` arithmetic, call depth off
by one, latch order swapped) were each rejected by at least one hand-written test.

## Frame loop

1. **Budget used up exactly by the `RET` that ends an entry** (01 §3 step 3). "Run
   until the budget is used up or a frame is presented" is read literally: with no
   budget left the firmware does nothing more this tick, so the next entry — or the
   present — waits for the next tick. An `init` of exactly 500,000 cycles with no
   `update`/`draw` presents on tick 2. The other reading (the present costs no cycles,
   so it still happens) is defensible; the spec should say which.
   Test: `frameloop.test.js`, "init of exactly 500,000 cycles uses the whole budget".
2. **Input latch without an `update` entry** (01 §3). Assumed to happen at the start of
   every frame regardless ("start of every frame, before `update`"). Tested.
3. **Buttons passed to a tick that presents nothing** are dropped: the latch uses the
   values passed to the tick in which the latch happens. Follows from "**this** tick",
   tested, noted because a host might expect otherwise.

## CPU

4. **Null strings** (05 §1 / 04: "0 = null"). Assumed that only the *value* 0 is null.
   A `str` of `0x10000` is not null: like every other address it wraps to `0x0000`
   and the bytes there are read as a string. The other reading (mask to 16 bits first,
   then compare with 0) makes `0x10000`, `0x20000`, … null as well.
   Test: `trace.test.js`, "null is the value 0 only".
5. **`BAD_PC` and the reported pc** (01 §2 Faults: "the address of the faulting
   instruction"). For a jump, call or entry to an address outside the code, and for
   running off the end, the tests expect pc = the out-of-range address (the place where
   an instruction was to be fetched), e.g. `code.length`, or 65536 after a full 64 KB
   ROM of `NOP`s. For an instruction whose operand bytes are cut off by the end of the
   code, the tests only require `BAD_PC` and do not pin the pc.
6. **`RET` with an empty data stack.** Inside a function this is `STACK_UNDERFLOW`
   (tested). At entry level with `SP = 0` the spec says both "pop return value" and
   "`SP` is reset to 0"; not tested.
7. **`CALL addr, nargs` with `nargs > SP`.** Unspecified (negative `FP`, or a fault).
   Not tested.
8. **`LOAD`/`STORE` above `SP` but inside the 4,096 cells.** Assumed legal (the fault
   table says "beyond it"); only an index ≥ 4096 is `STACK_OVERFLOW`. Tested at the
   boundary (index 4095 works, 4096 faults).
9. **`SYS` with zero arguments on a full stack** is `STACK_OVERFLOW` (its result does
   not fit). Tested.
10. **State left behind by a faulting instruction.** The tests assume nothing about the
    data stack, `SP` or the cycle counter after a fault — only `state`, `fault.code`,
    `fault.name`, `fault.pc`, and that memory writes of *earlier* instructions are
    visible.
11. **`cpu.cycles` and the faulting instruction / `HALT`.** `HALT` is counted as one
    cycle (it is an instruction; tested). Whether a faulting instruction is counted is
    not tested.

## Math and syscalls

12. **`ceil` and `round` near `INT_MAX`** (01 §5: `(raw + 65535) >> 16`). Unspecified
    whether the sum wraps to 32 bits (making `ceil(32767.5)` = −32768) or is exact
    (32768). Inputs above `INT_MAX − 65535` (ceil) and `INT_MAX − 32768` (round) are
    not tested.
13. **`lerp(a, b, t) = a + MULF(b − a, t)`.** Assumed that `b − a` wraps to 32 bits
    like `SUB` before the multiply, and the final sum wraps like `ADD`. Tested with a
    few overflowing cases.
14. **`rnd(n)` with `n ≤ 0`** returns 0. Assumed that the generator still advances
    (the spec defines `rnd` as "advance, then …"). Tested.
15. **RNG state 0.** `srand(0)` and seed 0 are replaced by the default seed (spec).
    A zero written straight into the `RNG` register is assumed to stay zero forever
    (xorshift of 0 is 0); `rnd` then returns 0. Tested.
16. **`memcpy`/`memset` with `n > 65536`** are capped at 65,536 bytes (spec), which for
    `memcpy` means every byte is copied once from a snapshot — a rotation of memory.
    Tested as such.
17. **`trace` beyond the 10,000-entry limit.** `traceLog` stops growing (tested). Whether
    `onTrace` is still called for the dropped entries is not tested.

## Host interface (07 §1)

18. **`load()` a second time** boots the new ROM and re-applies the `save` bytes given
    to the constructor (SAVE is "restored by the host" at boot). `reset()` keeps the
    current SAVE bytes. Tested.
19. **"Stacks cleared" at boot/reset.** The tests check `sp`, `fp`, `callDepth`,
    `callStack()`; they do not require the old cell contents to be zeroed.
20. **`cpu.pc` before the first tick.** Tested only for ROMs whose `init` is at 0.
21. **Debugger details the interface comment leaves open**, and what the tests assume:
    - `tick()` while `paused` does no CPU work, returns `presented: false`, and leaves
      `paused` set until `resume()`.
    - A breakpoint costs no cycles and does not end the entry; after `resume()` the next
      `tick()` executes the instruction it stopped on and carries on (it does not stop
      again at once on the same address, but does on its next visit).
    - A tick that stops at a breakpoint reports `presented: false`.
    - `step()` ignores breakpoints, works while paused, and counts one cycle.
    - `step()` when no entry is in progress starts the next entry as the firmware would
      and executes its first instruction; the tests only use this for `init` at boot.
    - `step()` returns false once the machine is halted or faulted. Its return value on
      the very step that halts or faults is not pinned.
    - Addresses in `breakpoints` that fall inside an instruction's operand bytes never
      trigger.
22. **Sound registers** (`0x7160`–`0x718F`) are excluded from every whole-RAM comparison
    in these tests: they belong to the APU.
