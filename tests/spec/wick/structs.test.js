// Black-box tests for structs, nested aggregates and byte storage
// (docs/spec/04-wick.md §2, §3, §6).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { traces, run } from '../../helpers.js'
import { expectError, expectErrorAt, expectErrorIn, expectErrorOneOf, expectOk, ram32, ramString, fixRaw } from './_util.js'

const BASE = 0x8000

// V is 8 bytes, Body 8 + 8 + 3 + 4 = 23, World 2 * 23 + 1 + 8 + 4 + 1 = 60.
const WORLD = `
struct V { x: fix, y: fix }
struct Body { pos: V, vel: V, tags: byte[3], hp: int }
struct World { bodies: Body[2], count: byte, origin: V, name: str, on: bool }
var w: World
var after: byte = 0xEE
`

test('struct fields are packed in declaration order, nested structs and arrays inline', () => {
  const m = run(`${WORLD}
    fn init() {
      w.bodies[0].pos.x = 1.5
      w.bodies[0].pos.y = -1
      w.bodies[0].vel.x = 0.25
      w.bodies[0].vel.y = 2
      w.bodies[0].tags[0] = 0x11
      w.bodies[0].tags[1] = 0x22
      w.bodies[0].tags[2] = 0x33
      w.bodies[0].hp = 0x01020304
      w.bodies[1].pos.x = 3
      w.bodies[1].pos.y = 4
      w.bodies[1].vel.x = 5
      w.bodies[1].vel.y = 2.5
      w.bodies[1].tags[2] = 9
      w.bodies[1].hp = -1
      w.count = 0x1C7
      w.origin.x = 7
      w.origin.y = 0.5
      w.name = "world"
      w.on = true
    }
  `)
  assert.equal(m.fault, null)
  const at = (off) => ram32(m, BASE + off)
  assert.equal(at(0), fixRaw('1.5'))
  assert.equal(at(4), -65536)
  assert.equal(at(8), fixRaw('0.25'))
  assert.equal(at(12), 2 * 65536)
  assert.deepEqual(Array.from(m.ram.subarray(BASE + 16, BASE + 19)), [0x11, 0x22, 0x33])
  assert.deepEqual(Array.from(m.ram.subarray(BASE + 19, BASE + 23)), [4, 3, 2, 1])
  assert.equal(at(23), 3 * 65536)
  assert.equal(at(27), 4 * 65536)
  assert.equal(at(31), 5 * 65536)
  assert.equal(at(35), fixRaw('2.5'))
  assert.deepEqual(Array.from(m.ram.subarray(BASE + 39, BASE + 42)), [0, 0, 9])
  assert.equal(at(42), -1)
  assert.equal(m.ram[BASE + 46], 0xc7)
  assert.equal(at(47), 7 * 65536)
  assert.equal(at(51), 32768)
  assert.equal(ramString(m, at(55)), 'world')
  assert.equal(m.ram[BASE + 59], 1)
  assert.equal(m.ram[BASE + 60], 0xee, 'the global after the struct is untouched and directly behind it')
})

test('struct fields read back what the bytes hold', () => {
  assert.deepEqual(
    traces(`${WORLD}
      fn init() {
        poke32(0x8000 + 35, 0x28000)
        poke(0x8000 + 41, 77)
        poke32(0x8000 + 42, -123)
        poke(0x8000 + 46, 200)
        poke32(0x8000 + 51, 0x18000)
        poke(0x8000 + 59, 1)
        trace(w.bodies[1].vel.y)
        trace(w.bodies[1].tags[2])
        trace(w.bodies[1].hp)
        trace(w.count)
        trace(w.origin.y)
        trace(w.on)
        trace(w.bodies[0].hp)
        trace(after)
      }
    `),
    ['2.5000', '77', '-123', '200', '1.5000', '1', '0', '238']
  )
})

