// Golden conformance tests: the Wick language end to end (docs/spec/04-wick.md).
// Each test compiles a program, runs it on the machine and compares the trace log.
// Owned by the architect — do not edit. Report disagreements in notes/issues/.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initTraces, traces, run, initRun } from '../helpers.js'
import { FAULTS } from '../../src/spec/isa.js'

test('integer arithmetic', () => {
  assert.deepEqual(
    initTraces(`
      trace(1 + 2 * 3)
      trace((1 + 2) * 3)
      trace(7 / 2)
      trace(-7 / 2)
      trace(-7 % 3)
      trace(1 << 4)
      trace(-16 >> 2)
      trace(6 & 3)
      trace(6 | 3)
      trace(6 ^ 3)
      trace(~0)
      trace(0x10 + 0b101)
      trace('A')
      trace(1_000 * 2)
    `),
    ['7', '9', '3', '-3', '-1', '16', '-4', '2', '7', '5', '-1', '21', '65', '2000']
  )
})

test('integers wrap to 32 bits', () => {
  assert.deepEqual(
    initTraces(`
      trace(2147483647 + 1)
      trace(0xFFFFFFFF)
      trace(65536 * 65536)
    `),
    ['-2147483648', '-1', '0']
  )
})

test('operator precedence', () => {
  assert.deepEqual(
    initTraces(`
      trace(6 & 3 == 2)
      trace(1 + 2 << 1)
      trace(1 | 2 & 3)
      trace(2 + 3 * 4 - 1)
      trace(-2 * 3)
      trace(!(1 < 2) || 2 >= 2 && true)
      trace(10 - 4 - 3)
      trace(100 / 10 / 5)
    `),
    ['1', '6', '3', '13', '-6', '1', '3', '2']
  )
})

test('fixed-point arithmetic', () => {
  assert.deepEqual(
    initTraces(`
      trace(1.5 + 2)
      trace(1.5 * 2.5)
      trace(1.0 / 4)
      trace(7 / 2.0)
      trace(-1.5 * 2.5)
      trace(-7.5 / 2)
      trace(7.5 % 2)
      trace(100.0 * 100.0)
      trace(1.0 / 3.0 * 3.0)
      trace(0.1 + 0.2)
      trace(-0.5)
    `),
    [
      '3.5000', '3.7500', '0.2500', '3.5000', '-3.7500', '-3.7500', '1.5000',
      '10000.0000', '0.9999', '0.3000', '-0.5000',
    ]
  )
})

test('conversions between int and fix', () => {
  assert.deepEqual(
    initTraces(`
      trace(int(2.75))
      trace(int(-2.75))
      trace(fix(3))
      trace(bits(0.5))
      trace(from_bits(98304))
      trace(int(true))
      trace(int(7.5) / 2)
      trace(2.5 > 2)
      trace(1 < 1.5)
      trace(2 == 2.0)
    `),
    ['2', '-3', '3.0000', '32768', '1.5000', '1', '3', '1', '1', '1']
  )
})

test('math built-ins', () => {
  assert.deepEqual(
    initTraces(`
      trace(sin(0.25))
      trace(cos(0.5))
      trace(sin(0))
      trace(cos(0))
      trace(sqrt(16))
      trace(sqrt(2.25))
      trace(sqrt(-4))
      trace(abs(-3))
      trace(abs(-1.5))
      trace(min(3, 1.5))
      trace(max(3, 7))
      trace(clamp(15, 0, 10))
      trace(clamp(-0.5, 0, 1))
      trace(sgn(-2.5))
      trace(sgn(0))
      trace(floor(-1.5))
      trace(ceil(1.25))
      trace(round(2.5))
      trace(round(-2.5))
      trace(lerp(0, 10, 0.5))
      trace(atan2(1, 0))
      trace(atan2(0, -1))
    `),
    [
      '1.0000', '-1.0000', '0.0000', '1.0000', '4.0000', '1.5000', '0.0000', '3',
      '1.5000', '1.5000', '7', '10', '0.0000', '-1', '0', '-2', '2', '3', '-2',
      '5.0000', '0.2500', '0.5000',
    ]
  )
})

