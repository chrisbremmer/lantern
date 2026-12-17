// Reconciliation tests for the cart area.
//
// src/cart (with tests/unit/cart) and the black-box suite tests/spec/cart were written
// from docs/spec/06-cart.md without sight of each other. These tests pin the corners
// where the two read the spec differently, or where neither looked; each one quotes
// the sentence that decides it. The reasoning is in notes/issues/cart-reconcile.md
// (section numbers below refer to it).
//
// The spec revision after the design review changed two of the sentences these tests
// quote: any number of "\r" before a line feed is ignored (C1), and the ROM checksum
// covers header bytes 4–11 (F1). The tests for those were rewritten to the new text;
// see notes/issues/revisions-cart.md.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import zlib from 'node:zlib'
import { parseCart, serializeCart, emptyCart, validateCart } from '../../../src/cart/text.js'
import { encodeRom, decodeRom } from '../../../src/cart/rom.js'
import { buildCart } from '../../../src/cart/build.js'
import { AUDIO, MEM } from '../../../src/spec/memory.js'
import { HELLO, cartText, parsed, oneError, errorsOf, rng, randomCart } from './_util.js'

const SONGS_AT = AUDIO.SONGS - MEM.AUDIO

// ---------------------------------------------------------------------------
// A. The one disagreement the black-box suite reported

test('A1: in code, only an exact section line is a section line — parsing and writing agree', () => {
  // 06-cart.md §1: "Sections start with a line of exactly `== name ==`."
  //                "In every section except `code`, [...] leading/trailing spaces on a
  //                 line are ignored."
  //                "`code` — Wick source, verbatim"
  // So an indented or padded look-alike inside the code section is code. The first
  // version of the parser refused it, and serializeCart refused to write it.
  const code = ['/* layout notes', '   == map ==', '== map == ', '==map==', '\t== sprites ==', '== Map', '*/', 'fn draw() { }'].join('\n')
  const text = cartText('== code ==', ...code.split('\n'), '== flags ==', '1: 01')
  const cart = parsed(text)
  assert.equal(cart.code, code)
  assert.equal(cart.flags[1], 1)
  assert.equal(cart.map.every((b) => b === 0), true, 'the look-alike did not start a map section')

  // the other half of the report: the same cart, as an object, can be written and read back
  const c = emptyCart()
  c.code = code
  assert.deepEqual(validateCart(c), [])
  assert.deepEqual(parsed(serializeCart(c)), c)

  // ... and it builds: the comment is a comment to the compiler too
  const built = buildCart(text)
  assert.equal(built.ok, true, JSON.stringify(built.errors))
  assert.equal(built.rom.source, text)
})

test('A1: outside code a look-alike is still reported, with the line and what to write', () => {
  // Same sentences. In a data section leading and trailing spaces are ignored, so the
  // line cannot be data either: no data line of any section starts with "==".
  oneError(cartText('== sprites ==', '  == map ==', '01'), 3, 'map', /section line must be exactly "== map =="/)
  oneError(cartText('title: x', '== code == ', 'fn draw() { }'), 3, 'code', /section line must be exactly "== code =="/)
})

test('A2: an exact section line ends the code even when its name is unknown', () => {
  // 06-cart.md §1: "the lines up to the next section line" and "An unknown or repeated
  // section is an error." The black-box suite assumed this too (its "== nope ==" test).
  oneError(cartText('== code ==', 'fn draw() { }', '== notes ==', 'x'), 4, 'notes', /unknown section "notes"/)
  // so such a line cannot be part of a cart object's code
  const c = emptyCart()
  c.code = 'fn draw() { }\n== notes =='
  assert.match(validateCart(c)[0].message, /code line 2 .* would be read as a section line/)
  assert.throws(() => serializeCart(c), /cannot be written as text/)
})

// ---------------------------------------------------------------------------
// B. Silent differences between the parser and the black-box suite's reading

