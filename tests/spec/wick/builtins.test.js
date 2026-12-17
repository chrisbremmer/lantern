// Black-box tests for calls to built-in functions (docs/spec/05-syscalls.md §1,
// 04-wick.md §5 and §7), driven by the normative SYSCALLS table: argument counts,
// default arguments, parameter kinds (int, fix/num promotion, coord flooring,
// same-kind polymorphism), overloads and result types — for every entry in the table.
//
// What a call pushes is observed directly: the program is run up to its SYS
// instruction with a breakpoint and the argument cells are read off the data stack.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { traces, run, initRun } from '../../helpers.js'
import { SYSCALLS, INTRINSICS } from '../../../src/spec/isa.js'
import { REG, DEFAULT_PALETTE } from '../../../src/spec/memory.js'
import {
  compile, disassemble, expectError, expectOk, sysArgs, sysSites, ramString, ram16,
  toFix, fixRaw,
} from './_util.js'

/** Callable names with their table entries: one entry, or several for an overloaded name. */
const CALLABLES = []
for (const s of SYSCALLS) {
  const surface = s.surface ?? s.name
  let c = CALLABLES.find((x) => x.surface === surface)
  if (!c) CALLABLES.push((c = { surface, entries: [] }))
  c.entries.push(s)
}

const required = (s) => s.params.filter((p) => p.default === undefined).length

/** A well-typed literal for parameter k of entry s. */
function sample(s, k) {
  const kind = k === 0 && s.overload ? s.overload : s.params[k].kind
  return { int: '1', fix: '1.5', num: '1.5', coord: '2', bool: 'true', str: '"s"', same: '3' }[kind]
}

const callOf = (s, args) => `${s.surface ?? s.name}(${args.join(', ')})`

test('the table has the shape these tests rely on', () => {
  assert.equal(SYSCALLS.length, 58)
  SYSCALLS.forEach((s, i) => assert.equal(s.id, i))
  assert.deepEqual(CALLABLES.filter((c) => c.entries.length > 1).map((c) => c.surface).sort(), ['print', 'trace'])
  for (const s of SYSCALLS) {
    // defaults only ever follow required parameters
    const firstDefault = s.params.findIndex((p) => p.default !== undefined)
    if (firstDefault >= 0) assert.ok(s.params.slice(firstDefault).every((p) => p.default !== undefined), s.name)
  }
  assert.deepEqual(INTRINSICS.map((i) => i.name), ['int', 'fix', 'bits', 'from_bits'])
})

// ---------------------------------------------------------------------------
// Argument counts

for (const { surface, entries } of CALLABLES) {
  const s = entries[0]
  test(`${surface}: accepts ${required(s)}${required(s) === s.params.length ? '' : '–' + s.params.length} arguments, otherwise E_ARGS`, () => {
    for (let n = 0; n <= s.params.length + 2; n++) {
      const args = []
      for (let k = 0; k < n; k++) args.push(k < s.params.length ? sample(s, k) : '1')
      const src = `fn init() {\n  ${callOf(s, args)}\n}`
      if (n >= required(s) && n <= s.params.length) expectOk(src)
      else {
        const e = expectError(src, 'E_ARGS')
        assert.equal(e.line, 2)
      }
    }
  })
}

test('arguments can only be omitted from the right', () => {
  expectError('fn init() { sprite(1, 2, 3, , 2) }', 'E_SYNTAX')
  expectError('fn init() { clip(, 2) }', 'E_SYNTAX')
  expectError('fn init() { camera(,) }', 'E_SYNTAX')
})

// ---------------------------------------------------------------------------
// Parameter kinds: which argument types are accepted

const VALUE_TYPES = ['int', 'fix', 'bool', 'str', 'ref']
const VARIABLE = { int: 'i', fix: 'f', bool: 'b', str: 's', ref: 'r' }
const LITERAL = { int: '7', fix: '7.5', bool: 'false', str: '"t"', ref: '&gp' }
const KIND_ACCEPTS = {
  int: ['int'],
  fix: ['int', 'fix'],
  num: ['int', 'fix'],
  coord: ['int', 'fix'],
  same: ['int', 'fix'],
  bool: ['bool'],
  str: ['str'],
}

