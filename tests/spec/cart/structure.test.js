// Black-box tests of the overall shape of a text cart (docs/spec/06-cart.md §1
// "Structure" and "code"): the first line, the header, section order, the code
// section, comments, blank lines and line endings.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseCart, emptyCart } from '../../../src/cart/text.js'
import { parser, doc, expectCart, assertSameCart, blankCart, SECTION_NAMES } from './_util.js'

const { parseOk, parseResult, errorAt } = parser(parseCart)

// The example cart printed in 06-cart.md §1, line for line.
const GLOW_WORM = [
  'lantern cart v1',
  'title: Glow Worm',
  'author: Lantern Team',
  'desc: Eat the fireflies, mind the walls.',
  '',
  '== code ==',
  'fn init() { }',
  'fn update() { }',
  'fn draw() { clear(1); sprite(1, 92, 60) }',
  '== sprites ==',
  "; the worm's head",
  '# 1',
  '..6666..',
  '.666666.',
  '66066066',
  '66666666',
  '66666666',
  '66600666',
  '.666666.',
  '..6666..',
  '== flags ==',
  '1: 01',
  '== map ==',
  '@ 0 0',
  '0101..01',
  '== instruments ==',
  '0: wave=2 attack=0 decay=8 sustain=6 release=6',
  '== patterns ==',
  '# 0 speed=6',
  'C-4 0 f',
  '...',
  'E-4 0 f',
  'off',
  '== order ==',
  '00 -- -- --',
  '== songs ==',
  '0: start=0 end=0 loop=0',
]

/** What the example cart must parse to, worked out by hand. */
const GLOW_WORM_WANT = {
  meta: { title: 'Glow Worm', author: 'Lantern Team', desc: 'Eat the fireflies, mind the walls.' },
  code: 'fn init() { }\nfn update() { }\nfn draw() { clear(1); sprite(1, 92, 60) }',
  sprites: {
    // sprite 1 covers sheet x 8…15, so bytes 4…7 of each of the first eight 64-byte rows
    [0 * 64 + 4]: [0x00, 0x66, 0x66, 0x00], // ..6666..
    [1 * 64 + 4]: [0x60, 0x66, 0x66, 0x06], // .666666.
    [2 * 64 + 4]: [0x66, 0x60, 0x06, 0x66], // 66066066
    [3 * 64 + 4]: [0x66, 0x66, 0x66, 0x66], // 66666666
    [4 * 64 + 4]: [0x66, 0x66, 0x66, 0x66],
    [5 * 64 + 4]: [0x66, 0x06, 0x60, 0x66], // 66600666
    [6 * 64 + 4]: [0x60, 0x66, 0x66, 0x06],
    [7 * 64 + 4]: [0x00, 0x66, 0x66, 0x00],
  },
  flags: { 1: 0x01 },
  map: { 0: [1, 1, 0, 1] },
  audio: {
    0: [2, 0, 8, 6, 6, 0, 0, 0], // instrument 0
    0x80: [6, 4, 37, 0x0f, 0, 0, 41, 0x0f, 97, 0], // pattern 0: C-4, …, E-4, off
    0xce0: [0, 0xff, 0xff, 0xff], // order row 0
    // song 0 is start=0 end=0 loop=0: four zero bytes
  },
}

test("the spec's own example cart parses to exactly the documented bytes", () => {
  const r = parseResult(doc(GLOW_WORM))
  expectCart(r.cart, GLOW_WORM_WANT)
  assert.equal(r.codeStartLine, 7)
})

// ---------------------------------------------------------------------------
// the smallest carts

test('a cart with nothing but the first line is an empty cart', () => {
  expectCart(parseOk('lantern cart v1\n'))
  expectCart(parseOk('lantern cart v1\n\n\n'))
})

test('the last line does not need a line ending', () => {
  expectCart(parseOk('lantern cart v1'))
  const cart = parseOk('lantern cart v1\ntitle: T\n== flags ==\n1: 01')
  expectCart(cart, { meta: { title: 'T' }, flags: { 1: 1 } })
  const code = parseOk('lantern cart v1\n== code ==\nfn init() { }')
  expectCart(code, { code: 'fn init() { }' })
})

test('emptyCart() equals a cart parsed from an empty file body', () => {
  const made = emptyCart()
  expectCart(made)
  assertSameCart(parseOk('lantern cart v1\n'), made)
  // and each call returns fresh arrays
  made.sprites[0] = 1
  made.audio[0] = 1
  made.meta.title = 'changed'
  expectCart(emptyCart())
})

test('every section may be present and empty', () => {
  const cart = parseOk(doc(['lantern cart v1', ...SECTION_NAMES.map((n) => `== ${n} ==`)]))
  expectCart(cart)
})

