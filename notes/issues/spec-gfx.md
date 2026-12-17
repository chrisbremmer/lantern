# Graphics black-box tests (`tests/spec/gfx/`) — spec questions and assumptions

> **Read `gpu-reconcile.md` with this file.** These are the author's notes from before the two
> sides were reconciled. Where `gpu-reconcile.md` says something different, it is
> the current word. The open questions from every area are collected in
> `notes/core-report.md`.

Written by the agent that owns `tests/spec/gfx/`. These are places where
`docs/spec/02-graphics.md` (with `01-machine.md` §1 and `07-interfaces.md` §2) did not
settle a behaviour. Each entry says what the tests assume, and whether a test depends
on it.

## Things the tests deliberately do NOT pin down

1. **Which arguments are "coordinate arguments" for the 16-bit clamp (§1).**
   The sentence could mean positions only (x, y, x0 …) or every `coord`-kind parameter
   of `src/spec/isa.js`, which also covers `w`, `h` of `fill`/`rect` and `r` of
   `disc`/`ring`. The two readings differ, e.g. `fill(-32768, 0, 40000, 1, c)` is empty
   if `w` is clamped to 32767 and covers the screen if it is not.
   *Tests:* positions are tested for clamping; sizes and radii are always kept inside
   −32768 … 32767, where both readings agree.

2. **`tiles()` cells whose pixel position passes 32767.** Each cell is drawn "exactly
   as `sprite(t, …)` would", and `sprite` clamps its position, so a cell at
   `x + 8·col > 32767` might or might not be clamped a second time.
   *Tests:* the random generator never produces an in-map cell beyond 32767.

3. **`print()` return value when `x` is beyond 16 bits, or when the pen passes 32767.**
   Is the result based on the clamped x? Is the pen itself ever clamped?
   *Tests:* the drawn pixels are checked for a clamped x (`print("A", 40000, …)`), the
   return value only for x within range and results up to 32767.

## Things the tests DO assume (a failing test here may be a spec question, not a bug)

4. **`Gpu` methods do the clamping themselves.** `07-interfaces.md` §2 says the methods
   take "already-converted integer arguments". The tests read that as "fix floored to
   int" and expect `gpu.plot(40000, …)` to clamp. If the machine's syscall layer is meant
   to clamp instead, the "clamped" tests in `pipeline.test.js` and the far-coordinate
   cases of `differential.test.js` are testing the wrong layer.

5. **`clip(x, y, w, h)` computes `x + w` and `y + h` exactly** (no 32-bit wrap), because
   the formula in §6 is plain arithmetic. `clip(100, 60, 2147483647, 2147483647)` is
   expected to store `100, 60, 92, 68`. Only one test depends on it
   (`clip: x + w is computed without 32-bit overflow`); the random suite avoids it.

6. **`rect` with `w <= 0` or `h <= 0` draws nothing** ("the outline of that same
   rectangle", and that rectangle is empty).

7. **`flip`: only bits 0 and 1 matter**; `flip = 4` draws like 0, `flip = -1` like 3.

8. **`KEY` values 16 … 254 (only reachable with `poke`) make nothing transparent**: the
   test is `s == KEY` and no 4-bit colour equals them. They are not masked to 4 bits.

9. **`mask` in `tiles()` is used as given**: `(FLAGS[t] & mask) == 0` with `mask = 256`
   skips every tile; `mask = -1` keeps every tile with a non-zero flag byte.

10. **`print`: any UTF-16 code unit outside 32–126 other than 10 is a space**, including
    codes above 255 (`"Ł"` is not folded onto `"A"`). The machine only ever passes
    bytes, so this can matter only to tools that call `Gpu.print` directly.

11. **`Gpu.reset()` writes only PALETTE, REMAP, KEY, CAMERA and CLIP.** It must leave
    VRAM, sheet, map, flags, the reserved register bytes, RNG, FRAME, SAVE, audio and
    program RAM alone (the list in `07-interfaces.md` §2 names only those five).

12. **The space glyph is blank.** §5 does not say so in words; the golden test
    `print(" ", 60, 60, 7)` expects no pixels.

13. **Poked CLIP registers may describe a rectangle that leaves the screen**
    (e.g. `CLIP_X = 250, CLIP_W = 10`). The pipeline of §1 still applies literally:
    `CLIP_X + CLIP_W` is not reduced modulo 256, and the off-screen test still holds.

14. **Huge `tiles()` and `sprite()` block counts must be fast.** §4 says implementations
    "should" skip cells outside the clip rectangle. The performance guards treat
    `tiles(0, 0, 0, 0, 32767, 32767, 0)`, `tiles(…, 1, 2147483647, 0)` and
    `sprite(0, 0, 0, 0, 4096, 4096)` like the 30,000 × 30,000 fill of §2: under 100 ms.

## Performance limit

"Must be fast" has no number in the spec. The guards in `perf.test.js` use 100 ms for
the fastest of five tries; a correct implementation needs microseconds, a loop over the
whole shape needs a second or more.

## What the Gpu did in the open corners when these tests were written

Black-box probes of `src/machine/gpu.js` (commit `72e4a29`), recorded for whoever
settles the questions above. None of this is asserted by a test.

| Question | Observed |
|---|---|
| 1. Are `w`, `h`, `r` clamped to 16 bits? | Yes: `fill(-32768, 0, 65736, 1, c)` and `disc(-32768, 0, 65536, c)` stop where a clamped size would. |
| 2. Are `tiles()` cells past 32767 clamped again? | No: with `x = 32000` the cells keep their 8-pixel spacing past 32767. (The reference model in `tests/spec/gfx/model.js` does clamp again, by calling its own `sprite`; the tests avoid the case.) |
| 3. `print("AB", 40000, 0, 7)` returns | 32779 — the clamped x plus 12. `print("AB", 32760, 0, 7)` returns 32772: the pen is not clamped. |
| 5. `clip(100, 60, 2147483647, 2147483647)` stores | `100, 60, 92, 68` — exact arithmetic, as the test expects. |

## Running a longer soak

`GFX_FUZZ_SCALE=12 GFX_FUZZ_SEED=99 node --test "tests/spec/gfx/differential.test.js"`
runs twelve times as many random cases on different seeds (about a minute).
