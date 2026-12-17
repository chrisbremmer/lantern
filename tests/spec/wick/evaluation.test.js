// Black-box tests for short-circuit evaluation, evaluation order and recursion
// (docs/spec/04-wick.md §5 "Evaluation order", 01-machine.md §2 "Calls").
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { traces, run } from '../../helpers.js'
import { FAULTS } from '../../../src/spec/isa.js'

const HELPERS = `
fn t(n: int) -> int {
  trace(n)
  return n
}
fn tf(n: int) -> fix {
  trace(n)
  return n
}
fn tb(n: int, v: bool) -> bool {
  trace(n)
  return v
}
`

/** Run statements in init() with the tracing helpers declared. */
const withHelpers = (body, decls = '') => traces(`${HELPERS}\n${decls}\nfn init() {\n${body}\n}\n`)

// ---------------------------------------------------------------------------
// Short-circuit

test('&& evaluates its right operand only when the left is true', () => {
  assert.deepEqual(
    withHelpers(`
      trace(tb(1, false) && tb(2, true))
      trace(tb(3, true) && tb(4, false))
      trace(tb(5, true) && tb(6, true))
      trace(tb(7, false) && tb(8, false))
    `),
    ['1', '0', '3', '4', '0', '5', '6', '1', '7', '0']
  )
})

test('|| evaluates its right operand only when the left is false', () => {
  assert.deepEqual(
    withHelpers(`
      trace(tb(1, true) || tb(2, true))
      trace(tb(3, false) || tb(4, true))
      trace(tb(5, false) || tb(6, false))
      trace(tb(7, true) || tb(8, false))
    `),
    ['1', '1', '3', '4', '1', '5', '6', '0', '7', '1']
  )
})

test('chains stop at the first operand that decides the result', () => {
  assert.deepEqual(
    withHelpers(`
      trace(tb(1, true) && tb(2, true) && tb(3, false) && tb(4, true))
      trace(tb(1, false) || tb(2, false) || tb(3, true) || tb(4, true))
      trace(tb(1, false) && tb(2, true) || tb(3, true))
      trace(tb(1, true) || tb(2, true) && tb(3, true))
      trace(tb(1, false) || tb(2, true) && tb(3, false))
      trace((tb(1, true) || tb(2, true)) && tb(3, false))
      trace(!tb(1, false) && tb(2, true))
      trace(tb(1, true) && (tb(2, false) || tb(3, true)) && tb(4, true))
      trace(tb(1, false) && tb(2, true) && tb(3, true) || tb(4, false) || tb(5, true))
    `),
    [
      '1', '2', '3', '0',
      '1', '2', '3', '1',
      '1', '3', '1',
      '1', '1',
      '1', '2', '3', '0',
      '1', '3', '0',
      '1', '2', '1',
      '1', '2', '3', '4', '1',
      '1', '4', '5', '1',
    ]
  )
})

test('short-circuit in if and while conditions, let and assignment', () => {
  assert.deepEqual(
    withHelpers(`
      if tb(1, false) && tb(2, true) { trace(100) } else { trace(200) }
      if tb(3, true) || tb(4, true) { trace(300) }
      let n = 0
      while n < 2 && tb(10 + n, true) { n += 1 }
      while tb(20, false) || n < 4 { n += 1 }
      trace(n)
      let a = tb(30, false) && tb(31, true)
      let b: bool = tb(32, true) || tb(33, true)
      a = b && tb(34, true)
      trace(a)
    `),
    ['1', '200', '3', '300', '10', '11', '20', '20', '20', '4', '30', '32', '34', '1']
  )
})

test('a short-circuited operand cannot fault', () => {
  const m = run(`
    var a: int[4]
    struct P { v: int }
    var ps: P[2]
    fn init() {
      let n = 0
      let i = 4
      if n != 0 && 10 / n > 1 { trace(1) } else { trace(2) }
      if n == 0 || 10 % n == 0 { trace(3) }
      if i < 4 && a[i] == 0 { trace(4) } else { trace(5) }
      if i >= 4 || a[i] == 0 { trace(6) }
      let ok = i < 2 && ps[i].v == 0
      trace(ok)
      let j = -1
      trace(j >= 0 && a[j] > 0 || j < 0)
    }
  `)
  assert.equal(m.fault, null)
  assert.deepEqual(m.traceLog, ['2', '3', '5', '6', '0', '1'])
})

