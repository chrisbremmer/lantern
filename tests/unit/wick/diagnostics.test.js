// Unit tests for the Wick compiler's diagnostics (docs/spec/04-wick.md §8): codes,
// positions, wording, reporting several independent errors in source order, not
// reporting follow-on errors, and never throwing.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compile, errors, codes, rejects } from './_util.js'

const KNOWN_CODES = new Set([
  'E_SYNTAX', 'E_UNDEFINED', 'E_REDEFINED', 'E_TYPE', 'E_ARGS', 'E_CONST', 'E_LVALUE', 'E_CONTROL', 'E_ENTRY', 'E_LIMIT',
])

/** Check that a compile result is well formed whatever the input was. */
function wellFormed(src, r) {
  const label = JSON.stringify(String(src).slice(0, 80))
  assert.equal(typeof r.ok, 'boolean', label)
  if (r.ok) {
    assert.ok(r.code instanceof Uint8Array && r.data instanceof Uint8Array, label)
    assert.ok(Array.isArray(r.warnings), label)
    return
  }
  assert.ok(Array.isArray(r.errors) && r.errors.length > 0, label)
  const lineCount = String(src ?? '').split('\n').length
  let prev = null
  for (const e of r.errors) {
    assert.ok(KNOWN_CODES.has(e.code), `${label}: unexpected code ${e.code}: ${e.message}`)
    assert.ok(typeof e.message === 'string' && e.message.length > 10, label)
    assert.ok(Number.isInteger(e.line) && e.line >= 1 && e.line <= lineCount, `${label}: line ${e.line}`)
    assert.ok(Number.isInteger(e.col) && e.col >= 1, `${label}: col ${e.col}`)
    if (prev) assert.ok(e.line > prev.line || (e.line === prev.line && e.col >= prev.col), `${label}: source order`)
    prev = e
  }
}

test('every diagnostic has a code, a message and a position on the offending token', () => {
  const cases = [
    // [source, code, line:col]
    ['fn init() {\n  let a = 1\n  let b = nope\n}', 'E_UNDEFINED', '3:11'],
    ['fn init() {\n  nope(1)\n}', 'E_UNDEFINED', '2:3'],
    ['var p: Thing', 'E_UNDEFINED', '1:8'],
    ['struct P { x: int }\nvar p: P\nfn init() {\n  p.x = p.why\n}', 'E_UNDEFINED', '4:11'],
    ['fn init() {\n  let x: int = 1.5\n}', 'E_TYPE', '2:16'],
    ['fn init() {\n  let s = 1 +\n    "a"\n}', 'E_TYPE', '3:5'],
    ['fn init() {\n  if 1 { }\n}', 'E_TYPE', '2:6'],
    ['fn init() {\n  let b = true == 1\n}', 'E_TYPE', '2:16'],
    ['fn f(a: int) -> int { return a }\nfn init() {\n  f(1,\n    2)\n}', 'E_ARGS', '3:3'],
    ['fn init() {\n  plot(1, 2)\n}', 'E_ARGS', '2:3'],
    ['const N = 1\nfn init() {\n  N = 2\n}', 'E_LVALUE', '3:3'],
    ['fn init() {\n  3 = 2\n}', 'E_LVALUE', '2:3'],
    ['fn init() {\n  if true { break }\n}', 'E_CONTROL', '2:13'],
    ['\n\nfn update(dt: fix) { }', 'E_ENTRY', '3:4'],
    ['const A = 1\nconst X = A / (A - 1)', 'E_CONST', '2:16'],
    ['var a: int[2 - 2]', 'E_CONST', '1:12'],
    ['fn init() {\n  for i in 0..4 step 1 - 1 { }\n}', 'E_CONST', '2:22'],
    ['var x = 1\nvar x = 2', 'E_REDEFINED', '2:5'],
    ['fn init() {\n  let a = 1\n  let a = 2\n}', 'E_REDEFINED', '3:7'],
    ['fn init() {\n  trace(1\n}', 'E_SYNTAX', '3:1'],
    ['fn init() {\n  let x = 1 let y = 2\n}', 'E_SYNTAX', '2:13'],
    ['fn init() {\n  let x = 1 @ 2\n}', 'E_SYNTAX', '2:13'],
    ['fn init() {\n  trace("abc)\n}', 'E_SYNTAX', '2:9'],
    ['var big: int[9000]', 'E_LIMIT', '1:5'],
  ]
  for (const [src, code, at] of cases) rejects(src, code, at)
})

