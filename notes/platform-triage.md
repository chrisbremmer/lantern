# Platform triage of the launch games' reports

Every item in `notes/issues/game-*.md` (16 files; Paper Boat reported nothing),
reproduced and classified. Written by the platform engineer, 2026-12-17.

**Classes.** *Bug*: behaviour that contradicts `docs/spec/` or the tool's own documented
contract. *Convenience*: works as specified, but a tool or message could help more.
*Guide*: works as specified, and the guide misled or was silent; the guide is fixed.
*Spec question*: needs the architect; nothing changed in language or machine.

**Headline.** No report shows the machine, the compiler or the cart format contradicting
the spec. One tool bug: `run --strip` named its file differently from what its help
promises. One tool weakness was fixed: `run --text` dropped letters that a sprite touched.
Two cart error messages and two tool reports (`sound`, `verify`) now explain themselves,
and the guide covers everything else that cost game makers time. Two language and machine suggestions go to the
architect. Every game builds and plays exactly as before (see "Verification").

## Items

| # | Report | Reproduced | Class | Action | Guarded by |
|---|--------|------------|-------|--------|------------|
| 1 | ember-run: `run --strip 10:45:3` writes `strip-10-43.png`; help says `DIR/strip-FROM-TO.png` | yes, exactly as reported | **Bug** (tool against its own help; 07 §9 does not define `--strip`) | File named from the FROM and TO asked for (`strip-10-45.png`). New `parseStripRange()` in `src/host/strip.js`. Guide §7 names the file. | `tests/unit/host/triage.test.js` |
| 2 | moth-patrol: `--text` drops the "A" of "HOLD A FIRE" while a moth passes | yes (tick 100). Cause: the moth's colour-4 outline touches the column left of the A, and the reader rejected any glyph with its colour on its left edge | Convenience (the reader's doc comment stated this limit) | A **letter or digit** rejected only for that reason now counts when it lines up on the 6-pixel grid of another letter or digit of its colour on the same row, within 3 cells. Punctuation is not rescued: allowing it turned shapes into `--  -` and `'  '` runs. Guide §7 states both limits. | `tests/unit/host/triage.test.js` (old reader reads `HOLD   FIRE` on the test cart) |
| 3 | glow-worm: `--text` shows `'''` on the title, where nothing was printed | yes, `@(65,22) c0: '''` | Guide (a block title's gaps really have the apostrophe's shape) | No tool change: telling such shapes from real punctuation would also drop real text. Guide §7: the screenshot wins when they disagree. | - |
| 4 | drumlight: `MUSIC_ROW` changes one tick before the new row's notes sound | yes: the update of tick 14 sees row 1 and pattern 1, and the level rises from tick 15 | Guide. It follows from 01 §3 (the sound chip steps after `update`/`draw`) and 03 §3 (the order row advances at the end of the old row's last tick) | Guide §5.6, "Timing, to the tick": what `MUSIC_ROW`, the pattern byte and the row byte show, and when | `tests/integration/music-sync.test.js` |
| 5 | drumlight: `lantern sound` gives ~200 "volume 0" warnings for deliberately silent chart patterns | yes, 201 warnings | Convenience | One warning per pattern: all-silent patterns get one line that says this is fine for data; mixed patterns list their rows; a single note keeps the old message. Drumlight now shows 16. Guide §5.6. | `tests/unit/host/triage.test.js` |
| 6 | deepvault, dusk-and-dawn, ember-run: no way to take the address of a global array for `memcpy`/`peek` | yes (`&` on an array is an error, per 04 §3) | **Spec question** Q1; Guide | Guide §3, "The address of a global array": the layout rule, constants, a power-on check, and the `; globals` table at the end of `lantern disasm` (already there; nobody knew). The snippet was run: the copy lands, `marks` sits at `0xa000`. | `tests/integration/guide.test.js` compiles the snippet |
| 7 | dusk-and-dawn: a program cannot read its cycle count | yes (no such register in 01 §1) | **Spec question** Q2; Guide | Guide §4: count work units, calibrate with `lantern profile` | - |
| 8 | bit-garden: globals laid out from `0x8000`, VRAM nibble order | works as specified | Not a defect | Covered by item 6's guide section | - |
| 9 | bit-garden: `--save FILE` writes back after each run, so scripts must recreate it | yes; the help says so | Guide | Guide §8 "Save memory in scripts", §9 | - |
| 10 | hollow-golf: `--shot` is 3× by default; use `--scale 1` for coordinates | yes; the help says so | Guide | Guide §1 and §9 | - |
| 11 | hollow-golf, lamplighter: `step` is reserved, even as a field or local | yes (`E_SYNTAX` for a field, with a clear message) | Guide (already covered; extended) | Guide §3 mentions fields | - |
| 12 | hollow-golf: comparisons bind looser than `&`/`|` | as specified | Already in guide §3 | none | - |
| 13 | kiln-breaker, starwell: `demo:` lines of 5–9 KB | yes; nothing in 06 or 07 limits them | Guide; note for the web team (a viewer may want to show them shortened) | Guide §6: demos may be long | - |
| 14 | kiln-breaker: no trailing `; comment` on a map row | yes, in every data section; the errors named the wrong thing (`";" has an odd number of characters`) | Convenience (the spec allows only whole-line comments) | Every error on a data line that holds a `;` now adds: *A ";" starts a comment only at the start of a line: move the comment to a line of its own*. Carts are rejected exactly as before. Guide §6. | `tests/unit/cart/hints.test.js` (all seven data sections) |
| 15 | lamplighter: `--strip` wants `FROM:TO:STEP`, `--shot` takes commas | yes; the error already says "write FROM:TO:STEP" | Guide | Guide §7 and §9 say "colons". No second syntax added. | - |
| 16 | lumen-racer: a user function may not be called `load` | yes, `E_REDEFINED` with a clear message | Guide | Guide §3 names the usual collisions (`load`, `save`, `tile`, `music`, `print`), with a failing snippet | `tests/integration/guide.test.js` |
| 17 | lumen-racer: `verify` reports the busiest tick even when it is tick 0 (`init`) | yes, "peak 100% on tick 0" | Convenience | The note now reads *the busiest tick (0, which runs init) uses N% … harmless*. Guide §4. | `tests/unit/host/triage.test.js` |
| 18 | moth-patrol: a `for` `step` must be a constant | yes, `E_CONST` (04 §4) | Guide | Guide §3 Loops: failing snippet and the `while` version | `tests/integration/guide.test.js` |
| 19 | night-market: a pattern row's instrument is one hex digit; `10` fails | yes | Convenience; Guide | The error for `10`–`15` now says *instrument 12 is written "c" here*. Guide §6.4 sets out the bases: decimal in `instruments`, hex digit in pattern rows, decimal in order rows. | `tests/unit/cart/hints.test.js` |
| 20 | night-market: bot-recorded scripts break when update logic or `rnd()` use changes | yes, by design (determinism) | Guide | Guide §8 | - |
| 21 | signal-fire: `read()` returns `bool` as `true`/`false` | yes (`watch.js` documents it) | Guide | Guide §8 lists what `read()` returns for each type, including the 64-element array cap | - |
| 22 | signal-fire: `lantern sheet` draws the default palette | yes | Guide | Guide §7. A `--palette` option for `sheet` was not added: it would need the run-time palette, which only a run knows. | - |
| 23 | starwell: `lantern sound` flags every major seventh | yes, by design (`songClashes`, interval 11) | **Guide misled**: it said only "a semitone apart" | Guide §5.6: semitones and major sevenths (and octave displacements) are flagged, with what to do | - |
| 24 | wick-and-wax: `--watch best[0]` must be quoted in zsh | yes (shell globbing) | Guide | Guide §1 and §9 | - |

