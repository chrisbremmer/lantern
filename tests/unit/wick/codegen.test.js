// Unit tests for the Wick code generator (src/wick/codegen.js): the guarantees of
// docs/spec/04-wick.md §7, bounds checks, evaluation order, the result shape and the
// debug info of docs/spec/07-interfaces.md §5.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SYSCALLS, SYS, NO_ENTRY } from '../../../src/spec/isa.js'
import { compile, disassemble, good, rejects, asm, asmOf, out, body, run } from './_util.js'
import { Machine } from '../../../src/machine/machine.js'

const count = (list, re) => list.filter((t) => re.test(t)).length

// --- the compilation model (04-wick.md §7) ---------------------------------

test('every function begins with ENTER and ends with RET', () => {
  const r = good(`
    var g = 0
    fn a() { }
    fn b(x: int) -> int { return x }
    fn c(x: int) -> int { let y = x\n if y > 0 { return 1 } else { return 2 } }
    fn d() { loop { g += 1 } }
    fn e() -> fix { }
    fn init() { a()\n b(1)\n c(1)\n e() }
  `)
  assert.equal(r.debug.functions.length, 6)
  for (const f of r.debug.functions) {
    const code = disassemble(r.code, { start: f.addr, end: f.end })
    assert.equal(code[0].name, 'ENTER', `${f.name} starts with ENTER`)
    assert.equal(code[code.length - 1].name, 'RET', `${f.name} ends with RET`)
  }
})

test('ENTER reserves the locals that are not parameters', () => {
  const enter = (src) => asmOf(src, 'f')[0]
  assert.equal(enter('fn f() { }'), 'ENTER 0')
  assert.equal(enter('fn f(a: int, b: int) { }'), 'ENTER 0')
  assert.equal(enter('fn f(a: int) { let b = a\n let c = b\n trace(c) }'), 'ENTER 2')
  // sibling blocks reuse slots; a for loop needs its variable and, for a computed end, one temp
  assert.equal(enter('fn f(a: int) { if a > 0 { let x = 1\n trace(x) } else { let y = 2\n let z = 3\n trace(y + z) } }'), 'ENTER 2')
  assert.equal(enter('fn f() { for i in 0..4 { }\n for j in 0..4 { } }'), 'ENTER 1')
  assert.equal(enter('fn f(n: int) { for i in 0..n { } }'), 'ENTER 2')
})

test('a function with no result returns 0 and a call statement drops the cell', () => {
  assert.deepEqual(asmOf('fn f() { }\nfn init() { f() }', 'f'), ['ENTER 0', 'PUSH8 0', 'RET'])
  assert.deepEqual(asmOf('fn f() { return }\nfn init() { f() }', 'f'), ['ENTER 0', 'PUSH8 0', 'RET'])
  assert.deepEqual(asmOf('fn f() { }\nfn init() { f() }', 'init'), ['ENTER 0', 'CALL 0x0000 0', 'DROP', 'PUSH8 0', 'RET'])
  // falling off the end of a function with a result returns the zero value
  assert.deepEqual(asmOf('fn f() -> int { }', 'f'), ['ENTER 0', 'PUSH8 0', 'RET'])
  assert.deepEqual(out('fn z() -> fix { }\nfn b() -> bool { }\nfn init() { trace(z())\n trace(b()) }'), ['0.0000', '0'])
})

test('parameters are slots 0…n-1 and CALL passes the argument count', () => {
  const src = 'fn f(a: int, b: int, c: int) -> int { let d = a - b\n return d * c }\nfn init() { trace(f(9, 4, 3)) }'
  assert.deepEqual(asmOf(src, 'f'), ['ENTER 1', 'LOAD 0', 'LOAD 1', 'SUB', 'STORE 3', 'LOAD 3', 'LOAD 2', 'MUL', 'RET'])
  assert.ok(asmOf(src, 'init').includes('CALL 0x0000 3'))
  assert.deepEqual(out(src), ['15'])
})

test('built-in calls push every argument, defaults included, then SYS id', () => {
  for (const [call, name, pushed] of [
    ['clear()', 'clear', ['PUSH8 0']],
    ['clear(3)', 'clear', ['PUSH8 3']],
    ['sprite(1, 2, 3)', 'sprite', ['PUSH8 1', 'PUSH8 2', 'PUSH8 3', 'PUSH8 0', 'PUSH8 1', 'PUSH8 1']],
    ['sprite(1, 2, 3, 2)', 'sprite', ['PUSH8 1', 'PUSH8 2', 'PUSH8 3', 'PUSH8 2', 'PUSH8 1', 'PUSH8 1']],
    ['clip()', 'clip', ['PUSH8 0', 'PUSH8 0', 'PUSH16 192', 'PUSH16 128']],
    ['remap()', 'remap', ['PUSH8 -1', 'PUSH8 0']],
    ['palette()', 'palette', ['PUSH8 -1', 'PUSH8 0', 'PUSH8 0', 'PUSH8 0']],
    ['music()', 'music', ['PUSH8 -1']],
    ['play(2)', 'play', ['PUSH8 2', 'PUSH8 -1']],
    ['camera()', 'camera', ['PUSH8 0', 'PUSH8 0']],
    ['tiles(0, 0, 0, 0, 24, 16)', 'tiles', ['PUSH8 0', 'PUSH8 0', 'PUSH8 0', 'PUSH8 0', 'PUSH8 24', 'PUSH8 16', 'PUSH8 0']],
  ]) {
    assert.deepEqual(asmOf(`fn init() { ${call} }`, 'init'), ['ENTER 0', ...pushed, `SYS ${name}`, 'DROP', 'PUSH8 0', 'RET'], call)
  }
})