test('messages say what is wrong in plain words and suggest the obvious fix', () => {
  const message = (src) => errors(src)[0].message
  assert.match(message('var lives = 3\nfn init() { lives = 1.5 }'), /cannot assign fix to int variable 'lives'; wrap the value in int\(\.\.\.\) to round it down/)
  assert.match(message('fn init() { clear(1.5) }'), /argument 1 of clear \('c'\) must be an int, but this is a fix.*int\(\.\.\.\)/)
  assert.match(message('fn init() { if 1 { } }'), /condition of an if must be a bool, but this is an int.*!= 0/)
  assert.match(message('fn init() { let x = 1 && 2 }'), /'&&' needs a bool.*use '&'/)
  assert.match(message('fn init() { let x = !5 }'), /'!' needs a bool, but this is an int.*== 0/)
  assert.match(message('fn init() { plot(1, 2) }'), /plot takes 3 arguments, but 2 were given.*plot\(x, y, c\)/)
  assert.match(message('fn init() { sprite(1) }'), /sprite takes 3 to 6 arguments, but 1 was given.*sprite\(n, x, y, flip = 0, w = 1, h = 1\)/)
  assert.match(message('fn f(a: int, b: fix) { }\nfn init() { f() }'), /f takes 2 arguments, but none were given.*f\(a: int, b: fix\)/)
  assert.match(message('const N = 1\nfn init() { N = 2 }'), /'N' is a constant.*'var'/)
  assert.match(message('var a: int[4]\nfn init() { let x = a }'), /whole array \(int\[4\]\).*a\[0\]/)
  assert.match(message('struct P { v: int }\nvar p: P\nfn f(q: ref P) { }\nfn init() { f(p) }'), /take a ref with &p/)
  assert.match(message('fn init() { let b: byte = 1 }'), /cannot be a byte; use int/)
  assert.match(message('struct P { v: int }\nfn f(p: P) { }'), /use 'ref P' instead/)
  assert.match(message('fn init() { let a = 1 let b = 2 }'), /new line or ';' between statements/)
  assert.match(message('fn init() { let while = 1 }'), /'while' is a keyword and cannot be used as a name/)
  assert.match(message('fn init() { x == 5 }'), /use '=' instead of '=='/)
  assert.match(message('fn init() { var x = 5 }'), /use 'let' for a local/)
  assert.match(message('let x = 5'), /use 'var' for a global/)
  assert.match(message('fn update(x: int) { }'), /declare it as 'fn update\(\)'/)
  assert.match(message('fn sin() { }'), /'sin' is a built-in function/)
  assert.match(message('const BTN_A = 9'), /'BTN_A' is a built-in constant/)
  assert.match(message('fn init() { break }'), /'break' can only be used inside a loop/)
  assert.match(message('fn f() { return 1 }'), /has no result.*-> int/)
  assert.match(message('fn f() { }\nfn init() { let x = f() }'), /'f' does not return a value/)
  assert.match(message('const X = 1 / 0'), /division by zero in a constant expression/)
  assert.match(message('const X = 4294967296'), /too large; the largest is 4294967295/)
  assert.match(message('var n = 2\nvar a: int[n]'), /'n' is a variable.*constant/)
  assert.match(message('fn init() { trace("abc) }'), /string is never closed/)
  assert.match(message('fn init() { let b = 1 < 2 < 3 }'), /cannot be chained.*&&/)
  assert.match(message('fn init() {\n  if true\n  {\n  }\n}'), /'\{' must be on the same line/)
  assert.match(message('fn init() { let x = (1 + 2\n trace(x) }'), /expected '\)' to close the '\(' at line 1, column 21/)
  assert.match(message('struct A { a: A }'), /cannot contain itself; use 'ref A'/)
  assert.match(message('var a: int[4]\nfn init() { a = 1 }'), /whole array.*a\[0\] =/)
  assert.match(message('fn init() { print_int(1, 0, 0, 0) }'), /call print\(\.\.\.\) instead/)
})

