// Unit tests for Wick's semantic rules (src/wick/checker.js): types and conversions,
// namespaces and scopes, constants, data layout, built-in calls and warnings.
// Spec: docs/spec/04-wick.md §2–§6 and docs/spec/05-syscalls.md.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SYSCALLS, BUILTIN_CONSTS, INTRINSICS } from '../../../src/spec/isa.js'
import { foldOp } from '../../../src/wick/checker.js'
import { BUILTIN_FUNCTIONS, signature } from '../../../src/wick/builtins.js'
import { good, rejects, codes, warnings, body, out } from './_util.js'

const DECLS = `
struct P { x: fix, y: fix, hp: int, alive: bool, tag: byte, name: str, next: ref P }
struct Q { v: int }
var ps: P[4]
var one: P
var q: Q
var gi = 1
var gf = 1.5
var gb = true
var gs = "s"
var gy: byte = 7
var gr: ref P
var ints: int[4]
var bytes: byte[4]
fn nothing() { }
fn geti() -> int { return 1 }
fn getr() -> ref P { return &ps[0] }
`

/** `stmts` inside a function, after the shared declarations. */
const inFn = (stmts) => `${DECLS}\nfn init() {\n${stmts}\n}\n`
const accepts = (stmts) => good(inFn(stmts))
const refuses = (stmts, code = 'E_TYPE') => rejects(inFn(stmts), code)

// --- operators -------------------------------------------------------------

test('arithmetic: int op int is int, anything with a fix is fix', () => {
  assert.deepEqual(
    body('trace(7 / 2)\ntrace(7 / 2.0)\ntrace(7.0 / 2)\ntrace(gi + gf)\ntrace(gi * 2)\ntrace(gf % 1)\ntrace(gy / 2)', DECLS),
    ['3', '3.5000', '3.5000', '2.5000', '2', '0.5000', '3']
  )
})

test('arithmetic needs numbers on both sides', () => {
  for (const op of ['+', '-', '*', '/', '%']) {
    refuses(`let x = gb ${op} 1`)
    refuses(`let x = 1 ${op} gs`)
    refuses(`let x = gr ${op} 1`)
    accepts(`let x = gi ${op} gf\nlet y = gy ${op} gi\ntrace(x)\ntrace(y)`)
  }
})

test('bitwise and shift operators need ints', () => {
  for (const op of ['&', '|', '^', '<<', '>>']) {
    accepts(`let x = gi ${op} gy\ntrace(x)`)
    refuses(`let x = gf ${op} 1`)
    refuses(`let x = 1 ${op} gf`)
    refuses(`let x = gb ${op} gb`)
  }
  refuses('let x = ~gf')
  refuses('let x = ~gb')
  accepts('let x = ~gi\ntrace(x)')
})

test('logical operators need bools', () => {
  accepts('let x = gb && !gb || gi > 0\ntrace(x)')
  for (const op of ['&&', '||']) {
    refuses(`let x = gi ${op} gb`)
    refuses(`let x = gb ${op} gi`)
    refuses(`let x = gf ${op} gf`)
  }
  refuses('let x = !gi')
  refuses('let x = !gs')
})

test('unary minus needs a number and keeps its type', () => {
  assert.deepEqual(body('trace(-gi)\ntrace(-gf)\ntrace(-gy)', DECLS), ['-1', '-1.5000', '-7'])
  refuses('let x = -gb')
  refuses('let x = -gs')
})

test('ordering comparisons need numbers; mixed int/fix converts', () => {
  for (const op of ['<', '<=', '>', '>=']) {
    accepts(`let a = gi ${op} gf\nlet b = gf ${op} gi\nlet c = gy ${op} 3\ntrace(a || b || c)`)
    refuses(`let a = gb ${op} gb`)
    refuses(`let a = gs ${op} gs`)
    refuses(`let a = gr ${op} gr`)
    refuses(`let a = gi ${op} gb`)
  }
  assert.deepEqual(body('trace(2.5 > 2)\ntrace(1 < 1.5)\ntrace(-1 < 0.5)\ntrace(3 >= 3.0)'), ['1', '1', '1', '1'])
})

test('== and != accept two numbers, two bools, two strs or two refs to the same struct', () => {
  for (const op of ['==', '!=']) {
    accepts(`trace(gi ${op} gf)\ntrace(gb ${op} gb)\ntrace(gs ${op} "s")\ntrace(gr ${op} &ps[1])\ntrace(getr() ${op} gr)`)
    refuses(`let a = gb ${op} gi`)
    refuses(`let a = gi ${op} gb`)
    refuses(`let a = gs ${op} gi`)
    refuses(`let a = gr ${op} gi`)
    refuses(`let a = gr ${op} &q`)
    refuses(`let a = gs ${op} gb`)
    refuses(`let a = ps[0] ${op} ps[1]`)
    refuses(`let a = ints ${op} ints`)
  }
})

// --- conversions -----------------------------------------------------------

test('int converts to fix implicitly: let, assignment, argument, return, array element', () => {
  assert.deepEqual(
    out(`
      var g: fix
      var a: fix[2]
      struct S { f: fix }
      var s: S
      fn half(x: fix) -> fix { return x / 2 }
      fn three() -> fix { return 3 }
      fn init() {
        let l: fix = 2
        g = 5
        a[1] = 7
        s.f = 9
        trace(l)
        trace(g)
        trace(a[1])
        trace(s.f)
        trace(half(5))
        trace(three())
        l += 1
        trace(l)
      }
    `),
    ['2.0000', '5.0000', '7.0000', '9.0000', '2.5000', '3.0000', '3.0000']
  )
})

