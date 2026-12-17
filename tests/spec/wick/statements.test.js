// Black-box tests for every statement form of the grammar (docs/spec/04-wick.md §4, §9).
// `for` has its own file (loops.test.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initTraces, traces, run } from '../../helpers.js'
import {
  expectError, expectErrorAt, expectErrorLine, expectErrorOneOf, expectOk,
  iadd, isub, imul, idiv, imod, ishl, isar, mulf, divf, fmtFix,
} from './_util.js'

const DECLS = `
struct In { a: int, b: fix }
struct P { v: int, f: fix, ok: bool, tag: byte, name: str, inner: In, cells: int[3], link: ref P }
struct Q { v: int }
var g = 1
var gf: fix
var gb: bool
var gs: str
var arr: int[3]
var p: P
var q: Q
var ps: P[2]
fn pick(i: int) -> ref P { return &ps[i] }
fn setp(r: ref P, v: int) { r.v = v }
fn bump(n: int) -> int {
  n = n + 1
  return n
}
`

// ---------------------------------------------------------------------------
// let

test('let infers int, fix, bool, str and ref from the initialiser', () => {
  assert.deepEqual(
    initTraces(
      `
      p.v = 9
      let i = 3
      let f = 3.5
      let b = i > 2
      let s = "txt"
      let r = &p
      trace(i << 1)
      trace(f)
      trace(!b)
      trace(len(s))
      trace(r.v)
      let m = i + f
      trace(m)
      let i2 = i * i
      trace(i2)
      let c = 'c'
      trace(c)
      let call = bump(i)
      trace(call)
      `,
      DECLS
    ),
    ['6', '3.5000', '0', '3', '9', '6.5000', '9', '99', '4']
  )
})

test('the inferred type is fixed for the life of the variable', () => {
  expectErrorLine('fn init() {\n  let i = 3\n  i = 1.5\n}', 'E_TYPE', 3)
  expectErrorLine('fn init() {\n  let b = true\n  b = 1\n}', 'E_TYPE', 3)
  expectErrorLine('fn init() {\n  let s = "a"\n  s = 1\n}', 'E_TYPE', 3)
  expectErrorLine('fn init() {\n  let f = 1.5\n  f = true\n}', 'E_TYPE', 3)
  expectErrorLine('fn init() {\n  let i = 1\n  i = "s"\n}', 'E_TYPE', 3)
  // ...but a fix variable takes an int
  assert.deepEqual(initTraces('let f = 1.5\nf = 2\ntrace(f)'), ['2.0000'])
})

test('let with a type converts as assignment does', () => {
  assert.deepEqual(
    initTraces(
      `
      let f: fix = 3
      let i: int = 4
      let b: bool = false
      let s: str = "x"
      let r: ref P = &ps[1]
      ps[1].v = 5
      trace(f)
      trace(i)
      trace(b)
      trace(s)
      trace(r.v)
      let f2: fix = i
      trace(f2)
      let f3: fix = i * 2 + 1
      trace(f3)
      `,
      DECLS
    ),
    ['3.0000', '4', '0', 'x', '5', '4.0000', '9.0000']
  )
})

test('let with a type and no initialiser is zero', () => {
  assert.deepEqual(
    initTraces(
      `
      let i: int
      let f: fix
      let b: bool
      let s: str
      let r: ref P
      let r2: ref P
      trace(i)
      trace(f)
      trace(b)
      trace(len(s))
      trace(s)
      trace(r == r2)
      `,
      DECLS
    ),
    ['0', '0.0000', '0', '0', '', '1']
  )
})

test('a zero-initialised let is zero again each time it executes', () => {
  assert.deepEqual(
    initTraces(`
      for i in 0..3 {
        let z: int
        let f: fix
        let b: bool
        trace(z)
        trace(f)
        trace(b)
        z = 5 + i
        f = 1.5
        b = true
      }
      let n = 0
      while n < 2 {
        n += 1
        let w: int
        trace(w)
        w = 9
      }
    `),
    ['0', '0.0000', '0', '0', '0.0000', '0', '0', '0.0000', '0', '0', '0']
  )
})