test('random numbers are deterministic', () => {
  assert.deepEqual(initTraces('srand(1)\ntrace(rnd(100))\ntrace(rnd(100))\ntrace(rnd(0))'), [
    '69',
    '89',
    '0',
  ])
  const a = traces('fn init() { for i in 0..8 { trace(rnd(1000)) } }', { seed: 12345 })
  const b = traces('fn init() { for i in 0..8 { trace(rnd(1000)) } }', { seed: 12345 })
  const c = traces('fn init() { for i in 0..8 { trace(rnd(1000)) } }', { seed: 54321 })
  assert.deepEqual(a, b)
  assert.notDeepEqual(a, c)
})

test('rndf is in [0, 1)', () => {
  const log = initTraces('for i in 0..50 { let r = rndf()\n if r < 0 || r >= 1 { trace(1) } }\ntrace(2)')
  assert.deepEqual(log, ['2'])
})

test('control flow', () => {
  assert.deepEqual(
    initTraces(`
      let s = 0
      for i in 0..5 { s += i }
      trace(s)
      for i in 10..0 step -3 { trace(i) }
      let n = 0
      while n < 3 { n += 1 }
      trace(n)
      loop {
        n += 1
        if n == 7 { break }
      }
      trace(n)
      for i in 0..6 {
        if i % 2 == 0 { continue }
        trace(i)
      }
      if n > 10 { trace(1) } else if n == 7 { trace(2) } else { trace(3) }
      for i in 0..10 step 4 { trace(i) }
      for i in 5..5 { trace(-1) }
    `),
    ['10', '10', '7', '4', '1', '3', '7', '1', '3', '5', '2', '0', '4', '8']
  )
})

test('nested loops: break and continue affect the innermost loop', () => {
  assert.deepEqual(
    initTraces(`
      for y in 0..3 {
        for x in 0..10 {
          if x == 2 { break }
          trace(y * 10 + x)
        }
      }
      let k = 0
      while k < 5 {
        k += 1
        if k == 3 { continue }
        trace(k)
      }
    `),
    ['0', '1', '10', '11', '20', '21', '1', '2', '4', '5']
  )
})

test('for evaluates its bounds once', () => {
  assert.deepEqual(
    traces(`
      var n = 3
      fn lim() -> int {
        trace(99)
        return n
      }
      fn init() {
        for i in 0..lim() { n += 1 }
        trace(n)
      }
    `),
    ['99', '6']
  )
})

test('functions, recursion and implicit int to fix conversion', () => {
  assert.deepEqual(
    traces(`
      fn fib(n: int) -> int {
        if n < 2 { return n }
        return fib(n - 1) + fib(n - 2)
      }
      fn half(x: fix) -> fix { return x / 2 }
      fn one() -> fix { return 1 }
      fn nothing() { return }
      fn zero() -> int { }
      fn down(n: int) -> int {
        if n == 0 { return 0 }
        return 1 + down(n - 1)
      }
      fn init() {
        trace(fib(10))
        trace(half(3))
        trace(one())
        nothing()
        trace(zero())
        trace(down(200))
      }
    `),
    ['55', '1.5000', '1.0000', '0', '200']
  )
})

test('functions can be called before they are declared', () => {
  assert.deepEqual(traces('fn init() { trace(later(4)) }\nfn later(x: int) -> int { return x * x }'), ['16'])
})

test('evaluation order is left to right', () => {
  assert.deepEqual(
    traces(`
      fn t(n: int) -> int {
        trace(n)
        return n
      }
      fn init() {
        let x = t(1) + t(2) * t(3)
        trace(x)
        trace(max(t(8), t(9)))
      }
    `),
    ['1', '2', '3', '7', '8', '9', '9']
  )
})

test('&& and || short-circuit', () => {
  assert.deepEqual(
    traces(`
      var calls = 0
      fn t() -> bool {
        calls += 1
        return true
      }
      fn init() {
        let a = false && t()
        let b = true || t()
        let c = true && t()
        trace(calls)
        trace(a)
        trace(b)
        trace(c)
      }
    `),
    ['1', '0', '1', '1']
  )
})

test('locals: scopes, shadowing, typed and zero-initialised lets', () => {
  assert.deepEqual(
    traces(`
      var g = 5
      fn init() {
        let x = 1
        if true {
          let x = 2
          trace(x)
        }
        trace(x)
        let g = 9
        trace(g)
        let f: fix = 3
        trace(f)
        let z: int
        trace(z)
        let b: bool
        trace(b)
      }
    `),
    ['2', '1', '9', '3.0000', '0', '0']
  )
})