test('nothing else converts implicitly', () => {
  refuses('let x: int = gf')
  refuses('let x: int = gb')
  refuses('let x: bool = gi')
  refuses('let x: fix = gb')
  refuses('let x: str = gi')
  refuses('let x: int = gs')
  refuses('let x: ref P = gi')
  refuses('let x: ref P = &q')
  refuses('let x: ref Q = getr()')
  refuses('gi = gf')
  refuses('gi = 1.5')
  refuses('gb = 1')
  refuses('gy = gf')
  refuses('gy = gb')
  refuses('gs = 0')
  refuses('gr = 0')
  refuses('ints[0] = 1.5')
  refuses('one.hp = gf')
  refuses('one.alive = gi')
})

test('casts: int(), fix(), bits(), from_bits()', () => {
  assert.deepEqual(
    body('trace(int(gf))\ntrace(int(-gf))\ntrace(int(gb))\ntrace(int(gi))\ntrace(fix(gi))\ntrace(fix(gf))\ntrace(bits(gf))\ntrace(bits(1))\ntrace(from_bits(49152))\ntrace(int(2.9) + int(true))', DECLS),
    ['1', '-2', '1', '1', '1.0000', '1.5000', '98304', '65536', '0.7500', '3']
  )
  refuses('let x = int(gs)')
  refuses('let x = int(gr)')
  refuses('let x = fix(gb)')
  refuses('let x = fix(gs)')
  refuses('let x = bits(gb)')
  refuses('let x = from_bits(gf)')
  refuses('let x = from_bits(gb)')
  refuses('let x = int()', 'E_ARGS')
  refuses('let x = fix(1, 2)', 'E_ARGS')
  refuses('let x = bits()', 'E_ARGS')
  refuses('let x = from_bits(1, 2)', 'E_ARGS')
})

test('the error for fix → int suggests int(...)', () => {
  const e = rejects('var lives = 3\nfn init() { lives = 2.5 }', 'E_TYPE', '2:21')
  assert.match(e.message, /cannot assign fix to int variable 'lives'/)
  assert.match(e.message, /int\(\.\.\.\)/)
})

// --- byte, bool, str, ref storage ------------------------------------------

test('byte reads as int and stores the low 8 bits', () => {
  assert.deepEqual(
    body('gy = 300\ntrace(gy)\ngy = -1\ntrace(gy)\nbytes[1] = gy + 1\ntrace(bytes[1])\nlet v = gy\nv += 1\ntrace(v)\none.tag = 513\ntrace(one.tag)', DECLS),
    ['44', '255', '0', '256', '1']
  )
})

test('byte is storage only', () => {
  refuses('let b: byte = 1')
  rejects('fn f(b: byte) { }', 'E_TYPE', '1:9')
  rejects('fn f() -> byte { }', 'E_TYPE', '1:11')
  rejects('const B: byte = 1', 'E_TYPE')
})

test('locals, parameters and results must be scalar', () => {
  refuses('let a: int[4]')
  refuses('let p: P')
  rejects(`${DECLS}\nfn f(p: P) { }`, 'E_TYPE')
  rejects(`${DECLS}\nfn f(a: int[2]) { }`, 'E_TYPE')
  rejects(`${DECLS}\nfn f() -> P { }`, 'E_TYPE')
  rejects(`${DECLS}\nfn f() -> int[2] { }`, 'E_TYPE')
  // every scalar type works
  good(`${DECLS}\nfn f(a: int, b: fix, c: bool, d: str, e: ref P) -> ref P {\n let l: str = d\n let m: ref P = e\n trace(l)\n return m\n}`)
})

test('aggregates cannot be used as values, assigned, passed or returned whole', () => {
  refuses('let x = ints')
  refuses('let x = ps[0]')
  refuses('let x = one')
  refuses('trace(ints)')
  refuses('gi = ints')
  refuses('let x = one.x + ps')
  refuses('ints = 1', 'E_LVALUE')
  refuses('one = 1', 'E_LVALUE')
  refuses('ps[0] = ps[1]', 'E_LVALUE')
  refuses('if one { }')
  // copying a whole struct or array is one mistake and gets one diagnostic, at the target
  assert.deepEqual(codes(inFn('one = ps[1]')).map((c) => c.split('@')[0]), ['E_LVALUE'])
  assert.deepEqual(codes(inFn('ints = ints')).map((c) => c.split('@')[0]), ['E_LVALUE'])
  // …but an unrelated mistake on the right side is still reported
  assert.deepEqual(codes(inFn('one = ps[nope]')).map((c) => c.split('@')[0]), ['E_LVALUE', 'E_UNDEFINED'])
})

test('index: needs an array and an int index', () => {
  accepts('ints[gi] = ints[gy] + bytes[0]')
  refuses('ints[gf] = 1')
  refuses('ints[gb] = 1')
  refuses('gi[0] = 1')
  refuses('gr[0] = 1')
  refuses('let x = gs[0]')
  refuses('let x = one[0]')
  refuses('let x = geti()[0]')
})

test('fields: on structs and through refs; unknown fields are E_UNDEFINED', () => {
  assert.deepEqual(
    body('ps[1].hp = 5\ngr = &ps[1]\ntrace(gr.hp)\ngr.next = &ps[2]\ngr.next.hp = 9\ntrace(ps[2].hp)\ngetr().hp = 3\ntrace(ps[0].hp)\none.name = "n"\ntrace(one.name)', DECLS),
    ['5', '9', '3', 'n']
  )
  refuses('one.nope = 1', 'E_UNDEFINED')
  refuses('let x = gr.nope', 'E_UNDEFINED')
  refuses('let x = gi.x')
  refuses('let x = ps.hp')
  refuses('let x = gs.len')
  refuses('let x = geti().x')
})

