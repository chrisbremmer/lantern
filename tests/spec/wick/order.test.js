// Black-box tests for the visibility rule of docs/spec/04-wick.md §3:
//
//   Order matters only at top level:
//   - Inside function bodies and function signatures every top-level declaration of
//     the program is visible, wherever it is in the file: functions, constants, globals
//     and structs may be used before they are declared.
//   - At top level — constant expressions (the values of `const` and `var`, array
//     sizes) and the types of globals and struct fields — a constant or struct must be
//     declared earlier in the file (`E_UNDEFINED` otherwise). The one exception is
//     `ref S`, which may name any struct of the program, so that structs can refer to
//     each other.
//
// and of the layout rule that is unchanged by it: "globals are placed in declaration
// order starting at address 0x8000 … String literal bytes are placed after the last
// global."
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { traces, run } from '../../helpers.js'
import {
  errorsOf, expectError, expectErrorAt, expectErrorIn, expectErrorLine, expectErrorOneOf, expectOk,
  ram32, data32, ramString, rng,
} from './_util.js'

const BASE = 0x8000

// ---------------------------------------------------------------------------
// Inside function bodies everything is visible

test('a function body uses constants, globals, structs and functions declared below it', () => {
  assert.deepEqual(
    traces(`
      fn init() {
        score = START + 1
        trace(score)
        trace(RATE * 2)
        trace(ON)
        trace(NAME)
        hero.hp = bump(START)
        trace(hero.hp)
        let h = &hero
        h.pos.x = 3
        trace(hero.pos.x + h.hp)
        crowd[LAST].hp = 9
        trace(crowd[COUNT - 1].hp)
        trace(len(title))
      }
      fn bump(n: int) -> int { return n + STEP }
      var score = 0
      const START = 41
      const RATE = 1.5
      const ON = true
      const NAME = "wick"
      const STEP = START - 31
      struct Vec { x: int, y: int }
      struct Mob { hp: int, pos: Vec }
      var hero: Mob
      const COUNT = 4
      const LAST = COUNT - 1
      var crowd: Mob[COUNT]
      var title = "lantern"
    `),
    ['42', '3.0000', '1', 'wick', '51', '54', '9', '7']
  )
})

test('a constant declared later is still a constant inside a function', () => {
  // it can be a step, which must be a constant int, and it is folded like any other
  assert.deepEqual(
    traces(`
      fn init() {
        for i in 0..TOP step STRIDE { trace(i) }
        for i in TOP..0 step -STRIDE { trace(i) }
        trace(cells[TOP - 1])
        cells[HALF] = WIDE
        trace(cells[HALF])
      }
      const TOP = 6
      var cells: int[TOP] = [1, 2, 3, 4, 5, 6]
      const HALF = TOP / 2
      const STRIDE = HALF
      const WIDE = SCREEN_W * 2
    `),
    ['0', '3', '6', '3', '6', '384']
  )
  // a variable declared later is still not one
  expectErrorLine('fn init() {\n  for i in 0..6 step stride { }\n}\nvar stride = 2', 'E_CONST', 2)
})

test('a constant declared later indexes a local use of an array declared later still', () => {
  assert.deepEqual(
    traces(`
      fn last() -> int { return table[LAST] }
      fn init() {
        table[LAST] = 7
        let i = LAST
        trace(table[i] + last())
        trace(FIRST)
      }
      const FIRST = 0
      const SIZE = 3
      const LAST = SIZE - 1
      var table: int[SIZE]
    `),
    ['14', '0']
  )
})

test('a global array of structs is used by functions above it', () => {
  assert.deepEqual(
    traces(`
      fn spawn(x: int) -> ref Spark {
        for i in 0..MAX {
          let s = &sparks[i]
          if !s.alive {
            s.alive = true
            s.x = x
            return s
          }
        }
        return nil
      }
      fn count() -> int {
        let n = 0
        for i in 0..MAX {
          if sparks[i].alive { n += 1 }
        }
        return n
      }
      fn init() {
        spawn(5)
        let second = spawn(6)
        second.x += 10
        trace(count())
        trace(sparks[0].x + sparks[1].x)
        spawn(1)
        trace(spawn(2) == nil)
        trace(count())
      }
      const MAX = 3
      struct Spark { x: int, alive: bool }
      var sparks: Spark[MAX]
    `),
    ['2', '21', '1', '3']
  )
})

