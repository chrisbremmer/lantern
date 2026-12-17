// Black-box tests for the complete typing table (docs/spec/04-wick.md §2, §4, §5).
//
// Every binary operator is tried against every pair of {int, fix, bool, str, ref P,
// ref Q}, and every unary operator against each type. The expected answer comes from
// the rules in §5; the actual static type of an accepted expression is found by
// probing which annotated `let` accepts it (int also fits a fix slot, so int is
// probed first).
//
// nil is tried everywhere as well. §2: it "has no type of its own: it may appear only
// where a `str` or `ref S` is expected — as the value of an assignment, initialiser,
// argument or `return`, and as one side of `==` / `!=` whose other side is a `str` or
// `ref`. Anywhere else … it is `E_TYPE`."
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compile, expectError, expectErrorOneOf, expectOk } from './_util.js'

const TYPES = ['int', 'fix', 'bool', 'str', 'refP', 'refQ']
const SPELL = { int: 'int', fix: 'fix', bool: 'bool', str: 'str', refP: 'ref P', refQ: 'ref Q' }

const DECLS = `
struct P { v: int }
struct Q { v: int }
var gp: P
var gp2: P
var gq: Q
var gq2: Q
`

// Operands whose value is only known at run time: parameters.
const PARAMS = 'i: int, j: int, f: fix, g: fix, b: bool, c: bool, s: str, t: str, r: ref P, q: ref P, o: ref Q, u: ref Q'
const VARS = { int: ['i', 'j'], fix: ['f', 'g'], bool: ['b', 'c'], str: ['s', 't'], refP: ['r', 'q'], refQ: ['o', 'u'] }
// Operands that are literals (or address-of expressions for refs).
const LITS = {
  int: ['3', '2'],
  fix: ['1.5', '2.5'],
  bool: ['true', 'false'],
  str: ['"a"', '"b"'],
  refP: ['&gp', '&gp2'],
  refQ: ['&gq', '&gq2'],
}

const numeric = (t) => t === 'int' || t === 'fix'
/** The types whose null value nil is. */
const nullable = (t) => t === 'str' || t === 'refP' || t === 'refQ'

const ARITH = ['+', '-', '*', '/', '%']
const BITWISE = ['&', '|', '^', '<<', '>>']
const ORDER = ['<', '<=', '>', '>=']
const EQUAL = ['==', '!=']
const LOGIC = ['&&', '||']

/** The result type §5 gives `a op b`, or null when it is a type error. */
function binaryResult(op, a, b) {
  if (ARITH.includes(op)) {
    if (!numeric(a) || !numeric(b)) return null
    return a === 'int' && b === 'int' ? 'int' : 'fix'
  }
  if (BITWISE.includes(op)) return a === 'int' && b === 'int' ? 'int' : null
  if (ORDER.includes(op)) return numeric(a) && numeric(b) ? 'bool' : null
  if (EQUAL.includes(op)) return (numeric(a) && numeric(b)) || a === b ? 'bool' : null
  if (LOGIC.includes(op)) return a === 'bool' && b === 'bool' ? 'bool' : null
  throw new Error(op)
}

function unaryResult(op, a) {
  if (op === '-') return numeric(a) ? a : null
  if (op === '!') return a === 'bool' ? 'bool' : null
  if (op === '~') return a === 'int' ? 'int' : null
  throw new Error(op)
}

const inFunction = (stmt) => `${DECLS}\nfn w(${PARAMS}) {\n  ${stmt}\n}\n`

/**
 * The static type the compiler gives an expression inside a function: one of TYPES,
 * 'E_TYPE' when it is rejected as a type error, or a description of anything else.
 */
function probe(expr) {
  const r = compile(inFunction(`let z = ${expr}`))
  if (!r.ok) return r.errors[0].code === 'E_TYPE' ? null : `${r.errors[0].code}: ${r.errors[0].message}`
  for (const t of ['int', 'bool', 'str', 'refP', 'refQ', 'fix']) {
    if (compile(inFunction(`let z: ${SPELL[t]} = ${expr}`)).ok) return t
  }
  return 'accepted, but fits no scalar type'
}

