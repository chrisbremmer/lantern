// Black-box tests for function declarations, calls and the three entries
// (docs/spec/04-wick.md §3, §5, §7; 01-machine.md §3; 07-interfaces.md §5).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { traces, run } from '../../helpers.js'
import { NO_ENTRY } from '../../../src/spec/isa.js'
import { compile, Machine, errorsOf, expectError, expectErrorLine, expectOk } from './_util.js'

// ---------------------------------------------------------------------------
// Entries

test('init runs once, then update and draw run once per frame, in that order', () => {
  const src = 'fn init() { trace("i") }\nfn update() { trace("u") }\nfn draw() { trace("d") }\n'
  assert.deepEqual(traces(src, { ticks: 1 }), ['i', 'u', 'd'])
  assert.deepEqual(traces(src, { ticks: 3 }), ['i', 'u', 'd', 'u', 'd', 'u', 'd'])
  // the order of declaration does not matter
  const shuffled = 'fn draw() { trace("d") }\nfn helper() { }\nfn update() { trace("u") }\nfn init() { trace("i") }\n'
  assert.deepEqual(traces(shuffled, { ticks: 2 }), ['i', 'u', 'd', 'u', 'd'])
})

test('every entry is optional', () => {
  assert.deepEqual(traces('fn init() { trace("i") }', { ticks: 3 }), ['i'])
  assert.deepEqual(traces('fn update() { trace("u") }', { ticks: 3 }), ['u', 'u', 'u'])
  assert.deepEqual(traces('fn draw() { trace("d") }', { ticks: 2 }), ['d', 'd'])
  assert.deepEqual(traces('fn init() { trace("i") }\nfn draw() { trace("d") }', { ticks: 2 }), ['i', 'd', 'd'])
  assert.deepEqual(traces('fn update() { trace("u") }\nfn draw() { trace("d") }', { ticks: 2 }), ['u', 'd', 'u', 'd'])
  // none at all: nothing to run, nothing goes wrong
  for (const src of ['', 'var g = 1\n', 'fn helper() -> int { return 1 }\n', '// just a comment\n', 'const K = 1\nstruct P { v: int }\nvar p: P\n']) {
    const r = expectOk(src)
    assert.deepEqual(r.entries, { init: NO_ENTRY, update: NO_ENTRY, draw: NO_ENTRY }, JSON.stringify(src))
    const m = new Machine()
    m.load({ code: r.code, data: r.data, entries: r.entries })
    for (let i = 0; i < 3; i++) m.tick(0, 0)
    assert.equal(m.fault, null)
    assert.equal(m.state, 'running')
    assert.deepEqual(m.traceLog, [])
  }
})

test('the entries of the compile result are the addresses of the entry functions', () => {
  const r = expectOk(`
    fn helper() -> int { return 1 }
    fn draw() { trace(helper()) }
    fn other() { }
    fn init() { other() }
  `)
  assert.equal(r.entries.update, NO_ENTRY)
  const addr = (name) => r.debug.functions.find((f) => f.name === name).addr
  assert.equal(r.entries.init, addr('init'))
  assert.equal(r.entries.draw, addr('draw'))
  assert.notEqual(r.entries.init, r.entries.draw)
  assert.ok(r.entries.init < r.code.length && r.entries.draw < r.code.length)
  assert.deepEqual(Object.keys(r.entries).sort(), ['draw', 'init', 'update'])
})

test('entries with parameters or a result are E_ENTRY', () => {
  const bad = [
    'fn init(a: int) { }',
    'fn init() -> int { return 0 }',
    'fn init(a: int) -> int { return a }',
    'fn update(dt: fix) { }',
    'fn update() -> bool { return true }',
    'fn update(a: int, b: int) { }',
    'fn draw(a: int, b: int) { }',
    'fn draw() -> fix { return 0 }',
    'fn draw() -> str { return "x" }',
  ]
  for (const decl of bad) {
    expectErrorLine(`var g = 1\n${decl}\nfn other() { }\n`, 'E_ENTRY', 2)
  }
})