test('& takes the address of a struct place only', () => {
  accepts('gr = &one\ngr = &ps[2]\nlet r = &q\nr.v = 1')
  assert.deepEqual(
    out('struct V { x: int }\nstruct E { pos: V, vs: V[2] }\nvar e: E\nfn init() {\n let p = &e.pos\n p.x = 4\n let w = &e.vs[1]\n w.x = 6\n trace(e.pos.x + e.vs[1].x)\n}'),
    ['10']
  )
  refuses('let r = &gi')
  refuses('let r = &ints')
  refuses('let r = &ints[0]')
  refuses('let r = &gr')
  refuses('let r = &5')
  refuses('let r = &geti()')
  refuses('let r = &one.hp')
})

// --- statements ------------------------------------------------------------

test('conditions must be bool', () => {
  accepts('if gb { }\nwhile gi > 100 { }\nif !gb && gi == 1 { }')
  refuses('if gi { }')
  refuses('if gf { }')
  refuses('if gs { }')
  refuses('if gr { }')
  refuses('while gi { }')
  refuses('if gb { } else if gi { }')
})

test('for: int bounds, constant non-zero int step, a fresh int variable', () => {
  assert.deepEqual(body('for i in gi..gi + 3 { trace(i) }\nfor i in 6..0 step -2 { trace(i) }', DECLS), ['1', '2', '3', '6', '4', '2'])
  refuses('for i in gf..3 { }')
  refuses('for i in 0..gf { }')
  refuses('for i in gb..3 { }')
  refuses('for i in 0..3 step gi { }', 'E_CONST')
  refuses('for i in 0..3 step 1.5 { }', 'E_CONST')
  refuses('for i in 0..3 step 0 { }', 'E_CONST')
  refuses('for i in 0..3 step 2 - 2 { }', 'E_CONST')
  good('const K = 2\nfn init() { for i in 0..8 step K * 2 { trace(i) } }')
  // the loop variable is an int local and may be assigned
  assert.deepEqual(body('for i in 0..10 { i += 4\n trace(i) }'), ['4', '9'])
  // the range end is evaluated before the loop variable exists
  assert.deepEqual(body('let i = 3\nfor i in 0..i { trace(i) }'), ['0', '1', '2'])
})

test('return must match the function result', () => {
  rejects('fn f() { return 1 }', 'E_TYPE', '1:17')
  rejects('fn f() -> int { return }', 'E_TYPE', '1:17')
  rejects('fn f() -> int { return 1.5 }', 'E_TYPE', '1:24')
  rejects('fn f() -> bool { return 1 }', 'E_TYPE')
  rejects('fn f() -> str { return 1 }', 'E_TYPE')
  rejects('struct A { v: int }\nstruct B { v: int }\nvar b: B\nfn f() -> ref A { return &b }', 'E_TYPE')
  good('fn f() -> fix { return 1 }\nfn g() { return }\nfn h() -> int { }\nfn init() { g()\n trace(f())\n trace(h()) }')
})

test('break and continue only inside loops', () => {
  rejects('fn init() { break }', 'E_CONTROL', '1:13')
  rejects('fn init() { if true { continue } }', 'E_CONTROL', '1:23')
  rejects('fn init() { while true { }\n break }', 'E_CONTROL', '2:2')
  rejects('fn init() { { break } }', 'E_CONTROL')
  good('fn init() { loop { if true { { break } } } }')
  good('fn init() { for i in 0..3 { while true { break }\n continue } }')
})

test('assignment targets', () => {
  accepts('gi = 1\nints[0] = 1\none.hp = 1\nps[1].next.hp = 1\ngetr().hp = 1\ngr.hp = 1')
  refuses('1 = 2', 'E_LVALUE')
  refuses('"s" = gs', 'E_LVALUE')
  refuses('true = gb', 'E_LVALUE')
  refuses('geti() = 2', 'E_LVALUE')
  refuses('getr() = &ps[0]', 'E_LVALUE')
  refuses('-gi = 2', 'E_LVALUE')
  refuses('gi + 1 = 2', 'E_LVALUE')
  refuses('int(gf) = 2', 'E_LVALUE')
  refuses('(gi) = 2', 'E_LVALUE')
  refuses('SCREEN_W = 2', 'E_LVALUE')
  rejects('const N = 1\nfn init() { N += 1 }', 'E_LVALUE', '2:13')
  refuses('nope = 1', 'E_UNDEFINED')
  refuses('nope[0].x = 1', 'E_UNDEFINED')
})

test('compound assignment follows the rules of the operator', () => {
  for (const op of ['+=', '-=', '*=', '/=', '%=']) {
    accepts(`gi ${op} 2\ngf ${op} 2\ngf ${op} 1.5\ngy ${op} 2\nints[1] ${op} gi\none.x ${op} gi`)
    refuses(`gi ${op} 1.5`)
    refuses(`gy ${op} gf`)
    refuses(`gb ${op} 1`)
    refuses(`gs ${op} 1`)
    refuses(`gr ${op} 1`)
    refuses(`gi ${op} gb`)
  }
  for (const op of ['&=', '|=', '^=', '<<=', '>>=']) {
    accepts(`gi ${op} 2\ngy ${op} gi\nints[1] ${op} 1`)
    refuses(`gf ${op} 1`)
    refuses(`gi ${op} 1.0`)
    refuses(`gb ${op} gb`)
  }
})

test('a function with no result cannot be used as a value', () => {
  refuses('let x = nothing()')
  refuses('gi = nothing()')
  refuses('trace(nothing())')
  refuses('if nothing() { }')
  refuses('let x = clear()')
  refuses('let x = 1 + poke(0, 0)')
  accepts('nothing()\nclear()\ngeti()')
})

// --- calls -----------------------------------------------------------------

