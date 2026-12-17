// Black-box tests for the shape and meaning of the compile result and its debug
// information (docs/spec/07-interfaces.md §5, 04-wick.md §4 and §7).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { NO_ENTRY } from '../../../src/spec/isa.js'
import { compile, Machine, disassemble, checkDiagnostic, expectOk, toFix, fixRaw } from './_util.js'

const PROGRAM = `// a small program that uses every kind of declaration
const LIMIT = 3
const HALF = 0.5
const ON = true
const BIG = LIMIT * 1000

struct Vec { x: fix, y: fix }
struct Spark {
  pos: Vec
  life: byte
  tag: str
  hist: int[3]
  next: ref Spark
  alive: bool
}

var count = 2
var speed: fix = 1.5
var sparks: Spark[4]
var origin: Vec
var first: ref Spark
var flags: bool[3]
var name: str = "lantern"
var tiny: byte

fn scale(v: ref Vec, k: fix) -> fix {
  let sx = v.x * k
  let sy = v.y * k
  return sx + sy
}

fn init() {
  let i = 0
  while i < LIMIT {
    sparks[i].life = 10
    i += 1
  }
  first = &sparks[0]
  trace(count)
}

fn update() {
  let total: fix = 0
  for n in 0..LIMIT {
    if n == 1 { continue }
    total += scale(&sparks[n].pos, HALF)
  }
  loop {
    break
  }
  count += 1
  return
}

fn helper() { }
`

const compiled = () => expectOk(PROGRAM)
/** 1-based line and column of the first occurrence of `text` in the program. */
function where(text, occurrence = 0) {
  let at = -1
  for (let i = 0; i <= occurrence; i++) at = PROGRAM.indexOf(text, at + 1)
  assert.ok(at >= 0, `the test program has no ${JSON.stringify(text)}`)
  const before = PROGRAM.slice(0, at)
  return { line: before.split('\n').length, col: at - before.lastIndexOf('\n') }
}

test('a successful result has exactly the documented top-level shape', () => {
  const r = compiled()
  assert.equal(r.ok, true)
  assert.ok(r.code instanceof Uint8Array)
  assert.ok(r.data instanceof Uint8Array)
  assert.ok(r.code.length > 0 && r.code.length <= 65536)
  assert.ok(r.data.length <= 32768)
  assert.deepEqual(Object.keys(r.entries).sort(), ['draw', 'init', 'update'])
  assert.equal(r.entries.draw, NO_ENTRY)
  assert.ok(Array.isArray(r.warnings))
  for (const w of r.warnings) checkDiagnostic(w)
  assert.equal(r.errors, undefined)
  for (const key of ['lines', 'functions', 'globals', 'structs', 'consts']) {
    assert.ok(Array.isArray(r.debug[key]), `debug.${key} must be an array`)
  }
})

test('a failed result has ok: false and errors, nothing to run', () => {
  const r = compile('fn init() { x = 1 }')
  assert.equal(r.ok, false)
  assert.ok(Array.isArray(r.errors) && r.errors.length >= 1)
  for (const e of r.errors) {
    checkDiagnostic(e)
    assert.deepEqual(Object.keys(e).sort().filter((k) => ['code', 'col', 'line', 'message'].includes(k)), ['code', 'col', 'line', 'message'])
  }
  assert.equal(r.code, undefined)
})

test('compile is deterministic', () => {
  const a = compiled()
  const b = compiled()
  assert.deepEqual(Array.from(a.code), Array.from(b.code))
  assert.deepEqual(Array.from(a.data), Array.from(b.data))
  assert.deepEqual(a.entries, b.entries)
  assert.deepEqual(a.debug, b.debug)
})

test('opts is optional and unknown options are ignored', () => {
  const src = 'fn init() { trace(1) }'
  const base = compile(src)
  for (const opts of [undefined, {}, { boundsChecks: true }, { somethingElse: 1 }]) {
    const r = compile(src, opts)
    assert.equal(r.ok, true)
    assert.deepEqual(Array.from(r.code), Array.from(base.code))
  }
})

// ---------------------------------------------------------------------------
// debug.functions

