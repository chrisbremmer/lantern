// Black-box tests for Wick's lexical structure (docs/spec/04-wick.md §1).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initTraces, traces } from '../../helpers.js'
import { expectError, expectErrorAt, expectErrorOneOf, expectOk, fixRaw, fmtFix } from './_util.js'

const KEYWORDS = [
  'const', 'var', 'struct', 'fn', 'let', 'if', 'else', 'while', 'loop', 'for', 'in', 'step',
  'break', 'continue', 'return', 'true', 'false', 'nil', 'int', 'fix', 'bool', 'byte', 'str', 'ref',
]

// ---------------------------------------------------------------------------
// Whitespace and comments

test('whitespace: tabs, carriage returns and blank lines', () => {
  assert.deepEqual(traces('fn init() {\r\n\tlet x = 1\r\n\r\n\t\ttrace( x\t+\t2 )\r\n}\r\n'), ['3'])
  assert.deepEqual(traces('\n\n\n   fn   init  (  )   {   trace  (  4  )   }   \n\n'), ['4'])
})

test('a file needs no trailing newline', () => {
  assert.deepEqual(traces('fn init() { trace(1) }'), ['1'])
  assert.deepEqual(traces('fn init() { trace(2) } // the end'), ['2'])
  assert.deepEqual(traces('fn init() { trace(3) } /* the end */'), ['3'])
})

test('line comments run to the end of the line', () => {
  assert.deepEqual(
    initTraces(`
      // a whole line
      trace(1) // trailing
      //trace(2)
      trace(3) //// more slashes /* this does not open a block
      trace(4)
      //
    `),
    ['1', '3', '4']
  )
})

test('block comments may sit between any two tokens and span lines', () => {
  assert.deepEqual(
    initTraces(`
      trace(/* a */ 1 /* b */ + /* c */ 2)
      /* a comment
         over several
         lines */
      trace(4)
      /**/ trace(5)
      /***/ trace(6)
      /* * / // */ trace(7)
      // /* a line comment hides the block opener
      trace(8)
      let /* in a let */ q /* x */ = /* y */ 9
      trace(q)
    `),
    ['3', '4', '5', '6', '7', '8', '9']
  )
})

test('block comments do not nest', () => {
  assert.deepEqual(initTraces('/* outer /* inner */ trace(1)'), ['1'])
  // ...so the second closer is left over as stray tokens
  expectError('fn init() {\n  /* outer /* inner */ */\n  trace(1)\n}', 'E_SYNTAX')
})

test('a comment is not a statement separator', () => {
  expectError('fn init() { let a = 1 /* gap */ let b = 2 }', 'E_SYNTAX')
})

test('an unterminated block comment is a syntax error', () => {
  expectError('fn init() { trace(1) }\n/* never closed', 'E_SYNTAX')
})

test('a slash that is not followed by / or * is division', () => {
  assert.deepEqual(initTraces('let a = 8\ntrace(a / 2)\ntrace(a /2)\ntrace(a/2)\ntrace(a / 2 / 2)'), [
    '4', '4', '4', '2',
  ])
})

// ---------------------------------------------------------------------------
// Identifiers and keywords

test('identifiers: letters, digits, underscores; case-sensitive', () => {
  assert.deepEqual(
    initTraces(`
      let _ = 1
      let _a = 2
      let a_ = 3
      let a1_b2 = 4
      let __x__ = 5
      let abc = 6
      let Abc = 7
      let ABC = 8
      let aBC = 9
      trace(_ + _a + a_ + a1_b2 + __x__)
      trace(abc * 1000 + Abc * 100 + ABC * 10 + aBC)
    `),
    ['15', '6789']
  )
})

