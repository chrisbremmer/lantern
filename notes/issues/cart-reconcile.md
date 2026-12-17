# Carts and ROMs — reconciliation notes

`src/cart/` with its own tests (`tests/unit/cart/`) and the independent black-box suite
(`tests/spec/cart/`) were written from `docs/spec/06-cart.md` without sight of each
other. This file records where the two readings differed, what was settled and why, and
what changed. Earlier notes: `notes/issues/cart.md` (implementation) and
`notes/issues/spec-cart.md` (tests). Where this file settles a point they left open, or
contradicts them, this file is the current word; the superseded statements are listed
in section G.

When the three globs were first run together nothing failed (538 of 538): the one
disagreement the test writer had reported (A1) had already been fixed in the
implementation. Everything else below was found by reading both against the spec, by a
differential fuzz of the parser and the ROM decoder against the test writer's spec
model, and by mutating `src/cart/` under all three test sets. One of those finds was a
real bug (C1).

Tests for everything settled here: `tests/unit/cart/reconcile.test.js` (the letters
below are in the test names), plus three tests at the end of
`tests/spec/cart/roundtrip.test.js` and one in `tests/spec/cart/build.test.js`.

## A. The reported disagreement

### A1. An indented look-alike of a section line inside `code`

> Sections start with a line of exactly `== name ==`. — 06-cart.md §1
>
> In every section except `code`, blank lines and lines starting with `;` are ignored
> (comments), and leading/trailing spaces on a line are ignored. — 06-cart.md §1
>
> Wick source, verbatim — 06-cart.md §1, `code`

The first parser reported `   == map ==` inside a block comment in the code as a
malformed section line, and `serializeCart` refused a cart object whose code held such a
line. The test was right. The implementer fixed both before this stage (commit
`94b5e95`): in `code` only an exact section line ends the section; everything else is
code. Outside `code` a look-alike is still an error that says what to write, because
there it can be nothing else (no data line starts with `==`).

### A2. An exact section line with an unknown name inside `code`

> the lines up to the next section line (or end of file) — 06-cart.md §1, `code`
>
> An unknown or repeated section is an error. — 06-cart.md §1

`== notes ==` alone on a line ends the code and is the "unknown section" error, even
inside a block comment. Both sides read it this way independently. A "name" is a word
of letters, digits, `_` or `-` starting with a letter; `== two words ==` or `== 9 ==`
in code is code.

## B. Silent differences (no test looked)

Found by running 90,000 mutated carts through `parseCart` and through the test writer's
model. In every case the two agreed on the bytes when both accepted the text.

| # | Corner | Parser | Test writer's model | Settled |
|---|--------|--------|---------------------|---------|
| B1 | Song rows 64–255 (`start=64`, `loop=255`) | error | accepted up to 255 | 0–63; `0xFF` only as `loop=none` |
| B2 | Song line without `start` or `end` | error | 0 | required; only `loop` is optional |
| B3 | A key twice on one line (`0: wave=1 wave=2`), a header key twice | error | last wins | error |
| B4 | A space inside a map cell (`010 1..01`) | error | accepted (all spaces dropped) | error |
| B5 | Trailing code lines of only spaces or tabs | removed | kept (only empty lines removed) | removed |
| B6 | Wider gaps (`#  1`, `@  2 1`, `C-4  0 f`, `1 : 01`) | accepted | error | accepted |
| B7 | `== sp#ites ==` inside code | code | unknown section | code (see A2) |
| B8 | `;` line in the header | error | a key named `; …` | error |

