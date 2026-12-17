// parseCart: the instruments, patterns, order and songs sections
// (docs/spec/06-cart.md §1, byte layout from docs/spec/03-audio.md §1).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseCart, emptyCart } from '../../../src/cart/text.js'
import { cartText, parsed, errorsOf, oneError } from './_util.js'

const PATTERNS = 0x80
const ORDER = 0xce0
const SONGS = 0xde0

test('instruments: eight keys in byte order, omitted keys are 0', () => {
  const c = parsed(
    cartText(
      '== instruments ==',
      '0: wave=1 attack=2 decay=3 sustain=4 release=5 vibrato=6 vibspeed=7 sweep=8',
      '15: sweep=-1 wave=5',
      '7: release=255 attack=255 decay=255 vibrato=255 vibspeed=255 sustain=15',
      '3:'
    )
  )
  assert.deepEqual([...c.audio.slice(0, 8)], [1, 2, 3, 4, 5, 6, 7, 8])
  assert.deepEqual([...c.audio.slice(15 * 8, 16 * 8)], [5, 0, 0, 0, 0, 0, 0, 0xff])
  assert.deepEqual([...c.audio.slice(7 * 8, 8 * 8)], [0, 255, 255, 15, 255, 255, 255, 0])
  assert.deepEqual([...c.audio.slice(3 * 8, 4 * 8)], [0, 0, 0, 0, 0, 0, 0, 0])
  // nothing else in the sound data changed
  const rest = emptyCart().audio
  assert.deepEqual(c.audio.slice(128), rest.slice(128))
})

test('instruments: sweep is signed, −128 … 127', () => {
  const c = parsed(cartText('== instruments ==', '0: sweep=-128', '1: sweep=127', '2: sweep=-8', '3: sweep=0'))
  assert.deepEqual([c.audio[7], c.audio[15], c.audio[23], c.audio[31]], [0x80, 0x7f, 0xf8, 0])
})

test('instruments: values out of range', () => {
  const cases = [
    ['wave=6', /wave=6 is out of range; wave must be from 0 to 5/],
    ['sustain=16', /sustain must be from 0 to 15/],
    ['attack=256', /attack must be from 0 to 255/],
    ['decay=-1', /decay must be from 0 to 255/],
    ['release=1000', /release must be from 0 to 255/],
    ['vibrato=256', /vibrato must be from 0 to 255/],
    ['vibspeed=999999999999999999999', /vibspeed must be from 0 to 255/],
    ['sweep=128', /sweep must be from -128 to 127/],
    ['sweep=-129', /sweep must be from -128 to 127/],
    ['wave=two', /wave must be a decimal number from 0 to 5, found "two"/],
    ['attack=0x10', /attack must be a decimal number/],
    ['attack=1.5', /attack must be a decimal number/],
  ]
  for (const [pair, pattern] of cases) oneError(cartText('== instruments ==', `0: ${pair}`), 3, 'instruments', pattern)
})

test('instruments: malformed lines', () => {
  oneError(cartText('== instruments ==', '16: wave=1'), 3, 'instruments', /instrument 16 does not exist; they are numbered 0–15/)
  oneError(cartText('== instruments ==', 'wave=1'), 3, 'instruments', /expected "N: key=value …"/)
  oneError(cartText('== instruments ==', 'a: wave=1'), 3, 'instruments', /instrument number in decimal before the ":"/)
  oneError(cartText('== instruments ==', '0: volume=3'), 3, 'instruments', /unknown instrument key "volume"; the keys are wave, attack, decay, sustain, release, vibrato, vibspeed, sweep/)
  oneError(cartText('== instruments ==', '0: wave=1 wave=2'), 3, 'instruments', /"wave" is given twice/)
  oneError(cartText('== instruments ==', '0: wave = 1'), 3, 'instruments', /expected "key=value" with no spaces around the "="/)
  oneError(cartText('== instruments ==', '0: wave'), 3, 'instruments', /expected "key=value"/)
  oneError(cartText('== instruments ==', '0: wave='), 3, 'instruments', /expected "key=value"/)
  oneError(cartText('== instruments ==', '0: Wave=1'), 3, 'instruments', /unknown instrument key "Wave"/)
  // several bad values on one line are all reported
  assert.equal(errorsOf(cartText('== instruments ==', '0: wave=9 sustain=99 nope=1')).length, 3)
})