test('logical results are exactly 1 or 0', () => {
  assert.deepEqual(
    withHelpers(`
      let yes = true
      let no = false
      trace(int(yes && yes) + int(yes || no) + int(no || yes) + int(no && yes) + int(no || no))
      trace(int(5 > 3 && 2 > 1) * 10)
      trace(int(!(yes && no)))
      let seven = 7
      trace(int(seven > 0) + int(seven != 0) + int(seven == 7))
    `),
    ['3', '10', '1', '3']
  )
})

test('& and | on ints, and comparisons, always evaluate both operands', () => {
  assert.deepEqual(
    withHelpers(`
      trace(t(0) & t(5))
      trace(t(7) | t(8))
      trace(t(1) == t(2))
      trace(t(3) < t(2))
      trace(tb(4, false) == tb(5, true))
      trace(tb(6, true) != tb(7, true))
    `),
    ['0', '5', '0', '7', '8', '15', '1', '2', '0', '3', '2', '0', '4', '5', '0', '6', '7', '0']
  )
})

// ---------------------------------------------------------------------------
// Evaluation order

test('binary operands are evaluated left to right at every precedence level', () => {
  assert.deepEqual(
    withHelpers(`
      trace(t(1) + t(2))
      trace(t(1) - t(2) * t(3))
      trace(t(4) * t(2) - t(3))
      trace(t(1) * (t(2) + t(3)))
      trace((t(1) + t(2)) * t(3))
      trace(t(1) < t(2))
      trace(t(2) == t(1))
      trace(t(1) << t(3))
      trace(t(1) & t(3) | t(4) ^ t(6))
      trace(t(9) / t(2) % t(3))
      trace(-t(1) + ~t(2))
      trace(t(1) + t(2) + t(3) + t(4))
      trace(t(1) - (t(2) - (t(3) - t(4))))
      trace(t(1) > 0 && t(2) > 0)
    `),
    [
      '1', '2', '3',
      '1', '2', '3', '-5',
      '4', '2', '3', '5',
      '1', '2', '3', '5',
      '1', '2', '3', '9',
      '1', '2', '1',
      '2', '1', '0',
      '1', '3', '8',
      '1', '3', '4', '6', '3',
      '9', '2', '3', '1',
      '1', '2', '-4',
      '1', '2', '3', '4', '10',
      '1', '2', '3', '4', '-2',
      '1', '2', '1',
    ]
  )
})

test('operands of mixed int and fix operations are still evaluated left to right', () => {
  assert.deepEqual(
    withHelpers(`
      trace(t(1) + tf(2))
      trace(tf(1) + t(2))
      trace(t(3) * tf(2))
      trace(tf(3) / t(2))
      trace(t(1) < tf(2))
      trace(tf(2) == t(2))
      trace(t(1) + t(2) * tf(3))
      trace(tf(7) % t(2))
    `),
    [
      '1', '2', '3.0000',
      '1', '2', '3.0000',
      '3', '2', '6.0000',
      '3', '2', '1.5000',
      '1', '2', '1',
      '2', '2', '1',
      '1', '2', '3', '7.0000',
      '7', '2', '1.0000',
    ]
  )
})

test('arguments are evaluated in order, for user functions and built-ins', () => {
  assert.deepEqual(
    withHelpers(
      `
      trace(three(t(1), t(2), t(3)))
      trace(two(two(t(1), t(2)), two(t(3), t(4))))
      trace(mixed(t(1), tf(2), t(3)))
      trace(max(t(8), t(9)))
      trace(min(tf(8), t(9)))
      trace(clamp(t(5), t(1), t(3)))
      trace(lerp(t(0), t(10), tf(1)))
      trace(atan2(t(1), t(0)))
      memset(0x9000 + t(1), t(2), t(3))
      trace(peek32(0x9001))
      poke(t(0x9010), t(77))
      trace(char_at("abc", t(1)) + len("xy") * t(0))
      `,
      `
      fn three(a: int, b: int, c: int) -> int { return a * 100 + b * 10 + c }
      fn two(a: int, b: int) -> int { return a * 10 + b }
      fn mixed(a: fix, b: fix, c: int) -> fix { return a + b + c }
      `
    ),
    [
      '1', '2', '3', '123',
      '1', '2', '3', '4', '154',
      '1', '2', '3', '6.0000',
      '8', '9', '9',
      '8', '9', '8.0000',
      '5', '1', '3', '3',
      '0', '10', '1', '10.0000',
      '1', '0', '0.2500',
      '1', '2', '3', String(0x020202),
      String(0x9010), '77',
      '1', '0', '98',
    ]
  )
})