test('B1: song rows are order rows, 0–63, in text and in a cart object', () => {
  // 06-cart.md §1: "Lines `N: start=A end=B loop=C` with `N` 0–7, rows in decimal."
  // 03-audio.md §1: order list "64 × 4"; song = "`start` row, `end` row (inclusive),
  //                 `loop` row (`0xFF` = stop at the end instead of looping)".
  // The spec gives no range; a row is a row of the 64-row order list. The black-box
  // suite only rejected what cannot fit a byte, so 64–255 was undecided.
  const song = (line) => parsed(cartText('== songs ==', line)).audio.slice(SONGS_AT, SONGS_AT + 4)
  assert.deepEqual([...song('0: start=63 end=63 loop=63')], [63, 63, 63, 0])
  for (const [line, pattern] of [
    ['0: start=64 end=0', /start=64 is out of range/],
    ['0: start=0 end=64', /end=64 is out of range/],
    ['0: start=0 end=0 loop=64', /loop=64 is out of range/],
    ['0: start=0 end=0 loop=255', /loop=255 is out of range/], // 0xFF is written "none"
    ['0: start=255 end=0', /start=255 is out of range/],
  ]) {
    oneError(cartText('== songs ==', line), 3, 'songs', pattern)
  }
  // the same rule for cart objects: what the text cannot say, serializeCart refuses
  for (const [offset, value] of [[0, 64], [1, 200], [2, 64], [2, 254]]) {
    const c = emptyCart()
    c.audio[SONGS_AT + offset] = value
    assert.equal(validateCart(c).length, 1, `song byte ${offset} = ${value}`)
    assert.throws(() => serializeCart(c), /must be an order row 0–63/)
  }
  const c = emptyCart()
  c.audio.set([63, 63, 0xff, 0], SONGS_AT + 7 * 4)
  assert.match(serializeCart(c), /\n7: start=63 end=63 loop=none\n$/)
  assert.deepEqual(parsed(serializeCart(c)), c)
})

test('B2: a song line needs start and end; only loop may be left out', () => {
  // 06-cart.md §1: "`loop` may be `none` (the song stops at the end); omitting `loop`
  // also means none." Nothing says start or end may be omitted.
  assert.deepEqual([...parsed(cartText('== songs ==', '2: end=5 start=1')).audio.slice(SONGS_AT + 8, SONGS_AT + 12)], [1, 5, 0xff, 0])
  oneError(cartText('== songs ==', '2: start=1'), 3, 'songs', /song 2 has no end=/)
  oneError(cartText('== songs ==', '2: end=1 loop=none'), 3, 'songs', /song 2 has no start=/)
  assert.deepEqual(errorsOf(cartText('== songs ==', '2:')).map((e) => e.line), [3, 3])
})

test('B3: a key written twice on one line is an error, not "last one wins"', () => {
  // 06-cart.md §1: "Lines `N: key=value …` [...] Omitted keys are 0." The format gives
  // each key one value; a second one on the same line can only be a slip of the hand.
  // (A whole line or block defined twice is different: later wins, with a warning.)
  oneError(cartText('== instruments ==', '0: wave=1 wave=2'), 3, 'instruments', /"wave" is given twice/)
  oneError(cartText('== songs ==', '0: start=0 end=1 end=2'), 3, 'songs', /"end" is given twice/)
  oneError(cartText('title: a', 'title: b'), 3, 'header', /header key "title" appears twice \(first on line 2\)/)
  const twice = parseCart(cartText('== instruments ==', '0: wave=1', '0: wave=2'))
  assert.equal(twice.ok, true)
  assert.equal(twice.cart.audio[0], 2)
  assert.deepEqual(twice.warnings.map((w) => [w.line, w.section]), [[4, 'instruments']])
})

test('B4: spaces may separate map cells but not split one', () => {
  // 06-cart.md §1: "a row of cells — each two hex digits, or `..` for 0, with optional
  // spaces between cells".
  assert.deepEqual([...parsed(cartText('== map ==', ' 01  02..\t0a ')).map.slice(0, 5)], [1, 2, 0, 10, 0])
  oneError(cartText('== map ==', '010 1..01'), 3, 'map', /"010" has an odd number of characters/)
  oneError(cartText('== map ==', '. .'), 3, 'map', /odd number of characters/)
})

