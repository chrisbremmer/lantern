// Unit tests for the visibility rule of docs/spec/04-wick.md §3 as the checker
// implements it: top-level declarations are processed in file order (so a top-level
// constant expression or by-value struct type sees only what is above it), every
// struct name exists from the start (so `ref S` may name any struct), and function
// signatures and bodies are checked after all of that (so they see everything).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { good, errors, codes, rejects, warnings, asm, out } from './_util.js'

const message = (src) => errors(src)[0].message

// --- functions see every declaration ---------------------------------------------

test('a function uses constants, globals and structs declared below it', () => {
  assert.deepEqual(
    out(`
      fn init() {
        g = LIMIT + 1
        trace(g)
        box.w = 7
        trace(area(&box))
        table[1] = 5
        trace(table[1] + SIZE)
        let b: ref Box = &boxes[SIZE - 1]
        b.w = 2
        trace(area(b))
      }
      fn area(b: ref Box) -> int { return b.w * b.w }
      var g = 0
      const LIMIT = 41
      struct Box { w: int }
      var box: Box
      const SIZE = 3
      var table: int[SIZE]
      var boxes: Box[SIZE]`),
    ['42', '49', '8', '4']
  )
})

test('a constant declared below is folded exactly like one declared above', () => {
  const below = 'fn init() {\n g = K * 2 + J\n for i in 0..K step J { trace(i) }\n trace(t[K - 1])\n}\nvar g = 0\nconst K = 300\nconst J = K / 2\nvar t: int[K]'
  const above = 'var g = 0\nconst K = 300\nconst J = K / 2\nvar t: int[K]\nfn init() {\n g = K * 2 + J\n for i in 0..K step J { trace(i) }\n trace(t[K - 1])\n}'
  assert.deepEqual(asm(below), asm(above))
  assert.ok(asm(below).includes('PUSH16 750'), 'K * 2 + J is one constant')
  assert.deepEqual(good(below).debug.consts, good(above).debug.consts)
  assert.deepEqual(good(below).debug.globals, good(above).debug.globals)
  assert.deepEqual(Array.from(good(below).data), Array.from(good(above).data))
})

test('signatures see structs declared below, in parameters and results', () => {
  const r = good('fn pick(a: ref Mob, b: ref Mob) -> ref Mob { return b }\nfn init() { pick(&m, &m).hp = 1 }\nstruct Mob { hp: int }\nvar m: Mob')
  const pick = r.debug.functions.find((f) => f.name === 'pick')
  assert.deepEqual(pick.locals.map((l) => [l.name, l.slot, l.type]), [['a', 0, 'ref Mob'], ['b', 1, 'ref Mob']])
  // a by-value struct is still not a parameter or result type, with the usual advice
  assert.match(rejects('fn f(p: Mob) { }\nstruct Mob { hp: int }', 'E_TYPE', '1:9').message, /use 'ref Mob' instead/)
  assert.match(rejects('fn f() -> Mob { }\nstruct Mob { hp: int }', 'E_TYPE', '1:11').message, /use 'ref Mob' instead/)
  // an array size in a signature is a constant expression inside a signature: K is visible
  assert.match(rejects('fn f(a: int[K]) { }\nconst K = 2', 'E_TYPE', '1:9').message, /whole array \(int\[2\]\)/)
})

test('locals and parameters shadow declarations below as they do those above', () => {
  assert.deepEqual(
    out(`
      fn f(g: int) -> int { return g + 1 }
      fn init() {
        trace(g)
        let g = g + f(g)
        trace(g)
        { let g = "inner"; trace(g) }
        trace(K)
        let K = 1.5
        trace(K)
      }
      fn update() { trace(g + K) }
      var g = 10
      const K = 2`),
    ['10', '21', 'inner', '2', '1.5000', '12']
  )
  // the redeclaration rules of a scope are untouched
  rejects('fn f(g: int) { let g = 1 }\nvar g = 0', 'E_REDEFINED', '1:20')
})

test('unknown names still get a suggestion, also from declarations below', () => {
  assert.match(rejects('fn init() { scroe = 1 }\nvar score = 0', 'E_UNDEFINED', '1:13').message, /unknown variable 'scroe'; did you mean 'score'/)
  assert.match(rejects('fn init() { let p: ref Sprak }\nstruct Spark { x: int }', 'E_UNDEFINED', '1:20').message, /unknown type 'Sprak'; did you mean 'Spark'/)
  assert.match(rejects('fn init() { trace(LIMT) }\nconst LIMIT = 1', 'E_UNDEFINED', '1:19').message, /did you mean 'LIMIT'/)
})

