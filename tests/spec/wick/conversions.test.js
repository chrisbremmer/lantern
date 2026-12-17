// Black-box tests for conversions (docs/spec/04-wick.md §5 "Conversions", 01-machine.md §5):
// the implicit int -> fix conversion in every context that allows it, its absence
// everywhere else, and the casts and intrinsics int(), fix(), bits(), from_bits().
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initTraces, traces } from '../../helpers.js'
import { expectError, expectErrorOneOf, expectOk, fmtFix, toFix, fixRaw, mulf, divf } from './_util.js'

// ---------------------------------------------------------------------------
// int -> fix happens implicitly wherever a fix is expected

test('int converts to fix in let, assignment and compound assignment', () => {
  assert.deepEqual(
    traces(`
      struct S { f: fix }
      var gf: fix
      var fs: fix[2]
      var s: S
      fn init() {
        let i = 3
        let a: fix = 7
        let b: fix = i
        let c: fix = i * 2 - 1
        trace(a)
        trace(b)
        trace(c)
        a = 5
        trace(a)
        a = i
        trace(a)
        gf = i + 1
        trace(gf)
        fs[1] = i
        trace(fs[1])
        s.f = -i
        trace(s.f)
        let r = &s
        r.f = i * i
        trace(s.f)
        a += i
        trace(a)
        a -= 1
        trace(a)
        a *= i
        trace(a)
        a /= 2
        trace(a)
        a %= i
        trace(a)
      }
    `),
    // a: 3 -> 6 -> 5 -> 15 -> 7.5 -> 1.5
    ['7.0000', '3.0000', '5.0000', '5.0000', '3.0000', '4.0000', '3.0000', '-3.0000', '9.0000', '6.0000', '5.0000', '15.0000', '7.5000', '1.5000']
  )
})

test('int converts to fix in arguments and return values of user functions', () => {
  assert.deepEqual(
    traces(`
      fn half(x: fix) -> fix { return x / 2 }
      fn mix(a: int, b: fix, c: int, d: fix) -> fix { return a + b + c + d }
      fn whole(n: int) -> fix { return n }
      fn sum(a: int, b: int) -> fix { return a + b }
      fn pick(c: bool, n: int) -> fix {
        if c { return n }
        return 0.5
      }
      fn init() {
        let i = 5
        trace(half(3))
        trace(half(i))
        trace(half(i + 2))
        trace(mix(1, 2, 3, 4))
        trace(mix(i, i, i, i))
        trace(whole(i))
        trace(sum(i, 2) / 2)
        trace(pick(true, 9))
        trace(pick(false, 9))
        trace(half(half(i)))
      }
    `),
    ['1.5000', '2.5000', '3.5000', '10.0000', '20.0000', '5.0000', '3.5000', '9.0000', '0.5000', '1.2500']
  )
})

test('int converts to fix in mixed arithmetic, on either side', () => {
  assert.deepEqual(
    initTraces(`
      let i = 7
      let f = 2.5
      trace(i + f)
      trace(f + i)
      trace(i - f)
      trace(f - i)
      trace(i * f)
      trace(f * i)
      trace(i / f)
      trace(f / i)
      trace(i % f)
      trace(f % i)
      trace(i / 2)
      trace(i / 2.0)
      trace(i / 2 * 1.0)
      trace(1.0 * i / 2)
      trace(-i + 0.5)
      trace((i + 1) * 0.5)
    `),
    [
      '9.5000', '9.5000', '4.5000', '-4.5000', '17.5000', '17.5000',
      fmtFix(divf(toFix(7), fixRaw('2.5'))), fmtFix(divf(fixRaw('2.5'), toFix(7))),
      '2.0000', '2.5000', '3', '3.5000', '3.0000', '3.5000', '-6.5000', '4.0000',
    ]
  )
})

test('the conversion happens per operator, not for the whole expression', () => {
  // 7 / 2 is an integer division even though the result is later added to a fix
  assert.deepEqual(
    initTraces(`
      let i = 7
      trace(i / 2 + 0.5)
      trace(0.5 + i / 2)
      trace(i / 2.0 + 0.5)
      trace((i & 3) * 1.5)
      trace((i << 1) + 0.25)
      trace(i % 4 * 0.5)
      let f: fix = i / 2
      trace(f)
      let g: fix = 1 / 2
      trace(g)
    `),
    ['3.5000', '3.5000', '4.0000', '4.5000', '14.2500', '1.5000', '3.0000', '0.0000']
  )
})

