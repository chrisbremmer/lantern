// Black-box tests for globals: declaration forms, initialisers, array initialisers and
// the packed layout from 0x8000 (docs/spec/04-wick.md §2, §3; 01-machine.md §1).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { traces, run, boot } from '../../helpers.js'
import {
  expectError, expectErrorOneOf, expectOk, errorsOf, dataByte, data32, ram32, ramString, fixRaw,
} from './_util.js'

const BASE = 0x8000

test('globals without an initialiser are zero', () => {
  assert.deepEqual(
    traces(`
      struct P { a: int, b: fix, c: bool, d: byte, e: str }
      var i: int
      var f: fix
      var b: bool
      var y: byte
      var s: str
      var r: ref P
      var r2: ref P
      var p: P
      var xs: int[3]
      var ps: P[2]
      fn init() {
        trace(i)
        trace(f)
        trace(b)
        trace(y)
        trace(len(s))
        trace(s)
        trace(r == r2)
        trace(p.a)
        trace(p.b)
        trace(p.c)
        trace(p.d)
        trace(len(p.e))
        trace(xs[0] + xs[1] + xs[2])
        trace(ps[1].a)
      }
    `),
    ['0', '0.0000', '0', '0', '0', '', '1', '0', '0.0000', '0', '0', '0', '0', '0']
  )
})

test('global initialisers with a declared type', () => {
  assert.deepEqual(
    traces(`
      const K = 6
      var i: int = -5
      var f: fix = 1.25
      var f2: fix = 3
      var b: bool = true
      var y: byte = 200
      var s: str = "txt"
      var e: int = K * 7 + (1 << 4)
      var c: int = 'Z'
      var cmp: bool = K > 5 && !(K == 7)
      var cast: int = int(2.9) + int(true)
      fn init() {
        trace(i)
        trace(f)
        trace(f2)
        trace(b)
        trace(y)
        trace(s)
        trace(e)
        trace(c)
        trace(cmp)
        trace(cast)
      }
    `),
    ['-5', '1.2500', '3.0000', '1', '200', 'txt', '58', '90', '1', '3']
  )
})

test('global initialisers infer int, fix, bool and str', () => {
  assert.deepEqual(
    traces(`
      const HALF = 0.5
      var i = 5
      var f = 1.5
      var b = true
      var s = "LANTERN"
      var e = 2 + 3 * 4
      var g = HALF * 3
      var c = 3 < 4
      fn init() {
        trace(i)
        trace(f)
        trace(b)
        trace(s)
        trace(e)
        trace(g)
        trace(c)
        i = -1
        f = f + 1
        b = false
        s = "NEW"
        trace(i << 1)
        trace(f)
        trace(!b)
        trace(len(s))
      }
    `),
    ['5', '1.5000', '1', 'LANTERN', '14', '1.5000', '1', '-2', '2.5000', '1', '3']
  )
  expectError('var i = 5\nfn init() { i = 1.5 }', 'E_TYPE')
  expectError('var f = 1.5\nfn init() { f = true }', 'E_TYPE')
  expectError('var b = true\nfn init() { b = 1 }', 'E_TYPE')
  expectError('var s = "a"\nfn init() { s = 1 }', 'E_TYPE')
})

test('array initialisers: listed elements, the rest zero', () => {
  assert.deepEqual(
    traces(`
      const K = 3
      var is: int[5] = [1, -2, K * K]
      var fs: fix[4] = [1, 2.5, -0.5]
      var bs: bool[3] = [true, false, true]
      var ys: byte[6] = [1, 2, 255, 0x10]
      var ss: str[4] = ["RED", "", "BLUE"]
      var all: int[3] = [7, 8, 9]
      var none: int[3] = []
      var trailing: int[3] = [4, 5,]
      var one: int[1] = [42]
      fn init() {
        trace(is[0]); trace(is[1]); trace(is[2]); trace(is[3]); trace(is[4])
        trace(fs[0]); trace(fs[1]); trace(fs[2]); trace(fs[3])
        trace(bs[0]); trace(bs[1]); trace(bs[2])
        trace(ys[0] + ys[1] + ys[2] + ys[3] + ys[4] + ys[5])
        trace(ss[0]); trace(len(ss[1])); trace(ss[2]); trace(len(ss[3]))
        trace(all[0] + all[1] + all[2])
        trace(none[0] + none[1] + none[2])
        trace(trailing[0] * 10 + trailing[1] + trailing[2])
        trace(one[0])
      }
    `),
    [
      '1', '-2', '9', '0', '0',
      '1.0000', '2.5000', '-0.5000', '0.0000',
      '1', '0', '1',
      '274',
      'RED', '0', 'BLUE', '0',
      '24', '0', '45', '42',
    ]
  )
})