test('B5: a trailing code line of only white space is a blank line', () => {
  // 06-cart.md §1: "with trailing blank lines removed". Blank is read as empty or
  // white space only, as for the "Blank lines are ignored" of the other sections.
  assert.equal(parsed(cartText('== code ==', 'fn a() { }', '  ', '\t', '', '== flags ==')).code, 'fn a() { }')
  assert.equal(parsed('lantern cart v1\n== code ==\n  x\n   \n \n').code, '  x')
  // blank lines inside and before the code are code
  assert.equal(parsed(cartText('== code ==', '', '  ', 'x', ' ', 'y', '')).code, '\n  \nx\n \ny')
})

test('B6: tokens may be separated by more than one space; numbers are plain decimal', () => {
  // The spec shows single spaces and says leading/trailing spaces are ignored; it does
  // not forbid wider gaps, so they are accepted (the black-box model refused them).
  const c = parsed(cartText(
    '== sprites ==', '#  3', ...Array(8).fill('1.......'),
    '== flags ==', '3 :  0f', '4:0e',
    '== map ==', '@  2   1', '07',
    '== patterns ==', '#  5   speed=9', 'C-4  1   f',
    '== order ==', '05   --\t-- --',
  ))
  assert.equal(c.sprites[12] & 15, 1) // sprite 3 starts at sheet x = 24 → byte 12
  assert.deepEqual([c.flags[3], c.flags[4]], [0x0f, 0x0e])
  assert.equal(c.map[128 + 2], 7)
  const p5 = AUDIO.PATTERNS - MEM.AUDIO + 5 * AUDIO.PATTERN_SIZE
  assert.deepEqual([...c.audio.slice(p5, p5 + 4)], [9, 1, 37, 0x1f])
  assert.equal(c.audio[AUDIO.ORDER - MEM.AUDIO], 5)
  // "decimal" means digits only
  for (const line of ['0x3: 01', '3.0: 01', '+3: 01', '3e0: 01']) {
    oneError(cartText('== flags ==', line), 3, 'flags', /sprite number in decimal/)
  }
})

// ---------------------------------------------------------------------------
// C. The round trip

/**
 * A cart's code as serializeCart writes it: without the "\r" characters at the end of
 * each line and without trailing blank lines, otherwise as it is.
 */
function asWritten(code) {
  const lines = code.split('\n').map((line) => line.replace(/\r+$/, ''))
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop()
  return lines.join('\n')
}

test('C1: every \\r before a line end is ignored, so text with \\r\\r\\n is written back with \\n', () => {
  // 06-cart.md §1: "Lines end in `\n` (any `\r` characters directly before it are
  //                 ignored)."
  // 06-cart.md §2: "for every valid cart object `c`, `parseCart(serializeCart(c)).cart`
  //                 deep-equals `c`."
  // In reconciliation the first sentence read "a `\r` before it is ignored", the text
  // "x\r\r\n" was the code line "x\r", and serializeCart wrote "x\r\r\n" back. Now the
  // text is the line "x" and the canonical text has no "\r" before a line end at all.
  const canonical = 'lantern cart v1\ntitle:\nauthor:\ndesc:\n\n== code ==\nfn draw() { clear(1) }\nfn update() { }\n'
  const text = canonical.replace('clear(1) }\n', 'clear(1) }\r\r\n')
  const cart = parsed(text)
  assert.equal(cart.code, 'fn draw() { clear(1) }\nfn update() { }')
  assert.deepEqual(validateCart(cart), [])
  assert.equal(serializeCart(cart), canonical)
  assert.deepEqual(parsed(serializeCart(cart)), cart)

  // a cart object whose code came from an editor with \r\n line ends is saved with \n
  const c = emptyCart()
  c.code = 'var t = 0\r\n\r\nfn draw() {\r\n  clear(t)\r\n}'
  const saved = serializeCart(c)
  assert.equal(saved.endsWith('== code ==\nvar t = 0\n\nfn draw() {\n  clear(t)\n}\n'), true)
  assert.equal(parsed(saved).code, c.code.replace(/\r/g, ''))
  // a carriage return is white space to the compiler, so both spellings are one program
  const a = buildCart(c)
  c.code = c.code.replace(/\r/g, '')
  const b = buildCart(c)
  assert.equal(a.ok && b.ok, true)
  assert.deepEqual(a.rom.code, b.rom.code)
  assert.deepEqual(a.rom.debug.lines, b.rom.debug.lines)
  assert.equal(a.rom.source, b.rom.source)
  assert.deepEqual(a.cart, b.cart)

  // the header and the data sections read the same as before
  assert.equal(parsed('lantern cart v1\ntitle: x\r\r\n== flags ==\r\n1: 01\r\r\n').flags[1], 1)
  assert.equal(parsed('lantern cart v1\ntitle: x\r\r\n').meta.title, 'x')
})

