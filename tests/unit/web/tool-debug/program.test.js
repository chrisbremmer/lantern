import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildCart } from '../../../../src/cart/build.js'
import { Program, sourceOfRom, explainFault } from '../../../../web/tools/debug/program.js'
import { stackFrames, stackCells } from '../../../../web/tools/debug/frames.js'
import { programOf, stopAtLine } from './support.js'

const CODE = `var score = 0
var names: str[2] = ["Ann", "Bo"]

fn add(a: int, b: int) -> int {
  let c = a + b
  return c
}

fn twice(n: int) -> int {
  let r = add(n, n)
  return r
}

fn update() {
  for i in 0..3 { score += add(i, 1) }
  score = twice(score)
  let k = 0
  while k < 2 {
    k += 1
  }
}

fn draw() {
  clear(0)
  print(names[score % 2], 0, 0, 5)
}`

test('every pc maps to its function and source line', () => {
  const p = programOf(CODE)
  assert.deepEqual(p.functions.map((f) => [f.name, f.line, f.lastLine]), [['add', 4, 6], ['twice', 9, 11], ['update', 14, 21], ['draw', 23, 26]])
  for (const ins of p.instrs) {
    const fn = p.functionAt(ins.pc)
    assert.ok(fn, `pc ${ins.pc} is in a function`)
    const at = p.lineAt(ins.pc)
    assert.ok(at && at.line >= fn.line && at.line <= fn.lastLine, `pc ${ins.pc} (${ins.text}) maps to a line of ${fn.name}: ${at?.line}`)
  }
  assert.equal(p.functionAt(p.code.length), null)
  assert.equal(p.describe(p.byName.get('twice').addr), 'twice, line 9')
  assert.equal(p.source, CODE, 'the source is the code section of the ROM')
  assert.equal(p.sourceLines[14], '  for i in 0..3 { score += add(i, 1) }')
})

test('source-line breakpoints stop where execution arrives at the line', () => {
  const p = programOf(CODE)
  assert.deepEqual(p.breakpointPcs(5).length, 1)
  assert.equal(p.breakpointPcs(15).length, 1, 'a one-line loop stops once, not at each statement of each turn')
  assert.equal(p.breakpointPcs(18).length, 2, 'a while loop stops at its entry and at each test (compiled at the bottom)')
  assert.deepEqual(p.breakpointPcs(3), [], 'a blank line has no code')
  assert.equal(p.breakableLine(3), 4, 'between functions a breakpoint moves to the next function')
  assert.equal(p.breakableLine(7), 9, 'a closing brace after a return has no code of its own')
  assert.equal(p.breakableLine(27), null, 'after the last function there is nothing')
  assert.equal(p.breakableLine(17), 17)
  assert.equal(p.breakableLine(20), 21, 'a closing brace of a loop moves to the next line with code')
  assert.ok(p.lineHasCode(21), 'the closing brace of a function has its implicit return')

  // On a real machine, a breakpoint on a line stops there with the line's pc.
  const { program, machine } = stopAtLine(CODE, 19, { hits: 2 })
  assert.equal(program.lineAt(machine.cpu.pc).line, 19)
})

test('the disassembly rows carry functions, source lines and notes', () => {
  const p = programOf(CODE)
  const fnRows = p.rows.filter((r) => r.kind === 'fn').map((r) => r.fn.name)
  assert.deepEqual(fnRows, ['add', 'twice', 'update', 'draw'])
  assert.equal(p.rows.filter((r) => r.kind === 'instr').length, p.instrs.length)
  for (let i = 0; i < p.instrs.length; i++) assert.equal(p.rows[p.rowOfInstr[i]].pc, p.instrs[i].pc)
  // The first rows of a function: its name, then its header line, then the ENTER.
  const at = p.rows.findIndex((r) => r.kind === 'fn' && r.fn.name === 'update')
  assert.deepEqual(p.rows.slice(at, at + 3).map((r) => r.kind), ['fn', 'line', 'instr'])
  assert.equal(p.rows[at + 1].line, 14)

  const notes = p.instrs.map((ins) => [ins.name, p.annotate(ins)])
  assert.ok(notes.some(([n, a]) => n === 'CALL' && a === 'add()'), 'calls name the function')
  assert.ok(notes.some(([n, a]) => n.startsWith('LDG') && a === 'score'), 'global loads name the global')
  assert.ok(notes.some(([n, a]) => n === 'LOAD' && a === 'a'), 'LOAD names the local')
  assert.ok(notes.some(([n, a]) => n === 'STORE' && a === 'k'), 'STORE names the local')
  assert.ok(notes.some(([n, a]) => (n === 'JZ' || n === 'JNZ' || n === 'JMP') && /^→ line \d+$/.test(a)), 'jumps say where they go')
  assert.ok(notes.some(([n, a]) => n === 'BOUND' && a === '0 … 1'), 'bounds checks give the range')
})