test('compound assignment', () => {
  assert.deepEqual(
    initTraces(`
      let x = 1.0
      x += 1
      x *= 3
      trace(x)
      x /= 4
      trace(x)
      let i = 5
      i <<= 2
      trace(i)
      i %= 7
      trace(i)
      i -= 10
      trace(i)
      i |= 3
      trace(i)
      i &= 6
      trace(i)
      i ^= 15
      trace(i)
      i >>= 1
      trace(i)
    `),
    ['6.0000', '1.5000', '20', '6', '-4', '-1', '6', '9', '4']
  )
})

test('compound assignment computes the target address once', () => {
  assert.deepEqual(
    traces(`
      var a: int[4]
      var k = 0
      fn next() -> int {
        k += 1
        return k
      }
      fn init() {
        a[next()] += 5
        trace(k)
        trace(a[1])
      }
    `),
    ['1', '5']
  )
})

test('constants are folded at compile time', () => {
  assert.deepEqual(
    traces(`
      const W = 8 * 3
      const H = W / 2 + 1
      const S = 1.5 * 2
      const BIG = W > 20
      const MASK: int = 1 << 4 | 1
      var cells: int[W]
      fn init() {
        trace(H)
        trace(S)
        trace(BIG)
        trace(MASK)
        cells[W - 1] = 7
        trace(cells[23])
        trace(SCREEN_W * SCREEN_H)
        trace(BTN_START)
      }
    `),
    ['13', '3.0000', '1', '17', '7', '24576', '6']
  )
})

test('globals: initialisers, inference and arrays', () => {
  assert.deepEqual(
    traces(`
      var score = 5
      var speed = 1.5
      var on = true
      var title = "LANTERN"
      var total: int = 10
      var ratio: fix = 2
      var grid: byte[8] = [1, 2, 3]
      var xs: fix[3] = [1, 2.5]
      var names: str[3] = ["RED", "BLUE"]
      fn init() {
        trace(score)
        trace(speed)
        trace(on)
        trace(title)
        trace(ratio)
        trace(grid[2] + grid[7])
        trace(xs[0])
        trace(xs[1])
        trace(xs[2])
        trace(names[1])
        trace(len(names[2]))
        total += len(title)
        trace(total)
        trace(char_at(title, 1))
      }
    `),
    [
      '5', '1.5000', '1', 'LANTERN', '2.0000', '3', '1.0000', '2.5000', '0.0000',
      'BLUE', '0', '17', '65',
    ]
  )
})

test('byte storage truncates to 8 bits and reads back unsigned', () => {
  assert.deepEqual(
    traces(`
      var grid: byte[4] = [1]
      var b: byte = 200
      fn init() {
        grid[0] += 255
        trace(grid[0])
        grid[1] = 300
        trace(grid[1])
        grid[2] = -1
        trace(grid[2])
        b += 100
        trace(b)
      }
    `),
    ['0', '44', '255', '44']
  )
})

test('structs, arrays of structs and refs', () => {
  assert.deepEqual(
    traces(`
      const N = 4
      struct P { x: fix, y: fix, hp: int, alive: bool, tag: byte }
      var ps: P[N]
      fn hurt(p: ref P, d: int) {
        p.hp -= d
        if p.hp <= 0 { p.alive = false }
      }
      fn init() {
        for i in 0..N {
          ps[i].hp = i * 10
          ps[i].alive = true
          ps[i].x = i
        }
        hurt(&ps[1], 15)
        trace(ps[1].hp)
        trace(ps[1].alive)
        trace(ps[2].alive)
        trace(ps[3].x)
        let p = &ps[2]
        p.tag = 300
        trace(p.tag)
        p.y = p.x + 0.5
        trace(ps[2].y)
      }
    `),
    ['-5', '0', '1', '3.0000', '44', '2.5000']
  )
})

test('refs stored in structs, returned from functions and compared', () => {
  assert.deepEqual(
    traces(`
      struct Node {
        v: int
        next: ref Node
      }
      var nodes: Node[3]
      fn pick(i: int) -> ref Node { return &nodes[i] }
      fn init() {
        nodes[0].v = 1
        nodes[1].v = 2
        nodes[0].next = &nodes[1]
        trace(nodes[0].next.v)
        let a = &nodes[1]
        trace(a == nodes[0].next)
        trace(a != pick(2))
        trace(pick(1).v)
        pick(2).v = 30
        trace(nodes[2].v)
      }
    `),
    ['2', '1', '1', '2', '30']
  )
})

