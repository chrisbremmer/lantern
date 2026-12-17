// parseCart: the first line, the header, section structure and the code section
// (docs/spec/06-cart.md §1 "Structure" and "code").
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseCart, emptyCart, CART_MAGIC, SECTION_NAMES } from '../../../src/cart/text.js'
import { HELLO, cartText, parsed, errorsOf, oneError } from './_util.js'

test('the smallest cart is just the first line', () => {
  for (const text of ['lantern cart v1', 'lantern cart v1\n', 'lantern cart v1\n\n\n']) {
    const r = parseCart(text)
    assert.equal(r.ok, true)
    assert.deepEqual(r.cart, emptyCart())
    assert.equal(r.codeStartLine, 1)
    assert.deepEqual(r.warnings, [])
  }
  assert.equal(CART_MAGIC, 'lantern cart v1')
  assert.deepEqual([...SECTION_NAMES], ['code', 'sprites', 'flags', 'map', 'instruments', 'patterns', 'order', 'songs'])
})

test('a wrong first line is one clear error and nothing else', () => {
  oneError('not a cart', 1, 'header', /not a Lantern cart.*lantern cart v1/)
  oneError('', 1, 'header', /empty/)
  oneError('\nlantern cart v1\n', 1, 'header', /line 1 must be exactly/)
  oneError('lantern cart v2\ntitle: x\n== nope ==\n', 1, 'header', /version 2/)
  oneError('fn init() { }\nfn draw() { }\n== wat ==\n', 1, 'header', /not a Lantern cart/)
})

test('a first line that is nearly right is reported, and the rest is still checked', () => {
  for (const first of ['Lantern Cart v1', 'lantern cart v1 ', ' lantern cart v1', 'lantern  cart v1']) {
    const errors = errorsOf(`${first}\ntitle: x\n== flags ==\n1: zz\n`)
    assert.equal(errors.length, 2, first)
    assert.equal(errors[0].line, 1)
    assert.match(errors[0].message, /exactly "lantern cart v1"/)
    assert.equal(errors[1].line, 4)
    assert.equal(errors[1].section, 'flags')
  }
})

test('input that is not a string is an error, not an exception', () => {
  for (const value of [undefined, null, 42, {}, [], new Uint8Array(4)]) {
    const r = parseCart(value)
    assert.equal(r.ok, false)
    assert.equal(r.errors[0].line, 1)
    assert.match(r.errors[0].message, /must be a string/)
  }
  assert.match(parseCart(new Uint8Array(4)).errors[0].message, /UTF-8/)
})

test('\\r\\n line ends give the same cart as \\n', () => {
  const crlf = HELLO.replace(/\n/g, '\r\n')
  assert.notEqual(crlf, HELLO)
  const a = parseCart(HELLO)
  const b = parseCart(crlf)
  assert.equal(b.ok, true)
  assert.deepEqual(b.cart, a.cart)
  assert.equal(b.codeStartLine, a.codeStartLine)
  assert.ok(!b.cart.code.includes('\r'))
  // and a file without a final newline
  assert.deepEqual(parsed(HELLO.trimEnd()), a.cart)
  assert.deepEqual(parsed(crlf.trimEnd() + '\r'), a.cart)
})

test('every \\r directly before a line end is ignored; a \\r anywhere else is text', () => {
  // 06-cart.md §1: "Lines end in `\n` (any `\r` characters directly before it are
  // ignored)." Until the spec revision this said "a `\r`", and only one was dropped.
  const c = parsed('lantern cart v1\r\ntitle: a\rb\r\n== code ==\r\nx\ry\r\n')
  assert.equal(c.meta.title, 'a\rb')
  assert.equal(c.code, 'x\ry')
  assert.equal(parsed('lantern cart v1\n== code ==\nx\r\r\ny\n').code, 'x\ny')
  assert.equal(parsed('lantern cart v1\n== code ==\nx\r\r\r\r\ny\r\r\n').code, 'x\ny')
  // not directly before the line feed: a space or a tab in between keeps the \r
  assert.equal(parsed('lantern cart v1\n== code ==\nx\r \r\ny\r\t\n\rz\n').code, 'x\r \ny\r\t\n\rz')
  // a line of nothing but \r is an empty line
  assert.equal(parsed('lantern cart v1\n== code ==\nx\n\r\r\ny\n\r\r\n\r\n').code, 'x\n\ny')
})

