// Black-box tests for the three namespaces, every shadowing rule and block scoping
// (docs/spec/04-wick.md §3 "Names", §4).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { traces, initTraces } from '../../helpers.js'
import { SYSCALLS, INTRINSICS, BUILTIN_CONSTS } from '../../../src/spec/isa.js'
import { expectError, expectErrorAt, expectErrorIn, expectOk } from './_util.js'

/** Every name a program can call: surface names of syscalls plus the intrinsics. */
const BUILTIN_FUNCTIONS = [...new Set(SYSCALLS.map((s) => s.surface ?? s.name))]
const INTRINSIC_NAMES = INTRINSICS.map((i) => i.name).filter((n) => n !== 'int' && n !== 'fix')

// ---------------------------------------------------------------------------
// Three separate namespaces

test('a value, a function and a type may share one name', () => {
  assert.deepEqual(
    traces(`
      struct thing { v: int }
      var thing: thing
      fn thing() -> int { return thing.v * 2 }
      fn init() {
        thing.v = 21
        trace(thing())
        let r: ref thing = &thing
        trace(r.v)
      }
    `),
    ['42', '21']
  )
})

test('locals and globals may be named like built-in functions', () => {
  assert.deepEqual(
    traces(`
      var sin = 5
      var print: fix = 1.5
      var line = 3
      fn init() {
        trace(sin + 1)
        trace(sin(0.25))
        trace(print * 2)
        let abs = abs(-3)
        trace(abs)
        trace(abs(abs - 10))
        let len = len("abc")
        let max = max(len, line)
        let trace = 7
        let min: int = min(trace, max)
        let rnd = "word"
        let peek = peek(0x8000)
        sin = min + len(rnd) + peek
        trace(sin)
      }
    `),
    ['6', '1.0000', '3.0000', '3', '7', '12']
  )
})

test('locals and globals may be named like user functions and structs', () => {
  assert.deepEqual(
    traces(`
      struct Point { x: int }
      var Point = 4
      var helper = 10
      fn helper() -> int { return 1 }
      fn twice(twice: int) -> int { return twice * 2 }
      fn init() {
        trace(helper + helper())
        let twice = twice(Point)
        trace(twice)
        trace(twice(twice))
      }
    `),
    ['11', '8', '16']
  )
})

test('every built-in function name is taken in the function namespace', () => {
  for (const name of [...BUILTIN_FUNCTIONS, ...INTRINSIC_NAMES]) {
    expectError(`fn ${name}() { }`, 'E_REDEFINED')
    expectError(`fn ${name}(a: int) -> int { return a }`, 'E_REDEFINED')
  }
})

test('the built-in function clash is reported at the function name', () => {
  expectErrorAt('fn init() { }\nfn «sin»() { }', 'E_REDEFINED')
  expectErrorAt('fn init() { }\nfn «trace»(v: int) { }', 'E_REDEFINED')
})

test('every built-in function name is free in the value and type namespaces', () => {
  for (const name of [...BUILTIN_FUNCTIONS, ...INTRINSIC_NAMES]) {
    expectOk(`var ${name} = 1\nfn f(a: int) -> int {\n  return a + ${name}\n}`)
    expectOk(`fn f(${name}: int) -> int {\n  let x = ${name} + 1\n  return x\n}`)
    expectOk(`fn f() -> int {\n  let ${name} = 2\n  return ${name}\n}`)
    expectOk(`const ${name} = 3\nvar a: int[${name}]`)
    expectOk(`struct ${name} { v: int }\nvar x: ${name}\nfn f() -> ref ${name} { return &x }`)
    expectOk(`struct S { ${name}: int }\nvar s: S\nfn f() { s.${name} = 1 }`)
  }
})

test('the overloaded syscalls are callable only by their surface name', () => {
  for (const s of SYSCALLS.filter((x) => x.surface)) {
    const args = s.params.map((p) => (p.kind === 'str' ? '"s"' : '1')).join(', ')
    expectError(`fn init() {\n  ${s.name}(${args})\n}`, 'E_UNDEFINED')
  }
})