test('a let with a ref type names a struct declared below the function', () => {
  assert.deepEqual(
    traces(`
      fn init() {
        let a: ref Lamp
        trace(a == nil)
        let b: ref Lamp = &lamp
        b.oil = 4
        a = b
        trace(a.oil + lamp.oil)
        let c: ref Wick = &lamp.wick
        c.len = 2
        trace(lamp.wick.len)
      }
      struct Wick { len: int }
      struct Lamp { oil: int, wick: Wick }
      var lamp: Lamp
    `),
    ['1', '8', '2']
  )
})

// ---------------------------------------------------------------------------
// Signatures

test('a signature names structs declared below it, as parameters and as the result', () => {
  assert.deepEqual(
    traces(`
      fn area(b: ref Box) -> int { return b.w * b.h }
      fn widest(a: ref Box, b: ref Box) -> ref Box {
        if a.w >= b.w { return a }
        return b
      }
      fn first() -> ref Box { return &boxes[0] }
      fn init() {
        boxes[0].w = 3
        boxes[0].h = 4
        boxes[1].w = 5
        boxes[1].h = 1
        trace(area(first()))
        trace(area(widest(first(), &boxes[1])))
      }
      struct Box { w: int, h: int }
      var boxes: Box[2]
    `),
    ['12', '5']
  )
})

test('a signature still cannot name what does not exist, or pass a struct whole', () => {
  expectErrorIn('fn f(p: «ref Missing») { }\nstruct Present { v: int }', 'E_UNDEFINED')
  expectErrorAt('fn f() -> «Missing» { }\nstruct Present { v: int }', 'E_UNDEFINED')
  // 04 §4: a parameter or result with a non-scalar type is E_TYPE, wherever the struct is declared
  expectErrorLine('fn f(p: Later) { }\nstruct Later { v: int }', 'E_TYPE', 1)
  expectErrorLine('fn f() -> Later { }\nstruct Later { v: int }', 'E_TYPE', 1)
  expectErrorLine('fn f(p: int[N]) { }\nconst N = 2', 'E_TYPE', 1)
})

// ---------------------------------------------------------------------------
// Shadowing is unchanged

test('a parameter or local shadows a global or constant declared below the function', () => {
  assert.deepEqual(
    traces(`
      fn twice(g: int) -> int { return g * 2 }
      fn named(LIMIT: str) -> int { return len(LIMIT) }
      fn init() {
        trace(g)
        trace(twice(4))
        trace(named("four"))
        let g = "local"
        trace(g)
        let LIMIT = 2.5
        trace(LIMIT)
        {
          let g = LIMIT + 1
          trace(g)
        }
        trace(g)
      }
      fn after() -> int { return g + LIMIT }
      fn update() { trace(after()) }
      var g = 100
      const LIMIT = 7
    `, { ticks: 1 }),
    ['100', '8', '4', 'local', '2.5000', '3.5000', 'local', '107']
  )
})

test('before its let, a name means the global declared below the function', () => {
  assert.deepEqual(
    traces(`
      fn init() {
        trace(x)
        let x = x + 1
        trace(x)
        if true {
          let x = x * 2
          trace(x)
        }
        trace(x)
        for K in 0..K { trace(K) }
        trace(K)
      }
      var x = 5
      const K = 2
    `),
    ['5', '6', '12', '6', '0', '1', '2']
  )
})

test('a local of one function is not visible in another, whatever is declared below', () => {
  expectErrorAt('fn a() {\n  let mine = 1\n}\nfn b() {\n  trace(«mine»)\n}\nvar other = 0', 'E_UNDEFINED')
  expectErrorAt('fn init() {\n  trace(«later»)\n  let later = 2\n}\nvar unrelated = 0', 'E_UNDEFINED')
  // but with a global of that name below, the first use is the global
  assert.deepEqual(traces('fn init() {\n  trace(later)\n  let later = 2\n  trace(later)\n}\nvar later = 1'), ['1', '2'])
})

