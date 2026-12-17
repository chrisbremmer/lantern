// Black-box tests for the newline rule (docs/spec/04-wick.md §1 "Newlines").
//
// A newline ends a statement unless (a) it is inside ( ) or [ ], (b) the previous
// token is a binary or assignment operator, one of , ( [ { : -> .. or one of the
// keywords else / in / step, or (c) the next token is `else`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initTraces, traces } from '../../helpers.js'
import { expectError, expectErrorAt, expectErrorOneOf } from './_util.js'

// ---------------------------------------------------------------------------
// (b) previous token is a binary operator

const BINARY = [
  ['+', '7', '2', '9'],
  ['-', '7', '2', '5'],
  ['*', '7', '2', '14'],
  ['/', '7', '2', '3'],
  ['%', '7', '2', '1'],
  ['&', '7', '2', '2'],
  ['|', '5', '2', '7'],
  ['^', '7', '2', '5'],
  ['<<', '7', '2', '28'],
  ['>>', '7', '2', '1'],
  ['==', '7', '2', '0'],
  ['!=', '7', '2', '1'],
  ['<', '7', '2', '0'],
  ['<=', '7', '2', '0'],
  ['>', '7', '2', '1'],
  ['>=', '7', '2', '1'],
  ['&&', 'true', 'false', '0'],
  ['||', 'false', 'true', '1'],
]

for (const [op, a, b, want] of BINARY) {
  test(`a newline after binary operator ${op} continues the expression`, () => {
    assert.deepEqual(
      initTraces(`
        let a = ${a}
        let b = ${b}
        let r = a ${op}
          b
        trace(r)
        let s = a ${op} // a comment after the operator

          /* and blank lines and a block comment */
          b
        trace(s)
        trace(a ${op}
          b)
      `),
      [want, want, want]
    )
  })
}

test('a newline after a binary minus continues even when a unary minus follows', () => {
  assert.deepEqual(initTraces('let x = 7 -\n  -2\ntrace(x)\nlet y = 7 *\n  -2\ntrace(y)'), ['9', '-14'])
})

test('long expressions can be broken after each operator', () => {
  assert.deepEqual(
    initTraces(`
      let total = 1 +
        2 *
        3 -
        4 /
        2
      trace(total)
      let ok = total == 5 &&
        total != 6 ||
        false
      trace(ok)
    `),
    ['5', '1']
  )
})

// ---------------------------------------------------------------------------
// (b) previous token is an assignment operator

const ASSIGN = [
  ['=', '5', '5'],
  ['+=', '5', '17'],
  ['-=', '5', '7'],
  ['*=', '5', '60'],
  ['/=', '5', '2'],
  ['%=', '5', '2'],
  ['&=', '5', '4'],
  ['|=', '5', '13'],
  ['^=', '5', '9'],
  ['<<=', '2', '48'],
  ['>>=', '2', '3'],
]

for (const [op, rhs, want] of ASSIGN) {
  test(`a newline after assignment operator ${op} continues the statement`, () => {
    assert.deepEqual(
      initTraces(`
        let x = 12
        x ${op}
          ${rhs}
        trace(x)
      `),
      [want]
    )
  })
}

test('a newline after the = of let, const and var continues the declaration', () => {
  assert.deepEqual(
    traces(`
      const A =
        3
      const B: int =

        4
      var g =
        5
      var h: fix =
        1.5
      var arr: int[2] =
        [6, 7]
      fn init() {
        let x =
          A + B
        let y: int =
          g
        trace(x)
        trace(y)
        trace(h)
        trace(arr[1])
      }
    `),
    ['7', '5', '1.5000', '7']
  )
})

// ---------------------------------------------------------------------------
// (b) previous token is one of , ( [ { : -> ..

test('a newline after a comma', () => {
  assert.deepEqual(
    traces(`
      struct P { x: int,
        y: int,
        z: int }
      var p: P
      var a: int[4] = [1,
        2,
        3,
      ]
      fn add(a: int,
             b: int,
             c: int) -> int { return a + b + c }
      fn init() {
        p.z = 3
        trace(add(1,
          2,
          p.z))
        trace(a[2] + a[3])
      }
    `),
    ['6', '3']
  )
})

