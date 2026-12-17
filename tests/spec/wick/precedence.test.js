// Black-box tests for operator precedence and associativity (docs/spec/04-wick.md §5).
//
// Levels, lowest first: 1 ||  2 &&  3 comparisons  4 |  5 ^  6 &  7 << >>  8 + -
// 9 * / %  10 unary  11 postfix. Every case below gives a different answer (or does
// not type-check) under the wrong grouping, which is noted beside it.
//
// Each case is checked three ways: written with literals inside a function, as a
// top-level constant, and with every literal replaced by a local variable so that the
// value can only be computed at run time.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initTraces, traces } from '../../helpers.js'
import { expectError, expectErrorAt } from './_util.js'

/** Replace integer and bool literals by local variables; returns [declarations, expression]. */
function withVariables(expr) {
  const decls = new Map()
  const out = expr.replace(/\b(\d+|true|false)\b/g, (lit) => {
    const name = lit === 'true' ? 'yes' : lit === 'false' ? 'no' : `n${lit}`
    decls.set(name, `let ${name} = ${lit}`)
    return name
  })
  return [[...decls.values()].join('\n'), out]
}

function check(cases) {
  const want = cases.map(([, v]) => String(v))
  // literals inside a function
  assert.deepEqual(initTraces(cases.map(([e]) => `trace(${e})`).join('\n')), want, 'literals in a function')
  // top-level constants
  assert.deepEqual(
    traces(
      cases.map(([e], i) => `const K${i} = ${e}`).join('\n') +
        '\nfn init() {\n' +
        cases.map((_, i) => `trace(K${i})`).join('\n') +
        '\n}'
    ),
    want,
    'constants'
  )
  // run-time values, one program per case so that a failure names the expression
  for (const [e, v] of cases) {
    const [decls, expr] = withVariables(e)
    assert.deepEqual(initTraces(`${decls}\ntrace(${expr})`), [String(v)], `at run time: ${e}`)
  }
}

test('level 1 (||) binds looser than level 2 (&&)', () => {
  check([
    ['true || false && false', 1], // (true || false) && false = 0
    ['false && false || true', 1], // false && (false || true) = 0
    ['true || true && false', 1],
    ['false && true || true', 1],
    ['false || true && false', 0],
  ])
})

test('level 2 (&&) binds looser than level 3 (comparisons)', () => {
  check([
    ['false == false && false', 0], // false == (false && false) = 1
    ['false && false == false', 0], // (false && false) == false = 1
    ['1 < 2 && 3 < 4', 1], // 1 < (2 && 3) < 4 does not type-check
    ['true && 1 == 2', 0],
    ['1 == 2 || 3 == 3', 1],
    ['true || 1 == 2', 1],
    ['1 != 1 || 2 >= 3 || 4 <= 4', 1],
  ])
})

test('level 3 (comparisons) binds looser than level 4 (|)', () => {
  check([
    ['1 | 2 == 3', 1], // 1 | (2 == 3) does not type-check
    ['3 == 1 | 2', 1],
    ['4 | 1 < 2 | 8', 1],
    ['0 != 0 | 4', 1],
    ['8 | 1 > 8', 1],
    ['8 >= 8 | 1', 0],
  ])
})

test('comparisons bind looser than every bitwise and arithmetic operator', () => {
  check([
    ['6 & 3 == 2', 1],
    ['6 ^ 3 == 5', 1],
    ['1 << 3 == 8', 1],
    ['16 >> 2 == 4', 1],
    ['2 + 2 == 4', 1],
    ['2 * 3 != 6', 0],
    ['7 % 4 < 7 / 4 + 3', 1],
    ['5 & 4 != 0', 1],
    ['-1 < 0', 1],
    ['~0 == -1', 1],
  ])
})

test('level 4 (|) binds looser than level 5 (^)', () => {
  check([
    ['1 | 2 ^ 3', 1], // (1 | 2) ^ 3 = 0
    ['4 ^ 1 | 4', 5], // 4 ^ (1 | 4) = 1
    ['8 | 12 ^ 4', 8], // (8 | 12) ^ 4 = 8 too, kept as a plain value check
    ['3 ^ 1 | 1', 3], // 3 ^ (1 | 1) = 2
  ])
})

test('level 5 (^) binds looser than level 6 (&)', () => {
  check([
    ['6 ^ 3 & 5', 7], // (6 ^ 3) & 5 = 5
    ['3 & 5 ^ 6', 7], // 3 & (5 ^ 6) = 3
    ['1 | 6 & 4', 5], // (1 | 6) & 4 = 4
    ['6 & 4 | 1', 5], // 6 & (4 | 1) = 4
  ])
})