test('functions live only in the function namespace', () => {
  expectErrorAt('fn helper() -> int { return 1 }\nfn init() {\n  let x = «helper»\n}', 'E_UNDEFINED')
  expectErrorAt('fn init() {\n  let x = «sin»\n}', 'E_UNDEFINED')
  expectErrorAt('fn init() {\n  let x = «init»\n}', 'E_UNDEFINED')
  expectErrorAt('var v = 1\nfn init() {\n  «v»()\n}', 'E_UNDEFINED')
  expectErrorAt('fn init() {\n  let f = 1\n  let y = «f»(2)\n}', 'E_UNDEFINED')
  expectErrorAt('const K = 1\nfn init() {\n  let y = «K»()\n}', 'E_UNDEFINED')
  expectErrorAt('struct P { v: int }\nfn init() {\n  let y = «P»()\n}', 'E_UNDEFINED')
})

test('types live only in the type namespace', () => {
  expectErrorAt('struct P { v: int }\nfn init() {\n  let x = «P»\n}', 'E_UNDEFINED')
  expectErrorAt('var v = 1\nvar w: «v»', 'E_UNDEFINED')
  expectErrorAt('fn f() { }\nvar w: «f»', 'E_UNDEFINED')
  expectErrorAt('var w: «sin»', 'E_UNDEFINED')
  // the offending token of an unknown ref type is the name or the `ref` in front of it
  expectErrorIn('fn init() {\n  let x: «ref Missing»\n}', 'E_UNDEFINED')
  expectErrorIn('fn f(p: «ref Missing») { }', 'E_UNDEFINED')
  expectErrorAt('fn f() -> «Missing» { }', 'E_UNDEFINED')
})

// ---------------------------------------------------------------------------
// E_REDEFINED

test('a name may be declared only once per namespace at top level', () => {
  expectErrorAt('var a = 1\nvar «a» = 2', 'E_REDEFINED')
  expectErrorAt('const A = 1\nconst «A» = 2', 'E_REDEFINED')
  expectErrorAt('const a = 1\nvar «a» = 2', 'E_REDEFINED')
  expectErrorAt('var a = 1\nconst «a» = 2', 'E_REDEFINED')
  expectErrorAt('var a: int[2]\nvar «a»: fix', 'E_REDEFINED')
  expectErrorAt('fn f() { }\nfn «f»() { }', 'E_REDEFINED')
  expectErrorAt('fn f() { }\nfn g() { }\nfn «f»(a: int) -> int { return a }', 'E_REDEFINED')
  expectErrorAt('fn init() { }\nfn «init»() { }', 'E_REDEFINED')
  expectErrorAt('struct P { x: int }\nstruct «P» { y: int }', 'E_REDEFINED')
  expectErrorAt('struct P { x: int }\nvar p: P\nstruct «P» { x: int }', 'E_REDEFINED')
})

test('built-in constants cannot be redeclared at top level', () => {
  for (const name of Object.keys(BUILTIN_CONSTS)) {
    expectErrorAt(`const «${name}» = 9`, 'E_REDEFINED')
    expectErrorAt(`var «${name}» = 9`, 'E_REDEFINED')
    expectErrorAt(`var «${name}»: fix`, 'E_REDEFINED')
  }
})

test('a name may be declared only once per scope inside a function', () => {
  expectErrorAt('fn init() {\n  let x = 1\n  let «x» = 2\n}', 'E_REDEFINED')
  expectErrorAt('fn init() {\n  let x = 1\n  let «x»: fix = 2\n}', 'E_REDEFINED')
  expectErrorAt('fn init() {\n  let x: int\n  trace(x)\n  let «x» = "s"\n}', 'E_REDEFINED')
  expectErrorAt('fn f(a: int) {\n  let «a» = 2\n}', 'E_REDEFINED')
  expectErrorAt('fn f(a: int, b: int) {\n  trace(a)\n  let «b»: fix\n}', 'E_REDEFINED')
  expectErrorAt('fn f(a: int, «a»: int) { }', 'E_REDEFINED')
  expectErrorAt('fn f(a: int, b: fix, «a»: bool) { }', 'E_REDEFINED')
  expectErrorAt('fn init() {\n  if true {\n    let y = 1\n    let «y» = 2\n  }\n}', 'E_REDEFINED')
  expectErrorAt('fn init() {\n  for i in 0..3 {\n    let y = 1\n    let «y» = 2\n  }\n}', 'E_REDEFINED')
  expectErrorAt('fn init() {\n  {\n    let y = 1\n    let «y» = 2\n  }\n}', 'E_REDEFINED')
})