test('user calls: argument count and types', () => {
  const decl = 'fn f(a: int, b: fix, c: bool, d: str) -> int { return a }\n'
  good(decl + 'fn init() { f(1, 2, true, "x")\n f(1, 2.5, 1 < 2, "") }')
  rejects(decl + 'fn init() { f() }', 'E_ARGS')
  rejects(decl + 'fn init() { f(1, 2, true) }', 'E_ARGS')
  rejects(decl + 'fn init() { f(1, 2, true, "x", 5) }', 'E_ARGS')
  rejects(decl + 'fn init() { f(1.5, 2, true, "x") }', 'E_TYPE', '2:15')
  rejects(decl + 'fn init() { f(1, true, true, "x") }', 'E_TYPE', '2:18')
  rejects(decl + 'fn init() { f(1, 2, 1, "x") }', 'E_TYPE', '2:21')
  rejects(decl + 'fn init() { f(1, 2, true, 7) }', 'E_TYPE', '2:27')
  rejects('fn init() { nope(1) }', 'E_UNDEFINED', '1:13')
})

test('the built-in table is derived from SYSCALLS', () => {
  const surfaces = new Set(SYSCALLS.map((s) => s.surface ?? s.name))
  assert.deepEqual([...BUILTIN_FUNCTIONS.keys()].sort(), [...surfaces].sort())
  for (const s of SYSCALLS) {
    const entry = BUILTIN_FUNCTIONS.get(s.surface ?? s.name)
    assert.ok(entry.variants.includes(s))
    assert.equal(entry.overloaded, !!s.surface)
  }
  assert.equal(signature('sprite', SYSCALLS.find((s) => s.name === 'sprite')), 'sprite(n, x, y, flip = 0, w = 1, h = 1)')
})

/** A sample argument of a type that parameter kind `kind` accepts. */
const sample = { int: '1', fix: '1.5', num: '1.5', coord: '1.5', bool: 'true', str: '"s"', same: '2' }

test('every built-in can be called with all its arguments and with only the required ones', () => {
  for (const [name, entry] of BUILTIN_FUNCTIONS) {
    for (const sys of entry.variants) {
      const first = sys.overload ? { str: '"s"', int: '1', fix: '1.5' }[sys.overload] : null
      const args = sys.params.map((p, i) => (i === 0 && first ? first : sample[p.kind]))
      const required = sys.params.filter((p) => p.default === undefined).length
      for (const n of new Set([required, args.length])) {
        const call = `${name}(${args.slice(0, n).join(', ')})`
        const src = sys.returns === 'void' ? `fn init() { ${call} }` : `fn init() { let _r = ${call} }`
        good(src)
      }
      // one too few and one too many are E_ARGS
      if (required > 0) rejects(`fn init() { ${name}(${args.slice(0, required - 1).join(', ')}) }`, 'E_ARGS')
      rejects(`fn init() { ${name}(${[...args, '1'].join(', ')}) }`, 'E_ARGS')
    }
  }
})

test('built-in result types', () => {
  const type = (call) => {
    const r = good(`fn init() { let v = ${call}\n trace(v) }`)
    return r.debug.functions[0].locals.find((l) => l.name === 'v').type
  }
  assert.equal(type('point(1, 2)'), 'int')
  assert.equal(type('held(BTN_A)'), 'bool')
  assert.equal(type('pressed(1)'), 'bool')
  assert.equal(type('sin(1)'), 'fix')
  assert.equal(type('sqrt(4)'), 'fix')
  assert.equal(type('floor(1.5)'), 'int')
  assert.equal(type('sgn(1.5)'), 'int')
  assert.equal(type('rndf()'), 'fix')
  assert.equal(type('len("a")'), 'int')
  assert.equal(type('print("a", 0, 0, 1)'), 'int')
  assert.equal(type('lerp(0, 1, 2)'), 'fix')
  // `same`: int only if every same-kind argument is an int
  assert.equal(type('abs(1)'), 'int')
  assert.equal(type('abs(1.5)'), 'fix')
  assert.equal(type('min(1, 2)'), 'int')
  assert.equal(type('min(1, 2.5)'), 'fix')
  assert.equal(type('max(1.5, 2)'), 'fix')
  assert.equal(type('clamp(1, 0, 3)'), 'int')
  assert.equal(type('clamp(1, 0.5, 3)'), 'fix')
})

test('parameter kinds: int rejects fix, coord floors, num converts, same unifies', () => {
  rejects('fn init() { clear(1.5) }', 'E_TYPE', '1:19')
  rejects('fn init() { rnd(1.5) }', 'E_TYPE')
  rejects('fn init() { plot(1, 2, 3.0) }', 'E_TYPE', '1:24')
  rejects('fn init() { plot(true, 0, 1) }', 'E_TYPE', '1:18')
  rejects('fn init() { plot("x", 0, 1) }', 'E_TYPE')
  rejects('fn init() { let x = sin(true) }', 'E_TYPE')
  rejects('fn init() { let x = abs("a") }', 'E_TYPE')
  rejects('fn init() { let x = min(1, true) }', 'E_TYPE')
  rejects('fn init() { let x = len(5) }', 'E_TYPE')
  rejects('fn init() { let x = held(true) }', 'E_TYPE')
  assert.deepEqual(
    body('plot(3.9, 2.1, 5)\ntrace(point(3, 2))\nplot(-0.5, 0, 5)\ntrace(point(0, 0))\ntrace(sqrt(9))\ntrace(min(3, 2.5))\ntrace(max(3, 2))\ntrace(clamp(7.5, 1, 4))\ntrace(floor(7))\ntrace(lerp(2, 4, 0.5))'),
    ['5', '0', '3.0000', '2.5000', '3', '4.0000', '7', '3.0000']
  )
})