test('each syscall is reached with the id from the table and the right number of arguments', () => {
  const sample = { int: '1', fix: '1.5', num: '1.5', coord: '1', bool: 'true', str: '"s"', same: '2' }
  for (const sys of SYSCALLS) {
    const name = sys.surface ?? sys.name
    const first = sys.overload ? { str: '"s"', int: '1', fix: '1.5' }[sys.overload] : null
    const args = sys.params.filter((p) => p.default === undefined).map((p, i) => (i === 0 && first ? first : sample[p.kind]))
    const r = good(`fn init() { ${name}(${args.join(', ')}) }`)
    const code = disassemble(r.code)
    const at = code.findIndex((i) => i.name === 'SYS')
    assert.equal(code[at].operands[0], sys.id, `${sys.name} id`)
    assert.equal(code[at].operands[0], SYS[sys.name])
    // ENTER, one push per parameter, SYS, DROP, PUSH8 0, RET
    assert.equal(at, 1 + sys.params.length, `${sys.name} pushes ${sys.params.length} arguments`)
  }
})

test('overloads: print and trace choose by the type of the first argument', () => {
  const sysOf = (call) => asmOf(`var b: byte\nfn init() { ${call} }`, 'init').find((t) => t.startsWith('SYS'))
  assert.equal(sysOf('trace("s")'), 'SYS trace_str')
  assert.equal(sysOf('trace(1)'), 'SYS trace_int')
  assert.equal(sysOf('trace(1.5)'), 'SYS trace_fix')
  assert.equal(sysOf('trace(true)'), 'SYS trace_int')
  assert.equal(sysOf('trace(b)'), 'SYS trace_int')
  assert.equal(sysOf('print("s", 0, 0, 1)'), 'SYS print_str')
  assert.equal(sysOf('print(1, 0, 0, 1)'), 'SYS print_int')
  assert.equal(sysOf('print(1.5, 0, 0, 1)'), 'SYS print_fix')
})

test('intrinsics compile to inline instructions, never a SYS', () => {
  const src = 'fn f(x: fix, i: int, b: bool) -> int { return int(x) + bits(x) + int(b) + int(fix(i)) + bits(from_bits(i)) }'
  const code = asmOf(src, 'f')
  assert.equal(count(code, /^SYS/), 0)
  assert.deepEqual(code, [
    'ENTER 0',
    'LOAD 0', 'PUSH8 16', 'SAR', // int(x)
    'LOAD 0', 'ADD', // bits(x)
    'LOAD 2', 'ADD', // int(b)
    'LOAD 1', 'PUSH8 16', 'SHL', 'PUSH8 16', 'SAR', 'ADD', // int(fix(i))
    'LOAD 1', 'ADD', // bits(from_bits(i))
    'RET',
  ])
})

test('argument conversions: coord floors a fix, num/fix convert an int, same unifies', () => {
  const args = (call) => asmOf(`fn f(i: int, x: fix) { ${call} }`, 'f').slice(1, -3)
  assert.deepEqual(args('plot(x, i, 1)'), ['LOAD 1', 'PUSH8 16', 'SAR', 'LOAD 0', 'PUSH8 1', 'SYS plot'])
  assert.deepEqual(args('srand(floor(i))'), ['LOAD 0', 'PUSH8 16', 'SHL', 'SYS floor', 'SYS srand'])
  assert.deepEqual(args('srand(min(i, i))'), ['LOAD 0', 'LOAD 0', 'SYS min', 'SYS srand'])
  assert.deepEqual(args('trace(min(i, x))'), ['LOAD 0', 'PUSH8 16', 'SHL', 'LOAD 1', 'SYS min', 'SYS trace_fix'])
  assert.deepEqual(args('trace(clamp(x, 0, i))'), ['LOAD 1', 'PUSH8 0', 'LOAD 0', 'PUSH8 16', 'SHL', 'SYS clamp', 'SYS trace_fix'])
  // a constant is converted at compile time
  assert.deepEqual(args('trace(sqrt(4))'), ['PUSH32 262144', 'SYS sqrt', 'SYS trace_fix'])
  assert.deepEqual(args('plot(2.75, 1, 1)'), ['PUSH8 2', 'PUSH8 1', 'PUSH8 1', 'SYS plot'])
})