test('C1: a section line followed by \\r characters is a section line, in code too', () => {
  // 06-cart.md §1: "Sections start with a line of exactly `== name ==`." With every
  // "\r" before the line feed ignored, the third line below is exactly that. (When only
  // one "\r" was ignored it was the code line "== sprites ==\r".)
  const text = cartText('== code ==', '/*', '== sprites ==\r\r', '# 1', ...Array(8).fill('.1......'), '== flags ==\r\r\r', '1: 01')
  const cart = parsed(text)
  assert.equal(cart.code, '/*')
  assert.equal(cart.sprites[4], 0x10) // sprite 1, pixel (1, 0): sheet pixel (9, 0), the high nibble of byte 4
  assert.equal(cart.flags[1], 1)
  assert.deepEqual(parsed(serializeCart(cart)), cart)
  // so the file that could once be loaded and not saved is now simply a bad sprites section
  const errors = errorsOf(cartText('== code ==', '/*', '== sprites ==\r\r', '*/', 'fn draw() { }'))
  assert.equal(errors[0].line, 5)
  assert.equal(errors[0].section, 'sprites')
  // outside code the same line starts the section as well
  const c = parsed(cartText('== flags ==', '1: 01', '== sprites ==\r\r'))
  assert.equal(c.flags[1], 1)
})

test('C1: whatever parseCart accepts, serializeCart writes back exactly', () => {
  // The round-trip property for everything the parser can return, fuzzed with carriage
  // returns in the mix. No cart from parseCart has a code line that ends in "\r", and
  // the text written for it has a "\r" only where the code has one inside a line.
  const r = rng(0x5eed)
  const bases = [HELLO, HELLO.replace(/\n/g, '\r\n'), HELLO.replace(/\n/g, '\r\r\n'), serializeCart(randomCart(rng(21))), serializeCart(randomCart(rng(22))).replace(/\n/g, '\r\n')]
  const snippets = ['\r', '\r\n', '\r\r\n', '\n', ' \r', '\r ', 'x\r', '\t', '== map ==\r', '\r\r', '\rx']
  let accepted = 0
  let withCr = 0
  let crInside = 0
  for (let i = 0; i < 1500; i++) {
    let text = r.pick(bases)
    for (let k = 1 + r(3); k > 0; k--) {
      const at = r(text.length + 1)
      text = text.slice(0, at) + r.pick(snippets) + text.slice(at)
    }
    const result = parseCart(text)
    if (!result.ok) continue
    accepted += 1
    const c = result.cart
    if (/\r\r\n/.test(text)) withCr += 1
    if (c.code.includes('\r')) crInside += 1
    assert.ok(!/\r(\n|$)/.test(c.code), `a code line ends in \\r: ${JSON.stringify(text)}`)
    assert.deepEqual(validateCart(c), [], JSON.stringify(text))
    const saved = serializeCart(c)
    assert.ok(!/\r(\n|$)/.test(saved), `a written line ends in \\r: ${JSON.stringify(text)}`)
    assert.deepEqual(parsed(saved), c, JSON.stringify(text))
    assert.equal(serializeCart(parsed(saved)), saved)
    // the same text after one more trip through a CR LF editor is the same cart
    assert.deepEqual(parsed(text.replace(/\n/g, '\r\n')), c, JSON.stringify(text))
  }
  assert.ok(accepted > 300, `accepted ${accepted}`)
  assert.ok(withCr > 20, `only ${withCr} accepted texts had "\\r\\r\\n"`)
  assert.ok(crInside > 20, `only ${crInside} carts had a \\r inside a code line`)
})