test('deeply nested access through loops and variables', () => {
  assert.deepEqual(
    traces(`${WORLD}
      fn init() {
        for b in 0..2 {
          for t in 0..3 {
            w.bodies[b].tags[t] = b * 10 + t
          }
          w.bodies[b].hp = 100 * (b + 1)
          w.bodies[b].pos.x = b + 0.5
        }
        let sum = 0
        for b in 0..2 {
          for t in 0..3 { sum += w.bodies[b].tags[t] }
        }
        trace(sum)
        trace(w.bodies[0].hp + w.bodies[1].hp)
        trace(w.bodies[1].pos.x - w.bodies[0].pos.x)
        let i = 1
        let j = 2
        w.bodies[i].tags[j] += 5
        w.bodies[i - 1].tags[j - 1] *= 9
        trace(w.bodies[1].tags[2])
        trace(w.bodies[0].tags[1])
        w.bodies[i].vel.y -= 0.75
        trace(w.bodies[1].vel.y)
      }
    `),
    ['36', '300', '1.0000', '17', '9', '-0.7500']
  )
})

test('fields of every scalar type, and the same field name in different structs', () => {
  assert.deepEqual(
    traces(`
      struct A { pad: int, v: int, f: fix, ok: bool, tag: byte, name: str, me: ref A }
      struct B { v: int }
      struct T { len: int, P: int, sin: fix, init: bool, a: int }
      var a: A
      var b: B
      var t: T
      fn init() {
        a.v = 1
        b.v = 2
        a.f = 0.5
        a.ok = true
        a.tag = 255
        a.name = "A"
        a.me = &a
        t.len = 3
        t.P = 4
        t.sin = 1.5
        t.init = true
        t.a = 5
        trace(a.v + b.v)
        trace(a.f)
        trace(a.ok)
        trace(a.tag)
        trace(a.name)
        trace(a.me.me.me.v)
        trace(t.len + t.P + t.a)
        trace(t.sin)
        trace(t.init)
        trace(peek32(0x8004))
        trace(peek32(0x8000 + 22))
      }
    `),
    ['3', '0.5000', '1', '255', 'A', '1', '12', '1.5000', '1', '1', '2']
  )
})

test('arrays of structs are contiguous with no padding', () => {
  const m = run(`
    struct Cell { kind: byte, hp: int, lit: bool }
    struct One { v: byte }
    var cells: Cell[4]
    var ones: One[3]
    var tail: int = -1
    fn init() {
      for i in 0..4 {
        cells[i].kind = i + 1
        cells[i].hp = (i + 1) * 0x01010101
        cells[i].lit = i % 2 == 1
      }
      for i in 0..3 { ones[i].v = 0xA0 + i }
    }
  `)
  assert.equal(m.fault, null)
  const want = []
  for (let i = 0; i < 4; i++) want.push(i + 1, i + 1, i + 1, i + 1, i + 1, i % 2)
  want.push(0xa0, 0xa1, 0xa2, 0xff, 0xff, 0xff, 0xff)
  assert.deepEqual(Array.from(m.ram.subarray(BASE, BASE + want.length)), want)
})

test('two paths to the same struct see the same storage', () => {
  assert.deepEqual(
    traces(`
      struct P { v: int, xs: int[2] }
      var ps: P[3]
      fn at(i: int) -> ref P { return &ps[i] }
      fn init() {
        let a = &ps[1]
        let b = at(1)
        a.v = 5
        trace(b.v)
        b.xs[1] = 6
        trace(ps[1].xs[1])
        ps[1].v += 1
        trace(a.v + at(1).v)
        trace(ps[0].v + ps[2].v)
      }
    `),
    ['5', '6', '12', '0']
  )
})