test('a let initialiser runs each time the statement executes', () => {
  assert.deepEqual(
    initTraces(`
      let a = 2
      let b = a * a
      let c = b + a
      trace(c)
      for i in 0..3 {
        let sq = i * i
        trace(sq)
      }
    `),
    ['6', '0', '1', '4']
  )
})

test('let needs a type or an initialiser, and a scalar type', () => {
  expectError('fn init() { let x }', 'E_SYNTAX')
  expectError('fn init() {\n  let x\n  x = 1\n}', 'E_SYNTAX')
  expectError(DECLS + 'fn init() { let x: P }', 'E_TYPE')
  expectError('fn init() { let x: int[3] }', 'E_TYPE')
  expectError('fn init() { let x: byte }', 'E_TYPE')
  expectError('fn init() { let x: byte = 1 }', 'E_TYPE')
  expectError('fn init() { let x: Nope }', 'E_UNDEFINED')
  expectError('fn init() { let x: ref Nope }', 'E_UNDEFINED')
})

// ---------------------------------------------------------------------------
// Assignment

test('assignment to every kind of target', () => {
  assert.deepEqual(
    initTraces(
      `
      let x = 0
      x = 5; trace(x)
      g = 6; trace(g)
      gf = 1.25; trace(gf)
      gb = true; trace(gb)
      gs = "hey"; trace(gs)
      arr[2] = 7; trace(arr[2])
      p.v = 8; trace(p.v)
      p.inner.b = 2.5; trace(p.inner.b)
      p.cells[1] = 9; trace(p.cells[1])
      ps[1].inner.a = 10; trace(ps[1].inner.a)
      ps[1].cells[2] = 11; trace(ps[1].cells[2])
      let r = &ps[0]
      r.v = 12; trace(ps[0].v)
      r.inner.a = 13; trace(ps[0].inner.a)
      r.cells[0] = 14; trace(ps[0].cells[0])
      r.link = &ps[1]
      r.link.v = 15; trace(ps[1].v)
      r.link.cells[1] = 16; trace(ps[1].cells[1])
      pick(1).v = 17; trace(ps[1].v)
      pick(1).inner.b = 0.5; trace(ps[1].inner.b)
      pick(0).cells[2] = 18; trace(ps[0].cells[2])
      pick(0).link.tag = 300; trace(ps[1].tag)
      setp(&p, 19); trace(p.v)
      p.ok = true; trace(p.ok)
      p.name = "nm"; trace(p.name)
      p.tag = 0x1FF; trace(p.tag)
      p.f = 7; trace(p.f)
      `,
      DECLS
    ),
    [
      '5', '6', '1.2500', '1', 'hey', '7', '8', '2.5000', '9', '10', '11', '12', '13', '14',
      '15', '16', '17', '0.5000', '18', '44', '19', '1', 'nm', '255', '7.0000',
    ]
  )
})

test('parameters are assignable local copies', () => {
  assert.deepEqual(
    initTraces(
      `
      let n = 1
      trace(bump(n))
      trace(n)
      trace(bump(bump(n)))
      `,
      DECLS
    ),
    ['2', '1', '3']
  )
})

test('one assignment does not disturb neighbouring storage', () => {
  const m = run(`
    var a: int = -1
    var b: byte = 0xEE
    var c: bool = true
    var d: byte = 0xDD
    var e: int = -1
    fn init() {
      b = 0x12345
      c = false
      trace(a)
      trace(b)
      trace(c)
      trace(d)
      trace(e)
      c = true
      trace(d)
      trace(b)
    }
  `)
  assert.equal(m.fault, null)
  assert.deepEqual(m.traceLog, ['-1', '69', '0', '221', '-1', '221', '69'])
  assert.deepEqual(Array.from(m.ram.subarray(0x8000, 0x800b)), [255, 255, 255, 255, 0x45, 1, 0xdd, 255, 255, 255, 255])
})

// ---------------------------------------------------------------------------
// Compound assignment