test('int converts to fix in mixed comparisons', () => {
  assert.deepEqual(
    initTraces(`
      let i = 2
      let f = 2.5
      let g = 2.0
      trace(i < f)
      trace(f < i)
      trace(i <= g)
      trace(g <= i)
      trace(i > f)
      trace(f > i)
      trace(i >= g)
      trace(i == g)
      trace(g == i)
      trace(i != g)
      trace(i == f)
      trace(i != f)
      trace(3 > f)
      trace(f >= 3)
      trace(-1 < 0.5)
      trace(0.5 < 1)
    `),
    ['1', '0', '1', '1', '0', '1', '1', '1', '1', '0', '0', '1', '1', '0', '1', '1']
  )
})

test('int converts to fix in global, array and constant initialisers', () => {
  assert.deepEqual(
    traces(`
      const K: fix = 2
      const N = 3
      const M: fix = N * 2
      var a: fix = 4
      var b: fix = N
      var c: fix = N + 1
      var xs: fix[4] = [1, 2.5, N, -N]
      fn init() {
        trace(K)
        trace(M)
        trace(a)
        trace(b)
        trace(c)
        trace(xs[0])
        trace(xs[1])
        trace(xs[2])
        trace(xs[3])
        trace(K / 4)
        trace(M / 4)
      }
    `),
    ['2.0000', '6.0000', '4.0000', '3.0000', '4.0000', '1.0000', '2.5000', '3.0000', '-3.0000', '0.5000', '1.5000']
  )
})

test('int -> fix is raw = i << 16, wrapping to 32 bits', () => {
  const ints = [0, 1, -1, 32767, -32768, 32768, 40000, 65536, 65537, 100000, -40000, 2147483647, -2147483648]
  const want = ints.map((i) => String(toFix(i)))
  // implicit, through a variable
  assert.deepEqual(
    initTraces(ints.map((i, k) => `let i${k} = ${i}\nlet f${k}: fix = i${k}\ntrace(bits(f${k}))`).join('\n')),
    want
  )
  // explicit cast of a variable
  assert.deepEqual(initTraces(ints.map((i, k) => `let i${k} = ${i}\ntrace(bits(fix(i${k})))`).join('\n')), want)
  // constant
  assert.deepEqual(
    traces(
      ints.map((i, k) => `const F${k}: fix = ${i}\nconst G${k} = fix(${i})`).join('\n') +
        '\nfn init() {\n' +
        ints.map((_, k) => `trace(bits(F${k}))\nif bits(G${k}) != bits(F${k}) { trace(-999) }`).join('\n') +
        '\n}'
    ),
    want
  )
  assert.equal(toFix(40000), -1673527296)
  assert.equal(fmtFix(toFix(40000)), '-25536.0000')
})

// ---------------------------------------------------------------------------
// ...and nothing else is implicit

test('fix never converts to int implicitly', () => {
  const pre = 'var gi: int\nvar a: int[4]\nfn takeint(n: int) { }\nfn w(i: int, f: fix) -> int {\n'
  for (const stmt of [
    'let z: int = f',
    'let z: int = 1.5',
    'let z: int = 2.0',
    'let z: int = i + f',
    'let z: int = i * 1.0',
    'i = f',
    'i = 1.0',
    'gi = f',
    'a[0] = f',
    'i += f',
    'i -= 0.5',
    'takeint(f)',
    'takeint(1.0)',
    'return f',
    'return 0.0',
    'let z = a[f]',
    'let z = i << f',
    'let z = f << i',
    'let z = i & f',
    'let z = ~f',
    'for k in 0..f { }',
    'for k in f..4 { }',
    'for k in 0.0..4 { }',
    'poke(f, 1)',
    'let z = peek(1.0)',
    'let z = rnd(f)',
    'clear(f)',
  ]) {
    expectError(`${pre}  ${stmt}\n  return 0\n}`, 'E_TYPE')
  }
})

