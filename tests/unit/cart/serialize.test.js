// serializeCart and validateCart: the canonical form and the round trip
// (docs/spec/06-cart.md §2).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseCart, serializeCart, validateCart, emptyCart, noteName } from '../../../src/cart/text.js'
import { HELLO, cartText, parsed, rng, randomCart } from './_util.js'

/** Sets sheet pixel (sx, sy) the way the machine reads it. */
function setPixel(sprites, sx, sy, colour) {
  const at = sy * 64 + (sx >> 1)
  sprites[at] = sx & 1 ? (sprites[at] & 0x0f) | (colour << 4) : (sprites[at] & 0xf0) | colour
}

test('an empty cart is the header and an empty code section', () => {
  assert.equal(serializeCart(emptyCart()), 'lantern cart v1\ntitle:\nauthor:\ndesc:\n\n== code ==\n')
})

test('the canonical form, in full', () => {
  const c = emptyCart()
  c.meta.title = 'Glow Worm'
  c.meta.author = 'Lantern Team'
  c.meta.desc = 'Eat the fireflies, mind the walls.'
  c.meta.version = '2'
  c.code = 'fn init() { }\n\nfn draw() { clear(1) }'
  setPixel(c.sprites, 8 + 2, 0, 6) // sprite 1
  setPixel(c.sprites, 8 + 7, 7, 15)
  setPixel(c.sprites, 0, 8, 10) // sprite 16
  c.flags[1] = 0x01
  c.flags[200] = 0xab
  c.map[3 * 128 + 10] = 0x01
  c.map[5 * 128 + 12] = 0xfe
  c.audio.set([2, 0, 8, 6, 6, 0, 0, 0], 0) // instrument 0
  c.audio.set([5, 1, 2, 3, 4, 5, 6, 0xf8], 8 * 9) // instrument 9
  c.audio.set([6, 4, 37, 0x0f, 0, 0, 41, 0x1c, 97, 0], 0x80) // pattern 0
  c.audio.set([255, 1, 96, 0xf0], 0x80 + 47 * 66) // pattern 47
  c.audio.set([0, 0xff, 0xff, 0xff], 0xce0)
  c.audio.set([47, 5, 0xff, 0xff], 0xce0 + 8) // order row 2
  c.audio.set([0, 2, 1, 0], 0xde0 + 4) // song 1
  c.audio.set([2, 2, 0xff, 0], 0xde0 + 28) // song 7

  const expected = [
    'lantern cart v1',
    'title: Glow Worm',
    'author: Lantern Team',
    'desc: Eat the fireflies, mind the walls.',
    'version: 2',
    '',
    '== code ==',
    'fn init() { }',
    '',
    'fn draw() { clear(1) }',
    '== sprites ==',
    '# 1',
    '..6.....',
    '........',
    '........',
    '........',
    '........',
    '........',
    '........',
    '.......f',
    '# 16',
    'a.......',
    '........',
    '........',
    '........',
    '........',
    '........',
    '........',
    '........',
    '== flags ==',
    '1: 01',
    '200: ab',
    '== map ==',
    '@ 10 3',
    '01....',
    '......',
    '....fe',
    '== instruments ==',
    '0: wave=2 attack=0 decay=8 sustain=6 release=6 vibrato=0 vibspeed=0 sweep=0',
    '9: wave=5 attack=1 decay=2 sustain=3 release=4 vibrato=5 vibspeed=6 sweep=-8',
    '== patterns ==',
    '# 0 speed=6',
    'C-4 0 f',
    '...',
    'E-4 1 c',
    'off',
    '# 47 speed=255',
    'B-8 f 0',
    '== order ==',
    '00 -- -- --',
    '-- -- -- --',
    '47 05 -- --',
    '== songs ==',
    '1: start=0 end=2 loop=1',
    '7: start=2 end=2 loop=none',
    '',
  ].join('\n')
  assert.equal(serializeCart(c), expected)
  assert.deepEqual(parsed(expected), c)
})