for (const kw of KEYWORDS) {
  test(`keyword '${kw}' is reserved, but names that merely contain it are not`, () => {
    // contains / starts with / differs only in case: all ordinary identifiers
    assert.deepEqual(
      initTraces(`
        let ${kw}x = 1
        let x${kw} = 2
        let ${kw}_ = 3
        let ${kw}9 = 4
        let ${kw.toUpperCase()} = 5
        trace(${kw}x + x${kw} + ${kw}_ + ${kw}9 + ${kw.toUpperCase()})
      `),
      ['15']
    )
    expectError(`fn init() { let ${kw} = 1 }`, 'E_SYNTAX')
    expectError(`var ${kw} = 1`, 'E_SYNTAX')
    expectError(`const ${kw} = 1`, 'E_SYNTAX')
    expectError(`fn ${kw}() { }`, 'E_SYNTAX')
    expectError(`fn f(${kw}: int) { }`, 'E_SYNTAX')
    expectError(`struct ${kw} { x: int }`, 'E_SYNTAX')
    expectError(`struct P { ${kw}: int }`, 'E_SYNTAX')
    expectError(`fn init() { for ${kw} in 0..3 { } }`, 'E_SYNTAX')
  })
}

test('the reserved-word diagnostic points at the keyword', () => {
  expectErrorAt('fn init() {\n  let «while» = 1\n}', 'E_SYNTAX')
  expectErrorAt('fn init() { }\nvar «step» = 1', 'E_SYNTAX')
})

// ---------------------------------------------------------------------------
// Integer literals

test('integer literals: decimal, hex, binary, underscores', () => {
  const cases = [
    ['0', 0],
    ['7', 7],
    ['1234567890', 1234567890],
    ['1_000_000', 1000000],
    ['1_0', 10],
    ['0xFF', 255],
    ['0xff', 255],
    ['0xAbCd', 43981],
    ['0x0', 0],
    ['0x00FF', 255],
    ['0xFF_FF', 65535],
    ['0x7FFFFFFF', 2147483647],
    ['0b0', 0],
    ['0b1', 1],
    ['0b1010', 10],
    ['0b1111_0000', 240],
    ['0b0000_0001', 1],
  ]
  assert.deepEqual(
    initTraces(cases.map(([lit]) => `trace(${lit})`).join('\n')),
    cases.map(([, v]) => String(v))
  )
})

test('integer literals up to 0xFFFFFFFF are accepted and wrap to signed 32 bits', () => {
  const cases = [
    ['2147483647', '2147483647'],
    ['2147483648', '-2147483648'],
    ['2147483649', '-2147483647'],
    ['4294967295', '-1'],
    ['4_294_967_295', '-1'],
    ['0x80000000', '-2147483648'],
    ['0xFFFFFFFF', '-1'],
    ['0xFFFF_FFFE', '-2'],
    ['0b11111111111111111111111111111111', '-1'],
    ['0b10000000000000000000000000000000', '-2147483648'],
    ['-2147483648', '-2147483648'],
    ['-4294967295', '1'],
    ['3000000000 + 3000000000', '1705032704'],
  ]
  assert.deepEqual(
    initTraces(cases.map(([lit]) => `trace(${lit})`).join('\n')),
    cases.map(([, v]) => v)
  )
  // the same in constant declarations
  assert.deepEqual(
    traces(
      cases.map(([lit], i) => `const K${i} = ${lit}`).join('\n') +
        '\nfn init() {\n' +
        cases.map((_, i) => `trace(K${i})`).join('\n') +
        '\n}'
    ),
    cases.map(([, v]) => v)
  )
})

for (const lit of [
  '4294967296',
  '4_294_967_296',
  '0x100000000',
  '0xFFFFFFFFF',
  '0b100000000000000000000000000000000',
  '99999999999',
  '18446744073709551616',
  '123456789012345678901234567890',
]) {
  test(`integer literal ${lit} is out of range (E_CONST at the literal)`, () => {
    expectErrorAt(`const X = «${lit}»`, 'E_CONST')
    expectErrorAt(`fn init() {\n  trace(«${lit}»)\n}`, 'E_CONST')
    expectErrorAt(`var g: int = 1 + «${lit}»`, 'E_CONST')
  })
}

test('malformed numbers do not compile', () => {
  for (const bad of ['0x', '0b', '0b2', '0xG1', '12ab', '0b12', '7up']) {
    expectErrorOneOf(`fn init() { let v = ${bad} }`, ['E_SYNTAX', 'E_CONST'])
  }
})