// ---------------------------------------------------------------------------
// header

test('header: title, author and desc; values are trimmed', () => {
  const cart = parseOk(doc([
    'lantern cart v1',
    'title:    Glow Worm   ',
    'author: Lantern Team',
    'desc:  Eat the fireflies, mind the walls.  ',
  ]))
  expectCart(cart, {
    meta: { title: 'Glow Worm', author: 'Lantern Team', desc: 'Eat the fireflies, mind the walls.' },
  })
})

test('header: missing standard keys are empty strings; keys may come in any order', () => {
  expectCart(parseOk('lantern cart v1\nauthor: Someone\n'), { meta: { author: 'Someone' } })
  const cart = parseOk(doc(['lantern cart v1', 'desc: D', 'title: T', 'author: A']))
  expectCart(cart, { meta: { title: 'T', author: 'A', desc: 'D' } })
})

test('header: an empty value is allowed, with or without a space after the colon', () => {
  const cart = parseOk(doc(['lantern cart v1', 'title:', 'author: ', 'desc: x']))
  expectCart(cart, { meta: { title: '', author: '', desc: 'x' } })
})

test('header: the value may be written straight after the colon', () => {
  const cart = parseOk(doc(['lantern cart v1', 'title:Tight', 'author:A B']))
  expectCart(cart, { meta: { title: 'Tight', author: 'A B' } })
})

test('header: a value keeps its own colons, equals signs and inner spaces', () => {
  const cart = parseOk(doc([
    'lantern cart v1',
    'title: Worm: The Return',
    'author: a = b, c == d',
    'desc: two  spaces; a semicolon # and a hash',
  ]))
  expectCart(cart, {
    meta: {
      title: 'Worm: The Return',
      author: 'a = b, c == d',
      desc: 'two  spaces; a semicolon # and a hash',
    },
  })
})

test('header: other keys are kept as extra metadata', () => {
  const cart = parseOk(doc([
    'lantern cart v1',
    'title: T',
    'version: 1.2',
    'author: A',
    'players: 2',
    'desc: D',
    'url: https://example.test/worm',
  ]))
  expectCart(cart, {
    meta: {
      title: 'T', author: 'A', desc: 'D',
      version: '1.2', players: '2', url: 'https://example.test/worm',
    },
  })
  // extra values are strings, exactly as written
  assert.equal(cart.meta.players, '2')
})

test('header: blank lines are ignored, before, between and after the keys', () => {
  const cart = parseOk(doc([
    'lantern cart v1',
    '',
    'title: T',
    '',
    '',
    'author: A',
    '',
    '== code ==',
    'fn init() { }',
  ]))
  expectCart(cart, { meta: { title: 'T', author: 'A' }, code: 'fn init() { }' })
})

test('header: text outside ASCII survives', () => {
  const cart = parseOk(doc(['lantern cart v1', 'title: Glühwürmchen ✦', 'author: 灯籠', 'desc: café — naïve']))
  expectCart(cart, { meta: { title: 'Glühwürmchen ✦', author: '灯籠', desc: 'café — naïve' } })
})

// ---------------------------------------------------------------------------
// code

test('code: the lines up to the next section, joined with "\\n", verbatim', () => {
  const code = [
    '// a comment',
    'var t = 0',
    '',
    'fn update() {',
    '    t += 1   ',
    '\tif pressed(BTN_A) { play(1) }',
    '}',
  ]
  const r = parseResult(doc(['lantern cart v1', 'title: T', '', '== code ==', ...code, '== flags ==', '1: 01']))
  expectCart(r.cart, { meta: { title: 'T' }, code: code.join('\n'), flags: { 1: 1 } })
  assert.equal(r.codeStartLine, 5)
})

test('code: trailing blank lines are removed, inner and leading ones are kept', () => {
  const r = parseResult(doc([
    'lantern cart v1',
    '== code ==',
    '',
    'fn init() { }',
    '',
    '',
    'fn draw() { }',
    '',
    '',
    '== flags ==',
    '1: 01',
  ]))
  assert.equal(r.cart.code, '\nfn init() { }\n\n\nfn draw() { }')
  assert.equal(r.codeStartLine, 3)

  const atEnd = parseOk('lantern cart v1\n== code ==\nfn init() { }\n\n\n\n')
  assert.equal(atEnd.code, 'fn init() { }')
})