test('independent errors are all reported, in source order', () => {
  const src = `var a: Thing
const K = 1 / 0
fn one() { x = 1 }
fn two() -> int { return 1.5 }
fn three() { break }
fn four() { plot(1) }
fn five() { K = 2 }
fn update(n: int) { }
fn six() { let v = 1 let w = 2 }
fn sin() { }
`
  // (five() is quiet on purpose: K failed to evaluate, so uses of it are not judged)
  assert.deepEqual(codes(src), [
    'E_UNDEFINED@1:8',
    'E_CONST@2:15',
    'E_UNDEFINED@3:12',
    'E_TYPE@4:26',
    'E_CONTROL@5:14',
    'E_ARGS@6:13',
    'E_ENTRY@8:4',
    'E_SYNTAX@9:22',
    'E_REDEFINED@10:4',
  ])
})

test('syntax errors and semantic errors are reported together', () => {
  assert.deepEqual(codes('fn a() { let x = }\nfn b() { y = 1 }\nfn c() { 1 + }\nfn d() { let z: int = true }'), [
    'E_SYNTAX@1:18',
    'E_UNDEFINED@2:10',
    'E_SYNTAX@3:14',
    'E_TYPE@4:23',
  ])
})

test('one mistake gives one diagnostic: no follow-on errors', () => {
  // an undefined name used in a larger expression
  assert.deepEqual(codes('fn init() { let x = nope + 1\n let y = x * 2\n trace(y) }'), ['E_UNDEFINED@1:21'])
  // a broken initialiser does not make later uses of the variable fail
  assert.deepEqual(codes('fn init() { let x = 1 +* 2\n trace(x + 1) }'), ['E_SYNTAX@1:24'])
  // a declaration with a bad type or value
  assert.deepEqual(codes('var a: Thing\nfn init() { a.x = 1\n trace(a) }'), ['E_UNDEFINED@1:8'])
  assert.deepEqual(codes('const K = nope\nvar a: int[K]\nfn init() { a[0] = K }'), ['E_UNDEFINED@1:11'])
  assert.deepEqual(codes('var v: = 3\nfn init() { v = 4 }'), ['E_SYNTAX@1:8'])
  // a function whose header does not parse can still be called
  assert.deepEqual(codes('fn helper( { }\nfn init() { helper(1, 2) }'), ['E_SYNTAX@1:12'])
  // a struct that does not parse
  assert.deepEqual(codes('struct P { x }\nvar p: P\nfn init() { p.x = 1 }'), ['E_SYNTAX@1:14'])
  // wrong argument count: the arguments themselves are not complained about again
  assert.deepEqual(codes('fn init() { plot(1.5, 2) }'), ['E_ARGS@1:13'])
  // a type error inside an argument is reported once
  assert.deepEqual(codes('fn init() { trace(1 + true) }'), ['E_TYPE@1:23'])
  assert.deepEqual(codes('fn init() { let x: bool = !(1 + "a") }'), ['E_TYPE@1:33'])
  // a call to a function with no result inside an expression
  assert.deepEqual(codes('fn f() { }\nfn init() { let x = f() + 1\n trace(x) }'), ['E_TYPE@2:21'])
  // the same lexical problem is not reported again by the parser
  assert.deepEqual(codes('fn init() { let x = 1 @ 2\n trace(x) }'), ['E_SYNTAX@1:23'])
  assert.deepEqual(codes('fn init() {\n  trace("abc)\n  trace(1)\n}'), ['E_SYNTAX@2:9'])
  assert.deepEqual(codes('/* never closed\nfn init() { }'), ['E_SYNTAX@1:1'])
  // an unclosed block is reported once even when several blocks are open
  assert.deepEqual(codes('fn init() {\n  if true {\n    while true {\n'), ['E_SYNTAX@4:1'])
})