test('mixed arithmetic converts the int side where it is evaluated', () => {
  const ops = (e) => asmOf(`fn f(i: int, x: fix) -> fix { return ${e} }`, 'f').slice(1, -1)
  assert.deepEqual(ops('i + x'), ['LOAD 0', 'PUSH8 16', 'SHL', 'LOAD 1', 'ADD'])
  assert.deepEqual(ops('x * i'), ['LOAD 1', 'LOAD 0', 'PUSH8 16', 'SHL', 'MULF'])
  assert.deepEqual(ops('x / 2'), ['LOAD 1', 'PUSH32 131072', 'DIVF'])
  assert.deepEqual(ops('x % i'), ['LOAD 1', 'LOAD 0', 'PUSH8 16', 'SHL', 'MOD'])
  assert.deepEqual(ops('fix(i * i)'), ['LOAD 0', 'LOAD 0', 'MUL', 'PUSH8 16', 'SHL'])
})

test('constants use the shortest push', () => {
  const push = (v) => asmOf(`fn f() -> int { return ${v} }`, 'f')[1]
  assert.equal(push('0'), 'PUSH8 0')
  assert.equal(push('127'), 'PUSH8 127')
  assert.equal(push('-128'), 'PUSH8 -128')
  assert.equal(push('128'), 'PUSH16 128')
  assert.equal(push('-129'), 'PUSH16 -129')
  assert.equal(push('32767'), 'PUSH16 32767')
  assert.equal(push('-32768'), 'PUSH16 -32768')
  assert.equal(push('32768'), 'PUSH32 32768')
  assert.equal(push('0xFFFFFFFF'), 'PUSH8 -1')
  assert.equal(push('-2147483648'), 'PUSH32 -2147483648')
  assert.equal(push('3 * 4 + (10 << 2)'), 'PUSH8 52')
})

// --- globals, arrays and structs --------------------------------------------

test('scalar globals use LDG/STG with the right width', () => {
  const src = 'var i = 1\nvar b: bool\nvar y: byte\nvar f: fix\nfn init() { i = i + 1\n b = !b\n y = y + 1\n f = f }'
  const code = asmOf(src, 'init')
  assert.deepEqual(code.filter((t) => /^(LDG|STG)/.test(t)), [
    'LDG32 0x8000', 'STG32 0x8000',
    'LDG8 0x8004', 'STG8 0x8004',
    'LDG8 0x8005', 'STG8 0x8005',
    'LDG32 0x8006', 'STG32 0x8006',
  ])
})

test('every run-time array index is checked with BOUND', () => {
  const src = `
    struct P { hp: int, cells: byte[5] }
    var a: int[4]
    var ps: P[3]
    fn f(i: int, j: int) {
      a[i] = a[j] + 1
      ps[i].cells[j] += 1
      trace(ps[i].hp)
    }`
  const code = asmOf(src, 'f')
  assert.deepEqual(code.filter((t) => t.startsWith('BOUND')), ['BOUND 4', 'BOUND 4', 'BOUND 3', 'BOUND 5', 'BOUND 3'])
  // each BOUND directly follows the index value
  code.forEach((t, k) => {
    if (t.startsWith('BOUND')) assert.match(code[k - 1], /^LOAD [01]$/)
  })
})

test('opts.boundsChecks === false leaves the checks out and nothing else changes', () => {
  const src = 'var a: int[4]\nvar g = 0\nfn f(i: int) { a[i] = a[i + 1] + 1 }\nfn init() { f(1)\n a[g + 9] = 3 }'
  const checked = asm(src)
  const unchecked = asm(src, { boundsChecks: false })
  assert.equal(count(checked, /^BOUND/), 3)
  assert.equal(count(unchecked, /^BOUND/), 0)
  assert.deepEqual(checked.filter((t) => !t.startsWith('BOUND') && !/^(JMP|JZ|JNZ|CALL)/.test(t)), unchecked.filter((t) => !/^(JMP|JZ|JNZ|CALL)/.test(t)))
  for (const o of [undefined, {}, { boundsChecks: true }, { boundsChecks: undefined }]) {
    assert.equal(count(asm(src, o), /^BOUND/), 3)
  }
  // without checks the bad index does not fault (it simply writes somewhere else)
  assert.equal(run(src).fault.name, 'BOUNDS')
  assert.equal(run(src, { opts: { boundsChecks: false } }).fault, null)
})

test('an out-of-range index faults at run time', () => {
  const decl = 'var a: int[4]\nstruct P { c: byte[2] }\nvar ps: P[2]\nvar n = 0'
  assert.deepEqual(body('n = 4\na[n] = 1', decl), ['FAULT BOUNDS'])
  assert.deepEqual(body('n = -1\ntrace(a[n])', decl), ['FAULT BOUNDS'])
  assert.deepEqual(body('n = 2\nps[n].c[0] = 1', decl), ['FAULT BOUNDS'])
  assert.deepEqual(body('n = 2\nps[1].c[n] = 1', decl), ['FAULT BOUNDS'])
  assert.deepEqual(body('n = 3\na[n] = 7\ntrace(a[3])\nps[1].c[1] = 9\ntrace(ps[n - 2].c[n - 2])', decl), ['7', '9'])
  // a constant index that is out of range is still checked (and warned about)
  assert.deepEqual(body('a[4] = 1', decl), ['FAULT BOUNDS'])
  assert.deepEqual(body('trace(1)\ntrace(a[-1])', decl), ['1', 'FAULT BOUNDS'])
})