test('\\r\\r\\n line ends (CR LF text saved as CR LF again) give the same cart as \\n', () => {
  const a = parseCart(HELLO)
  for (const end of ['\r\r\n', '\r\r\r\n']) {
    const b = parseCart(HELLO.replace(/\n/g, end))
    assert.equal(b.ok, true)
    assert.deepEqual(b.cart, a.cart)
    assert.equal(b.codeStartLine, a.codeStartLine)
    assert.deepEqual(b.warnings, a.warnings)
    assert.ok(!b.cart.code.includes('\r'))
  }
  // the first line and section lines are exact once the \r characters are gone
  const c = parsed('lantern cart v1\r\r\n== code ==\r\r\nx\r\r\n== flags ==\r\r\r\n1: 01\r\r\n')
  assert.equal(c.code, 'x')
  assert.equal(c.flags[1], 1)
  // errors keep their lines
  const plain = 'lantern cart v1\n== flags ==\n1: 01\n2: zz\n== nope ==\n'
  const want = parseCart(plain)
  const got = parseCart(plain.replace(/\n/g, '\r\r\n'))
  assert.equal(want.ok, false)
  assert.deepEqual(got, want)
})

test('the end of the file ends the last line: \\r characters there are ignored too', () => {
  // The spec speaks of "\r characters directly before" the "\n"; a last line without
  // its "\n" is read the same way (notes/issues/revisions-cart.md), so that no cart
  // parseCart returns has a code line ending in "\r".
  const a = parsed(HELLO)
  assert.deepEqual(parsed(HELLO.trimEnd() + '\r\r'), a)
  assert.equal(parsed('lantern cart v1\n== code ==\nx\ny\r\r').code, 'x\ny')
  assert.equal(parsed('lantern cart v1\n== code ==\nx\r\r').code, 'x')
  assert.equal(parsed('lantern cart v1\r\r').code, '')
  assert.equal(parsed('lantern cart v1\ntitle: T\r\r').meta.title, 'T')
})

test('a byte order mark before the first line is ignored', () => {
  assert.deepEqual(parsed('\ufeff' + HELLO), parsed(HELLO))
})

test('header: standard keys, trimming, blank lines, colons in values', () => {
  const c = parsed(cartText('', 'title:   Glow Worm  ', '', 'author:Lantern Team', 'desc: Eat: the fireflies, mind the walls. ', ''))
  assert.deepEqual(c.meta, { title: 'Glow Worm', author: 'Lantern Team', desc: 'Eat: the fireflies, mind the walls.' })
})

test('header: missing standard keys are empty strings', () => {
  assert.deepEqual(parsed(cartText('author: me')).meta, { title: '', author: 'me', desc: '' })
})

test('header: other keys are kept as extra metadata, in file order after the standard three', () => {
  const c = parsed(cartText('version: 1.2', 'desc: d', 'play time : 5 min', 'title: t', 'Title: other', 'empty:'))
  assert.deepEqual(Object.keys(c.meta), ['title', 'author', 'desc', 'version', 'play time', 'Title', 'empty'])
  assert.deepEqual(c.meta, { title: 't', author: '', desc: 'd', version: '1.2', 'play time': '5 min', Title: 'other', empty: '' })
  assert.equal(Object.getPrototypeOf(c.meta), Object.prototype)
})