for (const { surface, entries } of CALLABLES) {
  const s = entries[0]
  if (s.params.length === 0) continue
  test(`${surface}: each parameter accepts exactly the types its kind allows`, () => {
    const wrong = []
    s.params.forEach((p, k) => {
      let accepts = KIND_ACCEPTS[p.kind]
      if (k === 0 && entries.length > 1) {
        // an overloaded first parameter: one overload per listed type; trace also takes a bool
        accepts = entries.map((e) => e.overload)
        if (surface === 'trace') accepts = [...accepts, 'bool']
      }
      for (const t of VALUE_TYPES) {
        for (const operand of [VARIABLE[t], LITERAL[t]]) {
          const args = s.params.map((_, j) => (j === k ? operand : sample(s, j)))
          const src = `struct P { v: int }\nvar gp: P\nfn w(i: int, f: fix, b: bool, s: str, r: ref P) {\n  ${callOf(s, args)}\n}`
          const r = compile(src)
          const want = accepts.includes(t)
          const got = r.ok ? true : r.errors[0].code === 'E_TYPE' ? false : r.errors[0].code
          if (got !== want) {
            wrong.push(`${callOf(s, args)}: ${p.name} (${p.kind}) given ${t}: expected ${want ? 'ok' : 'E_TYPE'}, got ${got === true ? 'ok' : got === false ? 'E_TYPE' : got}`)
          }
        }
      }
      // nil (04-wick.md §2) may stand only "where a str or ref S is expected": a str
      // parameter. An overloaded first parameter expects no one type, so not there.
      const args = s.params.map((_, j) => (j === k ? 'nil' : sample(s, j)))
      const r = compile(`fn w() {\n  ${callOf(s, args)}\n}`)
      const want = p.kind === 'str' && !(k === 0 && entries.length > 1)
      const got = r.ok ? true : r.errors[0].code === 'E_TYPE' ? false : r.errors[0].code
      if (got !== want) {
        wrong.push(`${callOf(s, args)}: ${p.name} (${p.kind}) given nil: expected ${want ? 'ok' : 'E_TYPE'}, got ${got === true ? 'ok' : got === false ? 'E_TYPE' : got}`)
      }
    })
    assert.deepEqual(wrong, [])
  })
}

// ---------------------------------------------------------------------------
// Result types

/** Static type of a call expression, found by which annotated let accepts it. */
function resultType(call) {
  const wrap = (stmt) => `fn w(i: int, f: fix) {\n  ${stmt}\n}`
  const r = compile(wrap(`let z = ${call}`))
  if (!r.ok) return r.errors[0].code === 'E_TYPE' ? 'void' : `${r.errors[0].code}: ${r.errors[0].message}`
  for (const t of ['int', 'bool', 'str', 'fix']) if (compile(wrap(`let z: ${t} = ${call}`)).ok) return t
  return 'unknown'
}

for (const s of SYSCALLS) {
  test(`${s.name}: the result is ${s.returns}`, () => {
    const args = s.params.map((_, k) => sample(s, k))
    if (s.returns === 'same') {
      assert.equal(resultType(callOf(s, args)), 'int', 'all int arguments')
      const vars = s.params.map(() => 'i')
      assert.equal(resultType(callOf(s, vars)), 'int', 'all int variables')
      s.params.forEach((_, k) => {
        const mixed = args.map((a, j) => (j === k ? '0.5' : a))
        assert.equal(resultType(callOf(s, mixed)), 'fix', `argument ${k} is a fix`)
        const mixedVars = vars.map((a, j) => (j === k ? 'f' : a))
        assert.equal(resultType(callOf(s, mixedVars)), 'fix', `argument ${k} is a fix variable`)
      })
      assert.equal(resultType(callOf(s, s.params.map(() => 'f'))), 'fix', 'all fix')
    } else {
      assert.equal(resultType(callOf(s, args)), s.returns)
      if (s.returns === 'void') expectOk(`fn init() {\n  ${callOf(s, args)}\n}`)
    }
  })
}

test('results that take int arguments stay int even when given what would promote elsewhere', () => {
  // sgn has a `same` parameter but an int result; floor / ceil / round take num and give int
  for (const call of ['sgn(f)', 'sgn(i)', 'floor(f)', 'floor(i)', 'ceil(f)', 'round(f)', 'len("a")', 'point(f, f)', 'print(f, 0, 0, 1)']) {
    assert.equal(resultType(call), 'int', call)
  }
  for (const call of ['sin(i)', 'cos(1)', 'sqrt(i)', 'sqrt(4)', 'atan2(i, i)', 'lerp(i, i, i)', 'lerp(0, 10, 1)', 'rndf()']) {
    assert.equal(resultType(call), 'fix', call)
  }
  for (const call of ['held(i)', 'pressed(i, 1)', 'released(BTN_A)']) assert.equal(resultType(call), 'bool', call)
})

