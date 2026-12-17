// Black-box tests for diagnostics (docs/spec/04-wick.md §8): every code with its
// position, several errors in one program, and "never throws on bad input".
//
// Positions: «…» marks the offending token in each source. Where there is only one
// token that can be called offending (an unknown name, a second declaration, a stray
// token) the diagnostic must point exactly at it; where several tokens of a construct
// could be meant (a type mismatch, a wrong argument count) it must point somewhere
// inside the marked construct.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { traces } from '../../helpers.js'
import {
  compile, checkDiagnostic, errorsOf, expectError, expectErrorAt, expectErrorIn, ERROR_CODES, rng,
} from './_util.js'

/** [code, marked source] — the first diagnostic points exactly at the start of the mark. */
const EXACT = [
  // E_SYNTAX: the first token that cannot continue the program
  ['E_SYNTAX', 'fn init() {\n  let x = «)»\n}'],
  ['E_SYNTAX', 'fn init() {\n  let x = 1 «2»\n}'],
  ['E_SYNTAX', '«trace»(1)\nfn init() { }'],
  ['E_SYNTAX', 'var g = 1\n\n  «g» = 2\n'],
  ['E_SYNTAX', 'fn init() {\n  let «if» = 1\n}'],
  ['E_SYNTAX', 'struct P { x: int «y»: int }'],
  ['E_SYNTAX', 'var a: int[«]»'],
  ['E_SYNTAX', 'fn init() {\n  trace(1 + «)»\n}'],
  ['E_SYNTAX', 'fn init() {\n  let a = 1\n  «else» { }\n}'],
  ['E_SYNTAX', 'fn f(a: int, «)» { }'],
  ['E_SYNTAX', 'fn init() {\n  let a = 1 +\n«}»'],
  ['E_SYNTAX', 'fn init() {\n  for i «=» 0..3 { }\n}'],
  ['E_SYNTAX', 'fn init() {\n  let a = 1 < 2 «<» 3\n}'],
  ['E_SYNTAX', 'fn work() -> «{» }'],
  ['E_SYNTAX', 'fn init() {\n  let a = 1 «#» 2\n}'],
  ['E_SYNTAX', 'fn init() {\n  let a = 1\n}\n«}»'],
  ['E_SYNTAX', 'fn «(») { }'],
  ['E_SYNTAX', 'var «1» = 2'],
  ['E_SYNTAX', 'const A : «=» 2'],
  ['E_SYNTAX', 'fn init() {\n  while «{» }\n}'],
  ['E_SYNTAX', 'fn init() {\n  let a = («)»\n}'],
  ['E_SYNTAX', 'var p: ref «int»'],
  ['E_SYNTAX', 'fn init() {\n\tlet a = 1 «2»\n}'],
  // E_UNDEFINED: the unknown name
  ['E_UNDEFINED', 'fn init() {\n  let a = 1 + «nope»\n}'],
  ['E_UNDEFINED', 'fn init() {\n  «nope»(1)\n}'],
  ['E_UNDEFINED', 'fn init() {\n  «nope» = 1\n}'],
  ['E_UNDEFINED', 'fn init() {\n  let a = abs(«nope»)\n}'],
  ['E_UNDEFINED', 'fn init() {\n  let a = 1 + «nope»(2)\n}'],
  ['E_UNDEFINED', 'var g: «Nope»'],
  ['E_UNDEFINED', 'var g: «Nope»[4]'],
  ['E_UNDEFINED', 'fn f(a: int, b: «Nope») { }'],
  ['E_UNDEFINED', 'struct S { a: int, b: «Nope» }'],
  ['E_UNDEFINED', 'struct P { x: int }\nvar p: P\nfn init() {\n  p.«zz» = 1\n}'],
  ['E_UNDEFINED', 'struct P { x: int }\nvar p: P\nfn init() {\n  let v = 1 + p.«zz»\n}'],
  ['E_UNDEFINED', 'fn init() {\n  trace(1)\n  trace(«later»)\n  let later = 2\n}'],
  ['E_UNDEFINED', 'const A = «B» + 1\nconst B = 2'],
  ['E_UNDEFINED', 'fn init() {\n  if true { let inner = 1 }\n  trace(«inner»)\n}'],
  ['E_UNDEFINED', 'fn init() {\n  for i in 0..3 { }\n  trace(«i»)\n}'],
  ['E_UNDEFINED', 'var a: int[«N»]'],
  ['E_UNDEFINED', 'fn init() {\n  let s = «trace_int»\n}'],
  ['E_UNDEFINED', 'fn init() {\n  «print_str»("a", 0, 0, 1)\n}'],
  // E_REDEFINED: the second declaration's name
  ['E_REDEFINED', 'var a = 1\nvar «a» = 2'],
  ['E_REDEFINED', 'fn f() { }\nfn «f»() { }'],
  ['E_REDEFINED', 'struct S { a: int }\nstruct «S» { b: int }'],
  ['E_REDEFINED', 'fn «trace»() { }'],
  ['E_REDEFINED', 'fn «abs»(x: int) -> int { return x }'],
  ['E_REDEFINED', 'fn f(a: int, «a»: int) { }'],
  ['E_REDEFINED', 'fn init() {\n  let x = 1\n  let «x» = 2\n}'],
  ['E_REDEFINED', 'fn f(count: int) {\n  let «count» = 2\n}'],
  ['E_REDEFINED', 'struct S { a: int, «a»: fix }'],
  ['E_REDEFINED', 'const A = 1\nvar «A» = 2'],
  ['E_REDEFINED', 'var A = 1\nconst «A» = 2'],
  ['E_REDEFINED', 'const «BTN_A» = 1'],
  ['E_REDEFINED', 'var «SCREEN_W» = 1'],
  // E_CONTROL: the keyword
  ['E_CONTROL', 'fn init() {\n  «break»\n}'],
  ['E_CONTROL', 'fn init() {\n  «continue»\n}'],
  ['E_CONTROL', 'fn init() {\n  if true { «break» }\n}'],
  ['E_CONTROL', 'fn init() {\n  while false { }\n  «continue»\n}'],
  ['E_CONTROL', 'fn init() {\n  { { «break» } }\n}'],
  // E_CONST: a literal that is out of range
  ['E_CONST', 'const A = «4294967296»'],
  ['E_CONST', 'fn init() {\n  let a = 1 + «99999999999»\n}'],
  ['E_CONST', 'const F = «32768.0»'],
  ['E_CONST', 'var g: fix = «40000.5»'],
]