test('the three namespaces are still separate for names declared below', () => {
  assert.deepEqual(
    traces(`
      fn init() {
        let twin = twin(1)
        trace(twin)
        let p: ref item = &item
        p.item = item(2)
        trace(item.item)
      }
      fn twin(n: int) -> int { return n + 1 }
      fn item(n: int) -> int { return n * 10 }
      struct item { item: int }
      var item: item
    `),
    ['2', '20']
  )
})

// ---------------------------------------------------------------------------
// Top level is still ordered

test('a top-level constant expression needs its constants declared above it', () => {
  expectErrorAt('const A = «B» + 1\nconst B = 2', 'E_UNDEFINED')
  expectErrorAt('const A = 1 + 2 * «B»\nconst B = 2', 'E_UNDEFINED')
  expectErrorAt('const A = «A» + 1', 'E_UNDEFINED')
  expectErrorAt('var v = «LATER»\nconst LATER = 4', 'E_UNDEFINED')
  expectErrorAt('var v: int = «LATER»\nconst LATER = 4', 'E_UNDEFINED')
  expectErrorAt('var v: fix = 1.5 * «LATER»\nconst LATER = 4', 'E_UNDEFINED')
  expectErrorAt('var a: int[2] = [1, «LATER»]\nconst LATER = 4', 'E_UNDEFINED')
  expectErrorAt('var a: int[«N»]\nconst N = 4', 'E_UNDEFINED')
  expectErrorAt('var a: int[2 * «N»]\nconst N = 4', 'E_UNDEFINED')
  expectErrorAt('struct S { cells: int[«N»] }\nconst N = 4', 'E_UNDEFINED')
  expectErrorAt('const A: str = «B»\nconst B = "b"', 'E_UNDEFINED')
  // that a function above already used the constant changes nothing
  expectErrorAt('fn init() { trace(B) }\nconst A = «B» + 1\nconst B = 2', 'E_UNDEFINED')
  expectErrorAt('fn init() { trace(t[N - 1]) }\nvar t: int[«N»]\nconst N = 4', 'E_UNDEFINED')
})

test('a global or field that holds a struct by value needs the struct declared above it', () => {
  expectErrorAt('var p: «P»\nstruct P { x: int }', 'E_UNDEFINED')
  expectErrorAt('var ps: «P»[3]\nstruct P { x: int }', 'E_UNDEFINED')
  expectErrorAt('struct A { b: «B» }\nstruct B { x: int }', 'E_UNDEFINED')
  expectErrorAt('struct A { n: int, bs: «B»[2] }\nstruct B { x: int }', 'E_UNDEFINED')
  expectErrorAt('fn init() { let r: ref P = &p }\nvar p: «P»\nstruct P { x: int }', 'E_UNDEFINED')
  // the same programs in the right order
  expectOk('struct P { x: int }\nvar p: P\nvar ps: P[3]')
  expectOk('struct B { x: int }\nstruct A { b: B }\nstruct C { n: int, bs: B[2] }')
})

test('only the first out-of-order use is an error; later declarations are not poisoned', () => {
  const src = [
    'const A = B + 1', // 1: B is below
    'const B = 2',
    'const C = B + 1',
    'var p: P', // 4: P is below
    'struct P { x: int }',
    'var q: P',
    'fn init() {',
    '  trace(B + C)',
    '  q.x = 1',
    '}',
  ].join('\n')
  assert.deepEqual(errorsOf(src).map((e) => [e.code, e.line]), [['E_UNDEFINED', 1], ['E_UNDEFINED', 4]])
})