// ---------------------------------------------------------------------------
// What a call pushes: every argument, in order, converted, defaults filled in

/**
 * Arguments for the first `given` parameters of entry `s` in one of three flavours,
 * and the cells the machine must find on its stack.
 */
function plan(s, given, flavour) {
  const sames = s.params.map((p, k) => (p.kind === 'same' ? k : -1)).filter((k) => k >= 0)
  const fixSame = flavour === 'fix' ? sames[0] : flavour === 'neg' ? sames[sames.length - 1] : -1
  const exprs = []
  const cells = []
  s.params.forEach((p, k) => {
    if (k >= given) {
      cells.push({ want: p.default })
      return
    }
    const kind = k === 0 && s.overload ? s.overload : p.kind
    const overloaded = k === 0 && s.overload
    if (kind === 'str') {
      exprs.push(`"S${k}"`)
      cells.push({ string: `S${k}` })
    } else if (kind === 'bool') {
      exprs.push('true')
      cells.push({ want: 1 })
    } else if (kind === 'int') {
      const v = flavour === 'int' ? 11 + k : -(11 + k)
      exprs.push(String(v))
      cells.push({ want: v })
    } else if (kind === 'coord') {
      if (flavour === 'int') {
        exprs.push(String(20 + k))
        cells.push({ want: 20 + k })
      } else if (flavour === 'fix') {
        exprs.push(`${20 + k}.75`)
        cells.push({ want: 20 + k })
      } else {
        exprs.push(`-${k}.25`)
        cells.push({ want: -(k + 1) })
      }
    } else if (kind === 'fix' || kind === 'num') {
      if (flavour === 'int' && !overloaded) {
        exprs.push(String(3 + k))
        cells.push({ want: toFix(3 + k) })
      } else if (flavour === 'neg') {
        exprs.push(`-${k}.5`)
        cells.push({ want: -fixRaw(`${k}.5`) })
      } else {
        exprs.push(`${k}.5`)
        cells.push({ want: fixRaw(`${k}.5`) })
      }
    } else if (kind === 'same') {
      if (k === fixSame) {
        const lit = flavour === 'fix' ? '1.5' : '-2.25'
        exprs.push(lit)
        cells.push({ want: flavour === 'fix' ? fixRaw('1.5') : -fixRaw('2.25') })
      } else {
        exprs.push(String(5 + k))
        cells.push({ want: fixSame >= 0 ? toFix(5 + k) : 5 + k })
      }
    } else {
      throw new Error(`unknown parameter kind ${kind}`)
    }
  })
  return { exprs, cells }
}

function checkCells(s, src, cells) {
  const { args, m } = sysArgs(src, s.name)
  cells.forEach((c, k) => {
    const what = `${s.name} argument ${k} (${s.params[k].name}: ${s.params[k].kind})\n${src}`
    if (c.string !== undefined) assert.equal(ramString(m, args[k]), c.string, what)
    else assert.equal(args[k], c.want, what)
  })
}

for (const s of SYSCALLS) {
  test(`${s.name}: SYS ${s.id} receives every argument in order, converted, with defaults`, () => {
    for (let given = required(s); given <= s.params.length; given++) {
      for (const flavour of ['int', 'fix', 'neg']) {
        const { exprs, cells } = plan(s, given, flavour)
        // literal arguments
        checkCells(s, `fn init() {\n  ${callOf(s, exprs)}\n}`, cells)
        // the same values held in locals, so the conversions happen at run time
        const lets = exprs.map((e, k) => `  let a${k} = ${e}`).join('\n')
        checkCells(s, `fn init() {\n${lets}\n  ${callOf(s, exprs.map((_, k) => `a${k}`))}\n}`, cells)
      }
    }
  })
}

