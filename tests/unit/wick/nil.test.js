// Unit tests for nil in the Wick compiler (docs/spec/04-wick.md §2): the token and the
// syntax node, how the checker gives it the type that is expected in its place, the
// code and data it compiles to, and the wording and position of its diagnostics.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lex, KEYWORDS } from '../../../src/wick/lexer.js'
import { parse } from '../../../src/wick/parser.js'
import { good, errors, codes, rejects, warnings, asm, asmOf, out } from './_util.js'

const DECLS = `
struct P { hp: int, name: str, next: ref P }
var p: P
var r: ref P
var s: str
var n: int
var names: str[2]
var refs: ref P[2]
fn takes(t: str) { }
fn takep(t: ref P) { }
fn takei(i: int) { }
`
const inFn = (stmts) => `${DECLS}fn init() {\n${stmts}\n}\n`
const LINE = DECLS.split('\n').length + 1 // the first line of the body
const message = (src) => errors(src)[0].message

// --- lexer and parser --------------------------------------------------------

test('nil is a keyword token and a primary expression', () => {
  assert.ok(KEYWORDS.has('nil'))
  const toks = lex('x = nil').tokens.filter((t) => t.t !== 'eof').map((t) => `${t.t}:${t.v}`)
  assert.deepEqual(toks, ['id:x', 'op:=', 'kw:nil'])
  const parsed = parse(lex('fn f() { let v: str = nil\n let w = a == (nil) }').tokens, [])
  assert.deepEqual(parsed.errors, [])
  const [first, second] = parsed.ast.decls[0].body.stmts
  assert.deepEqual(first.init, { kind: 'Nil', line: 1, col: 23 })
  assert.equal(second.init.right.kind, 'Nil')
  assert.equal(second.init.right.paren, true)
})

test('nil cannot be a name, be called, or stand alone', () => {
  for (const [src, at] of [
    ['fn f() { let nil = 1 }', '1:14'],
    ['var nil = 1', '1:5'],
    ['const nil = 1', '1:7'],
    ['fn nil() { }', '1:4'],
    ['fn f(nil: int) { }', '1:6'],
    ['struct nil { x: int }', '1:8'],
    ['struct P { nil: int }', '1:12'],
    ['fn f() { for nil in 0..3 { } }', '1:14'],
    ['fn f() { let x = a.nil }', '1:20'],
    ['var r: ref nil', '1:12'],
    ['fn f() { nil }', '1:10'],
    ['fn f() { nil() }', '1:10'],
  ]) {
    rejects(src, 'E_SYNTAX', at)
  }
  assert.match(message('fn f() { let nil = 1 }'), /'nil' is a keyword and cannot be used as a name/)
})

// --- what it compiles to ------------------------------------------------------

test('nil is the cell 0 with the type of the place it fills', () => {
  assert.deepEqual(asm('struct P { v: int }\nvar r: ref P\nvar s: str\nfn init() { r = nil\n s = nil }'), [
    'ENTER 0', 'PUSH8 0', 'STG32 0x8000', 'PUSH8 0', 'STG32 0x8004', 'PUSH8 0', 'RET',
  ])
  assert.deepEqual(asm('struct P { v: int }\nvar r: ref P\nfn f() -> bool { return r == nil }'), [
    'ENTER 0', 'LDG32 0x8000', 'PUSH8 0', 'EQ', 'RET',
  ])
  // operands stay in source order
  assert.deepEqual(asm('struct P { v: int }\nvar r: ref P\nfn f() -> bool { return nil != r }'), [
    'ENTER 0', 'PUSH8 0', 'LDG32 0x8000', 'NE', 'RET',
  ])
  assert.deepEqual(asmOf('fn f(s: str) -> ref P {\n let t: str = nil\n if s == t { return nil }\n return nil\n}\nstruct P { v: int }', 'f'), [
    'ENTER 1', 'PUSH8 0', 'STORE 1', 'LOAD 0', 'LOAD 1', 'EQ', 'JZ 0x0011', 'PUSH8 0', 'RET', 'PUSH8 0', 'RET',
  ])
  assert.deepEqual(asm('fn init() { trace(len(nil)) }'), ['ENTER 0', 'PUSH8 0', 'SYS len', 'SYS trace_int', 'DROP', 'PUSH8 0', 'RET'])
})