test('a newline after ( [ and {', () => {
  assert.deepEqual(
    traces(`
      var a: int[
        3
      ] = [
        4, 5, 6
      ]
      struct P {
        x: int
      }
      fn f(
        v: int
      ) -> int {
        return (
          v
        )
      }
      fn init() {
        trace(
          f(
            a[
              1
            ]
          )
        )
        if true {

          trace(2)

        }
      }
    `),
    ['5', '2']
  )
})

test('a newline after a colon', () => {
  assert.deepEqual(
    traces(`
      const C:
        int = 5
      var g:
        fix = 2
      struct P { x:
        int, y:
        bool }
      var p: P
      fn f(a:
           int, b:
           fix) -> fix { return a + b }
      fn init() {
        let x:
          int = 3
        trace(x + C)
        trace(g)
        trace(f(1, 0.5))
        p.y = true
        trace(p.y)
      }
    `),
    ['8', '2.0000', '1.5000', '1']
  )
})

test('a newline after ->', () => {
  assert.deepEqual(
    traces(`
      fn one() ->
        int { return 1 }
      fn half() ->

        fix { return 0.5 }
      fn init() {
        trace(one())
        trace(half())
      }
    `),
    ['1', '0.5000']
  )
})

test('a newline after ..', () => {
  assert.deepEqual(
    initTraces(`
      for i in 0..
        3 { trace(i) }
      for i in 6..
        0 step -3 { trace(i) }
    `),
    ['0', '1', '2', '6', '3']
  )
})

// ---------------------------------------------------------------------------
// (b) previous token is else / in / step

test('a newline after the keywords else, in and step', () => {
  assert.deepEqual(
    initTraces(`
      let n = 2
      if n == 1 { trace(10) } else
      { trace(20) }
      if n == 1 { trace(11) } else
        if n == 2 { trace(21) } else

        { trace(31) }
      for i in
        0..2 { trace(i) }
      for i in 0..6 step
        3 { trace(i) }
      for i in
        4..
        0 step
        -2 { trace(i) }
    `),
    ['20', '21', '0', '1', '0', '3', '4', '2']
  )
})

// ---------------------------------------------------------------------------
// (c) next token is else

test('else may start a new line, after blank lines and comments', () => {
  assert.deepEqual(
    initTraces(`
      let n = 3
      if n == 1 { trace(1) }
      else { trace(2) }

      if n == 1 {
        trace(1)
      }
      else if n == 2 {
        trace(2)
      }
      else if n == 3 {
        trace(3)
      }
      else {
        trace(4)
      }

      if n == 0 { trace(5) }

      // a comment between the block and its else

      /* and a block
         comment */
      else { trace(6) }

      if n == 0 {
        trace(7)
      }
      else
      {
        trace(8)
      }
    `),
    ['2', '3', '6', '8']
  )
})

test('an if without else is followed by an ordinary statement on the next line', () => {
  assert.deepEqual(
    initTraces(`
      let n = 1
      if n == 1 { trace(1) }
      trace(2)
      if n == 2 { trace(3) }
      n = 5
      trace(n)
    `),
    ['1', '2', '5']
  )
})

test('else with nothing to attach to is a syntax error', () => {
  expectErrorAt('fn init() {\n  trace(1)\n  «else» { trace(2) }\n}', 'E_SYNTAX')
  expectError('fn init() {\n  while false { }\n  else { }\n}', 'E_SYNTAX')
})

// ---------------------------------------------------------------------------
// (a) inside ( ) and [ ]

test('newlines anywhere inside parentheses are ignored', () => {
  assert.deepEqual(
    traces(`
      fn add(
        a: int
        ,
        b: int
      ) -> int {
        return a + b
      }
      fn init() {
        let x = (
          1
          + 2
          - 1
        )
        trace(x)
        trace(max(
          4
          ,
          5
        ))
        trace(add
          (
            10,
            20
          )
        )
        let y = (1
          * 7)
        trace(y)
        if (x == 2
            && y == 7) { trace(1) }
        while (
          false
        ) { }
      }
    `),
    ['2', '5', '30', '7', '1']
  )
})