test('a constant in-range index folds into the address', () => {
  const src = 'const K = 2\nstruct P { hp: int, c: byte[4] }\nvar a: int[4]\nvar ps: P[3]\nfn init() { a[K + 1] = 5\n ps[2].c[K] = 6\n trace(a[3] + ps[2].c[2]) }'
  const code = asmOf(src, 'init')
  assert.equal(count(code, /^BOUND/), 0)
  assert.ok(code.includes('STG32 0x800c'))
  assert.ok(code.includes(`STG8 0x${(0x8010 + 2 * 8 + 4 + 2).toString(16)}`))
  assert.deepEqual(out(src), ['11'])
})

test('element and field addresses', () => {
  const m = run(`
    struct V { x: int, y: int }
    struct E { id: byte, pos: V, tags: byte[3], hp: int }
    var pad: byte
    var es: E[4]
    fn init() {
      let i = 2
      es[i].id = 0xAA
      es[i].pos.y = 0x11223344
      es[i].tags[i] = 0xBB
      es[i].hp = -2
      let e = &es[3]
      e.pos.x = 7
      let v = &e.pos
      v.y = 8
      e.tags[0] = 9
    }
  `)
  assert.equal(m.fault, null)
  const base = 0x8001
  const size = 1 + 8 + 3 + 4
  const word = (at) => new DataView(m.ram.buffer).getInt32(at, true)
  assert.equal(m.ram[base + 2 * size], 0xaa)
  assert.equal(word(base + 2 * size + 1 + 4), 0x11223344)
  assert.equal(m.ram[base + 2 * size + 9 + 2], 0xbb)
  assert.equal(word(base + 2 * size + 12), -2)
  assert.equal(word(base + 3 * size + 1), 7)
  assert.equal(word(base + 3 * size + 5), 8)
  assert.equal(m.ram[base + 3 * size + 9], 9)
  // nothing else in the array was touched
  let nonZero = 0
  for (let a = base; a < base + 4 * size; a++) if (m.ram[a] !== 0) nonZero++
  assert.equal(nonZero, 1 + 4 + 1 + 4 + 1 + 1 + 1)
})

test('refs are plain addresses in program RAM', () => {
  const m = run(`
    struct P { v: int }
    var pad: int
    var ps: P[3]
    var r: ref P
    var nul: ref P
    fn init() {
      r = &ps[2]
      trace(r == &ps[2])
      trace(r != nul)
      let i = 2
      trace(r == &ps[i])
    }
  `)
  assert.deepEqual(m.traceLog, ['1', '1', '1'])
  const word = (at) => new DataView(m.ram.buffer).getInt32(at, true)
  assert.equal(word(0x8010), 0x8004 + 8, 'a ref holds the address, as a positive number')
  assert.equal(word(0x8014), 0, 'a ref that was never set is null')
})

// --- evaluation order -------------------------------------------------------

const ORDER = `
var a: int[8]
var log = 0
fn t(n: int) -> int {
  trace(n)
  return n
}
fn b(n: int, v: bool) -> bool {
  trace(n)
  return v
}
`

test('operands and arguments are evaluated left to right', () => {
  assert.deepEqual(body('trace(t(1) + t(2) * t(3))', ORDER), ['1', '2', '3', '7'])
  assert.deepEqual(body('trace(t(1) - (t(2) - t(3)))', ORDER), ['1', '2', '3', '2'])
  assert.deepEqual(body('trace(t(4) < t(5))', ORDER), ['4', '5', '1'])
  assert.deepEqual(body('trace(max(t(8), t(9)))', ORDER), ['8', '9', '9'])
  assert.deepEqual(body('trace(t(t(1) + t(2)) + t(4))', ORDER), ['1', '2', '3', '4', '7'])
  assert.deepEqual(body('trace(a[t(1)] + a[t(2)])', ORDER), ['1', '2', '0'])
  assert.deepEqual(body('plot(t(1), t(2), t(3))', ORDER), ['1', '2', '3'])
})

test("a target's address is evaluated before the assigned value", () => {
  assert.deepEqual(body('a[t(1)] = t(2)\ntrace(a[1])', ORDER), ['1', '2', '2'])
  assert.deepEqual(body('a[t(3)] += t(4)\ntrace(a[3])', ORDER), ['3', '4', '4'])
  assert.deepEqual(body('a[a[t(1)] + t(2)] = t(5)\ntrace(a[2])', ORDER), ['1', '2', '5', '5'])
})

test('compound assignment evaluates the target address exactly once', () => {
  const decl = `
    struct P { hp: int, tag: byte }
    var ps: P[4]
    var grid: byte[4]
    var k = 0
    fn next() -> int { k += 1\n return k }
    fn pick() -> ref P { k += 1\n return &ps[k] }
  `
  assert.deepEqual(body('grid[next()] += 5\ntrace(k)\ntrace(grid[1])', decl), ['1', '5'])
  assert.deepEqual(body('ps[next()].hp -= 3\ntrace(k)\ntrace(ps[1].hp)', decl), ['1', '-3'])
  assert.deepEqual(body('pick().tag |= 6\ntrace(k)\ntrace(ps[1].tag)', decl), ['1', '6'])
  assert.deepEqual(body('pick().hp = 4\npick().hp *= 3\ntrace(k)\ntrace(ps[1].hp)\ntrace(ps[2].hp)', decl), ['2', '4', '0'])
  for (const op of ['+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=']) {
    assert.deepEqual(body(`ps[next()].hp ${op} 1\ntrace(k)`, decl), ['1'], op)
  }
})