test('nested aggregates and packed layout', () => {
  const m = run(`
    struct Row { cells: byte[4], sum: int }
    var rows: Row[3]
    var after: int = 0x11223344
    var flag: byte = 7
    var f: fix = 1.5
    fn init() {
      rows[2].cells[3] = 9
      rows[2].sum = rows[2].cells[3] + 1
      trace(rows[2].sum)
      trace(peek(0x8000 + 2 * 8 + 3))
      trace(peek(0x8018))
      trace(peek(0x801C))
      trace(peek32(0x801D))
    }
  `)
  assert.equal(m.fault, null)
  assert.deepEqual(m.traceLog, ['10', '9', '68', '7', '98304'])
  assert.equal(m.ram[0x8000 + 2 * 8 + 3], 9)
})

test('strings', () => {
  assert.deepEqual(
    initTraces(`
      trace("hi")
      trace("a\\"b")
      trace(len("a\\nb"))
      trace(len(""))
      trace(char_at("AZ", 1))
      trace('\\n')
      let s = "same"
      let t = s
      trace(s == t)
    `),
    ['hi', 'a"b', '3', '0', '90', '10', '1']
  )
})

test('comments and newline handling', () => {
  assert.deepEqual(
    initTraces(`
      // a line comment
      let x = 1 +
        2
      trace(x) /* a block
      comment */
      let y = max(
        4,
        5
      )
      trace(y)
      if x == 3 { trace(1) }
      else { trace(2) }
      let z = 1; let w = 2; trace(z + w)
      let q =
        7
      trace(q)
    `),
    ['3', '5', '1', '3', '7']
  )
})

test('memory built-ins', () => {
  assert.deepEqual(
    initTraces(`
      poke(0x9000, 0x1FF)
      trace(peek(0x9000))
      poke32(0x9004, -2)
      trace(peek32(0x9004))
      trace(peek(0x9007))
      memset(0x9100, 7, 4)
      trace(peek32(0x9100))
      poke32(0x9200, 0x04030201)
      memcpy(0x9201, 0x9200, 4)
      trace(peek32(0x9201))
      trace(peek(0x9200))
    `),
    ['255', '-2', '255', '117901063', '67305985', '1']
  )
})

test('save slots live in the SAVE register block', () => {
  const m = initRun('save(3, 12345)\nsave(16, 1)\ntrace(load(3))\ntrace(load(16))\ntrace(load(0))')
  assert.deepEqual(m.traceLog, ['12345', '0', '0'])
  assert.equal(m.ram[0x7190 + 12], 12345 & 0xff)
  assert.equal(m.ram[0x7190 + 13], 12345 >> 8)
})

test('fault: array index out of bounds', () => {
  for (const idx of ['4', '-1']) {
    const m = run(`var a: int[4]\nfn init() {\n let i = ${idx}\n a[i] = 1\n}`)
    assert.equal(m.state, 'fault')
    assert.equal(m.fault.code, FAULTS.BOUNDS)
  }
})

test('fault: division by zero at run time', () => {
  const m = initRun('let z = 0\ntrace(1 / z)')
  assert.equal(m.state, 'fault')
  assert.equal(m.fault.code, FAULTS.DIV_ZERO)
  const f = initRun('let z = 0.0\ntrace(1.0 / z)')
  assert.equal(f.fault.code, FAULTS.DIV_ZERO)
})

test('fault: runaway recursion', () => {
  const m = run(`
    fn down(n: int) -> int {
      if n == 0 { return 0 }
      return 1 + down(n - 1)
    }
    fn init() { trace(down(300)) }
  `)
  assert.equal(m.state, 'fault')
  assert.equal(m.fault.code, FAULTS.CALL_OVERFLOW)
})

test('the compile result has the documented shape', async () => {
  const { compile } = await import('../../src/wick/compile.js')
  const r = compile('var g = 1\nfn init() { g += 1 }\nfn draw() { clear(g) }\n')
  assert.equal(r.ok, true)
  assert.ok(r.code instanceof Uint8Array)
  assert.ok(r.data instanceof Uint8Array)
  assert.equal(typeof r.entries.init, 'number')
  assert.equal(r.entries.update, 0xffff)
  assert.notEqual(r.entries.draw, 0xffff)
  assert.ok(Array.isArray(r.debug.lines) && r.debug.lines.length >= 2)
  assert.deepEqual(
    r.debug.functions.map((f) => f.name).sort(),
    ['draw', 'init']
  )
  const g = r.debug.globals.find((x) => x.name === 'g')
  assert.equal(g.addr, 0x8000)
  assert.equal(g.size, 4)
})