test('nil is a constant: comparisons with it fold, and it initialises data', () => {
  // NONE == nil is known, "a" == nil is known: only the branches that run are compiled
  assert.deepEqual(
    asm('const NONE: str = nil\nfn init() {\n if NONE == nil { trace(1) } else { trace(2) }\n if "a" == nil { trace(3) }\n if nil != "a" { trace(4) }\n}'),
    ['ENTER 0', 'PUSH8 1', 'SYS trace_int', 'DROP', 'PUSH8 4', 'SYS trace_int', 'DROP', 'PUSH8 0', 'RET']
  )
  const r = good('var s = "a"\nconst NONE: str = nil\nvar t: str = nil\nvar names: str[3] = [nil, "c"]\nvar u: str = NONE\nfn init() { trace("b") }')
  // s → "a"; t nil; names = [nil, "c", nil]; u nil; then the strings a, c, b
  assert.deepEqual(Array.from(r.data), [
    24, 128, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 26, 128, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 97, 0, 99, 0, 98, 0,
  ])
  assert.deepEqual(r.debug.consts, [{ name: 'NONE', type: 'str', value: 0 }])
  // a program whose only initial values are nil needs no data at all
  assert.deepEqual(Array.from(good('struct P { v: int }\nvar r: ref P = nil\nvar s: str = nil').data).filter((b) => b !== 0), [])
})

test('nil runs: assignments, arguments, results and comparisons', () => {
  assert.deepEqual(
    out(`${DECLS}
      fn pick(i: int) -> ref P {
        if i == 0 { return nil }
        return &p
      }
      fn word(i: int) -> str {
        if i == 0 { return nil }
        return "w"
      }
      fn init() {
        trace(r == nil); trace(nil == s)
        r = pick(1); s = word(1)
        trace(r != nil); trace(nil != s)
        r = pick(0); s = word(0)
        trace(r == nil && s == nil)
        p.next = &p; p.name = "n"; names[1] = "x"; refs[1] = &p
        p.next = nil; p.name = nil; names[1] = nil; refs[1] = nil
        trace(p.next == nil && p.name == nil && names[1] == nil && refs[1] == nil)
        let a: str = nil
        let b: ref P = nil
        trace(a == s); trace(b == r)
        takes(nil); takep(nil)
        trace(len(nil) + char_at(nil, 0))
      }`),
    ['1', '1', '1', '1', '1', '1', '1', '1', '0']
  )
})

// --- diagnostics ----------------------------------------------------------------

test('a nil that is assigned, passed or returned where another type is expected', () => {
  const cases = [
    ['let x: int = nil', 16, /cannot assign nil to int variable 'x'; nil is only the null str or ref; for a number write 0/],
    ['let x: bool = nil', 17, /cannot assign nil to bool variable 'x'; nil is only the null str or ref; for a bool write false/],
    ['n = nil', 7, /cannot assign nil to int variable 'n'; nil is only the null str or ref; for a number write 0/],
    ['p.hp = nil', 10, /cannot assign nil to int field 'hp'; nil is only the null str or ref/],
    ['takei(nil)', 9, /argument 1 of takei \('i'\) must be an int, but this is nil; nil is only the null str or ref/],
    ['plot(1, nil, 2)', 11, /argument 2 of plot \('y'\) must be a number \(int or fix\), but this is nil; nil is only the null str or ref/],
    ['clear(nil)', 9, /argument 1 of clear \('c'\) must be an int, but this is nil/],
  ]
  for (const [stmt, col, pattern] of cases) {
    const e = rejects(inFn(`  ${stmt}`), 'E_TYPE', `${LINE}:${col}`)
    assert.match(e.message, pattern)
    assert.equal(errors(inFn(`  ${stmt}`)).length, 1, stmt)
  }
  assert.match(rejects('fn f() -> int { return nil }', 'E_TYPE', '1:24').message, /returns an int, but this value is nil; nil is only the null str or ref; for a number write 0/)
  assert.match(rejects('fn f() { return nil }', 'E_TYPE', '1:17').message, /has no result, so it cannot return a value/)
  assert.match(rejects('var n: int = nil', 'E_TYPE', '1:14').message, /cannot initialise int variable 'n' with nil; nil is only the null str or ref/)
  assert.match(rejects('const N: fix = nil', 'E_TYPE', '1:16').message, /constant 'N' is declared as fix, but its value is nil/)
  assert.match(rejects('var a: int[2] = [1, nil]', 'E_TYPE', '1:21').message, /element 1 of 'a' must be an int, but this is nil/)
})

test('a nil with nothing to take its type from says how to give it one', () => {
  assert.match(rejects('fn init() { let x = nil }', 'E_TYPE', '1:21').message, /nil has no type of its own, so the type of 'x' cannot be worked out.*'let x: str = nil' or 'let x: ref S = nil'/)
  assert.match(rejects('var g = nil', 'E_TYPE', '1:9').message, /type of 'g' cannot be worked out.*'var g: str = nil' or 'var g: ref S = nil'/)
  assert.match(rejects('const N = nil', 'E_TYPE', '1:11').message, /type of constant 'N' cannot be worked out.*'const N: str = nil'/)
  assert.match(rejects('fn init() { trace(nil) }', 'E_TYPE', '1:19').message, /first argument of trace must be an int, a fix or a str, but this is nil; nil has no type of its own, so trace cannot tell which/)
  assert.match(rejects('fn init() { print(nil, 0, 0, 1) }', 'E_TYPE', '1:19').message, /print cannot tell which/)
  // the name it failed to type is not reported a second time
  assert.deepEqual(codes('fn init() { let x = nil\n let y = x\n trace(y) }'), ['E_TYPE@1:21'])
  assert.deepEqual(codes('const N = nil\nvar g = N\nfn init() { trace(N) }'), ['E_TYPE@1:11'])
})