test('only the exact names init, update and draw are entries', () => {
  const r = expectOk(`
    fn Init(x: int) -> int { return x }
    fn init2(x: int) -> int { return x }
    fn updates(x: int) -> int { return x }
    fn _draw(x: int) -> int { return x }
    fn UPDATE() -> int { return 1 }
    fn drawing() { trace(99) }
  `)
  assert.deepEqual(r.entries, { init: NO_ENTRY, update: NO_ENTRY, draw: NO_ENTRY })
})

test('entries are ordinary functions too: they can be called', () => {
  assert.deepEqual(
    traces(
      `
      var n = 0
      fn update() { n += 1 }
      fn init() {
        update()
        update()
        trace(n)
      }
      fn draw() { trace(n) }
    `,
      { ticks: 2 }
    ),
    ['2', '3', '4']
  )
})

test('an entry may return early; frame() counts presented frames', () => {
  assert.deepEqual(
    traces(
      `
      fn init() { trace(frame()) }
      fn update() {
        if frame() < 2 { return }
        trace(frame())
      }
      fn draw() {
        if frame() == 1 { trace(100 + frame()) }
      }
    `,
      { ticks: 4 }
    ),
    ['0', '101', '2', '3']
  )
})

test('entry names are free in the value namespace', () => {
  assert.deepEqual(
    traces(
      `
      var init = 5
      var update: fix = 0.5
      fn init() {
        let draw = 3
        trace(init + draw)
        trace(update)
      }
      fn update() { init += 1 }
      fn draw() { trace(init) }
    `,
      { ticks: 2 }
    ),
    ['8', '0.5000', '6', '7']
  )
})

test('each entry starts with a clean stack however the last one ended', () => {
  const m = run(
    `
    var frames = 0
    fn deep(n: int) -> int {
      let a = n
      let b = n * 2
      if n == 0 { return 0 }
      return a + b + deep(n - 1)
    }
    fn update() {
      let x = deep(100)
      frames += 1
      if frames == 400 { trace(x) }
    }
    fn draw() {
      for i in 0..10 {
        let y = i
        if i == 5 { return }
      }
    }
  `,
    { ticks: 400 }
  )
  assert.equal(m.fault, null)
  // deep(100) = 3 * (1 + … + 100)
  assert.deepEqual(m.traceLog, ['15150'])
})

// ---------------------------------------------------------------------------
// Declarations and calls

test('functions with every parameter and result type', () => {
  assert.deepEqual(
    traces(`
      struct P { v: int }
      var p: P
      fn none() { trace("none") }
      fn i1(a: int) -> int { return a + 1 }
      fn f1(a: fix) -> fix { return a + 1 }
      fn b1(a: bool) -> bool { return !a }
      fn s1(a: str) -> str {
        if len(a) == 0 { return "empty" }
        return a
      }
      fn r1(a: ref P) -> ref P {
        a.v += 1
        return a
      }
      fn many(a: int, b: fix, c: bool, d: str, e: ref P) -> int {
        if c { return a + int(b) + len(d) + e.v }
        return -1
      }
      fn eight(a: int, b: int, c: int, d: int, e: int, f: int, g: int, h: int) -> int {
        return ((((((a * 10 + b) * 10 + c) * 10 + d) * 10 + e) * 10 + f) * 10 + g) * 10 + h
      }
      fn init() {
        none()
        trace(i1(41))
        trace(f1(0.5))
        trace(b1(false))
        trace(s1(""))
        trace(s1("word"))
        trace(r1(r1(&p)).v)
        trace(many(1, 2.9, true, "four", &p))
        trace(many(1, 2.9, false, "four", &p))
        trace(eight(1, 2, 3, 4, 5, 6, 7, 8))
        trace(i1(i1(i1(0))) + i1(10) * i1(1))
      }
    `),
    ['none', '42', '1.5000', '1', 'empty', 'word', '2', '9', '-1', '12345678', '25']
  )
})

