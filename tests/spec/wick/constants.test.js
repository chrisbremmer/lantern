// Black-box tests for constants and constant expressions (docs/spec/04-wick.md §3):
// declaration forms, what a constant expression may contain, and compile-time
// evaluation agreeing exactly with run-time arithmetic.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { traces } from '../../helpers.js'
import { BUILTIN_CONSTS } from '../../../src/spec/isa.js'
import {
  expectError, expectErrorAt, expectErrorLine, expectOk,
  iadd, isub, imul, idiv, imod, ishl, isar, mulf, divf, fmtFix, fixRaw, toFix,
} from './_util.js'

/** Declare each expression as a constant and trace them all. */
function constTraces(exprs, prelude = '') {
  return traces(
    prelude +
      '\n' +
      exprs.map((e, i) => `const C${i} = ${e}`).join('\n') +
      '\nfn init() {\n' +
      exprs.map((_, i) => `trace(C${i})`).join('\n') +
      '\n}'
  )
}

// ---------------------------------------------------------------------------
// Declarations

test('constants infer int, fix or bool', () => {
  assert.deepEqual(
    traces(`
      const I = 42
      const F = 2.5
      const B = true
      const NEG = -7
      const HEX = 0xFF
      const CH = 'A'
      fn init() {
        trace(I)
        trace(F)
        trace(B)
        trace(NEG)
        trace(HEX)
        trace(CH)
        let i: int = I
        let f: fix = F
        let b: bool = B
        trace(i + int(f) + int(b))
        trace(I << 1)
        trace(!B)
      }
    `),
    ['42', '2.5000', '1', '-7', '255', '65', '45', '84', '0']
  )
  expectError('const F = 2.5\nfn init() { let i: int = F }', 'E_TYPE')
  expectError('const B = true\nfn init() { let i: int = B }', 'E_TYPE')
  expectError('const I = 1\nfn init() { let b: bool = I }', 'E_TYPE')
  expectError('const F = 2.5\nfn init() { let x = F << 1 }', 'E_TYPE')
})

test('constants with a declared type', () => {
  assert.deepEqual(
    traces(`
      const I: int = 5
      const F: fix = 5
      const G: fix = 1.5
      const B: bool = false
      const M: int = 1 << 4 | 1
      fn init() {
        trace(I)
        trace(F)
        trace(G)
        trace(B)
        trace(M)
        trace(F / 2)
        trace(I / 2)
      }
    `),
    ['5', '5.0000', '1.5000', '0', '17', '2.5000', '2']
  )
  expectError('const I: int = 1.5', 'E_TYPE')
  expectError('const B: bool = 1', 'E_TYPE')
  expectError('const I: int = true', 'E_TYPE')
  expectError('const F: fix = false', 'E_TYPE')
  expectError('const X: Nope = 1', 'E_UNDEFINED')
})

test('a constant may use earlier constants and the built-in constants', () => {
  assert.deepEqual(
    traces(`
      const W = 8 * 3
      const H = W / 2 + 1
      const AREA = W * H
      const HALF_W = SCREEN_W / 2
      const CELLS = SCREEN_W / 8 * (SCREEN_H / 8)
      const BIG = AREA > 300
      const BOTH = BIG && W == 24
      const SCALE = 1.5
      const SCALED = W * SCALE
      const LAST = BTN_START + 1
      fn init() {
        trace(W)
        trace(H)
        trace(AREA)
        trace(HALF_W)
        trace(CELLS)
        trace(BIG)
        trace(BOTH)
        trace(SCALED)
        trace(LAST)
      }
    `),
    ['24', '13', '312', '96', '384', '1', '1', '36.0000', '7']
  )
})

