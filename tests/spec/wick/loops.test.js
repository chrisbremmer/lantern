// Black-box tests for the for loop (docs/spec/04-wick.md §4):
//   for i in a..b { }            i = a, a+1, … while i < b
//   for i in a..b step k { }     k a non-zero constant int; for k < 0 runs while i > b
// a and then b are evaluated once before the loop; i is a new int local scoped to the
// loop; continue goes to the increment.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initTraces, traces, run } from '../../helpers.js'
import { expectError, expectErrorLine, expectOk } from './_util.js'

/** What the spec says a loop visits. */
function visits(a, b, k = 1) {
  const out = []
  if (k > 0) for (let i = a; i < b; i += k) out.push(String(i))
  else for (let i = a; i > b; i += k) out.push(String(i))
  return out
}

test('ranges with every sign of bound and step', () => {
  const cases = [
    [0, 5, 1], [0, 0, 1], [5, 5, 1], [5, 0, 1], [3, 4, 1], [-3, 2, 1], [-5, -2, 1], [-2, -5, 1],
    [0, 10, 3], [0, 9, 3], [0, 1, 10], [1, 20, 7], [-10, 10, 5], [0, 3, 100], [7, 8, 2],
    [10, 0, -3], [5, 0, -1], [3, 3, -1], [0, 5, -1], [0, -5, -1], [0, -6, -2], [9, 0, -4],
    [-1, -10, -3], [2, -2, -1], [1, 0, -5], [100, 90, -10], [0, 1, -1],
  ]
  for (const [a, b, k] of cases) {
    const want = [...visits(a, b, k), 'end']
    const step = k === 1 ? '' : ` step ${k}`
    // literal bounds
    assert.deepEqual(initTraces(`for i in ${a}..${b}${step} { trace(i) }\ntrace("end")`), want, `${a}..${b}${step}`)
    // bounds from variables
    assert.deepEqual(
      initTraces(`let a = ${a}\nlet b = ${b}\nfor i in a..b${step} { trace(i) }\ntrace("end")`),
      want,
      `variables ${a}..${b}${step}`
    )
  }
  // an explicit step of 1 is the same as none
  assert.deepEqual(initTraces('for i in 2..5 step 1 { trace(i) }'), visits(2, 5))
})

test('the step may be any constant int expression', () => {
  assert.deepEqual(
    traces(`
      const STEP = 4
      const BACK = -STEP
      fn init() {
        for i in 0..10 step STEP { trace(i) }
        for i in 10..0 step BACK { trace(i) }
        for i in 0..10 step STEP + 1 { trace(i) }
        for i in 10..0 step -(1 + 2) { trace(i) }
        for i in 0..6 step 1 << 1 { trace(i) }
        for i in 0..3 step 0x2 { trace(i) }
        for i in 6..0 step -STEP / 2 { trace(i) }
      }
    `),
    [
      ...visits(0, 10, 4), ...visits(10, 0, -4), ...visits(0, 10, 5), ...visits(10, 0, -3),
      ...visits(0, 6, 2), ...visits(0, 3, 2), ...visits(6, 0, -2),
    ]
  )
})

test('a step that is not a non-zero constant int is E_CONST', () => {
  expectErrorLine('fn init() {\n  for i in 0..4 step 0 { }\n}', 'E_CONST', 2)
  expectErrorLine('fn init() {\n  let n = 2\n  for i in 0..4 step n { }\n}', 'E_CONST', 3)
  expectErrorLine('var n = 2\nfn init() {\n  for i in 0..4 step n { }\n}', 'E_CONST', 3)
  expectErrorLine('fn two() -> int { return 2 }\nfn init() {\n  for i in 0..4 step two() { }\n}', 'E_CONST', 3)
  expectErrorLine('fn init() {\n  for i in 0..4 step 2 - 2 { }\n}', 'E_CONST', 2)
  expectErrorLine('fn init() {\n  for i in 0..4 step 1.5 { }\n}', 'E_CONST', 2)
  expectErrorLine('fn init() {\n  for i in 0..4 step abs(-1) { }\n}', 'E_CONST', 2)
  expectErrorLine('fn init() {\n  for i in 0..4 { for j in 0..4 step i { } }\n}', 'E_CONST', 2)
})

test('the bounds are evaluated once, a before b, before the first iteration', () => {
  assert.deepEqual(
    traces(`
      var n = 3
      var lo = 0
      fn t(v: int) -> int {
        trace(v + 100)
        return v
      }
      fn init() {
        for i in t(1)..t(4) { trace(i) }
        for i in t(9)..t(6) step -2 { trace(i) }
        for i in t(5)..t(5) { trace(-1) }
        // changing what the bounds were computed from does not change the loop
        let count = 0
        for i in lo..n {
          n += 5
          lo -= 5
          count += 1
        }
        trace(count)
        trace(n)
        trace(lo)
        let hi = 4
        for i in 0..hi {
          hi = 0
          trace(i)
        }
      }
    `),
    ['101', '104', '1', '2', '3', '109', '106', '9', '7', '105', '105', '3', '18', '-15', '0', '1', '2', '3']
  )
})

test('the loop variable is an ordinary int local: it can be read, assigned and captured by value', () => {
  assert.deepEqual(
    initTraces(`
      for i in 0..10 {
        trace(i)
        i += 2
      }
      trace(-1)
      for i in 0..6 {
        if i == 1 { i = 4 }
        trace(i)
      }
      trace(-1)
      for i in 10..0 step -1 {
        trace(i)
        i -= 3
      }
      trace(-1)
      for i in 0..3 {
        i = 100
      }
      trace(-2)
      for i in 0..4 {
        let f: fix = i
        let sh = i << 1
        trace(f / 2 + sh)
      }
    `),
    [
      '0', '3', '6', '9', '-1',
      '0', '4', '5', '-1',
      '10', '6', '2', '-1',
      '-2',
      '0.0000', '2.5000', '5.0000', '7.5000',
    ]
  )
})