test('print and trace pick their variant from the first argument', () => {
  assert.deepEqual(body('trace("s")\ntrace(3)\ntrace(1.5)\ntrace(true)\ntrace(1 < 0)\ntrace(gy)', 'var gy: byte = 9'), ['s', '3', '1.5000', '1', '0', '9'])
  good('fn init() { print("s", 0, 0, 1)\n print(3, 0, 0, 1)\n print(1.5, 0.5, 0.5, 1) }')
  rejects('fn init() { print(true, 0, 0, 1) }', 'E_TYPE', '1:19')
  rejects(`${DECLS}\nfn init() { trace(gr) }`, 'E_TYPE')
  rejects(`${DECLS}\nfn init() { trace(one) }`, 'E_TYPE')
  rejects('fn init() { print() }', 'E_ARGS')
  rejects('fn init() { trace() }', 'E_ARGS')
  rejects('fn init() { trace(1, 2) }', 'E_ARGS')
  rejects('fn init() { print("s", 0, 0) }', 'E_ARGS')
})

test('the table names of overloaded built-ins are not callable', () => {
  for (const s of SYSCALLS.filter((x) => x.surface && x.surface !== x.name)) {
    const e = rejects(`fn init() { ${s.name}(1) }`, 'E_UNDEFINED')
    assert.match(e.message, new RegExp(`${s.surface}\\(`), 'the message points at the surface name')
  }
})

// --- names -----------------------------------------------------------------

test('built-in constants', () => {
  const names = Object.keys(BUILTIN_CONSTS)
  assert.deepEqual(body(names.map((n) => `trace(${n})`).join('\n')), Object.values(BUILTIN_CONSTS).map(String))
  for (const n of names) {
    rejects(`const ${n} = 1`, 'E_REDEFINED', '1:7')
    rejects(`var ${n} = 1`, 'E_REDEFINED', '1:5')
    // … but a parameter or local may shadow one
    assert.deepEqual(out(`fn f(${n}: int) -> int { return ${n} }\nfn init() { let ${n} = 77\n trace(${n} + f(1)) }`), ['78'])
  }
})

test('the three namespaces are separate', () => {
  assert.deepEqual(
    out(`
      struct tile { v: int }
      struct score { v: int }
      var tile: tile
      var score = 3
      var len = 2
      fn score() -> int { return 10 }
      fn init() {
        let sin = 1
        let frame = frame() + score + score() + len("abc") + len + sin
        tile.v = tile(0, 0) + 1
        trace(frame)
        trace(tile.v)
      }
    `),
    ['19', '1']
  )
})

test('redefinitions', () => {
  rejects('var a = 1\nvar a = 2', 'E_REDEFINED', '2:5')
  rejects('const a = 1\nvar a = 2', 'E_REDEFINED', '2:5')
  rejects('var a = 1\nconst a = 2', 'E_REDEFINED', '2:7')
  rejects('fn f() { }\nfn f() { }', 'E_REDEFINED', '2:4')
  rejects('struct S { a: int }\nstruct S { b: int }', 'E_REDEFINED', '2:8')
  rejects('struct S { a: int, b: fix, a: bool }', 'E_REDEFINED', '1:28')
  rejects('fn f(a: int, a: int) { }', 'E_REDEFINED', '1:14')
  rejects('fn f(a: int) { let a = 1 }', 'E_REDEFINED', '1:20')
  rejects('fn f() { let a = 1\n let a = 2 }', 'E_REDEFINED', '2:6')
  rejects('fn f() { if true { let a = 1\n let a = 2 } }', 'E_REDEFINED', '2:6')
  for (const name of [...BUILTIN_FUNCTIONS.keys(), ...INTRINSICS.map((i) => i.name)]) {
    if (name === 'int' || name === 'fix') continue // keywords: a syntax error instead
    rejects(`fn ${name}() { }`, 'E_REDEFINED', '1:4')
  }
  rejects('fn int() { }', 'E_SYNTAX')
})

test('shadowing: locals over globals and constants, inner blocks over outer ones', () => {
  assert.deepEqual(
    out(`
      const K = 1
      var g = 2
      fn f(g: int) -> int { return g * 10 }
      fn init() {
        let K = 5
        trace(K)
        let x = 1
        if true {
          let x = x + 1
          trace(x)
          { let x = x * 10
            trace(x) }
          for x in 7..8 { trace(x) }
          trace(x)
        }
        trace(x)
        trace(f(3))
        trace(g)
      }
    `),
    ['5', '2', '20', '7', '2', '1', '30', '2']
  )
})

test('a local goes out of scope at the end of its block', () => {
  rejects('fn init() { if true { let x = 1 }\n trace(x) }', 'E_UNDEFINED', '2:8')
  rejects('fn init() { for i in 0..3 { }\n trace(i) }', 'E_UNDEFINED', '2:8')
  rejects('fn init() { { let y = 1 }\n y = 2 }', 'E_UNDEFINED', '2:2')
  rejects('fn f(a: int) { }\nfn init() { trace(a) }', 'E_UNDEFINED', '2:19')
  // and is not visible in its own initialiser
  rejects('fn init() { let z = z + 1 }', 'E_UNDEFINED', '1:21')
})

test('functions may be used before their declaration; values and structs may not', () => {
  good('fn init() { trace(later(2)) }\nfn later(x: int) -> int { return other(x) + 1 }\nfn other(x: int) -> int { return x }')
  rejects('const A = B\nconst B = 1', 'E_UNDEFINED', '1:11')
  rejects('var a: int[N]\nconst N = 4', 'E_UNDEFINED', '1:12')
  rejects('var p: P\nstruct P { x: int }', 'E_UNDEFINED', '1:8')
  rejects('struct A { b: ref B }\nstruct B { v: int }', 'E_UNDEFINED', '1:15')
  rejects('fn f(p: ref P) { }\nstruct P { x: int }', 'E_UNDEFINED', '1:9')
  const e = rejects('fn init() { g = 1 }\nvar g = 0', 'E_UNDEFINED', '1:13')
  assert.match(e.message, /before it is declared \(line 2\)/)
  rejects('fn init() { let p: ref P }\nstruct P { x: int }', 'E_UNDEFINED', '1:20')
  rejects('fn init() { trace(K) }\nconst K = 1', 'E_UNDEFINED', '1:19')
})