test('level 6 (&) binds looser than level 7 (<< >>)', () => {
  check([
    ['1 & 3 << 1', 0], // (1 & 3) << 1 = 2
    ['1 << 3 & 1', 0], // 1 << (3 & 1) = 2
    ['12 & 255 >> 4', 12], // (12 & 255) >> 4 = 0
    ['255 >> 4 & 3', 3], // 255 >> (4 & 3) = 255
  ])
})

test('level 7 (<< >>) binds looser than level 8 (+ -)', () => {
  check([
    ['1 << 1 + 1', 4], // (1 << 1) + 1 = 3
    ['1 + 2 << 1', 6], // 1 + (2 << 1) = 5
    ['16 >> 1 + 1', 4], // (16 >> 1) + 1 = 9
    ['16 - 8 >> 1', 4], // 16 - (8 >> 1) = 12
    ['1 << 3 - 1', 4], // (1 << 3) - 1 = 7
  ])
})

test('level 8 (+ -) binds looser than level 9 (* / %)', () => {
  check([
    ['2 + 3 * 4', 14], // (2 + 3) * 4 = 20
    ['2 * 3 + 4', 10], // 2 * (3 + 4) = 14
    ['10 - 6 / 2', 7], // (10 - 6) / 2 = 2
    ['10 - 7 % 4', 7], // (10 - 7) % 4 = 3
    ['7 % 4 + 1', 4], // 7 % (4 + 1) = 2
    ['20 / 4 - 1', 4], // 20 / (4 - 1) = 6
    ['1 - 2 * 3', -5], // (1 - 2) * 3 = -3
  ])
})

test('level 9 and below bind looser than level 10 (unary)', () => {
  check([
    ['~1 * 2', -4], // ~(1 * 2) = -3
    ['2 * ~1', -4],
    ['~6 / 2', -3], // ~(6 / 2) = -4
    ['~8 % 3', 0], // ~(8 % 3) = -3
    ['-1 + 2', 1], // -(1 + 2) = -3
    ['-2 - 3', -5], // -(2 - 3) = 1
    ['~1 + 1', -1], // ~(1 + 1) = -3
    ['~1 << 1', -4], // ~(1 << 1) = -3
    ['~1 & 3', 2], // ~(1 & 3) = -2
    ['~1 | 1', -1], // ~(1 | 1) = -2
    ['-3 < 2', 1], // -(3 < 2) does not type-check
    ['~3 == -4', 1],
    ['!false && false', 0], // !(false && false) = 1
    ['!true || true', 1], // !(true || true) = 0
    ['-2 * 3', -6],
    ['2 * -3', -6],
    ['6 / -2', -3],
    ['2 - -3', 5],
    ['2 + -3', -1],
  ])
})

test('binary operators are left-associative', () => {
  check([
    ['1 << 2 << 3', 32], // 1 << (2 << 3) = 65536
    ['256 >> 2 >> 1', 32], // 256 >> (2 >> 1) = 128
    ['1 << 4 >> 2', 4], // 1 << (4 >> 2) = 2
    ['256 >> 4 << 2', 64], // 256 >> (4 << 2) = 0
    ['10 - 4 - 3', 3], // 10 - (4 - 3) = 9
    ['10 - 4 + 3', 9], // 10 - (4 + 3) = 3
    ['1 - 2 - 3 - 4', -8],
    ['100 / 10 / 5', 2], // 100 / (10 / 5) = 50
    ['100 / 10 * 5', 50], // 100 / (10 * 5) = 2
    ['7 * 3 % 4', 1], // 7 * (3 % 4) = 21
    ['20 % 7 * 2', 12], // 20 % (7 * 2) = 6
    ['2 * 7 / 4', 3], // 2 * (7 / 4) = 2
    ['100 % 30 % 7', 3], // 100 % (30 % 7) = 0
    ['64 / 4 / 2 / 2', 4],
  ])
})

test('unary operators nest right to left', () => {
  check([
    ['- - 5', 5],
    ['--5', 5],
    ['- -(-5)', -5],
    ['!!true', 1],
    ['!!!true', 0],
    ['~~7', 7],
    ['-~-1', 0],
    ['~-~0', -2],
    ['-~5', 6],
    ['~-5', 4],
    ['!(!false)', 0],
  ])
})

test('parentheses override precedence', () => {
  check([
    ['(1 + 2) * 3', 9],
    ['2 * (3 + 4) * 5', 70],
    ['((((5))))', 5],
    ['-(2 + 3)', -5],
    ['~(1 | 2)', -4],
    ['!(1 < 2)', 0],
    ['(1 < 2) == (3 < 4)', 1],
    ['(1 < 2) != true', 0],
    ['true == (1 < 2)', 1],
    ['1 << (1 + 1) << 1', 8],
    ['10 - (4 - 3)', 9],
    ['100 / (10 / 5)', 50],
    ['1 << (2 << 3)', 65536],
    ['(6 & 3) == 2', 1],
    ['(1 | 2) ^ 3', 0],
    ['(true || false) && false', 0],
    ['false && (false || true)', 0],
    ['(2 + 3) * (4 - 1) / (1 + 2)', 5],
  ])
})