// ---------------------------------------------------------------------------
// Fix literals

test('the reference helpers agree with hand-computed raw values', () => {
  assert.equal(fixRaw('1.5'), 98304)
  assert.equal(fixRaw('0.25'), 16384)
  assert.equal(fixRaw('0.1'), 6554) // 6553.6 rounds up
  assert.equal(fixRaw('0.3'), 19661) // 19660.8 rounds up
  assert.equal(fixRaw('0.00001'), 1) // 0.65536 rounds up
  assert.equal(fixRaw('0.000007'), 0) // 0.458752 rounds down
  assert.equal(fixRaw('32767.99999'), 2147483647)
  assert.equal(fmtFix(-32768), '-0.5000')
  assert.equal(fmtFix(19661), '0.3000')
  assert.equal(fmtFix(98304, 2), '1.50')
})

test('fix literals: raw value is round(value * 65536)', () => {
  const lits = [
    '0.0', '1.0', '1.5', '0.25', '0.5', '0.1', '0.2', '0.3', '0.7', '0.9', '0.00001', '0.000007',
    '0.99999', '1.00001', '123.456', '3.14159', '2.71828', '100.0', '255.75', '1000.001',
    '32767.0', '32767.5', '32767.99999', '0.50000000000', '0.0625', '0.015625', '9.99',
    '0.333333', '0.666667', '12345.6789',
  ]
  assert.deepEqual(
    initTraces(lits.map((l) => `trace(bits(${l}))`).join('\n')),
    lits.map((l) => String(fixRaw(l)))
  )
  // and through a variable, so that nothing can be decided at compile time
  assert.deepEqual(
    initTraces(lits.map((l, i) => `let v${i} = ${l}\ntrace(bits(v${i}))`).join('\n')),
    lits.map((l) => String(fixRaw(l)))
  )
})

test('a literal with a dot is a fix, one without is an int', () => {
  assert.deepEqual(
    initTraces(`
      trace(2)
      trace(2.0)
      trace(0.0)
      let a = 3
      let b = 3.0
      trace(a)
      trace(b)
      trace(7 / 2)
      trace(7.0 / 2)
      trace(-0.5)
    `),
    ['2', '2.0000', '0.0000', '3', '3.0000', '3', '3.5000', '-0.5000']
  )
})

for (const lit of ['32768.0', '32768.5', '40000.25', '65536.0', '99999999999.0', '4294967296.5']) {
  test(`fix literal ${lit} is out of range (E_CONST at the literal)`, () => {
    expectErrorAt(`const X = «${lit}»`, 'E_CONST')
    expectErrorAt(`fn init() {\n  let x = «${lit}»\n}`, 'E_CONST')
  })
}

test('a fix literal needs digits on both sides of the dot', () => {
  expectError('fn init() { let x = .5 }', 'E_SYNTAX')
  expectErrorOneOf('fn init() { let x = 5. }', ['E_SYNTAX', 'E_CONST'])
  expectErrorOneOf('fn init() {\n  let x = 5.\n  trace(x)\n}', ['E_SYNTAX', 'E_CONST'])
})

test('".." after an integer is a range, not the start of a fix literal', () => {
  assert.deepEqual(
    traces(`
      const N = 4
      fn two() -> int { return 2 }
      fn init() {
        let s = 0
        for i in 0..3 { s += i }
        trace(s)
        s = 0
        for i in 1 .. 4 { s += i }
        trace(s)
        s = 0
        for i in 1..N { s += i }
        trace(s)
        s = 0
        for i in 0x2..0b101 { s += i }
        trace(s)
        s = 0
        let a = 3
        let b = 6
        for i in a..b { s += i }
        trace(s)
        s = 0
        for i in two()..(5) { s += i }
        trace(s)
      }
    `),
    ['3', '6', '6', '9', '12', '9']
  )
})

// ---------------------------------------------------------------------------
// Character literals