const INT_OPS = [
  ['+=', 7, iadd],
  ['-=', 10, isub],
  ['*=', 3, imul],
  ['/=', 4, idiv],
  ['%=', 50, imod],
  ['<<=', 3, ishl],
  ['>>=', 2, isar],
  ['&=', 0x39, (a, b) => a & b],
  ['|=', 5, (a, b) => a | b],
  ['^=', 0xff, (a, b) => a ^ b],
  ['*=', -3, imul],
  ['/=', 4, idiv],
  ['%=', 7, imod],
  ['<<=', 31, ishl],
  ['-=', 1, isub],
  ['+=', 1, iadd],
  ['>>=', 1, isar],
  ['*=', 2, imul],
  ['/=', -1, idiv],
  ['%=', -1, imod],
]

const INT_TARGETS = [
  ['a local', 'x', 'let x = 100'],
  ['a parameter', 'n', ''],
  ['a global', 'gi', 'gi = 100'],
  ['an array element', 'ga[1]', 'ga[1] = 100'],
  ['a struct field', 's.n', 's.n = 100'],
  ['a field of an array element', 'ss[1].n', 'ss[1].n = 100'],
  ['an element of an array field', 's.xs[2]', 's.xs[2] = 100'],
  ['a field through a ref', 'r.n', 'let r = &ss[0]\nr.n = 100'],
  ['a field through a returned ref', 'at(1).n', 'ss[1].n = 100'],
]

for (const [what, target, setup] of INT_TARGETS) {
  test(`every compound operator on ${what}`, () => {
    let v = 100
    const want = []
    const lines = []
    for (const [op, rhs, f] of INT_OPS) {
      v = f(v, rhs)
      lines.push(`${target} ${op} ${rhs}`, `trace(${target})`)
      want.push(String(v))
    }
    const src = `
      struct S { n: int, xs: int[3] }
      var gi: int
      var ga: int[2]
      var s: S
      var ss: S[2]
      fn at(i: int) -> ref S { return &ss[i] }
      fn work(n: int) {
        ${setup}
        ${lines.join('\n')}
      }
      fn init() { work(100) }
    `
    assert.deepEqual(traces(src), want)
  })
}

test('the reference values used above are what the spec says', () => {
  assert.equal(idiv(-7, 2), -3)
  assert.equal(imod(-7, 2), -1)
  assert.equal(isar(-1, 1), -1)
  assert.equal(ishl(-1, 31), -2147483648)
  assert.equal(isub(-2147483648, 1), 2147483647)
  assert.equal(imul(-2147483648, 2), 0)
})

test('compound operators on fix targets (an int right-hand side is converted)', () => {
  const steps = [
    ['+=', '1', (a) => iadd(a, 65536)],
    ['*=', '3', (a) => mulf(a, 3 * 65536)],
    ['-=', '0.5', (a) => isub(a, 32768)],
    ['/=', '2', (a) => divf(a, 2 * 65536)],
    ['%=', '1', (a) => imod(a, 65536)],
    ['+=', '0.1', (a) => iadd(a, 6554)],
    ['*=', '0.3', (a) => mulf(a, 19661)],
    ['/=', '0.7', (a) => divf(a, 45875)],
    ['-=', '4', (a) => isub(a, 4 * 65536)],
    ['*=', '-2.5', (a) => mulf(a, -163840)],
    ['/=', '-3', (a) => divf(a, -3 * 65536)],
    ['%=', '0.25', (a) => imod(a, 16384)],
  ]
  for (const [what, target, setup] of [
    ['local', 'x', 'let x = 1.0'],
    ['global', 'gx', 'gx = 1.0'],
    ['field', 'b.f', 'b.f = 1.0'],
    ['element', 'fs[2]', 'fs[2] = 1.0'],
  ]) {
    let v = 65536
    const want = []
    const lines = []
    for (const [op, rhs, f] of steps) {
      v = f(v)
      lines.push(`${target} ${op} ${rhs}`, `trace(bits(${target}))`, `trace(${target})`)
      want.push(String(v), fmtFix(v))
    }
    const src = `
      struct B { f: fix }
      var gx: fix
      var b: B
      var fs: fix[3]
      fn init() {
        ${setup}
        ${lines.join('\n')}
      }
    `
    assert.deepEqual(traces(src), want, what)
  }
})

