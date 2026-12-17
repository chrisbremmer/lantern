# Graphics — reconcile stage (`src/machine/gpu.js`, `font.js`, `tests/unit/gpu/`, `tests/spec/gfx/`)

The implementer and the independent test writer both finished with every test green
(28 golden + 146 unit + 138 black-box). Nothing failed, so there was no failing test
to adjudicate. The work here was the part no test asserted: three corners of
`02-graphics.md` where the Gpu and the black-box reference model **behaved
differently** and both suites steered around the difference. They are settled below;
both models, both suites and the Gpu now agree and assert them.

This file supersedes items 1–3 and the "observed" table of `notes/issues/spec-gfx.md`,
and confirms items 1–2 of `notes/issues/gpu.md`. No change was needed in
`src/machine/gpu.js` or `src/machine/font.js`.

## Settled readings

### 1. Which arguments are "coordinate arguments" — sizes and radii are clamped too

Spec, `02-graphics.md` §1: *"Coordinate arguments are clamped to the range
−32768 … 32767 before use."* It does not list them.

- Reading A (Gpu, and `machine.js`, see `notes/issues/machine.md` item 14): every
  parameter whose kind is `coord` in `src/spec/isa.js` — positions, and also `w`, `h`
  of `fill`/`rect` and `r` of `disc`/`ring`.
- Reading B (black-box model): positions only; `w`, `h`, `r` used as given.

They differ visibly: `fill(-32768, 0, 40000, 1, c)` is empty under A (the rectangle is
x = −32768 … −2) and paints row 0 under B.

**Chosen: A.** `05-syscalls.md` defines the kind: *"`coord` | `int` or `fix` | an
integer; a `fix` is floored"*, and `04-wick.md` calls those parameters *"coordinate
arguments"*; the normative table marks `w`, `h` and `r` as `coord`. The machine already
clamps every `coord` argument before it calls the Gpu, so B could not be reached from
a program anyway. `int`-kind parameters (`sprite` w/h, `tiles` mx/my/w/h/mask, all of
`clip`) are not clamped.

Changed: `tests/spec/gfx/model.js` clamps `w`, `h`, `r`; the differential generators
now produce sizes and radii over the whole 32-bit range.

### 2. Only arguments are clamped — `tiles()` cells are not clamped a second time

Spec, §4: *"otherwise sprite `t` is drawn at `(x + 8·col, y + 8·row)` exactly as
`sprite(t, …)` would."*

- Gpu: the cell position is `clamp(x) + 8·col`, never clamped again.
- Black-box model, and also the implementer's own `SlowGpu` in
  `tests/unit/gpu/support.js`: called their `sprite()`, which clamps its position, so
  every cell past 32767 was drawn at 32767, on top of the previous one.

Visible with a camera within a screen of +32767:
`camera(32667, 0); tiles(0, 0, 32760, 0, 3, 1)` draws three cells side by side at
screen x = 93, 101, 109 (Gpu) or the last two both at x = 100 (models).

**Chosen: no second clamp.** §1 clamps *arguments*; `x + 8·col` is not one. Every
other derived position is already unclamped and uncontested: the far edge of a `fill`,
the second sprite of `sprite(n, 32767, y, 0, 2, 1)`, `print`'s pen. "Exactly as
`sprite(t, …)` would" is read as: same key test, remap and pipeline. Piling tiles up
at the limit is not something anyone could want.

Changed: both models draw cells with an unclamped helper (`spriteAt`); the black-box
`tiles` generator no longer avoids the case; the unit fuzz gained a round with the
camera at both ends of the range.

### 3. `print` — the pen and the result are not clamped after the start

Spec, §5: *"Each character advances the pen 6 pixels."* / *"The result is the pen's x
position after the last character (in the same coordinate space as the `x`
argument)."*

Both sides already agreed in behaviour but the black-box suite did not assert it:
`x` and `y` are clamped (§1), then the pen runs freely. `print("AB", 40000, 0, 7)`
returns 32779 (clamped x + 12), `print("AB", 32764, 0, 7)` returns 32776 and draws
`B` in the cell that starts at logical x = 32770.

Changed: asserted in `tests/spec/gfx/clamping.test.js` and
`tests/unit/gpu/text.test.js`; the differential `print` generator uses any 32-bit
position.

## Where the settled readings are tested

- `tests/spec/gfx/clamping.test.js` (new, 8 tests): hand-derived pictures for all
  three, plus a check that `isa.js` still marks the parameters as this note says.
- `tests/spec/gfx/differential.test.js`: the header no longer lists excluded corners.
  With the old readings put back into a scratch copy of the model, the widened
  suites fail (sizes: fill 17, rect 8, disc 11, ring 7 cases; tiles: 37 cases).
- `tests/unit/gpu/`: `tiles: cells past 32767 …`, `fuzz: every call matches the model
  at both ends of the coordinate range`, `rect, disc and ring: sizes and radii are
  clamped …`, `print: the pen runs past 32767 …`.

## Mutation check of the real `gpu.js`

The test writer's planted-bug check ran against a scratch model, not the real file,
so I mutated the real `src/machine/gpu.js` (in mirrored copies under
`out/gpu-reconcile/`, never in place) and ran the golden, unit and black-box globs
against each mutant: 194 one-line bugs covering every method.

- 188 were caught by at least one suite.
- 6 survived, none of them a real gap: one deliberate no-op control (`+ 0`); one
  badly built mutant (its corrected version was caught); and four that cannot change
  a pixel — starting a clipped leftward line one step early, dropping `fill`'s row
  clamp (rows outside the clip are rejected one level down), and letting `w = 0`
  through `tiles` (its column loop is empty anyway).
- 13 mutants were caught only by the black-box suite. The unit suite now catches them
  too: `point` clamping and off-screen x, `rect`/`fill`/`disc`/`ring` size clamps, a
  ring or disc whose only visible column is the last clip column, `tileSet` above the
  map, a glyph of which only the descender row or last inked column is inside the
  clip rectangle, and `clip` with `x + w` beyond 32 bits.

A 12× soak of the widened differential on two other seeds
(`GFX_FUZZ_SCALE=12 GFX_FUZZ_SEED=99` and `=4242`, about 250,000 calls each) passes.

## For the spec's author (not blocking)

Suggested wording, should `02-graphics.md` be revised:

- §1: "Arguments of kind `coord` (positions, and the sizes of `fill`/`rect` and radii
  of `disc`/`ring`) are clamped to −32768 … 32767 before use. Positions derived from
  them are not clamped again."
- §4: "… drawn at `(x + 8·col, y + 8·row)` with the same transparency, remap and
  clipping as `sprite`."
- §5: "The result is the clamped `x` plus 6 for each character on the last line."

The remaining readings in `notes/issues/gpu.md` (3–13) and `notes/issues/spec-gfx.md`
(4–14) were already the same on both sides and already tested by both suites.