test('a variable is no constant, above or below', () => {
  expectErrorLine('var g = 1\nconst A = g', 'E_CONST', 2)
  // below: it is not declared yet (E_UNDEFINED), and would not be a constant anyway (E_CONST)
  expectErrorOneOf('const A = g\nvar g = 1', ['E_UNDEFINED', 'E_CONST'])
  expectErrorOneOf('var h = g\nvar g = 1', ['E_UNDEFINED', 'E_CONST'])
  expectErrorOneOf('var g = g', ['E_UNDEFINED', 'E_CONST'])
})

test('a function cannot be called in a top-level constant expression, above or below', () => {
  expectErrorLine('fn one() -> int { return 1 }\nconst A = one()', 'E_CONST', 2)
  expectErrorLine('const A = one()\nfn one() -> int { return 1 }', 'E_CONST', 1)
})

// ---------------------------------------------------------------------------
// ref S may name any struct of the program

test('structs refer to each other through ref, in either order', () => {
  const src = `
    struct Node { next: ref Node, owner: ref List, v: int }
    struct List { head: ref Node, n: int }
    var list: List
    var nodes: Node[2]
    fn init() {
      nodes[0].v = 10
      nodes[1].v = 20
      nodes[0].next = &nodes[1]
      nodes[0].owner = &list
      list.head = &nodes[0]
      list.n = 2
      trace(list.head.next.v)
      trace(list.head.owner.n)
      trace(list.head.next.next == nil)
      trace(list.head.owner.head.next.owner == nil)
    }`
  const m = run(src)
  assert.equal(m.fault, null)
  assert.deepEqual(m.traceLog, ['20', '2', '1', '1'])
  // a ref is 4 bytes whatever it points at: List is 8 bytes, Node 12
  const NODES = BASE + 8
  assert.equal(ram32(m, BASE), NODES, 'list.head')
  assert.equal(ram32(m, BASE + 4), 2, 'list.n')
  assert.equal(ram32(m, NODES), NODES + 12, 'nodes[0].next')
  assert.equal(ram32(m, NODES + 4), BASE, 'nodes[0].owner')
  assert.equal(ram32(m, NODES + 8), 10, 'nodes[0].v')
  assert.equal(ram32(m, NODES + 20), 20, 'nodes[1].v')
})

test('ref S at top level names a struct declared below: globals, arrays and fields', () => {
  const src = `
    var cur: ref Mob
    var team: ref Mob[3]
    struct Squad { lead: ref Mob, all: ref Mob[2], size: byte }
    var squad: Squad
    var tail = 77
    struct Mob { hp: int, squad: ref Squad }
    var mobs: Mob[2]
    fn init() {
      cur = &mobs[1]
      cur.hp = 5
      team[2] = cur
      squad.lead = team[2]
      squad.all[1] = &mobs[0]
      squad.all[1].squad = &squad
      squad.size = 2
      trace(squad.lead.hp)
      trace(mobs[0].squad.size)
      trace(mobs[0].squad.all[0] == nil)
    }`
  const m = run(src)
  assert.equal(m.fault, null)
  assert.deepEqual(m.traceLog, ['5', '2', '1'])
  // cur 4, team 12, squad 4 + 8 + 1 = 13, tail 4, mobs 2 × 8
  const r = expectOk(src)
  assert.deepEqual(
    r.debug.globals.map((g) => [g.name, g.addr - BASE, g.size, g.type]),
    [['cur', 0, 4, 'ref Mob'], ['team', 4, 12, 'ref Mob[3]'], ['squad', 16, 13, 'Squad'], ['tail', 29, 4, 'int'], ['mobs', 33, 16, 'Mob[2]']]
  )
  assert.deepEqual(r.debug.structs.map((s) => [s.name, s.size]), [['Squad', 13], ['Mob', 8]])
  assert.equal(ram32(m, BASE + 29), 77)
})

test('a struct may point at itself', () => {
  assert.deepEqual(
    traces(`
      struct Link { next: ref Link, prev: ref Link, v: int }
      var ring: Link[3]
      fn init() {
        for i in 0..3 {
          ring[i].v = i
          ring[i].next = &ring[(i + 1) % 3]
          ring[i].prev = &ring[(i + 2) % 3]
        }
        trace(ring[0].next.next.next.v)
        trace(ring[0].prev.v + ring[0].next.v * 10)
        trace(ring[1].next.prev == &ring[1])
      }`),
    ['0', '12', '1']
  )
})