test('invalid initialisers do not compile', () => {
  // too many elements
  errorsOf('var a: int[2] = [1, 2, 3]')
  // element types
  expectError('var a: int[2] = [1.5]', 'E_TYPE')
  expectError('var a: bool[2] = [1]', 'E_TYPE')
  expectError('var a: byte[2] = [true]', 'E_TYPE')
  expectError('var a: str[2] = [1]', 'E_TYPE')
  expectError('var a: int[2] = ["a"]', 'E_TYPE')
  expectError('var a: byte[2] = [1.0]', 'E_TYPE')
  // shape
  errorsOf('var a: int = [1]')
  errorsOf('var a: int[2] = 5')
  errorsOf('struct P { v: int }\nvar p: P = 1')
  errorsOf('struct P { v: int }\nvar ps: P[2] = [1, 2]')
  errorsOf('var a = [1, 2]')
  // missing pieces
  expectError('var a: int[2] = [1, 2', 'E_SYNTAX')
  expectError('var a: int[2] = [1 2]', 'E_SYNTAX')
  expectError('var a: int[2] = [,]', 'E_SYNTAX')
  expectError('var a: int =', 'E_SYNTAX')
  expectError('var a: = 1', 'E_SYNTAX')
  expectError('var = 1', 'E_SYNTAX')
  expectError('var a: int[] = [1]', 'E_SYNTAX')
})

test('array types: any element type except an array', () => {
  expectOk(`
    struct P { v: int }
    var a: int[2]
    var b: fix[2]
    var c: bool[2]
    var d: byte[2]
    var e: str[2]
    var f: ref P[2]
    var g: P[2]
  `)
  expectErrorOneOf('var a: int[2][3]', ['E_SYNTAX', 'E_TYPE'])
  expectErrorOneOf('struct P { m: byte[2][2] }', ['E_SYNTAX', 'E_TYPE'])
})

// ---------------------------------------------------------------------------
// Layout

test('globals are packed in declaration order from 0x8000 (data image)', () => {
  const r = expectOk(`
    var a: int = 0x11223344
    const SKIPPED = 5
    var b: byte = 0xAB
    var c: bool = true
    struct Unrelated { x: int }
    var d: fix = 1.5
    fn helper() { }
    var e: byte[3] = [1, 2, 3]
    var f: int = -2
    var g: bool[2] = [false, true]
    var h: fix[2] = [0.5, -1]
    var i: byte = 0x7F
    fn init() { helper() }
  `)
  const bytes = []
  for (let k = 0; k < 0x1e; k++) bytes.push(dataByte(r, k))
  assert.deepEqual(bytes, [
    0x44, 0x33, 0x22, 0x11, // a      0x8000
    0xab, // b                         0x8004
    0x01, // c                         0x8005
    0x00, 0x80, 0x01, 0x00, // d      0x8006  raw 0x00018000
    1, 2, 3, // e                      0x800A
    0xfe, 0xff, 0xff, 0xff, // f      0x800D
    0, 1, // g                         0x8011
    0x00, 0x80, 0x00, 0x00, // h[0]   0x8013  raw 0x00008000
    0x00, 0x00, 0xff, 0xff, // h[1]   0x8017  raw 0xFFFF0000
    0x7f, // i                         0x801B
    0, 0,
  ])
  assert.ok(r.data.length <= 0x8000)
})

test('globals are packed in declaration order from 0x8000 (seen through peek)', () => {
  const m = run(`
    var a: int
    var b: byte
    var c: bool
    var d: fix
    var e: byte[3]
    var f: int
    var s: str
    var g: int[2]
    fn init() {
      a = 0x11223344
      b = 0xAB
      c = true
      d = 1.5
      e[0] = 1; e[1] = 2; e[2] = 3
      f = -2
      g[1] = 0x0A0B0C0D
      trace(peek(0x8000)); trace(peek(0x8003))
      trace(peek(0x8004))
      trace(peek(0x8005))
      trace(peek32(0x8006))
      trace(peek(0x800A) * 100 + peek(0x800B) * 10 + peek(0x800C))
      trace(peek32(0x800D))
      trace(peek32(0x8011))
      trace(peek32(0x8015))
      trace(peek32(0x8019))
      // and the other way round: poke the storage, read the variable
      poke32(0x8000, 77)
      poke(0x8004, 9)
      poke(0x8005, 0)
      poke32(0x8006, 0x28000)
      poke(0x800C, 33)
      poke32(0x8019, -5)
      trace(a); trace(b); trace(c); trace(d); trace(e[2]); trace(g[1])
    }
  `)
  assert.equal(m.fault, null)
  assert.deepEqual(m.traceLog, [
    '68', '17', '171', '1', '98304', '123', '-2', '0', '0', '168496141',
    '77', '9', '0', '2.5000', '33', '-5',
  ])
})