**B1.** The spec says only "rows in decimal" (06-cart.md §1, `songs`). A row is a row of
the order list, which has 64 (03-audio.md §1: "64 × 4"; "`start` row, `end` row
(inclusive), `loop` row (`0xFF` = stop at the end instead of looping)"). So `start`,
`end` and `loop` are 0–63 and "no loop" is written `none`, never `255`. The same rule
makes a cart object with a song byte of 64–254 (or `start`/`end` of 255) one that
`serializeCart` refuses, like a `wave` above 5.

**B2.** "`loop` may be `none` […]; omitting `loop` also means none." Only `loop` is said
to be optional.

**B3.** The format gives each key one value. A second value on the same line is treated
as a slip, not as an override. This is deliberately different from a whole line or
block that defines the same index again (sprite, flag, instrument, pattern, song):
that is accepted, the later one wins, and `warnings` says so.

**B4.** "each two hex digits, or `..` for 0, with optional spaces between cells": between
cells, not inside one.

**B5.** "with trailing blank lines removed": blank is empty or white space only, the
same meaning as in "Blank lines are ignored" for the header and the data sections.

**B6.** The spec shows single spaces and nowhere says more are an error; refusing them
would reject carts for no benefit. Numbers are digits only (`0x3`, `3.0`, `+3` are
errors), as "decimal" says.

**B8.** The comment rule is given for sections only, and a header line is `key: value`.

For ROM files the decoder is stricter than the model in four ways, all kept: unknown
section ids, sections that share bytes, sections that start inside the header or the
table, and text sections that are not UTF-8 are rejected. The spec's list of rejections
(§4, last paragraph) does not name them; none can come from `encodeRom`.

## C. The round trip

### C1. Carriage returns at the end of a code line — a bug, fixed

> Lines end in `\n` (a `\r` before it is ignored). — 06-cart.md §1
>
> for every valid cart object `c`, `parseCart(serializeCart(c)).cart` deep-equals `c`.
> — 06-cart.md §2

One `\r` is ignored, so the text `x\r\r\n` is the code line `x\r` (the implementer's test
"only one \r before the line end is ignored" pins this, and it is what the sentence
says). But `serializeCart` dropped every `\r` at a code line end. Two consequences,
neither covered by a test (the fuzz in `serialize.test.js` inserts `\r\n` but never
lands a second `\r` before a line end inside code):

1. `parseCart(serializeCart(c)).cart` differed from `c` for a cart that `parseCart` had
   just returned.
2. Worse, for the file

   ```
   lantern cart v1
   == code ==
   /*
   == sprites ==␍␍
   */
   ```

   `parseCart` succeeded (the line is `== sprites ==\r`, not exactly a section line, so
   it is code) and `serializeCart` of the result **threw** ("code line 2 would be read
   as a section line"). A cart could be loaded and then not saved.

The spec's two sentences leave one consistent behaviour: a code line that ends in `\r`
is something the text format can hold, so the cart is valid and has to be written back
as it is. `serializeCart` now writes such a line followed by one more `\r` and the
`\n` (reading removes exactly that one), and `validateCart` tests the line as it is.
Every cart `parseCart` returns now round-trips exactly — checked on 1,500 mutated carts
with carriage returns in the mix, on 800 random code strings, and on the 90,000 carts
of the differential fuzz (about 16,600 of which parse).

What this changes for callers: a cart object whose code has `\r\n` line ends used to be
saved with `\n`; it is now saved faithfully (`\r\r\n` in the file). It compiles to the
same bytes either way, because `\r` is white space to the Wick lexer. An editor that
wants `\n` in the file should normalise its text before putting it in `cart.code`.
Trailing blank lines in code and padding or line breaks in header values are still
normalised on writing: no text can hold those.

The implementer's test "harmless differences are normalised, not refused" expected the
old behaviour for `\r`; it was changed (and renamed) with the two sentences above
quoted next to it. One refusal case (`'== flags ==\r\n'` as code) became an acceptance
case for the same reason.

### C2. Header keys that look like numbers

> then extra keys in insertion order — 06-cart.md §2

`meta` is a plain object, and JavaScript lists integer-like keys (`2`, `10`) first and
in numeric order whatever the insertion order. So for such keys the order in the file
is not kept (`zeta, 10, 2` is written as `2, 10, zeta`). Deep equality, and therefore
the round trip, still holds, and the written text is a fixed point. Nothing to fix
short of changing the shape of `meta`; pinned so that it is not a surprise.

## D. The builder

### D1. Cart errors come alone

> errors are compiler Diagnostics (with stage: 'compile') or cart errors (stage: 'cart')
> — 07-interfaces.md §7

The spec does not say whether the code is compiled when the cart does not parse. The
implementation first reported both, the black-box suite first required cart errors
only, and each then moved towards the other. Settled as: the code is compiled only when
the cart parses, so a failed build has errors of one stage. Reason: when the sections
of a cart cannot be trusted, neither can the extent of its code, and compile errors
about the wrong text bury the real mistake. The black-box test that tolerates both
outcomes was left as it is, and a test of its own now states the decision.

`codeStartLine` on a build result (an addition to §7) is 1 when the cart did not parse.

## E. Found by mutating the code

Every comparison, boolean operator, small constant, `± 1`, `continue`, `.trim()` and
`!` in `src/cart/` was mutated one at a time in a private copy of the tree
(`out/cart-reconcile/automut.mjs`; 843 mutants: 652 in `text.js`, 167 in `rom.js`, 24 in
`build.js`) and the three test sets were run against each mutant.

- Before this stage's tests: 753 killed, 90 survived.
- With them: 796 killed, 47 survived. (One full run with the first batch of new tests
  gave 784; the 12 survivors pinned after that were re-checked one mutant at a time
  against `reconcile.test.js` and all 12 were killed.)

The survivors that were real gaps in the tests, all in behaviour the implementation
already had right, are now pinned (tests E1–E3 and F1–F13):

- ROM: only the asset sections are trimmed (source text ending in NUL characters is
  kept); a one-byte section inside another is an overlap; a zero-length entry never is;
  decoded `meta` is an ordinary editable object.
- Header lines of only white space are blank; a code section of only blank lines is
  empty code.
- Exactly 100 problems are listed without the closing note (a mutant crashed there);
  `validateCart` stops at 100 too.
- `# 0 1x0` is refused like `# 0 0x1`.
- One warning per redefining sprite block, not one per sprite.
- After a malformed `@` line the rows under it are skipped until the next `@`.
- A bad pattern header is one error with or without rows under it.
- More than 72 order rows is still one error (a mutant wrote past the songs table and
  threw); a malformed order line still takes its row.
- A line with an error defines nothing, so a correct line for the same index after it
  is not reported as a redefinition; a refused header line or `key=value` token is not
  judged a second time; rows beyond a full sprite or pattern block are reported once.
- A one-row pattern with speed 0 is refused by `validateCart`.
- `codeStartLine` of a failed build.

The 47 that remain:

- 29 cannot change any result (for example a loop that reads one byte past an array and
  gets `undefined`, a default that is overwritten before use, the `asset` flag on
  sections that are never trimmed, a tie-break in a sort that is stable anyway);
- 10 change only the wording of a message, which of two messages a malformed line
  gets, or the `section` label of an error about a malformed section line;
- 3 change bytes written into a cart that is already being rejected;
- 5 are the `E_INTERNAL` path of `buildCart`, which runs only if the compiler breaks its
  promise not to throw and cannot be reached from a test without replacing the
  compiler.

## F. For the spec's author

Not blocking; each has a reading in place and a test.

1. **§4, CRC.** "CRC-32 […] of every byte after this field" leaves bytes 4–11 (version,
   section count, the three entries) unprotected: a damaged entry address decodes
   silently, and a section count that got smaller silently drops sections. Implemented
   as written. Suggested: include bytes 4–11.
2. **§2, "valid cart object".** Only two kinds of inexpressible bytes are named. The
   full list the implementation uses is in `validateCart` (`wave` > 5, `sustain` > 15,
   pattern speed 0 with rows or rows with length 0, note bytes > 97, instrument or
   volume on an empty or note-off row, order entries 48–254, song rows 64–254, an exact
   section line in the code, header keys the header cannot hold). For `code` and header
   values, "valid" also has to mean no trailing blank lines and trimmed single-line
   values; those are normalised on writing instead of refused.
3. **§1, `songs`.** "rows in decimal" has no range, and nothing says `start`/`end` are
   required (B1, B2).
4. **§1, line ends.** "a `\r` before it is ignored" does not say what a second `\r` is.
   Read literally (C1). If the intent is "any `\r`s before `\n`", `splitLines` and
   `codeLine` in `text.js` are the two places to change.
5. **§2, "insertion order"** cannot hold for integer-like extra keys (C2).
6. **§2, canonical text.** Not stated: the blank line after the header, `key:` for an
   empty value, lower-case hex outside sprites, the order of instrument keys, two-digit
   order entries. Both sides chose the same (the spec's own examples), and
   `tests/unit/cart/serialize.test.js` compares the whole text.
7. **§1.** Not stated: whether the same sprite, flag, instrument, pattern or song may
   be defined twice (allowed, later wins, warning); whether a key may repeat on a line
   (error, B3); comments in the header (error, B8); an `@` outside the map with no rows
   after it (error at the `@`).
8. **§4.** Unknown section ids, overlapping sections and sections inside the header are
   not in the list of things `decodeRom` rejects (they are rejected). "omits empty
   sections" is read as every section, including `code`, `data` and an empty `source`.
9. **07 §7.** Whether a cart that does not parse is still compiled (D1). The extra
   fields `warnings` on `parseCart`, `codeStartLine` and `cartLine`, `code`, `col`,
   `section` on build diagnostics, and the exports `validateCart` and `noteName`, are
   additions the CLI already uses.

## G. Statements in the earlier notes that no longer hold

- `notes/issues/spec-cart.md`, "Disagreement with the implementation (1 failing test)":
  fixed; the test passes (A1).
- `notes/issues/spec-cart.md`, "Song rows […] the tests only reject values that cannot
  fit a byte" and "Whether compile errors may be reported alongside cart errors is left
  open": settled (B1, D1).
- `notes/issues/cart.md`, "Normalised instead of refused": `\r` before a line end in
  `code` is no longer dropped, and the "one curiosity" about `\r\r\n` is gone — the
  round trip is exact for everything `parseCart` returns (C1).
- `notes/issues/cart.md`, the list of what `validateCart` refuses: "a code line that
  would be read as a section line" now means exactly `== name ==`, without looking past
  a trailing `\r`.