test('C1: any code string survives, apart from \\r at line ends, trailing blank lines and section lines', () => {
  // 06-cart.md §1: code is "verbatim: the lines up to the next section line [...],
  // joined with `\n`, with trailing blank lines removed", and lines end in "\n" with
  // "any `\r` characters directly before it" ignored.
  const r = rng(0xc0de)
  const pieces = ['x', ' ', '\r', '\n', '\n', '\r\n', '== map ==', '==', '\t', '; c', '# 1', ' ', 'é', '﻿', ' ', ':']
  let checked = 0
  let refused = 0
  let changed = 0
  const blank = emptyCart()
  for (let i = 0; i < 800; i++) {
    const c = emptyCart()
    for (let k = r(9); k > 0; k--) c.code += r.pick(pieces)
    if (validateCart(c).length > 0) {
      refused += 1
      assert.ok(c.code.split('\n').some((line) => /^== [a-z]+ ==\r*$/.test(line)), JSON.stringify(c.code))
      assert.throws(() => serializeCart(c))
      continue
    }
    assert.ok(!c.code.split('\n').some((line) => /^== [a-z]+ ==\r*$/.test(line)), JSON.stringify(c.code))
    checked += 1
    const back = parsed(serializeCart(c))
    if (back.code !== c.code) changed += 1
    assert.equal(back.code, asWritten(c.code), JSON.stringify(c.code))
    assert.deepEqual({ ...back, code: '' }, blank, JSON.stringify(c.code))
  }
  assert.ok(checked > 600, `checked ${checked}`)
  assert.ok(refused > 5, `refused ${refused}`)
  assert.ok(changed > 50, `changed ${changed}`)
})

test('C2: header keys that look like numbers round-trip, though not in the order they were written', () => {
  // 06-cart.md §2: "then extra keys in insertion order". The cart object's meta is a
  // plain object, and JavaScript lists integer-like keys first, in numeric order,
  // whatever the insertion order — so for such keys the order in the file cannot be
  // kept. The round trip (deep equality) still holds and the text is a fixed point.
  const text = cartText('zeta: 1', '10: ten', 'title: T', '2: two', 'alpha: 2')
  const c = parsed(text)
  assert.deepEqual({ ...c.meta }, { title: 'T', author: '', desc: '', zeta: '1', 10: 'ten', 2: 'two', alpha: '2' })
  const saved = serializeCart(c)
  assert.deepEqual(saved.split('\n').slice(1, 8), ['title: T', 'author:', 'desc:', '2: two', '10: ten', 'zeta: 1', 'alpha: 2'])
  assert.deepEqual(parsed(saved), c)
  assert.equal(serializeCart(parsed(saved)), saved)
})

// ---------------------------------------------------------------------------
// D. The builder

test('D1: a failed build reports cart errors or compile errors, never a mix', () => {
  // 07-interfaces.md §7: "errors are compiler Diagnostics (with stage: 'compile') or
  // cart errors (stage: 'cart')". The spec does not say whether the code is compiled
  // when the cart itself is broken; settled as "no": code cut out of a cart whose
  // sections cannot be trusted would produce errors about the wrong thing.
  const broken = HELLO.replace('t += 1', 't += nope')
  const both = buildCart(broken.replace('1: 01', '1: 0'))
  assert.equal(both.ok, false)
  assert.deepEqual(both.errors.map((e) => [e.stage, e.section]), [['cart', 'flags']])
  assert.equal(both.rom, undefined)
  const compileOnly = buildCart(broken)
  assert.deepEqual(compileOnly.errors.map((e) => [e.stage, e.code, e.line]), [['compile', 'E_UNDEFINED', 9]])
  // the absolute line is codeStartLine + line − 1, on failure as on success
  assert.equal(compileOnly.codeStartLine, 7)
  assert.equal(compileOnly.errors[0].cartLine, 15)
  assert.equal(buildCart(HELLO).codeStartLine, 7)
  // when no code line is known (the cart did not parse, or is not a cart) it is 1
  assert.equal(both.codeStartLine, 1)
  assert.equal(buildCart(null).codeStartLine, 1)
})

// ---------------------------------------------------------------------------
// E. ROM files: corners found by mutating the codec

