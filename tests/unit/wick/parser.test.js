// Unit tests for the Wick parser (src/wick/parser.js): every construct of the grammar
// in docs/spec/04-wick.md §9, operator precedence and associativity, statement
// termination, and error recovery.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lex } from '../../../src/wick/lexer.js'
import { parse } from '../../../src/wick/parser.js'

function parseSource(src) {
  const lexed = lex(src)
  const parsed = parse(lexed.tokens, lexed.badLines)
  return { decls: parsed.ast.decls, errors: [...lexed.errors, ...parsed.errors] }
}

/** Parse source that must be syntactically valid; returns the declarations. */
function ok(src) {
  const r = parseSource(src)
  assert.deepEqual(r.errors, [], `unexpected syntax errors in:\n${src}`)
  return r.decls
}

/** Syntax errors as "CODE@line:col". */
function bad(src) {
  const r = parseSource(src)
  assert.ok(r.errors.length > 0, `expected a syntax error in:\n${src}`)
  return r.errors.map((e) => `${e.code}@${e.line}:${e.col}`)
}

/** An expression as a fully parenthesised string, to make the tree shape visible. */
function sx(n) {
  switch (n.kind) {
    case 'Int':
      return String(n.value)
    case 'Fix':
      return `${n.value / 65536}f`
    case 'Str':
      return JSON.stringify(n.value)
    case 'Bool':
      return String(n.value)
    case 'Nil':
      return 'nil'
    case 'Ident':
      return n.name
    case 'Call':
      return `${n.name}(${n.args.map(sx).join(', ')})`
    case 'Unary':
      return `(${n.op}${sx(n.expr)})`
    case 'Binary':
      return `(${sx(n.left)} ${n.op} ${sx(n.right)})`
    case 'Index':
      return `${sx(n.base)}[${sx(n.index)}]`
    case 'Field':
      return `${sx(n.base)}.${n.name}`
    default:
      return `<${n.kind}>`
  }
}

function type(t) {
  if (!t) return null
  const base = t.base === 'ref' ? `ref ${t.name}` : t.base === 'named' ? t.name : t.base
  return t.size ? `${base}[${sx(t.size)}]` : base
}

/** A statement as a compact string. */
function st(s) {
  switch (s.kind) {
    case 'Let':
      return `let ${s.name}${s.type ? ': ' + type(s.type) : ''}${s.init ? ' = ' + sx(s.init) : ''}`
    case 'Assign':
      return `${sx(s.target)} ${s.op} ${sx(s.value)}`
    case 'If':
      return `if ${sx(s.cond)} ${st(s.then)}${s.else ? ' else ' + st(s.else) : ''}`
    case 'While':
      return `while ${sx(s.cond)} ${st(s.body)}`
    case 'Loop':
      return `loop ${st(s.body)}`
    case 'For':
      return `for ${s.name} in ${sx(s.from)}..${sx(s.to)}${s.step ? ' step ' + sx(s.step) : ''} ${st(s.body)}`
    case 'Break':
      return 'break'
    case 'Continue':
      return 'continue'
    case 'Return':
      return s.value ? `return ${sx(s.value)}` : 'return'
    case 'Block':
      return `{ ${s.stmts.map(st).join('; ')} }`.replace('{  }', '{}')
    case 'ExprStmt':
      return sx(s.expr)
    default:
      return `<${s.kind}>`
  }
}

/** Parse one expression (as the value of a let) and render it. */
const expr = (src) => sx(ok(`fn f() { let v = ${src} }`)[0].body.stmts[0].init)
/** Parse a function body and render its statements. */
const body = (src) => ok(`fn f() {\n${src}\n}`)[0].body.stmts.map(st)

// --- expressions -----------------------------------------------------------

