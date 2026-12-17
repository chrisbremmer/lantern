# 06 — Carts and ROMs

A **cart** is the editable form of a game: one UTF-8 text file with the extension
`.lantern`. A **ROM** is the built form: bytecode and data ready for the machine.

## 1. The text cart

```
lantern cart v1
title: Glow Worm
author: Lantern Team
desc: Eat the fireflies, mind the walls.

== code ==
fn init() { }
fn update() { }
fn draw() { clear(1); sprite(1, 92, 60) }
== sprites ==
; the worm's head
# 1
..6666..
.666666.
66066066
66666666
66666666
66600666
.666666.
..6666..
== flags ==
1: 01
== map ==
@ 0 0
0101..01
== instruments ==
0: wave=2 attack=0 decay=8 sustain=6 release=6
== patterns ==
# 0 speed=6
C-4 0 f
...
E-4 0 f
off
== order ==
00 -- -- --
== songs ==
0: start=0 end=0 loop=0
```

### Structure

- Line 1 must be exactly `lantern cart v1`. Lines end in `\n` (any `\r` characters
  directly before it are ignored).
- **Header**: `key: value` lines up to the first section line. `title`, `author` and
  `desc` are the standard keys; other keys are kept as extra metadata. Blank lines are
  ignored. Values are trimmed.
- **Sections** start with a line of exactly `== name ==`. Names: `code`, `sprites`,
  `flags`, `map`, `instruments`, `patterns`, `order`, `songs`. Any order, each at most
  once, all optional. An unknown or repeated section is an error.
- In every section except `code`, blank lines and lines starting with `;` are ignored
  (comments), and leading/trailing spaces on a line are ignored.

### `code`

Wick source, verbatim: the lines up to the next section line (or end of file), joined
with `\n`, with trailing blank lines removed. Compiler line numbers are 1-based within
this section.

### `sprites`

A sequence of blocks. A block starts with `# N` (one sprite, index `N` decimal) or
`# N WxH` (a block `W` sprites wide and `H` tall whose top-left sprite is `N`),
followed by exactly `8·H` rows of exactly `8·W` characters. Each character is a hex
digit (`0-9a-fA-F`), or `.` meaning 0. A block must fit on the sheet without wrapping
past the right or bottom edge.

### `flags`

Lines `N: HH` — sprite index in decimal, flag byte as two hex digits.

### `map`

A cursor starts at cell (0, 0). A line `@ mx my` (decimal) moves it. Any other line is
a row of cells — each two hex digits, or `..` for 0, with optional spaces between
cells — written left to right starting at the cursor; then the cursor's row advances
by one (its column is unchanged). Cells outside the 128 × 64 map are an error.

### `instruments`

Lines `N: key=value …` with `N` 0–15 and keys `wave attack decay sustain release
vibrato vibspeed sweep` (decimal; `sweep` is −128 … 127, the rest 0–255, `wave` 0–5,
`sustain` 0–15). Omitted keys are 0.

### `patterns`

A block starts with `# N` or `# N speed=S` (`N` 0–47; `S` 1–255, default 6), followed
by 1–32 row lines; the number of rows is the pattern's length. A row is one of:

- `...` — no event;
- `off` — note-off;
- `NOTE I V` — a note: a letter `A`–`G`, then `-` or `#`, then an octave digit `1`–`8`
  (for example `C-4`, `F#3`); `I` is the instrument as one hex digit; `V` the volume as
  one hex digit. Note number = `(octave − 1) × 12 + semitone + 1` where the semitones
  are C 0, C# 1, D 2, D# 3, E 4, F 5, F# 6, G 7, G# 8, A 9, A# 10, B 11. `E#` and `B#`
  do not exist.

### `order`

One line per order row, starting at row 0, at most 64: four tokens, each a pattern
number in decimal (`0`–`47`, conventionally two digits) or `--` for none.

### `songs`

Lines `N: start=A end=B loop=C` with `N` 0–7, rows in decimal. `loop` may be `none`
(the song stops at the end); omitting `loop` also means none.