test('code: lines that look like comments or asset syntax are still code', () => {
  const code = [
    '; not a cart comment here',
    '# 1',
    '..6666..',
    '1: 01',
    '@ 2 1',
    '0: wave=3',
    'C-4 0 f',
    '00 -- -- --',
    '// == sprites ==',
    'print("== map ==", 0, 0, 6)',
    'if a == b { }',
  ]
  const cart = parseOk(doc(['lantern cart v1', '== code ==', ...code]))
  expectCart(cart, { code: code.join('\n') })
})

test('code: only a line of exactly "== name ==" ends the code; an indented look-alike is code', () => {
  // Wick has block comments (04-wick.md), so a program can hold such a line. In the code
  // section leading spaces are not ignored, so this is not a section line.
  const code = [
    '/* layout notes',
    '   == map ==',
    '   the map is 128 x 64 tiles',
    '*/',
    'fn draw() { }',
  ]
  const cart = parseOk(doc(['lantern cart v1', '== code ==', ...code, '== flags ==', '1: 01']))
  expectCart(cart, { code: code.join('\n'), flags: { 1: 1 } })
})

test('code: an empty code section is the empty string', () => {
  expectCart(parseOk('lantern cart v1\n== code ==\n'))
  expectCart(parseOk('lantern cart v1\n== code ==\n\n\n== flags ==\n2: 03\n'), { flags: { 2: 3 } })
  expectCart(parseOk('lantern cart v1\n== flags ==\n2: 03\n'), { flags: { 2: 3 } }) // no code section at all
})

test('code: codeStartLine is the file line of the first code line, wherever the section is', () => {
  const lines = [
    'lantern cart v1', // 1
    'title: T', // 2
    '== flags ==', // 3
    '1: 01', // 4
    '== order ==', // 5
    '00 -- -- --', // 6
    '== code ==', // 7
    'fn init() { }', // 8
    'fn draw() { }', // 9
    '== songs ==', // 10
    '0: start=0 end=0', // 11
  ]
  const r = parseResult(doc(lines))
  assert.equal(r.codeStartLine, 8)
  expectCart(r.cart, {
    meta: { title: 'T' },
    code: 'fn init() { }\nfn draw() { }',
    flags: { 1: 1 },
    audio: { 0xce0: [0, 0xff, 0xff, 0xff], 0xde0: [0, 0, 0xff, 0] },
  })
})

test('code: text outside ASCII survives', () => {
  const cart = parseOk(doc(['lantern cart v1', '== code ==', 'fn draw() { print("né — 灯", 0, 0, 6) }']))
  assert.equal(cart.code, 'fn draw() { print("né — 灯", 0, 0, 6) }')
})

// ---------------------------------------------------------------------------
// sections in any order

test('sections may come in any order', () => {
  // split the example into its header and sections, then shuffle the sections
  const header = GLOW_WORM.slice(0, 5)
  const sections = []
  for (const line of GLOW_WORM.slice(5)) {
    if (/^== \w+ ==$/.test(line)) sections.push([])
    sections[sections.length - 1].push(line)
  }
  assert.equal(sections.length, 8)
  const orders = [
    [7, 6, 5, 4, 3, 2, 1, 0], // reversed
    [3, 0, 7, 1, 5, 2, 6, 4],
    [1, 2, 3, 4, 5, 6, 7, 0], // code last
    [4, 7, 0, 6, 2, 5, 3, 1],
  ]
  for (const order of orders) {
    const lines = [...header, ...order.flatMap((i) => sections[i])]
    const r = parseResult(doc(lines))
    expectCart(r.cart, GLOW_WORM_WANT)
    assert.equal(r.codeStartLine, lines.indexOf('== code ==') + 2, `order ${order}`)
  }
})

test('any subset of the sections is a valid cart', () => {
  const header = GLOW_WORM.slice(0, 5)
  const sections = {}
  let name = null
  for (const line of GLOW_WORM.slice(5)) {
    const m = /^== (\w+) ==$/.exec(line)
    if (m) { name = m[1]; sections[name] = [] }
    sections[name].push(line)
  }
  for (const only of SECTION_NAMES) {
    const cart = parseOk(doc([...header, ...sections[only]]))
    const key = { code: 'code', sprites: 'sprites', flags: 'flags', map: 'map' }[only] ?? 'audio'
    const want = { meta: GLOW_WORM_WANT.meta }
    if (key !== 'audio') want[key] = GLOW_WORM_WANT[key]
    else {
      const at = { instruments: 0, patterns: 0x80, order: 0xce0 }[only]
      want.audio = at === undefined ? {} : { [at]: GLOW_WORM_WANT.audio[at] }
    }
    expectCart(cart, want)
  }
})

// ---------------------------------------------------------------------------
// line endings