test('overloads are chosen by the static type of the first argument', () => {
  const cases = [
    ['print("a", 0, 0, 1)', 'print_str'],
    ['print(5, 0, 0, 1)', 'print_int'],
    ['print(5.0, 0, 0, 1)', 'print_fix'],
    ['print(i, 0, 0, 1)', 'print_int'],
    ['print(f, 0, 0, 1)', 'print_fix'],
    ['print(s, 0, 0, 1)', 'print_str'],
    ['print(i + f, 0, 0, 1)', 'print_fix'],
    ['print(i * 2, 0, 0, 1)', 'print_int'],
    ['print(int(f), 0, 0, 1)', 'print_int'],
    ['print(len(s), 0, 0, 1)', 'print_int'],
    ['print(sqrt(i), 0, 0, 1)', 'print_fix'],
    ['print(by, 0, 0, 1)', 'print_int'],
    ['trace("a")', 'trace_str'],
    ['trace(5)', 'trace_int'],
    ['trace(5.0)', 'trace_fix'],
    ['trace(true)', 'trace_int'],
    ['trace(i)', 'trace_int'],
    ['trace(f)', 'trace_fix'],
    ['trace(s)', 'trace_str'],
    ['trace(b)', 'trace_int'],
    ['trace(i < 3)', 'trace_int'],
    ['trace(i / f)', 'trace_fix'],
    ['trace(fix(i))', 'trace_fix'],
    ['trace(bits(f))', 'trace_int'],
    ['trace(by)', 'trace_int'],
    ["trace('c')", 'trace_int'],
  ]
  const family = ['print_str', 'print_int', 'print_fix', 'trace_str', 'trace_int', 'trace_fix']
  for (const [call, chosen] of cases) {
    const r = expectOk(`var by: byte\nfn w(i: int, f: fix, b: bool, s: str) {\n  ${call}\n}`)
    for (const name of family) {
      assert.equal(sysSites(r.code, name).length, name === chosen ? 1 : 0, `${call} should compile to SYS ${chosen} only (${name})`)
    }
  }
  expectError('fn init() { print(true, 0, 0, 1) }', 'E_TYPE')
  expectError('struct P { v: int }\nvar p: P\nfn init() { trace(&p) }', 'E_TYPE')
  expectError('struct P { v: int }\nvar p: P\nfn init() { print(&p, 0, 0, 1) }', 'E_TYPE')
})

test('trace of a bool passes 1 or 0 to trace_int', () => {
  assert.deepEqual(sysArgs('fn init() { trace(true) }', 'trace_int').args, [1])
  assert.deepEqual(sysArgs('fn init() { trace(false) }', 'trace_int').args, [0])
  assert.deepEqual(sysArgs('fn init() {\n  let n = 3\n  trace(n > 2 && n < 5)\n}', 'trace_int').args, [1])
  assert.deepEqual(sysArgs('fn init() {\n  let n = 3\n  let b = n == 4\n  trace(b)\n}', 'trace_int').args, [0])
})

test('intrinsics compile to inline instructions, not system calls', () => {
  const r = expectOk(`
    fn w(i: int, f: fix, b: bool) -> fix {
      let a = int(f) + int(b) + int(i)
      let c = fix(i) + fix(f)
      let d = bits(f)
      let e = from_bits(d + a)
      return c + e
    }
  `)
  assert.deepEqual(disassemble(r.code).filter((ins) => ins.name === 'SYS'), [])
})

test('a call with a result leaves exactly that result; a call statement leaves nothing', () => {
  const m = initRun(`
    let guard = 31337
    for i in 0..2000 {
      abs(i)
      frame()
      clear()
      let v = max(i, 5) + min(i, 5)
      if v != i + 5 { trace(-1) }
      let p = peek(0x9000) + len("ab") + sgn(-i)
      if i > 0 && p != 1 { trace(-2) }
    }
    trace(guard)
  `, '', { ticks: 4 })
  assert.equal(m.fault, null)
  assert.deepEqual(m.traceLog, ['31337'])
})

// ---------------------------------------------------------------------------
// End-to-end spot checks of defaults and conversions through the real hardware