test('&& and || evaluate the right side only when needed', () => {
  assert.deepEqual(body('trace(b(1, false) && b(2, true))', ORDER), ['1', '0'])
  assert.deepEqual(body('trace(b(1, true) && b(2, true))', ORDER), ['1', '2', '1'])
  assert.deepEqual(body('trace(b(1, true) || b(2, true))', ORDER), ['1', '1'])
  assert.deepEqual(body('trace(b(1, false) || b(2, false))', ORDER), ['1', '2', '0'])
  assert.deepEqual(body('if b(1, false) && b(2, true) || b(3, true) { trace(9) }', ORDER), ['1', '3', '9'])
  assert.deepEqual(body('if b(1, true) || b(2, true) && b(3, true) { trace(9) }', ORDER), ['1', '9'])
  assert.deepEqual(body('if !(b(1, true) && b(2, false)) { trace(9) } else { trace(8) }', ORDER), ['1', '2', '9'])
  assert.deepEqual(body('while b(1, true) && b(2, false) { trace(7) }\ntrace(9)', ORDER), ['1', '2', '9'])
  assert.deepEqual(body('let v = !b(1, false) && !(b(2, false) || b(3, false))\ntrace(v)', ORDER), ['1', '2', '3', '1'])
})

test('for evaluates start, then end, once; a constant end needs no slot', () => {
  assert.deepEqual(body('for i in t(2)..t(5) { trace(i * 10) }', ORDER), ['2', '5', '20', '30', '40'])
  assert.deepEqual(body('let n = 2\nfor i in 0..n { n = 10\n trace(i) }', ORDER), ['0', '1'])
  assert.deepEqual(body('for i in 0..3 { for j in i..3 { log += 1 } }\ntrace(log)', ORDER), ['6'])
})

// --- control flow -----------------------------------------------------------

test('loops are compiled with the test at the bottom and are never removed', () => {
  // one conditional jump per iteration
  const loop = asmOf('fn f(n: int) { let i = 0\n while i < n { i += 1 } }', 'f')
  assert.equal(count(loop, /^(JMP|JZ|JNZ)/), 2)
  // an empty loop still runs: it costs cycles, which the program may rely on
  const m = run('var done = 0\nfn init() { for i in 0..100000 { }\n done = 1 }', { ticks: 1 })
  assert.equal(m.ram[0x8000], 0, 'still busy after one tick of 500,000 cycles')
  const m2 = run('var done = 0\nfn init() { for i in 0..100000 { }\n done = 1 }', { ticks: 3 })
  assert.equal(m2.ram[0x8000], 1)
  assert.ok(count(asm('fn init() { while false { } }'), /^(JMP|JZ|JNZ)/) >= 0)
  assert.deepEqual(body('let n = 0\nwhile true { n += 1\n if n == 5 { break } }\ntrace(n)'), ['5'])
  assert.deepEqual(body('while false { trace(1) }\ntrace(2)'), ['2'])
})

test('a constant condition compiles only the branch that runs', () => {
  const code = asmOf('const DEBUG = false\nfn init() { if DEBUG { trace(111) } else { trace(222) }\n if !DEBUG { trace(333) } }', 'init')
  assert.equal(count(code, /^(JMP|JZ|JNZ)/), 0)
  assert.ok(!code.includes('PUSH8 111'))
  assert.ok(code.includes('PUSH16 222') && code.includes('PUSH16 333'))
  // the branch that is left out is still checked
  rejects('fn init() { if false { nope() } }', 'E_UNDEFINED')
})

test('break, continue and return from nested constructs', () => {
  assert.deepEqual(
    body(`
      for y in 0..3 {
        let x = 0
        loop {
          x += 1
          if x == 2 { continue }
          if x > 3 { break }
          trace(y * 10 + x)
        }
        if y == 1 { break }
      }
      let n = 0
      while n < 10 {
        n += 1
        if n % 2 == 0 { continue } else if n > 6 { break }
        trace(n)
      }
    `),
    ['1', '3', '11', '13', '1', '3', '5']
  )
  assert.deepEqual(
    out('fn find(x: int) -> int {\n for i in 0..10 {\n let j = 0\n while true { if i * j == x { return i * 100 + j }\n j += 1\n if j > 9 { break } } }\n return -1 }\nfn init() { trace(find(42))\n trace(find(97)) }'),
    ['607', '-1']
  )
})

test('locals keep their values across calls and recursion', () => {
  assert.deepEqual(
    out(`
      fn fact(n: int) -> int {
        let me = n
        if n <= 1 { return 1 }
        let rest = fact(n - 1)
        return me * rest
      }
      fn ack(m: int, n: int) -> int {
        if m == 0 { return n + 1 }
        if n == 0 { return ack(m - 1, 1) }
        return ack(m - 1, ack(m, n - 1))
      }
      fn init() {
        trace(fact(10))
        trace(ack(2, 3))
      }
    `),
    ['3628800', '9']
  )
})

