// Black-box tests of every error the text cart format defines (docs/spec/06-cart.md
// §1): each bad cart must be rejected with `{ ok: false, errors: [{ line, section,
// message }] }`, the first error pointing at the offending line (1-based, counted in
// the whole file) and naming the section it is in.
//
// Each cart here has exactly one thing wrong with it. Where the spec does not say which
// line a problem belongs to (a block that ends too early could be blamed on its header,
// on the line that interrupts it, or on anything between) the test accepts that range.
// Errors in the first line, the header or a section line are not *in* a section, so
// their `section` field is not checked.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseCart } from '../../../src/cart/text.js'
import { parser, section, doc } from './_util.js'

const { parseErrors, errorAt, parseOk } = parser(parseCart)
const ROW = '........'
const rows = (n, row = ROW) => Array(n).fill(row)

/**
 * Declare one test per case. A case is [title, body, where, tail?]: `where` is the index
 * in `body` of the bad line, or [from, to] when any line in that range is acceptable
 * (`to` may be body.length: the line that follows the section).
 */
function cases(sectionName, list) {
  for (const [title, body, where, tail] of list) {
    test(`${sectionName}: ${title}`, () => {
      const s = section(sectionName, body, { tail })
      const expected = Array.isArray(where)
        ? { from: s.line(where[0]), to: s.line(where[1]) }
        : { line: s.line(where) }
      errorAt(s.text, { ...expected, section: sectionName })
    })
  }
}

// ---------------------------------------------------------------------------
// the first line, the header and section lines

const BAD_FIRST_LINES = [
  ['an empty file', ''],
  ['some other text', 'not a cart\n'],
  ['a different version', 'lantern cart v2\ntitle: T\n'],
  ['different capitals', 'Lantern Cart v1\ntitle: T\n'],
  ['a space before it', ' lantern cart v1\ntitle: T\n'],
  ['a space after it', 'lantern cart v1 \ntitle: T\n'],
  ['extra words', 'lantern cart v1 beta\ntitle: T\n'],
  ['two spaces between the words', 'lantern  cart v1\ntitle: T\n'],
  ['a missing version', 'lantern cart\ntitle: T\n'],
  ['a blank first line', '\nlantern cart v1\ntitle: T\n'],
  ['the header before it', 'title: T\nlantern cart v1\n'],
  ['a section before it', '== code ==\nlantern cart v1\n'],
]
for (const [title, text] of BAD_FIRST_LINES) {
  test(`first line: ${title} is rejected at line 1`, () => {
    errorAt(text, { line: 1 })
  })
}

test('first line: CRLF does not make a good first line bad', () => {
  parseOk('lantern cart v1\r\ntitle: T\r\n')
})

test('header: a line that is not "key: value" is an error', () => {
  errorAt(doc(['lantern cart v1', 'title: T', 'just some words', 'author: A']), { line: 3 })
  errorAt(doc(['lantern cart v1', 'title: T', '', 'fn init() { }', '== code ==']), { line: 4 })
})

const UNKNOWN_SECTIONS = ['nope', 'sprite', 'flag', 'maps', 'instrument', 'pattern', 'orders', 'song',
  'data', 'meta', 'music', 'sfx', 'Sprites', 'CODE']
for (const name of UNKNOWN_SECTIONS) {
  test(`unknown section "== ${name} ==" is an error at its line`, () => {
    // straight after the header
    errorAt(doc(['lantern cart v1', 'title: T', '', `== ${name} ==`]), { line: 4 })
    // and after another asset section
    errorAt(doc(['lantern cart v1', '== flags ==', '1: 01', '2: 02', `== ${name} ==`, '']), { line: 5 })
  })
}

test('unknown section after the code section is an error at its line', () => {
  errorAt(doc(['lantern cart v1', '== code ==', 'fn init() { }', '== nope ==', 'x']), { line: 4 })
})