/** The same for a top-level constant expression. */
function probeConst(expr) {
  const r = compile(`const Z = ${expr}\n`)
  if (!r.ok) return r.errors[0].code === 'E_TYPE' ? null : `${r.errors[0].code}: ${r.errors[0].message}`
  for (const t of ['int', 'bool', 'fix']) {
    if (compile(`const Z = ${expr}\nfn w() {\n  let z: ${t} = Z\n}\n`).ok) return t
  }
  return 'accepted, but fits no scalar type'
}

test('the probe itself tells the scalar types apart', () => {
  assert.equal(probe('i'), 'int')
  assert.equal(probe('f'), 'fix')
  assert.equal(probe('b'), 'bool')
  assert.equal(probe('s'), 'str')
  assert.equal(probe('r'), 'refP')
  assert.equal(probe('o'), 'refQ')
  assert.equal(probe('1'), 'int')
  assert.equal(probe('1.0'), 'fix')
  assert.equal(probe('true'), 'bool')
  assert.equal(probe('"x"'), 'str')
  assert.equal(probe('&gp'), 'refP')
  assert.equal(probe('&gq'), 'refQ')
  assert.equal(probeConst('1'), 'int')
  assert.equal(probeConst('1.0'), 'fix')
  assert.equal(probeConst('false'), 'bool')
  // nil has no type, so it cannot give one to a let or a constant
  assert.equal(probe('nil'), null)
  assert.equal(probe('(nil)'), null)
  assert.equal(probeConst('nil'), null)
})

for (const op of [...ARITH, ...BITWISE, ...ORDER, ...EQUAL, ...LOGIC]) {
  test(`typing of ${op} against every pair of operand types (run-time operands)`, () => {
    const wrong = []
    for (const a of TYPES) {
      for (const b of TYPES) {
        const expr = `${VARS[a][0]} ${op} ${VARS[b][1]}`
        const want = binaryResult(op, a, b)
        const got = probe(expr)
        if (got !== want) wrong.push(`${SPELL[a]} ${op} ${SPELL[b]}: expected ${want ?? 'E_TYPE'}, got ${got ?? 'E_TYPE'}`)
      }
    }
    assert.deepEqual(wrong, [])
  })

  test(`typing of ${op} against every pair of operand types (literal operands)`, () => {
    const wrong = []
    for (const a of TYPES) {
      for (const b of TYPES) {
        const expr = `${LITS[a][0]} ${op} ${LITS[b][1]}`
        const want = binaryResult(op, a, b)
        const got = probe(expr)
        if (got !== want) wrong.push(`${expr}: expected ${want ?? 'E_TYPE'}, got ${got ?? 'E_TYPE'}`)
      }
    }
    assert.deepEqual(wrong, [])
  })

  test(`typing of ${op} in constant expressions`, () => {
    const wrong = []
    for (const a of ['int', 'fix', 'bool', 'str']) {
      for (const b of ['int', 'fix', 'bool', 'str']) {
        // comparing two string constants is legal but its value is an address: not probed here
        if (a === 'str' && b === 'str' && EQUAL.includes(op)) continue
        const expr = `${LITS[a][0]} ${op} ${LITS[b][1]}`
        const want = binaryResult(op, a, b)
        const got = probeConst(expr)
        if (got !== want) wrong.push(`const Z = ${expr}: expected ${want ?? 'E_TYPE'}, got ${got ?? 'E_TYPE'}`)
      }
    }
    assert.deepEqual(wrong, [])
  })
}