test('primary expressions', () => {
  assert.equal(expr('42'), '42')
  assert.equal(expr('1.5'), '1.5f')
  assert.equal(expr("'A'"), '65')
  assert.equal(expr('"hi"'), '"hi"')
  assert.equal(expr('true'), 'true')
  assert.equal(expr('false'), 'false')
  assert.equal(expr('nil'), 'nil')
  assert.equal(expr('x'), 'x')
  assert.equal(expr('f()'), 'f()')
  assert.equal(expr('f(1)'), 'f(1)')
  assert.equal(expr('f(1, g(2), h())'), 'f(1, g(2), h())')
  assert.equal(expr('int(x)'), 'int(x)')
  assert.equal(expr('fix(3)'), 'fix(3)')
  assert.equal(expr('(x)'), 'x')
  assert.equal(expr('((1))'), '1')
  assert.equal(expr('(nil)'), 'nil')
  assert.equal(expr('a == nil'), '(a == nil)')
  assert.equal(expr('nil != a.b[1]'), '(nil != a.b[1])')
  assert.equal(expr('f(nil, x)'), 'f(nil, x)')
})

test('postfix: index and field chains', () => {
  assert.equal(expr('a[1]'), 'a[1]')
  assert.equal(expr('a.b'), 'a.b')
  assert.equal(expr('a[i].b.c[j + 1].d'), 'a[i].b.c[(j + 1)].d')
  assert.equal(expr('pick(2).hp'), 'pick(2).hp')
  assert.equal(expr('(a).b'), 'a.b')
})

test('unary operators nest and bind tighter than binary ones', () => {
  assert.equal(expr('-x'), '(-x)')
  assert.equal(expr('!x'), '(!x)')
  assert.equal(expr('~x'), '(~x)')
  assert.equal(expr('&x'), '(&x)')
  assert.equal(expr('- -x'), '(-(-x))')
  assert.equal(expr('!!x'), '(!(!x))')
  assert.equal(expr('-~!x'), '(-(~(!x)))')
  assert.equal(expr('-a * b'), '((-a) * b)')
  assert.equal(expr('a - -b'), '(a - (-b))')
  assert.equal(expr('-a[0].f'), '(-a[0].f)')
  assert.equal(expr('&ps[i]'), '(&ps[i])')
  assert.equal(expr('!a && b'), '((!a) && b)')
  assert.equal(expr('~a & b'), '((~a) & b)')
})

test('precedence: each level binds tighter than the one before it', () => {
  // lowest to highest: || && cmp | ^ & shift additive multiplicative
  assert.equal(expr('a || b && c'), '(a || (b && c))')
  assert.equal(expr('a && b == c'), '(a && (b == c))')
  assert.equal(expr('a == b | c'), '(a == (b | c))')
  assert.equal(expr('a | b ^ c'), '(a | (b ^ c))')
  assert.equal(expr('a ^ b & c'), '(a ^ (b & c))')
  assert.equal(expr('a & b << c'), '(a & (b << c))')
  assert.equal(expr('a << b + c'), '(a << (b + c))')
  assert.equal(expr('a + b * c'), '(a + (b * c))')
  // and the mirror images
  assert.equal(expr('a && b || c'), '((a && b) || c)')
  assert.equal(expr('a == b && c'), '((a == b) && c)')
  assert.equal(expr('a | b == c'), '((a | b) == c)')
  assert.equal(expr('a ^ b | c'), '((a ^ b) | c)')
  assert.equal(expr('a & b ^ c'), '((a & b) ^ c)')
  assert.equal(expr('a << b & c'), '((a << b) & c)')
  assert.equal(expr('a + b << c'), '((a + b) << c)')
  assert.equal(expr('a * b + c'), '((a * b) + c)')
})

test('comparisons bind looser than the bitwise operators', () => {
  assert.equal(expr('flags & 4 == 0'), '((flags & 4) == 0)')
  assert.equal(expr('a | b != c ^ d'), '((a | b) != (c ^ d))')
  assert.equal(expr('a << 1 < b >> 1'), '((a << 1) < (b >> 1))')
  for (const op of ['==', '!=', '<', '<=', '>', '>=']) {
    assert.equal(expr(`a + 1 ${op} b * 2`), `((a + 1) ${op} (b * 2))`)
  }
})