const VALID_BODY = {
  code: ['fn init() { }'],
  sprites: ['# 1', ...rows(8, '..6666..')],
  flags: ['1: 01'],
  map: ['0101'],
  instruments: ['0: wave=2'],
  patterns: ['# 0', 'C-4 0 f'],
  order: ['00 -- -- --'],
  songs: ['0: start=0 end=0'],
}
for (const name of Object.keys(VALID_BODY)) {
  test(`repeated section "== ${name} ==" is an error at the second one`, () => {
    // back to back
    const adjacent = ['lantern cart v1', 'title: T', `== ${name} ==`, ...VALID_BODY[name], `== ${name} ==`, ...VALID_BODY[name]]
    errorAt(doc(adjacent), { line: adjacent.lastIndexOf(`== ${name} ==`) + 1 })
    // with another section in between
    const other = name === 'flags' ? 'map' : 'flags'
    const apart = ['lantern cart v1', `== ${name} ==`, ...VALID_BODY[name], `== ${other} ==`, ...VALID_BODY[other],
      `== ${name} ==`, ...VALID_BODY[name]]
    errorAt(doc(apart), { line: apart.lastIndexOf(`== ${name} ==`) + 1 })
  })
}

test('each section once, in any order, is not a "repeated section"', () => {
  const lines = ['lantern cart v1']
  for (const name of Object.keys(VALID_BODY).reverse()) lines.push(`== ${name} ==`, ...VALID_BODY[name])
  parseOk(doc(lines))
})

// ---------------------------------------------------------------------------
// sprites

cases('sprites', [
  ...['g', 'G', 'z', 'x', '-', '_', '?', ' '].map((ch) => [
    `"${ch}" is not a pixel`, ['# 1', '..6666..', `.6..${ch}.6.`, ...rows(6)], 2,
  ]),
  ['a row of 7 characters', ['# 1', ROW, '.......', ...rows(6)], 2],
  ['a row of 9 characters', ['# 1', ROW, '.........', ...rows(6)], 2],
  ['a row of 16 characters in a one-sprite block', ['# 1', '.'.repeat(16), ...rows(7)], 1],
  ['a row of 8 characters in a 2x1 block', ['# 0 2x1', ROW, ...rows(7, '.'.repeat(16))], 1],
  ['a row of 17 characters in a 2x1 block', ['# 0 2x1', '.'.repeat(16), '.'.repeat(17), ...rows(6, '.'.repeat(16))], 2],
  ['7 rows, then the next block', ['# 1', ...rows(7), '# 2', ...rows(8)], [0, 8]],
  ['7 rows, then the next section', ['# 1', ...rows(7)], [0, 8], ['== flags ==', '1: 01']],
  ['7 rows, then the end of the file', ['# 1', ...rows(7)], [0, 8]],
  ['a header with no rows at all', ['# 1'], [0, 1]],
  ['8 rows where a 1x2 block needs 16', ['# 0 1x2', ...rows(8)], [0, 9]],
  ['a ninth row', ['# 1', ...rows(8), '..6666..'], 9],
  ['a 17th row in a 1x2 block', ['# 0 1x2', ...rows(16), ROW], 17],
  ['a row before any "# N" line', [ROW, '# 1', ...rows(8)], 0],
  ['sprite index 256', ['# 256', ...rows(8)], 0],
  ['sprite index 1000', ['# 1000', ...rows(8)], 0],
  ['a negative sprite index', ['# -1', ...rows(8)], 0],
  ['a sprite index that is not a number', ['# x', ...rows(8)], 0],
  ['a "#" with no index', ['#', ...rows(8)], 0],
  ['a block size that is not WxH', ['# 0 two', ...rows(8)], 0],
  ['a block size with a missing height', ['# 0 2x', ...rows(8, '.'.repeat(16))], 0],
  ['a block size with a missing width', ['# 0 x2', ...rows(16)], 0],
  ['a block size with three numbers', ['# 0 2x2x2', ...rows(16, '.'.repeat(16))], 0],
  // "A block must fit on the sheet without wrapping past the right or bottom edge."
  ['a 2x1 block at sprite 15 wraps past the right edge', ['# 15 2x1', ...rows(8, '.'.repeat(16))], [0, 8]],
  ['a 1x2 block at sprite 240 runs off the bottom', ['# 240 1x2', ...rows(16)], [0, 16]],
  ['a 2x2 block at sprite 255 fits neither way', ['# 255 2x2', ...rows(16, '.'.repeat(16))], [0, 16]],
  ['a 3x1 block at sprite 30', ['# 30 3x1', ...rows(8, '.'.repeat(24))], [0, 8]],
  ['a block 17 sprites wide', ['# 0 17x1', ...rows(8, '.'.repeat(136))], [0, 8]],
  ['a block 17 sprites tall', ['# 0 1x17', ...rows(136)], [0, 136]],
])