test('a constant fix where a constant int is required is E_CONST', () => {
  expectError('var a: int[2.0]', 'E_CONST')
  expectError('const N = 4.0\nvar a: int[N]', 'E_CONST')
  expectError('fn init() { for i in 0..4 step 1.0 { } }', 'E_CONST')
})

test('int and bool never convert to each other implicitly', () => {
  const pre = 'var gb: bool\nvar gi: int\nfn takebool(c: bool) { }\nfn takeint(n: int) { }\nfn w(i: int, b: bool) -> bool {\n'
  for (const stmt of [
    'let z: bool = 1',
    'let z: bool = 0',
    'let z: bool = i',
    'let z: int = true',
    'let z: int = b',
    'let z: fix = b',
    'b = 1',
    'i = false',
    'gb = i',
    'gi = b',
    'takebool(1)',
    'takeint(true)',
    'return 1',
    'if i { }',
    'while 1 { }',
    'let z = !i',
    'let z = i && b',
    'let z = b || 1',
    'let z = b + 1',
    'let z = true + true',
    'let z = b * 2',
    'let z = -b',
    'let z = b < true',
    'let z = b == 1',
    'let z = i == true',
    'let z = b & b',
    'poke(0x9000, b)',
    'let z = abs(b)',
  ]) {
    expectError(`${pre}  ${stmt}\n  return b\n}`, 'E_TYPE')
  }
})

test('str and ref never convert to or from numbers', () => {
  const pre = 'struct P { v: int }\nvar gp: P\nfn w(i: int, s: str, r: ref P) {\n'
  for (const stmt of [
    'let z: str = 0',
    'let z: int = s',
    's = 0',
    'i = s',
    'let z: ref P = 0',
    'r = 0',
    'i = r',
    'let z: int = r',
    'let z = r == 0',
    'let z = s == 0',
    'let z = s + 1',
    'let z = r + 1',
    'let z: str = r',
    'let z: ref P = s',
    'let z = peek(r)',
    'let z = peek(s)',
    'let z = len(i)',
    'let z = char_at(i, 0)',
    'trace(r)',
  ]) {
    expectError(`${pre}  ${stmt}\n}`, 'E_TYPE')
  }
})

// ---------------------------------------------------------------------------
// int()

test('int(fix) floors', () => {
  const cases = [
    ['2.75', 2], ['2.0', 2], ['0.9999', 0], ['0.0', 0], ['1.0', 1], ['32767.9', 32767],
    ['-2.75', -3], ['-2.0', -2], ['-0.0001', -1], ['-0.5', -1], ['-1.0', -1], ['-32767.5', -32768],
  ]
  const want = cases.map(([, v]) => String(v))
  assert.deepEqual(initTraces(cases.map(([f]) => `trace(int(${f}))`).join('\n')), want)
  assert.deepEqual(initTraces(cases.map(([f], k) => `let v${k} = ${f}\ntrace(int(v${k}))`).join('\n')), want)
  assert.deepEqual(
    traces(
      cases.map(([f], k) => `const C${k} = int(${f})`).join('\n') +
        '\nfn init() {\n' + cases.map((_, k) => `trace(C${k})`).join('\n') + '\n}'
    ),
    want
  )
})

test('int(bool) is 0 or 1 and int(int) is unchanged', () => {
  assert.deepEqual(
    traces(`
      const T = int(true)
      const F = int(false)
      const C = int(3 > 2) + int(2 > 3)
      const I = int(42)
      fn init() {
        let yes = true
        let no = false
        let i = -7
        trace(int(yes))
        trace(int(no))
        trace(int(i < 0) * 10 + int(i > 0))
        trace(int(i))
        trace(int(int(int(i))))
        trace(int(yes) + int(yes) + int(!yes))
        trace(T)
        trace(F)
        trace(C)
        trace(I)
      }
    `),
    ['1', '0', '10', '-7', '-7', '2', '1', '0', '1', '42']
  )
})

test('the result of int() is an int', () => {
  assert.deepEqual(
    initTraces(`
      let f = 5.75
      let a: int = int(f)
      trace(a)
      trace(int(f) / 2)
      trace(int(f) << 1)
      trace(int(f) % 3)
      trace(int(f * 2) & 7)
      var_free(int(f))
    `, 'var arr: int[8]\nfn var_free(i: int) { arr[i] = 1\n trace(arr[5]) }'),
    ['5', '2', '10', '2', '3', '1']
  )
})