test('debug.functions lists every function with its code range', () => {
  const r = compiled()
  const fns = r.debug.functions
  assert.deepEqual(fns.map((f) => f.name).sort(), ['helper', 'init', 'scale', 'update'])
  const starts = new Set(disassemble(r.code).map((i) => i.pc))
  for (const f of fns) {
    assert.ok(Number.isInteger(f.addr) && Number.isInteger(f.end), f.name)
    assert.ok(f.addr >= 0 && f.addr < f.end && f.end <= r.code.length, `${f.name}: [${f.addr}, ${f.end})`)
    assert.ok(starts.has(f.addr), `${f.name} must start on an instruction boundary`)
    assert.equal(f.line, where(`fn ${f.name}(`).line, `${f.name}: line of its declaration`)
    assert.ok(Array.isArray(f.locals))
  }
  // ranges do not overlap
  const sorted = [...fns].sort((a, b) => a.addr - b.addr)
  for (let i = 1; i < sorted.length; i++) {
    assert.ok(sorted[i - 1].end <= sorted[i].addr, `${sorted[i - 1].name} and ${sorted[i].name} overlap`)
  }
  const by = Object.fromEntries(fns.map((f) => [f.name, f]))
  assert.equal(by.scale.params, 2)
  assert.equal(by.init.params, 0)
  assert.equal(by.update.params, 0)
  assert.equal(by.helper.params, 0)
  assert.equal(r.entries.init, by.init.addr)
  assert.equal(r.entries.update, by.update.addr)
})

test('every function begins by reserving its locals and ends with a RET', () => {
  const r = compiled()
  const code = disassemble(r.code)
  for (const f of r.debug.functions) {
    const body = code.filter((i) => i.pc >= f.addr && i.pc < f.end)
    assert.ok(body.length > 0, f.name)
    const last = body[body.length - 1]
    assert.equal(last.name, 'RET', `${f.name} must end with RET, not ${last.text}`)
    assert.equal(last.pc + last.size, f.end, `${f.name}: end is the address after its last instruction`)
    const lets = f.locals.filter((l) => l.slot >= f.params)
    if (lets.length > 0) {
      assert.equal(body[0].name, 'ENTER', `${f.name} has locals and must begin with ENTER`)
      const highest = Math.max(...lets.map((l) => l.slot))
      assert.ok(f.params + body[0].operands[0] > highest, `${f.name}: ENTER ${body[0].operands[0]} does not cover slot ${highest}`)
      assert.ok(f.params + body[0].operands[0] <= 255)
    }
    // ENTER appears nowhere else in the function
    assert.equal(body.slice(1).filter((i) => i.name === 'ENTER').length, 0, f.name)
  }
})

test('debug locals: name, slot, type and line of every let and loop variable', () => {
  const r = compiled()
  const by = Object.fromEntries(r.debug.functions.map((f) => [f.name, f]))
  const local = (fn, name) => {
    const l = by[fn].locals.find((x) => x.name === name)
    assert.ok(l, `${fn} should list a local named ${name}: ${JSON.stringify(by[fn].locals)}`)
    return l
  }
  for (const [fn, name, type, text] of [
    ['scale', 'sx', 'fix', 'let sx'],
    ['scale', 'sy', 'fix', 'let sy'],
    ['init', 'i', 'int', 'let i'],
    ['update', 'total', 'fix', 'let total'],
    ['update', 'n', 'int', 'for n'],
  ]) {
    const l = local(fn, name)
    assert.equal(l.type, type, `${fn}.${name}`)
    assert.equal(l.line, where(text).line, `${fn}.${name}`)
    assert.ok(Number.isInteger(l.slot) && l.slot >= by[fn].params && l.slot < 255, `${fn}.${name} slot ${l.slot}`)
  }
  assert.notEqual(local('scale', 'sx').slot, local('scale', 'sy').slot)
  assert.notEqual(local('update', 'total').slot, local('update', 'n').slot)
  // parameters, where a compiler lists them, are slots 0 … n-1 with their declared types
  const v = by.scale.locals.find((x) => x.name === 'v')
  const k = by.scale.locals.find((x) => x.name === 'k')
  if (v) assert.deepEqual([v.slot, v.type], [0, 'ref Vec'])
  if (k) assert.deepEqual([k.slot, k.type], [1, 'fix'])
  assert.deepEqual(by.helper.locals.filter((l) => l.slot >= 0), by.helper.locals)
})