for (const op of [...ARITH, ...BITWISE, ...ORDER, ...EQUAL, ...LOGIC]) {
  test(`typing of ${op} with nil on either side, against every operand type`, () => {
    const wrong = []
    const expect = (expr, want, got) => {
      if (got !== want) wrong.push(`${expr}: expected ${want ?? 'E_TYPE'}, got ${got ?? 'E_TYPE'}`)
    }
    for (const a of TYPES) {
      const want = EQUAL.includes(op) && nullable(a) ? 'bool' : null
      for (const operand of [VARS[a][0], LITS[a][0]]) {
        for (const expr of [`${operand} ${op} nil`, `nil ${op} ${operand}`, `(nil) ${op} (${operand})`]) {
          expect(expr, want, probe(expr))
        }
      }
      if (a === 'int' || a === 'fix' || a === 'bool' || a === 'str') {
        for (const expr of [`${LITS[a][0]} ${op} nil`, `nil ${op} ${LITS[a][0]}`]) {
          expect(`const Z = ${expr}`, want, probeConst(expr))
        }
      }
    }
    // nil against nil has no type on either side
    expect(`nil ${op} nil`, null, probe(`nil ${op} nil`))
    expect(`const Z = nil ${op} nil`, null, probeConst(`nil ${op} nil`))
    assert.deepEqual(wrong, [])
  })
}

for (const op of ['-', '!', '~']) {
  test(`typing of unary ${op} against every operand type`, () => {
    const wrong = []
    for (const expr of [`${op}nil`, `${op}(nil)`]) {
      const got = probe(expr)
      if (got !== null) wrong.push(`${expr}: expected E_TYPE, got ${got}`)
      const constGot = probeConst(expr)
      if (constGot !== null) wrong.push(`const Z = ${expr}: expected E_TYPE, got ${constGot}`)
    }
    for (const a of TYPES) {
      const want = unaryResult(op, a)
      for (const operand of [VARS[a][0], LITS[a][0]]) {
        const expr = `${op}${operand}`
        const got = probe(expr)
        if (got !== want) wrong.push(`${expr}: expected ${want ?? 'E_TYPE'}, got ${got ?? 'E_TYPE'}`)
      }
      if (a === 'int' || a === 'fix' || a === 'bool') {
        const got = probeConst(`${op}${LITS[a][0]}`)
        if (got !== want) wrong.push(`const Z = ${op}${LITS[a][0]}: expected ${want ?? 'E_TYPE'}, got ${got ?? 'E_TYPE'}`)
      }
    }
    assert.deepEqual(wrong, [])
  })
}

// ---------------------------------------------------------------------------
// What may be stored where: the only implicit conversion is int -> fix (and a byte
// slot takes an int). nil goes where a str or a ref is expected and nowhere else.

const TARGET_DECLS = `
${DECLS}
struct S { fint: int, ffix: fix, fbool: bool, fstr: str, frefP: ref P, fbyte: byte }
var gint: int
var gfix: fix
var gbool: bool
var gstr: str
var grefP: ref P
var gbyte: byte
var st: S
var sts: S[2]
var aint: int[2]
var afix: fix[2]
var abool: bool[2]
var astr: str[2]
var arefP: ref P[2]
var abyte: byte[2]
fn takeint(x: int) { }
fn takefix(x: fix) { }
fn takebool(x: bool) { }
fn takestr(x: str) { }
fn takerefP(x: ref P) { }
`

const fits = (target, value) =>
  value === 'nil'
    ? nullable(target)
    : target === value || (target === 'fix' && value === 'int') || (target === 'byte' && value === 'int')

/** The value types to try, and how to write a value of each. */
const VALUES = [...TYPES, 'nil']
const operandsOf = (value) => (value === 'nil' ? ['nil', '(nil)'] : [VARS[value][0], LITS[value][0]])

const CONTEXTS = [
  ['let with a type', false, (t, v) => `let z: ${SPELL[t]} = ${v}`],
  ['assignment to a local', false, (t, v) => `let z: ${SPELL[t]}\n  z = ${v}`],
  ['assignment to a global', true, (t, v) => `g${t} = ${v}`],
  ['assignment to a struct field', true, (t, v) => `st.f${t} = ${v}`],
  ['assignment to a field of an array element', true, (t, v) => `sts[1].f${t} = ${v}`],
  ['assignment to a field through a ref', true, (t, v) => `let rs = &st\n  rs.f${t} = ${v}`],
  ['assignment to an array element', true, (t, v) => `a${t}[1] = ${v}`],
  ['argument to a user function', false, (t, v) => `take${t}(${v})`],
]