test('unknown names get a suggestion when one is close', () => {
  assert.match(rejects('var score = 0\nfn init() { scroe = 1 }', 'E_UNDEFINED').message, /did you mean 'score'/)
  assert.match(rejects('fn init() { trcae(1) }', 'E_UNDEFINED').message, /did you mean 'trace'/)
  assert.match(rejects('struct Spark { x: int }\nvar s: Sprak', 'E_UNDEFINED').message, /did you mean 'Spark'/)
  assert.match(rejects('struct P { health: int }\nvar p: P\nfn init() { p.helth = 1 }', 'E_UNDEFINED').message, /did you mean 'health'/)
  assert.match(rejects('fn init() { let x = sin }', 'E_UNDEFINED').message, /is a function/)
  assert.match(rejects('fn init() { let x = 1\n x() }', 'E_UNDEFINED').message, /is a variable, not a function/)
  assert.doesNotMatch(rejects('fn init() { zzzzzz = 1 }', 'E_UNDEFINED').message, /did you mean/)
})

test('entries must take no parameters and return nothing', () => {
  for (const name of ['init', 'update', 'draw']) {
    rejects(`fn ${name}(x: int) { }`, 'E_ENTRY', '1:4')
    rejects(`fn ${name}() -> int { return 1 }`, 'E_ENTRY', '1:4')
    good(`fn ${name}() { }`)
  }
  good('fn other(x: int) -> int { return x }')
})

// --- structs ---------------------------------------------------------------

test('structs: nesting, arrays inside, refs to themselves, no direct recursion', () => {
  good('struct V { x: fix, y: fix }\nstruct E { pos: V, trail: V[4], next: ref E, tags: byte[3] }\nvar e: E[2]')
  rejects('struct A { a: A }', 'E_TYPE', '1:15')
  rejects('struct A { a: A[2] }', 'E_TYPE', '1:15')
  rejects('struct A { x: Nope }', 'E_UNDEFINED', '1:15')
  rejects('struct A { x: ref Nope }', 'E_UNDEFINED', '1:15')
})

// --- constants -------------------------------------------------------------

const constOf = (decls, name = 'X') => {
  const r = good(decls)
  const c = r.debug.consts.find((k) => k.name === name)
  return `${c.type}:${c.value}`
}

test('constant folding: types and values', () => {
  assert.equal(constOf('const X = 8 * 3'), 'int:24')
  assert.equal(constOf('const X = 7 / 2'), 'int:3')
  assert.equal(constOf('const X = -7 / 2'), 'int:-3')
  assert.equal(constOf('const X = -7 % 3'), 'int:-1')
  assert.equal(constOf('const X = 1.5 * 2'), `fix:${3 * 65536}`)
  assert.equal(constOf('const X = 1 / 4.0'), 'fix:16384')
  assert.equal(constOf('const X = 7.5 % 2'), 'fix:98304')
  assert.equal(constOf('const X = 1 << 4 | 1'), 'int:17')
  assert.equal(constOf('const X = ~0 ^ 0xFF'), 'int:-256')
  assert.equal(constOf('const X = -16 >> 2'), 'int:-4')
  assert.equal(constOf('const X = 1 << 33'), 'int:2')
  assert.equal(constOf('const X = 2147483647 + 1'), 'int:-2147483648')
  assert.equal(constOf('const X = 65536 * 65536'), 'int:0')
  assert.equal(constOf('const X = -2147483648 / -1'), 'int:-2147483648')
  assert.equal(constOf('const X = -2147483648 % -1'), 'int:0')
  assert.equal(constOf('const X = 3 > 2'), 'bool:1')
  assert.equal(constOf('const X = 2 == 2.0 && !(1 > 2) || false'), 'bool:1')
  assert.equal(constOf('const X = true != false'), 'bool:1')
  assert.equal(constOf('const X = int(2.75)'), 'int:2')
  assert.equal(constOf('const X = int(-2.75)'), 'int:-3')
  assert.equal(constOf('const X = int(true) + int(false)'), 'int:1')
  assert.equal(constOf('const X = fix(3) / 2'), 'fix:98304')
  assert.equal(constOf("const X = 'A' + 1"), 'int:66')
  assert.equal(constOf('const X = SCREEN_W * SCREEN_H + BTN_START'), 'int:24582')
  assert.equal(constOf('const A = 3\nconst B = A * 2.5\nconst X = int(B) + A'), 'int:10')
  assert.equal(constOf('const X: fix = 2'), 'fix:131072')
  assert.equal(constOf('const X: int = 2'), 'int:2')
  assert.equal(constOf('const X: bool = 1 < 2'), 'bool:1')
})

test('fixed-point folding uses the CPU semantics (floor for *, truncate for /)', () => {
  const half = 32768
  assert.equal(foldOp('MULF', -1, half), -1, 'MULF floors')
  assert.equal(foldOp('DIVF', -1, 2 << 16), 0, 'DIVF truncates toward zero')
  assert.equal(foldOp('DIVF', 65536, 3 << 16), 21845)
  assert.equal(foldOp('MULF', 100 << 16, 100 << 16), 10000 << 16)
  assert.equal(foldOp('MULF', 0x7fffffff, 0x7fffffff), -65536, 'the product is truncated to 32 bits')
  assert.equal(foldOp('DIV', 1, 0), undefined)
  assert.equal(foldOp('MOD', 1, 0), undefined)
  assert.equal(foldOp('DIVF', 1, 0), undefined)
  assert.equal(foldOp('SHL', 1, 32), 1)
  assert.equal(foldOp('SAR', -1, 63), -1)
  assert.equal(constOf('const X = 1.0 / 3.0 * 3.0'), 'fix:65535')
  assert.equal(constOf('const X = -1.5 * 2.5'), `fix:${-3.75 * 65536}`)
})

