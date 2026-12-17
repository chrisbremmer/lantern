// Black-box tests for nil (docs/spec/04-wick.md §2 and the grammar in §9):
//
//   A `str` or `ref` whose value is 0 is "null", written `nil`. `nil` is a keyword and a
//   constant expression. It has no type of its own: it may appear only where a `str` or
//   `ref S` is expected — as the value of an assignment, initialiser, argument or
//   `return`, and as one side of `==` / `!=` whose other side is a `str` or `ref`.
//   Anywhere else (`let x = nil`, `nil == nil`, `nil + 1`) it is `E_TYPE`.
//
// That nil is reserved as a name is covered with the other keywords in lexer.test.js.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { traces, run } from '../../helpers.js'
import {
  errorsOf, expectError, expectErrorAt, expectErrorLine, expectErrorOneOf, expectOk,
  ram32, data32, ramString, sysArgs,
} from './_util.js'

const BASE = 0x8000

// P is 4 + 4 + 4 = 12 bytes.
const DECLS = `
struct P { hp: int, name: str, next: ref P }
struct Q { v: int }
var p: P
var ps: P[3]
var q: Q
var r: ref P
var s: str
var names: str[3]
var links: ref P[3]
var n: int
var f: fix
var b: bool
var by: byte
var ints: int[2]
fn keep_s(t: str) -> str { return t }
fn keep_r(t: ref P) -> ref P { return t }
fn none_s() -> str { return nil }
fn none_r() -> ref P { return nil }
fn takei(i: int) { }
`
const R = BASE + 12 + 36 + 4 // r
const S = R + 4
const NAMES = S + 4
const LINKS = NAMES + 12

// ---------------------------------------------------------------------------
// Where nil is allowed

test('assigning nil stores the value 0 in a str or a ref, wherever it lives', () => {
  const fill = `
      r = &ps[1]
      s = "lamp"
      p.name = "moth"
      p.next = &p
      ps[2].name = "wick"
      ps[2].next = &ps[0]
      names[1] = "oil"
      links[2] = &ps[2]
  `
  const cells = [
    ['r', R], ['s', S], ['p.name', BASE + 4], ['p.next', BASE + 8],
    ['ps[2].name', BASE + 12 + 24 + 4], ['ps[2].next', BASE + 12 + 24 + 8],
    ['names[1]', NAMES + 4], ['links[2]', LINKS + 8],
  ]
  const before = run(`${DECLS}\nfn init() {${fill}}`)
  assert.equal(before.fault, null)
  for (const [what, addr] of cells) assert.notEqual(ram32(before, addr), 0, `${what} was set`)

  const clear = cells.map(([what]) => `      ${what} = nil`).join('\n')
  const after = run(`${DECLS}\nfn init() {${fill}${clear}\n}`)
  assert.equal(after.fault, null)
  for (const [what, addr] of cells) assert.equal(ram32(after, addr), 0, `${what} = nil`)
})

test('nil initialises globals: scalars and elements of a str array', () => {
  const src = `
    struct P { hp: int }
    var s: str = nil
    var t: str = "lit"
    var r: ref P = nil
    var names: str[4] = ["a", nil, "c"]
    var after = 7
    fn init() {
      trace(s == nil)
      trace(t == nil)
      trace(r == nil)
      trace(names[0] == nil)
      trace(names[1] == nil)
      trace(names[2] == nil)
      trace(names[3] == nil)
      trace(names[0])
      trace(names[2])
      trace(after)
    }`
  const r = expectOk(src)
  assert.equal(data32(r, 0), 0, 's')
  assert.notEqual(data32(r, 4), 0, 't')
  assert.equal(data32(r, 8), 0, 'r')
  assert.equal(data32(r, 16), 0, 'names[1] is nil')
  assert.equal(data32(r, 24), 0, 'names[3] is missing, so zero')
  assert.equal(data32(r, 28), 7, 'the global after the array is where it should be')
  const m = run(src)
  assert.deepEqual(m.traceLog, ['1', '0', '1', '0', '1', '0', '1', 'a', 'c', '7'])
  assert.equal(ramString(m, ram32(m, BASE + 12)), 'a')
  assert.equal(ramString(m, ram32(m, BASE + 20)), 'c')
})