test('header: every malformed line is reported', () => {
  const errors = errorsOf(
    cartText(
      'title: ok', //                    2
      'just some words', //              3
      ': no key', //                     4
      'title: again', //                 5
      '; a comment', //                  6
      '__proto__: sneaky', //            7
      '=== code ===', //                 8
      'fn init() { }' //                 9
    )
  )
  assert.deepEqual(errors.map((e) => e.line), [3, 4, 5, 6, 7, 8, 9])
  assert.ok(errors.every((e) => e.section === 'header'))
  assert.match(errors[0].message, /expected "key: value".*found "just some words".*== code ==/)
  assert.match(errors[1].message, /no key before the ":"/)
  assert.match(errors[2].message, /"title" appears twice \(first on line 2\)/)
  assert.match(errors[3].message, /comments are only allowed inside sections/)
  assert.match(errors[4].message, /__proto__/)
  assert.match(errors[5].message, /is not a section line; write exactly "== name =="/)
  assert.match(errors[6].message, /expected "key: value"/)
})

test('sections may come in any order, and all are optional', () => {
  const c = parsed(
    cartText('title: t', '== songs ==', '1: start=2 end=3', '== flags ==', '7: 80', '== code ==', 'fn draw() { }', '== map ==', 'ab')
  )
  assert.equal(c.code, 'fn draw() { }')
  assert.equal(c.flags[7], 0x80)
  assert.equal(c.map[0], 0xab)
  assert.deepEqual([...c.audio.slice(0xde4, 0xde8)], [2, 3, 0xff, 0])
  assert.equal(parseCart(cartText('== songs ==', '== flags ==', '== code ==', 'x')).codeStartLine, 5)
})

test('an unknown section is an error, and its lines are skipped', () => {
  const e = oneError(cartText('== code ==', 'x', '== palette ==', 'zz zz zz', '# 999', '== flags ==', '1: 01'), 4, 'palette', /unknown section "palette"; the sections are code, sprites, flags, map, instruments, patterns, order, songs/)
  assert.equal(e.col, undefined)
})

test('a section name in the wrong case is an error that says what to write', () => {
  oneError(cartText('== Sprites ==', '# 1', ...Array(8).fill('........')), 2, 'sprites', /unknown section "Sprites".*write "== sprites =="/)
})

test('a repeated section is an error; its contents are still checked', () => {
  const errors = errorsOf(cartText('== flags ==', '1: 01', '== map ==', '01', '== flags ==', '2: zz'))
  assert.deepEqual(errors.map((e) => [e.line, e.section]), [[6, 'flags'], [7, 'flags']])
  assert.match(errors[0].message, /section "flags" appears twice \(first on line 2\)/)
  assert.match(errors[1].message, /two hex digits/)
  oneError(cartText('== code ==', 'a', '== code ==', 'b'), 4, 'code', /appears twice/)
})

test('a section line must be exact: in the header and in data sections, spacing variants are errors', () => {
  for (const line of ['==sprites==', ' == sprites ==', '== sprites == ', '==  sprites  ==', '== SPRITES==', '\t== sprites ==']) {
    oneError(cartText(line, '# 1', ...Array(8).fill('........')), 2, 'sprites', /must be exactly "== sprites =="/)
    oneError(cartText('== flags ==', '1: 01', line, '# 1', ...Array(8).fill('........')), 4, 'sprites', /must be exactly "== sprites =="/)
  }
})

test('a section line must be exact: in code, anything else is code', () => {
  const body = ['/* notes', '   == map ==', '==sprites==', '== flags == ', '*/', 'fn draw() { }']
  const c = parsed(cartText('== code ==', ...body, '== flags ==', '1: 01'))
  assert.equal(c.code, body.join('\n'))
  assert.equal(c.flags[1], 1)
  assert.ok(c.map.every((b) => b === 0))
})

test('in a data section, other lines starting with == are reported as bad section lines', () => {
  oneError(cartText('== flags ==', '1: 01', '=== map ===', '2: 02'), 4, 'flags', /"=== map ===" is not a section line/)
  oneError(cartText('== flags ==', '==nonsense==', '1: 01'), 3, 'flags', /must be exactly "== name =="/)
})