test('binary operators are left-associative', () => {
  for (const op of ['||', '&&', '|', '^', '&', '<<', '>>', '+', '-', '*', '/', '%']) {
    assert.equal(expr(`a ${op} b ${op} c`), `((a ${op} b) ${op} c)`, op)
  }
  assert.equal(expr('a - b + c - d'), '(((a - b) + c) - d)')
  assert.equal(expr('a / b * c % d'), '(((a / b) * c) % d)')
  assert.equal(expr('a << b >> c'), '((a << b) >> c)')
})

test('parentheses override precedence', () => {
  assert.equal(expr('(a + b) * c'), '((a + b) * c)')
  assert.equal(expr('a * (b + c)'), '(a * (b + c))')
  assert.equal(expr('-(a + b)'), '(-(a + b))')
  assert.equal(expr('(a < b) == (c < d)'), '((a < b) == (c < d))')
  assert.equal(expr('!(a && b)'), '(!(a && b))')
})

test('comparisons do not chain', () => {
  assert.deepEqual(bad('fn f() { let b = 1 < 2 < 3 }'), ['E_SYNTAX@1:24'])
  assert.deepEqual(bad('fn f() { let b = a == b == c }'), ['E_SYNTAX@1:25'])
  assert.deepEqual(bad('fn f() { let b = a < b >= c }'), ['E_SYNTAX@1:24'])
  // but a parenthesised comparison is an ordinary operand
  assert.equal(expr('(a < b) == c'), '((a < b) == c)')
  assert.equal(expr('a < b && b < c'), '((a < b) && (b < c))')
})

// --- declarations ----------------------------------------------------------

test('const declarations', () => {
  const [a, b] = ok('const A = 1 + 2\nconst B: fix = A')
  assert.deepEqual([a.kind, a.name, type(a.type), sx(a.init)], ['Const', 'A', null, '(1 + 2)'])
  assert.deepEqual([b.kind, b.name, type(b.type), sx(b.init)], ['Const', 'B', 'fix', 'A'])
})

test('var declarations: typed, inferred, initialised, arrays', () => {
  const d = ok(`
    var a: int
    var b: fix = 1.5
    var c = true
    var d: byte[8] = [1, 2, 3]
    var e: str[2] = ["x", "y",]
    var f: Spark[MAX * 2]
    var g: ref Spark
    var h: int[4] = []
  `)
  assert.deepEqual(d.map((v) => v.kind), Array(8).fill('Var'))
  assert.deepEqual(d.map((v) => type(v.type)), ['int', 'fix', null, 'byte[8]', 'str[2]', 'Spark[(MAX * 2)]', 'ref Spark', 'int[4]'])
  assert.equal(sx(d[1].init), '1.5f')
  assert.equal(sx(d[2].init), 'true')
  assert.deepEqual(d[3].arrayInit.items.map(sx), ['1', '2', '3'])
  assert.deepEqual(d[4].arrayInit.items.map(sx), ['"x"', '"y"'])
  assert.equal(d[5].init, null)
  assert.deepEqual(d[7].arrayInit.items, [])
})

test('struct declarations: commas, newlines, both, trailing comma, empty', () => {
  const fields = (src) => ok(src)[0].fields.map((f) => `${f.name}: ${type(f.type)}`)
  assert.deepEqual(fields('struct P { x: fix, y: fix }'), ['x: fix', 'y: fix'])
  assert.deepEqual(fields('struct P {\n  x: fix\n  y: fix\n}'), ['x: fix', 'y: fix'])
  assert.deepEqual(fields('struct P {\n  x: fix,\n  y: fix,\n}'), ['x: fix', 'y: fix'])
  assert.deepEqual(fields('struct P { x: fix, y: fix, }'), ['x: fix', 'y: fix'])
  assert.deepEqual(fields('struct P { }'), [])
  assert.deepEqual(fields('struct P {\n\n  // comment\n  a: byte[4]\n\n  next: ref P; n: int\n}'), ['a: byte[4]', 'next: ref P', 'n: int'])
})