for (const [code, src] of EXACT) {
  test(`${code} at the offending token: ${JSON.stringify(src)}`, () => {
    expectErrorAt(src, code)
  })
}

/** [code, marked source] — the first diagnostic points into the marked construct. */
const WITHIN = [
  ['E_TYPE', 'fn init() {\n  «let x: int = 1.5»\n}'],
  ['E_TYPE', 'fn init() {\n  let b = «1 + true»\n}'],
  ['E_TYPE', 'fn init() {\n  let ok = 1\n  «if 1» { }\n}'],
  ['E_TYPE', 'fn init() {\n  «while 1.5» { }\n}'],
  ['E_TYPE', 'var g: int\nfn init() {\n  «g = "s"»\n}'],
  ['E_TYPE', 'fn f(a: int) { }\nfn init() {\n  «f(true)»\n}'],
  ['E_TYPE', 'fn f() { }\nfn init() {\n  «let x = f()»\n}'],
  ['E_TYPE', 'fn f() -> int {\n  «return true»\n}'],
  ['E_TYPE', 'fn f() {\n  «return 1»\n}'],
  ['E_TYPE', 'fn f() -> int {\n  «return»\n}'],
  ['E_TYPE', 'var a: int[2]\nfn init() {\n  «a[true] = 1»\n}'],
  ['E_TYPE', 'fn init() {\n  let x = «!5»\n}'],
  ['E_TYPE', '«var g: fix = true»'],
  ['E_TYPE', 'var ok = 1\n«var a: int[2] = [1, true]»'],
  ['E_TYPE', 'fn init() {\n  let i = 1\n  «i += 1.5»\n}'],
  ['E_TYPE', 'fn init() {\n  «clear(1.5)»\n}'],
  ['E_TYPE', 'fn init() {\n  let a = 1\n  let b = «a << 1.0»\n}'],
  ['E_TYPE', 'fn init() {\n  «for i in 0..true» { }\n}'],
  ['E_TYPE', 'fn init() {\n  «let b: byte = 1»\n}'],
  ['E_TYPE', 'struct P { x: int }\nvar p: P\nfn init() {\n  «let q = p»\n}'],
  ['E_TYPE', 'var n = 1\nfn init() {\n  let v = «n.x»\n}'],
  ['E_TYPE', 'var n = 1\nfn init() {\n  let v = «n[0]»\n}'],
  ['E_TYPE', '«fn f(a: int[4])» { }'],
  ['E_ARGS', 'fn f(a: int) { }\nfn init() {\n  «f(1, 2)»\n}'],
  ['E_ARGS', 'fn f(a: int) { }\nfn init() {\n  «f()»\n}'],
  ['E_ARGS', 'fn init() {\n  let v = «abs()»\n}'],
  ['E_ARGS', 'fn init() {\n  «plot(1, 2)»\n}'],
  ['E_ARGS', 'fn init() {\n  trace(1)\n  «clear(1, 2)»\n}'],
  ['E_ARGS', 'fn init() {\n  let v = 1 + «max(1, 2, 3)» * 2\n}'],
  ['E_ARGS', 'fn init() {\n  let v = «bits()»\n}'],
  ['E_CONST', 'var g = 1\n«const A = g + 1»'],
  ['E_CONST', 'const A = «1 / 0»'],
  ['E_CONST', 'const A = 5\nconst B = «A % (A - 5)»'],
  ['E_CONST', '«var a: int[0]»'],
  ['E_CONST', 'var n = 4\n«var a: int[n]»'],
  ['E_CONST', 'fn init() {\n  «for i in 0..3 step 0» { }\n}'],
  ['E_CONST', 'fn init() {\n  let s = 2\n  «for i in 0..3 step s» { }\n}'],
  ['E_CONST', 'fn f() -> int { return 1 }\n«var a: int = f()»'],
  ['E_CONST', 'var a = 1\n«var b = a»'],
  ['E_CONST', 'struct S { «cells: int[-1]» }'],
  ['E_LVALUE', 'fn init() {\n  «1 = 2»\n}'],
  ['E_LVALUE', 'const A = 1\nfn init() {\n  «A = 2»\n}'],
  ['E_LVALUE', 'fn f() -> int { return 1 }\nfn init() {\n  «f() = 2»\n}'],
  ['E_LVALUE', 'fn init() {\n  «BTN_A += 1»\n}'],
  ['E_LVALUE', 'var g = 1\nfn init() {\n  «g + 1 = 3»\n}'],
  ['E_LVALUE', 'var g = 1\nfn init() {\n  let a = 1\n  «-g = a»\n}'],
  ['E_ENTRY', '«fn init(a: int)» { }'],
  ['E_ENTRY', 'var g = 1\n«fn update() -> int» { return 0 }'],
  ['E_ENTRY', 'fn helper() { }\n\n«fn draw(x: fix, y: fix) -> bool» { return true }'],
  ['E_LIMIT', 'var a: byte[20000]\n«var b: byte[20000]»'],
  ['E_LIMIT', 'var ok = 1\n«var a: int[9000]»'],
]