test('struct declarations: what does not compile', () => {
  expectErrorAt('struct P { x: int, «x»: int }', 'E_REDEFINED')
  expectErrorAt('struct P {\n  x: int\n  y: fix\n  «x»: bool\n}', 'E_REDEFINED')
  expectErrorAt('var p: «P»\nstruct P { x: int }', 'E_UNDEFINED')
  expectErrorAt('struct A { b: «B» }\nstruct B { x: int }', 'E_UNDEFINED')
  expectErrorIn('struct A { b: «ref B» }', 'E_UNDEFINED')
  expectErrorAt('struct A { b: «B»[2] }', 'E_UNDEFINED')
  expectErrorOneOf('struct A { a: A }', ['E_TYPE', 'E_UNDEFINED'])
  expectErrorOneOf('struct A { x: int, a: A[2] }', ['E_TYPE', 'E_UNDEFINED'])
  expectError('struct P { x }', 'E_SYNTAX')
  expectError('struct P { x: }', 'E_SYNTAX')
  expectError('struct { x: int }', 'E_SYNTAX')
  expectError('struct P x: int', 'E_SYNTAX')
  expectError('struct P { x: int', 'E_SYNTAX')
  expectError('struct P { x int }', 'E_SYNTAX')
  expectError('struct P { x: int = 1 }', 'E_SYNTAX')
  expectError('struct P { 1: int }', 'E_SYNTAX')
  expectError('struct P(x: int)', 'E_SYNTAX')
  expectOk('struct Node { v: int, next: ref Node, kids: ref Node[4] }')
})

test('unknown fields are E_UNDEFINED at the field name', () => {
  const pre = 'struct In { n: int }\nstruct P { v: int, inner: In }\nvar p: P\nvar ps: P[2]\nfn at() -> ref P { return &p }\nfn init() {\n'
  expectErrorAt(`${pre}  p.«zz» = 1\n}`, 'E_UNDEFINED')
  expectErrorAt(`${pre}  let a = p.«w»\n}`, 'E_UNDEFINED')
  expectErrorAt(`${pre}  let a = p.inner.«v»\n}`, 'E_UNDEFINED')
  expectErrorAt(`${pre}  let a = ps[1].«n»\n}`, 'E_UNDEFINED')
  expectErrorAt(`${pre}  let r = &p\n  r.«hp» += 1\n}`, 'E_UNDEFINED')
  expectErrorAt(`${pre}  at().«hp» = 1\n}`, 'E_UNDEFINED')
  expectErrorAt(`${pre}  let a = p.«V»\n}`, 'E_UNDEFINED')
})

// ---------------------------------------------------------------------------
// byte: storage only

test('reading a byte gives an int in 0..255', () => {
  assert.deepEqual(
    traces(`
      struct S { b: byte }
      var g: byte = 200
      var a: byte[3] = [250, 5, 128]
      var s: S
      fn twice(n: int) -> int { return n * 2 }
      fn halve(x: fix) -> fix { return x / 2 }
      fn init() {
        let x = g
        x = -5
        trace(x)
        let y: int = a[0]
        trace(y)
        trace(g + 100)
        trace(g * g)
        trace(a[0] + a[1])
        trace(g << 4)
        trace(-g)
        trace(~g)
        trace(a[2] >> 7)
        trace(g > 127)
        trace(g == 200)
        trace(g < 0)
        trace(twice(g))
        trace(halve(a[1]))
        trace(g + 0.5)
        s.b = 99
        trace(s.b / 2)
        trace(s.b / 2.0)
        let f: fix = s.b
        trace(f)
        trace(a[a[1] - 4])
        trace(abs(g - 255))
      }
    `),
    [
      '-5', '250', '300', '40000', '255', '3200', '-200', '-201', '1', '1', '1', '0', '400',
      '2.5000', '200.5000', '49', '49.5000', '99.0000', '5', '55',
    ]
  )
})

test('writing a byte stores the low 8 bits of an int', () => {
  assert.deepEqual(
    traces(`
      struct S { b: byte, c: byte }
      var g: byte
      var a: byte[4]
      var s: S
      fn init() {
        let vals = 0
        g = 255; trace(g)
        g = 256; trace(g)
        g = 257; trace(g)
        g = -1; trace(g)
        g = -128; trace(g)
        g = -256; trace(g)
        g = 0x1234; trace(g)
        g = 0x7FFFFFFF; trace(g)
        g = 0x80000000; trace(g)
        g = 300 * 300; trace(g)
        a[1] = 1000; trace(a[1])
        s.c = -2; trace(s.c)
        let v = 513
        g = v; trace(g)
        a[3] = v * v; trace(a[3])
      }
    `),
    ['255', '0', '1', '255', '128', '0', '52', '255', '0', '144', '232', '254', '1', '1']
  )
})