test('num parameters promote ints: an int n means n.0', () => {
  assert.deepEqual(
    traces(`
      fn init() {
        let three = 3
        let neg = -3
        let one = 1
        trace(floor(3))
        trace(ceil(3))
        trace(round(3))
        trace(floor(three))
        trace(ceil(three))
        trace(round(neg))
        trace(floor(neg))
        trace(sqrt(16))
        trace(sqrt(three * three))
        trace(sin(1))
        trace(cos(one))
        trace(sin(one - 1))
        trace(lerp(0, 10, 1))
        trace(lerp(three, 7, one))
        trace(lerp(2, 4, 0.5))
        trace(atan2(1, 1))
        trace(atan2(one, 0))
        trace(sgn(neg))
        trace(sgn(0.5))
        trace(sgn(-0.0001))
        trace(sgn(three - 3))
        trace(floor(2.75))
        trace(ceil(2.25))
        trace(round(2.5))
        trace(floor(-2.75))
        trace(ceil(-2.75))
      }
    `),
    [
      '3', '3', '3', '3', '3', '-3', '-3', '4.0000', '3.0000', '0.0000', '1.0000', '0.0000',
      '10.0000', '7.0000', '3.0000', '0.1250', '0.2500', '-1', '1', '-1', '0',
      '2', '3', '3', '-3', '-2',
    ]
  )
})

test('same parameters: all ints stay ints, any fix makes every one a fix', () => {
  assert.deepEqual(
    traces(`
      fn init() {
        let i = 3
        let n = -4
        let f = 1.5
        trace(abs(n))
        trace(abs(-f))
        trace(min(i, n))
        trace(max(i, n))
        trace(min(i, f))
        trace(max(i, f))
        trace(max(f, i))
        trace(min(n, 0.5))
        trace(clamp(15, 0, 10))
        trace(clamp(n, 0, 10))
        trace(clamp(5, 0, f))
        trace(clamp(f, 0, 1))
        trace(clamp(i, 0.5, 2))
        trace(clamp(-0.5, n, i))
        trace(abs(-2147483647))
        trace(min(2, 3) / 2)
        trace(min(2, 3.0) / 2)
        trace(max(1, 2) << 2)
      }
    `),
    [
      '4', '1.5000', '-4', '3', '1.5000', '3.0000', '3.0000', '-4.0000', '10', '0', '1.5000',
      '1.0000', '2.0000', '-0.5000', '2147483647', '1', '1.0000', '8',
    ]
  )
})

test('coord parameters floor a fix, toward minus infinity', () => {
  const m = run(`
    fn init() {
      clear(0)
      plot(1.9, 2.9, 5)
      let x = 10.5
      let y = 0.99
      plot(x, y, 6)
      plot(x - 8.25, y + 3, 7)
      camera(-1.5, 2.5)
    }
  `)
  assert.equal(m.fault, null)
  // read the pixels straight out of VRAM (the camera is set only after drawing)
  const vram = (x, y) => (m.ram[y * 96 + (x >> 1)] >> ((x & 1) * 4)) & 15
  assert.equal(vram(1, 2), 5)
  assert.equal(vram(10, 0), 6)
  assert.equal(vram(2, 3), 7)
  assert.equal(ram16(m, REG.CAMERA_X), 0xfffe, 'camera x = floor(-1.5) = -2')
  assert.equal(ram16(m, REG.CAMERA_Y), 2)
})

test('default arguments: the state syscalls with no arguments reset their registers', () => {
  const set = initRun(`
    camera(5, 7)
    clip(10, 20, 30, 40)
    remap(1, 2)
    key(5)
    palette(2, 7, 8, 9)
  `)
  assert.equal(ram16(set, REG.CAMERA_X), 5)
  assert.equal(ram16(set, REG.CAMERA_Y), 7)
  assert.deepEqual(Array.from(set.ram.subarray(REG.CLIP_X, REG.CLIP_X + 4)), [10, 20, 30, 40])
  assert.equal(set.ram[REG.REMAP + 1], 2)
  assert.equal(set.ram[REG.KEY], 5)
  assert.deepEqual(Array.from(set.ram.subarray(REG.PALETTE + 6, REG.PALETTE + 9)), [7, 8, 9])

  const reset = initRun(`
    camera(5, 7)
    clip(10, 20, 30, 40)
    remap(1, 2)
    key(5)
    palette(2, 7, 8, 9)
    camera()
    clip()
    remap()
    key()
    palette()
  `)
  assert.equal(ram16(reset, REG.CAMERA_X), 0)
  assert.equal(ram16(reset, REG.CAMERA_Y), 0)
  assert.deepEqual(Array.from(reset.ram.subarray(REG.CLIP_X, REG.CLIP_X + 4)), [0, 0, 192, 128])
  assert.deepEqual(Array.from(reset.ram.subarray(REG.REMAP, REG.REMAP + 16)), [...Array(16).keys()])
  assert.equal(reset.ram[REG.KEY], 0)
  assert.deepEqual(Array.from(reset.ram.subarray(REG.PALETTE, REG.PALETTE + 48)), DEFAULT_PALETTE.flat())
})