test('function declarations', () => {
  const sig = (src) => {
    const f = ok(src)[0]
    return `${f.name}(${f.params.map((p) => `${p.name}: ${type(p.type)}`).join(', ')})${f.ret ? ' -> ' + type(f.ret) : ''}`
  }
  assert.equal(sig('fn init() { }'), 'init()')
  assert.equal(sig('fn add(a: int, b: fix) -> fix { return a + b }'), 'add(a: int, b: fix) -> fix')
  assert.equal(sig('fn pick(i: int) -> ref Node { }'), 'pick(i: int) -> ref Node')
  assert.equal(sig('fn f(\n  a: int,\n  b: bool\n) ->\n  str {\n}'), 'f(a: int, b: bool) -> str')
})

test('the { of a block must be on the line of its header (a newline ends the statement)', () => {
  assert.deepEqual(bad('fn f()\n{\n}'), ['E_SYNTAX@1:7'])
  assert.deepEqual(bad('fn f() {\n  if a\n  {\n  }\n}'), ['E_SYNTAX@2:7'])
  assert.deepEqual(bad('fn f() {\n  while a\n  {\n  }\n}'), ['E_SYNTAX@2:10'])
  const r = parseSource('fn f()\n{\n}')
  assert.match(r.errors[0].message, /same line/)
})

test('declarations may share a line only with ; between them', () => {
  assert.equal(ok('const A = 1; var b = 2; struct P { x: int } fn f() { } fn g() { }').length, 5)
  assert.deepEqual(bad('const A = 1 const B = 2'), ['E_SYNTAX@1:13'])
  assert.deepEqual(bad('var a = 1 var b = 2'), ['E_SYNTAX@1:11'])
})

// --- statements ------------------------------------------------------------

test('let statements', () => {
  assert.deepEqual(body('let a = 1\nlet b: fix = a\nlet c: bool\nlet d: ref P = &ps[0]'), [
    'let a = 1',
    'let b: fix = a',
    'let c: bool',
    'let d: ref P = (&ps[0])',
  ])
})

test('assignment with every operator', () => {
  for (const op of ['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=']) {
    assert.deepEqual(body(`x ${op} y + 1`), [`x ${op} (y + 1)`])
  }
  assert.deepEqual(body('a[i].hp -= 1\npick(2).hp = 30\ns.x = x'), ['a[i].hp -= 1', 'pick(2).hp = 30', 's.x = x'])
})

test('if / else if / else', () => {
  assert.deepEqual(body('if a { f() }'), ['if a { f() }'])
  assert.deepEqual(body('if a { f() } else { g() }'), ['if a { f() } else { g() }'])
  assert.deepEqual(body('if a { } else if b { } else if c { } else { h() }'), ['if a {} else if b {} else if c {} else { h() }'])
  assert.deepEqual(body('if a {\n  f()\n}\nelse if b {\n  g()\n}\n\n// note\nelse {\n  h()\n}'), ['if a { f() } else if b { g() } else { h() }'])
  // the { always starts the block
  assert.deepEqual(body('if a < b { }'), ['if (a < b) {}'])
  assert.deepEqual(body('if f(x) { }'), ['if f(x) {}'])
})

test('while, loop, for', () => {
  assert.deepEqual(body('while n < 3 { n += 1 }'), ['while (n < 3) { n += 1 }'])
  assert.deepEqual(body('loop { break }'), ['loop { break }'])
  assert.deepEqual(body('for i in 0..10 { continue }'), ['for i in 0..10 { continue }'])
  assert.deepEqual(body('for i in a + 1..b * 2 step -3 { }'), ['for i in (a + 1)..(b * 2) step (-3) {}'])
  assert.deepEqual(body('for i in lo()..hi(1) step K { }'), ['for i in lo()..hi(1) step K {}'])
  assert.deepEqual(body('for i in\n  0..\n  4 step\n  2 { }'), ['for i in 0..4 step 2 {}'])
})