## 2. The cart object

`parseCart` produces, and `serializeCart` consumes:

```js
{
  meta:    { title: string, author: string, desc: string, ...extraKeys },
  code:    string,
  sprites: Uint8Array(8192),   // exactly the bytes of RAM 0x3000–0x4FFF
  flags:   Uint8Array(256),    // RAM 0x7000–0x70FF
  map:     Uint8Array(8192),   // RAM 0x5000–0x6FFF
  audio:   Uint8Array(3584),   // RAM 0x7200–0x7FFF
}
```

An empty cart has `title`, `author`, `desc` = `""`, empty code and all-zero assets,
except that every byte of the order list (`audio[0xCE0 … 0xDDF]`) is `0xFF`.

**Canonical serialisation** (what `serializeCart` writes):

- header with `title`, `author`, `desc` (always), then extra keys in insertion order;
- every section, in the order listed above; a section with nothing to write is omitted
  (but `code` is always written);
- sprites: one `# N` block per sprite that has a non-zero pixel, ascending, lower-case
  hex with `.` for 0;
- flags: one line per non-zero flag, ascending;
- map: nothing if all cells are 0; otherwise `@ x0 y0` for the bounding box of the
  non-zero cells and one row per line covering the box, `..` for 0, no spaces;
- instruments: one line per instrument with any non-zero byte, all eight keys;
- patterns: one block per pattern with `length > 0`, always with `speed=`;
- order: rows 0 … the last row that is not all-none;
- songs: one line per song with any non-zero byte, `loop=none` for `0xFF`.

**Round trip**: for every valid cart object `c`,
`parseCart(serializeCart(c)).cart` deep-equals `c`. (Bytes that the text format cannot
express — pattern rows beyond `length`, the songs' reserved byte — must be 0 in a valid
cart object.)

## 3. The ROM object

What `Machine.load` takes. Only `code` and `entries` are required; missing sections
are treated as all zeros.

```js
{
  code:    Uint8Array,                                  // ≤ 65,536 bytes
  entries: { init: number, update: number, draw: number },   // code address, 0xFFFF = absent
  data:    Uint8Array,        // image copied to 0x8000, ≤ 32,768 bytes
  sprites: Uint8Array(8192),
  flags:   Uint8Array(256),
  map:     Uint8Array(8192),
  audio:   Uint8Array(3584),
  meta:    { title, author, desc },
  debug:   object,            // compiler debug info (see 07-interfaces.md), optional
  source:  string,            // the cart text, optional
}
```

## 4. The binary ROM file (`.rom`)

All integers little-endian.

| Offset | Size | Field                                              |
|--------|------|----------------------------------------------------|
| 0      | 4    | magic: ASCII `LNTN`                                |
| 4      | 1    | version = 1                                        |
| 5      | 1    | section count `n`                                  |
| 6      | 2    | `init` entry                                       |
| 8      | 2    | `update` entry                                     |
| 10     | 2    | `draw` entry                                       |
| 12     | 4    | CRC-32 (IEEE, as in zip/PNG) of bytes 4–11 followed by every byte after this field |
| 16     | 9·n  | section table: `id` u8, `offset` u32 (from file start), `length` u32 |
| …      |      | section bodies                                     |

Section ids: 1 `code`, 2 `data`, 3 `sprites`, 4 `flags`, 5 `map`, 6 `audio`,
7 `meta` (UTF-8 JSON), 8 `debug` (UTF-8 JSON), 9 `source` (UTF-8 text). Each id at most
once. The asset sections (3–6) may be shorter than their region (the rest is zero);
the encoder trims trailing zero bytes from them and omits empty sections.

`decodeRom` always returns full-size `sprites`, `flags`, `map` and `audio` arrays
(zero-padded), a `data` array (possibly empty), and `meta` (with empty strings for
missing keys). It rejects a bad magic, an unsupported version, a CRC mismatch, sections that
overflow the file or exceed their maximum size, and duplicate ids, with a clear error.