// ---------------------------------------------------------------------------
// flags

cases('flags', [
  ['sprite index 256', ['1: 01', '256: 01'], 1],
  ['a negative index', ['1: 01', '-1: 01'], 1],
  ['an index that is not a number', ['1: 01', 'x: 01'], 1],
  ['a one-digit flag byte', ['1: 01', '2: 1'], 1],
  ['a three-digit flag byte', ['1: 01', '2: 001'], 1],
  ['a flag byte that is not hex (0g)', ['1: 01', '2: 0g'], 1],
  ['a flag byte that is not hex (zz)', ['1: 01', '2: zz'], 1],
  ['a flag byte written as ".."', ['1: 01', '2: ..'], 1],
  ['a missing colon', ['1: 01', '2 01'], 1],
  ['a missing value', ['1: 01', '2:'], 1],
  ['a missing index', ['1: 01', ': 01'], 1],
  ['two values on one line', ['1: 01', '2: 01 02'], 1],
  ['a sprite row in the flags section', ['1: 01', '..6666..'], 1],
])

// ---------------------------------------------------------------------------
// map

cases('map', [
  ['a cell that is not hex (zz)', ['0101', '01zz'], 1],
  ['a cell that is not hex (0g)', ['0101', '0g'], 1],
  ['an odd number of digits', ['0101', '010'], 1],
  ['a cell that is half dot, half digit (.1)', ['0101', '01.1'], 1],
  ['a cell that is half digit, half dot (0.)', ['0101', '0.01'], 1],
  ['a row of 129 cells from column 0', ['01'.repeat(129)], 0],
  ['a row that runs past column 127', ['@ 126 0', '010203'], 1],
  ['a row of ".." that runs past column 127', ['@ 127 5', '....'], 1],
  ['a 65th row from the top', [...rows(64, '01'), '02'], 64],
  ['a row below row 63', ['@ 0 63', '01', '02'], 2],
  ['a cursor moved to column 128', ['@ 128 0', '01'], [0, 1]],
  ['a cursor moved to row 64', ['@ 0 64', '01'], [0, 1]],
  ['a cursor moved to a negative column', ['@ -1 0', '01'], [0, 1]],
  ['"@" with one number', ['0101', '@ 1'], 1],
  ['"@" with three numbers', ['0101', '@ 1 2 3'], 1],
  ['"@" with no numbers', ['0101', '@'], 1],
  ['"@" with words', ['0101', '@ a b'], 1],
])

// ---------------------------------------------------------------------------
// instruments

cases('instruments', [
  ['instrument 16', ['0: wave=1', '16: wave=1'], 1],
  ['a negative instrument number', ['0: wave=1', '-1: wave=1'], 1],
  ['an instrument number that is not a number', ['0: wave=1', 'x: wave=1'], 1],
  ['a missing instrument number', ['0: wave=1', 'wave=1 attack=2'], 1],
  ['wave=6', ['0: wave=1', '1: wave=6'], 1],
  ['wave=-1', ['0: wave=1', '1: wave=-1'], 1],
  ['sustain=16', ['0: wave=1', '1: sustain=16'], 1],
  ['attack=256', ['0: wave=1', '1: attack=256'], 1],
  ['decay=-1', ['0: wave=1', '1: decay=-1'], 1],
  ['release=300', ['0: wave=1', '1: release=300'], 1],
  ['vibrato=256', ['0: wave=1', '1: vibrato=256'], 1],
  ['vibspeed=1000', ['0: wave=1', '1: vibspeed=1000'], 1],
  ['sweep=128', ['0: wave=1', '1: sweep=128'], 1],
  ['sweep=-129', ['0: wave=1', '1: sweep=-129'], 1],
  ['an unknown key', ['0: wave=1', '1: wave=1 volume=3'], 1],
  ['a value that is not a number', ['0: wave=1', '1: wave=square'], 1],
  ['a hex value', ['0: wave=1', '1: attack=0x10'], 1],
  ['a fractional value', ['0: wave=1', '1: attack=1.5'], 1],
  ['a key with no value', ['0: wave=1', '1: wave= attack=2'], 1],
  ['a key with no "="', ['0: wave=1', '1: wave attack=2'], 1],
])