test('nil initialises locals that have a str or ref type', () => {
  assert.deepEqual(
    traces(`${DECLS}
      fn init() {
        let a: str = nil
        let c: ref P = nil
        trace(a == nil)
        trace(c == nil)
        a = "x"
        c = &p
        trace(a == nil)
        trace(c == nil)
        a = nil
        c = nil
        trace(a == nil)
        trace(c == nil)
        let d: ref P = (nil)
        trace(d == c)
      }`),
    ['1', '1', '0', '0', '1', '1', '1']
  )
})

test('nil is an argument and a result of functions that take or return a str or ref', () => {
  assert.deepEqual(
    traces(`${DECLS}
      fn is_none(t: ref P) -> bool { return t == nil }
      fn is_empty(t: str) -> bool { return t == nil }
      fn pick(i: int) -> ref P {
        if i < 0 { return nil }
        return &ps[i]
      }
      fn word(i: int) -> str {
        if i == 0 { return nil }
        return "word"
      }
      fn second(a: int, t: str, c: ref P, d: int) -> int {
        if t == nil && c == nil { return a + d }
        return 0
      }
      fn init() {
        trace(is_none(nil))
        trace(is_none(&p))
        trace(is_empty(nil))
        trace(is_empty("x"))
        trace(pick(-1) == nil)
        trace(pick(1) == nil)
        trace(word(0) == nil)
        trace(word(1) == nil)
        trace(none_s() == nil)
        trace(none_r() == nil)
        trace(keep_s(nil) == nil)
        trace(keep_r(nil) == nil)
        trace(keep_r(keep_r(nil)) == none_r())
        trace(second(40, nil, nil, 2))
      }`),
    ['1', '0', '1', '0', '1', '0', '1', '0', '1', '1', '1', '1', '1', '42']
  )
})

test('nil is the cell 0 when it is passed to a built-in that takes a str', () => {
  assert.deepEqual(sysArgs('fn init() { let l = len(nil)\n trace(l) }', 'len').args, [0])
  assert.deepEqual(sysArgs('fn init() { let c = char_at(nil, 3)\n trace(c) }', 'char_at').args, [0, 3])
  // 05-syscalls.md: len is 0 for null, char_at is 0 for null
  assert.deepEqual(traces('fn init() { trace(len(nil))\n trace(char_at(nil, 0))\n trace(len(nil) + 1) }'), ['0', '0', '1'])
})

test('nil compares with a str or a ref on either side of == and !=', () => {
  const cases = [
    // expression that is null, expression of the same type that is not
    ['s', 'names[1]'],
    ['r', 'links[1]'],
    ['p.name', 'ps[1].name'],
    ['p.next', 'ps[1].next'],
    ['none_s()', 'keep_s("x")'],
    ['none_r()', 'keep_r(&p)'],
    ['links[0].next', 'links[1].next'],
    ['ls', 'lt'],
    ['lr', 'lq'],
  ]
  const lines = []
  const expected = []
  for (const [none, some] of cases) {
    lines.push(
      `trace(${none} == nil)`, `trace(nil == ${none})`, `trace(${none} != nil)`, `trace(nil != ${none})`,
      `trace(${some} == nil)`, `trace(nil == ${some})`, `trace(${some} != nil)`, `trace(nil != ${some})`,
      `trace((nil) == (${none}))`
    )
    expected.push('1', '1', '0', '0', '0', '0', '1', '1', '1')
  }
  assert.deepEqual(
    traces(`${DECLS}
      fn init() {
        names[1] = "n"
        links[0] = &ps[0]
        links[1] = &ps[1]
        ps[1].name = "one"
        ps[1].next = &ps[2]
        let ls: str
        let lt = "t"
        let lr: ref P
        let lq = &ps[2]
        ${lines.join('\n        ')}
      }`),
    expected
  )
})

