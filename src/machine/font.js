// The Lantern firmware font (docs/spec/02-graphics.md §5, 07-interfaces.md §2).
//
// An original design drawn for this console. Every glyph lives in a 6 × 8 cell and
// uses at most the left 5 columns and the top 7 rows, so neighbours never touch.
//
//   rows 0–5   capitals, digits and ascenders (cap height 6)
//   rows 1–5   lower-case bodies (x-height 5); b d h k start their bowl one row
//              lower so they cannot be mistaken for o a n; i and j carry a dot on
//              row 0 above a one-row gap
//   row  5     the baseline
//   row  6     descenders (g j p q y), the tails of , ; and Q, the feet of ( ) { } |
//              $ and @, and the underscore
//   row  7     always blank
//
// Look-alikes are kept apart on purpose: 0 is slashed and O is not; 1 has a flag and
// a foot, I has two serifs, l has a hooked tail and | is a bare full-height stroke;
// 5 and Z have hard corners where S and 2 are round; 3 has a flat top and an open
// left side where 8 is closed; B keeps a straight spine where 8 pinches in.
//
// The artwork below is the source of truth: eight glyphs side by side per strip, in
// ASCII order from code 32, seven rows each ('#' = on). FONT is built from it once
// when the module loads.

const ART = `
;      !     "     #     $     %     &     '
..... ..#.. .#.#. .#.#. ..#.. ##..# .##.. ..#..
..... ..#.. .#.#. ##### .#### ##.#. #..#. ..#..
..... ..#.. ..... .#.#. #.#.. ..#.. .##.. .....
..... ..#.. ..... .#.#. .###. ..#.. #.#.# .....
..... ..... ..... ##### ..#.# .#.## #..#. .....
..... ..#.. ..... .#.#. ####. #..## .##.# .....
..... ..... ..... ..... ..#.. ..... ..... .....
;(     )     *     +     ,     -     .     /
...#. .#... ..... ..... ..... ..... ..... ....#
..#.. ..#.. #.#.# ..#.. ..... ..... ..... ...#.
.#... ...#. .###. ..#.. ..... ..... ..... ..#..
.#... ...#. #.#.# ##### ..... ##### ..... ..#..
.#... ...#. ..... ..#.. .#... ..... ..... .#...
..#.. ..#.. ..... ..#.. .#... ..... .#... #....
...#. .#... ..... ..... #.... ..... ..... .....
;0     1     2     3     4     5     6     7
.###. ..#.. .###. ##### ...#. ##### ..##. #####
#..## .##.. #...# ...#. ..##. #.... .#... ....#
#.#.# ..#.. ...#. ..##. .#.#. ####. ####. ...#.
#.#.# ..#.. ..#.. ....# #..#. ....# #...# ..#..
##..# ..#.. .#... #...# ##### #...# #...# .#...
.###. .###. ##### .###. ...#. .###. .###. .#...
..... ..... ..... ..... ..... ..... ..... .....
;8     9     :     ;     <     =     >     ?
.###. .###. ..... ..... ..... ..... ..... .###.
#...# #...# ..... ..#.. ...#. ..... .#... #...#
.###. #...# ..#.. ..... ..#.. ##### ..#.. ...#.
#...# .#### ..... ..... .#... ..... ...#. ..#..
#...# ...#. ..... ..#.. ..#.. ##### ..#.. .....
.###. .##.. ..#.. ..#.. ...#. ..... .#... ..#..
..... ..... ..... .#... ..... ..... ..... .....
;@     A     B     C     D     E     F     G
.###. .###. ####. .###. ####. ##### ##### .###.
#...# #...# #...# #...# #...# #.... #.... #...#
#.### #...# ####. #.... #...# ####. ####. #....
#.#.# ##### #...# #.... #...# #.... #.... #.###
#.### #...# #...# #...# #...# #.... #.... #...#
#.... #...# ####. .###. ####. ##### #.... .####
.###. ..... ..... ..... ..... ..... ..... .....
;H     I     J     K     L     M     N     O
#...# .###. ..### #...# #.... #...# #...# .###.
#...# ..#.. ...#. #..#. #.... ##.## ##..# #...#
##### ..#.. ...#. ###.. #.... #.#.# #.#.# #...#
#...# ..#.. ...#. #..#. #.... #.#.# #..## #...#
#...# ..#.. #..#. #...# #.... #...# #...# #...#
#...# .###. .##.. #...# ##### #...# #...# .###.
..... ..... ..... ..... ..... ..... ..... .....
;P     Q     R     S     T     U     V     W
####. .###. ####. .###. ##### #...# #...# #...#
#...# #...# #...# #...# ..#.. #...# #...# #...#
#...# #...# #...# .##.. ..#.. #...# #...# #.#.#
####. #...# ####. ...#. ..#.. #...# .#.#. #.#.#
#.... #...# #..#. #...# ..#.. #...# .#.#. #.#.#
#.... .###. #...# .###. ..#.. .###. ..#.. .#.#.
..... ...## ..... ..... ..... ..... ..... .....
;X     Y     Z     [     \\     ]     ^     _
#...# #...# ##### .##.. #.... ..##. ..#.. .....
.#.#. #...# ....# .#... .#... ...#. .#.#. .....
..#.. .#.#. ...#. .#... ..#.. ...#. #...# .....
..#.. ..#.. ..#.. .#... ..#.. ...#. ..... .....
.#.#. ..#.. .#... .#... ...#. ...#. ..... .....
#...# ..#.. ##### .##.. ....# ..##. ..... .....
..... ..... ..... ..... ..... ..... ..... #####
;\`     a     b     c     d     e     f     g
.#... ..... #.... ..... ....# ..... ..##. .....
..#.. .###. #.... .#### ....# .###. .#... .####
..... ....# ####. #.... .#### #...# ####. #...#
..... .#### #...# #.... #...# ##### .#... #...#
..... #...# #...# #.... #...# #.... .#... .####
..... .#### ####. .#### .#### .###. .#... ....#
..... ..... ..... ..... ..... ..... ..... .###.
;h     i     j     k     l     m     n     o
#.... ..#.. ...#. #.... .##.. ..... ..... .....
#.... ..... ..... #.... ..#.. ##.#. #.##. .###.
#.##. .##.. ..##. #..#. ..#.. #.#.# ##..# #...#
##..# ..#.. ...#. ###.. ..#.. #.#.# #...# #...#
#...# ..#.. ...#. #..#. ..#.. #.#.# #...# #...#
#...# .###. ...#. #...# ...## #.#.# #...# .###.
..... ..... .##.. ..... ..... ..... ..... .....
;p     q     r     s     t     u     v     w
..... ..... ..... ..... .#... ..... ..... .....
####. .#### #.##. .#### ####. #...# #...# #...#
#...# #...# ##..# #.... .#... #...# #...# #...#
#...# #...# #.... .###. .#... #...# #...# #.#.#
####. .#### #.... ....# .#... #..## .#.#. #.#.#
#.... ....# #.... ####. ..##. .##.# ..#.. .#.#.
#.... ....# ..... ..... ..... ..... ..... .....
;x     y     z     {     |     }     ~
..... ..... ..... ...## ..#.. ##... .....
#...# #...# ##### ..#.. ..#.. ..#.. .....
.#.#. #...# ...#. ..#.. ..#.. ..#.. .##.#
..#.. #...# ..#.. .#... ..#.. ...#. #.##.
.#.#. .#### .#... ..#.. ..#.. ..#.. .....
#...# ....# ##### ..#.. ..#.. ..#.. .....
..... .###. ..... ...## ..#.. ##... .....
`