/** A ROM file written by hand: [id, body] pairs, optional raw table rows. */
function craft(sections, table) {
  const tableEnd = 16 + 9 * sections.length
  const out = new Uint8Array(sections.reduce((n, [, body]) => n + body.length, tableEnd))
  const view = new DataView(out.buffer)
  out.set([0x4c, 0x4e, 0x54, 0x4e, 1, sections.length, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff])
  let offset = tableEnd
  sections.forEach(([id, body], i) => {
    const row = table?.[i] ?? [id, offset, body.length]
    out[16 + i * 9] = row[0]
    view.setUint32(17 + i * 9, row[1], true)
    view.setUint32(21 + i * 9, row[2], true)
    out.set(body, offset)
    offset += body.length
  })
  // 06-cart.md §4: the "CRC-32 […] of bytes 4–11 followed by every byte after this field"
  view.setUint32(12, zlib.crc32(Uint8Array.from([...out.subarray(4, 12), ...out.subarray(16)])), true)
  return out
}

test('E1: only the asset sections are trimmed; source text keeps trailing NUL characters', () => {
  // 06-cart.md §4: "The asset sections (3–6) may be shorter than their region (the rest
  // is zero); the encoder trims trailing zero bytes from them".
  const rom = { code: new Uint8Array([1, 0, 0]), entries: { init: 0, update: 0xffff, draw: 0xffff }, data: new Uint8Array([7, 0, 0, 0]), source: 'x\u0000\u0000' }
  const back = decodeRom(encodeRom(rom))
  assert.equal(back.source, 'x\u0000\u0000')
  assert.deepEqual(back.code, rom.code)
  assert.deepEqual(back.data, rom.data)
})

test('E2: sections may not share bytes, however small; an empty section is nowhere', () => {
  // 06-cart.md §4 lists "sections that overflow the file" and "duplicate ids"; that a
  // byte belongs to one section only is this decoder's reading (see the notes).
  const four = new Uint8Array([1, 2, 3, 4])
  const one = new Uint8Array([9])
  // a one-byte data section placed on the code's second byte
  assert.throws(() => decodeRom(craft([[1, four], [2, one]], [[1, 34, 4], [2, 35, 1]])), /the "code" and "data" sections overlap at byte 35/)
  // touching is not overlapping
  const rom = decodeRom(craft([[1, four], [2, one]]))
  assert.deepEqual([...rom.code, ...rom.data], [1, 2, 3, 4, 9])
  // a zero-length entry takes no bytes, so it cannot overlap, wherever it points
  const empty = decodeRom(craft([[1, four], [2, new Uint8Array(0)]], [[1, 34, 4], [2, 36, 0]]))
  assert.equal(empty.data.length, 0)
  assert.deepEqual(empty.code, four)
})

test('E3: decoded meta is an ordinary object the caller may edit', () => {
  const rom = decodeRom(encodeRom({ code: new Uint8Array(1), entries: {}, meta: { title: 'a', extra: 'b' } }))
  rom.meta.title = 'changed'
  rom.meta.extra = 'too'
  delete rom.meta.desc
  assert.deepEqual(rom.meta, { title: 'changed', author: '', extra: 'too' })
  delete rom.meta.title
  delete rom.meta.extra
  assert.deepEqual(rom.meta, { author: '' })
  assert.equal(Object.getPrototypeOf(rom.meta), Object.prototype)
})

// ---------------------------------------------------------------------------
// F. Text carts: corners found by mutating the parser (nothing in either suite noticed)

test('F1: white-space-only lines are blank in the header too', () => {
  // 06-cart.md §1, header: "Blank lines are ignored."
  const c = parsed('lantern cart v1\n   \ntitle: T\n\t\n \r\nauthor: A\n  \n== code ==\n')
  assert.deepEqual({ ...c.meta }, { title: 'T', author: 'A', desc: '' })
})

test('F2: a code section of nothing but blank lines is empty code', () => {
  // 06-cart.md §1: "with trailing blank lines removed" — all of them.
  assert.equal(parsed('lantern cart v1\n== code ==\n   \n\n').code, '')
  assert.equal(parsed('lantern cart v1\n== code ==\n \n\t\n== flags ==\n1: 01\n').code, '')
  assert.equal(parsed('lantern cart v1\n== code ==\n \n').code, '')
})