test('a comparison with nil is a bool like any other', () => {
  assert.deepEqual(
    traces(`${DECLS}
      fn init() {
        let none: bool = r == nil
        let both = r == nil && s == nil
        let either = nil != r || nil != s
        trace(none)
        trace(both)
        trace(either)
        if r == nil { trace("null") } else { trace("set") }
        r = &p
        if r != nil { trace("set") }
        trace(int(r == nil) + int(s == nil) * 10)
        let guard = 0
        while r != nil {
          r = nil
          guard += 1
        }
        trace(guard)
      }`),
    ['1', '1', '0', 'null', 'set', '10', '1']
  )
})

test('nil ends a chain of refs', () => {
  assert.deepEqual(
    traces(`
      struct Node { v: int, next: ref Node }
      var nodes: Node[5]
      var head: ref Node
      fn push(i: int, v: int) {
        nodes[i].v = v
        nodes[i].next = head
        head = &nodes[i]
      }
      fn total() -> int {
        let sum = 0
        let cur = head
        while cur != nil {
          sum += cur.v
          cur = cur.next
        }
        return sum
      }
      fn init() {
        trace(total())
        for i in 0..5 { push(i, (i + 1) * 10) }
        trace(total())
        head.next.next = nil
        trace(total())
        head = nil
        trace(total())
      }`),
    ['0', '150', '90', '0']
  )
})

test('nil is a constant expression', () => {
  // a constant may be declared as a str; its value may then be nil, and comparing
  // constant strs is itself constant, so all of this is known when the program is compiled
  const src = `
    const NONE: str = nil
    const WORD = "w"
    const A = NONE == nil
    const B = WORD == nil
    const C = nil != WORD
    const D = nil != NONE
    var sized: int[int(A) + int(B) * 4 + int(C) * 2 + int(D) * 8]
    var mark = 99
    var flag = A
    var s: str = NONE
    var names: str[2] = [NONE, WORD]
    fn init() {
      trace(A); trace(B); trace(C); trace(D)
      trace(flag)
      trace(s == nil)
      trace(names[0] == nil)
      trace(names[1] == WORD)
      trace(NONE == nil)
      for i in 0..6 step int(A) + int(C) { trace(i) }
      trace(len(NONE))
    }`
  const r = expectOk(src)
  // sized has 1 + 0 + 2 + 0 = 3 elements, so mark is at offset 12
  assert.equal(data32(r, 12), 99)
  assert.deepEqual(traces(src), ['1', '0', '1', '0', '1', '1', '1', '1', '1', '0', '2', '4', '0'])
})

test('reading through nil is not checked, like any null ref', () => {
  const m = run(`${DECLS}
    fn init() {
      poke(0, 0x21)
      trace(none_r().hp)
      let z: ref P = nil
      trace(z.hp)
      z.hp = 0x43
      trace(peek(0))
    }`)
  assert.equal(m.fault, null)
  assert.deepEqual(m.traceLog, ['33', '33', '67'])
})

test('worked example: every allowed place in one program', () => {
  // A struct is turned into a ref with & (§6: "`&target`: the address of a struct-typed
  // target, of type `ref S`"); §5: besides int to fix, "nothing else is implicit".
  assert.deepEqual(
    traces(`
      struct P { hp: int }
      var a: P
      var r: ref P
      var s: str = nil
      var names: str[2] = ["x", nil]
      fn pick(i: int) -> ref P {
        if i == 0 { return nil }
        return &a
      }
      fn is_none(p: ref P) -> bool { return p == nil }
      fn init() {
        trace(r == nil)
        trace(s == nil)
        trace(nil != s)
        trace(names[0] == nil)
        trace(names[1] == nil)
        trace(pick(0) == nil)
        trace(pick(1) == nil)
        r = &a
        trace(r != nil)
        r = nil
        trace(is_none(r))
        trace(is_none(nil))
        trace(len(nil))
      }`),
    ['1', '1', '0', '0', '1', '1', '0', '1', '1', '1', '0']
  )
})

// ---------------------------------------------------------------------------
// Where nil is not allowed: E_TYPE