for (const [what, allowsByte, stmt] of CONTEXTS) {
  test(`${what}: every target type against every value type`, () => {
    const wrong = []
    for (const target of ['int', 'fix', 'bool', 'str', 'refP', ...(allowsByte ? ['byte'] : [])]) {
      for (const value of VALUES) {
        for (const operand of operandsOf(value)) {
          const src = `${TARGET_DECLS}\nfn w(${PARAMS}) {\n  ${stmt(target, operand)}\n}\n`
          const r = compile(src)
          const want = fits(target, value)
          const got = r.ok ? true : r.errors[0].code === 'E_TYPE' ? false : r.errors[0].code
          if (got !== want) {
            wrong.push(`${SPELL[target] ?? target} <- ${operand}: expected ${want ? 'ok' : 'E_TYPE'}, got ${got === true ? 'ok' : got === false ? 'E_TYPE' : got}`)
          }
        }
      }
    }
    assert.deepEqual(wrong, [])
  })
}

test('return: every result type against every value type', () => {
  const wrong = []
  for (const target of ['int', 'fix', 'bool', 'str', 'refP']) {
    for (const value of VALUES) {
      for (const operand of operandsOf(value)) {
        const r = compile(`${DECLS}\nfn w(${PARAMS}) -> ${SPELL[target]} {\n  return ${operand}\n}\n`)
        const want = fits(target, value)
        const got = r.ok ? true : r.errors[0].code === 'E_TYPE' ? false : r.errors[0].code
        if (got !== want) wrong.push(`-> ${SPELL[target]} return ${operand}: expected ${want ? 'ok' : 'E_TYPE'}, got ${got}`)
      }
    }
  }
  assert.deepEqual(wrong, [])
})

test('global and constant initialisers: every declared type against every literal type', () => {
  const wrong = []
  const record = (src, want) => {
    const r = compile(src)
    const got = r.ok ? true : r.errors[0].code === 'E_TYPE' ? false : r.errors[0].code
    if (got !== want) wrong.push(`${src.trim().split('\n').pop()}: expected ${want ? 'ok' : 'E_TYPE'}, got ${got === true ? 'ok' : got === false ? 'E_TYPE' : got}`)
  }
  for (const value of ['int', 'fix', 'bool', 'str', 'nil']) {
    const lit = value === 'nil' ? 'nil' : LITS[value][0]
    for (const target of ['int', 'fix', 'bool', 'str', 'byte']) {
      record(`var x: ${target} = ${lit}`, fits(target, value))
      record(`var x: ${target}[2] = [${lit}]`, fits(target, value))
      record(`var x: ${target}[2] = [${target === 'str' ? '""' : target === 'bool' ? 'false' : '0'}, ${lit}]`, fits(target, value))
    }
    // the only constant expression of a ref type is nil
    record(`struct P { v: int }\nvar x: ref P = ${lit}`, value === 'nil')
    if (value !== 'str') {
      for (const target of ['int', 'fix', 'bool']) record(`const X: ${target} = ${lit}`, fits(target, value))
    }
    if (value === 'nil') {
      record('const X: str = nil', true)
      record('var x = nil', false)
      record('const X = nil', false)
    }
  }
  assert.deepEqual(wrong, [])
})

// ---------------------------------------------------------------------------
// Indexing and field access