test('newlines anywhere inside brackets are ignored', () => {
  assert.deepEqual(
    traces(`
      const N = 2
      var a: int[N
        + 1] = [
        10
        ,
        20,

        30,
      ]
      fn init() {
        let i = 0
        trace(a[
          i
          + 1
        ])
        a[i
          + 2] = 7
        trace(a[2])
        trace(a[(
          i
        )])
      }
    `),
    ['20', '7', '10']
  )
})

// ---------------------------------------------------------------------------
// Where a newline does end the statement

test('a line that starts with a binary operator is a new (invalid) statement', () => {
  expectErrorAt('fn init() {\n  let x = 1\n  «+» 2\n}', 'E_SYNTAX')
  expectErrorAt('fn init() {\n  let x = 4\n  «*» 2\n}', 'E_SYNTAX')
  expectErrorAt('fn init() {\n  let x = true\n  «&&» false\n}', 'E_SYNTAX')
  expectError('fn init() {\n  let x = 1\n  - 2\n}', 'E_SYNTAX')
})

test('a newline between a name and what follows splits the statement', () => {
  expectError('var x = 0\nfn init() {\n  x\n  = 5\n}', 'E_SYNTAX')
  expectErrorOneOf('fn init() {\n  trace\n  (1)\n}', ['E_SYNTAX', 'E_UNDEFINED'])
})

test('a newline after return makes it a bare return', () => {
  assert.deepEqual(
    traces(`
      fn f() {
        trace(1)
        return
        trace(2)
      }
      fn init() {
        f()
        trace(3)
      }
    `),
    ['1', '3']
  )
  expectErrorOneOf('fn f() -> int {\n  return\n  5\n}', ['E_TYPE', 'E_SYNTAX'])
})

test('two statements on one line need a separator', () => {
  expectErrorAt('fn init() {\n  trace(1) «trace»(2)\n}', 'E_SYNTAX')
  expectErrorAt('fn init() {\n  let a = 1 «let» b = 2\n}', 'E_SYNTAX')
  expectErrorAt('var x = 0\nvar y = 0\nfn init() {\n  x = 1 «y» = 2\n}', 'E_SYNTAX')
  expectError('fn f() -> int {\n  return 1 trace(2)\n}', 'E_SYNTAX')
  expectErrorAt('const A = 1 «const» B = 2', 'E_SYNTAX')
  expectErrorAt('var a = 1 «var» b = 2', 'E_SYNTAX')
  expectErrorAt('struct P { x: int «y»: int }', 'E_SYNTAX')
})

test('a statement that ends with a block needs no terminator', () => {
  assert.deepEqual(
    initTraces(`
      if true { trace(1) } trace(2)
      if false { } else { trace(3) } trace(4)
      while false { } trace(5)
      loop { break } trace(6)
      for i in 0..1 { } trace(7)
      { trace(8) } trace(9)
      { } { } { trace(10) }
      if true { } if true { trace(11) }
    `),
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11']
  )
})

test('semicolons separate statements and declarations; empty ones are allowed', () => {
  assert.deepEqual(
    traces(`
      const A = 1; const B = 2; var c = 3;
      struct P { x: int }; var p: P;
      ;
      fn init() {
        ;;
        trace(A); trace(B);
        ; trace(c) ;
        p.x = 4; trace(p.x)
        let s = 0; for i in 0..3 { s += i; }; trace(s);
        if s == 3 { trace(5); } else { trace(6); };
      }
    `),
    ['1', '2', '3', '4', '3', '5']
  )
})

test('struct fields may be separated by commas, newlines or both', () => {
  assert.deepEqual(
    traces(`
      struct A { x: int, y: int }
      struct B {
        x: int
        y: int
      }
      struct C {
        x: int,
        y: int,
      }
      struct D { x: int, y: int, }
      struct E {

        x: int

        y: int

      }
      struct F { x: int }
      var a: A
      var b: B
      var c: C
      var d: D
      var e: E
      var f: F
      fn init() {
        a.y = 1; b.y = 2; c.y = 3; d.y = 4; e.y = 5; f.x = 6
        trace(a.y + b.y + c.y + d.y + e.y + f.x)
      }
    `),
    ['21']
  )
})