test('nil cannot give a type to a declaration that has none', () => {
  expectErrorAt('fn init() {\n  let x = «nil»\n}', 'E_TYPE')
  expectError('fn init() {\n  let x = (nil)\n}', 'E_TYPE')
  expectErrorAt('var g = «nil»', 'E_TYPE')
  expectErrorAt('const N = «nil»', 'E_TYPE')
  // with a str or ref type it is fine
  expectOk('struct P { v: int }\nconst N: str = nil\nvar g: str = nil\nvar h: ref P = nil\nfn init() {\n  let x: str = nil\n  let y: ref P = nil\n  trace(x == N || y == h || g == nil)\n}')
})

test('nil == nil and nil != nil are E_TYPE', () => {
  expectErrorLine('fn init() {\n  trace(nil == nil)\n}', 'E_TYPE', 2)
  expectErrorLine('fn init() {\n  let t = nil != nil\n}', 'E_TYPE', 2)
  expectErrorLine('fn init() {\n  if (nil) == (nil) { }\n}', 'E_TYPE', 2)
  expectErrorLine('const T = nil == nil', 'E_TYPE', 1)
})

test('nil is not a number, a bool, a struct or an array', () => {
  const pre = `${DECLS}fn init() {\n`
  const line = pre.split('\n').length
  for (const stmt of [
    'let x = nil + 1',
    'let x = 1 + nil',
    'let x = nil - nil',
    'let x = nil * 2',
    'let x = -nil',
    'let x = !nil',
    'let x = ~nil',
    'let x = nil & 1',
    'let x = nil << 1',
    'let x = nil < s',
    'let x = s >= nil',
    'let x = r > nil',
    'let x = nil && true',
    'let x = false || nil',
    'if nil { }',
    'while nil { }',
    'for i in nil..3 { }',
    'for i in 0..nil { }',
    'let x = ints[nil]',
    'let x = int(nil)',
    'let x = fix(nil)',
    'let x = bits(nil)',
    'let x = from_bits(nil)',
    'let x: int = nil',
    'let x: fix = nil',
    'let x: bool = nil',
    'n = nil',
    'f = nil',
    'b = nil',
    'by = nil',
    'ints[0] = nil',
    'q.v = nil',
    'p.hp = nil',
    'n += nil',
    's += nil',
    'r += nil',
    'takei(nil)',
    'let x = abs(nil)',
    'let x = max(nil, 1)',
    'plot(nil, 0, 1)',
    'plot(0, 0, nil)',
    'print("a", 0, nil, 1)',
    'let x = char_at("a", nil)',
    'let x = n == nil',
    'let x = nil == 1',
    'let x = nil != 1.5',
    'let x = b == nil',
    'let x = nil != true',
    'let x = by == nil',
    'let x = ints[0] != nil',
    'let x = p == nil',
    'let x = nil == ps',
    'let x = nil.hp',
    'let x = nil[0]',
    'let x = &nil',
    'nil.hp = 1',
  ]) {
    expectErrorLine(`${pre}  ${stmt}\n}`, 'E_TYPE', line)
  }
})

test('a built-in that picks its variant from the first argument cannot take nil there', () => {
  // trace and print accept an int, a fix or a str: nothing says which a bare nil would be
  expectErrorAt('fn init() {\n  trace(«nil»)\n}', 'E_TYPE')
  expectErrorAt('fn init() {\n  print(«nil», 0, 0, 1)\n}', 'E_TYPE')
  expectErrorAt('fn init() {\n  print(«nil», 0, 0)\n}', 'E_TYPE')
  // a str that happens to be nil is fine
  assert.deepEqual(traces('fn none() -> str { return nil }\nfn init() {\n  trace(none())\n  trace(print(none(), 5, 0, 1))\n}'), ['', '5'])
})