for (const [code, src] of WITHIN) {
  test(`${code} inside the offending construct: ${JSON.stringify(src)}`, () => {
    expectErrorIn(src, code)
  })
}

test('the tables above exercise every diagnostic code', () => {
  const seen = new Set([...EXACT, ...WITHIN].map(([code]) => code))
  assert.deepEqual([...seen].sort(), [...ERROR_CODES].sort())
})

test('columns count characters from 1; a tab is one column; CRLF does not shift lines', () => {
  expectErrorAt('«@»', 'E_SYNTAX')
  expectErrorAt('\n\n\n«@»', 'E_SYNTAX')
  expectErrorAt('\t\t«@»', 'E_SYNTAX')
  expectErrorAt('fn init() {\r\n  let a = 1\r\n  let b = «nope»\r\n}\r\n', 'E_UNDEFINED')
  expectErrorAt('// comment\n/* a\n   block\n   comment */ var g: «Nope»', 'E_UNDEFINED')
  expectErrorAt('fn init() {\n  let s = "a // not a comment"; let t = «nope»\n}', 'E_UNDEFINED')
  expectErrorAt(`fn init() {\n${'  trace(1)\n'.repeat(500)}  trace(«nope»)\n}`, 'E_UNDEFINED')
  expectErrorAt(`fn init() {\n  let a = ${'1 + '.repeat(200)}«nope»\n}`, 'E_UNDEFINED')
})

