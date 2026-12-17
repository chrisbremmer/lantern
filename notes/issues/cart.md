# Carts and ROMs — spec notes (src/cart/)

> **Read `cart-reconcile.md` with this file.** These are the author's notes from before the two
> sides were reconciled. Where `cart-reconcile.md` says something different, it is
> the current word. The open questions from every area are collected in
> `notes/core-report.md`.

Places where `docs/spec/06-cart.md` (and `07-interfaces.md` §7) left room, and what
`text.js`, `rom.js` and `build.js` do. Nothing here needed a spec edit to proceed; each
reading is pinned by a test in `tests/unit/cart/`. The first section is the one worth a
decision.

## Looks wrong: the ROM checksum does not cover the header

§4 says the CRC-32 covers "every byte after this field", so bytes 4–11 are unprotected:

- a damaged **entry address** (bytes 6–11) decodes without complaint and the game jumps
  somewhere else;
- a damaged **section count** (byte 5) that got *smaller* silently drops the last
  sections (the CRC still matches, because it does not depend on the count).

Implemented as written (`tests/unit/cart/rom.test.js` flips every bit from byte 12 on and
expects a refusal; bytes 5–11 are deliberately left out). Suggested spec fix: compute the
CRC over bytes 4–11 followed by everything after the CRC field.

## Readings chosen — text carts

| Where | Question | What the parser does |
|-------|----------|----------------------|
| §1 line 1 | A wrong first line | One error and nothing else: the rest of a file that is not a cart would only produce noise. If line 1 is *nearly* right (case or spacing), it is an error but the rest is still checked. A UTF-8 byte order mark before it is ignored. |
| §1 sections | What is "a line of exactly `== name ==`"? | Exactly `==`, one space, a name of letters/digits/`_`/`-`, one space, `==`. A known name starts the section; any other name is the "unknown section" error (its lines are skipped). This holds inside `code` too: a line `== notes ==` in a block comment ends the code. |
| §1 sections | Near misses: `==sprites==`, ` == sprites ==`, `== sprites == `, `== Sprites ==` | In the header and in data sections: errors that say what to write (no data line can start with `==`, and silently treating it as data would hide the real mistake). In `code` they are code, verbatim, as §1 says — an indented `== map ==` inside a block comment is legal Wick; a misspelt section line there surfaces as a compile error on that line. `== Sprites ==` (exact shape, wrong case) is the "unknown section" error everywhere, with the lower-case spelling suggested. |
| §1 sections | A repeated section | Error on the second section line; its contents are still checked so their problems show in the same pass. |
| §1 header | Comments in the header? | Not allowed (the comment rule is given for sections only): a `;` line in the header is an error that says so. |
| §1 header | Duplicate keys; odd keys | A repeated key is an error. A key is everything before the first `:`, trimmed; it may not be empty. `__proto__` is refused as a key. |
| §1 `code` | What is a "blank" trailing line? | Empty or only whitespace. |
| §1 `code` | `codeStartLine` when there is no code section | 1. |
| §1 general | How strict is spacing inside a line? | Wherever the spec shows one space, one or more spaces or tabs are accepted; `N: HH` and `N: key=…` also accept no space after the colon. Where the spec shows none (`#1`, `speed = 6`, `2 x 2`) none may be added. |
| §1 general | Case | Hex digits may be either case everywhere. Note letters and `off` must be written as shown (`C-4`, `off`); `c-4`, `OFF` get a message that says so. |
| §1 sprites/flags/instruments/patterns/songs | The same index defined twice | Allowed, the later definition wins (the format gives no rule against it), and reported as a **warning**. A repeated pattern or instrument replaces the whole record. |
| §1 `sprites` | Rows under a block header that was itself wrong | Skipped without further errors (their width is unknown). |
| §1 `map` | `@` outside the map with no rows after it | An error at the `@` line (strictly only *cells* outside the map are errors, but such a cursor can never be useful); the rows after it are not reported again. |
| §1 `map` | Spaces inside a cell (`0 1`) | Error: spaces are allowed between cells only, so each space-separated chunk must have an even number of characters. |
| §1 `instruments` | `3:` with no keys | Valid: instrument 3 is all zero. |
| §1 `songs` | Range of "rows in decimal" | 0–63, the rows of the order list. `start` and `end` are required, `loop` optional. |
| §1 `patterns` | A block with no rows | Error (a pattern needs 1–32 rows). |
| §1 all | Error flood | At most 100 problems are returned, followed by one entry that says how many more there are. |