test('what is not a constant expression', () => {
  rejects('var n = 4\nconst X = n', 'E_CONST', '2:11')
  rejects('fn f() -> int { return 1 }\nconst X = f()', 'E_CONST', '2:11')
  rejects('const X = sin(0.25)', 'E_CONST', '1:11')
  rejects('const X = rnd(4)', 'E_CONST')
  rejects('const X = bits(1.5)', 'E_CONST')
  rejects('const X = from_bits(3)', 'E_CONST')
  rejects('const X = 1 / 0', 'E_CONST', '1:15')
  rejects('const X = 1 % 0', 'E_CONST')
  rejects('const X = 1.0 / 0', 'E_CONST')
  rejects('const X = 1 / (2 - 2)', 'E_CONST')
  rejects('struct P { v: int }\nvar p: P\nconst X = &p', 'E_CONST')
  rejects('var a: int[2]\nconst X = a[0]', 'E_CONST')
  rejects('var n = 4\nvar a: int[n]', 'E_CONST', '2:12')
  rejects('var a: int[0]', 'E_CONST', '1:12')
  rejects('var a: int[-1]', 'E_CONST')
  rejects('var a: int[1.5]', 'E_CONST')
  rejects('var a: int[true]', 'E_CONST')
  rejects('var n = 4\nvar m = n + 1', 'E_CONST', '2:9')
  rejects('var a: int[2] = [1, rnd(3)]', 'E_CONST', '1:21')
})

test('constant && and || do not evaluate a side that cannot run', () => {
  assert.equal(constOf('const X = false && 1 / 0 == 0'), 'bool:0')
  assert.equal(constOf('const X = true || 1 % 0 == 0'), 'bool:1')
  rejects('const X = true && 1 / 0 == 0', 'E_CONST')
  rejects('const X = false || 1 / 0 == 0', 'E_CONST')
})

test('constant type errors', () => {
  rejects('const X: int = 1.5', 'E_TYPE', '1:16')
  rejects('const X: bool = 1', 'E_TYPE')
  rejects('const X = 1 + true', 'E_TYPE')
  rejects('const X: ref P = 0', 'E_UNDEFINED')
  rejects('struct P { v: int }\nconst X: ref P = 0', 'E_TYPE')
  rejects('const X: int[2] = 0', 'E_TYPE')
})

test('string constants hold the address of their text', () => {
  assert.deepEqual(out('const TITLE = "MOTH"\nconst SUB: str = "two"\nvar t = TITLE\nfn init() { trace(TITLE)\n trace(SUB)\n trace(t)\n trace(TITLE == t) }'), ['MOTH', 'two', 'MOTH', '1'])
})

test('comparing two constant strings is a constant expression', () => {
  // 04-wick.md §3: "A string literal is a constant expression of type `str`"; §5: `==` on
  // two strs "compares addresses". Equal literals share an address, so the result is known.
  const src = `const A = "moth"
const SAME = A == "moth"
const OTHER = A == "Moth"
const DIFF = "a" != "b"
var flags: bool[3] = [SAME, OTHER, DIFF]
fn init() { trace(SAME)\n trace(OTHER)\n trace(DIFF)\n trace(flags[0])\n let s = "moth"\n trace(s == A) }`
  assert.deepEqual(out(src), ['1', '0', '1', '1', '1'])
  const consts = Object.fromEntries(good(src).debug.consts.map((c) => [c.name, `${c.type}:${c.value}`]))
  assert.equal(consts.SAME, 'bool:1')
  assert.equal(consts.OTHER, 'bool:0')
  assert.equal(consts.DIFF, 'bool:1')
  // ordering strings is still a type error, constant or not
  rejects('const X = "a" < "b"', 'E_TYPE')
})

// --- global layout and initialisers ---------------------------------------

test('globals are packed in declaration order from 0x8000; strings come after', () => {
  const r = good(`
    struct Row { cells: byte[4], sum: int }
    var a: int
    var b: bool
    var c: byte
    var rows: Row[3]
    var f: fix = 1.5
    var s = "hi"
    var r: ref Row
    var names: str[2] = ["x", "hi"]
  `)
  assert.deepEqual(r.debug.globals, [
    { name: 'a', addr: 0x8000, size: 4, type: 'int' },
    { name: 'b', addr: 0x8004, size: 1, type: 'bool' },
    { name: 'c', addr: 0x8005, size: 1, type: 'byte' },
    { name: 'rows', addr: 0x8006, size: 24, type: 'Row[3]' },
    { name: 'f', addr: 0x801e, size: 4, type: 'fix' },
    { name: 's', addr: 0x8022, size: 4, type: 'str' },
    { name: 'r', addr: 0x8026, size: 4, type: 'ref Row' },
    { name: 'names', addr: 0x802a, size: 8, type: 'str[2]' },
  ])
  assert.deepEqual(r.debug.structs, [
    {
      name: 'Row',
      size: 8,
      fields: [
        { name: 'cells', offset: 0, size: 4, type: 'byte[4]' },
        { name: 'sum', offset: 4, size: 4, type: 'int' },
      ],
    },
  ])
  // data = 0x32 bytes of globals, then "hi\0" and "x\0" (identical literals are shared)
  const globals = 0x32
  assert.equal(r.data.length, globals + 3 + 2)
  const text = (at) => {
    let s = ''
    for (let i = at - 0x8000; r.data[i] !== 0; i++) s += String.fromCharCode(r.data[i])
    return s
  }
  const word = (at) => new DataView(r.data.buffer).getInt32(at - 0x8000, true)
  assert.equal(word(0x801e), 98304)
  assert.equal(text(word(0x8022)), 'hi')
  assert.equal(word(0x8026), 0)
  assert.equal(text(word(0x802a)), 'x')
  assert.equal(text(word(0x802e)), 'hi')
  assert.equal(word(0x8022), word(0x802e), 'the same literal has one address')
  assert.ok(word(0x8022) >= 0x8000 + globals)
})