test("character literals are ints: every printable ASCII character", () => {
  const lines = []
  const want = []
  for (let code = 32; code <= 126; code++) {
    const ch = String.fromCharCode(code)
    const lit = ch === "'" ? "\\'" : ch === '\\' ? '\\\\' : ch
    lines.push(`trace('${lit}')`)
    want.push(String(code))
  }
  assert.deepEqual(initTraces(lines.join('\n')), want)
})

test('character literal escapes', () => {
  assert.deepEqual(
    initTraces(String.raw`
      trace('\n')
      trace('\t')
      trace('\\')
      trace('\"')
      trace('\'')
      trace('"')
    `),
    ['10', '9', '92', '34', '39', '34']
  )
})

test('a character literal has type int', () => {
  assert.deepEqual(
    initTraces(`
      let c: int = 'A'
      trace(c)
      trace('a' - 'A')
      trace('0' + 9)
      trace('A' + 0.5)
      trace('z' > 'a')
      trace('A' << 1)
      let f: fix = 'A'
      trace(f)
    `),
    ['65', '32', '57', '65.5000', '1', '130', '65.0000']
  )
  expectError(`fn init() { let s: str = 'A' }`, 'E_TYPE')
  expectError(`fn init() { let b: bool = 'A' }`, 'E_TYPE')
})

test('malformed character literals are syntax errors', () => {
  for (const bad of ["''", "'ab'", "'a", String.raw`'\q'`, String.raw`'\x41'`, String.raw`'\0'`, "'"]) {
    expectError(`fn init() {\n  let c = ${bad}\n  trace(c)\n}`, 'E_SYNTAX')
  }
})

// ---------------------------------------------------------------------------
// String literals

test('string escapes: \\n \\t \\\\ \\" \\\'', () => {
  assert.deepEqual(
    initTraces(String.raw`
      let s = "\n\t\\\"\'"
      trace(len(s))
      trace(char_at(s, 0))
      trace(char_at(s, 1))
      trace(char_at(s, 2))
      trace(char_at(s, 3))
      trace(char_at(s, 4))
      trace(char_at(s, 5))
      trace(len("'"))
      trace(char_at("'", 0))
      trace(len("\\n"))
      trace(char_at("\\n", 1))
    `),
    ['5', '10', '9', '92', '34', '39', '0', '1', '39', '2', '110']
  )
})

test('escapes reach the trace log as real characters', () => {
  assert.deepEqual(initTraces(String.raw`trace("a\nb")` + '\n' + String.raw`trace("a\tb\\c\"d\'e")`), [
    'a\nb',
    'a\tb\\c"d\'e',
  ])
})

test('a string may hold every character with a code from 32 to 126', () => {
  let body = ''
  for (let code = 32; code <= 126; code++) {
    const ch = String.fromCharCode(code)
    body += ch === '"' || ch === '\\' ? '\\' + ch : ch
  }
  const m = traces(`
    var s = "${body}"
    fn init() {
      trace(len(s))
      for i in 0..95 {
        if char_at(s, i) != 32 + i { trace(i) }
      }
      trace(char_at(s, 95))
    }
  `)
  assert.deepEqual(m, ['95', '0'])
})

test('comment markers, quotes and keywords inside strings are just text', () => {
  assert.deepEqual(
    initTraces(`
      trace("// not a comment")
      trace("/* nor this */")
      trace("it's")
      trace("if else while { } ;")
      trace("")
      trace(" ")
      trace("@#$?")
    `),
    ['// not a comment', '/* nor this */', "it's", 'if else while { } ;', '', ' ', '@#$?']
  )
})

test('string literals are NUL-terminated and independent of each other', () => {
  assert.deepEqual(
    initTraces(`
      let a = "ab"
      let b = "abc"
      let c = "a"
      trace(len(a))
      trace(len(b))
      trace(len(c))
      trace(char_at(a, 2))
      trace(char_at(b, 2))
      trace(char_at(b, 3))
      trace(a)
      trace(b)
      trace(c)
    `),
    ['2', '3', '1', '0', '99', '0', 'ab', 'abc', 'a']
  )
})