// ---------------------------------------------------------------------------
// patterns

const BAD_PATTERN_ROWS = [
  ['E#4 0 f', 'E# does not exist'],
  ['B#2 0 f', 'B# does not exist'],
  ['H-4 0 f', 'H is not a note letter'],
  ['X#4 0 f', 'X is not a note letter'],
  ['C-0 0 f', 'octave 0'],
  ['C-9 0 f', 'octave 9'],
  ['C#9 0 f', 'octave 9 with a sharp'],
  ['Cb4 0 f', 'a flat'],
  ['C+4 0 f', 'a plus sign'],
  ['C4 0 f', 'a missing "-"'],
  ['C-44 0 f', 'a two-digit octave'],
  ['C- 0 f', 'a missing octave'],
  ['C-4 g f', 'an instrument that is not a hex digit'],
  ['C-4 0 g', 'a volume that is not a hex digit'],
  ['C-4 10 f', 'a two-digit instrument'],
  ['C-4 0 10', 'a two-digit volume'],
  ['C-4 0', 'a missing volume'],
  ['C-4', 'a note on its own'],
  ['C-4 0 f 0', 'a fourth field'],
  ['....', 'four dots'],
  ['..', 'two dots'],
  ['on', 'an unknown word'],
  ['37 0 f', 'a note number instead of a name'],
]

cases('patterns', [
  ...BAD_PATTERN_ROWS.map(([row, why]) => [`"${row}" (${why})`, ['# 0 speed=6', 'C-4 0 f', row, '...'], 2]),
  ['pattern 48', ['# 48', 'C-4 0 f'], 0],
  ['a negative pattern number', ['# -1', 'C-4 0 f'], 0],
  ['a pattern number that is not a number', ['# x', 'C-4 0 f'], 0],
  ['a "#" with no number', ['#', 'C-4 0 f'], 0],
  ['speed=0', ['# 0 speed=0', 'C-4 0 f'], 0],
  ['speed=256', ['# 0 speed=256', 'C-4 0 f'], 0],
  ['speed=-6', ['# 0 speed=-6', 'C-4 0 f'], 0],
  ['a speed that is not a number', ['# 0 speed=fast', 'C-4 0 f'], 0],
  ['an unknown key after the pattern number', ['# 0 tempo=6', 'C-4 0 f'], 0],
  ['a 33rd row', ['# 0', ...rows(32, '...'), 'C-4 0 f'], 33],
  ['a 33rd row in the second block', ['# 0', 'off', '# 1 speed=2', ...rows(32, 'C-4 0 f'), '...'], 35],
  ['a row before any "# N" line', ['C-4 0 f', '# 0', '...'], 0],
  ['a block with no rows, then the next block', ['# 0', '# 1', '...'], [0, 1]],
  ['a block with no rows, then the next section', ['# 0 speed=3'], [0, 1], ['== order ==', '00 -- -- --']],
  ['a block with no rows, then the end of the file', ['# 1', '...', '# 0'], [2, 3]],
])

// ---------------------------------------------------------------------------
// order

cases('order', [
  ['three tokens', ['00 -- -- --', '00 -- --'], 1],
  ['five tokens', ['00 -- -- --', '00 -- -- -- --'], 1],
  ['one token', ['00 -- -- --', '00'], 1],
  ['pattern 48', ['00 -- -- --', '48 -- -- --'], 1],
  ['pattern 48 in the last column', ['00 -- -- --', '-- -- -- 48'], 1],
  ['pattern 255', ['00 -- -- --', '255 -- -- --'], 1],
  ['a negative pattern number', ['00 -- -- --', '-1 -- -- --'], 1],
  ['a token that is not a number', ['00 -- -- --', 'xx -- -- --'], 1],
  ['a hex token', ['00 -- -- --', '0a -- -- --'], 1],
  ['a single dash', ['00 -- -- --', '- -- -- --'], 1],
  ['three dashes', ['00 -- -- --', '--- -- -- --'], 1],
  ['".." instead of "--"', ['00 -- -- --', '.. -- -- --'], 1],
  ['commas between the tokens', ['00 -- -- --', '00,--,--,--'], 1],
  ['a 65th row', [...rows(64, '00 -- -- --'), '01 -- -- --'], 64],
  ['a 65th row after comments and blank lines', ['; rows', ...rows(64, '-- -- -- --'), '', '; one too many', '-- -- -- --'], 67],
])