// ---------------------------------------------------------------------------
// Several errors

const bySource = (errors) => errors.every((e, i) => i === 0 || e.line > errors[i - 1].line || (e.line === errors[i - 1].line && e.col >= errors[i - 1].col))

test('independent errors in different declarations are all reported, in source order', () => {
  const src = [
    'var g: int = true', // 1 E_TYPE
    'fn a() { nope = 1 }', // 2 E_UNDEFINED
    'fn b() { let x: int = 1.5 }', // 3 E_TYPE
    'fn c() { abs() }', // 4 E_ARGS
    'fn d() { break }', // 5 E_CONTROL
    'fn e() { 1 = 2 }', // 6 E_LVALUE
    'fn draw(x: int) { }', // 7 E_ENTRY
    'fn trace() { }', // 8 E_REDEFINED
    'const K = 1 / 0', // 9 E_CONST
    'fn ok() -> int { return 1 }',
  ].join('\n')
  const errors = errorsOf(src)
  assert.deepEqual(
    errors.map((e) => [e.code, e.line]),
    [
      ['E_TYPE', 1], ['E_UNDEFINED', 2], ['E_TYPE', 3], ['E_ARGS', 4], ['E_CONTROL', 5],
      ['E_LVALUE', 6], ['E_ENTRY', 7], ['E_REDEFINED', 8], ['E_CONST', 9],
    ]
  )
})

test('independent errors inside one function are all reported, in source order', () => {
  const errors = errorsOf(`fn init() {
  let a = nope1
  let b: bool = 5
  missing()
  let c = 1
  c = "text"
  trace(nope2)
}
`)
  assert.deepEqual(errors.map((e) => [e.code, e.line]), [
    ['E_UNDEFINED', 2], ['E_TYPE', 3], ['E_UNDEFINED', 4], ['E_TYPE', 6], ['E_UNDEFINED', 7],
  ])
})

test('one mistake gives one diagnostic, not a cascade', () => {
  // the unknown name is the only thing wrong; uses of the variable it initialises are fine
  const errors = errorsOf(`fn init() {
  let a = nope + 1
  let b = a * 2
  trace(a + b)
}
`)
  assert.deepEqual(errors.map((e) => [e.code, e.line]), [['E_UNDEFINED', 2]])
  const one = errorsOf('fn f(a: Nope) -> int {\n  return 1\n}\nfn init() { trace(1) }')
  assert.deepEqual(one.map((e) => [e.code, e.line]), [['E_UNDEFINED', 1]])
})

test('diagnostics are always in source order', () => {
  const programs = [
    'fn a() { x = 1 }\nfn b() { y = 2 }\nfn c() { break }\n',
    'fn init() {\n  let a = p + q + r\n  let b = s(t, u)\n}',
    'var a: Nope\nvar b: Nada\nvar a = 1\nfn f() { f(1); g() }',
    'struct S { a: Nope, a: int }\nstruct S { }\nvar s: S\nfn init() { s.zz = 1; s.a = true }',
    'fn init() {\n  let a = )\n}\nfn other() {\n  let b = (\n}\nfn third() { let c = ] }',
    'const A = 1 / 0\nconst B = A + nope\nvar g: int[B]\nfn init() { for i in 0..3 step g { } }',
  ]
  for (const src of programs) {
    const errors = errorsOf(src)
    assert.ok(bySource(errors), `not in source order:\n${errors.map((e) => `${e.line}:${e.col} ${e.code}`).join('\n')}\n${src}`)
  }
})

test('a syntax error in one function does not hide one in a later function', () => {
  const errors = errorsOf('fn a() {\n  let x = )\n}\n\nfn b() {\n  let y = 1 2\n}\n')
  assert.deepEqual(errors[0].code, 'E_SYNTAX')
  assert.equal(errors[0].line, 2)
  assert.ok(errors.some((e) => e.code === 'E_SYNTAX' && e.line === 6), JSON.stringify(errors))
})

// ---------------------------------------------------------------------------
// Messages