test('ref to a struct that is declared nowhere is still E_UNDEFINED', () => {
  expectErrorIn('struct A { b: «ref B» }', 'E_UNDEFINED')
  expectErrorIn('var r: «ref Nope»\nstruct Yes { v: int }', 'E_UNDEFINED')
  expectErrorIn('var rs: «ref Nope»[2]', 'E_UNDEFINED')
  // names of other kinds are not structs
  expectErrorIn('var v = 1\nvar r: «ref v»', 'E_UNDEFINED')
  expectErrorIn('fn f() { }\nvar r: «ref f»', 'E_UNDEFINED')
})

test('a struct cannot contain itself by value, directly or through another struct', () => {
  // directly: the struct is not declared yet inside its own body (E_UNDEFINED), and
  // §2 forbids it anyway (E_TYPE)
  expectErrorOneOf('struct A { a: A }', ['E_TYPE', 'E_UNDEFINED'])
  expectErrorOneOf('struct A { x: int, a: A[2] }', ['E_TYPE', 'E_UNDEFINED'])
  expectErrorOneOf('struct A { r: ref A, a: A }', ['E_TYPE', 'E_UNDEFINED'])
  // indirectly: one of the two is always used before it is declared
  expectErrorAt('struct A { b: «B» }\nstruct B { a: A }', 'E_UNDEFINED')
  expectErrorAt('struct A { c: «C» }\nstruct B { a: A }\nstruct C { b: B }', 'E_UNDEFINED')
  expectErrorAt('struct A { r: ref B, bs: «B»[2] }\nstruct B { a: A }', 'E_UNDEFINED')
  // through a ref it is fine, and the sizes are finite
  const r = expectOk('struct A { b: ref B, pad: byte }\nstruct B { a: A, twice: A[2], back: ref B }\nvar b: B')
  assert.deepEqual(r.debug.structs.map((s) => [s.name, s.size]), [['A', 5], ['B', 19]])
  assert.deepEqual(
    r.debug.structs[1].fields.map((f) => [f.name, f.offset, f.size, f.type]),
    [['a', 0, 5, 'A'], ['twice', 5, 10, 'A[2]'], ['back', 15, 4, 'ref B']]
  )
})

// ---------------------------------------------------------------------------
// Layout does not depend on who uses what first

test('globals keep declaration order whatever uses them first', () => {
  const src = `
    fn init() {
      c = 3
      trace(label)
      b = 2
      a = 1
    }
    var a = 0
    var label = "third"
    var b: byte
    var c = 0
    fn update() { trace("late") }`
  const m = run(src)
  assert.equal(m.fault, null)
  assert.equal(ram32(m, BASE), 1, 'a')
  assert.equal(m.ram[BASE + 8], 2, 'b')
  assert.equal(ram32(m, BASE + 9), 3, 'c')
  const r = expectOk(src)
  assert.deepEqual(r.debug.globals.map((g) => [g.name, g.addr - BASE]), [['a', 0], ['label', 4], ['b', 8], ['c', 9]])
  // string literals come after the last global
  assert.ok(ram32(m, BASE + 4) >= BASE + 13, 'the literal is placed after the globals')
  assert.equal(ramString(m, ram32(m, BASE + 4)), 'third')
  assert.deepEqual(m.traceLog, ['third', 'late'])
})