test('return with and without a value', () => {
  assert.deepEqual(body('return'), ['return'])
  assert.deepEqual(body('return a + 1'), ['return (a + 1)'])
  assert.deepEqual(body('if a { return }\nreturn\nf()'), ['if a { return }', 'return', 'f()'])
  assert.deepEqual(body('return; f()'), ['return', 'f()'])
})

test('call statements and nested blocks', () => {
  assert.deepEqual(body('f()\ng(1, 2)\n{ let x = 1\n { h(x) } }'), ['f()', 'g(1, 2)', '{ let x = 1; { h(x) } }'])
})

test('statement terminators: newline, ;, or the closing brace', () => {
  assert.deepEqual(body('a = 1; b = 2; f()'), ['a = 1', 'b = 2', 'f()'])
  assert.deepEqual(body('a = 1;;\n;\nb = 2;'), ['a = 1', 'b = 2'])
  // a statement that ends with a block needs no terminator
  assert.deepEqual(body('if a { } f()'), ['if a {}', 'f()'])
  assert.deepEqual(body('while a { } loop { } for i in 0..1 { } { } x = 1'), ['while a {}', 'loop {}', 'for i in 0..1 {}', '{}', 'x = 1'])
  assert.deepEqual(bad('fn f() { a = 1 b = 2 }'), ['E_SYNTAX@1:16'])
  assert.deepEqual(bad('fn f() { f() g() }'), ['E_SYNTAX@1:14'])
})

test('expressions continue across lines after an operator or inside brackets', () => {
  assert.deepEqual(body('let x = 1 +\n  2 *\n  3'), ['let x = (1 + (2 * 3))'])
  assert.deepEqual(body('let y = max(\n  4,\n  5\n)'), ['let y = max(4, 5)'])
  assert.deepEqual(body('x =\n  a[\n    1\n  ]'), ['x = a[1]'])
  assert.deepEqual(body('let ok = a &&\n  b ||\n  c'), ['let ok = ((a && b) || c)'])
})

test('node positions point at the first token', () => {
  const f = ok('fn f() {\n  let a = 1\n  a = foo(a) + bar\n}')[0]
  const [l, a] = f.body.stmts
  assert.deepEqual([l.line, l.col, l.nameLine, l.nameCol], [2, 3, 2, 7])
  assert.deepEqual([a.line, a.col, a.opLine, a.opCol], [3, 3, 3, 5])
  assert.deepEqual([a.value.line, a.value.col, a.value.opCol], [3, 7, 14])
  assert.deepEqual([a.value.right.line, a.value.right.col], [3, 16])
  assert.deepEqual([f.line, f.col, f.fnCol, f.body.endLine, f.body.endCol], [1, 4, 1, 4, 1])
})

// --- errors and recovery ---------------------------------------------------

test('what is not a statement', () => {
  assert.deepEqual(bad('fn f() { 1 + 2 }'), ['E_SYNTAX@1:10'])
  assert.deepEqual(bad('fn f() { x }'), ['E_SYNTAX@1:10'])
  assert.deepEqual(bad('fn f() { a.b }'), ['E_SYNTAX@1:10'])
  assert.deepEqual(bad('fn f() { x == 1 }'), ['E_SYNTAX@1:10'])
  assert.deepEqual(bad('fn f() { let x }'), ['E_SYNTAX@1:14'])
  assert.deepEqual(bad('fn f() { var x = 1 }'), ['E_SYNTAX@1:10'])
  assert.deepEqual(bad('fn f() { const X = 1 }'), ['E_SYNTAX@1:10'])
  assert.deepEqual(bad('fn f() { else { } }'), ['E_SYNTAX@1:10'])
  assert.deepEqual(bad('fn f() { if a { } else g() }'), ['E_SYNTAX@1:24'])
})