test('calling a user function with the wrong number of arguments is E_ARGS', () => {
  const pre = 'fn zero() -> int { return 0 }\nfn one(a: int) -> int { return a }\nfn two(a: int, b: fix) { }\nfn init() {\n'
  for (const call of ['zero(1)', 'one()', 'one(1, 2)', 'two()', 'two(1)', 'two(1, 2, 3)', 'zero(1, 2, 3)']) {
    expectErrorLine(`${pre}  ${call}\n}`, 'E_ARGS', 5)
    expectErrorLine(`${pre}  let keep = 1\n  ${call}\n}`, 'E_ARGS', 6)
  }
  expectErrorLine(`${pre}  let x = 1 + one(1, 2)\n}`, 'E_ARGS', 5)
  expectErrorLine(`${pre}  let x = one(one())\n}`, 'E_ARGS', 5)
  expectOk(`${pre}  zero()\n  one(1)\n  two(1, 2)\n}`)
})

test('function declaration syntax', () => {
  for (const bad of [
    'fn f { }',
    'fn f() -> { }',
    'fn f(a) { }',
    'fn f(a int) { }',
    'fn (a: int) { }',
    'fn f() -> int',
    'fn f()',
    'fn f() int { }',
    'fn 1f() { }',
    'fn f(a: int b: int) { }',
    'fn f(a: int; b: int) { }',
    'fn f(: int) { }',
    'fn f() => int { }',
    'fn f() { ',
    'fn f() }',
    'fn f(a: int = 1) { }',
    'fn f.g() { }',
    'f() { }',
    'function f() { }',
  ]) {
    expectError(bad, 'E_SYNTAX')
  }
})

test('call syntax', () => {
  const pre = 'fn two(a: int, b: int) -> int { return a + b }\nfn init() {\n'
  for (const bad of ['two(1 2)', 'two(, 1)', 'two(1,, 2)', 'two(1; 2)', 'two(a: 1, b: 2)']) {
    expectErrorLine(`${pre}  let x = ${bad}\n}`, 'E_SYNTAX', 3)
  }
  expectError(`${pre}  let x = two(1, 2\n}`, 'E_SYNTAX')
  // without parentheses the name is first of all not a variable; the stray arguments
  // are a syntax error further along the same line
  const errors = errorsOf(`${pre}  let x = two 1, 2\n}`)
  assert.ok(errors.some((e) => e.code === 'E_SYNTAX' && e.line === 3), JSON.stringify(errors))
  assert.deepEqual(traces(`${pre}  trace(two(1, 2))\n  trace(two (3, 4))\n  trace(two( 5 ,6 ))\n}`), ['3', '7', '11'])
})

test('a program of many small functions', () => {
  const n = 200
  const fns = []
  for (let i = 0; i < n; i++) {
    fns.push(`fn f${i}(x: int) -> int { return ${i === n - 1 ? 'x' : `f${i + 1}(x + 1)`} }`)
  }
  assert.deepEqual(traces(`${fns.join('\n')}\nfn init() { trace(f0(0))\n trace(f100(5)) }`), ['199', '104'])
  const r = compile(fns.join('\n'))
  assert.equal(r.ok, true)
  assert.equal(r.debug.functions.length, n)
})

test('every function returns exactly one cell and the caller drops unused ones', () => {
  // if a call left a cell behind (or took one too many) the loop would fault or drift
  const m = run(
    `
    var hits = 0
    fn v() { hits += 1 }
    fn r() -> int {
      hits += 1
      return hits
    }
    fn early(n: int) {
      if n % 2 == 0 { return }
      hits += 1
    }
    fn init() {
      let guard = 4242
      for i in 0..3000 {
        v()
        r()
        early(i)
        let keep = r()
        if keep != hits { trace(-1) }
      }
      trace(hits)
      trace(guard)
    }
  `,
    { ticks: 4 }
  )
  assert.equal(m.fault, null)
  assert.deepEqual(m.traceLog, ['10500', '4242'])
})