test('CRLF line endings: the "\\r" before each "\\n" is ignored', () => {
  const lf = doc(GLOW_WORM)
  const crlf = GLOW_WORM.map((l) => l + '\r\n').join('')
  const r = parseResult(crlf)
  expectCart(r.cart, GLOW_WORM_WANT)
  assert.equal(r.codeStartLine, 7)
  assert.ok(!r.cart.code.includes('\r'), 'code must not keep carriage returns')
  assertSameCart(r.cart, parseOk(lf))
})

test('any number of "\\r" before a line feed is ignored: CR CR LF, CR CR CR LF, mixed', () => {
  // 06-cart.md §1: "Lines end in `\n` (any `\r` characters directly before it are
  // ignored)."
  const want = parseOk(doc(GLOW_WORM))
  for (const end of ['\r\r\n', '\r\r\r\n', '\r\r\r\r\r\r\r\r\n']) {
    const r = parseResult(GLOW_WORM.map((l) => l + end).join(''))
    expectCart(r.cart, GLOW_WORM_WANT)
    assert.equal(r.codeStartLine, 7, 'the line numbers do not change')
    assert.ok(!r.cart.code.includes('\r'), 'code must not keep carriage returns')
    assert.deepEqual(r.cart, want)
  }
  const ends = ['\n', '\r\n', '\r\r\n', '\r\r\r\n']
  const mixed = parseResult(GLOW_WORM.map((l, i) => l + ends[i % ends.length]).join(''))
  assert.deepEqual(mixed.cart, want)
  assert.equal(mixed.codeStartLine, 7)
})

test('line 1 and section lines are exact once the "\\r"s before the line feed are gone', () => {
  const cart = parseOk('lantern cart v1\r\r\ntitle: T\r\r\n\r\r\n== code ==\r\r\nfn init() { }\r\r\n== flags ==\r\r\r\n1: 01\r\r\n')
  expectCart(cart, { meta: { title: 'T' }, code: 'fn init() { }', flags: { 1: 1 } })
})

test('errors in a file with doubled "\\r" are reported on the same lines', () => {
  const text = 'lantern cart v1\ntitle: T\n\n== flags ==\n1: 01\n1: zz\n'
  const first = errorAt(text, { line: 6, section: 'flags' })
  const doubled = errorAt(text.replaceAll('\n', '\r\r\n'), { line: 6, section: 'flags' })
  assert.equal(doubled.message, first.message)
})

test('CRLF: header values and code lines lose only the line ending', () => {
  const cart = parseOk([
    'lantern cart v1',
    'title: Spaced out   ',
    'k: v',
    '',
    '== code ==',
    'fn init() {',
    '  music(0)  ',
    '}',
    '',
    '== flags ==',
    '5: 0a',
    '',
  ].join('\r\n'))
  expectCart(cart, {
    meta: { title: 'Spaced out', k: 'v' },
    code: 'fn init() {\n  music(0)  \n}',
    flags: { 5: 0x0a },
  })
})

test('mixed LF and CRLF line endings in one file', () => {
  const text = 'lantern cart v1\r\ntitle: Mixed\n== flags ==\r\n1: 01\n2: 02\r\n== code ==\nfn init() { }\r\nfn draw() { }\n'
  const r = parseResult(text)
  expectCart(r.cart, {
    meta: { title: 'Mixed' },
    code: 'fn init() { }\nfn draw() { }',
    flags: { 1: 1, 2: 2 },
  })
  assert.equal(r.codeStartLine, 7)
})

// ---------------------------------------------------------------------------
// comments and blank lines, across all the asset sections at once

test('comments and blank lines are ignored in every section except code', () => {
  const noisy = []
  for (const line of GLOW_WORM) {
    noisy.push(line)
    const inAssets = noisy.includes('== sprites ==')
    if (inAssets) noisy.push('', '; a comment after every line', '   ; and an indented one   ')
  }
  const r = parseResult(doc(noisy))
  expectCart(r.cart, GLOW_WORM_WANT)
})

test('leading and trailing spaces are ignored in every section except code', () => {
  const start = GLOW_WORM.indexOf('== sprites ==')
  const padded = GLOW_WORM.map((line, i) => (i > start && !line.startsWith('==') ? `   ${line}  ` : line))
  expectCart(parseOk(doc(padded)), GLOW_WORM_WANT)
})

test('parsing does not depend on earlier calls', () => {
  const first = parseOk(doc(GLOW_WORM))
  first.sprites.fill(9)
  first.audio.fill(9)
  first.meta.title = 'scribbled'
  expectCart(parseOk(doc(GLOW_WORM)), GLOW_WORM_WANT)
  expectCart(parseOk('lantern cart v1\n'), {})
  assertSameCart(parseOk('lantern cart v1\n'), blankCart())
})