test('what is not a declaration', () => {
  assert.deepEqual(bad('trace(1)'), ['E_SYNTAX@1:1'])
  assert.deepEqual(bad('let x = 1'), ['E_SYNTAX@1:1'])
  assert.deepEqual(bad('x = 1'), ['E_SYNTAX@1:1'])
  assert.deepEqual(bad('}'), ['E_SYNTAX@1:1'])
  assert.deepEqual(bad('var x'), ['E_SYNTAX@1:6'])
  assert.deepEqual(bad('const X'), ['E_SYNTAX@1:8'])
  assert.deepEqual(bad('const X: int'), ['E_SYNTAX@1:13'])
  assert.deepEqual(bad('fn f() -> { }'), ['E_SYNTAX@1:11'])
  assert.deepEqual(bad('fn f(): int { }'), ['E_SYNTAX@1:7'])
  assert.deepEqual(bad('fn f(a) { }'), ['E_SYNTAX@1:7'])
  assert.deepEqual(bad('fn f(a: int,) { }'), ['E_SYNTAX@1:13'])
  assert.deepEqual(bad('struct P { x }'), ['E_SYNTAX@1:14'])
  assert.deepEqual(bad('struct P { x: int y: int }'), ['E_SYNTAX@1:19'])
  assert.deepEqual(bad('var a: int[]'), ['E_SYNTAX@1:12'])
  assert.deepEqual(bad('var a: int[2][3]'), ['E_SYNTAX@1:14'])
  assert.deepEqual(bad('var a: [3]'), ['E_SYNTAX@1:8'])
})

test('keywords cannot be names', () => {
  assert.deepEqual(bad('fn f() { let while = 1 }'), ['E_SYNTAX@1:14'])
  assert.deepEqual(bad('fn for() { }'), ['E_SYNTAX@1:4'])
  assert.deepEqual(bad('var int = 1'), ['E_SYNTAX@1:5'])
  assert.deepEqual(bad('struct ref { }'), ['E_SYNTAX@1:8'])
  assert.deepEqual(bad('fn f(step: int) { }'), ['E_SYNTAX@1:6'])
  assert.deepEqual(bad('fn f() { let x = a.in }'), ['E_SYNTAX@1:20'])
  assert.deepEqual(bad('fn f() { let x = bool }'), ['E_SYNTAX@1:18'])
  assert.deepEqual(bad('fn f() { let x = int }'), ['E_SYNTAX@1:18'])
  assert.deepEqual(bad('fn f() { let nil = 1 }'), ['E_SYNTAX@1:14'])
  assert.deepEqual(bad('var nil = 1'), ['E_SYNTAX@1:5'])
  assert.deepEqual(bad('fn f() { let x = a.nil }'), ['E_SYNTAX@1:20'])
})

test('unbalanced brackets', () => {
  assert.deepEqual(bad('fn f( { }'), ['E_SYNTAX@1:7'])
  assert.deepEqual(bad('fn f() { g(1 }'), ['E_SYNTAX@1:14'])
  assert.deepEqual(bad('fn f() { let x = (1 + 2 }'), ['E_SYNTAX@1:25'])
  assert.deepEqual(bad('fn f() { let x = a[1 }'), ['E_SYNTAX@1:22'])
  assert.deepEqual(bad('fn f() { g(1,) }'), ['E_SYNTAX@1:14'])
  assert.deepEqual(bad('fn f() {'), ['E_SYNTAX@1:9'])
  assert.deepEqual(bad('fn f() { if a {'), ['E_SYNTAX@1:16'])
})

test('one error per broken statement, and parsing carries on', () => {
  const r = parseSource(`fn a() {
  let x = 1 +
  let y = )
  good(1)
  let z = * 2
  also_good()
}
fn b() { fine() }
`)
  assert.deepEqual(
    r.errors.map((e) => `${e.code}@${e.line}:${e.col}`),
    ['E_SYNTAX@3:3', 'E_SYNTAX@3:11', 'E_SYNTAX@5:11']
  )
  assert.deepEqual(r.decls.map((d) => [d.kind, d.name, d.broken]), [
    ['Fn', 'a', false],
    ['Fn', 'b', false],
  ])
  // the statements that did parse are kept; broken lets keep their name
  assert.deepEqual(r.decls[0].body.stmts.map((s) => s.kind + (s.name ? ' ' + s.name : '')), [
    'Let x', 'Let y', 'ExprStmt', 'Let z', 'ExprStmt',
  ])
  assert.equal(r.decls[0].body.stmts[1].init.kind, 'Error')
})