test('an unfinished expression does not swallow the next statement', () => {
  assert.deepEqual(codes('fn init() {\n  let a = (1 +\n  let b = 2\n  trace(a + b + c)\n}'), ['E_SYNTAX@3:3', 'E_UNDEFINED@4:17'])
  assert.deepEqual(codes('fn init() {\n  foo(1,\n  return\n}\nfn other() { y = 1 }'), ['E_SYNTAX@3:3', 'E_UNDEFINED@5:14'])
})

test('duplicate diagnostics are removed and the list is capped', () => {
  const many = Array.from({ length: 500 }, (_, i) => `fn f${i}() { nope${i} = 1 }`).join('\n')
  const list = errors(many)
  assert.equal(list.length, 100)
  assert.ok(list.every((e) => e.code === 'E_UNDEFINED'))
  assert.deepEqual(list.map((e) => e.line), Array.from({ length: 100 }, (_, i) => i + 1))
})

// --- never throws ------------------------------------------------------------

const VALID = `const MAX = 8
struct Spark { x: fix, y: fix, vy: fix, alive: bool, kind: byte }
var sparks: Spark[MAX]
var score = 0
var names: str[2] = ["a", "b"]

fn spawn(x: fix, y: fix) -> ref Spark {
  for i in 0..MAX {
    let s = &sparks[i]
    if !s.alive {
      s.x = x; s.y = y
      s.vy = -1.5
      s.alive = true
      return s
    }
  }
  return &sparks[0]
}

fn update() {
  if pressed(BTN_A) && score < 100 || held(BTN_B, 1) { spawn(96, 120).kind = 3 }
  for i in 0..MAX step 2 {
    let s = &sparks[i]
    if s.alive {
      s.y += s.vy * 0.5
      if s.y < 0 { s.alive = false; score += 1 } else if s.y > 200 { continue }
    }
  }
  let n = 0
  while n < 3 { n += 1 }
  loop { n -= 1
    if n <= 0 { break } }
}

fn draw() {
  clear(0)
  /* block
     comment */
  for i in 0..MAX {
    if sparks[i].alive { plot(sparks[i].x, sparks[i].y, 6 + (i & 1)) }
  }
  print(score, 2, 2, 5)
  print(names[score % 2], 2, 12, 'A' >> 4)
}
`

test('the reference program for the robustness tests is valid', () => {
  const r = compile(VALID)
  assert.equal(r.ok, true, JSON.stringify(r.errors))
})

test('every prefix of a valid program gives a well-formed result', () => {
  for (let n = 0; n <= VALID.length; n++) {
    const src = VALID.slice(0, n)
    wellFormed(src, compile(src))
  }
})

test('every single-character deletion gives a well-formed result', () => {
  for (let n = 0; n < VALID.length; n++) {
    const src = VALID.slice(0, n) + VALID.slice(n + 1)
    wellFormed(src, compile(src))
  }
})

