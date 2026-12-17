# Graphics hardware and font (`src/machine/gpu.js`, `src/machine/font.js`) — spec notes

> **Read `gpu-reconcile.md` with this file.** These are the author's notes from before the two
> sides were reconciled. Where `gpu-reconcile.md` says something different, it is
> the current word. The open questions from every area are collected in
> `notes/core-report.md`.

Places where `docs/spec/02-graphics.md` could be read two ways, and what the `Gpu`
does. None of them blocked the work. They agree with the readings recorded
independently in `notes/issues/spec-gfx.md` and `notes/issues/machine.md` (item 14),
and each is covered by a test in `tests/unit/gpu/`.

## Clamping

1. **Which arguments are "coordinate arguments" (§1).** Taken to mean every parameter
   whose kind is `coord` in `src/spec/isa.js`: the positions of all drawing calls, `w`
   and `h` of `rect`/`fill`, `r` of `ring`/`disc`, and `camera`. So
   `fill(-32768, 0, 70000, 5, c)` has its width clamped to 32767 and never reaches the
   screen. `int`-kind parameters are used as given: `sprite`'s `w`/`h`, `tiles`'s
   `mx`/`my`/`w`/`h`/`mask`, and all four of `clip`. (For `sprite` and `tiles`
   clamping the sizes could not change a single visible pixel, so this only matters
   for `clip`, see 3.)
2. **Only arguments are clamped, not positions derived from them.** `print`'s pen may
   run past 32767 and its result is `clamp(x) + 6 × characters on the last line`;
   a `tiles` cell is drawn at `clamp(x) + 8·col` even when that exceeds 32767. Both
   are visible only with a camera parked within a screen of the +32767 edge.
3. **`clip` follows its formula literally**, with exact arithmetic and no clamp
   first: `clip(-100000, 0, 100050, 10)` stores `0, 0, 50, 10`, and
   `clip(2147483647, 0, 2147483647, 1)` stores `192, 0, 0, 1` (no 32-bit wrap).

## Shapes

4. **`rect` with `w <= 0` or `h <= 0` draws nothing**, like the `fill` whose outline
   it is.
5. **`line` is clipped without walking in from far away.** The spec's error term
   depends only on how many x and y steps have been taken, so the Gpu jumps to the
   first step inside the clip rectangle and continues with the loop exactly as
   written. `tests/unit/gpu/fuzz.test.js` and `primitives.test.js` compare this with a
   literal walk of the whole line, including end points at ±32768.

## Sprites, tiles, text

6. **`flip`**: only bits 0 and 1 are looked at.
7. **A flipped block that hangs off the sheet** keeps the mirrored layout: the
   on-sheet sprites land on the far side of the block and the off-sheet part is a
   hole (`sprite(15, x, y, 1, 2, 1)` draws sprite 15 mirrored at `x + 8`).
8. **`KEY` is compared as a whole byte** (`s == KEY`). A poked value of 16 … 254
   matches no colour, so nothing is transparent; it is not masked to 4 bits.
9. **`tiles` uses `mask` as given**: a non-zero mask with no bit in 0 … 7 skips every
   tile.
10. **`print` works per UTF-16 code unit**: anything outside 32–126 other than 10 is a
    six-pixel space, including codes above 255. (The machine only passes bytes.)
11. **A poked CLIP rectangle that leaves the screen** is simply cut to the screen;
    `CLIP_X + CLIP_W` is not reduced modulo 256.

## Font

12. **Row 6 of the cell is in use** by descenders (g j p q y), the tails of `,` `;`
    and `Q`, the underscore, and the full-height `( ) { } | $ @`. §5 only requires the
    rightmost column and the bottom row (row 7) to be blank, and they are for every
    glyph (`tests/unit/gpu/font.test.js`).
13. **Metrics**, for anyone laying out text: cap height 6 (rows 0–5), x-height 5
    (rows 1–5), baseline on row 5, one row of descender. A rendered specimen is kept in
    `tests/unit/gpu/font-specimen.txt`; regenerate it with
    `node tests/unit/gpu/font-specimen.js --write` after touching the artwork (a test
    fails if it is stale).