test('continue goes to the increment', () => {
  assert.deepEqual(
    initTraces(`
      for i in 0..6 {
        if i % 2 == 0 { continue }
        trace(i)
      }
      for i in 0..12 step 3 {
        if i == 3 || i == 6 { continue }
        trace(i)
      }
      for i in 5..0 step -1 {
        if i > 2 { continue }
        trace(i)
      }
      for i in 0..3 { continue }
      let n = 0
      for i in 0..100 {
        n += 1
        continue
      }
      trace(n)
      for i in 0..3 {
        for j in 0..3 {
          if j != i { continue }
          trace(i * 10 + j)
        }
        if i == 1 { continue }
        trace(i)
      }
    `),
    ['1', '3', '5', '0', '9', '2', '1', '100', '0', '0', '11', '22', '2']
  )
})

test('break leaves the loop at once', () => {
  assert.deepEqual(
    initTraces(`
      for i in 0..10 {
        if i == 3 { break }
        trace(i)
      }
      for i in 10..0 step -2 {
        trace(i)
        if i <= 6 { break }
      }
      for i in 0..10 { break }
      let found = -1
      for i in 0..50 {
        if i * i > 200 {
          found = i
          break
        }
      }
      trace(found)
    `),
    ['0', '1', '2', '10', '8', '6', '15']
  )
})

test('nested loops, triangular ranges and loops inside functions', () => {
  assert.deepEqual(
    traces(`
      var grid: int[12]
      fn tri(n: int) -> int {
        let s = 0
        for i in 0..n {
          for j in 0..i + 1 { s += 1 }
        }
        return s
      }
      fn sum_to(n: int) -> int {
        let s = 0
        for i in 1..n + 1 { s += i }
        return s
      }
      fn init() {
        for y in 0..3 {
          for x in 0..4 { grid[y * 4 + x] = y * 10 + x }
        }
        trace(grid[0] + grid[5] + grid[11])
        trace(tri(5))
        trace(sum_to(100))
        let total = 0
        for a in 0..4 {
          for b in a..4 {
            for c in b..4 { total += 1 }
          }
        }
        trace(total)
        for i in 0..3 { trace(sum_to(i)) }
        for i in sum_to(2)..sum_to(3) { trace(i) }
      }
    `),
    ['34', '15', '5050', '20', '0', '1', '3', '3', '4', '5']
  )
})

test('the loop variable does not leak into, or get disturbed by, calls made in the body', () => {
  assert.deepEqual(
    traces(`
      fn inner() -> int {
        let s = 0
        for i in 0..4 { s += i }
        return s
      }
      fn init() {
        for i in 0..3 {
          let before = i
          let got = inner()
          trace(i * 100 + got + before)
        }
      }
    `),
    ['6', '107', '208']
  )
})

test('for bounds must be ints and the header must be well formed', () => {
  expectError('fn init() { for i in 0..1.5 { } }', 'E_TYPE')
  expectError('fn init() { for i in 0.5..3 { } }', 'E_TYPE')
  expectError('fn init() { for i in false..true { } }', 'E_TYPE')
  expectError('fn init() { for i in 0.."3" { } }', 'E_TYPE')
  expectError('fn init() { let f = 2.0\n for i in 0..f { } }', 'E_TYPE')
  expectError('fn init() { for i in 0..3 { let b: bool = i } }', 'E_TYPE')
  expectError('fn init() { for i in 0..3 { let s: str = i } }', 'E_TYPE')
  expectError('fn init() { for in 0..3 { } }', 'E_SYNTAX')
  expectError('fn init() { for i 0..3 { } }', 'E_SYNTAX')
  expectError('fn init() { for i in 0 { } }', 'E_SYNTAX')
  expectError('fn init() { for i in 0.. { } }', 'E_SYNTAX')
  expectError('fn init() { for i in ..3 { } }', 'E_SYNTAX')
  expectError('fn init() { for i in 0..3 step { } }', 'E_SYNTAX')
  expectError('fn init() { for i in 0..3 trace(i) }', 'E_SYNTAX')
  expectError('fn init() { for i: int in 0..3 { } }', 'E_SYNTAX')
  expectError('fn init() { for (i in 0..3) { } }', 'E_SYNTAX')
  expectError('fn init() { for i in 0...3 { } }', 'E_SYNTAX')
  expectOk('fn init() { for i in (0)..(3) { } }')
})

test('a loop whose only effect is to use up cycles is not removed', () => {
  const m = run('fn init() {\n  for i in 0..100000 { }\n  trace(1)\n}', { ticks: 8 })
  assert.equal(m.fault, null)
  assert.deepEqual(m.traceLog, ['1'])
  assert.ok(m.cpu.cycles >= 100000, `an empty loop of 100000 iterations ran only ${m.cpu.cycles} cycles`)
  const w = run('fn init() {\n  let n = 0\n  while n < 50000 { n += 1 }\n  loop { n -= 1\n if n == 0 { break } }\n}', { ticks: 8 })
  assert.ok(w.cpu.cycles >= 100000)
})

test('a long loop is suspended at the end of a tick and resumes on the next', () => {
  const src = 'var n = 0\nfn init() {\n  for i in 0..300000 { n += 1 }\n  trace(n)\n}'
  const one = run(src, { ticks: 1 })
  assert.equal(one.fault, null)
  assert.deepEqual(one.traceLog, [], 'cannot finish within one 500,000-cycle tick')
  const many = run(src, { ticks: 30 })
  assert.equal(many.fault, null)
  assert.deepEqual(many.traceLog, ['300000'])
})