// ---------------------------------------------------------------------------
// Shadowing

test('a parameter or local may shadow a global or constant', () => {
  assert.deepEqual(
    traces(`
      const K = 100
      var g = 5
      var f: fix = 1.5
      fn by_param(g: int, K: int) -> int { return g + K }
      fn by_local() -> int {
        let g = 9
        let K = 1
        g += K
        return g
      }
      fn retype() {
        let g = "now a string"
        let K = 2.5
        let f = true
        trace(g)
        trace(K)
        trace(f)
      }
      fn init() {
        trace(by_param(1, 2))
        trace(by_local())
        retype()
        trace(g)
        trace(K)
        trace(f)
        let g = g_plus()
        trace(g)
      }
      fn g_plus() -> int { return g + K }
    `),
    ['3', '10', 'now a string', '2.5000', '1', '5', '100', '1.5000', '105']
  )
})

test('a local may shadow a built-in constant', () => {
  assert.deepEqual(
    traces(`
      fn area(SCREEN_W: int, SCREEN_H: int) -> int { return SCREEN_W * SCREEN_H }
      fn init() {
        trace(area(2, 3))
        trace(SCREEN_W)
        let BTN_A = 99
        trace(BTN_A)
        if true {
          let SCREEN_W = 1.5
          trace(SCREEN_W)
        }
        trace(SCREEN_W * SCREEN_H)
      }
    `),
    ['6', '192', '99', '1.5000', '24576']
  )
})

test('an inner block may shadow an outer local; the outer one comes back afterwards', () => {
  assert.deepEqual(
    initTraces(`
      let x = 1
      {
        let x = 2
        trace(x)
        {
          let x = 3.5
          trace(x)
          x += 1
          trace(x)
        }
        trace(x)
        x += 10
        trace(x)
      }
      trace(x)
      if x == 1 {
        let x = "inner"
        trace(x)
      } else {
        let x = false
        trace(x)
      }
      trace(x)
      while x < 3 {
        let x = 50
        trace(x)
        break
      }
      loop {
        let x = true
        trace(x)
        break
      }
      trace(x)
    `),
    ['2', '3.5000', '4.5000', '2', '12', '1', 'inner', '1', '50', '1', '1']
  )
})

test('a parameter may be shadowed in an inner block but not redeclared at the top of the body', () => {
  assert.deepEqual(
    traces(`
      fn f(a: int) -> int {
        if a > 0 {
          let a = a_times(10)
          trace(a)
        }
        {
          let a = "shadow"
          trace(a)
        }
        return a
      }
      fn a_times(n: int) -> int { return n * 2 }
      fn init() { trace(f(7)) }
    `),
    ['20', 'shadow', '7']
  )
})

test('before its let, a name still means the outer variable', () => {
  assert.deepEqual(
    traces(`
      var x = 5
      fn init() {
        trace(x)
        x += 1
        let x = 100
        trace(x)
        x += 1
        trace(x)
        show()
      }
      fn show() { trace(x) }
    `),
    ['5', '100', '101', '6']
  )
})

// ---------------------------------------------------------------------------
// Scope ends with the block

test('a local is not visible outside its block', () => {
  expectErrorAt('fn init() {\n  { let y = 1 }\n  trace(«y»)\n}', 'E_UNDEFINED')
  expectErrorAt('fn init() {\n  if true { let y = 1 }\n  trace(«y»)\n}', 'E_UNDEFINED')
  expectErrorAt('fn init() {\n  if true { let y = 1 } else { trace(«y») }\n}', 'E_UNDEFINED')
  expectErrorAt('fn init() {\n  while false { let y = 1 }\n  «y» = 2\n}', 'E_UNDEFINED')
  expectErrorAt('fn init() {\n  loop { let y = 1\n break }\n  trace(«y»)\n}', 'E_UNDEFINED')
  expectErrorAt('fn init() {\n  for i in 0..3 { let y = i }\n  trace(«y»)\n}', 'E_UNDEFINED')
  expectErrorAt('fn init() {\n  for i in 0..3 { }\n  trace(«i»)\n}', 'E_UNDEFINED')
  expectErrorAt('fn init() {\n  trace(«later»)\n  let later = 1\n}', 'E_UNDEFINED')
  expectErrorAt('fn a() {\n  let mine = 1\n}\nfn b() {\n  trace(«mine»)\n}', 'E_UNDEFINED')
  expectErrorAt('fn a(p: int) { }\nfn b() {\n  trace(«p»)\n}', 'E_UNDEFINED')
})