test('a section with nothing to write is left out, but code is always written', () => {
  const c = emptyCart()
  c.flags[3] = 9
  assert.equal(serializeCart(c), 'lantern cart v1\ntitle:\nauthor:\ndesc:\n\n== code ==\n== flags ==\n3: 09\n')
  const d = emptyCart()
  d.audio.set([0, 0, 0, 0], 0xce0) // order row 0 plays pattern 0 on all channels
  assert.equal(serializeCart(d), 'lantern cart v1\ntitle:\nauthor:\ndesc:\n\n== code ==\n== order ==\n00 00 00 00\n')
})

test('standard keys come first whatever the insertion order; extra keys keep theirs', () => {
  const c = emptyCart()
  c.meta = { zebra: 'z', desc: 'd', apple: 'a', title: 't', author: 'a' }
  assert.equal(serializeCart(c).split('\n').slice(1, 6).join('|'), 'title: t|author: a|desc: d|zebra: z|apple: a')
})

test('map: the bounding box of the non-zero cells, one row per line', () => {
  const c = emptyCart()
  c.map[0] = 1
  assert.match(serializeCart(c), /== map ==\n@ 0 0\n01\n$/)
  c.map[63 * 128 + 127] = 0xff
  const text = serializeCart(c)
  const rows = text.slice(text.indexOf('== map ==')).trimEnd().split('\n')
  assert.equal(rows.length, 2 + 64)
  assert.equal(rows[1], '@ 0 0')
  assert.equal(rows[2], '01' + '..'.repeat(127))
  assert.equal(rows[65], '..'.repeat(127) + 'ff')
  assert.ok(rows.slice(2).every((row) => row.length === 256 && !row.includes(' ')))
})

test('sprites: only sprites with a non-zero pixel, ascending, lower-case hex', () => {
  const c = emptyCart()
  setPixel(c.sprites, 127, 127, 0xc) // sprite 255
  setPixel(c.sprites, 0, 0, 0xd) // sprite 0
  const text = serializeCart(c)
  assert.deepEqual(text.split('\n').filter((line) => line.startsWith('#')), ['# 0', '# 255'])
  assert.ok(text.includes('# 0\nd.......\n'))
  assert.ok(text.endsWith('.......c\n'))
})

test('note names cover 1–96', () => {
  assert.equal(noteName(1), 'C-1')
  assert.equal(noteName(2), 'C#1')
  assert.equal(noteName(12), 'B-1')
  assert.equal(noteName(13), 'C-2')
  assert.equal(noteName(46), 'A-4')
  assert.equal(noteName(96), 'B-8')
})

test('round trip: parse(serialise(c)) deep-equals c for 300 random valid carts', () => {
  const r = rng(0x1a47e12)
  for (let i = 0; i < 300; i++) {
    const c = randomCart(r)
    assert.deepEqual(validateCart(c), [], `cart ${i}`)
    const text = serializeCart(c)
    const back = parseCart(text)
    assert.equal(back.ok, true, `cart ${i}: ${JSON.stringify(back.errors)}\n${text}`)
    assert.deepEqual(back.cart, c, `cart ${i}`)
    assert.deepEqual(back.warnings, [], `cart ${i}`)
    assert.equal(serializeCart(back.cart), text, `cart ${i}: canonical text is stable`)
  }
})

test('round trip: extremes', () => {
  const full = emptyCart()
  full.sprites.fill(0xff)
  full.flags.fill(0xff)
  full.map.fill(0xff)
  for (let n = 0; n < 16; n++) full.audio.set([5, 255, 255, 15, 255, 255, 255, 255], n * 8)
  for (let n = 0; n < 48; n++) {
    const at = 0x80 + n * 66
    full.audio[at] = 255
    full.audio[at + 1] = 32
    for (let row = 0; row < 32; row++) full.audio.set([96, 0xff], at + 2 + row * 2)
  }
  full.audio.fill(47, 0xce0, 0xde0)
  for (let n = 0; n < 8; n++) full.audio.set([63, 63, 63, 0], 0xde0 + n * 4)
  full.code = 'x'.repeat(5000)
  assert.deepEqual(parsed(serializeCart(full)), full)

  // values that are easy to lose: the last order row, a song whose only content is loop=none
  const edge = emptyCart()
  edge.audio[0xce0 + 255] = 3
  edge.audio[0xde0 + 2] = 0xff
  edge.audio[0x80 + 1] = 1 // pattern 0: one empty row …
  edge.audio[0x80] = 1 // … at speed 1
  edge.audio[7] = 0x80 // sweep −128
  const text = serializeCart(edge)
  assert.ok(text.includes('-- -- -- 03\n== songs ==\n0: start=0 end=0 loop=none\n'))
  assert.ok(text.includes('# 0 speed=1\n...\n'))
  assert.ok(text.includes('sweep=-128\n'))
  assert.deepEqual(parsed(text), edge)
})