test('a local slot from the debug info is where the machine keeps the value', () => {
  const src = `fn work(a: int, b: fix) -> int {
  let first = a * 3
  let second = b + 0.25
  let third = first > 10
  let word = "w"
  trace(first)
  return first
}
fn init() {
  work(7, 1.5)
}
`
  const r = expectOk(src)
  const f = r.debug.functions.find((x) => x.name === 'work')
  const entry = r.debug.lines.find(([, line]) => line === 6)
  assert.ok(entry, 'debug.lines needs an entry for the statement on line 6')
  const m = new Machine()
  m.load({ code: r.code, data: r.data, entries: r.entries })
  m.breakpoints.add(entry[0])
  m.tick(0, 0)
  assert.equal(m.paused, true)
  assert.equal(m.cpu.pc, entry[0])
  assert.deepEqual(m.traceLog, [], 'the breakpoint stops before the statement runs')
  const slot = (name) => m.cpu.stack[m.cpu.fp + f.locals.find((l) => l.name === name).slot]
  assert.equal(m.cpu.stack[m.cpu.fp + 0], 7, 'parameter a is slot 0')
  assert.equal(m.cpu.stack[m.cpu.fp + 1], fixRaw('1.5'), 'parameter b is slot 1')
  assert.equal(slot('first'), 21)
  assert.equal(slot('second'), fixRaw('1.75'))
  assert.equal(slot('third'), 1)
  const types = Object.fromEntries(f.locals.map((l) => [l.name, l.type]))
  assert.equal(types.first, 'int')
  assert.equal(types.second, 'fix')
  assert.equal(types.third, 'bool')
  assert.equal(types.word, 'str')
  m.breakpoints.clear()
  m.resume()
  m.tick(0, 0)
  assert.deepEqual(m.traceLog, ['21'])
})

// ---------------------------------------------------------------------------
// debug.lines

test('debug.lines: one [pc, line, col] per statement start, in ascending pc order', () => {
  const r = compiled()
  const lines = r.debug.lines
  assert.ok(lines.length > 0)
  const starts = new Set(disassemble(r.code).map((i) => i.pc))
  let last = -1
  for (const entry of lines) {
    assert.ok(Array.isArray(entry) && entry.length === 3, JSON.stringify(entry))
    const [pc, line, col] = entry
    assert.ok(Number.isInteger(pc) && pc >= 0 && pc < r.code.length)
    assert.ok(Number.isInteger(line) && line >= 1)
    assert.ok(Number.isInteger(col) && col >= 1)
    assert.ok(pc >= last, 'pcs must ascend')
    assert.ok(starts.has(pc), `pc ${pc} is not an instruction boundary`)
    assert.ok(r.debug.functions.some((f) => pc >= f.addr && pc < f.end), `pc ${pc} belongs to no function`)
    last = pc
  }
  const have = new Set(lines.map(([, line, col]) => `${line}:${col}`))
  for (const [text, occurrence] of [
    ['let sx', 0], ['let sy', 0], ['return sx', 0],
    ['let i = 0', 0], ['while i', 0], ['sparks[i].life = 10', 0], ['i += 1', 0], ['first = &', 0], ['trace(count)', 0],
    ['let total', 0], ['for n', 0], ['if n == 1', 0], ['total += scale', 0], ['count += 1', 0],
  ]) {
    const { line, col } = where(text, occurrence)
    assert.ok(have.has(`${line}:${col}`), `no debug line for the statement ${JSON.stringify(text)} at ${line}:${col}`)
  }
  // every entry points at a line that holds a statement of the function its pc is in
  for (const [pc, line] of lines) {
    const f = r.debug.functions.find((x) => pc >= x.addr && pc < x.end)
    assert.ok(line >= f.line, `pc ${pc} is in ${f.name} (line ${f.line}) but maps to line ${line}`)
  }
})

