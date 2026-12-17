# Carts and ROMs — the spec revisions after the design review

Two sentences of `docs/spec/06-cart.md` changed (`git diff 7d829f1 HEAD -- docs/spec/06-cart.md`).
This file says what was changed for them in `src/cart/`, what was assumed where the new
text is silent, which tests moved, and what is left for others. Earlier notes:
`notes/issues/cart-reconcile.md` (C1 and F1, F4 are the two questions the review
answered). Where this file contradicts the earlier ones, this file is the current word;
the superseded statements are listed in section 5.

## 1. §1 — any number of `\r` before a line feed is ignored

> Lines end in `\n` (any `\r` characters directly before it are ignored).

Before: "a `\r` before it is ignored", read as exactly one.

**Reading (`splitLines` in `src/cart/text.js`).** Every `\r` at the end of a line is
dropped before anything looks at the line, so `x\n`, `x\r\n` and `x\r\r\n` are the
same line everywhere: line 1, header lines, section lines, code. A `\r` followed by
anything else (`a\rb`, `x\r \n`) is text, as before.

Consequences that are new:

- `== sprites ==\r\r\n` is exactly a section line, in `code` too. It used to be the code
  line `== sprites ==\r`.
- No cart that `parseCart` returns has a code line ending in `\r`.

**Writing (`serializeCart`).** The canonical text has plain `\n` line ends. A cart
*object* whose code has `\r` at the end of lines (an editor put CR LF text into
`cart.code`) holds something no text can express any more, like trailing blank lines.
It is **normalised, not refused**: those `\r` are left out on writing, then trailing
blank lines are removed. `\r` inside a line is kept. This undoes the reconciliation
change C1, which wrote such a line as `x\r\r\n` to keep it.

**Validation (`validateCart`).** A code line is judged as it will be written: the line
`== flags ==\r` in a cart object would reach the file as a section line, so it is
refused ("would be read as a section line"); the message quotes the line as it is in
the object. It used to be accepted as code.

### Assumed, because the sentence does not say