test('a declaration below that failed gives no second error where a function uses it', () => {
  assert.deepEqual(codes('fn init() { g = 1 }\nvar g: Nope'), ['E_UNDEFINED@2:8'])
  assert.deepEqual(codes('fn init() { trace(K) }\nconst K = 1 / 0'), ['E_CONST@2:15'])
  assert.deepEqual(codes('fn init() { trace(K + 1) }\nconst K = '), ['E_SYNTAX@2:11'])
  assert.deepEqual(codes('var r: ref P\nfn init() { r.x = 1\n r = nil }\nstruct P { x }'), ['E_SYNTAX@4:14'])
  assert.deepEqual(codes('fn init() { let p: ref P\n p.x = 1 }\nstruct P { x: Nope }'), ['E_UNDEFINED@3:15'])
  // the first of two declarations is the one a function above them sees
  assert.deepEqual(codes('fn init() { g = 1.5 }\nvar g = 1.5\nvar g = 2'), ['E_REDEFINED@3:5'])
  assert.deepEqual(codes('fn init() { p.x = 1 }\nstruct P { x: int }\nvar p: P\nstruct P { y: int }'), ['E_REDEFINED@4:8'])
})

// --- top level is ordered ---------------------------------------------------------

test('a top-level use before the declaration says where the declaration is', () => {
  let e = rejects('const A = B\nconst B = 1', 'E_UNDEFINED', '1:11')
  assert.match(e.message, /constant 'B' is used here before it is declared \(line 2\); outside functions a constant must be declared above the line that uses it/)
  e = rejects('\n\nvar a: int[N]\n\n\nconst N = 4', 'E_UNDEFINED', '3:12')
  assert.match(e.message, /constant 'N' is used here before it is declared \(line 6\)/)
  e = rejects('var x = Y * 2\nfn init() { }\nconst Y = 2', 'E_UNDEFINED', '1:9')
  assert.match(e.message, /before it is declared \(line 3\)/)
  e = rejects('struct S { cells: byte[N] }\nconst N = 4', 'E_UNDEFINED', '1:24')
  assert.match(e.message, /before it is declared \(line 2\)/)
  e = rejects('var p: P\nstruct P { x: int }', 'E_UNDEFINED', '1:8')
  assert.match(e.message, /struct 'P' is used here before it is declared \(line 2\); move the struct above this line, or use 'ref P' to point at one/)
  e = rejects('struct A { b: B[2] }\n\nstruct B { x: int }', 'E_UNDEFINED', '1:15')
  assert.match(e.message, /struct 'B' is used here before it is declared \(line 3\)/)
  // a function in between that uses the name correctly changes nothing
  assert.deepEqual(codes('fn init() { trace(B) }\nconst A = B\nconst B = 1'), ['E_UNDEFINED@2:11'])
})

test('a variable or the declaration itself in a top-level constant expression', () => {
  assert.match(rejects('var x = y\nvar y = 1', 'E_UNDEFINED', '1:9').message, /global 'y' is used here before it is declared \(line 2\), and a variable could not be part of a constant expression anyway/)
  assert.match(rejects('var y = 1\nvar x = y', 'E_CONST', '2:9').message, /'y' is a variable/)
  assert.match(rejects('const A = A + 1', 'E_UNDEFINED', '1:11').message, /constant 'A' cannot be used in its own value/)
  assert.match(rejects('var v: int = v', 'E_UNDEFINED', '1:14').message, /global 'v' cannot be used in its own declaration/)
  assert.match(rejects('var a: int[a]', 'E_UNDEFINED', '1:12').message, /global 'a' cannot be used in its own declaration/)
  // a second declaration of a name refers to the first, which exists
  assert.deepEqual(codes('const A = 1\nconst A = A + 1'), ['E_REDEFINED@2:7'])
})

test('one out-of-order use is one diagnostic and does not poison what follows', () => {
  assert.deepEqual(codes('const A = B + 1\nconst B = 2\nconst C = A + B\nfn init() { trace(A + B + C) }'), ['E_UNDEFINED@1:11'])
  assert.deepEqual(codes('var p: P\nstruct P { x: int }\nvar q: P\nfn init() { p.x = q.x }'), ['E_UNDEFINED@1:8'])
})

// --- structs ------------------------------------------------------------------------