test('debug.lines has an entry for statements that are only a jump, too', () => {
  // "one per statement start": break, continue, a bare return and loop are statements
  const r = compiled()
  const have = new Set(r.debug.lines.map(([, line, col]) => `${line}:${col}`))
  const missing = []
  for (const text of ['continue', 'loop {', 'break', 'return\n']) {
    const { line, col } = where(text)
    if (!have.has(`${line}:${col}`)) missing.push(`${JSON.stringify(text)} at ${line}:${col}`)
  }
  assert.deepEqual(missing, [])
})

test('a breakpoint on a statement address stops before that statement', () => {
  const src = `var g = 0
fn init() {
  trace(1)
  trace(2); trace(3)
  if g == 0 {
    trace(4)
  }
  trace(5)
}
`
  const r = expectOk(src)
  const at = (line, col) => {
    const e = r.debug.lines.find(([, l, c]) => l === line && c === col)
    assert.ok(e, `no debug line for ${line}:${col}: ${JSON.stringify(r.debug.lines)}`)
    return e[0]
  }
  for (const [line, col, before] of [
    [3, 3, []],
    [4, 3, ['1']],
    [4, 13, ['1', '2']],
    [5, 3, ['1', '2', '3']],
    [6, 5, ['1', '2', '3']],
    [8, 3, ['1', '2', '3', '4']],
  ]) {
    const m = new Machine()
    m.load({ code: r.code, data: r.data, entries: r.entries })
    m.breakpoints.add(at(line, col))
    m.tick(0, 0)
    assert.equal(m.paused, true, `${line}:${col}`)
    assert.deepEqual(m.traceLog, before, `stopped at ${line}:${col}`)
    m.breakpoints.clear()
    m.resume()
    assert.equal(m.paused, false)
    m.tick(0, 0)
    assert.deepEqual(m.traceLog, ['1', '2', '3', '4', '5'])
  }
})

// ---------------------------------------------------------------------------
// debug.globals, structs, consts

test('debug.globals: address, size and source spelling of the type', () => {
  const r = compiled()
  // Vec = 8; Spark = 8 + 1 + 4 + 12 + 4 + 1 = 30
  assert.deepEqual(
    r.debug.globals.map((g) => ({ name: g.name, addr: g.addr, size: g.size, type: g.type })),
    [
      { name: 'count', addr: 0x8000, size: 4, type: 'int' },
      { name: 'speed', addr: 0x8004, size: 4, type: 'fix' },
      { name: 'sparks', addr: 0x8008, size: 120, type: 'Spark[4]' },
      { name: 'origin', addr: 0x8080, size: 8, type: 'Vec' },
      { name: 'first', addr: 0x8088, size: 4, type: 'ref Spark' },
      { name: 'flags', addr: 0x808c, size: 3, type: 'bool[3]' },
      { name: 'name', addr: 0x808f, size: 4, type: 'str' },
      { name: 'tiny', addr: 0x8093, size: 1, type: 'byte' },
    ]
  )
})

test('debug.globals agree with where the running program keeps its values', () => {
  const r = compiled()
  const m = new Machine()
  m.load({ code: r.code, data: r.data, entries: r.entries })
  m.tick(0, 0)
  assert.equal(m.fault, null)
  const g = Object.fromEntries(r.debug.globals.map((x) => [x.name, x]))
  const u16 = (a) => m.ram[a] | (m.ram[a + 1] << 8)
  const i32 = (a) => m.ram[a] | (m.ram[a + 1] << 8) | (m.ram[a + 2] << 16) | (m.ram[a + 3] << 24)
  assert.equal(i32(g.count.addr), 3, 'count was 2 and update ran once')
  assert.equal(i32(g.speed.addr), fixRaw('1.5'))
  assert.equal(u16(g.first.addr), g.sparks.addr, 'first = &sparks[0]')
  const spark = r.debug.structs.find((s) => s.name === 'Spark')
  const life = spark.fields.find((f) => f.name === 'life')
  for (let i = 0; i < 4; i++) {
    assert.equal(m.ram[g.sparks.addr + i * spark.size + life.offset], i < 3 ? 10 : 0, `sparks[${i}].life`)
  }
  // the str global points at its text, which lies after the last global
  const text = u16(g.name.addr)
  assert.ok(text >= g.tiny.addr + g.tiny.size)
  assert.equal(String.fromCharCode(...m.ram.subarray(text, text + 7)), 'lantern')
  assert.equal(m.ram[text + 7], 0)
})