test('nil does not fit a global, element, constant or result of another type', () => {
  expectErrorAt('var n: int = «nil»', 'E_TYPE')
  expectErrorAt('var f: fix = «nil»', 'E_TYPE')
  expectErrorAt('var b: bool = «nil»', 'E_TYPE')
  expectErrorAt('var by: byte = «nil»', 'E_TYPE')
  expectErrorAt('const N: int = «nil»', 'E_TYPE')
  expectErrorAt('const N: bool = «nil»', 'E_TYPE')
  expectErrorAt('var a: int[2] = [1, «nil»]', 'E_TYPE')
  expectErrorAt('var a: byte[2] = [«nil»]', 'E_TYPE')
  expectErrorAt('var a: bool[3] = [true, «nil», false]', 'E_TYPE')
  expectErrorAt('var a: fix[1] = [«nil»]', 'E_TYPE')
  expectErrorAt('fn f() -> int {\n  return «nil»\n}', 'E_TYPE')
  expectErrorAt('fn f() -> fix {\n  return «nil»\n}', 'E_TYPE')
  expectErrorAt('fn f() -> bool {\n  return «nil»\n}', 'E_TYPE')
  // 04 §4: "`return expr` in a function with no result … [is] `E_TYPE`"
  expectErrorLine('fn f() {\n  return nil\n}', 'E_TYPE', 2)
})

test('the diagnostic for a misplaced nil points at the nil', () => {
  expectErrorAt('fn init() {\n  let x = 1 + «nil»\n}', 'E_TYPE')
  expectErrorAt('fn init() {\n  let x = «nil» + 1\n}', 'E_TYPE')
  expectErrorAt('fn init() {\n  let b = true\n  b = «nil»\n}', 'E_TYPE')
  expectErrorAt('fn init() {\n  let x: int = «nil»\n}', 'E_TYPE')
  expectErrorAt('fn takei(i: int) { }\nfn init() {\n  takei(«nil»)\n}', 'E_TYPE')
  expectErrorAt('fn init() {\n  let x = abs(«nil»)\n}', 'E_TYPE')
  expectErrorAt('fn init() {\n  if «nil» { }\n}', 'E_TYPE')
  expectErrorAt('var n = 0\nfn init() {\n  let t = n == «nil»\n}', 'E_TYPE')
  expectErrorAt('var n = 0\nfn init() {\n  let t = «nil» != n\n}', 'E_TYPE')
})

test('where an array size or a step must be a constant int, nil is an error', () => {
  // "anywhere else … it is E_TYPE"; §4 also calls a size or step that is not a constant int E_CONST
  expectErrorOneOf('var a: int[nil]', ['E_TYPE', 'E_CONST'])
  expectErrorOneOf('fn init() {\n  for i in 0..3 step nil { }\n}', ['E_TYPE', 'E_CONST'])
})

test('nil is not a target and not a statement', () => {
  // 04 §4: a literal "is not a target (E_LVALUE)"; §2: nil anywhere else is E_TYPE
  expectErrorOneOf('fn init() {\n  nil = 1\n}', ['E_LVALUE', 'E_TYPE'])
  expectErrorOneOf('var s: str\nfn init() {\n  nil = s\n}', ['E_LVALUE', 'E_TYPE'])
  expectErrorOneOf('fn init() {\n  nil += 1\n}', ['E_LVALUE', 'E_TYPE'])
  // 04 §4: "An expression statement must be a function call (E_SYNTAX otherwise)"
  expectErrorLine('fn init() {\n  nil\n}', 'E_SYNTAX', 2)
  // the grammar has no call on nil
  expectErrorLine('fn init() {\n  nil()\n}', 'E_SYNTAX', 2)
  expectErrorLine('fn init() {\n  let x: str = nil(1)\n}', 'E_SYNTAX', 2)
})

test('one misplaced nil gives one diagnostic, and the rest of the program is still checked', () => {
  const src = [
    'fn init() {',
    '  let x = nil', // 2
    '  let y = x', // x has no type: no second error
    '  let z: int = 1.5', // 4
    '  trace(nil == nil)', // 5
    '  trace(nope)', // 6
    '}',
  ].join('\n')
  assert.deepEqual(
    errorsOf(src).map((e) => [e.code, e.line]),
    [['E_TYPE', 2], ['E_TYPE', 4], ['E_TYPE', 5], ['E_UNDEFINED', 6]]
  )
})