test('ref S names any struct of the program; sizes do not depend on the order', () => {
  const a = good('struct Node { next: ref Node, owner: ref List, v: int }\nstruct List { head: ref Node, n: int }\nvar list: List\nvar nodes: Node[2]')
  const b = good('struct List { head: ref Node, n: int }\nstruct Node { next: ref Node, owner: ref List, v: int }\nvar list: List\nvar nodes: Node[2]')
  assert.deepEqual(a.debug.structs, [
    {
      name: 'Node',
      size: 12,
      fields: [
        { name: 'next', offset: 0, size: 4, type: 'ref Node' },
        { name: 'owner', offset: 4, size: 4, type: 'ref List' },
        { name: 'v', offset: 8, size: 4, type: 'int' },
      ],
    },
    {
      name: 'List',
      size: 8,
      fields: [
        { name: 'head', offset: 0, size: 4, type: 'ref Node' },
        { name: 'n', offset: 4, size: 4, type: 'int' },
      ],
    },
  ])
  assert.deepEqual(b.debug.structs, [a.debug.structs[1], a.debug.structs[0]], 'debug.structs is in declaration order')
  assert.deepEqual(a.debug.globals, b.debug.globals)
  assert.deepEqual(a.debug.globals, [
    { name: 'list', addr: 0x8000, size: 8, type: 'List' },
    { name: 'nodes', addr: 0x8008, size: 24, type: 'Node[2]' },
  ])
  // globals and arrays of refs to a struct declared below
  const c = good('var cur: ref Mob\nvar all: ref Mob[3]\nvar tail: byte\nstruct Mob { hp: int, friends: ref Mob[2] }')
  assert.deepEqual(c.debug.globals.map((g) => [g.name, g.addr, g.size, g.type]), [
    ['cur', 0x8000, 4, 'ref Mob'], ['all', 0x8004, 12, 'ref Mob[3]'], ['tail', 0x8010, 1, 'byte'],
  ])
  assert.equal(c.debug.structs[0].size, 12)
  // and such a global may start out as nil
  good('var cur: ref Mob = nil\nstruct Mob { hp: int }\nfn init() { trace(cur == nil) }')
})

test('mutually referring structs run', () => {
  assert.deepEqual(
    out(`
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
      }`),
    ['20', '2', '1']
  )
})

test('a struct that contains itself by value is rejected, directly or through another', () => {
  assert.match(rejects('struct A { a: A }', 'E_TYPE', '1:15').message, /struct 'A' cannot contain itself; use 'ref A' to point at another A/)
  rejects('struct A { n: int, a: A[2] }', 'E_TYPE', '1:23')
  assert.deepEqual(codes('struct A { r: ref A, a: A, s: ref A }'), ['E_TYPE@1:25'])
  // through another struct: whichever comes first uses the other before its declaration
  assert.deepEqual(codes('struct A { b: B }\nstruct B { a: A }'), ['E_UNDEFINED@1:15'])
  assert.deepEqual(codes('struct A { c: C }\nstruct B { a: A }\nstruct C { b: B }'), ['E_UNDEFINED@1:15'])
  // with one ref in the cycle there is no cycle
  const r = good('struct A { b: ref B, pad: byte }\nstruct B { a: A, twice: A[2] }')
  assert.deepEqual(r.debug.structs.map((s) => [s.name, s.size]), [['A', 5], ['B', 15]])
})

test('struct names: unknown, duplicated and broken ones', () => {
  assert.match(rejects('struct A { b: ref B }', 'E_UNDEFINED', '1:15').message, /unknown type 'B'/)
  assert.match(rejects('var r: ref Sprak\nstruct Spark { x: int }', 'E_UNDEFINED', '1:8').message, /did you mean 'Spark'/)
  // a second struct of the same name is reported once and still checked on its own
  assert.deepEqual(codes('struct P { x: int }\nstruct P { p: P, q: Nope }'), ['E_REDEFINED@2:8', 'E_UNDEFINED@2:21'])
  assert.deepEqual(codes('var r: ref P\nstruct P { x: int }\nstruct P { y: int }\nfn init() { r.x = 1 }'), ['E_REDEFINED@3:8'])
  // a struct whose body did not parse is known by name: no follow-on errors, above or below
  assert.deepEqual(codes('struct P { x }\nvar p: P\nvar r: ref P'), ['E_SYNTAX@1:14'])
  assert.deepEqual(codes('var r: ref P\nstruct Q { p: ref P }\nstruct P { x }'), ['E_SYNTAX@3:14'])
})

// --- layout -------------------------------------------------------------------------

test('globals are laid out in declaration order, strings after them, whatever the functions do', () => {
  const r = good('fn init() { trace("b")\n g = K\n late = 1 }\nvar s = "a"\nvar g = 0\nconst K = 300\nfn update() { trace("c") }\nvar late: byte')
  assert.deepEqual(r.debug.globals, [
    { name: 's', addr: 0x8000, size: 4, type: 'str' },
    { name: 'g', addr: 0x8004, size: 4, type: 'int' },
    { name: 'late', addr: 0x8008, size: 1, type: 'byte' },
  ])
  // "a" (a top-level initialiser) first, then the literals of the functions in file order
  assert.deepEqual(Array.from(r.data), [9, 128, 0, 0, 0, 0, 0, 0, 0, 97, 0, 98, 0, 99, 0])
  const m = out('fn init() { b = 2\n a = 1\n trace(peek(0x8000) + peek(0x8004) * 10) }\nvar a = 0\nvar b = 0')
  assert.deepEqual(m, ['21'])
})

test('no warning is caused by the order of declarations', () => {
  assert.deepEqual(warnings('fn init() { g = K\n trace(r == nil) }\nvar g = 0\nconst K = 1\nvar r: ref P\nstruct P { x: int }'), [])
})