test('default arguments: partly given argument lists', () => {
  const m = initRun(`
    camera(5)
    clip(10, 20)
    remap(3)
    key(-1)
    palette(2, 7, 8)
    palette(3, 9)
    palette(4)
  `)
  assert.equal(ram16(m, REG.CAMERA_X), 5)
  assert.equal(ram16(m, REG.CAMERA_Y), 0)
  // clip(10, 20) is clip(10, 20, 192, 128), cut to the screen: 182 x 108
  assert.deepEqual(Array.from(m.ram.subarray(REG.CLIP_X, REG.CLIP_X + 4)), [10, 20, 182, 108])
  assert.equal(m.ram[REG.REMAP + 3], 0)
  assert.equal(m.ram[REG.KEY], 0xff)
  assert.deepEqual(Array.from(m.ram.subarray(REG.PALETTE + 6, REG.PALETTE + 15)), [7, 8, 0, 9, 0, 0, 0, 0, 0])
  const c = initRun('clip(10, 20, 30)')
  assert.deepEqual(Array.from(c.ram.subarray(REG.CLIP_X, REG.CLIP_X + 4)), [10, 20, 30, 108])
  const d = initRun('clip(10)')
  assert.deepEqual(Array.from(d.ram.subarray(REG.CLIP_X, REG.CLIP_X + 4)), [10, 0, 182, 128])
})

test('default arguments: clear() is clear(0) and the pad defaults to 0', () => {
  const m = initRun('clear(5)\ntrace(point(3, 3))\nclear()\ntrace(point(3, 3))\nclear(7)\ntrace(point(100, 100))')
  assert.deepEqual(m.traceLog, ['5', '0', '7'])
  const A = 1 << 4
  assert.deepEqual(
    traces(
      `
      fn update() {
        trace(int(held(BTN_A)) * 100 + int(pressed(BTN_A)) * 10 + int(released(BTN_A)))
        trace(int(held(BTN_A, 0)) * 100 + int(pressed(BTN_A, 0)) * 10 + int(released(BTN_A, 0)))
        trace(int(held(BTN_A, 1)) * 100 + int(pressed(BTN_A, 1)) * 10 + int(released(BTN_A, 1)))
        trace(int(held(BTN_B)))
      }
    `,
      { ticks: 3, buttons: [A, A, 0] }
    ),
    ['110', '110', '0', '0', '100', '100', '0', '0', '1', '1', '0', '0']
  )
})

test('print returns the pen position for each overload', () => {
  assert.deepEqual(
    traces(`
      fn init() {
        let n = 5
        let f = 5.0
        trace(print("AB", 10, 20, 7))
        trace(print(12, 0, 0, 1))
        trace(print(-1, 0, 0, 1))
        trace(print(1.5, 0, 0, 1))
        trace(print(n, 0, 0, 1))
        trace(print(f, 0, 0, 1))
        trace(print("", 30, 0, 1))
        trace(print(n * 1000, 3, 0, 1))
        trace(print(-0.5, 0, 0, 1))
        trace(print("wide", 1.9, 0.5, 1))
      }
    `),
    // 6 pixels per character: "AB" from 10 -> 22; "12" -> 12; "-1" -> 12; "1.50" -> 24;
    // "5" -> 6; "5.00" -> 24; "" -> 30; "5000" from 3 -> 27; "-0.50" -> 30; "wide" from 1 -> 25
    ['22', '12', '12', '24', '6', '24', '30', '27', '30', '25']
  )
})

test('trace formats each overload as documented', () => {
  assert.deepEqual(
    traces(`
      var by: byte = 200
      fn init() {
        trace(1)
        trace(-1)
        trace(1.0)
        trace(-0.5)
        trace("x")
        trace("")
        trace(true)
        trace(false)
        trace(1 < 2)
        trace('A')
        trace(by)
        trace(0.00002)
        trace(32767.9999)
        trace(2147483647)
        trace(-2147483648)
        trace(1.99999)
        trace(-1.99999)
        trace(123.456)
      }
    `),
    [
      '1', '-1', '1.0000', '-0.5000', 'x', '', '1', '0', '1', '65', '200', '0.0000', '32767.9998',
      '2147483647', '-2147483648', '1.9999', '-1.9999', '123.4559',
    ]
  )
})