test("a target's address is computed before the assigned value", () => {
  assert.deepEqual(
    withHelpers(
      `
      a[t(1)] = t(2)
      trace(a[1])
      a[t(3)] += t(4)
      trace(a[3])
      m[t(1)].xs[t(2)] = t(5)
      trace(m[1].xs[2])
      m[t(0)].xs[t(1)] -= t(6)
      trace(m[0].xs[1])
      at(t(1)).v = t(9)
      trace(m[1].v)
      at(t(0)).xs[t(2)] = t(8) + t(1)
      trace(m[0].xs[2])
      a[t(0)] = a[t(1)] + a[t(3)]
      trace(a[0])
      `,
      `
      struct M { v: int, xs: int[3] }
      var a: int[4]
      var m: M[2]
      fn at(i: int) -> ref M { return &m[i] }
      `
    ),
    [
      '1', '2', '2',
      '3', '4', '4',
      '1', '2', '5', '5',
      '0', '1', '6', '-6',
      '1', '9', '9',
      '0', '2', '8', '1', '9',
      '0', '1', '3', '6',
    ]
  )
})

test('a variable is read when its operand is reached, not later', () => {
  assert.deepEqual(
    traces(`
      var x = 0
      var i = 0
      var a: int[4]
      fn bump() -> int {
        x = 10
        return 5
      }
      fn drop() -> int {
        x = 1
        return 5
      }
      fn nx() -> int {
        i = 2
        return 7
      }
      fn two(p: int, q: int) -> int { return p * 100 + q }
      fn init() {
        x = 1
        trace(x + bump())
        x = 1
        trace(bump() + x)
        x = 1
        x += bump()
        trace(x)
        x = 1
        x = x + bump()
        trace(x)
        x = 1
        x = bump() + x
        trace(x)
        x = 1
        trace(two(x, bump()))
        x = 1
        trace(two(bump(), x))
        x = 7
        trace(x < drop())
        x = 7
        trace(drop() < x)
        x = 1
        trace(x * 2 + bump() * x)
        i = 0
        a[i] = nx()
        trace(a[0] * 10 + a[2])
        i = 1
        a[i] += nx()
        trace(a[1] * 10 + a[2])
        i = 3
        a[i] = i + nx() + i
        trace(a[3])
      }
    `),
    ['6', '15', '6', '6', '15', '105', '510', '0', '0', '52', '70', '70', '12']
  )
})

test('for bounds: a, then b, then the body', () => {
  assert.deepEqual(
    withHelpers(`
      for i in t(5)..t(7) { trace(i * 10) }
      for i in t(1) + t(2)..t(3) + t(2) { trace(i * 10) }
    `),
    ['5', '7', '50', '60', '1', '2', '3', '2', '30', '40']
  )
})

// ---------------------------------------------------------------------------
// Recursion

test('recursive functions', () => {
  assert.deepEqual(
    traces(`
      fn fact(n: int) -> int {
        if n <= 1 { return 1 }
        return n * fact(n - 1)
      }
      fn fib(n: int) -> int {
        if n < 2 { return n }
        return fib(n - 1) + fib(n - 2)
      }
      fn gcd(a: int, b: int) -> int {
        if b == 0 { return a }
        return gcd(b, a % b)
      }
      fn power(base: fix, n: int) -> fix {
        if n == 0 { return 1 }
        let half = power(base, n / 2)
        if n % 2 == 0 { return half * half }
        return half * half * base
      }
      fn ack(m: int, n: int) -> int {
        if m == 0 { return n + 1 }
        if n == 0 { return ack(m - 1, 1) }
        return ack(m - 1, ack(m, n - 1))
      }
      fn hanoi(n: int) -> int {
        if n == 0 { return 0 }
        return hanoi(n - 1) + 1 + hanoi(n - 1)
      }
      fn digits(n: int) {
        if n >= 10 { digits(n / 10) }
        trace(n % 10)
      }
      fn init() {
        trace(fact(10))
        trace(fact(13))
        trace(fib(15))
        trace(gcd(1071, 462))
        trace(power(1.5, 5))
        trace(power(2, 10))
        trace(ack(2, 3))
        trace(hanoi(8))
        digits(4096)
      }
    `),
    // fact(13) = 6227020800 wraps to 1932053504; 1.5^5 = 7.59375
    ['3628800', '1932053504', '610', '21', '7.5937', '1024.0000', '9', '255', '4', '0', '9', '6']
  )
})