test('instruments: a line replaces the whole instrument; a repeat is a warning', () => {
  const r = parseCart(cartText('== instruments ==', '2: wave=3 attack=9', '2: decay=4'))
  assert.equal(r.ok, true)
  assert.deepEqual([...r.cart.audio.slice(16, 24)], [0, 0, 4, 0, 0, 0, 0, 0])
  assert.deepEqual(r.warnings.map((w) => w.line), [4])
  assert.match(r.warnings[0].message, /instrument 2 is already defined on line 3/)
})

test('patterns: speed, length and rows land in the 66-byte record', () => {
  const c = parsed(cartText('== patterns ==', '# 2 speed=9', 'C-4 0 f', '...', 'F#3 a 5', 'off', '# 47', 'B-8 F 0'))
  const p2 = PATTERNS + 2 * 66
  assert.equal(c.audio[p2], 9)
  assert.equal(c.audio[p2 + 1], 4)
  assert.deepEqual([...c.audio.slice(p2 + 2, p2 + 10)], [37, 0x0f, 0, 0, 31, 0xa5, 97, 0])
  assert.ok(c.audio.slice(p2 + 10, p2 + 66).every((b) => b === 0))
  const p47 = PATTERNS + 47 * 66
  assert.equal(c.audio[p47], 6, 'default speed is 6')
  assert.equal(c.audio[p47 + 1], 1)
  assert.deepEqual([...c.audio.slice(p47 + 2, p47 + 4)], [96, 0xf0])
  assert.equal(p47 + 66, ORDER, 'the last pattern ends where the order list starts')
})

test('patterns: every note name maps to (octave − 1) × 12 + semitone + 1', () => {
  const semitones = { 'C-': 0, 'C#': 1, 'D-': 2, 'D#': 3, 'E-': 4, 'F-': 5, 'F#': 6, 'G-': 7, 'G#': 8, 'A-': 9, 'A#': 10, 'B-': 11 }
  const names = []
  for (let octave = 1; octave <= 8; octave++) {
    for (const name of Object.keys(semitones)) names.push([`${name}${octave}`, (octave - 1) * 12 + semitones[name] + 1])
  }
  assert.equal(names.length, 96)
  // 32 rows per pattern: three patterns hold all 96
  const lines = ['== patterns ==']
  names.forEach(([name], i) => {
    if (i % 32 === 0) lines.push(`# ${i / 32} speed=1`)
    lines.push(`${name} 0 0`)
  })
  const c = parsed(cartText(...lines))
  names.forEach(([name, number], i) => {
    const at = PATTERNS + Math.floor(i / 32) * 66 + 2 + (i % 32) * 2
    assert.equal(c.audio[at], number, name)
  })
  assert.equal(c.audio[PATTERNS + 2], 1) // C-1
  assert.equal(c.audio[PATTERNS + 66 + 2 + 13 * 2], 46) // A-4 = 440 Hz is note 46
})

test('patterns: instrument and volume are one hex digit each, either case', () => {
  const c = parsed(cartText('== patterns ==', '# 0', 'C-1 0 0', 'C-1 9 a', 'C-1 A F', 'C-1   f   b'))
  assert.deepEqual([...c.audio.slice(PATTERNS + 2, PATTERNS + 10)], [1, 0x00, 1, 0x9a, 1, 0xaf, 1, 0xfb])
})

test('patterns: 1 to 32 rows; the number of rows is the length', () => {
  for (const n of [1, 2, 31, 32]) {
    const c = parsed(cartText('== patterns ==', '# 5', ...Array(n).fill('...')))
    assert.equal(c.audio[PATTERNS + 5 * 66 + 1], n)
  }
  oneError(cartText('== patterns ==', '# 5', ...Array(34).fill('...')), 36, 'patterns', /pattern 5 \(line 3\) already has 32 rows/)
  oneError(cartText('== patterns ==', '# 5', '# 6', '...'), 3, 'patterns', /pattern 5 has no rows; a pattern needs 1–32 row lines/)
  oneError(cartText('== patterns ==', '# 5'), 3, 'patterns', /pattern 5 has no rows/)
})

test('patterns: malformed block headers', () => {
  oneError(cartText('== patterns ==', '# 48', '...'), 3, 'patterns', /pattern 48 does not exist; patterns are numbered 0–47/)
  for (const speed of ['0', '256', '-1', 'fast', '']) {
    oneError(cartText('== patterns ==', `# 0 speed=${speed}`, '...'), 3, 'patterns', /speed must be a decimal number from 1 to 255/)
  }
  oneError(cartText('== patterns ==', '# 0 tempo=6', '...'), 3, 'patterns', /expected "speed=S" after the pattern number, found "tempo=6"/)
  for (const header of ['#', '#0', '# x', '# 0 speed=6 more', '# 0 speed = 6']) {
    oneError(cartText('== patterns ==', header, '...'), 3, 'patterns', /expected "# N" or "# N speed=S"/)
  }
  parsed(cartText('== patterns ==', '# 0 speed=1', '...', '# 1 speed=255', '...'))
})