test('an index must be an int', () => {
  const pre = `${DECLS}\nvar a: int[4]\nvar bs: byte[4]\n`
  for (const idx of ['f', 'b', 's', 'r', '1.0', 'true', '"0"', '&gp', 'i + f', 'i < j']) {
    expectError(`${pre}fn w(${PARAMS}) {\n  let z = a[${idx}]\n}`, 'E_TYPE')
    expectError(`${pre}fn w(${PARAMS}) {\n  a[${idx}] = 1\n}`, 'E_TYPE')
    expectError(`${pre}fn w(${PARAMS}) {\n  a[${idx}] += 1\n}`, 'E_TYPE')
  }
  for (const idx of ['i', '0', 'i + j', 'bs[1]', 'a[0]', 'int(f)', 'int(b)', "'a' - 'a'", 'i & 3']) {
    expectOk(`${pre}fn w(${PARAMS}) {\n  let z = a[${idx}]\n  a[${idx}] = z\n}`)
  }
})

test('only arrays can be indexed and only structs and refs have fields', () => {
  const pre = `${DECLS}\nvar a: int[4]\nfn w(${PARAMS}) {\n`
  for (const e of ['i[0]', 'f[0]', 'b[0]', 's[0]', 'r[0]', 'gp[0]', 'a[0][0]', 'gp.v[0]', '"abc"[0]']) {
    expectError(`${pre}  let z = ${e}\n}`, 'E_TYPE')
  }
  for (const e of ['i.v', 'f.v', 'b.v', 's.v', 'a.v', 'a[0].v', 'gp.v.v', 'r.v.v']) {
    expectErrorOneOf(`${pre}  let z = ${e}\n}`, ['E_TYPE', 'E_UNDEFINED'])
  }
  expectError(`${pre}  let z = gp.nope\n}`, 'E_UNDEFINED')
  expectError(`${pre}  let z = r.nope\n}`, 'E_UNDEFINED')
  expectError(`${pre}  r.nope = 1\n}`, 'E_UNDEFINED')
})

test('structs and arrays are not values', () => {
  const pre = `${DECLS}\nvar a: int[4]\nvar a2: int[4]\nfn takeint(x: int) { }\nfn takeref(x: ref P) { }\nfn w(${PARAMS}) {\n`
  for (const stmt of [
    'let z = a',
    'let z = gp',
    'trace(gp)',
    'trace(a)',
    'takeint(a)',
    'takeref(gp)',
    'let z = a + 1',
    'let z = gp == gp2',
    'let z = a == a2',
    'let z = -a',
    'if gp { }',
    'a[0] = a',
    'let z = len(a)',
    'let z: int = gp',
    'i = a',
    'r = gp',
  ]) {
    expectError(`${pre}  ${stmt}\n}`, 'E_TYPE')
  }
})

test('the result of a function that has none cannot be used', () => {
  const pre = `fn nothing() { }\nfn takeint(x: int) { }\nfn w(i: int) -> int {\n`
  for (const stmt of [
    'let z = nothing()',
    'let z = nothing() + 1',
    'let z = 1 + nothing()',
    'trace(nothing())',
    'if nothing() { }',
    'return nothing()',
    'takeint(nothing())',
    'i = nothing()',
    'let z = -nothing()',
    'let z = clear()',
    'let z = poke(0x9000, 1)',
    'let z = trace(1)',
    'i += srand(1)',
    'while camera() { }',
  ]) {
    expectError(`${pre}  ${stmt}\n  return 0\n}`, 'E_TYPE')
  }
  expectOk(`${pre}  nothing()\n  clear()\n  return 0\n}`)
})

test('only scalar types may be parameters and results', () => {
  for (const t of ['byte', 'P', 'int[3]', 'P[2]', 'byte[4]']) {
    expectError(`struct P { v: int }\nfn f(x: ${t}) { }`, 'E_TYPE')
    expectError(`struct P { v: int }\nfn f() -> ${t} { }`, 'E_TYPE')
    expectError(`struct P { v: int }\nfn f(a: int, x: ${t}, b: int) -> int { return a + b }`, 'E_TYPE')
  }
  expectOk('struct P { v: int }\nfn f(a: int, b: fix, c: bool, d: str, e: ref P) { }')
  for (const t of ['int', 'fix', 'bool', 'str', 'ref P']) {
    expectOk(`struct P { v: int }\nfn f() -> ${t} { }`)
  }
})