test('F3: exactly 100 problems are all listed; the closing note appears only beyond that', () => {
  const bad = (n) => cartText('== flags ==', ...Array(n).fill('x'))
  const hundred = errorsOf(bad(100))
  assert.equal(hundred.length, 100)
  assert.deepEqual([hundred[0].line, hundred[99].line], [3, 102])
  assert.equal(hundred.some((e) => /not shown/.test(e.message)), false)
  const more = errorsOf(bad(101))
  assert.equal(more.length, 101)
  assert.match(more[100].message, /^1 more problems from here on are not shown/)
  assert.equal(more[100].line, 103)
  // validateCart stops at 100 as well
  const c = emptyCart()
  c.audio.fill(100, AUDIO.ORDER - MEM.AUDIO, AUDIO.ORDER - MEM.AUDIO + 256)
  assert.equal(validateCart(c).length, 100)
})

test('F4: a sprite block is at least one sprite wide and one tall', () => {
  // 06-cart.md §1: "`# N WxH` (a block `W` sprites wide and `H` tall [...]), followed by
  // exactly `8·H` rows of exactly `8·W` characters."
  for (const size of ['0x1', '1x0', '0x0', '2x0']) {
    oneError(cartText('== sprites ==', `# 0 ${size}`), 3, 'sprites', /at least 1x1/)
  }
})

test('F5: a block that redefines several sprites gives one warning, not one per sprite', () => {
  const rows = Array(16).fill('1'.repeat(16))
  const r = parseCart(cartText('== sprites ==', '# 0 2x2', ...rows, '# 0 2x2', ...rows))
  assert.equal(r.ok, true)
  assert.deepEqual(r.warnings.map((w) => [w.line, w.section]), [[20, 'sprites']])
})

test('F6: after a bad "@" line the cursor is unknown, so the rows under it are not judged', () => {
  // 06-cart.md §1: "A line `@ mx my` (decimal) moves it." A line that fails to say
  // where gives one error; the rows that follow would only be judged against a
  // position the author did not mean.
  oneError(cartText('== map ==', '@ 0 63', '01', '@ x y', '02', '03'), 5, 'map', /expected "@ mx my"/)
  oneError(cartText('== map ==', '@ 127 0', '01', '@ 1', '0102'), 5, 'map', /expected "@ mx my"/)
  // the next good "@" starts again
  const errors = errorsOf(cartText('== map ==', '@ nope', 'zz', '@ 0 0', 'zz'))
  assert.deepEqual(errors.map((e) => e.line), [3, 6])
})

test('F7: a bad pattern header is one error, with or without rows under it', () => {
  oneError(cartText('== patterns ==', '# 48'), 3, 'patterns', /pattern 48 does not exist/)
  oneError(cartText('== patterns ==', '# x', 'not a row', 'C-9 0 0', '...'), 3, 'patterns', /expected "# N" or "# N speed=S"/)
  oneError(cartText('== patterns ==', '# 0', '...', '# 0 speed=0', 'junk'), 5, 'patterns', /speed must be a decimal number from 1 to 255/)
  // and it defines nothing: no "already defined" warning for the block it failed to name
  assert.deepEqual(parseCart(cartText('== patterns ==', '# 0', '...', '# 0 speed=0', '...')).warnings, [])
})

test('F8: order rows beyond the 64th are one error, however many there are', () => {
  // 06-cart.md §1: "One line per order row, starting at row 0, at most 64".
  for (const count of [65, 72, 73, 200]) {
    oneError(cartText('== order ==', ...Array(count).fill('00 01 02 03')), 67, 'order', /holds at most 64 rows/)
  }
  // the songs table, which follows the order list in memory, is untouched by 64 rows
  const full = parsed(cartText('== order ==', ...Array(64).fill('47 47 47 47')))
  assert.equal(full.audio.slice(SONGS_AT).every((b) => b === 0), true)
})