test('x op= e uses the whole right-hand side as one operand', () => {
  assert.deepEqual(
    initTraces(`
      let x = 10
      x -= 2 + 3
      trace(x)
      x *= 2 + 3
      trace(x)
      x /= 1 + 4
      trace(x)
      x <<= 1 + 1
      trace(x)
      x %= 2 * 3
      trace(x)
      x |= 1 << 4
      trace(x)
      x &= 3 | 16
      trace(x)
      x ^= 1 + 1
      trace(x)
      x >>= 5 - 3
      trace(x)
      x += x * x
      trace(x)
      x -= x - 1
      trace(x)
    `),
    ['5', '25', '5', '20', '2', '18', '18', '16', '4', '20', '1']
  )
})

test('compound assignment evaluates the target address exactly once', () => {
  assert.deepEqual(
    traces(`
      struct P { v: int, cells: int[4] }
      var ps: P[3]
      var calls = 0
      var k = 0
      fn pick() -> ref P {
        calls += 1
        return &ps[1]
      }
      fn next() -> int {
        k += 1
        return k
      }
      fn init() {
        pick().v += 5
        pick().v *= 2
        trace(calls)
        trace(ps[1].v)
        ps[next()].cells[next()] += 7
        trace(k)
        trace(ps[1].cells[2])
        ps[next() - 1].cells[next() - 1] -= 3
        trace(k)
        trace(ps[2].cells[3])
      }
    `),
    ['2', '10', '2', '7', '4', '-3']
  )
})

test('compound assignment follows the typing rules of the operator', () => {
  const bad = [
    'let i = 1\n i *= 2.0',
    'let i = 1\n i -= 0.5',
    'let i = 1\n i /= 2.0',
    'let i = 1\n i %= 2.0',
    'let f = 1.0\n f <<= 1',
    'let f = 1.0\n f >>= 1',
    'let f = 1.0\n f &= 1',
    'let f = 1.0\n f |= 1',
    'let f = 1.0\n f ^= 1',
    'let i = 1\n i <<= 1.0',
    'let b = true\n b += 1',
    'let b = true\n b &= true',
    'let b = true\n b |= false',
    'let s = "a"\n s += "b"',
    'let s = "a"\n s += 1',
    'let i = 1\n i += true',
    'let i = 1\n i /= "x"',
    'let r = &p\n r += 1',
  ]
  for (const body of bad) expectError(`${DECLS}\nfn init() {\n ${body}\n}`, 'E_TYPE')
})

// ---------------------------------------------------------------------------
// if / else

test('if, else if and else take exactly one branch', () => {
  assert.deepEqual(
    traces(`
      fn classify(n: int) -> int {
        if n < 0 { return -1 } else if n == 0 { return 0 } else if n < 10 { return 1 } else { return 2 }
      }
      fn init() {
        trace(classify(-5))
        trace(classify(0))
        trace(classify(5))
        trace(classify(50))
        let hits = 0
        for n in 0..4 {
          if n == 0 { hits += 1 }
          else if n == 1 { hits += 10 }
          else if n == 2 { hits += 100 }
          else { hits += 1000 }
        }
        trace(hits)
        if hits == 1111 { trace(1) }
        if hits != 1111 { trace(2) }
        if hits != 1111 { trace(3) } else if hits == 0 { trace(4) }
        trace(5)
      }
    `),
    ['-1', '0', '1', '2', '1111', '1', '5']
  )
})

test('an else belongs to the if whose block it follows', () => {
  assert.deepEqual(
    initTraces(`
      let a = 1
      let b = 2
      if a == 1 { if b == 1 { trace(1) } else { trace(2) } } else { trace(3) }
      if a == 2 { if b == 2 { trace(4) } } else { trace(5) }
      if a == 1 { if b == 1 { trace(6) } } else { trace(7) }
      if a == 1 {
        if b == 2 {
          if a + b == 3 { trace(8) } else { trace(9) }
        }
      }
    `),
    ['2', '5', '8']
  )
})

test('branches may be empty and may hold many statements', () => {
  assert.deepEqual(
    initTraces(`
      let n = 0
      if true { } else { n = 9 }
      if false { n = 8 } else { }
      if true {
        n += 1
        n += 1
        let k = n * 10
        n = k + 1
      }
      trace(n)
    `),
    ['21']
  )
})

