# Machine (CPU, firmware, syscall dispatch) — spec notes

> **Read `machine-reconcile.md` with this file.** These are the author's notes from before the two
> sides were reconciled. Where `machine-reconcile.md` says something different, it is
> the current word. The open questions from every area are collected in
> `notes/core-report.md`.

Places where `docs/spec/` was silent or could be read two ways, and what
`src/machine/machine.js` / `mathlib.js` do. None of these needed a spec edit to
proceed; each is covered by a test in `tests/unit/machine/`.

## Frame loop

1. **Budget used up exactly at the end of an entry** (01 §3 step 3). "Run until the
   budget is used up or a frame is presented" is read literally: when the last cycle of
   the budget is the `RET` that ends an entry, the tick's CPU work is over. The next
   entry — or the present, if nothing else is left — happens on the next tick. (An
   init of exactly 500,000 cycles and no update/draw presents on tick 2, not tick 1.)
   `tests/spec/cpu` reads it the same way.
2. **Input latch** happens at the start of every frame even when the ROM has no
   `update` entry.
3. **Entry address vs. absent.** `0xFFFF` always means "absent", so an entry cannot
   start at the last byte of a 64 KB ROM. Any other address outside the code is a
   `BAD_PC` fault when the entry starts.

## CPU

4. **`RET` at the top level needs its value.** The stack effect is `( v -- )` in both
   cases, so `RET` with `SP = 0` is `STACK_UNDERFLOW` even when the call stack is
   empty.
5. **`CALL addr, nargs` with `nargs > SP`** is `STACK_UNDERFLOW` (the spec does not
   say; the alternative is a negative `FP`).
6. **`LOAD n` above `SP`** but inside the 4,096 cells is allowed and reads whatever is
   there, as the fault table only mentions "beyond it".
7. **`RET` when `FP = 4096`** (only reachable through a zero-argument call on a full
   stack whose callee popped below its frame) is `STACK_OVERFLOW`, because the result
   cannot be pushed.
8. **What a fault leaves behind.** A faulting instruction is not counted in `cycles`
   and does not pop its operands; `cpu.pc` stays on it. `HALT` is counted and leaves
   `pc` on the `HALT`.
9. **`BAD_PC` and truncated instructions.** An instruction whose operand bytes run
   past the end of the ROM is `BAD_PC` at the address of its opcode. A byte that is not
   an opcode is `BAD_OPCODE` even if it is the last byte. For a jump out of the ROM the
   reported pc is the bad target.

## Math and syscalls

10. **`ceil` / `round` near the top of the range.** `(raw + 65535) >> 16` and
    `(raw + 32768) >> 16` are evaluated as written, with the shift seeing a wrapped
    32-bit sum. So `ceil(32767.5)` is −32768, not 32768. A constant folder must do the
    same (`mathlib` has no helper for these three; they are one-liners).
11. **`abs(-2147483648)`** is −2147483648 (wraps like `NEG`). **`clamp` with
    `lo > hi`** returns `lo`, straight from `max(lo, min(x, hi))`.
12. **`rnd(n)` with `n <= 0`** still advances the generator ("advance; result is …").
13. **Null strings.** Only the value 0 is null. A `str` value such as `0x10000` wraps
    to address 0 and is read as a string there. A string that reaches the top of
    memory continues at address 0; with no NUL anywhere, the length is 65,536.
14. **Coordinates** (`coord` parameters) are clamped to −32768 … 32767 by the machine
    before the GPU is called (02 §1); the GPU may clamp again, which changes nothing.
    `clip`'s parameters are `int` in the table and are passed through unclamped.
15. **Trace limit.** After 10,000 entries further traces are not added to `traceLog`,
    but `onTrace` is still called for each of them ("called for each trace"), so a
    live console can keep its own window. An exception thrown by `onTrace` is ignored.
16. **`divf(a, 0)` in mathlib** returns 0. The CPU faults before calling it; the
    compiler's constant folder must check the divisor itself and report `E_CONST`.

## Host-facing behaviour not pinned down by 07-interfaces.md

17. **`front` / `frontPalette` are new arrays at every present** (and on load/reset,
    where they are a blank frame and the default palette). A reference a host keeps —
    a screenshot, a replay frame — is therefore a stable snapshot; a host must read
    `machine.front` again after each presented tick rather than cache it once.
18. **`traceLog` is replaced by a new array** on load/reset, so a log a host took
    earlier is not emptied behind its back.
19. **Breakpoints.** `tick()` checks them before each instruction, sets `paused` and
    returns `{ presented: false }`; that tick's unused budget is dropped and the sound
    chip still takes its step for that tick. While `paused`, `tick()` does nothing at
    all (no CPU, no sound step). `resume()` clears `paused` and the next `tick()`
    does not stop again on the instruction it continues from. Addresses that are not
    instruction starts never trigger and never disturb execution. Breakpoints cost
    nothing when the set is empty and about 1.6× per instruction when it is not.
20. **`step()`** ignores breakpoints and `paused`, executes one instruction, and does
    the firmware work around it: it latches input (with the buttons of the last
    `tick`), starts the next entry, and presents the frame as soon as the instruction
    that finishes `draw` has run. On a ROM with nothing left to run it presents one
    frame per call. It never steps the sound chip.
21. **Before the first `load()`** the machine is `halted`; `tick()` only steps the
    sound chip, `reset()` does nothing.
22. **`load()` leniency.** A missing `entries.update` (etc.) counts as absent. Asset
    sections may be shorter than their region. Sections longer than their region, code
    over 65,536 bytes, and entries that are not integers in 0 … 65535 throw.
23. **Internal errors.** If the implementation itself throws (a bug in the GPU, APU or
    machine — never the program's doing), `tick()` still does not throw: the machine
    stops with `state = 'fault'` and `fault = { code: 0, name: 'INTERNAL', pc, message,
    error }`. Code 0 is deliberately outside the spec's fault table.