test('debug.structs: size and the offset, size and type of every field', () => {
  const r = compiled()
  const plain = (s) => ({ name: s.name, size: s.size, fields: s.fields.map((f) => ({ name: f.name, offset: f.offset, size: f.size, type: f.type })) })
  assert.deepEqual(r.debug.structs.map(plain), [
    {
      name: 'Vec',
      size: 8,
      fields: [
        { name: 'x', offset: 0, size: 4, type: 'fix' },
        { name: 'y', offset: 4, size: 4, type: 'fix' },
      ],
    },
    {
      name: 'Spark',
      size: 30,
      fields: [
        { name: 'pos', offset: 0, size: 8, type: 'Vec' },
        { name: 'life', offset: 8, size: 1, type: 'byte' },
        { name: 'tag', offset: 9, size: 4, type: 'str' },
        { name: 'hist', offset: 13, size: 12, type: 'int[3]' },
        { name: 'next', offset: 25, size: 4, type: 'ref Spark' },
        { name: 'alive', offset: 29, size: 1, type: 'bool' },
      ],
    },
  ])
})

test('debug.consts: name, type and raw value of every user constant', () => {
  const r = compiled()
  const by = Object.fromEntries(r.debug.consts.map((c) => [c.name, c]))
  assert.deepEqual({ type: by.LIMIT.type, value: by.LIMIT.value }, { type: 'int', value: 3 })
  assert.deepEqual({ type: by.HALF.type, value: by.HALF.value }, { type: 'fix', value: 32768 })
  assert.deepEqual({ type: by.ON.type, value: by.ON.value }, { type: 'bool', value: 1 })
  assert.deepEqual({ type: by.BIG.type, value: by.BIG.value }, { type: 'int', value: 3000 })
  const order = r.debug.consts.map((c) => c.name).filter((n) => ['LIMIT', 'HALF', 'ON', 'BIG'].includes(n))
  assert.deepEqual(order, ['LIMIT', 'HALF', 'ON', 'BIG'])

  const more = expectOk('const A = -1\nconst B = -1.5\nconst C = 1 > 2\nconst D: fix = 2\nconst E = 0x7fffffff + 1\nconst F = 1.0 / 3')
  const m = Object.fromEntries(more.debug.consts.map((c) => [c.name, c]))
  assert.deepEqual([m.A.type, m.A.value], ['int', -1])
  assert.deepEqual([m.B.type, m.B.value], ['fix', -98304])
  assert.deepEqual([m.C.type, m.C.value], ['bool', 0])
  assert.deepEqual([m.D.type, m.D.value], ['fix', toFix(2)])
  assert.deepEqual([m.E.type, m.E.value], ['int', -2147483648])
  assert.deepEqual([m.F.type, m.F.value], ['fix', 21845])
})

test('an empty program still has the full shape', () => {
  for (const src of ['', '\n\n', '// nothing\n', '/* nothing */']) {
    const r = expectOk(src)
    assert.deepEqual(r.entries, { init: NO_ENTRY, update: NO_ENTRY, draw: NO_ENTRY })
    assert.deepEqual(r.debug.functions, [])
    assert.deepEqual(r.debug.globals, [])
    assert.deepEqual(r.debug.structs, [])
    assert.deepEqual(r.debug.lines, [])
    assert.ok(Array.isArray(r.debug.consts))
    assert.ok(Array.isArray(r.warnings))
    assert.ok(r.code instanceof Uint8Array && r.data instanceof Uint8Array)
  }
})

test('the data image holds the initial globals and the strings, nothing more', () => {
  const r = compiled()
  const g = Object.fromEntries(r.debug.globals.map((x) => [x.name, x]))
  const end = g.tiny.addr + g.tiny.size - 0x8000
  // globals (148 bytes) + "lantern" and its NUL
  assert.ok(r.data.length <= end + 8, `data is ${r.data.length} bytes`)
  assert.ok(r.data.length >= end + 7, 'the string text must be in the image')
  assert.deepEqual(Array.from(r.data.subarray(0, 8)), [2, 0, 0, 0, 0x00, 0x80, 0x01, 0x00])
  assert.equal(String.fromCharCode(...r.data.subarray(end, end + 7)), 'lantern')
})