test('string literals are named in the disassembly', () => {
  const p = programOf(`var t = 0
fn draw() { print("HELLO", 0, 0, 5) }`)
  const push = p.instrs.find((ins) => ins.name === 'PUSH32' && p.annotate(ins).startsWith('"'))
  assert.ok(push, 'the address of "HELLO" is annotated')
  assert.equal(p.annotate(push), '"HELLO"')
})

test('stack frames name locals in every frame of a real call stack', () => {
  const { program, machine } = stopAtLine(CODE, 5, { hits: 4 }) // add() called from twice() called from update()
  const frames = stackFrames(program, machine.cpu, machine.callStack())
  assert.deepEqual(frames.map((f) => [f.fn.name, f.line]), [['add', 5], ['twice', 10], ['update', 16]])
  assert.deepEqual(frames[0].locals.map((l) => [l.name, l.value, l.param]), [['a', 6, true], ['b', 6, true]])
  assert.deepEqual(frames[1].locals.map((l) => [l.name, l.value]), [['n', 6]], 'r is not live yet while twice waits on add')
  assert.deepEqual(frames[2].locals.map((l) => l.name), [], 'i is out of scope after the loop and k is not declared yet')
  assert.equal(frames[0].depth, 2)
  assert.equal(frames[2].depth, 0)

  const cells = stackCells(frames, machine.cpu)
  assert.equal(cells.length, machine.cpu.sp)
  assert.deepEqual(cells.filter((c) => c.name).map((c) => c.name), ['n', 'a', 'b'])
  assert.ok(cells.find((c) => c.name === 'a').frameStart)
})

test('a frame inside a loop shows the loop variable', () => {
  const { program, machine } = stopAtLine(CODE, 5, { hits: 2 })
  const frames = stackFrames(program, machine.cpu, machine.callStack())
  assert.deepEqual(frames.map((f) => f.fn.name), ['add', 'update'])
  assert.deepEqual(frames[1].locals.map((l) => [l.name, l.value]), [['i', 1]])
  assert.deepEqual(frames[0].locals.map((l) => [l.name, l.value]), [['a', 1], ['b', 1]])
})

test('a library game indexes without surprises', () => {
  const text = readFileSync(new URL('../../../../games/hello-lantern.lantern', import.meta.url), 'utf8')
  const built = buildCart(text)
  assert.ok(built.ok)
  const p = new Program(built.rom)
  assert.equal(sourceOfRom(built.rom), built.cart.code)
  assert.deepEqual(p.functions.map((f) => f.name), ['init', 'update', 'draw'])
  assert.ok(p.rows.length > p.instrs.length)
  assert.deepEqual(p.entryPcs(), [p.byName.get('init').addr, p.byName.get('update').addr, p.byName.get('draw').addr])
})

test('faults are explained in plain words', () => {
  for (const name of ['DIV_ZERO', 'BOUNDS', 'STACK_OVERFLOW', 'STACK_UNDERFLOW', 'CALL_OVERFLOW', 'BAD_OPCODE', 'BAD_PC', 'BAD_SYSCALL', 'INTERNAL']) {
    assert.ok(explainFault({ name }).length > 20, name)
  }
})