test('the built-in constants have the documented values and type int', () => {
  const names = Object.keys(BUILTIN_CONSTS)
  assert.deepEqual(
    names.map((n) => BUILTIN_CONSTS[n]),
    [0, 1, 2, 3, 4, 5, 6, 192, 128],
    'BTN_LEFT..BTN_START, SCREEN_W, SCREEN_H (04-wick.md §3)'
  )
  assert.deepEqual(
    traces(`fn init() {\n${names.map((n) => `trace(${n})\nlet v_${n}: int = ${n} << 1`).join('\n')}\n}`),
    names.map((n) => String(BUILTIN_CONSTS[n]))
  )
})

test('constants are usable wherever a constant int is required', () => {
  assert.deepEqual(
    traces(`
      const N = 3
      const STEP = 2
      const TWICE = N * 2
      struct Row { cells: byte[N + 1] }
      var a: int[N]
      var b: int[TWICE + 1] = [N, TWICE, N * N]
      var rows: Row[N - 1]
      var init_v: int = N * 100
      fn init() {
        a[N - 1] = 7
        trace(a[2])
        trace(b[0] + b[1] + b[2] + b[6])
        rows[1].cells[N] = 9
        trace(rows[1].cells[3])
        trace(init_v)
        for i in 0..TWICE step STEP { trace(i) }
        for i in TWICE..0 step -STEP { trace(i) }
        for i in 0..N step STEP - 1 { trace(i) }
      }
    `),
    ['7', '18', '9', '300', '0', '2', '4', '6', '4', '2', '0', '1', '2']
  )
})

test('at top level constants must be declared before use and cannot refer to themselves', () => {
  expectErrorAt('const A = «B» + 1\nconst B = 2', 'E_UNDEFINED')
  expectErrorAt('const A = «A» + 1', 'E_UNDEFINED')
  expectErrorAt('var a: int[«N»]\nconst N = 4', 'E_UNDEFINED')
  expectErrorAt('var v = «LATER»\nconst LATER = 4', 'E_UNDEFINED')
})

test('a constant expression may not contain variables or calls', () => {
  expectErrorLine('var g = 1\nconst A = g', 'E_CONST', 2)
  expectErrorLine('var g = 1\nconst A = g + 1', 'E_CONST', 2)
  expectErrorLine('fn f() -> int { return 1 }\nconst A = f()', 'E_CONST', 2)
  expectErrorLine('const A = abs(-1)', 'E_CONST', 1)
  expectErrorLine('const A = sin(0.25)', 'E_CONST', 1)
  expectErrorLine('const A = rnd(6)', 'E_CONST', 1)
  expectErrorLine('const A = 1 + frame()', 'E_CONST', 1)
  expectErrorLine('var g = 1\nvar h = g', 'E_CONST', 2)
  expectErrorLine('var g = 1\nvar h: int = g * 2', 'E_CONST', 2)
  expectErrorLine('var g = 1\nvar a: int[2] = [1, g]', 'E_CONST', 2)
  expectErrorLine('var a: int[2] = [1, 2]\nvar h = a[0]', 'E_CONST', 2)
  expectErrorLine('struct P { v: int }\nvar p: P\nvar h = p.v', 'E_CONST', 3)
  expectErrorLine('var n = 4\nvar a: int[n]', 'E_CONST', 2)
  expectErrorLine('fn init() {\n  let n = 2\n  for i in 0..8 step n { }\n}', 'E_CONST', 3)
})

test('array sizes and steps must be constant ints in range', () => {
  expectError('var a: int[0]', 'E_CONST')
  expectError('var a: int[-1]', 'E_CONST')
  expectError('const N = 0\nvar a: byte[N]', 'E_CONST')
  expectError('const N = 2\nvar a: byte[N - 5]', 'E_CONST')
  expectError('var a: int[true]', 'E_CONST')
  expectError('var a: int[1.5]', 'E_CONST')
  expectError('struct P { xs: int[0] }', 'E_CONST')
  expectError('fn init() { for i in 0..4 step 0 { } }', 'E_CONST')
  expectError('fn init() { for i in 0..4 step 1 - 1 { } }', 'E_CONST')
  expectError('const Z = 0\nfn init() { for i in 0..4 step Z { } }', 'E_CONST')
  expectError('fn init() { for i in 0..4 step 0.5 { } }', 'E_CONST')
  expectError('fn init() { for i in 0..4 step true { } }', 'E_CONST')
  expectOk('var a: int[1]\nconst ONE = 1\nvar b: byte[ONE]\nfn init() { for i in 0..4 step ONE { } }')
})