test('random edits give well-formed results', () => {
  let seed = 987654321
  const rnd = (n) => {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    return (seed >>> 0) % n
  }
  const junk = ['(', ')', '{', '}', '[', ']', '"', "'", ';', '\n', ' ', '=', '+', '-', '.', '..', ',', ':', '&', '!', '/*', '*/', '//',
    'fn ', 'let ', 'var ', 'if ', 'else ', 'for ', 'in ', 'ref ', 'int', '0', '1.5', 'x', '@', '\\', '\t', 'é', '\u0000']
  for (let round = 0; round < 1500; round++) {
    let src = VALID
    const edits = 1 + rnd(4)
    for (let e = 0; e < edits; e++) {
      const at = rnd(src.length + 1)
      const kind = rnd(3)
      if (kind === 0) src = src.slice(0, at) + junk[rnd(junk.length)] + src.slice(at)
      else if (kind === 1) src = src.slice(0, at) + src.slice(at + 1 + rnd(6))
      else {
        const other = rnd(src.length)
        const len = 1 + rnd(12)
        src = src.slice(0, at) + src.slice(other, other + len) + src.slice(at)
      }
    }
    wellFormed(src, compile(src))
  }
})

test('junk and unusual inputs', () => {
  const inputs = ['', ' ', '\n\n', '}', '{', ')', 'fn', 'fn (', 'fn f', 'fn f(', 'fn f()', 'fn f() {', 'var', 'var x', 'var x:',
    'var x =', 'const', 'const = 1', 'struct', 'struct {', 'struct { }', 'struct P {', '"', "'", '/*', '*/', '//', '\\',
    '\u0000', '￿', '😀', 'fn f() { let x = ( }', 'fn init() { a[ }', 'fn init() { a. }', 'fn init() { .. }',
    'fn init() { for }', 'fn init() { for i }', 'fn init() { for i in }', 'fn init() { for i in 0 }', 'fn init() { for i in 0.. }',
    'fn init() { if }', 'fn init() { if { } }', 'fn init() { else }', 'fn init() { return return }', 'fn init() { & }',
    'fn init() { x = }', 'fn init() { = 1 }', 'fn init() { let }', 'fn init() { let = 1 }', 'fn init() { f(,) }',
    'fn init() { int }', 'fn init() { int( }', 'fn init() { ref }', 'var a: int[', 'var a: ref', 'var a: int[1', 'var a: int = [',
    'fn f(a) { }', 'fn f(a:) { }', 'fn f() -> { }', 'fn f() -> int', ';;;', ';', 'fn init() { ;;; }', 'fn\ninit\n(\n)\n{\n}',
    '0', '1.5', 'true', 'x', '"str"', '\r\n', '\t', '﻿', 'fn init() { trace(1) }﻿']
  for (const src of inputs) wellFormed(src, compile(src))
  assert.equal(compile('').ok, true)
  assert.equal(compile('\n\n  // nothing\n').ok, true)
})

test('inputs that are not strings are treated as text', () => {
  assert.equal(compile(undefined).ok, true)
  assert.equal(compile(null).ok, true)
  assert.equal(compile(42).ok, false)
  assert.equal(compile({}).ok, false)
  assert.equal(compile('fn init() { }', null).ok, true)
  assert.equal(compile('fn init() { }', undefined).ok, true)
})

test('pathological nesting and length are E_LIMIT, not a crash', () => {
  const deep = `fn init() { let x = ${'('.repeat(100000)}1${')'.repeat(100000)} }`
  assert.equal(rejects(deep, 'E_LIMIT').line, 1)
  rejects(`fn init() ${'{'.repeat(50000)}`, 'E_LIMIT')
  rejects(`fn init() { let x = ${'!'.repeat(50000)}true }`, 'E_LIMIT')
  rejects(`fn init() { let x = ${'a['.repeat(20000)}`, 'E_LIMIT')
  // a very long flat expression either compiles or is refused politely
  const long = compile(`fn init() { let x = 1${' + 1'.repeat(200000)}\n trace(x) }`)
  wellFormed('', long.ok ? long : { ...long, errors: long.errors.map((e) => ({ ...e, line: 1 })) })
  // a long program of ordinary statements is fine
  const lines = Array.from({ length: 20000 }, (_, i) => `var g${i} = ${i}`).join('\n')
  wellFormed(lines, compile(lines))
})