test('a nil in a comparison says what it can be compared with', () => {
  assert.match(rejects('fn init() { let t = nil == nil }', 'E_TYPE', '1:25').message, /'nil == nil' compares nothing with nothing.*compare a str or a ref with nil/)
  assert.match(rejects('fn init() { let t = nil != nil }', 'E_TYPE', '1:25').message, /'nil != nil'/)
  assert.match(rejects(inFn('  let t = n == nil'), 'E_TYPE', `${LINE}:16`).message, /nil can only be compared with a str or a ref, but the other side of '==' is an int; compare a number with 0/)
  assert.match(rejects(inFn('  let t = nil != true'), 'E_TYPE', `${LINE}:11`).message, /the other side of '!=' is a bool; a bool is already true or false/)
  // a whole struct is not a ref: the usual message, once
  assert.deepEqual(codes(inFn('  let t = p == nil')), [`E_TYPE@${LINE}:11`])
  assert.match(message(inFn('  let t = p == nil')), /whole P struct.*&p/)
  // ordering never accepts nil
  assert.match(rejects(inFn('  let t = s < nil'), 'E_TYPE', `${LINE}:15`).message, /nil cannot be used here/)
})

test('a nil anywhere else names the places where it is allowed', () => {
  const allowed = /it can only be assigned, passed or returned where a str or a ref is expected, or compared with one using == or !=/
  for (const [stmt, col] of [
    ['let x = nil + 1', 11],
    ['let x = 1 + nil', 15],
    ['let x = -nil', 12],
    ['let x = !nil', 12],
    ['if nil { }', 6],
    ['while nil { }', 9],
    ['for i in nil..3 { }', 12],
    ['for i in 0..3 step nil { }', 22],
    ['let x = names[nil]', 17],
    ['let x = int(nil)', 15],
    ['s += nil', 8],
    ['let x = nil.hp', 11],
    ['let x = nil[0]', 11],
    ['let x = &nil', 12],
    ['nil.hp = 1', 3],
  ]) {
    const e = rejects(inFn(`  ${stmt}`), 'E_TYPE', `${LINE}:${col}`)
    assert.match(e.message, allowed, stmt)
    assert.equal(errors(inFn(`  ${stmt}`)).length, 1, stmt)
  }
  assert.match(rejects('var a: int[nil]', 'E_TYPE', '1:12').message, allowed)
  assert.match(rejects(inFn('  nil = 1'), 'E_LVALUE', `${LINE}:3`).message, /cannot assign to nil/)
})

test('readings: no ref constants, no list of initial values for an array of refs', () => {
  // 04 §3: "const NAME = constexpr // type inferred: int, fix or bool" (str by its own
  // sentence); "var name: T[N] = [c0, c1, …] // array of int/fix/bool/byte/str"
  assert.deepEqual(codes('struct P { v: int }\nconst R: ref P = nil'), ['E_TYPE@2:10'])
  const e = rejects('struct P { v: int }\nvar rs: ref P[2] = [nil, nil]', 'E_TYPE', '2:20')
  assert.match(e.message, /only arrays of int, fix, bool, byte or str.*an array of refs starts out all nil/)
  good('struct P { v: int }\nvar r: ref P = nil\nvar rs: ref P[2]\nconst NONE: str = nil')
})

test('nil does not hide or cause other diagnostics', () => {
  assert.deepEqual(codes('fn takes(s: str) { }\nfn init() { takes(nil, nil) }'), ['E_ARGS@2:13'])
  assert.deepEqual(codes('fn init() { nope(nil) }'), ['E_UNDEFINED@1:13'])
  assert.deepEqual(codes('fn f(p: ref Nope) { }\nfn init() { f(nil) }'), ['E_UNDEFINED@1:9'])
  assert.deepEqual(codes('fn init() { char_at(nil, nope) }'), ['E_UNDEFINED@1:26'])
  assert.deepEqual(codes('struct P { v: int }\nvar p: P\nfn init() { p = nil }'), ['E_LVALUE@3:13'])
  assert.deepEqual(codes('fn init() {\n let a = nil + 1\n let b: int = nil\n let c = nil == nil\n}'), ['E_TYPE@2:10', 'E_TYPE@3:15', 'E_TYPE@4:14'])
  // an unused local that holds nil is still an unused local
  assert.deepEqual(warnings('fn init() { let x: str = nil }'), ['W_UNUSED@1:17'])
  assert.deepEqual(warnings('var s: str\nfn init() { if s == nil { trace(1) } }'), [])
})