1. **The end of the file ends the last line.** A file whose last line has no `\n` but
   ends in `\r` characters (`…}\r\r` at end of file) loses them too. Strictly those
   `\r` are not "directly before" a `\n`. Read this way because (a) the old code
   already dropped one `\r` there and a test pinned it, (b) otherwise a cart parsed
   from such a file would have a code line ending in `\r`, which the canonical text
   cannot hold, and the round trip of §2 would fail for a cart `parseCart` itself
   returned. Pinned in `tests/unit/cart/parse-structure.test.js` ("the end of the file
   ends the last line"); the black-box suite does not test it.
2. **Normalise rather than refuse** a cart object with `\r` at code line ends (above).
   §2 only speaks of valid cart objects. The black-box test accepts either a refusal or
   a text without those `\r`; the unit tests pin the normalisation.
3. `buildCart(text)` still stores the text it was given as `rom.source`, with its
   `\r`s ("rom.source is the cart text", 07 §7). Line numbers are the same either way.

## 2. §4 — the checksum covers header bytes 4–11

> CRC-32 (IEEE, as in zip/PNG) of bytes 4–11 followed by every byte after this field

`src/cart/rom.js` is the only place in the repository that computes or checks this
checksum (`src/host/png.js` has its own CRC-32 for PNG chunks; nothing else reads or
writes byte 12 of a ROM). New exported helper `romChecksum(file)`: one CRC-32 run over
bytes 4–11 and then bytes 16 to the end. `encodeRom` stores it, `decodeRom` compares
it. `crc32(bytes, start, end)` is unchanged.

- The magic (bytes 0–3) and the checksum field itself are not covered. The magic has
  its own check.
- Order of checks in `decodeRom` is unchanged: text cart, length, magic, version,
  section table fits in the file, checksum, sections. So a changed version byte is
  reported as an unsupported version and a count that points past the end of the file
  as "cut short"; every other change in bytes 5–11 is a checksum mismatch.
- **ROM files written before this change are refused** (their checksum leaves the
  header out). The format version is still 1, as the spec has it. For that one case
  the message says so: "the file was written by an older build of Lantern, whose
  checksum left out the header; build the cart again". The test for it costs one extra
  CRC pass, only when the checksum is already wrong. No `.rom` file in the repository
  is affected (`tests/unit/browser/fixtures/sample.rom` is 8 bytes of filler for a
  MIME-type test, not a ROM).

## 3. A golden test that cannot pass as written

`tests/conformance/revisions.test.js`, "cart: any number of CRs before a line feed is
ignored":

```js
const canonical = serializeCart(parseCart(hello))
assert.equal(serializeCart(parseCart(hello.replace(/\n/g, '\r\n'))), canonical)
assert.equal(serializeCart(parseCart(hello.replace(/\n/g, '\r\r\n'))), canonical)
```

It fails on its first line, before a `\r` is involved: it hands the *result* of
`parseCart` to `serializeCart`, not the cart.

- 07-interfaces.md §7: `parseCart(text) // → { ok: true, cart, codeStartLine } | { ok: false, … }`
  and `serializeCart(cart) // → string (canonical)`.
- 06-cart.md §2: the cart object is `{ meta, code, sprites, flags, map, audio }`, and the
  round trip is written `parseCart(serializeCart(c)).cart`.

`{ ok, cart, codeStartLine, warnings }` has none of the six fields, so `serializeCart`
throws ("cart.meta must be an object …", six lines). The older golden tests in
`tests/conformance/cart.test.js` take `.cart` first (their `parsed()` helper).

Not worked around: making `serializeCart` unwrap a parse result would be a second
calling convention that the spec does not have. With `.cart` added in the three places
the test passes; `tests/unit/cart/revisions.test.js` is that test, line for line, plus
up to six trips through a CR LF editor. The other cart golden test ("rom: the checksum
covers the header fields") passes.

## 4. Tests

Rewritten to the new text (each quotes the sentence; the old reading is mentioned in a
comment where a test was reversed):

- `tests/unit/cart/parse-structure.test.js`: "only one \r … is ignored" → every `\r`;
  new tests for `\r\r\n` files (same cart, same `codeStartLine`, same errors on the
  same lines) and for `\r` at the end of the file.
- `tests/unit/cart/serialize.test.js`: "carriage returns in code are kept" → dropped at
  line ends; a look-alike section line with `\r` at its end is now refused; CR LF code
  in a cart object is written with `\n`.
- `tests/unit/cart/reconcile.test.js`: the four C1 tests (the first two reversed, the
  two fuzz tests with a new model of "as written"); the hand-made ROM helper.
- `tests/unit/cart/rom.test.js`: hand-made ROMs and the exact-bytes test use the new
  checksum; "the bytes before the checksum are not protected" → they are; every single
  bit of the whole file is now checked; `romChecksum`; the old-rule message.
- `tests/unit/cart/revisions.test.js` (new): the two golden tests on
  `examples/hello.lantern`.
- `tests/spec/cart/_util.js`: `romCrc(file)` (covered bytes copied into one array, then
  `node:zlib`), used by `makeRomFile` and `fixCrc`.
- `tests/spec/cart/rom-encode.test.js`, `rom-decode.test.js`: the checksum test spelled
  out, a hand-computed 26-byte file checked against a bit-by-bit CRC, entries that
  differ give different checksums; every bit of bytes 4–11, a lowered section count, a
  damaged entry, and three wrong coverages (old rule, with the magic, with the field).
- `tests/spec/cart/structure.test.js`, `roundtrip.test.js`, `build.test.js`: any number
  of `\r`; text that went through a CR LF editor once or twice is written back the
  same for 40 random carts; `\r` inside a line is text; section lines with `\r`s; the
  same compile error line and column and the same ROM for `\r\r\n` text.

Every other test in the two directories is unchanged and passes. A mutation spot-check
(12 mutants of the changed lines: one `\r` only, no stripping at end of file, writing
keeps `\r`, validation ignores them, spaces stripped too, five wrong CRC coverages, no
check, the hint inverted) was run in a private copy; the unit tests kill all 12, the
black-box tests 9 (not the three that are readings of this file: end of file, refusal
of the look-alike, the wording of the hint).

## 5. Statements elsewhere that no longer hold

- `notes/issues/cart-reconcile.md` C1 ("a second `\r` is part of the code line and is
  written back"), its "what this changes for callers" paragraph, F1 and F4, and the last
  two bullets of G.
- `notes/issues/cart.md`, "Looks wrong: the ROM checksum does not cover the header":
  it does now.
- `notes/core-report.md` section 6 items 3 and 9 and section E items 1–2: answered by
  the revision. An editor no longer has to normalise line ends before assigning
  `cart.code`; doing so is harmless.

## 6. For others (not my files)

- `src/host/report.js`, `excerpt()`: `lines[line - 1].replace(/\r$/, '')` removes one
  `\r` from the source line it prints. For cart text with `\r\r\n` line ends (which is
  what `rom.source` holds when such a file is built) a `\r` is printed before the
  caret line. Cosmetic; `/\r+$/` would match the new rule. Line and column are right.
- Anyone who kept a `.rom` built before this change has to build it again (section 2).