test('constants cannot be assigned', () => {
  expectErrorLine('const N = 1\nfn init() {\n  N = 2\n}', 'E_LVALUE', 3)
  expectErrorLine('const N = 1\nfn init() {\n  N += 2\n}', 'E_LVALUE', 3)
  expectErrorLine('const F = 1.5\nfn init() {\n  F *= 2\n}', 'E_LVALUE', 3)
  expectErrorLine('fn init() {\n  SCREEN_H = 2\n}', 'E_LVALUE', 2)
})

// ---------------------------------------------------------------------------
// Constant evaluation has exactly the run-time semantics

test('constant integer arithmetic wraps to 32 bits', () => {
  const cases = [
    ['2147483647 + 1', iadd(2147483647, 1)],
    ['-2147483648 - 1', isub(-2147483648, 1)],
    ['65536 * 65536', imul(65536, 65536)],
    ['65535 * 65537', imul(65535, 65537)],
    ['123456789 * 987654321', imul(123456789, 987654321)],
    ['-2147483648 * -1', imul(-2147483648, -1)],
    ['- -2147483648', -2147483648],
    ['0x7FFFFFFF * 2', imul(0x7fffffff, 2)],
    ['0xFFFFFFFF + 0xFFFFFFFF', -2],
    ['1000000 * 1000000', imul(1000000, 1000000)],
    ['~0x7FFFFFFF', -2147483648],
    ['0xFFFF0000 | 0x0000FFFF', -1],
    ['0xF0F0F0F0 ^ 0xFFFFFFFF', 0x0f0f0f0f],
    ['0xF0F0F0F0 & 0x0FF00FF0', 0x00f000f0],
  ]
  assert.deepEqual(constTraces(cases.map(([e]) => e)), cases.map(([, v]) => String(v)))
  assert.equal(imul(65536, 65536), 0)
  assert.equal(iadd(2147483647, 1), -2147483648)
})

test('constant division and remainder truncate toward zero', () => {
  const cases = [
    ['7 / 2', 3], ['-7 / 2', -3], ['7 / -2', -3], ['-7 / -2', 3],
    ['7 % 3', 1], ['-7 % 3', -1], ['7 % -3', 1], ['-7 % -3', -1],
    ['1 / 2', 0], ['-1 / 2', 0], ['0 / 5', 0], ['6 % 3', 0], ['-6 % 3', 0],
    ['-2147483648 / -1', idiv(-2147483648, -1)],
    ['-2147483648 % -1', imod(-2147483648, -1)],
    ['-2147483648 / 2', -1073741824],
    ['2147483647 / -1', -2147483647],
    ['2147483647 % 2', 1],
    ['-2147483648 % 2147483647', -1],
  ]
  assert.deepEqual(constTraces(cases.map(([e]) => e)), cases.map(([, v]) => String(v)))
  assert.equal(idiv(-2147483648, -1), -2147483648)
  assert.equal(imod(-2147483648, -1), 0)
})

test('constant shifts use the low five bits of the count; >> is arithmetic', () => {
  const cases = [
    ['1 << 0', 1], ['1 << 31', -2147483648], ['1 << 32', ishl(1, 32)], ['1 << 33', ishl(1, 33)],
    ['1 << -1', ishl(1, -1)], ['3 << 30', ishl(3, 30)], ['-1 << 4', -16],
    ['-16 >> 2', -4], ['-1 >> 31', -1], ['-1 >> 40', isar(-1, 40)], ['256 >> 33', isar(256, 33)],
    ['0x80000000 >> 31', -1], ['0x80000000 >> 1', -1073741824], ['0x7FFFFFFF >> 30', 1],
    ['256 >> -1', isar(256, -1)], ['5 >> 1', 2], ['-5 >> 1', -3],
  ]
  assert.deepEqual(constTraces(cases.map(([e]) => e)), cases.map(([, v]) => String(v)))
  assert.equal(ishl(1, 32), 1)
  assert.equal(ishl(1, 33), 2)
  assert.equal(ishl(1, -1), -2147483648)
  assert.equal(isar(256, 33), 128)
})

