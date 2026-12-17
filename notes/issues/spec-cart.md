# tests/spec/cart — notes

> **Read `cart-reconcile.md` with this file.** These are the author's notes from before the two
> sides were reconciled. Where `cart-reconcile.md` says something different, it is
> the current word. The open questions from every area are collected in
> `notes/core-report.md`.

Black-box tests for carts and ROM files, written from `docs/spec/06-cart.md`,
`03-audio.md` §1, `01-machine.md` §1 and `07-interfaces.md` §7 without reading
`src/cart/`.

## Disagreement with the implementation (1 failing test)

**An indented line that looks like a section line is rejected inside `code`.**
`structure.test.js`, "code: only a line of exactly "== name ==" ends the code; an
indented look-alike is code".

```js
import { parseCart } from './src/cart/text.js'
parseCart('lantern cart v1\n== code ==\n/* notes\n   == map ==\n*/\nfn draw() { }\n')
// → { ok: false, errors: [{ line: 4, section: 'map',
//      message: 'this looks like a section line, but a section line must be exactly "== map ==" …' }, …] }
```

06-cart.md says a section starts "with a line of exactly `== name ==`", that the code
section is "Wick source, verbatim", and that leading and trailing spaces are ignored
"in every section except `code`". Wick has `/* block */` comments, so a valid program
can hold such a line; by the spec it is code. The parser's guard is friendly in the
asset sections, but in `code` it rejects a cart the spec accepts; `serializeCart`
likewise throws for a cart object whose code has that line ("would be read as a section
line"), so the round trip does not hold for it.
If the guard is preferred, the spec should say that no code line may look like a
section line.

## Where the spec is silent, and what the tests assume

Each assumption sits in its own test so a different decision breaks one test, not many.

- **White space of the canonical text.** The spec fixes the lines and their order but
  not whether a blank line follows the header, or whether an empty value is `title:`
  or `title: `. The serialisation tests compare an outline (first line, header lines,
  section order, every section line) and ignore blank lines outside `code` and
  leading/trailing spaces. They do require `\n` endings and a final `\n`.
- **Hex case in canonical flags, map cells and pattern rows.** Only sprites are said to
  be lower case; the tests assume lower case everywhere, as in every example.
- **Canonical instrument lines** list the eight keys in the order the spec names them;
  **order rows** use two digits ("conventionally two digits").
- **Which line a short block is blamed on.** For a sprite block with too few rows, a
  pattern block with no rows, a block that does not fit the sheet, and an `@` that
  moves the cursor off the map, the tests accept any line from the block header (or the
  `@` line) to the line that ends it.
- **`section` of errors outside sections** (first line, header, unknown or repeated
  section line) is not checked.
- **Header.** A header line with no colon is taken to be an error; a value keeps
  everything after the first colon; `key:value` with no space is accepted.
- **Unknown keys** in an instrument line, a song line or after `# N` in a pattern
  header are taken to be errors, as are hex or fractional numbers where the spec says
  decimal. Lower-case note letters and `OFF` are not tested either way.
- **Song rows.** The spec gives no range for `start`/`end`/`loop`; the tests only reject
  values that cannot fit a byte, and the random carts use rows 0–63.
- **`== nope ==` after the code section** is taken to be an unknown-section error rather
  than a line of code.
- **ROM encoder.** "omits empty sections" is read as applying to every section, so an
  empty `data` image gets no table entry. `data` and `code` are not trimmed (the spec
  trims ids 3–6 only). Sections are expected in ascending id order, back to back after
  the table (one test); every other encoder test reads the table and accepts any
  layout. The JSON text of `meta`/`debug` is compared after parsing.
- **ROM decoder.** Unknown section ids, sections that overlap, and sections that start
  inside the header are not tested. A `meta` or `debug` body that is not JSON is taken
  to be a bad file. The six kinds of rejection are expected to have different messages
  ("a clear error").
- **buildCart.** `rom.source` is expected to be exactly the text that was given (and,
  for a cart object, text that parses back to it). Whether compile errors may be
  reported alongside cart errors is left open; if they are, their lines must still be
  code-section lines.