test('patterns: rows before any block header are reported once', () => {
  oneError(cartText('== patterns ==', '...', 'off', '# 0', '...'), 3, 'patterns', /must come after a block header such as "# 0" or "# 0 speed=6"/)
})

test('patterns: notes that do not exist say what to write instead', () => {
  const cases = [
    ['E#4', /E# does not exist; the note above E is F, so write "F-4"/],
    ['B#3', /B# does not exist; the note above B is the next octave's C, so write "C-4"/],
    ['B#8', /B# does not exist, and B-8 is the highest note/],
    ['c-4', /note letters are upper case: write "C-4", not "c-4"/],
    ['f#2', /write "F#2"/],
    ['Bb4', /there are no flats/],
    ['C-0', /octave 0 does not exist; octaves are 1–8/],
    ['C-9', /octave 9 does not exist/],
    ['C4', /needs a "-" between the letter and the octave: write "C-4"/],
    ['H-4', /"H-4" is not a note; write a letter A–G, then "-" or "#", then an octave 1–8/],
    ['C--4', /is not a note/],
    ['C-10', /is not a note/],
  ]
  for (const [note, pattern] of cases) oneError(cartText('== patterns ==', '# 0', `${note} 0 f`), 4, 'patterns', pattern)
})

test('patterns: malformed rows', () => {
  for (const row of ['C-4', 'C-4 0', 'C-4 0 f 1', 'C-40f', 'off 0 f x', 'rest']) {
    oneError(cartText('== patterns ==', '# 0', row), 4, 'patterns', /expected "\.\.\.", "off", or a note as "NOTE I V"/)
  }
  for (const row of ['.', '..', '....', '. . .', '.. .']) {
    oneError(cartText('== patterns ==', '# 0', row), 4, 'patterns', /written as exactly "\.\.\." \(three dots, no spaces\)/)
  }
  for (const row of ['OFF', 'Off']) {
    oneError(cartText('== patterns ==', '# 0', row), 4, 'patterns', /written in lower case: "off"/)
  }
  oneError(cartText('== patterns ==', '# 0', 'C-4 g f'), 4, 'patterns', /the instrument must be one hex digit \(0–f\), found "g"/)
  oneError(cartText('== patterns ==', '# 0', 'C-4 10 f'), 4, 'patterns', /the instrument must be one hex digit/)
  oneError(cartText('== patterns ==', '# 0', 'C-4 0 16'), 4, 'patterns', /the volume must be one hex digit \(0–f\), found "16"/)
  // all three parts wrong: three errors on the one line
  assert.deepEqual(errorsOf(cartText('== patterns ==', '# 0', 'X-4 zz 99')).map((e) => e.line), [4, 4, 4])
  // a broken row still counts as a row, so later rows are not shifted
  const r = parseCart(cartText('== patterns ==', '# 0', 'nonsense', 'C-4 0 f', '# 1', ...Array(31).fill('...'), 'oops', '...'))
  assert.deepEqual(r.errors.map((e) => e.line), [4, 38, 39])
  assert.match(r.errors[2].message, /already has 32 rows/)
})

test('patterns: defining a pattern twice replaces all of it, with a warning', () => {
  const r = parseCart(cartText('== patterns ==', '# 1 speed=3', 'C-4 0 f', 'D-4 0 f', 'E-4 0 f', '# 1', 'off'))
  assert.equal(r.ok, true)
  const at = PATTERNS + 66
  assert.deepEqual([...r.cart.audio.slice(at, at + 8)], [6, 1, 97, 0, 0, 0, 0, 0])
  assert.deepEqual(r.warnings.map((w) => w.line), [7])
  assert.match(r.warnings[0].message, /pattern 1 is already defined by the block on line 3/)
})

test('order: one line per row from row 0; unwritten rows stay "none"', () => {
  const c = parsed(cartText('== order ==', '00 -- -- --', '01 02 03 47', '-- -- -- --', '5 6 007 --'))
  assert.deepEqual([...c.audio.slice(ORDER, ORDER + 16)], [0, 255, 255, 255, 1, 2, 3, 47, 255, 255, 255, 255, 5, 6, 7, 255])
  assert.ok(c.audio.slice(ORDER + 16, SONGS).every((b) => b === 0xff))
})

test('order: at most 64 rows', () => {
  const c = parsed(cartText('== order ==', ...Array(64).fill('01 -- -- --')))
  assert.equal(c.audio[ORDER + 63 * 4], 1)
  assert.deepEqual([...c.audio.slice(SONGS, SONGS + 4)], [0, 0, 0, 0], 'the song table is untouched')
  oneError(cartText('== order ==', ...Array(66).fill('01 -- -- --')), 67, 'order', /order list is full: it holds at most 64 rows, and this is row 64/)
})

test('order: malformed rows', () => {
  oneError(cartText('== order ==', '00 01 02'), 3, 'order', /needs exactly 4 entries, one per channel.*found 3/)
  oneError(cartText('== order ==', '00 01 02 03 04'), 3, 'order', /found 5/)
  oneError(cartText('== order ==', '00 48 -- --'), 3, 'order', /pattern 48 does not exist; patterns are numbered 0–47/)
  oneError(cartText('== order ==', '00 xx -- --'), 3, 'order', /"xx" is not an order entry; write a pattern number in decimal \(0–47\) or "--" for none/)
  oneError(cartText('== order ==', '00 - -- --'), 3, 'order', /"-" is not an order entry/)
  oneError(cartText('== order ==', '00 0a -- --'), 3, 'order', /"0a" is not an order entry/)
  oneError(cartText('== order ==', '00------'), 3, 'order', /exactly 4 entries/)
  // a broken row still takes its place in the list
  const r = parseCart(cartText('== order ==', 'bad row', '07 -- -- --'))
  assert.equal(r.errors.length, 1)
})

test('songs: start, end and loop rows; loop may be "none" or left out', () => {
  const c = parsed(cartText('== songs ==', '0: start=1 end=2 loop=1', '3: end=63 start=0 loop=none', '7: start=5 end=9', '1: start=0 end=0 loop=0'))
  assert.deepEqual([...c.audio.slice(SONGS, SONGS + 4)], [1, 2, 1, 0])
  assert.deepEqual([...c.audio.slice(SONGS + 12, SONGS + 16)], [0, 63, 0xff, 0])
  assert.deepEqual([...c.audio.slice(SONGS + 28, SONGS + 32)], [5, 9, 0xff, 0])
  assert.deepEqual([...c.audio.slice(SONGS + 4, SONGS + 8)], [0, 0, 0, 0])
  assert.equal(SONGS + 32, 3584)
})

test('songs: malformed lines', () => {
  oneError(cartText('== songs ==', '8: start=0 end=0'), 3, 'songs', /song 8 does not exist; they are numbered 0–7/)
  oneError(cartText('== songs ==', '0: end=3'), 3, 'songs', /song 0 has no start=; write "0: start=A end=B loop=C"/)
  oneError(cartText('== songs ==', '0: start=3 loop=1'), 3, 'songs', /song 0 has no end=/)
  assert.equal(errorsOf(cartText('== songs ==', '0:')).length, 2)
  oneError(cartText('== songs ==', '0: start=64 end=0'), 3, 'songs', /start=64 is out of range; the order list has rows 0–63/)
  oneError(cartText('== songs ==', '0: start=0 end=255'), 3, 'songs', /end=255 is out of range/)
  oneError(cartText('== songs ==', '0: start=0 end=0 loop=64'), 3, 'songs', /loop=64 is out of range/)
  oneError(cartText('== songs ==', '0: start=none end=0'), 3, 'songs', /start must be an order row from 0 to 63 in decimal, found "none"/)
  oneError(cartText('== songs ==', '0: start=0 end=0 loop=no'), 3, 'songs', /loop must be an order row from 0 to 63 in decimal or "none", found "no"/)
  oneError(cartText('== songs ==', '0: start=0 end=0 speed=2'), 3, 'songs', /unknown song key "speed"; the keys are start, end and loop/)
  oneError(cartText('== songs ==', '0: start=0 start=1 end=0'), 3, 'songs', /"start" is given twice/)
  oneError(cartText('== songs ==', 'start=0 end=0'), 3, 'songs', /expected "N: key=value …"/)
})

test('songs: defining a song twice is a warning and the later line wins', () => {
  const r = parseCart(cartText('== songs ==', '2: start=1 end=2 loop=1', '2: start=4 end=5'))
  assert.equal(r.ok, true)
  assert.deepEqual([...r.cart.audio.slice(SONGS + 8, SONGS + 12)], [4, 5, 0xff, 0])
  assert.match(r.warnings[0].message, /song 2 is already defined on line 3/)
})