## Readings chosen — the cart object and serialisation

- **What a "valid cart object" is** (§2 names two kinds of bytes the text cannot express;
  there are more). `validateCart(cart)` (exported) lists them; `serializeCart` throws an
  `Error` with that list rather than write a file that will not load or will load
  differently: wrong array types or sizes; `wave` > 5 or `sustain` > 15; pattern `length`
  > 32; a pattern with rows but speed 0, or with speed but no rows; note bytes above 97;
  an instrument/volume byte on an empty or note-off row; data in rows beyond `length`;
  order entries 48–254; song rows 64–254; a non-zero reserved song byte; a code line that
  would be read as a section line; header keys that are empty, padded, contain `:` or a
  line break, or start with `;` or `==`.
- **Normalised instead of refused**, because editors produce them constantly: `\r` before a
  line end in `code`, trailing blank lines in `code`, surrounding spaces in header values,
  line breaks inside header values (they become one space), and a missing
  `title`/`author`/`desc` (written as empty). So the round trip is exact for carts whose
  code and header values are already in that form, which is everything `parseCart`
  returns — with one curiosity: a file line ending `\r\r\n` parses to a code line that
  still ends in `\r` (only one is ignored, as §1 says), and re-saving drops it.
- A song line `N: start=0 end=0 loop=0` is four zero bytes, the same as no line, so the
  canonical form drops it (this follows from "one line per song with any non-zero byte").
  `examples/hello.lantern` loses its `== songs ==` section when re-saved; it still plays.
- Header: an empty value is written as `key:` with no trailing space; a blank line
  separates the header from `== code ==`, as in the spec's example.

## Readings chosen — ROM files

| Where | Question | What the codec does |
|-------|----------|---------------------|
| §4 | "omits empty sections" — only assets? | Every empty section is omitted, including `code`, `data` and an empty `source`. `decodeRom` returns an empty `code` when there is no code section. |
| §4 | Unknown section ids | Rejected (version 1 defines ids 1–9; the version byte is the extension point). |
| §4 | Sections that overlap each other, or start inside the header/table | Rejected. Sections in any file order and unused bytes between them are accepted. |
| §4 | Entry addresses beyond the end of the code | Not checked, like `Machine.load`: the machine faults when it gets there. |
| §4 `meta` | Which keys? | `encodeRom` writes `rom.meta` as given; `decodeRom` adds empty strings for missing `title`/`author`/`desc`, requires those three to be strings, and keeps other keys. `buildCart` puts only the three in. |
| §4 `debug`, `meta` | What JSON? | Must be a JSON object (not an array, string or null). |
| §4 text sections | Invalid UTF-8 | Rejected. A byte order mark at the start of `source` is kept as text. |
| — | A text cart handed to `decodeRom` | A specific message ("this is a text cart, not a ROM file; build it first"). |

## Readings chosen — buildCart

- **Order.** The cart is parsed first; the code is compiled only if the cart has no
  errors. A failed build therefore reports cart errors or compile errors, never a mix
  (`tests/spec/cart/build.test.js` reads the spec the same way).
- **Line numbers.** As specified, a compile diagnostic's `line` is within the code section
  and a cart error's `line` is absolute. To save every caller the arithmetic, each
  diagnostic also has `cartLine` (always absolute), and the result has `codeStartLine`.
- **Extra fields** beyond §7 (all additive): cart-stage diagnostics carry `code`
  (`E_CART`, or `W_CART` for warnings), `col` (the offending character when known, else 1)
  and `section`; a failed build also has `warnings`; `parseCart` results have `warnings`.
- **Cart object input.** It is validated, written as canonical text and parsed back; that
  text is `rom.source` and the returned `cart` is the fresh parse, not the caller's object.
  An invalid cart object gives `stage: 'cart'` errors with `line: 0`.
- If the compiler ever throws (its contract says it does not), the build fails with one
  `E_INTERNAL` compile-stage diagnostic instead of an exception.
- `rom.sprites`, `flags`, `map` and `audio` are copies, so editing the cart afterwards does
  not change a ROM that is already loaded.