test('constant fixed-point arithmetic is MULF / DIVF', () => {
  const r = fixRaw
  const cases = [
    ['1.5 * 2.5', mulf(r('1.5'), r('2.5'))],
    ['0.1 * 0.1', mulf(r('0.1'), r('0.1'))],
    ['-0.1 * 0.1', mulf(-r('0.1'), r('0.1'))],
    ['0.00002 * -0.00002', mulf(1, -1)],
    ['300.0 * 300.0', mulf(r('300.0'), r('300.0'))],
    ['-181.0 * 182.0', mulf(-r('181.0'), r('182.0'))],
    ['1.0 / 3.0', divf(65536, 3 * 65536)],
    ['-1.0 / 3.0', divf(-65536, 3 * 65536)],
    ['1.0 / -3.0', divf(65536, -3 * 65536)],
    ['2.0 / 3', divf(2 * 65536, toFix(3))],
    ['7 / 2.0', divf(toFix(7), 2 * 65536)],
    ['30000.0 / 0.25', divf(r('30000.0'), r('0.25'))],
    ['1.0 / 0.00002', divf(65536, 1)],
    ['0.1 + 0.2', r('0.1') + r('0.2')],
    ['0.1 - 0.3', r('0.1') - r('0.3')],
    ['30000.0 + 30000.0', iadd(r('30000.0'), r('30000.0'))],
    ['7.5 % 2', imod(r('7.5'), toFix(2))],
    ['-7.5 % 2.0', imod(-r('7.5'), r('2.0'))],
    ['1.0 / 3.0 * 3.0', mulf(divf(65536, 3 * 65536), 3 * 65536)],
    ['3.14159 * 2 * 10', mulf(mulf(r('3.14159'), toFix(2)), toFix(10))],
    ['-(1.5)', -r('1.5')],
    ['fix(3) / 2', divf(toFix(3), toFix(2))],
    ['fix(40000)', toFix(40000)],
    ['fix(7 / 2)', toFix(3)],
    ['1.5 * 1.5 * 1.5 * 1.5', mulf(mulf(mulf(r('1.5'), r('1.5')), r('1.5')), r('1.5'))],
  ]
  // compare raw bits, so that nothing hides behind the 4-digit formatting
  assert.deepEqual(
    traces(
      cases.map(([e], i) => `const C${i} = ${e}`).join('\n') +
        '\nfn init() {\n' +
        cases.map((_, i) => `trace(bits(C${i}))`).join('\n') +
        '\n}'
    ),
    cases.map(([, v]) => String(v))
  )
  assert.deepEqual(constTraces(cases.map(([e]) => e)), cases.map(([, v]) => fmtFix(v)))
})

test('constant comparisons, logic and casts', () => {
  const cases = [
    ['1 < 2', 1], ['2 < 1', 0], ['2 <= 2', 1], ['3 >= 4', 0], ['3 > 2', 1], ['2 == 2', 1], ['2 != 2', 0],
    ['-1 < 1', 1], ['0x80000000 < 0', 1], ['0xFFFFFFFF == -1', 1],
    ['1.5 < 2', 1], ['2 < 1.5', 0], ['2 == 2.0', 1], ['2.5 != 2.5', 0], ['-0.5 < 0', 1], ['0.1 + 0.2 == 0.3', 1],
    ['true == true', 1], ['true != false', 1], ['false == true', 0],
    ['!true', 0], ['!false', 1], ['true && false', 0], ['true || false', 1], ['!(1 < 2) || 2 >= 2 && true', 1],
    ['int(2.75)', 2], ['int(-2.75)', -3], ['int(true)', 1], ['int(1 > 2)', 0], ['int(7.5) / 2', 3],
    ['int(1.5 * 4)', 6], ['int(fix(5))', 5], ['int(-0.0001)', -1],
  ]
  assert.deepEqual(constTraces(cases.map(([e]) => e)), cases.map(([, v]) => String(v)))
})

