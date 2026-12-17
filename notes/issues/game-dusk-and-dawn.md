# Dusk & Dawn — issues and assumptions

No bugs found in the compiler, machine or tools while making this game. Two things
worth recording:

## 1. No way to take the address of a global array (assumption, not a bug)

`memcpy`, `peek` and `poke` need addresses, but Wick's `&` only applies to struct
targets, so there is no expression for "the address of `sb`". The game relies on
`docs/spec/04-wick.md` §3 "Layout" (globals are placed in declaration order from
`0x8000`, packed): its three board arrays are the first globals and their addresses
are constants (`SB = 0x8000`, `HB = SB + 3000`, `GB = HB + 6400`). `init()` writes
`gb[0]` and checks it with `peek(GB)`, tracing `layout: gb is not at GB` if the
layout ever changes. Minimal form:

```wick
var a: byte[100]          // must be the first global
const A = 0x8000
fn init() {
  a[5] = 77
  if peek(A + 5) != 77 { trace("layout changed") }
}
```

A built-in such as `addr(a)` would make this safe.

## 2. A program cannot read its own cycle count (assumption, not a bug)

The CPU's `cycles` register is not memory-mapped, so a search that spreads over frames
cannot stop when it has used, say, 40% of the frame. The game counts "work units" per
node, per empty square scanned and per mobility count instead, and the size of a
frame's slice (`WORK_PER_FRAME`) was calibrated with `lantern profile`. A readable
cycle counter (for example a `CYCLES` register at a reserved address in `0x7100–0x71FF`)
would let time-sliced work adapt by itself.

## After the playtest

No new bugs in the compiler, machine or tools came up while fixing the playtest items
(BLAZE's root noise, the cursor ghost, clamped saves, the quit and undo record rules,
the draw jingle, the new music and the title lettering). Every bug in
`notes/playtest/dusk-and-dawn.md` was in the cart itself.