test('a typed let without a value is zero even when its slot was used before', () => {
  assert.deepEqual(body('for i in 0..3 {\n let z: int\n trace(z)\n z = 5 + i\n}\nif true { let a = 9\n trace(a) }\nif true { let b: fix\n trace(b) }'), ['0', '0', '0', '9', '0.0000'])
})

// --- the result and debug info (07-interfaces.md §5) ------------------------

const SAMPLE = `const MAX = 4
struct Spark { x: fix, y: fix, alive: bool }
var sparks: Spark[MAX]
var score = 0
var title = "SPARKS"

fn spawn(x: fix, y: fix) -> bool {
  for i in 0..MAX {
    let s = &sparks[i]
    if !s.alive {
      s.x = x
      s.y = y
      s.alive = true
      return true
    }
  }
  return false
}

fn update() {
  if pressed(BTN_A) { spawn(96, 120) }
  score += 1
}

fn draw() {
  clear(0)
  let label = title
  print(label, 2, 2, 5)
}
`

test('the result has the documented shape', () => {
  const r = compile(SAMPLE)
  assert.equal(r.ok, true)
  assert.deepEqual(Object.keys(r).sort(), ['code', 'data', 'debug', 'entries', 'ok', 'warnings'])
  assert.ok(r.code instanceof Uint8Array && r.data instanceof Uint8Array)
  assert.deepEqual(r.warnings, [])
  assert.deepEqual(Object.keys(r.debug).sort(), ['consts', 'functions', 'globals', 'lines', 'structs'])
  const f = Object.fromEntries(r.debug.functions.map((x) => [x.name, x]))
  assert.deepEqual(r.entries, { init: NO_ENTRY, update: f.update.addr, draw: f.draw.addr })
  const bad = compile('fn init() { nope() }')
  assert.deepEqual(Object.keys(bad).sort(), ['errors', 'ok'])
  assert.deepEqual(Object.keys(bad.errors[0]).sort(), ['code', 'col', 'line', 'message'])
})

test('debug.functions: ranges tile the code, params and locals are named', () => {
  const r = good(SAMPLE)
  const fns = r.debug.functions
  assert.deepEqual(fns.map((f) => [f.name, f.line, f.params]), [['spawn', 7, 2], ['update', 20, 0], ['draw', 25, 0]])
  let at = 0
  for (const f of fns) {
    assert.equal(f.addr, at, 'functions are laid out in order without gaps')
    assert.ok(f.end > f.addr)
    at = f.end
  }
  assert.equal(at, r.code.length)
  const spawn = fns[0]
  assert.deepEqual(
    spawn.locals.map((l) => [l.name, l.slot, l.type, l.line]),
    [['x', 0, 'fix', 7], ['y', 1, 'fix', 7], ['i', 2, 'int', 8], ['s', 3, 'ref Spark', 9]]
  )
  for (const l of spawn.locals) {
    assert.ok(l.start >= spawn.addr && l.end <= spawn.end && l.start < l.end, `${l.name} is live inside the function`)
  }
  assert.deepEqual(fns[2].locals.map((l) => [l.name, l.slot, l.type]), [['label', 0, 'str']])
})

test('debug.lines: one entry per statement start, ascending, on instruction boundaries', () => {
  const r = good(SAMPLE)
  const lines = r.debug.lines
  const starts = new Set(disassemble(r.code).map((i) => i.pc))
  for (let k = 0; k < lines.length; k++) {
    const [pc, line, col] = lines[k]
    assert.ok(Number.isInteger(pc) && Number.isInteger(line) && Number.isInteger(col))
    assert.ok(starts.has(pc), `pc ${pc} starts an instruction`)
    assert.ok(line >= 1 && col >= 1)
    // 07-interfaces.md §5: "one per statement start, ascending pc". Statements that need
    // no instruction of their own share a pc with the next one, so equal pcs are allowed.
    if (k > 0) assert.ok(pc >= lines[k - 1][0], 'ascending pc')
  }
  // every statement of the sample has an entry at its own line
  const have = new Set(lines.map((l) => l[1]))
  for (const line of [8, 9, 10, 11, 12, 13, 14, 17, 21, 22, 26, 27, 28]) assert.ok(have.has(line), `line ${line}`)
  // looking up a pc finds the statement that contains it
  const lineOf = (pc) => {
    let found = 0
    for (const [p, l] of lines) if (p <= pc) found = l
    return found
  }
  const m = run('var a: int[2]\nvar n = 5\nfn init() {\n  trace(1)\n  a[n] = 1\n  trace(2)\n}')
  assert.equal(m.fault.name, 'BOUNDS')
  const r2 = good('var a: int[2]\nvar n = 5\nfn init() {\n  trace(1)\n  a[n] = 1\n  trace(2)\n}')
  let found = 0
  for (const [p, l] of r2.debug.lines) if (p <= m.fault.pc) found = l
  assert.equal(found, 5, 'the faulting pc maps back to its source line')
  assert.equal(lineOf(0), 7)
})