test('a missing } is reported where the next declaration starts', () => {
  const r = parseSource('fn a() {\n  if x {\n    f()\n\nfn b() { g() }\nstruct P { x: int }')
  assert.deepEqual(r.errors.map((e) => `${e.code}@${e.line}:${e.col}`), ['E_SYNTAX@5:1'])
  assert.deepEqual(r.decls.map((d) => d.name), ['a', 'b', 'P'])
})

test('a declaration with a broken header keeps its name and is marked broken', () => {
  const r = parseSource('fn helper( { }\nconst K = \nvar v: = 3\nstruct S { x }\nfn fine() { }')
  assert.deepEqual(r.decls.map((d) => [d.kind, d.name, d.broken]), [
    ['Fn', 'helper', true],
    ['Const', 'K', true],
    ['Var', 'v', true],
    ['Struct', 'S', true],
    ['Fn', 'fine', false],
  ])
  assert.equal(r.errors.length, 4)
})

test('lines with a lexical error do not get a second, syntactic one', () => {
  const r = parseSource('fn f() {\n  let x = 1 @ 2\n  trace("abc)\n  g()\n}')
  assert.deepEqual(r.errors.map((e) => `${e.code}@${e.line}:${e.col}`), ['E_SYNTAX@2:13', 'E_SYNTAX@3:9'])
})

test('nesting deeper than the limit is E_LIMIT, not a crash', () => {
  const deep = 'fn f() { let x = ' + '('.repeat(5000) + '1' + ')'.repeat(5000) + ' }'
  assert.deepEqual(parseSource(deep).errors.map((e) => e.code), ['E_LIMIT'])
  const blocks = 'fn f() ' + '{ '.repeat(3000) + '}'.repeat(3000)
  assert.deepEqual(parseSource(blocks).errors.map((e) => e.code), ['E_LIMIT'])
  const minus = 'fn f() { let x = ' + '-'.repeat(4000) + '1 }'
  assert.deepEqual(parseSource(minus).errors.map((e) => e.code), ['E_LIMIT'])
  // reasonable nesting is fine
  ok('fn f() { let x = ' + '('.repeat(50) + '1' + ')'.repeat(50) + ' }')
  ok('fn f() ' + '{ '.repeat(50) + '}'.repeat(50))
  // long else-if chains and long operator chains are not "deep"
  ok('fn f() { if a { }' + ' else if a { }'.repeat(500) + ' }')
  ok('fn f() { let x = 1' + ' + 1'.repeat(2000) + ' }')
})

test('the parser never throws on token soup', () => {
  const pieces = ['fn', 'var', 'const', 'struct', 'let', 'if', 'else', 'while', 'loop', 'for', 'in', 'step', 'break',
    'continue', 'return', 'true', 'nil', 'int', 'ref', 'x', 'y', 'f', '1', '2.5', '"s"', '(', ')', '[', ']', '{', '}', ',', ':',
    ';', '.', '..', '->', '=', '+=', '+', '-', '*', '<', '==', '&&', '!', '&', '\n', '\n']
  let seed = 12345
  const rnd = (n) => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff
    return seed % n
  }
  for (let i = 0; i < 400; i++) {
    let src = ''
    const n = 1 + rnd(40)
    for (let k = 0; k < n; k++) src += pieces[rnd(pieces.length)] + ' '
    const r = parseSource(src)
    assert.ok(Array.isArray(r.decls), src)
    for (const e of r.errors) {
      assert.ok(e.line >= 1 && e.col >= 1 && typeof e.message === 'string' && e.message.length > 0, src)
    }
  }
})