test('int() rejects str and ref', () => {
  expectError('fn init() { let x = int("12") }', 'E_TYPE')
  expectError('struct P { v: int }\nvar p: P\nfn init() { let x = int(&p) }', 'E_TYPE')
  expectError('struct P { v: int }\nvar p: P\nfn init() { let x = int(p) }', 'E_TYPE')
})

// ---------------------------------------------------------------------------
// fix()

test('fix(int) converts and fix(fix) is unchanged', () => {
  assert.deepEqual(
    traces(`
      const A = fix(3)
      const B = fix(1.25)
      const C = fix(7) / 2
      fn init() {
        let i = 3
        let f = 1.25
        trace(fix(i))
        trace(fix(f))
        trace(fix(-i))
        trace(fix(i) / 2)
        trace(i / 2)
        trace(fix(i / 2))
        trace(fix(fix(i)))
        trace(fix(i) * fix(i))
        trace(A)
        trace(B)
        trace(C)
      }
    `),
    ['3.0000', '1.2500', '-3.0000', '1.5000', '1', '1.0000', '3.0000', '9.0000', '3.0000', '1.2500', '3.5000']
  )
})

test('the result of fix() is a fix', () => {
  expectError('fn init() { let i = 1\n let z: int = fix(i) }', 'E_TYPE')
  expectError('fn init() { let i = 1\n let z = fix(i) << 1 }', 'E_TYPE')
  expectError('fn init() { let z: int = fix(1) }', 'E_TYPE')
  expectOk('fn init() { let i = 1\n let z: fix = fix(i) }')
})

test('fix() rejects bool, str and ref', () => {
  expectError('fn init() { let x = fix(true) }', 'E_TYPE')
  expectError('fn init() { let b = false\n let x = fix(b) }', 'E_TYPE')
  expectError('fn init() { let x = fix("1.5") }', 'E_TYPE')
  expectError('struct P { v: int }\nvar p: P\nfn init() { let x = fix(&p) }', 'E_TYPE')
})

test('int and fix are keywords: the casts take exactly one argument', () => {
  expectErrorOneOf('fn init() { let x = int() }', ['E_SYNTAX', 'E_ARGS'])
  expectErrorOneOf('fn init() { let x = int(1, 2) }', ['E_SYNTAX', 'E_ARGS'])
  expectErrorOneOf('fn init() { let x = fix() }', ['E_SYNTAX', 'E_ARGS'])
  expectErrorOneOf('fn init() { let x = fix(1, 2) }', ['E_SYNTAX', 'E_ARGS'])
  expectError('fn init() { let x = int }', 'E_SYNTAX')
  expectError('fn init() { let x = fix + 1 }', 'E_SYNTAX')
})

// ---------------------------------------------------------------------------
// bits() and from_bits()

test('bits() gives the raw pattern of a fix and from_bits() is the reverse', () => {
  assert.deepEqual(
    initTraces(`
      let f = 1.5
      let n = 98304
      trace(bits(f))
      trace(bits(-f))
      trace(bits(0.0))
      trace(bits(f * 2))
      trace(from_bits(n))
      trace(from_bits(-n))
      trace(from_bits(1))
      trace(from_bits(-1))
      trace(from_bits(0))
      trace(from_bits(65536))
      trace(from_bits(0x7FFFFFFF))
      trace(from_bits(0x80000000))
      trace(bits(from_bits(n + 1)))
      trace(from_bits(bits(f)) == f)
      trace(from_bits(n) == f)
      trace(bits(f) == n)
    `),
    [
      '98304', '-98304', '0', '196608', '1.5000', '-1.5000', '0.0000', '-0.0000', '0.0000',
      '1.0000', '32767.9999', '-32768.0000', '98305', '1', '1', '1',
    ]
  )
})

test('bits() is an int and from_bits() is a fix', () => {
  expectOk('fn init() { let f = 1.5\n let z: int = bits(f)\n let y = bits(f) << 1\n let w: fix = from_bits(3) }')
  expectError('fn init() { let z: int = from_bits(3) }', 'E_TYPE')
  expectError('fn init() { let i = 3\n let z = from_bits(i) << 1 }', 'E_TYPE')
  expectError('fn init() { let f = 1.5\n let z: bool = bits(f) }', 'E_TYPE')
})