test('conditions must be bool', () => {
  const conds = ['1', '0', '1.5', '"s"', 'x', '&p', 'x + 1', 'f', 'p.v', 'arr[0]']
  for (const c of conds) {
    const pre = `${DECLS}\nfn init() {\n  let x = 1\n  let f = 1.5\n`
    expectErrorLine(`${pre}  if ${c} { }\n}`, 'E_TYPE', pre.split('\n').length)
    expectErrorLine(`${pre}  while ${c} { }\n}`, 'E_TYPE', pre.split('\n').length)
    expectErrorLine(`${pre}  if true { } else if ${c} { }\n}`, 'E_TYPE', pre.split('\n').length)
  }
})

// ---------------------------------------------------------------------------
// while / loop / break / continue

test('while tests its condition before every iteration', () => {
  assert.deepEqual(
    traces(`
      var calls = 0
      fn below(n: int, k: int) -> bool {
        calls += 1
        return n < k
      }
      fn init() {
        let n = 0
        while n < 3 {
          trace(n)
          n += 1
        }
        while n < 0 { trace(99) }
        while true {
          n += 1
          if n > 5 { break }
        }
        trace(n)
        let i = 0
        while below(i, 3) { i += 1 }
        trace(calls)
      }
    `),
    ['0', '1', '2', '6', '4']
  )
})

test('continue in a while goes back to the condition', () => {
  assert.deepEqual(
    initTraces(`
      let i = 0
      let s = 0
      while i < 6 {
        i += 1
        if i % 2 == 0 { continue }
        s += i
      }
      trace(s)
      trace(i)
    `),
    ['9', '6']
  )
})

test('loop runs until break or return', () => {
  assert.deepEqual(
    traces(`
      fn first_over(k: int) -> int {
        let i = 0
        loop {
          if i * i > k { return i }
          i += 1
        }
      }
      fn init() {
        let n = 0
        loop {
          n += 1
          if n == 3 { continue }
          if n > 5 { break }
          trace(n)
        }
        trace(first_over(10))
        trace(first_over(0))
        loop { break }
        loop {
          loop { break }
          break
        }
        trace(7)
      }
    `),
    ['1', '2', '4', '5', '4', '1', '7']
  )
})

test('break and continue bind to the innermost loop of any kind', () => {
  assert.deepEqual(
    initTraces(`
      for i in 0..3 {
        let j = 0
        while true {
          j += 1
          if j > i { break }
        }
        trace(j)
      }
      let n = 0
      loop {
        n += 1
        for k in 0..10 {
          if k < 8 { continue }
          if k == 9 { break }
          trace(n * 100 + k)
        }
        if n == 2 { break }
      }
      let w = 0
      while w < 3 {
        w += 1
        loop {
          if w == 2 { break }
          trace(w)
          break
        }
      }
    `),
    ['1', '2', '3', '108', '208', '1', '3']
  )
})

test('break and continue inside nested blocks and else branches', () => {
  assert.deepEqual(
    initTraces(`
      for i in 0..10 {
        if i < 3 {
          { continue }
        } else {
          if i == 5 {
            { { break } }
          }
        }
        trace(i)
      }
    `),
    ['3', '4']
  )
})

test('break and continue outside a loop: E_CONTROL at the keyword', () => {
  expectErrorAt('fn init() {\n  «break»\n}', 'E_CONTROL')
  expectErrorAt('fn init() {\n  «continue»\n}', 'E_CONTROL')
  expectErrorAt('fn init() {\n  if true { «break» }\n}', 'E_CONTROL')
  expectErrorAt('fn init() {\n  { «continue» }\n}', 'E_CONTROL')
  expectErrorAt('fn init() {\n  for i in 0..3 { }\n  «break»\n}', 'E_CONTROL')
  expectErrorAt('fn f() {\n  «continue»\n}\nfn init() {\n  loop { f()\n break }\n}', 'E_CONTROL')
})

// ---------------------------------------------------------------------------
// return