test('F9: a line with an error defines nothing', () => {
  // So a correct line for the same index after it is not a redefinition (no warning),
  // and the errors are exactly those of the bad line.
  const cases = [
    ['flags', '1: 0g', '1: 01', 1],
    ['flags', '1: 001', '1: 01', 1],
    ['instruments', '1: wave=9', '1: wave=2', 1],
    ['instruments', '1: wave=x', '1: wave=2', 1],
    ['instruments', '1: tone=1', '1: wave=2', 1],
    ['instruments', '1: wave=1 wave=1', '1: wave=2', 1],
    ['songs', '1: start=0 end=99', '1: start=0 end=1', 1],
    ['songs', '1: start=0 end=x', '1: start=0 end=1', 1],
    ['songs', '1: start=0 end=1 tempo=3', '1: start=0 end=1', 1],
    ['songs', '1: start=0 start=0 end=1', '1: start=0 end=1', 1],
    ['songs', '1: start=0', '1: start=0 end=1', 1],
  ]
  for (const [section, bad, good, count] of cases) {
    const r = parseCart(cartText(`== ${section} ==`, bad, good))
    assert.equal(r.ok, false, bad)
    assert.deepEqual(r.errors.map((e) => [e.line, e.section]), Array(count).fill([3, section]), bad)
    assert.deepEqual(r.warnings, [], bad)
  }
  // an index that does not exist is not remembered either
  for (const [section, bad] of [['flags', '256: 01'], ['flags', 'x: 01'], ['instruments', '16: wave=1'], ['songs', '8: start=0 end=0']]) {
    const r = parseCart(cartText(`== ${section} ==`, bad, bad))
    assert.equal(r.errors.length, 2, bad)
    assert.deepEqual(r.warnings, [], bad)
  }
})

test('F10: a one-row pattern needs a speed like any other', () => {
  // 06-cart.md §1: "`# N speed=S` (`N` 0–47; `S` 1–255, default 6), followed by 1–32
  // row lines": no text gives a pattern with rows and speed 0.
  const at = AUDIO.PATTERNS - MEM.AUDIO + 3 * AUDIO.PATTERN_SIZE
  const c = emptyCart()
  c.audio[at + 1] = 1
  assert.match(validateCart(c)[0].message, /pattern 3 has speed 0; speed must be 1–255/)
  assert.throws(() => serializeCart(c), /pattern 3 has speed 0/)
  c.audio[at] = 1
  assert.deepEqual(parsed(serializeCart(c)), c)
})

test('F11: one mistake is one error — a bad line is not also held against the lines after it', () => {
  // header: a line that was refused is not remembered as a key
  assert.deepEqual(errorsOf(cartText(': x', ': y')).map((e) => e.line), [2, 3])
  assert.deepEqual(errorsOf(cartText('__proto__: x', '__proto__: y')).map((e) => e.line), [2, 3])
  const thrice = errorsOf(cartText('a: 1', 'a: 2', 'a: 3'))
  assert.deepEqual(thrice.map((e) => e.line), [3, 4])
  assert.match(thrice[1].message, /first on line 2/)
  // a key=value token that was refused is not judged a second time
  oneError(cartText('== instruments ==', '0: wave=1 wave=99'), 3, 'instruments', /"wave" is given twice/)
  oneError(cartText('== songs ==', '0: start=0 end=1 tempo=fast'), 3, 'songs', /unknown song key "tempo"/)
  oneError(cartText('== songs ==', '0: start=0 start=x end=1'), 3, 'songs', /"start" is given twice/)
})

test('F12: rows beyond a full block are reported once, whatever they contain', () => {
  const rows = Array(8).fill('12345678')
  oneError(cartText('== sprites ==', '# 0', ...rows, '11111111', 'too long for a row', 'zz'), 12, 'sprites', /already has its 8 rows/)
  const pattern = Array(32).fill('C-4 0 f')
  oneError(cartText('== patterns ==', '# 0', ...pattern, '...', 'not a row', 'H-9 z z'), 36, 'patterns', /already has 32 rows/)
})

test('F13: a malformed order line still takes its row', () => {
  // 06-cart.md §1: "One line per order row, starting at row 0, at most 64".
  const good = Array(64).fill('00 -- -- --')
  assert.deepEqual(errorsOf(cartText('== order ==', '00 01', ...good)).map((e) => e.line), [3, 67])
  assert.deepEqual(errorsOf(cartText('== order ==', ...good.slice(0, 63), 'xx -- -- --', '00 -- -- --')).map((e) => e.line), [66, 67])
})