test('bits() and from_bits() argument rules', () => {
  expectError('fn init() { let f = 1.5\n let z = from_bits(f) }', 'E_TYPE')
  expectError('fn init() { let z = from_bits(1.5) }', 'E_TYPE')
  expectError('fn init() { let z = from_bits(true) }', 'E_TYPE')
  expectError('fn init() { let z = bits(true) }', 'E_TYPE')
  expectError('fn init() { let z = bits("s") }', 'E_TYPE')
  expectError('fn init() { let z = bits() }', 'E_ARGS')
  expectError('fn init() { let z = bits(1.0, 2.0) }', 'E_ARGS')
  expectError('fn init() { let z = from_bits() }', 'E_ARGS')
  expectError('fn init() { let z = from_bits(1, 2) }', 'E_ARGS')
})

test('bits and from_bits live in the function namespace', () => {
  assert.deepEqual(
    initTraces(`
      let bits = bits(0.5)
      let from_bits = from_bits(bits * 3)
      trace(bits)
      trace(from_bits)
    `),
    ['32768', '1.5000']
  )
  expectError('fn bits(x: fix) -> int { return 0 }', 'E_REDEFINED')
  expectError('fn from_bits(x: int) -> fix { return 0 }', 'E_REDEFINED')
})

// ---------------------------------------------------------------------------
// Fixed-point arithmetic is the machine's MULF / DIVF, bit for bit

test('fix multiply floors and fix divide truncates toward zero', () => {
  const tiny = fixRaw('0.00002') // raw 1
  assert.equal(tiny, 1)
  assert.equal(mulf(-1, 1), -1)
  assert.equal(divf(-65536, 3 * 65536), -21845)
  assert.deepEqual(
    initTraces(`
      let t = 0.00002
      let one = 1.0
      trace(bits(t))
      trace(bits(-t * t))
      trace(bits(t * t))
      trace(bits(-one / 3))
      trace(bits(one / -3))
      trace(bits(one / 3))
      trace(bits(-0.00002 * 0.00002))
      trace(bits(-1.0 / 3))
      trace(bits(7.0 / 3))
      trace(bits(-7.0 / 3))
      trace(bits(0.1 * 0.1))
      trace(bits(-0.1 * 0.1))
    `),
    [
      '1', String(mulf(-1, 1)), String(mulf(1, 1)), '-21845', '-21845', '21845',
      '-1', '-21845', String(divf(7 * 65536, 3 * 65536)), String(divf(-7 * 65536, 3 * 65536)),
      String(mulf(6554, 6554)), String(mulf(-6554, 6554)),
    ]
  )
})

test('fix results wrap to 32 bits like the machine does', () => {
  const big = 300 * 65536
  assert.deepEqual(
    initTraces(`
      let a = 300.0
      let q = 0.25
      let m = 30000.0
      trace(a * a)
      trace(bits(a * a))
      trace(m / q)
      trace(m + m)
      trace(-m - m)
      trace(300.0 * 300.0)
      trace(30000.0 / 0.25)
      trace(30000.0 + 30000.0)
    `),
    [
      fmtFix(mulf(big, big)), String(mulf(big, big)),
      fmtFix(divf(30000 * 65536, 16384)),
      fmtFix(toFix(60000)), fmtFix(toFix(-60000)),
      fmtFix(mulf(big, big)), fmtFix(divf(30000 * 65536, 16384)), fmtFix(toFix(60000)),
    ]
  )
  assert.equal(fmtFix(mulf(big, big)), '24464.0000')
})

test('fix % is the remainder of the raw values, with the sign of the left operand', () => {
  assert.deepEqual(
    initTraces(`
      let a = 7.5
      let b = 2.0
      trace(a % b)
      trace(-a % b)
      trace(a % -b)
      trace(-a % -b)
      trace(a % 2)
      trace(7 % 2.5)
      trace(-7 % 2.5)
      trace(0.75 % 0.5)
      trace(7.5 % 2.0)
      trace(-7.5 % 2.0)
      trace(5.0 % 5)
    `),
    ['1.5000', '-1.5000', '1.5000', '-1.5000', '1.5000', '2.0000', '-2.0000', '0.2500', '1.5000', '-1.5000', '0.0000']
  )
})