test('return leaves the function from any depth', () => {
  assert.deepEqual(
    traces(`
      fn find(v: int) -> int {
        for i in 0..4 {
          for j in 0..4 {
            if i * 4 + j == v { return i * 10 + j }
          }
        }
        return -1
      }
      fn early(n: int) {
        if n > 0 {
          trace(1)
          return
        }
        trace(2)
      }
      fn init() {
        let keep = 77
        trace(find(6))
        trace(find(99))
        early(1)
        early(0)
        let s = 0
        for i in 0..50 { s += find(i % 16) }
        trace(s)
        trace(keep)
      }
    `),
    // sum over i in 0..50 of find(i % 16): three full rounds (0..47) plus i = 48, 49
    ['12', '-1', '1', '2', String(3 * (4 * (0 + 10 + 20 + 30) + 4 * (0 + 1 + 2 + 3)) + 0 + 1), '77']
  )
})

test('return converts int to fix when the result type is fix', () => {
  assert.deepEqual(
    traces(`
      fn two() -> fix { return 2 }
      fn pass(n: int) -> fix { return n }
      fn sum(a: int, b: int) -> fix { return a + b }
      fn init() {
        trace(two())
        trace(pass(-3))
        trace(sum(1, 2) / 2)
      }
    `),
    ['2.0000', '-3.0000', '1.5000']
  )
})

test('falling off the end of a function with a result returns the zero value', () => {
  assert.deepEqual(
    traces(`
      struct P { v: int }
      fn zi() -> int { }
      fn zf() -> fix { }
      fn zb() -> bool { }
      fn zs() -> str { }
      fn zr() -> ref P { }
      fn maybe(n: int) -> int {
        if n > 0 { return 5 }
      }
      fn junk() -> int {
        let a = 77
        let b = 88
        a = a + b
      }
      fn junkf(x: fix) -> fix {
        let y = x * 3
        y += 1
      }
      fn init() {
        trace(zi())
        trace(zf())
        trace(zb())
        trace(len(zs()))
        trace(zs())
        let nothing: ref P
        trace(zr() == nothing)
        trace(maybe(1))
        trace(maybe(0))
        trace(junk())
        trace(junkf(2.5))
      }
    `),
    ['0', '0.0000', '0', '0', '', '1', '5', '0', '0', '0.0000']
  )
})

test('return must match the function result', () => {
  expectErrorLine('fn f() {\n  return 1\n}', 'E_TYPE', 2)
  expectErrorLine('fn f() -> int {\n  return\n}', 'E_TYPE', 2)
  expectErrorLine('fn f() -> bool {\n  return 1\n}', 'E_TYPE', 2)
  expectErrorLine('fn f() -> int {\n  return true\n}', 'E_TYPE', 2)
  expectErrorLine('fn f() -> str {\n  return 1\n}', 'E_TYPE', 2)
  expectErrorLine('fn f() -> int {\n  return "s"\n}', 'E_TYPE', 2)
  expectErrorLine('fn f() -> int {\n  return 1.5\n}', 'E_TYPE', 2)
  expectErrorLine(DECLS + 'fn f() -> ref P {\n  return &q\n}', 'E_TYPE', DECLS.split('\n').length + 1)
  expectErrorLine(DECLS + 'fn f() -> ref P {\n  return 0\n}', 'E_TYPE', DECLS.split('\n').length + 1)
  expectErrorLine('fn init() {\n  return 1\n}', 'E_TYPE', 2)
})

test('statements after a return are allowed', () => {
  assert.deepEqual(
    traces(`
      fn f() -> int {
        return 1
        trace(99)
        return 2
      }
      fn init() { trace(f()) }
    `),
    ['1']
  )
})

// ---------------------------------------------------------------------------
// Call statements

test('a call statement discards the result and leaves the stack balanced', () => {
  assert.deepEqual(
    traces(`
      var n = 0
      fn inc() -> int {
        n += 1
        return n
      }
      fn half() -> fix { return 0.5 }
      fn nothing() { }
      fn init() {
        let keep = 123
        for i in 0..5000 {
          inc()
          half()
          nothing()
        }
        for i in 0..5000 {
          rnd(10)
          abs(i)
          frame()
          poke(0x9000, i)
          min(i, 3)
        }
        trace(n)
        trace(keep)
      }
    `, { ticks: 4 }),
    ['5000', '123']
  )
})

