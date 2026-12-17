// Golden conformance tests: compiler diagnostics (docs/spec/04-wick.md §8).
// Owned by the architect — do not edit. Report disagreements in notes/issues/.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compileErrors } from '../helpers.js'
import { compile } from '../../src/wick/compile.js'

const CASES = [
  ['E_TYPE', 'fix assigned to int', 'fn init() { let x: int = 1.5 }'],
  ['E_TYPE', 'condition must be bool', 'fn init() { if 1 { } }'],
  ['E_TYPE', 'while condition must be bool', 'fn init() { while 1 { } }'],
  ['E_TYPE', 'string in arithmetic', 'fn init() { let s = 1 + "a" }'],
  ['E_TYPE', 'shift needs ints', 'fn init() { let x = 1 << 1.0 }'],
  ['E_TYPE', 'logical not needs bool', 'fn init() { let x = !1 }'],
  ['E_TYPE', '&& needs bools', 'fn init() { let x = 1 && 2 }'],
  ['E_TYPE', 'using the result of a function that has none', 'fn f() { }\nfn init() { let x = f() }'],
  ['E_TYPE', 'returning a value from a function with no result', 'fn f() { return 1 }'],
  ['E_TYPE', 'missing return value', 'fn f() -> int { return }'],
  ['E_TYPE', 'fix returned as int', 'fn f() -> int { return 1.5 }'],
  ['E_TYPE', 'wrong argument type', 'fn f(a: bool) { }\nfn init() { f(1) }'],
  ['E_TYPE', 'fix passed as int to a built-in', 'fn init() { clear(1.5) }'],
  ['E_TYPE', 'bool passed as coordinate', 'fn init() { plot(true, 0, 1) }'],
  ['E_TYPE', 'compound assignment that would need fix to int', 'fn init() { let i = 1\n i += 1.5 }'],
  ['E_TYPE', 'index must be int', 'var a: int[4]\nfn init() { a[1.0] = 1 }'],
  ['E_TYPE', 'indexing a non-array', 'var a = 1\nfn init() { a[0] = 1 }'],
  ['E_TYPE', 'comparing bool with int', 'fn init() { let b = true == 1 }'],
  ['E_TYPE', 'aggregate used as a value', 'var a: int[4]\nfn init() { let x = a }'],
  ['E_TYPE', 'local of byte type', 'fn init() { let b: byte = 1 }'],
  ['E_UNDEFINED', 'unknown variable', 'fn init() { y = 1 }'],
  ['E_UNDEFINED', 'unknown function', 'fn init() { nope() }'],
  ['E_UNDEFINED', 'unknown type', 'var a: Thing'],
  ['E_UNDEFINED', 'unknown field', 'struct P { x: int }\nvar p: P\nfn init() { p.y = 1 }'],
  ['E_UNDEFINED', 'global used before its declaration', 'const A = B + 1\nconst B = 2'],
  ['E_REDEFINED', 'local declared twice', 'fn init() { let x = 1\n let x = 2 }'],
  ['E_REDEFINED', 'parameter and local clash', 'fn f(a: int) { let a = 2 }'],
  ['E_REDEFINED', 'function declared twice', 'fn f() { }\nfn f() { }'],
  ['E_REDEFINED', 'built-in function name', 'fn sin() { }'],
  ['E_REDEFINED', 'surface name of an overloaded built-in', 'fn print() { }'],
  ['E_REDEFINED', 'global declared twice', 'var a = 1\nvar a = 2'],
  ['E_REDEFINED', 'built-in constant', 'const BTN_A = 9'],
  ['E_REDEFINED', 'struct declared twice', 'struct P { x: int }\nstruct P { y: int }'],
  ['E_REDEFINED', 'field declared twice', 'struct P { x: int, x: int }'],
  ['E_ARGS', 'too many arguments', 'fn f(a: int) -> int { return a }\nfn init() { f(1, 2) }'],
  ['E_ARGS', 'too few arguments', 'fn f(a: int) -> int { return a }\nfn init() { f() }'],
  ['E_ARGS', 'too few arguments to a built-in', 'fn init() { plot(1, 2) }'],
  ['E_ARGS', 'too many arguments to a built-in', 'fn init() { clear(1, 2) }'],
  ['E_LVALUE', 'assigning to a constant', 'const N = 1\nfn init() { N = 2 }'],
  ['E_LVALUE', 'assigning to a literal', 'fn init() { 1 = 2 }'],
  ['E_LVALUE', 'assigning to a call result', 'fn f() -> int { return 1 }\nfn init() { f() = 2 }'],
  ['E_CONTROL', 'break outside a loop', 'fn init() { break }'],
  ['E_CONTROL', 'continue outside a loop', 'fn init() { continue }'],
  ['E_ENTRY', 'update with a parameter', 'fn update(x: int) { }'],
  ['E_ENTRY', 'draw with a result', 'fn draw() -> int { return 1 }'],
  ['E_CONST', 'array size must be constant', 'var n = 4\nvar a: int[n]'],
  ['E_CONST', 'array size must be at least 1', 'var a: int[0]'],
  ['E_CONST', 'global initialiser must be constant', 'fn f() -> int { return 1 }\nvar a: int = f()'],
  ['E_CONST', 'constant division by zero', 'const X = 1 / 0'],
  ['E_CONST', 'integer literal too large', 'const X = 4294967296'],
  ['E_CONST', 'fix literal too large', 'const X = 32768.0'],
  ['E_CONST', 'step must be a non-zero constant', 'fn init() { for i in 0..4 step 0 { } }'],
  ['E_SYNTAX', 'unbalanced parenthesis', 'fn init( { }'],
  ['E_SYNTAX', 'missing closing parenthesis in a call', 'fn init() { trace(1 }'],
  ['E_SYNTAX', 'statement at top level', 'trace(1)'],
  ['E_SYNTAX', 'expression statement that is not a call', 'fn init() { 1 + 2 }'],
  ['E_SYNTAX', 'unterminated string', 'fn init() { trace("abc) }'],
  ['E_SYNTAX', 'unknown character', 'fn init() { let x = 1 @ 2 }'],
  ['E_SYNTAX', 'chained comparison', 'fn init() { let b = 1 < 2 < 3 }'],
  ['E_SYNTAX', 'let with neither type nor value', 'fn init() { let x }'],
  ['E_SYNTAX', 'keyword used as a name', 'fn init() { let while = 1 }'],
  ['E_SYNTAX', 'two statements on one line without a separator', 'fn init() { let a = 1 let b = 2 }'],
  ['E_LIMIT', 'data larger than 32 KB', 'var big: int[9000]'],
]