// ---------------------------------------------------------------------------
// songs

cases('songs', [
  ['song 8', ['0: start=0 end=0', '8: start=0 end=0'], 1],
  ['a negative song number', ['0: start=0 end=0', '-1: start=0 end=0'], 1],
  ['a song number that is not a number', ['0: start=0 end=0', 'x: start=0 end=0'], 1],
  ['a missing song number', ['0: start=0 end=0', 'start=0 end=0'], 1],
  ['a missing colon', ['0: start=0 end=0', '1 start=0 end=0'], 1],
  ['start=256', ['0: start=0 end=0', '1: start=256 end=0'], 1],
  ['end=-1', ['0: start=0 end=0', '1: start=0 end=-1'], 1],
  ['a start that is not a number', ['0: start=0 end=0', '1: start=x end=0'], 1],
  ['loop=256', ['0: start=0 end=0', '1: start=0 end=0 loop=256'], 1],
  ['a loop that is neither a row nor "none"', ['0: start=0 end=0', '1: start=0 end=0 loop=maybe'], 1],
  ['an unknown key', ['0: start=0 end=0', '1: start=0 end=0 tempo=1'], 1],
  ['a key with no "="', ['0: start=0 end=0', '1: start end=0'], 1],
])

// ---------------------------------------------------------------------------
// the shape of the result

test('a rejected cart reports { ok: false, errors } and every error has line, section and message', () => {
  const s = section('sprites', ['# 1', '..6666..', '.6..x.6.', ...rows(6)])
  const r = parseCart(s.text)
  assert.equal(r.ok, false)
  const errors = parseErrors(s.text)
  for (const e of errors) {
    assert.ok('line' in e && 'section' in e && 'message' in e, 'each error has line, section and message')
  }
  assert.equal(errors[0].line, s.line(2))
  assert.equal(errors[0].section, 'sprites')
})

test('the error line counts every line of the file: header, blank lines, comments and code', () => {
  const lines = [
    'lantern cart v1', // 1
    'title: T', // 2
    'author: A', // 3
    '', // 4
    '', // 5
    '== code ==', // 6
    'fn init() { }', // 7
    '', // 8
    'fn draw() { }', // 9
    '== flags ==', // 10
    '; a comment', // 11
    '', // 12
    '1: 01', // 13
    '   ; another', // 14
    '2: xx', // 15
    '3: 03', // 16
  ]
  errorAt(doc(lines), { line: 15, section: 'flags' })
})

test('error lines are the same with CRLF line endings', () => {
  const s = section('map', ['0101', '', '; note', '01zz', '0101'])
  errorAt(s.text.replaceAll('\n', '\r\n'), { line: s.line(3), section: 'map' })
  const p = section('patterns', ['# 0', 'C-4 0 f', 'E#4 0 f'])
  errorAt(p.text.replaceAll('\n', '\r\n'), { line: p.line(2), section: 'patterns' })
})

test('the error names the section the bad line is in, not a neighbour', () => {
  const lines = [
    'lantern cart v1',
    '== sprites ==',
    '# 1',
    ...rows(8),
    '== songs ==',
    '0: start=0 end=0',
    '== order ==',
    '00 -- -- --',
    '48 -- -- --',
    '== flags ==',
    '1: 01',
  ]
  errorAt(doc(lines), { line: lines.indexOf('48 -- -- --') + 1, section: 'order' })
})

test('an error in a late section is found when the earlier sections are fine', () => {
  const lines = [
    'lantern cart v1',
    'title: T',
    '== code ==',
    'fn init() { }',
    '== sprites ==',
    '# 1',
    ...rows(8, '..6666..'),
    '== flags ==',
    '1: 01',
    '== map ==',
    '0101',
    '== instruments ==',
    '0: wave=2',
    '== patterns ==',
    '# 0',
    'C-4 0 f',
    '== order ==',
    '00 -- -- --',
    '== songs ==',
    '0: start=0 end=0 loop=never',
  ]
  errorAt(doc(lines), { line: lines.length, section: 'songs' })
})