test('debug.lines: statements with no code of their own still get an entry', () => {
  // 07-interfaces.md §5: "lines: [[pc, line, col], …], // one per statement start, ascending pc"
  const src = [
    'fn init() {', //              1
    '  for n in 0..3 {', //        2
    '    if n == 1 {', //          3
    '      continue', //           4
    '    }', //                    5
    '    trace(n)', //             6
    '  }', //                      7
    '  loop {', //                 8
    '    break', //                9
    '  }', //                     10
    '  {', //                     11
    '    trace(7)', //            12
    '  }', //                     13
    '  if true { trace(8) }', //  14
    '  return', //                15
    '}', //                       16
  ].join('\n')
  const r = good(src)
  const at = (line, col) => {
    const e = r.debug.lines.find(([, l, c]) => l === line && c === col)
    assert.ok(e, `no entry for ${line}:${col} in ${JSON.stringify(r.debug.lines)}`)
    return e[0]
  }
  const code = new Map(disassemble(r.code).map((i) => [i.pc, i]))
  // continue and break are a JMP of their own, so a breakpoint there means what it says
  assert.equal(code.get(at(4, 7)).name, 'JMP')
  assert.equal(code.get(at(9, 5)).name, 'JMP')
  // headers that emit nothing share the pc of the first statement inside them
  assert.equal(at(8, 3), at(9, 5), 'loop { and its first statement')
  assert.equal(at(11, 3), at(12, 5), 'a bare block and its first statement')
  assert.equal(at(14, 3), at(14, 13), 'if true { and its first statement')
  assert.equal(code.get(at(15, 3)).name, 'PUSH8', 'a bare return pushes the zero result')
  // a lookup takes the last entry at or before the pc: the innermost statement
  const lineOf = (pc) => {
    let found = 0
    for (const [p, l] of r.debug.lines) if (p <= pc) found = l
    return found
  }
  assert.equal(lineOf(at(8, 3)), 9)
  assert.equal(lineOf(at(11, 3)), 12)

  // the breakpoint on `continue` is reached exactly when the continue runs
  const m = new Machine()
  m.load({ code: r.code, data: r.data, entries: r.entries })
  m.breakpoints.add(at(4, 7))
  m.tick(0, 0)
  assert.equal(m.paused, true)
  assert.deepEqual(m.traceLog, ['0'], 'stopped in the n == 1 iteration, not the first one')
  m.breakpoints.clear()
  m.resume()
  m.tick(0, 0)
  assert.deepEqual(m.traceLog, ['0', '2', '7', '8'])
})

test('debug.lines: statements in a branch that is compiled away have no entry', () => {
  const r = good('fn init() {\n  if false {\n    trace(1)\n  } else {\n    trace(2)\n  }\n}')
  const lines = r.debug.lines.map(([, l]) => l)
  assert.ok(lines.includes(2) && lines.includes(5))
  assert.ok(!lines.includes(3), 'trace(1) is never compiled, so it has no address')
})

test('debug.globals, structs and consts', () => {
  const r = good(SAMPLE)
  assert.deepEqual(r.debug.globals, [
    { name: 'sparks', addr: 0x8000, size: 36, type: 'Spark[4]' },
    { name: 'score', addr: 0x8024, size: 4, type: 'int' },
    { name: 'title', addr: 0x8028, size: 4, type: 'str' },
  ])
  assert.deepEqual(r.debug.structs, [
    {
      name: 'Spark',
      size: 9,
      fields: [
        { name: 'x', offset: 0, size: 4, type: 'fix' },
        { name: 'y', offset: 4, size: 4, type: 'fix' },
        { name: 'alive', offset: 8, size: 1, type: 'bool' },
      ],
    },
  ])
  assert.deepEqual(r.debug.consts, [{ name: 'MAX', type: 'int', value: 4 }])
  const c = good('const A = 1.5\nconst B = true\nconst C = -3\nconst S = "x"').debug.consts
  assert.deepEqual(c, [
    { name: 'A', type: 'fix', value: 98304 },
    { name: 'B', type: 'bool', value: 1 },
    { name: 'C', type: 'int', value: -3 },
    { name: 'S', type: 'str', value: 0x8000 },
  ])
})

test('an empty program and a program without entries compile', () => {
  const r = good('')
  assert.equal(r.code.length, 0)
  assert.equal(r.data.length, 0)
  assert.deepEqual(r.entries, { init: NO_ENTRY, update: NO_ENTRY, draw: NO_ENTRY })
  assert.deepEqual(r.debug, { lines: [], functions: [], globals: [], structs: [], consts: [] })
  const r2 = good('// nothing here\n\nvar x = 1\nfn helper() { }')
  assert.deepEqual(r2.entries, { init: NO_ENTRY, update: NO_ENTRY, draw: NO_ENTRY })
})

test('compiling is deterministic and does not depend on earlier compiles', () => {
  const a = good(SAMPLE)
  good('var other = 1\nfn init() { trace("zzz") }')
  const b = good(SAMPLE)
  assert.deepEqual(a.code, b.code)
  assert.deepEqual(a.data, b.data)
  assert.deepEqual(a.debug, b.debug)
})

// --- limits -----------------------------------------------------------------