test('code is verbatim: indentation, blank lines, comment characters, trailing spaces', () => {
  const body = ['', '  // leading blank line above', '; not a comment here', '# nor this', '\tlet s = "== not a section =="', 'x  ', '', 'fn f() { }  ']
  const r = parseCart(cartText('title: t', '', '== code ==', ...body, '', '   ', '', '== flags ==', '1: 01'))
  assert.equal(r.ok, true)
  assert.equal(r.cart.code, body.join('\n'))
  assert.equal(r.codeStartLine, 5)
  assert.equal(r.cart.flags[1], 1)
})

test('code: trailing blank lines are removed, at the end of the file too', () => {
  assert.equal(parsed(cartText('== code ==', 'a', 'b', '', '  ', '\t')).code, 'a\nb')
  assert.equal(parsed(cartText('== code ==')).code, '')
  assert.equal(parsed(cartText('== code ==', '', '')).code, '')
  assert.equal(parsed('lantern cart v1\n== code ==\nlast line, no newline').code, 'last line, no newline')
})

test('code: lines that only resemble section lines stay code', () => {
  const body = ['a == b', '  == x ==', '== a == b ==', 'x == y ==', '==', '== ==', '/* == notes == is not exact */']
  assert.equal(parsed(cartText('== code ==', ...body)).code, body.join('\n'))
})

test('code: an exact section line always ends the code, even with an unknown name', () => {
  oneError(cartText('== code ==', '/*', '== notes ==', '*/'), 4, 'notes', /unknown section "notes"/)
})

test('codeStartLine is the absolute line of the first code line', () => {
  assert.equal(parseCart(HELLO).codeStartLine, 7)
  assert.equal(parseCart(cartText('== code ==')).codeStartLine, 3)
  assert.equal(parseCart(cartText('title: t', '== flags ==', '1: 01')).codeStartLine, 1)
})

test('data sections ignore blank lines, ; comments and surrounding spaces', () => {
  const messy = cartText(
    '== flags ==', '', '; comment', '   ; indented comment', '  3: 0a  ', '\t4: 0b\t',
    '== sprites ==', '  # 2  ', ';row comments are fine', ...Array(8).fill('   1.......   '), '',
    '== map ==', '   @ 1 1   ', '', '  0102  ',
    '== order ==', ' 01 -- -- 02 ', '; done'
  )
  const c = parsed(messy)
  assert.equal(c.flags[3], 0x0a)
  assert.equal(c.flags[4], 0x0b)
  assert.equal(c.sprites[8], 0x01)
  assert.deepEqual([...c.map.slice(129, 131)], [1, 2])
  assert.deepEqual([...c.audio.slice(0xce0, 0xce4)], [1, 0xff, 0xff, 2])
})

test('every problem in a cart is reported in one pass, in file order', () => {
  const text = cartText(
    'title t', //                 2  header
    '== code ==', //              3
    'fn draw() { }', //           4
    '== sprites ==', //           5
    '# 1', //                     6  too few rows
    '..x.....', //                7  bad pixel
    '== flags ==', //             8
    '300: 01', //                 9  no such sprite
    '== map ==', //              10
    '0', //                      11  odd
    '== instruments ==', //      12
    '0: wave=9', //              13  range
    '== patterns ==', //         14
    '# 0', //                    15
    'H-4 0 f', //                16  bad note
    '== order ==', //            17
    '00 01', //                  18  too few
    '== songs ==', //            19
    '9: start=0 end=0' //        20  no such song
  )
  const errors = errorsOf(text)
  assert.deepEqual(
    errors.map((e) => [e.line, e.section]),
    [[2, 'header'], [6, 'sprites'], [7, 'sprites'], [9, 'flags'], [11, 'map'], [13, 'instruments'], [16, 'patterns'], [18, 'order'], [20, 'songs']]
  )
})

test('a flood of problems is capped at 100 plus a closing note', () => {
  const lines = Array.from({ length: 250 }, (_, i) => `nonsense ${i}`)
  const errors = errorsOf(cartText(...lines))
  assert.equal(errors.length, 101)
  assert.equal(errors[99].line, 101)
  assert.equal(errors[100].line, 102)
  assert.match(errors[100].message, /150 more problems/)
})