test('sibling blocks and consecutive loops may reuse a name', () => {
  assert.deepEqual(
    initTraces(`
      { let a = 1; trace(a) }
      { let a = 2.5; trace(a) }
      { let a = "three"; trace(a) }
      for i in 0..2 { trace(i) }
      for i in 5..7 { trace(i) }
      if true { let t = 1; trace(t) } else { let t = 2; trace(t) }
      let total = 0
      for i in 0..3 {
        let sq = i * i
        total += sq
      }
      for i in 0..3 {
        let sq = i + 0.5
        total += int(sq)
      }
      trace(total)
    `),
    ['1', '2.5000', 'three', '0', '1', '5', '6', '1', '8']
  )
})

test('many scopes with many locals keep their values apart', () => {
  assert.deepEqual(
    initTraces(`
      let a = 1
      let b = 2
      {
        let c = 3
        let d = 4
        {
          let e = 5
          a += e
          trace(a + b + c + d + e)
        }
        {
          let e = 50
          let f = 60
          trace(a + b + c + d + e + f)
        }
        let g = 7
        trace(c + d + g)
      }
      let h = 8
      {
        let c = 30
        trace(a + b + c + h)
      }
      for i in 0..2 {
        let j = i * 10
        for k in 0..2 {
          let l = j + k
          trace(l + a + h)
        }
      }
      trace(a + b + h)
    `),
    ['20', '125', '14', '46', '14', '15', '24', '25', '16']
  )
})

test('every activation has its own locals', () => {
  assert.deepEqual(
    traces(`
      fn depth(n: int) -> int {
        let mine = n * 10
        if n > 0 {
          let sub = depth(n - 1)
          trace(mine)
          return sub + mine
        }
        return mine
      }
      fn init() { trace(depth(3)) }
    `),
    ['10', '20', '30', '60']
  )
})

test('for-loop variables: scoped to the loop, shadowing allowed', () => {
  assert.deepEqual(
    initTraces(`
      let i = 9
      for i in 0..2 { trace(i) }
      trace(i)
      for i in 0..2 {
        for i in 5..7 { trace(i) }
        trace(i)
      }
      trace(i)
      for j in 0..1 {
        let i = "text"
        trace(i)
      }
      trace(i)
    `),
    ['0', '1', '9', '5', '6', '0', '5', '6', '1', '9', 'text', '9']
  )
})

test('unknown names are E_UNDEFINED at the name', () => {
  expectErrorAt('fn init() {\n  «y» = 1\n}', 'E_UNDEFINED')
  expectErrorAt('fn init() {\n  let a = 1 + «zz» * 2\n}', 'E_UNDEFINED')
  expectErrorAt('fn init() {\n  «nope»()\n}', 'E_UNDEFINED')
  expectErrorAt('fn init() {\n  let a = 1 + «nope»(2)\n}', 'E_UNDEFINED')
  expectErrorAt('fn init() {\n  trace(«Trace»)\n}', 'E_UNDEFINED')
  expectErrorAt('fn init() {\n  «Trace»(1)\n}', 'E_UNDEFINED')
  expectErrorAt('var a: «Thing»', 'E_UNDEFINED')
  expectErrorAt('var a: «Int»', 'E_UNDEFINED')
  expectErrorAt('var total = 1\nfn init() {\n  «Total» += 1\n}', 'E_UNDEFINED')
  expectErrorAt('fn init() {\n  if «ready» { }\n}', 'E_UNDEFINED')
  expectErrorAt('fn init() {\n  for i in 0..«count» { }\n}', 'E_UNDEFINED')
  expectErrorAt('fn init() {\n  let x = «btn_a»\n}', 'E_UNDEFINED')
})

test('functions may be used before they are declared, in any order', () => {
  assert.deepEqual(
    traces(`
      const K = 10
      fn init() { trace(a(3)) }
      fn a(n: int) -> int { return b(n) + 1 }
      fn b(n: int) -> int { return c(n) * 2 }
      fn c(n: int) -> int { return n + K }
    `),
    ['27']
  )
})