const GLYPH_COUNT = 95
const GLYPHS_PER_STRIP = 8
const ART_ROWS = 7 // the eighth row of every cell is blank
const ART_COLUMNS = 5 // the sixth column of every cell is blank
const CELL_ROWS = 8

/** Turn the artwork into the packed table: bit 5 is the leftmost column of a row. */
function buildFont(art) {
  const lines = art.split('\n').filter((line) => line !== '' && !line.startsWith(';'))
  const font = new Uint8Array(GLYPH_COUNT * CELL_ROWS)
  const strips = Math.ceil(GLYPH_COUNT / GLYPHS_PER_STRIP)
  if (lines.length !== strips * ART_ROWS) {
    throw new Error(`font artwork: expected ${strips * ART_ROWS} rows of pixels, found ${lines.length}`)
  }
  for (let g = 0; g < GLYPH_COUNT; g++) {
    const strip = Math.floor(g / GLYPHS_PER_STRIP)
    const offset = (g % GLYPHS_PER_STRIP) * (ART_COLUMNS + 1)
    for (let row = 0; row < ART_ROWS; row++) {
      const line = lines[strip * ART_ROWS + row]
      let bits = 0
      for (let col = 0; col < ART_COLUMNS; col++) {
        const ch = line[offset + col]
        if (ch !== '#' && ch !== '.') {
          throw new Error(
            `font artwork: glyph ${JSON.stringify(String.fromCharCode(32 + g))} row ${row} ` +
              `column ${col} must be '#' or '.', found ${JSON.stringify(ch)}`
          )
        }
        if (ch === '#') bits |= 0x20 >> col
      }
      font[g * CELL_ROWS + row] = bits
    }
  }
  return font
}

/**
 * The built-in font: 95 glyphs (ASCII 32–126) × 8 row bytes, top row first.
 * In each byte bit 5 (value 32) is the leftmost of the 6 columns, bit 0 the rightmost.
 * @type {Uint8Array}
 */
export const FONT = buildFont(ART)