test('the example cart survives the round trip and its canonical text is a fixed point', () => {
  const c = parsed(HELLO)
  const text = serializeCart(c)
  assert.deepEqual(parsed(text), c)
  assert.equal(serializeCart(parsed(text)), text)
  // comments and the song line that says nothing are the only things lost
  assert.ok(!text.includes('; the lantern'))
  assert.ok(!text.includes('== songs =='))
})

test('code may hold lines that only resemble section lines', () => {
  const c = emptyCart()
  c.code = '/*\n  == map ==\n==sprites==\n== a b ==\n*/'
  c.flags[1] = 1
  assert.deepEqual(validateCart(c), [])
  assert.deepEqual(parsed(serializeCart(c)), c)
  // a section line followed by something other than "\r" before the line end is not
  // exactly a section line either, so it is code and is kept
  c.code = '/*\n== flags ==\r \n== flags ==\rx\n*/'
  assert.deepEqual(validateCart(c), [])
  assert.deepEqual(parsed(serializeCart(c)), c)
  assert.equal(c.flags[1], 1)
})

test('a code line that is a section line but for \\r characters at its end is refused', () => {
  // 06-cart.md §1: "any `\r` characters directly before [the `\n`] are ignored", and
  // serializeCart leaves them out, so in the file the line would be exactly
  // "== flags ==" and the rest of the code would be read as flags. (Before the spec
  // revision one "\r" was kept and such a line was code.)
  for (const line of ['== flags ==\r', '== flags ==\r\r', '== flags ==\r\r\r\r']) {
    for (const code of [`/*\n${line}\n*/`, line, `x\n${line}`]) {
      const c = emptyCart()
      c.code = code
      const problems = validateCart(c)
      assert.equal(problems.length, 1, JSON.stringify(code))
      assert.equal(problems[0].section, 'code')
      assert.match(problems[0].message, /code line \d \("== flags ==\\r.*would be read as a section line/)
      assert.throws(() => serializeCart(c), /would be read as a section line/)
    }
  }
  // and the text that such a line comes from starts the section
  const c = parsed('lantern cart v1\n== code ==\nx\n== flags ==\r\r\n1: 01\n')
  assert.equal(c.code, 'x')
  assert.equal(c.flags[1], 1)
})

test('what the text cannot hold is normalised, not refused; carriage returns at code line ends are dropped', () => {
  // History: reconciliation (notes/issues/cart-reconcile.md, C1) made serializeCart keep
  // a "\r" at a code line end, because the spec then ignored only one "\r" before a
  // line feed. The spec revision (notes/issues/revisions-cart.md) reads
  // 06-cart.md §1: "Lines end in `\n` (any `\r` characters directly before it are
  //   ignored)" — so no text can hold a code line that ends in "\r", just as no text
  //   can hold trailing blank lines or padded header values. Such a cart is written
  //   with plain "\n" line ends.
  const c = emptyCart()
  c.code = 'fn init() { }\r\n  x\r\n\r\n   \n\n'
  c.meta.title = '  Padded  '
  c.meta.desc = 'two\nlines\r\n  and a third '
  delete c.meta.author
  assert.deepEqual(validateCart(c), [])
  const text = serializeCart(c)
  assert.equal(text, 'lantern cart v1\ntitle: Padded\nauthor:\ndesc: two lines and a third\n\n== code ==\nfn init() { }\n  x\n')
  const back = parsed(text)
  assert.equal(back.code, 'fn init() { }\n  x')
  assert.equal(serializeCart(back), text)
  assert.deepEqual(parsed(serializeCart(back)), back)
})

test('code from an editor with \\r\\n line ends, saved twice or not, is written with \\n', () => {
  const lf = emptyCart()
  lf.code = 'var t = 0\n\nfn draw() {\n  clear(t)\n}'
  const want = serializeCart(lf)
  for (const end of ['\r\n', '\r\r\n', '\r\r\r\n']) {
    const c = emptyCart()
    c.code = lf.code.replace(/\n/g, end) + end.slice(0, -1) // the last line ends in \r too
    const text = serializeCart(c)
    assert.equal(text, want, JSON.stringify(end))
    assert.ok(!text.includes('\r'))
    assert.equal(c.code.includes('\r'), true, 'the cart object itself is not changed')
  }
  // a \r that is not at the end of a line is part of the line and is kept
  const c = emptyCart()
  c.code = 'a\rb\r\n\rc\r d\r\r\ne'
  assert.equal(serializeCart(c).endsWith('== code ==\na\rb\n\rc\r d\ne\n'), true)
  assert.equal(parsed(serializeCart(c)).code, 'a\rb\n\rc\r d\ne')
  // lines of only \r at the end are trailing blank lines
  c.code = 'x\r\n\r\n\r\r\n\r'
  assert.equal(serializeCart(c).endsWith('== code ==\nx\n'), true)
  c.code = '\r\r\n\r'
  assert.equal(serializeCart(c).endsWith('== code ==\n'), true)
})

test('validateCart lists everything the text format cannot hold; serializeCart throws that list', () => {
  const cases = [
    [(c) => { c.sprites = new Uint8Array(100) }, 'sprites', /cart\.sprites must be exactly 8192 bytes, but it is 100/],
    [(c) => { c.flags = new Array(256).fill(0) }, 'flags', /cart\.flags must be a Uint8Array of 256 bytes, found an array/],
    [(c) => { c.map = new Uint16Array(8192) }, 'map', /cart\.map must be a Uint8Array of 8192 bytes, found a Uint16Array/],
    [(c) => { delete c.audio }, 'audio', /cart\.audio must be a Uint8Array of 3584 bytes/],
    [(c) => { c.code = null }, 'code', /cart\.code must be a string, found null/],
    [(c) => { c.code = 'a\n== sprites ==\nb' }, 'code', /code line 2 \("== sprites =="\) would be read as a section line/],
    [(c) => { c.code = '== anything ==' }, 'code', /code line 1/],
    [(c) => { c.meta = null }, 'header', /cart\.meta must be an object/],
    [(c) => { c.meta.title = 7 }, 'header', /cart\.meta\.title must be a string/],
    [(c) => { c.meta['a:b'] = 'x' }, 'header', /header key "a:b" cannot contain ":"/],
    [(c) => { c.meta[''] = 'x' }, 'header', /cannot be empty/],
    [(c) => { c.meta[' padded'] = 'x' }, 'header', /cannot start or end with a space/],
    [(c) => { c.meta['; note'] = 'x' }, 'header', /cannot start with ";" or "=="/],
    [(c) => { c.meta['== code'] = 'x ==' }, 'header', /cannot start with ";" or "=="/],
    [(c) => { c.meta['two\nlines'] = 'x' }, 'header', /line break/],
    [(c) => { c.audio[0] = 6 }, 'instruments', /instrument 0 has wave=6, but wave must be 0–5/],
    [(c) => { c.audio[8 + 3] = 16 }, 'instruments', /instrument 1 has sustain=16, but sustain must be 0–15/],
    [(c) => { c.audio[0x80 + 1] = 33 }, 'patterns', /pattern 0 has length 33/],
    [(c) => { c.audio[0x80 + 1] = 2 }, 'patterns', /pattern 0 has speed 0; speed must be 1–255/],
    [(c) => { c.audio[0x80] = 6 }, 'patterns', /pattern 0 has speed 6 but no rows/],
    [(c) => { c.audio.set([6, 1, 0, 0, 40, 0], 0x80) }, 'patterns', /pattern 0 has data in row 1, beyond its length of 1/],
    [(c) => { c.audio.set([6, 1, 98, 0], 0x80 + 66) }, 'patterns', /pattern 1 row 0 has note byte 98/],
    [(c) => { c.audio.set([6, 2, 1, 0, 97, 0x0f], 0x80) }, 'patterns', /pattern 0 row 1 is a note-off but has an instrument or volume/],
    [(c) => { c.audio.set([6, 1, 0, 0x10], 0x80) }, 'patterns', /pattern 0 row 0 is empty but has an instrument or volume/],
    [(c) => { c.audio[0xce0 + 5] = 48 }, 'order', /order row 1, channel 1 is 48; it must be a pattern 0–47 or 255 \(none\)/],
    [(c) => { c.audio[0xde0] = 64 }, 'songs', /song 0 has start=64/],
    [(c) => { c.audio[0xde0 + 5] = 200 }, 'songs', /song 1 has end=200/],
    [(c) => { c.audio[0xde0 + 2] = 254 }, 'songs', /song 0 has loop=254; it must be an order row 0–63 or 255 \(none\)/],
    [(c) => { c.audio[0xde0 + 31] = 1 }, 'songs', /song 7 has 1 in its reserved byte/],
  ]
  for (const [breakIt, section, pattern] of cases) {
    const c = emptyCart()
    breakIt(c)
    const problems = validateCart(c)
    assert.equal(problems.length, 1, `${pattern}: ${JSON.stringify(problems)}`)
    assert.equal(problems[0].section, section)
    assert.match(problems[0].message, pattern)
    assert.throws(() => serializeCart(c), (e) => e instanceof Error && e.message.includes(problems[0].message) && e.message.includes(`[${section}]`))
  }
})

test('validateCart reports several problems at once, and rejects things that are not carts', () => {
  const c = emptyCart()
  c.code = 5
  c.audio[0] = 9
  c.audio[0xce0] = 100
  c.flags = null
  assert.deepEqual(validateCart(c).map((p) => p.section), ['code', 'flags', 'instruments', 'order'])
  for (const value of [null, undefined, 'lantern cart v1', 42]) {
    assert.equal(validateCart(value).length, 1)
    assert.throws(() => serializeCart(value), /cannot be written as text/)
  }
  assert.deepEqual(validateCart(emptyCart()), [])
})

test('whatever parseCart accepts can be written back: mutated carts either fail to parse or round-trip', () => {
  const r = rng(0xc0ffee)
  const base = [HELLO, serializeCart(randomCart(rng(7))), serializeCart(randomCart(rng(8)))]
  const snippets = ['\n', ' ', '..', 'ff', '0', 'a', '# 3\n', '@ 4 4\n', '== map ==\n', '== order ==\n', '00 -- -- --\n', ': ', '=', 'off\n', '...\n', 'C-4 0 f\n', '-', '1: 01\n', ';', '\r\n', 'é']
  let accepted = 0
  let rejected = 0
  for (let i = 0; i < 1500; i++) {
    let text = r.pick(base)
    for (let k = 1 + r(3); k > 0; k--) {
      const at = r(text.length + 1)
      const kind = r(3)
      if (kind === 0) text = text.slice(0, at) + r.pick(snippets) + text.slice(at)
      else if (kind === 1) text = text.slice(0, at) + text.slice(at + 1 + r(4))
      else {
        const lines = text.split('\n')
        const a = r(lines.length)
        const b = r(lines.length)
        ;[lines[a], lines[b]] = [lines[b], lines[a]]
        text = lines.join('\n')
      }
    }
    const result = parseCart(text)
    const lineCount = text.split('\n').length
    if (!result.ok) {
      rejected += 1
      for (const e of result.errors) {
        assert.ok(Number.isInteger(e.line) && e.line >= 1 && e.line <= lineCount, `line ${e.line} of ${lineCount}`)
        assert.ok(typeof e.section === 'string' && e.section.length > 0)
        assert.ok(typeof e.message === 'string' && e.message.length > 0)
      }
      for (let k = 1; k < result.errors.length; k++) assert.ok(result.errors[k].line >= result.errors[k - 1].line, 'file order')
      continue
    }
    accepted += 1
    assert.deepEqual(validateCart(result.cart), [], text)
    const again = parseCart(serializeCart(result.cart))
    assert.equal(again.ok, true)
    assert.deepEqual(again.cart, result.cart)
  }
  assert.ok(accepted > 100 && rejected > 100, `the fuzz should exercise both outcomes (accepted ${accepted}, rejected ${rejected})`)
})