## Questions for the architect

**Q1. Address of a global array.** Three games (Deepvault, Dusk & Dawn, Ember Run) copy
big arrays with `memcpy` and hard-code their addresses from the layout rule of
04-wick.md §3. That works, but it breaks silently when someone adds a global above the
array. Options: an intrinsic `addr(a)` that is a constant `int` (the address is known at
compile time); or `&a` on a global array giving its address as an `int`. Either is a
compiler-only change with no machine impact. Until decided, guide §3 gives the idiom with
a power-on check.

**Q2. A readable cycle counter.** Dusk & Dawn spreads an AI search over frames and has
to calibrate a work-unit budget by hand with `lantern profile`. A read-only register in
the reserved part of `0x7100–0x71FF` with the cycles used so far this tick would let
time-sliced work adapt. It is a machine change, but deterministic (cycles are part of
the machine state). Low priority: the workaround is in guide §4.

Not questions, recorded for completeness: the constant `for … step` (04 §4), whole-line
comments only (06 §1), and the unlimited `demo:` length are deliberate as far as the spec
reads, and nothing needs deciding.

## Out of my lane

- **`games/index.json` is stale.** Two tests in `tests/unit/web/` fail before and after
  my changes ("the index committed in games/ is what the script generates…" and "every
  entry of games/index.json matches the header of its cart"). Dusk & Dawn's `poster:`
  and `demo:` changed after the web team last regenerated the index. The index is
  written by the web integration with `node scripts/build-library.js` (commits "web
  integrate: games/index.json regenerated"), so regenerating it is theirs. I did not
  touch `games/`. Once it is regenerated, the suite is green.

## Verification

- **Games unchanged.** Before any change I archived `HEAD` and fingerprinted all 17
  games and 11 examples. For each: ROM bytes, warnings, the poster frame (also written
  as a PNG at scale 1), a hash of every presented frame and palette over 3,600 ticks of
  the demo, final RAM, the cycle count, the audio at 8 kHz, and the trace count. After
  all changes, the same script with the new `src/` on the same cart files: **28 of 28
  identical, every poster PNG byte-identical.**
- **Text reader on real frames.** Old and new `screenText` compared on every game's
  frames every 30 ticks of the demo (2,040 frames): 11 frames differ, all by *added*
  letters or digits (`REAT` → `GREAT`, `0` → `40`, `+  0` → `+ 00` where the screen
  shows `+100`); no character was lost. A first version that also rescued punctuation
  added 545 spurious characters and was narrowed before committing.
- **Each regression test fails on the old code.** The text test cart reads `HOLD   FIRE`
  with the old reader. Item 1 was reproduced before the fix. Items 5 and 17 assert
  messages that did not exist before.
- `node --test tests/games/library.test.js`: 52 of 52 pass.
- `npm test`: before my changes 4,814 tests, 4,812 pass, 2 fail. After them 4,827
  tests, 4,825 pass, 2 fail. The same two tests fail both times: the stale
  `games/index.json` above. My 13 new tests pass: `tests/unit/host/triage.test.js` (4),
  `tests/unit/cart/hints.test.js` (3), `tests/integration/music-sync.test.js` (2), and
  4 new guide snippets in `tests/integration/guide.test.js`.