test('compound assignment on bytes computes with ints and truncates on store', () => {
  assert.deepEqual(
    traces(`
      var b: byte = 200
      var a: byte[2] = [3, 250]
      fn init() {
        b += 100; trace(b)
        b -= 45; trace(b)
        b *= 3; trace(b)
        b /= 2; trace(b)
        b %= 7; trace(b)
        b <<= 7; trace(b)
        b >>= 3; trace(b)
        b |= 0x1F0; trace(b)
        b &= 0x3C; trace(b)
        b ^= 0xFFF; trace(b)
        a[1] += 10; trace(a[1])
        a[0] -= 4; trace(a[0])
        a[0] >>= 1; trace(a[0])
      }
    `),
    // 300->44, -1->255, 765->253, 126, 0, 0, 0, 0x1F0->240, 240&0x3C=48, 48^0xFFF=0xFCF->207
    // a[1] 260->4, a[0] -1->255, 255>>1=127
    ['44', '255', '253', '126', '0', '0', '0', '240', '48', '207', '4', '255', '127']
  )
})

test('a byte store touches exactly one byte', () => {
  const m = run(`
    struct S { before: byte, b: byte, after: byte }
    var lead: int = -1
    var a: byte[3] = [7, 8, 9]
    var s: S
    var x: byte = 0x55
    var y: byte = 0x66
    var z: byte = 0x77
    var tail: int = -1
    fn init() {
      s.before = 1
      s.after = 3
      a[1] = 0x11223344
      s.b = -1
      y = 0xABCDEF
      a[1] += 0x10000
      let r = &s
      r.b <<= 9
    }
  `)
  assert.equal(m.fault, null)
  assert.deepEqual(Array.from(m.ram.subarray(BASE, BASE + 17)), [
    0xff, 0xff, 0xff, 0xff, // lead
    7, 0x44, 9, // a
    1, 0x00, 3, // s
    0x55, 0xef, 0x77, // x y z
    0xff, 0xff, 0xff, 0xff, // tail
  ])
})

test('byte is storage only: not a local, parameter or result, and takes only ints', () => {
  expectError('fn init() { let b: byte = 1 }', 'E_TYPE')
  expectError('fn init() { let b: byte }', 'E_TYPE')
  expectError('fn f(b: byte) { }', 'E_TYPE')
  expectError('fn f() -> byte { return 1 }', 'E_TYPE')
  expectError('var b: byte\nfn init() { b = 1.5 }', 'E_TYPE')
  expectError('var b: byte\nfn init() { b = true }', 'E_TYPE')
  expectError('var b: byte\nfn init() { b = "x" }', 'E_TYPE')
  expectError('var b: byte\nfn init() { b += 0.5 }', 'E_TYPE')
  expectError('var b: byte\nfn init() { if b { } }', 'E_TYPE')
  expectError('var b: byte\nfn init() { let c: bool = b }', 'E_TYPE')
  expectError('var b: byte = 1.5', 'E_TYPE')
  expectError('var b: byte = true', 'E_TYPE')
  expectOk('var b: byte\nvar bs: byte[4]\nstruct S { b: byte, bs: byte[2] }\nvar s: S\nfn init() { let i: int = b + bs[0] + s.b + s.bs[1] }')
})

test('bool storage holds 1 or 0 in one byte', () => {
  const m = run(`
    var a: bool
    var b: bool = true
    var cs: bool[3]
    var n: int = 5
    fn init() {
      a = n > 3
      b = n > 9
      cs[0] = true
      cs[1] = a && !b
      cs[2] = a == b
      trace(a)
      trace(b)
      trace(cs[1])
      trace(cs[2])
      if cs[0] && cs[1] && !cs[2] { trace(7) }
    }
  `)
  assert.equal(m.fault, null)
  assert.deepEqual(m.traceLog, ['1', '0', '1', '0', '7'])
  assert.deepEqual(Array.from(m.ram.subarray(BASE, BASE + 5)), [1, 0, 1, 1, 0])
})