test('messages name what is wrong', () => {
  const msg = (src, code) => expectError(src, code).message
  assert.match(msg('fn init() { let a = wibble }', 'E_UNDEFINED'), /wibble/)
  assert.match(msg('fn init() { wobble(1) }', 'E_UNDEFINED'), /wobble/)
  assert.match(msg('var g: Wubble', 'E_UNDEFINED'), /Wubble/)
  assert.match(msg('struct P { x: int }\nvar p: P\nfn init() { p.wabble = 1 }', 'E_UNDEFINED'), /wabble/)
  assert.match(msg('var twice = 1\nvar twice = 2', 'E_REDEFINED'), /twice/)
  assert.match(msg('fn sin() { }', 'E_REDEFINED'), /sin/)
  const t = msg('var lives = 3\nfn init() { lives = 1.5 }', 'E_TYPE')
  assert.match(t, /fix/)
  assert.match(t, /int/)
  const b = msg('fn init() { if 1 { } }', 'E_TYPE')
  assert.match(b, /bool/)
  const a = msg('fn two(a: int, b: int) { }\nfn init() { two(1) }', 'E_ARGS')
  assert.match(a, /two/)
  assert.match(a, /2/)
  assert.match(msg('fn update(dt: fix) { }', 'E_ENTRY'), /update/)
  for (const src of ['fn init() { break }', 'const X = 1 / 0', 'fn init() { 1 = 2 }', 'var big: int[9000]', 'fn init( { }']) {
    const e = errorsOf(src)[0]
    assert.ok(e.message.trim().length >= 10, `a message should be a sentence, got ${JSON.stringify(e.message)}`)
    assert.ok(!/undefined|\[object|NaN/.test(e.message), `the message leaks an internal value: ${e.message}`)
  }
})

// ---------------------------------------------------------------------------
// Never throws

/** Compile anything; the result must be a well-formed success or failure. */
function mustNotThrow(src) {
  let r
  try {
    r = compile(src)
  } catch (err) {
    assert.fail(`compile() threw ${err && err.name}: ${err && err.message}\n--- source ---\n${src.length > 2000 ? src.slice(0, 2000) + '…' : src}`)
  }
  assert.equal(typeof r.ok, 'boolean')
  if (r.ok) {
    assert.ok(r.code instanceof Uint8Array && r.data instanceof Uint8Array)
    assert.ok(r.code.length <= 65536 && r.data.length <= 32768)
  } else {
    assert.ok(Array.isArray(r.errors) && r.errors.length > 0, 'a failure needs at least one diagnostic')
    for (const e of r.errors) checkDiagnostic(e, src)
  }
  return r
}

const VALID = `const N = 4
const SPEED = 1.5
struct Vec { x: fix, y: fix }
struct Mob { pos: Vec, hp: byte, name: str, trail: int[N], target: ref Mob, live: bool }
var mobs: Mob[N]
var score = 0
var table: byte[8] = [1, 2, 3, 0x10, 0b11, 'a']
fn dist(a: ref Vec, b: ref Vec) -> fix {
  let dx = a.x - b.x
  let dy = a.y - b.y
  return sqrt(dx * dx + dy * dy)
}
fn pick(i: int) -> ref Mob { return &mobs[i % N] }
fn init() {
  for i in 0..N {
    let m = pick(i)
    m.pos.x = i * SPEED
    m.hp = 200 + i
    m.name = "mob\\n"
    m.target = pick(i + 1)
    m.live = i % 2 == 0 || i > 2
  }
  /* block comment */ score = -1 // line comment
}
fn update() {
  let total: fix = 0
  for i in N - 1..-1 step -1 {
    let m = &mobs[i]
    if !m.live { continue } else if m.hp > 250 { break }
    total += dist(&m.pos, &m.target.pos)
    m.trail[i] <<= 1; m.trail[i] |= table[i] & ~3 ^ 1
  }
  while score < 10 && total >= 0 { score += 1 }
  loop { if score % 2 == 0 { break }
    score = score / 3 * 2 }
  trace(total)
}
fn draw() {
  clear(1)
  print("score", 2, 2, 7)
  print(score, 40.5, 2, 7)
  rect(0, 0, SCREEN_W, SCREEN_H, 3)
}
`

test('the reference program used for mutation is valid', () => {
  const r = mustNotThrow(VALID)
  assert.equal(r.ok, true, r.ok ? '' : r.errors.map((e) => `${e.line}:${e.col} ${e.code} ${e.message}`).join('\n'))
})

test('never throws: every prefix of a valid program', () => {
  for (let n = 0; n <= VALID.length; n++) mustNotThrow(VALID.slice(0, n))
})

test('never throws: every suffix of a valid program (sampled)', () => {
  for (let n = 0; n <= VALID.length; n += 3) mustNotThrow(VALID.slice(n))
})

test('never throws: single-character deletions, replacements and insertions', () => {
  const r = rng(0xd1a6)
  const chars = ' \n\t(){}[]<>=!&|^~+-*/%.,:;"\'\\#@$?`_0123456789abxyzEXfn'
  for (let i = 0; i < 1500; i++) {
    const at = r.int(VALID.length)
    const c = chars[r.int(chars.length)]
    const kind = r.int(3)
    const src =
      kind === 0 ? VALID.slice(0, at) + VALID.slice(at + 1)
      : kind === 1 ? VALID.slice(0, at) + c + VALID.slice(at + 1)
      : VALID.slice(0, at) + c + VALID.slice(at)
    mustNotThrow(src)
  }
})

test('never throws: lines removed, duplicated and swapped', () => {
  const r = rng(0x11ae5)
  const lines = VALID.split('\n')
  for (let i = 0; i < lines.length; i++) {
    mustNotThrow(lines.filter((_, k) => k !== i).join('\n'))
    mustNotThrow([...lines.slice(0, i), lines[i], ...lines.slice(i)].join('\n'))
  }
  for (let i = 0; i < 300; i++) {
    const copy = [...lines]
    const a = r.int(copy.length)
    const b = r.int(copy.length)
    ;[copy[a], copy[b]] = [copy[b], copy[a]]
    mustNotThrow(copy.join('\n'))
  }
})

test('never throws: random token soup', () => {
  const r = rng(0x50fa)
  const tokens = [
    'const', 'var', 'struct', 'fn', 'let', 'if', 'else', 'while', 'loop', 'for', 'in', 'step', 'break',
    'continue', 'return', 'true', 'false', 'nil', 'int', 'fix', 'bool', 'byte', 'str', 'ref',
    '(', ')', '{', '}', '[', ']', ',', ':', ';', '->', '..', '.', '\n', '\n',
    '=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=',
    '||', '&&', '==', '!=', '<', '<=', '>', '>=', '|', '^', '&', '<<', '>>', '+', '-', '*', '/', '%', '!', '~',
    '0', '1', '42', '0xff', '0b101', '1.5', '0.0', '99999999999', '32768.5', "'a'", "'\\n'", '"s"', '""', '"unterminated',
    'x', 'y', 'init', 'update', 'draw', 'trace', 'print', 'abs', 'P', 'BTN_A', '_',
    '@', '#', '$', '?', '\\', '`', '/*', '*/', '//', "'", '"',
  ]
  for (let i = 0; i < 1500; i++) {
    const n = r.range(1, 40)
    let src = ''
    for (let k = 0; k < n; k++) src += r.pick(tokens) + (r.chance(0.8) ? ' ' : '')
    mustNotThrow(src)
  }
})

test('never throws: almost-valid function bodies', () => {
  const r = rng(0xb0d1e5)
  const stmts = [
    'let a = 1', 'let b: fix = a', 'a = a + 1', 'a +=', 'if a > 0 {', '}', '} else {', 'else', 'while a < 10 {',
    'loop {', 'for i in 0..a {', 'for i in 0..10 step 2 {', 'break', 'continue', 'return', 'return a', 'trace(a)',
    'g[a] = 1', 'g[', 'p.x = 1', 'p.', 'let r = &p', 'r.x += 1', 'f(a, ', 'f(a)', ')', '{', 'let', 'let c',
    'a = (a', 'a = a << ', 'p = p', 'g = g', 'let a = 2', 'undefined_thing()', 'a = b + c', '1 = 2', 'a = "s"',
  ]
  for (let i = 0; i < 1000; i++) {
    const n = r.range(1, 12)
    const body = []
    for (let k = 0; k < n; k++) body.push(r.pick(stmts))
    mustNotThrow(`struct P { x: int }\nvar p: P\nvar g: int[4]\nfn f(a: int) -> int {\n${body.join('\n')}\n}\nfn init() { f(1) }`)
  }
})

test('never throws: odd characters and degenerate inputs', () => {
  const inputs = [
    '\u0000', '\u0001\u0002\u0003', '\u007f', 'é', 'fn init() { let é = 1 }', '日本語', '😀', 'var s = "😀"', '﻿ fn init() { }',
    '\r', '\r\r\n\n\r', '\t\t\t', ';', ';;;;;;', '\n'.repeat(5000), ' '.repeat(100000), ';'.repeat(20000),
    '"', '"\\', '"\\"', "'", "''", "'\\", "'ab'", '/*', '/*/', '/**', '//', '/', '0x', '0b', '0b2', '1.', '.5', '1..', '1...2',
    '1e5', '0x1.8', '1_000', '00', '0x' + 'f'.repeat(500), '9'.repeat(500), '1.' + '9'.repeat(500), 'x'.repeat(100000),
    '"' + 'a'.repeat(70000) + '"', 'var s = "' + 'a'.repeat(70000) + '"', '// ' + 'c'.repeat(100000), '/* ' + 'c'.repeat(100000),
    'fn', 'fn f', 'fn f(', 'fn f()', 'fn f() {', 'fn f() ->', 'struct', 'struct S', 'struct S {', 'var', 'var a', 'var a:', 'var a =',
    'const', 'const A', 'const A =', 'var a: int[', 'var a: int[]', 'var a = [', 'var a: ref', 'var a: int = [1, 2',
    'fn init() { ' + 'let a = 1; '.repeat(5000) + '}', 'fn init() { ' + 'trace(1); '.repeat(5000) + '}',
    Array.from({ length: 2000 }, (_, i) => `var g${i} = ${i}`).join('\n'),
    Array.from({ length: 2000 }, (_, i) => `fn f${i}() { }`).join('\n'),
    Array.from({ length: 500 }, () => 'fn same() { }').join('\n'),
    Array.from({ length: 500 }, () => 'var same = nope').join('\n'),
    'struct A { b: B }\nstruct B { a: A }', 'struct A { a: A }', 'struct A { a: A[2] }', 'struct A { a: ref A }\nvar a: A',
    'const A = A', 'const A = B\nconst B = A', 'var a = a', 'fn f() -> int { return f() }', 'var a: int[a]',
  ]
  for (const src of inputs) mustNotThrow(src)
})

test('nested constructs of moderate depth compile and run correctly', () => {
  const depth = 60
  const src = `fn init() {\n  trace(${'('.repeat(depth)}7${')'.repeat(depth)})\n  trace(${'-'.repeat(depth + 1)}7)\n  ${'if true { '.repeat(depth)}trace(3)${' }'.repeat(depth)}\n}`
  const r = mustNotThrow(src)
  assert.equal(r.ok, true, r.ok ? '' : JSON.stringify(r.errors[0]))
  assert.deepEqual(traces(src), ['7', '-7', '3'])
})

test('never throws: absurdly deep nesting', () => {
  for (const depth of [1000, 20000]) {
    mustNotThrow(`fn init() { let a = ${'('.repeat(depth)}1${')'.repeat(depth)} }`)
    mustNotThrow(`fn init() { let a = ${'('.repeat(depth)}1 }`)
    mustNotThrow(`fn init() { let a = ${'-'.repeat(depth)}1 }`)
    mustNotThrow(`fn init() { let a = ${'!'.repeat(depth)}true }`)
    mustNotThrow(`fn init() { let a = ${'1 + '.repeat(depth)}1 }`)
    mustNotThrow(`fn init() { ${'{ '.repeat(depth)}${'} '.repeat(depth)} }`)
    mustNotThrow(`fn init() { ${'if true { '.repeat(depth)}${'} '.repeat(depth)} }`)
    mustNotThrow(`var g: int[4]\nfn init() { let a = ${'g['.repeat(depth)}0${']'.repeat(depth)} }`)
    mustNotThrow(`fn f(a: int) -> int { return a }\nfn init() { let a = ${'f('.repeat(depth)}0${')'.repeat(depth)} }`)
    mustNotThrow('{'.repeat(depth))
    mustNotThrow('('.repeat(depth))
    mustNotThrow('['.repeat(depth))
  }
})