test('debug info lists declarations in file order, wherever the functions are', () => {
  const r = expectOk(`
    fn init() {
      let m: ref Mob = &mobs[LAST]
      if BONUS { m.hp = COUNT }
    }
    const COUNT = 3
    struct Mob { hp: int }
    const LAST = COUNT - 1
    var mobs: Mob[COUNT]
    const BONUS = 1.5 > 1.0
    var hp = 0
    fn update() { hp += 1 }
  `)
  assert.deepEqual(r.debug.consts.map((c) => [c.name, c.type, c.value]), [['COUNT', 'int', 3], ['LAST', 'int', 2], ['BONUS', 'bool', 1]])
  assert.deepEqual(r.debug.globals.map((g) => [g.name, g.addr, g.size, g.type]), [['mobs', BASE, 12, 'Mob[3]'], ['hp', BASE + 12, 4, 'int']])
  assert.deepEqual(r.debug.structs.map((s) => s.name), ['Mob'])
  const init = r.debug.functions.find((f) => f.name === 'init')
  assert.deepEqual(init.locals.map((l) => [l.name, l.type]), [['m', 'ref Mob']])
  // the data image has the initial values at the same places
  const image = expectOk('fn init() { hp = data[1] }\nvar pad: byte = 7\nvar data: int[2] = [4, 9]\nvar hp = 5')
  assert.deepEqual([image.data[0], data32(image, 1), data32(image, 5), data32(image, 9)], [7, 4, 9, 5])
})

/** Every way of interleaving the lines of `b` into `a` that keeps both in order, sampled. */
function interleave(r, a, b) {
  const out = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    const takeA = j >= b.length || (i < a.length && r.chance(a.length / (a.length + b.length)))
    out.push(takeA ? a[i++] : b[j++])
  }
  return out
}

test('moving functions among the other declarations changes neither behaviour nor data', () => {
  // the top-level declarations keep their own order (that order matters); the
  // functions, shuffled, are dropped in anywhere between them
  const top = [
    'const N = 4',
    'struct Cell { v: int, next: ref Cell, tag: str }',
    'const LAST = N - 1',
    'var cells: Cell[N]',
    'var head: ref Cell',
    'var names: str[N] = ["a", "b", nil, "d"]',
    'const SCALE = 0.5',
    'var total: fix = SCALE * 3',
  ]
  const fns = [
    'fn link() {\n  for i in 0..LAST { cells[i].next = &cells[i + 1] }\n  head = &cells[0]\n}',
    'fn setup() {\n  for i in 0..N {\n    cells[i].v = (i + 1) * 3\n    cells[i].tag = names[i]\n  }\n}',
    'fn sum(c: ref Cell) -> int {\n  if c == nil { return 0 }\n  return c.v + sum(c.next)\n}',
    'fn tags() -> int {\n  let n = 0\n  let c = head\n  while c != nil {\n    if c.tag != nil { n += 1 }\n    c = c.next\n  }\n  return n\n}',
    'fn init() {\n  setup()\n  link()\n  trace(sum(head))\n  trace(tags())\n  total += SCALE * sum(head.next)\n  trace(total)\n  trace(cells[LAST].tag)\n}',
  ]
  const reference = run(`${top.join('\n')}\n${fns.join('\n')}`)
  assert.equal(reference.fault, null)
  assert.deepEqual(reference.traceLog, ['30', '3', '15.0000', 'd'])
  const image = (m) => Array.from(m.ram.subarray(BASE, BASE + 256))
  const r = rng(0x04d3)
  for (let k = 0; k < 40; k++) {
    const shuffled = [...fns]
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = r.int(i + 1)
      ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
    }
    const src = (k === 0 ? [...shuffled, ...top] : interleave(r, top, shuffled)).join('\n')
    const m = run(src)
    assert.equal(m.fault, null, src)
    assert.deepEqual(m.traceLog, reference.traceLog, src)
    assert.deepEqual(image(m), image(reference), `the globals and strings must not move\n${src}`)
  }
})

test('names are still declared once, wherever they are used from', () => {
  expectErrorLine('fn init() { trace(A) }\nconst A = 1\nconst A = 2', 'E_REDEFINED', 3)
  expectErrorLine('fn init() { g = 1 }\nvar g = 1\nconst g = 2', 'E_REDEFINED', 3)
  expectErrorLine('fn f(p: ref P) { }\nstruct P { x: int }\nstruct P { y: int }', 'E_REDEFINED', 3)
  expectError('fn init() { trace(SCREEN_W) }\nconst SCREEN_W = 1', 'E_REDEFINED')
})