test('sizes: int 4, fix 4, bool 1, byte 1, str 4, ref 4, arrays N times the element', () => {
  // a 0xEE marker byte follows each global; its address shows the size of what precedes it
  const decls = [
    ['int', 4], ['fix', 4], ['bool', 1], ['byte', 1], ['str', 4], ['ref P', 4], ['P', 9],
    ['int[3]', 12], ['fix[2]', 8], ['bool[5]', 5], ['byte[7]', 7], ['str[2]', 8], ['ref P[3]', 12], ['P[2]', 18],
    ['Q', 32], ['Q[2]', 64],
  ]
  const src =
    'struct P { a: int, b: bool, c: fix }\n' +
    'struct Q { p: P, ps: P[2], n: byte, r: ref P }\n' +
    decls.map(([t], i) => `var v${i}: ${t}\nvar m${i}: byte = 0xEE`).join('\n') +
    '\nfn init() { }\n'
  const r = expectOk(src)
  let offset = 0
  decls.forEach(([t, size], i) => {
    offset += size
    assert.equal(dataByte(r, offset), 0xee, `marker after v${i}: ${t} should be at offset ${offset}`)
    for (let k = offset - size; k < offset; k++) assert.equal(dataByte(r, k), 0, `v${i}: ${t} byte ${k} should be zero`)
    offset += 1
  })
})

test('int, fix and str globals are stored little-endian; bool is one byte holding 1', () => {
  const m = boot(`
    var i: int = 0x01020304
    var f: fix = -1.5
    var b: bool = true
    var s: str = "HI"
    var n: int = -1
    fn init() { }
  `)
  assert.deepEqual(Array.from(m.ram.subarray(BASE, BASE + 4)), [4, 3, 2, 1])
  assert.equal(ram32(m, BASE + 4), -fixRaw('1.5'))
  assert.equal(m.ram[BASE + 8], 1)
  const addr = ram32(m, BASE + 9)
  assert.equal(ramString(m, addr), 'HI')
  assert.equal(ram32(m, BASE + 13), -1)
})

test('string literal bytes are placed after the last global', () => {
  const src = `
    var first: int = 1
    var title = "LANTERN"
    var names: str[2] = ["RED", "BLUE"]
    var last: byte = 0x5A
    fn init() {
      trace("in code")
      trace(title)
    }
  `
  const r = expectOk(src)
  const globalsEnd = 4 + 4 + 8 + 1
  assert.equal(dataByte(r, globalsEnd - 1), 0x5a)
  const m = boot(src)
  const stringAt = (addr) => {
    assert.ok(addr >= BASE + globalsEnd, `string address 0x${addr.toString(16)} must be after the globals`)
    assert.ok(addr < BASE + r.data.length, 'string address must be inside the data image')
    return ramString(m, addr)
  }
  assert.equal(stringAt(ram32(m, BASE + 4)), 'LANTERN')
  assert.equal(stringAt(ram32(m, BASE + 8)), 'RED')
  assert.equal(stringAt(ram32(m, BASE + 12)), 'BLUE')
  // every literal is in the image, NUL-terminated
  const image = Array.from(r.data.subarray(globalsEnd), (c) => String.fromCharCode(c)).join('')
  for (const s of ['LANTERN', 'RED', 'BLUE', 'in code']) assert.ok(image.includes(s + '\0'), `"${s}" with its NUL`)
  m.tick(0, 0)
  assert.deepEqual(m.traceLog, ['in code', 'LANTERN'])
})

test('the data image is what the machine copies to 0x8000 at boot', () => {
  const src = `
    var a: int = 123456
    var b: fix[2] = [1.5, 2.5]
    var s = "boot"
    fn init() {
      a = 1
      b[0] = 0
    }
  `
  const r = expectOk(src)
  const m = boot(src)
  for (let k = 0; k < r.data.length; k++) assert.equal(m.ram[BASE + k], r.data[k], `byte ${k}`)
  assert.equal(data32(r, 0), 123456)
  assert.equal(data32(r, 4), fixRaw('1.5'))
  assert.equal(data32(r, 8), fixRaw('2.5'))
  m.tick(0, 0)
  assert.equal(ram32(m, BASE), 1)
  assert.equal(ram32(m, BASE + 4), 0)
  assert.equal(ram32(m, BASE + 8), fixRaw('2.5'))
  // the image itself is untouched by running
  assert.equal(data32(r, 0), 123456)
})

test('globals keep their values between entries and frames; initialisers run only at boot', () => {
  assert.deepEqual(
    traces(
      `
      var count = 10
      var acc: fix = 0.5
      var hist: byte[4]
      fn init() { count += 1 }
      fn update() {
        count += 1
        acc *= 2
        hist[frame()] = count
      }
      fn draw() {
        trace(count)
        if frame() == 2 {
          trace(acc)
          trace(hist[0] * 10000 + hist[1] * 100 + hist[2])
        }
      }
    `,
      { ticks: 3 }
    ),
    ['12', '13', '14', '4.0000', '121314']
  )
})

test('a global may be declared anywhere at top level before its first use in an initialiser', () => {
  assert.deepEqual(
    traces(`
      const A = 2
      var x = A * 2
      const B = A + 1
      var y: int[B] = [A, B]
      struct P { v: int }
      var p: P
      var z = B * B
      fn init() {
        p.v = x + y[0] + y[1] + z
        trace(p.v)
      }
    `),
    ['18']
  )
})