test('global initialisers: every allowed form', () => {
  assert.deepEqual(
    out(`
      const N = 3
      var i = -5
      var f = 0.25
      var b = !false
      var s = "str"
      var ti: int = N * 2
      var tf: fix = N
      var tb: bool = N > 2
      var ty: byte = 0xFF
      var ai: int[N] = [1, -2]
      var af: fix[2] = [1, 0.5]
      var ab: bool[3] = [true, false, true]
      var ay: byte[4] = [1, 2, 3, 4]
      var as: str[2] = ["a"]
      var zero: int[2] = []
      fn init() {
        trace(i)
        trace(f)
        trace(b)
        trace(s)
        trace(ti)
        trace(tf)
        trace(tb)
        trace(ty)
        trace(ai[0] + ai[1] + ai[2])
        trace(af[0] + af[1])
        trace(ab[2] && !ab[1])
        trace(ay[3])
        trace(as[0])
        trace(len(as[1]))
        trace(zero[1])
      }
    `),
    ['-5', '0.2500', '1', 'str', '6', '3.0000', '1', '255', '-1', '1.5000', '1', '4', 'a', '0', '0']
  )
})

test('global initialiser errors', () => {
  rejects('var a: int = 1.5', 'E_TYPE', '1:14')
  rejects('var a: bool = 1', 'E_TYPE')
  rejects('var a: byte = 1.5', 'E_TYPE')
  rejects('var a: byte = true', 'E_TYPE')
  rejects('var a: str = 1', 'E_TYPE')
  rejects('var a: int[2] = 5', 'E_TYPE')
  rejects('var a: int = [1, 2]', 'E_TYPE')
  rejects('var a = [1, 2]', 'E_TYPE')
  rejects('var a: int[2] = [1, 2, 3]', 'E_TYPE', '1:24')
  rejects('var a: int[2] = [1, 2.5]', 'E_TYPE', '1:21')
  rejects('var a: fix[2] = [true]', 'E_TYPE')
  rejects('struct P { v: int }\nvar p: P = 1', 'E_TYPE')
  rejects('struct P { v: int }\nvar p: P[2] = [1]', 'E_TYPE')
  rejects('struct P { v: int }\nvar p: ref P[2] = [1]', 'E_TYPE')
  rejects('struct P { v: int }\nvar p: ref P = 0', 'E_TYPE')
})

test('E_LIMIT: data', () => {
  rejects('var big: int[9000]', 'E_LIMIT', '1:5')
  rejects('var a: byte[32768]\nvar b: byte', 'E_LIMIT', '2:5')
  rejects('var a: byte[32766]\nvar s = "abc"', 'E_LIMIT', '2:5')
  rejects('var a: byte[32764]\nvar s = "abc"', 'E_LIMIT', '2:9')
  rejects('var a: int[2000000000]', 'E_LIMIT')
  good('var a: byte[32768]')
  good('var a: byte[32760]\nvar s = "abc"')
  // only the first global that does not fit is reported
  assert.deepEqual(codes('var a: int[9000]\nvar b: int[9000]\nfn init() { a[0] = b[0] }'), ['E_LIMIT@1:5'])
})

// --- warnings --------------------------------------------------------------

test('warnings do not stop compilation', () => {
  assert.deepEqual(warnings('fn init() { trace(1 / 0) }'), ['W_DIV_ZERO@1:23'])
  assert.deepEqual(warnings('fn init() { let x = 1\n x %= 0\n trace(x) }'), ['W_DIV_ZERO@2:7'])
  assert.deepEqual(warnings('fn init() { return\n trace(1)\n trace(2) }'), ['W_UNREACHABLE@2:2'])
  assert.deepEqual(warnings('fn init() { loop { break\n trace(1) } }'), ['W_UNREACHABLE@2:2'])
  assert.deepEqual(warnings('var a: int[4]\nfn init() { a[4] = 1 }'), ['W_BOUNDS@2:15'])
  assert.deepEqual(warnings('var a: int[4]\nfn init() { trace(a[-1]) }'), ['W_BOUNDS@2:21'])
  assert.deepEqual(warnings('fn init() { let f: fix = 40000\n trace(f) }'), ['W_OVERFLOW@1:26'])
  assert.deepEqual(warnings('var b: byte = 300'), ['W_TRUNCATED@1:15'])
  assert.deepEqual(warnings('var b: byte[2] = [1, -1]'), ['W_TRUNCATED@1:22'])
  assert.deepEqual(warnings('fn init() { let spare = 1 }'), ['W_UNUSED@1:17'])
  assert.deepEqual(warnings('fn f(unused: int) { }\nfn init() { let _keep = 1\n for i in 0..3 { }\n f(1) }'), [])
  assert.deepEqual(warnings('var g = 1\nfn init() { let a = g\n trace(a + 1) }'), [])
  // a division that can never run is not worth a warning
  assert.deepEqual(warnings('fn init() { trace(false && 1 / 0 == 0) }'), [])
})

test('a warned division by zero still faults at run time', () => {
  assert.deepEqual(body('trace(1)\ntrace(1 / 0)\ntrace(2)'), ['1', 'FAULT DIV_ZERO'])
  assert.deepEqual(body('trace(1.0 % 0)'), ['FAULT DIV_ZERO'])
  assert.deepEqual(body('trace(a[4])', 'var a: int[4]'), ['FAULT BOUNDS'])
})