test('long expressions that mix every level', () => {
  check([
    ['1 + 2 * 3 << 1 & 15 ^ 1 | 16 == 31 && true || false', 1],
    ['-3 + 4 * 2 - 10 / 3 % 2 << 1 >> 1 & 7 | 8 ^ 2', 14],
    ['1 + 1 == 2 && 2 * 2 != 5 || 1 / 1 > 1', 1],
    ['1 | 2 ^ 4 & 8 << 1 + 1 * 2', 3],
    ['2 * 1 + 1 << 8 & 4 ^ 2 | 1', 3],
    ['false || true && 1 | 2 ^ 3 & 4 << 5 + 6 * 7 == 1', 0],
  ])
})

test('grouping the other way round is a type error where the types do not fit', () => {
  expectError('fn init() { let b = 6 & (3 == 2) }', 'E_TYPE')
  expectError('fn init() { let b = 1 | (2 == 3) }', 'E_TYPE')
  expectError('fn init() { let b = 1 < (2 && 3) }', 'E_TYPE')
  expectError('fn init() { let b = -(3 < 2) }', 'E_TYPE')
  expectError('fn init() { let b = (1 < 2) + 1 }', 'E_TYPE')
})

test('comparison operators do not chain', () => {
  for (const e of [
    '1 < 2 «<» 3',
    '1 == 1 «==» 1',
    '1 < 2 «==» true',
    'true == 1 «<» 2',
    '1 != 2 «!=» 3',
    '1 <= 2 «>=» 0',
    '1 > 0 «>» -1',
    '1 + 1 == 2 «==» true',
  ]) {
    expectErrorAt(`fn init() {\n  let b = ${e}\n}`, 'E_SYNTAX')
  }
  expectError('const B = 1 < 2 < 3', 'E_SYNTAX')
  expectError('var x = 1\nfn init() {\n  if 0 < x < 10 { }\n}', 'E_SYNTAX')
})

test('postfix operators bind tighter than unary operators', () => {
  assert.deepEqual(
    traces(`
      struct In { n: int }
      struct P { v: int, flag: bool, f: fix, inner: In, xs: int[2] }
      var a: int[3] = [5, 7, 9]
      var p: P
      var ps: P[2]
      fn sq(x: int) -> int { return x * x }
      fn yes() -> bool { return true }
      fn at(i: int) -> ref P { return &ps[i] }
      fn init() {
        p.v = 4
        p.flag = true
        p.f = 1.5
        p.inner.n = 6
        p.xs[1] = 8
        ps[1].v = 3
        trace(-a[1])
        trace(~a[0])
        trace(-sq(2))
        trace(!yes())
        trace(-p.v)
        trace(!p.flag)
        trace(-p.f)
        trace(-p.inner.n)
        trace(~p.xs[1])
        trace(-at(1).v)
        trace(-a[0] * 2)
        trace(-a[0] - a[1])
        trace(- -a[2])
        trace(-sq(a[1]) + 1)
        trace(a[1] - -a[2])
      }
    `),
    ['-7', '-6', '-4', '0', '-4', '0', '-1.5000', '-6', '-9', '-3', '-10', '-12', '9', '-48', '16']
  )
})

test('fix arithmetic uses the same precedence and associativity', () => {
  assert.deepEqual(
    initTraces(`
      trace(1.5 + 2.5 * 2)
      trace(-1.5 * 2 + 1)
      trace(1.0 - 0.5 - 0.25)
      trace(8.0 / 2 / 2)
      trace(bits(1.0 / 3 * 3))
      trace(7.5 % 2 * 2)
      trace(bits(-0.1 * 0.1))
      trace(bits(-(0.1 * 0.1)))
      trace(1.5 * 2 < 2.5 + 1)
      trace(2 + 0.5 == 5 / 2.0)
    `),
    // 1.0 / 3 = raw 21845, times 3 = raw 65535. MULF floors, so (-0.1) * 0.1 = raw -656
    // while -(0.1 * 0.1) = raw -655.
    ['6.5000', '-2.0000', '0.2500', '2.0000', '65535', '3.0000', '-656', '-655', '1', '1']
  )
  const [a, b] = initTraces(`
    let x = 0.1
    let y = 1.0
    trace(bits(-x * x))
    trace(bits(y / 3 * 3))
  `)
  assert.deepEqual([a, b], ['-656', '65535'])
})