for (const [code, name, src] of CASES) {
  test(`${code}: ${name}`, () => {
    const errors = compileErrors(src)
    assert.equal(
      errors[0].code,
      code,
      `expected ${code} but got ${errors[0].code}: ${errors[0].message}\n${src}`
    )
    assert.equal(typeof errors[0].message, 'string')
    assert.ok(errors[0].message.length > 0)
    assert.ok(Number.isInteger(errors[0].line) && errors[0].line >= 1)
    assert.ok(Number.isInteger(errors[0].col) && errors[0].col >= 1)
  })
}

test('diagnostics point at the right line and column', () => {
  const errors = compileErrors('fn init() {\n  let a = 1\n  let b = nope\n}\n')
  assert.equal(errors[0].code, 'E_UNDEFINED')
  assert.equal(errors[0].line, 3)
  assert.equal(errors[0].col, 11)
})

test('independent errors are all reported, in source order', () => {
  const errors = compileErrors('fn a() { x = 1 }\nfn b() { y = 2 }\nfn c() { break }\n')
  assert.ok(errors.length >= 3)
  assert.deepEqual(
    errors.slice(0, 3).map((e) => [e.code, e.line]),
    [
      ['E_UNDEFINED', 1],
      ['E_UNDEFINED', 2],
      ['E_CONTROL', 3],
    ]
  )
})

test('the compiler never throws on bad input', () => {
  const junk = ['', '}', 'fn', 'fn (', 'var', '"', "'", '/*', 'struct { }', 'fn f() { let x = ( }', '\u0000', 'fn init() { a[ }', 'const = 1']
  for (const src of junk) {
    const r = compile(src)
    assert.equal(typeof r.ok, 'boolean', `compile(${JSON.stringify(src)})`)
    if (!r.ok) assert.ok(r.errors.length > 0)
  }
  assert.equal(compile('').ok, true)
})

test('names in separate namespaces do not clash', () => {
  const r = compile(`
    struct tile { v: int }
    var line = 3
    fn init() {
      let tile = tile(0, 0)
      let len = len("abc")
      let frame = frame() + line + tile + len
      trace(frame)
    }
  `)
  assert.equal(r.ok, true, JSON.stringify(r.errors))
})