test('an expression statement must be a call', () => {
  const bodies = [
    'x', '1 + 2', 'arr[0]', 'p.v', 'x == 1', '-f()', 'f() + 1', '"str"', 'true', '!b', 'x + f()',
    '&p', '1', '1.5', 'x << 1',
  ]
  for (const body of bodies) {
    const src = `${DECLS}\nfn f() -> int { return 1 }\nfn init() {\n  let x = 1\n  let b = true\n  ${body}\n}`
    expectErrorLine(src, 'E_SYNTAX', src.split('\n').length - 1)
  }
})

// ---------------------------------------------------------------------------
// Blocks

test('a bare block is a statement with its own scope', () => {
  assert.deepEqual(
    initTraces(`
      let x = 1
      {
        let y = 2
        x += y
        {
          let z = 3
          x += z
        }
        { }
      }
      trace(x)
    `),
    ['6']
  )
  expectErrorAt('fn init() {\n  { let y = 1 }\n  trace(«y»)\n}', 'E_UNDEFINED')
})

// ---------------------------------------------------------------------------
// What may appear where

test('statements are not allowed at top level', () => {
  expectErrorAt('«let» x = 1', 'E_SYNTAX')
  expectErrorAt('«if» true { }', 'E_SYNTAX')
  expectErrorAt('var x = 0\n«x» = 1', 'E_SYNTAX')
  expectErrorAt('«return»', 'E_SYNTAX')
  expectErrorAt('«for» i in 0..3 { }', 'E_SYNTAX')
  expectErrorAt('«while» true { }', 'E_SYNTAX')
  expectErrorAt('«loop» { }', 'E_SYNTAX')
  expectErrorAt('fn init() { }\n«{» }', 'E_SYNTAX')
  expectErrorAt('fn init() { }\n«trace»(1)', 'E_SYNTAX')
  expectErrorAt('fn init() { }\n«break»', 'E_SYNTAX')
})

test('declarations are not allowed inside functions', () => {
  expectErrorAt('fn init() {\n  «fn» g() { }\n}', 'E_SYNTAX')
  expectErrorAt('fn init() {\n  «var» x = 1\n}', 'E_SYNTAX')
  expectErrorAt('fn init() {\n  «const» X = 1\n}', 'E_SYNTAX')
  expectErrorAt('fn init() {\n  «struct» P { x: int }\n}', 'E_SYNTAX')
})

// ---------------------------------------------------------------------------
// E_LVALUE

test('only variables, elements and fields can be assigned', () => {
  const pre = `${DECLS}\nconst N = 1\nfn f() -> int { return 1 }\nfn init() {\n  let x = 1\n`
  const line = pre.split('\n').length
  const bad = [
    'N = 2', 'N += 1', 'BTN_A = 1', 'SCREEN_W -= 1', '1 = 2', '1 += 1', 'f() = 2', 'f() += 2',
    '(g + 1) = 3', 'g + 1 = 3', '-g = 1', '"s" = "t"', 'true = false', 'len("a") = 1',
    '1.5 = 2.5', "'a' = 1", 'pick(0) = pick(1)', 'int(gf) = 1', '&p = pick(0)', 'x * 2 = 4',
    'bump(x) <<= 1',
  ]
  for (const body of bad) expectErrorLine(`${pre}  ${body}\n}`, 'E_LVALUE', line)
})

test('a whole struct or array cannot be assigned', () => {
  for (const body of ['ps[0] = ps[1]', 'p = ps[0]', 'arr = 1', 'p.inner = ps[0].inner', 'p.cells = arr']) {
    expectErrorOneOf(`${DECLS}\nfn init() {\n  ${body}\n}`, ['E_LVALUE', 'E_TYPE'])
  }
})

test('a ref-typed expression followed by a field is a target', () => {
  expectOk(`${DECLS}\nfn init() {\n  pick(0).v = 1\n  pick(0).v += 1\n  pick(1).inner.a = 2\n  pick(1).cells[0] = 3\n  pick(0).link.link.v = 4\n}`)
})