test('mutual recursion between functions declared in either order', () => {
  assert.deepEqual(
    traces(`
      fn init() {
        trace(is_even(10))
        trace(is_even(7))
        trace(is_odd(7))
        trace(collatz(27, 0))
      }
      fn is_even(n: int) -> bool {
        if n == 0 { return true }
        return is_odd(n - 1)
      }
      fn is_odd(n: int) -> bool {
        if n == 0 { return false }
        return is_even(n - 1)
      }
      fn collatz(n: int, steps: int) -> int {
        if n == 1 { return steps }
        if n % 2 == 0 { return halve(n, steps) }
        return triple(n, steps)
      }
      fn halve(n: int, steps: int) -> int { return collatz(n / 2, steps + 1) }
      fn triple(n: int, steps: int) -> int { return collatz(3 * n + 1, steps + 1) }
    `),
    ['1', '0', '1', '111']
  )
})

test('locals and parameters survive a recursive call', () => {
  assert.deepEqual(
    traces(`
      var depth_seen = 0
      fn sum(n: int) -> int {
        let mine = n * 2
        let tag = n + 1000
        if n == 0 { return 0 }
        let rest = sum(n - 1)
        if tag != n + 1000 { trace(-1) }
        depth_seen += 1
        return mine + rest
      }
      fn walk(lo: int, hi: int) -> int {
        if hi - lo <= 1 { return lo }
        let mid = (lo + hi) / 2
        let left = walk(lo, mid)
        let right = walk(mid, hi)
        return left + right + mid * 0 + (hi - lo) * 0
      }
      fn init() {
        trace(sum(50))
        trace(depth_seen)
        trace(walk(0, 64))
      }
    `),
    // sum(50) = 2 * (1 + … + 50) = 2550; walk sums the leaves 0..63 = 2016
    ['2550', '50', '2016']
  )
})

test('recursion through refs walks a linked structure', () => {
  assert.deepEqual(
    traces(`
      struct Node { v: int, left: ref Node, right: ref Node, has_l: bool, has_r: bool }
      var nodes: Node[7]
      fn total(n: ref Node) -> int {
        let s = n.v
        if n.has_l { s += total(n.left) }
        if n.has_r { s += total(n.right) }
        return s
      }
      fn height(n: ref Node) -> int {
        let l = 0
        let r = 0
        if n.has_l { l = height(n.left) }
        if n.has_r { r = height(n.right) }
        return 1 + max(l, r)
      }
      fn init() {
        for i in 0..7 { nodes[i].v = i + 1 }
        for i in 0..3 {
          nodes[i].left = &nodes[2 * i + 1]
          nodes[i].right = &nodes[2 * i + 2]
          nodes[i].has_l = true
          nodes[i].has_r = true
        }
        nodes[6].has_l = true
        nodes[6].left = &nodes[6]
        nodes[6].has_l = false
        trace(total(&nodes[0]))
        trace(total(&nodes[1]))
        trace(height(&nodes[0]))
      }
    `),
    ['28', '11', '3']
  )
})

test('the call stack holds exactly 256 frames below the entry', () => {
  const src = (n) => `
    fn down(n: int) -> int {
      if n == 0 { return 0 }
      return 1 + down(n - 1)
    }
    fn init() { trace(down(${n})) }
  `
  // down(n) is n + 1 nested calls
  const ok = run(src(255))
  assert.equal(ok.fault, null)
  assert.deepEqual(ok.traceLog, ['255'])
  const over = run(src(256))
  assert.equal(over.state, 'fault')
  assert.equal(over.fault.code, FAULTS.CALL_OVERFLOW)
  assert.deepEqual(over.traceLog, [])
})

test('deep recursion with many locals overflows the data stack, not the call stack', () => {
  const locals = Array.from({ length: 30 }, (_, i) => `let v${i} = n + ${i}`).join('\n')
  const all = Array.from({ length: 30 }, (_, i) => `v${i}`).join(' + ')
  const src = (n) => `
    fn deep(n: int) -> int {
      ${locals}
      if n == 0 { return ${all} }
      return deep(n - 1) + (${all}) * 0
    }
    fn init() { trace(deep(${n})) }
  `
  const m = run(src(200))
  // 201 frames of at least 31 cells each need more than the 4096-cell stack
  assert.equal(m.state, 'fault')
  assert.equal(m.fault.code, FAULTS.STACK_OVERFLOW)
  const fits = run(src(50))
  assert.equal(fits.fault, null)
  assert.deepEqual(fits.traceLog, ['435'])
})