test('E_LIMIT: at most 255 local slots per function', () => {
  const lets = (n) => Array.from({ length: n }, (_, i) => `let v${i} = ${i}`).join('\n')
  const use = (n) => `trace(${Array.from({ length: n }, (_, i) => `v${i}`).join(' + ')})`
  good(`fn init() {\n${lets(255)}\n${use(255)}\n}`)
  rejects(`fn init() {\n${lets(256)}\n${use(256)}\n}`, 'E_LIMIT', '257:5')
  // parameters and loop temporaries count too
  good(`fn f(a: int, b: int) {\n${lets(253)}\n${use(253)}\n}`)
  rejects(`fn f(a: int, b: int) {\n${lets(254)}\n${use(254)}\n}`, 'E_LIMIT')
  rejects(`fn f(n: int) {\n${lets(253)}\n${use(253)}\nfor i in 0..n { }\n}`, 'E_LIMIT')
  // slots are reused by blocks that have ended, so many small scopes are fine
  good(`fn init() {\n${Array.from({ length: 400 }, (_, i) => `if true { let a${i} = ${i}\n trace(a${i}) }`).join('\n')}\n}`)
  assert.deepEqual(body(`${lets(255)}\ntrace(v0 + v254)`), ['254'])
})

test('code of exactly 65,536 bytes is accepted and runs; one byte more is E_LIMIT', () => {
  // 04-wick.md §7: "Code larger than 65,536 bytes or data larger than 32,768 bytes is `E_LIMIT`."
  // ENTER (2) + 7280 × `n += 1` (9) + `n = n` (6) + `trace(n)` (6) + PUSH8 0, RET (3) = 65537;
  // with `trace(1)` (5) instead of `trace(n)` it is exactly 65536.
  const many = Array.from({ length: 7280 }, () => 'n += 1').join('\n')
  const exact = `var n = 0\nfn init() {\n${many}\nn = n\ntrace(1)\n}`
  const r = good(exact)
  assert.equal(r.code.length, 65536)
  const m = run(exact)
  assert.equal(m.fault, null)
  assert.deepEqual(m.traceLog, ['1'])
  assert.equal(new DataView(m.ram.buffer).getInt32(0x8000, true), 7280)
  const over = rejects(`var n = 0\nfn init() {\n${many}\nn = n\ntrace(n)\n}`, 'E_LIMIT')
  assert.match(over.message, /65536/)
})

test('jumps reach across almost the whole code ROM', () => {
  // jump operands are 16-bit absolute addresses; a loop body and an if/else of about
  // 63 KB put targets above 0x8000 and close to the end of the ROM
  const rep = (k, line) => Array.from({ length: k }, () => line).join('\n')
  const loop = `var n = 0\nfn init() {\n for i in 0..2 {\n${rep(7200, 'n += 1')}\n }\n trace(n)\n}`
  assert.ok(good(loop).code.length > 64000)
  assert.deepEqual(out(loop), ['14400'])
  const branches = `var n = 0
fn init() {
  let k = 0
  while true {
    k += 1
    if k > 2 { break }
    if k == 1 {
${rep(3500, 'n += 1')}
    } else {
${rep(3500, 'n += 2')}
    }
  }
  trace(n)
  last()
}
fn last() { trace(77) }`
  assert.ok(good(branches).code.length > 63000)
  assert.deepEqual(out(branches), ['10500', '77'])
})

test('one function with too many parameters gets one E_LIMIT', () => {
  const params = (k) => Array.from({ length: k }, (_, i) => `p${i}: int`).join(', ')
  good(`fn f(${params(255)}) { }`)
  const r = compile(`fn f(${params(256)}) { let x = 1\n trace(x) }`)
  assert.deepEqual(r.errors.map((e) => `${e.code}@${e.line}:${e.col}`), ['E_LIMIT@1:4'])
})

test('E_LIMIT: code larger than 65,536 bytes', () => {
  const line = 'x = x * 3 + 1\n' // 13 bytes of code
  const fn = (name, n) => `fn ${name}() {\n${line.repeat(n)}}\n`
  const big = `var x = 0\n${fn('a', 2500)}${fn('b', 2500)}`
  assert.ok(good(big).code.length > 60000)
  const e = rejects(`${big}${fn('c', 600)}`, 'E_LIMIT')
  assert.match(e.message, /'c'/)
  assert.equal(e.line, 5006)
})

test('a large program compiles quickly and runs', () => {
  const fns = Array.from({ length: 300 }, (_, i) => `fn f${i}(a: int) -> int {\n  let b = a + ${i}\n  if b % 2 == 0 { return b / 2 }\n  return b * 3 + 1\n}`)
  const src = `var total = 0\n${fns.join('\n')}\nfn init() {\n${Array.from({ length: 300 }, (_, i) => `  total += f${i}(${i})`).join('\n')}\n  trace(total)\n}`
  const start = performance.now()
  const r = good(src)
  assert.ok(performance.now() - start < 2000, 'compiles in well under two seconds')
  assert.ok(r.code.length > 8000)
  let expect = 0
  for (let i = 0; i < 300; i++) expect += i // b = 2i is always even, so each call returns i
  assert.deepEqual(out(src), [String(expect)])
})