test('0.1 + 0.2 really is 0.3 in raw fix (6554 + 13107 = 19661)', () => {
  assert.equal(fixRaw('0.1') + fixRaw('0.2'), fixRaw('0.3'))
})

test('constant && and || short-circuit like their run-time counterparts', () => {
  assert.deepEqual(
    traces(`
      const A = false && 1 / 0 == 0
      const B = true || 1 / 0 == 0
      const C = 1 > 2 && 1 % 0 > 0 || true
      fn init() {
        trace(A)
        trace(B)
        trace(C)
      }
    `),
    ['0', '1', '1']
  )
})

test('errors while evaluating a constant are E_CONST', () => {
  expectErrorLine('const OK = 1\nconst X = 1 / 0', 'E_CONST', 2)
  expectError('const X = 1 % 0', 'E_CONST')
  expectError('const X = 1.0 / 0.0', 'E_CONST')
  expectError('const X = 1.0 / 0', 'E_CONST')
  expectError('const X = 1.5 % 0.0', 'E_CONST')
  expectError('const X = 5 / (3 - 3)', 'E_CONST')
  expectError('const Z = 0\nconst X = 5 % Z', 'E_CONST')
  expectError('const X = 1 / int(0.5)', 'E_CONST')
  expectError('var g: int = 10 / 0', 'E_CONST')
  expectError('var a: int[2] = [1, 1 / 0]', 'E_CONST')
  expectError('var a: int[4 / 0]', 'E_CONST')
  expectError('const X = true && 1 / 0 == 0', 'E_CONST')
})

test('a folded constant and the same expression at run time agree', () => {
  // each expression is evaluated as a constant and with its leaves held in globals
  const cases = [
    ['A + B * C', 'int'], ['A / B', 'int'], ['A % B', 'int'], ['-A / B', 'int'], ['-A % B', 'int'],
    ['A << C', 'int'], ['-A >> C', 'int'], ['A & B | C', 'int'], ['A ^ -B', 'int'], ['~A * B', 'int'],
    ['A * A * A * A * A * A', 'int'], ['(A - B) * (A + B) / C', 'int'], ['A << 31', 'int'], ['A << 33', 'int'],
    ['X * Y', 'fix'], ['X / Y', 'fix'], ['-X * Y', 'fix'], ['-X / Y', 'fix'], ['X % Y', 'fix'],
    ['X * A', 'fix'], ['A / Y', 'fix'], ['X + A / B', 'fix'], ['(X - Y) * (X + Y)', 'fix'], ['X * X * X * X * X', 'fix'],
    ['fix(A) / B', 'fix'], ['int(X * Y) + A', 'int'], ['int(-X)', 'int'], ['int(A < B) + int(X > Y)', 'int'],
  ]
  const lines = cases.map(([e, t], i) => {
    const v = t === 'fix' ? (x) => `bits(${x})` : (x) => x
    const runtime = e.replace(/\b([ABCXY])\b/g, (n) => n.toLowerCase())
    return `if ${v(`K${i}`)} != ${v(runtime)} { trace("${e}")\n trace(${v(`K${i}`)})\n trace(${v(runtime)}) }`
  })
  const src = `
    const A = 1234567
    const B = 89
    const C = 5
    const X = 123.456
    const Y = 7.891
    var a = A
    var b = B
    var c = C
    var x = X
    var y = Y
    ${cases.map(([e], i) => `const K${i} = ${e}`).join('\n')}
    fn init() {
      ${lines.join('\n')}
      trace("done")
    }
  `
  assert.deepEqual(traces(src), ['done'])
})