test('malformed strings are syntax errors', () => {
  const bad = [
    String.raw`"\q"`, // unknown escape
    String.raw`"\x41"`,
    String.raw`"\0"`,
    '"abc', // unterminated at end of line
    '"a\tb"', // a raw tab is outside 32..126
    '"café"', // not ASCII
    '"a\u007fb"', // DEL
  ]
  for (const s of bad) expectError(`fn init() {\n  trace(${s})\n}`, 'E_SYNTAX')
  // strings cannot span lines
  expectError('fn init() {\n  trace("first\nsecond")\n}', 'E_SYNTAX')
  // unterminated at the very end of the file
  expectError('fn init() { trace("abc', 'E_SYNTAX')
})

// ---------------------------------------------------------------------------
// Operators and punctuation

test('characters outside the language are syntax errors, reported at the character', () => {
  for (const ch of ['@', '#', '$', '?', '`', '\\', 'é', '\u0001']) {
    expectErrorAt(`fn init() {\n  let x = 1 «${ch}» 2\n}`, 'E_SYNTAX')
  }
})

test('operators are split by longest match', () => {
  assert.deepEqual(
    initTraces(`
      let a = 5
      let b = 3
      trace(a--b)
      trace(a- -b)
      trace(a-b)
      trace(a<<1)
      trace(a>>1)
      trace(a<=b)
      trace(a>=b)
      trace(a==b)
      trace(a!=b)
      trace(a<b)
      trace(a>b)
      trace(a&b)
      trace(a|b)
      trace(a^b)
      trace(a<-b)
      trace(a>-b)
      trace(!!true)
      trace(~~a)
      trace(-~a)
      trace(~-a)
      trace(a*-b)
      trace(a+-b)
      trace(a%-b)
      trace(1<2&&2<3)
      trace(1>2||2>3)
      trace(a==-b)
      trace(a!=-b)
    `),
    [
      '8', '8', '2', '10', '2', '0', '1', '0', '1', '0', '1', '1', '7', '6', '0', '1', '1', '5',
      '6', '4', '-15', '2', '2', '1', '0', '0', '1',
    ]
  )
})

test('compound assignment operators are single tokens', () => {
  assert.deepEqual(
    initTraces(`
      let a = 5
      a<<=2
      trace(a)
      a>>=1
      trace(a)
      a+=1
      trace(a)
      a-=1
      trace(a)
      a*=2
      trace(a)
      a/=4
      trace(a)
      a%=3
      trace(a)
      a|=4
      trace(a)
      a&=3
      trace(a)
      a^=7
      trace(a)
      a=-1
      trace(a)
      a-=-1
      trace(a)
    `),
    ['20', '10', '11', '10', '20', '5', '2', '6', '2', '5', '-1', '0']
  )
})

test('a program written with no optional whitespace', () => {
  assert.deepEqual(
    traces(
      'const K=2;struct P{x:int,y:fix};var p:P;var a:int[3]=[1,2,3]\n' +
        'fn f(a:int,b:int)->int{return a*b+K}\n' +
        'fn init(){let x=f(2,3);p.x=x;p.y=1.5;for i in 0..3{x+=a[i]};if x>10&&!(x==0){trace(x)}else{trace(-1)};trace(p.y*2)}'
    ),
    ['14', '3.0000']
  )
})

test('every operator and punctuation mark of §1 is a token', () => {
  // + - * / % & | ^ ~ << >> == != < <= > >= && || ! = += -= *= /= %= &= |= ^= <<= >>=
  // ( ) [ ] { } , : ; . .. -> &
  expectOk(`
    struct P { v: int }
    var ps: P[2]
    var a: int[4]
    fn f(x: int, y: int) -> int { return x + y - x * y / 3 % 5 }
    fn init() {
      let i = 6
      let j = ~i & 3 | 4 ^ 1
      let k = i << 2 >> 1
      let b = i == j || i != j && i < j || i <= j || i > j || i >= j
      let n = !b
      let r = &ps[1]
      r.v = f(i, j); a[0] = -k
      i += 1; i -= 1; i *= 2; i /= 2; i %= 7; i &= 7; i |= 8; i ^= 1; i <<= 1; i >>= 1
      for q in 0..2 { }
    }
  `)
})
