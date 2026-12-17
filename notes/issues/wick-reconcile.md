# Wick — reconciliation of compiler, unit tests and black-box tests

Stage: after the compiler (`src/wick/`, notes in `wick.md`) and the independent
black-box tests (`tests/spec/wick/`, notes in `spec-wick.md`) were both finished.
This file records what disagreed, who was right according to `docs/spec/`, and the
readings chosen where the spec does not decide. It supersedes `wick.md` items 28 and
30 where they differ, and closes `spec-wick.md` item 1.

## 1. The one failing test: `debug.lines` and statements with no code of their own

Test: `tests/spec/wick/debug.test.js`, "debug.lines has an entry for statements that
are only a jump, too". The compiler had no entry for the `continue` in
`if n == 1 { continue }` (folded into one conditional jump) nor for a `loop {` header
(its entry was overwritten by the first statement of the body, which starts at the
same pc).

Deciding sentence, 07-interfaces.md §5:

> `lines: [[pc, line, col], …],          // one per statement start, ascending pc`

**The test is right; the compiler was changed.** `break`, `continue` and `loop` are
statements (04-wick.md §4), so each has an entry.

- Every compiled statement now has its own entry, bare blocks included. A statement
  that needs no instruction of its own (a `loop` header, a bare `{`, an `if` whose
  condition is a compile-time constant) shares the pc of whatever comes next.
  **"Ascending pc" is therefore not strictly ascending**: several entries may have the
  same pc. For a pc → line lookup, take the last entry at or before the pc (the
  innermost statement); `src/host/report.js` already does.
- `if c { break }` / `if c { continue }` are no longer folded into a single
  conditional jump. The inner statement keeps a `JMP` of its own, so its address is
  reached only when the statement really runs and a breakpoint on it means what it
  says. Cost: three bytes, and one cycle when the branch is taken.
- Still true from `wick.md` item 30: there are a few entries beyond one per statement —
  the function header (at `ENTER`), the closing `}` (at the implicit return) and the
  test / increment of `while` and `for` (a second entry for the loop's own line).

### Left open by the spec, reading chosen

- **Statements that are compiled away have no entry.** In `if false { trace(1) }` the
  `trace(1)` has no code and so no address; giving it the pc of the next statement
  would make a breakpoint on it fire for code that is not it. The `if` itself has an
  entry. (07 §5 could say: "one per statement that is compiled".)
- A statement with no code that is the last one of a block (`if c { trace(1); { } }`)
  shares the pc of the code after the block, which also runs when the block is skipped.

## 2. Found while reading the compiler against the spec (no test covered these)

All fixed in `src/wick/`, each with a unit test.

1. **Fix literals were rounded from a double.** 04 §1: "Raw value is
   `round(value × 65536)`." A literal just below a rounding tie, such as
   `0.0000076293945312499999999999`, is the same double as the tie and was rounded up
   to raw 1; exactly it is raw 0. The lexer now rounds from the decimal digits (a tie
   rounds up). Nothing changes for literals anyone would write by hand.
2. **Comparing two constant strings was `E_CONST`.** 04 §3: "A string literal is a
   constant expression of type `str`" and constant expressions "may use … the operators
   of §5"; §5: `==`/`!=` on two `str`s "compares addresses". `const SAME = A == "moth"`
   is now a constant (equal literals share one address, see `wick.md` item 14).
3. **Copying a whole struct or array gave two diagnostics** (`E_LVALUE` at the target
   and `E_TYPE` at the value) for one mistake; 04 §8 asks for *independent* errors. Now
   one `E_LVALUE` at the target. An unrelated mistake on the right side is still
   reported.
4. **256 parameters gave two `E_LIMIT`s** (parameters, then slots). Now one.

Checked and found consistent with the spec, with tests added where there were none:
code of exactly 65,536 bytes compiles and runs and one byte more is `E_LIMIT`
(04 §7: "Code larger than 65,536 bytes … is `E_LIMIT`"); jumps across almost the whole
code ROM.

## 3. New test: control flow against a reference interpreter

`tests/unit/wick/flow-fuzz.test.js` generates random programs (nested blocks,
if / else if / else, `while`, `loop`, `for` with steps of both signs, `break`,
`continue`, `return`, shadowing `let`s, compound assignment to locals, globals and
array elements, short-circuit conditions, calls), runs them on the machine with and
without bounds checks, and compares the trace with a small interpreter written from
04 §4–§5. 400 programs by default; `WICK_FUZZ_SEED` / `WICK_FUZZ_SCALE` change that.
It was run at three other seeds with 2,000 programs each without a difference.

To check that it can fail, 19 bugs were planted one at a time in a copy of the
compiler (wrong `continue` target in `for` and `while`, wrong `break` target, missing
jump over `else`, wrong constant-`if` branch, broken short circuit, wrong sign test
for negative steps, bounds evaluated in the wrong order, a block reusing a live slot,
an unzeroed `let x: int`, a `let` visible in its own initialiser, …). 17 made the file
fail. The two that survived change nothing observable: reading a local before or after
the right side of `x += e` (nothing in `e` can change a local), and never releasing
slots at the end of a block.

## 4. Readings both sides already share (unchanged, listed so they are on record once)

These are in `wick.md` / `spec-wick.md`; the unit tests, the black-box tests and the
compiler agree on all of them, and none contradicts a spec sentence:

- Top-level `const` / `var` need a newline or `;` after them, although the grammar
  (`program = { NL | topdecl }`) shows no separator.
- "Declared before use" is textual, also for uses inside function bodies; two structs
  cannot refer to each other through `ref` (the second is not declared yet).
- `for` bounds must be `int`; a `fix` step or array size is `E_CONST`.
- Constant `&&` / `||` short-circuit, so `false && 1 / 0 == 0` is `false`, not `E_CONST`.
- `print(bool, …)` is `E_TYPE`; `trace(bool)` uses `trace_int`.
- A user function may be called `print_int` etc. (05 §1: "the underscore names are not
  callable", so they are not built-in function names).
- `-32768.0` cannot be written as a literal (`32768.0` is `E_CONST` before the minus
  applies); a literal below 32768 whose raw value rounds to 2^31 is the largest fix.
- `int(x)` alone on a line is accepted as a call statement (it does nothing).

## 5. Other areas

No bug in another area's files was found. `src/host/report.js` (`locate` and the
listing) was read to make sure repeated pcs in `debug.lines` are handled: they are.
After the changes above, `tests/conformance/*`, `tests/unit/host/*`, `tests/unit/cart/*`
and `tests/spec/cart/*` were run as a cross-check: 885 pass, 0 fail.
