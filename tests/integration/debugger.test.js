// The debugger's path through four modules: a line of a cart file → the compiler's
// debug info → a code address → Machine.breakpoints / step() / callStack() → back to a
// function name and line. The studio's Debug tool and the fault report both rely on it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Machine } from '../../src/machine/machine.js'
import { buildCart } from '../../src/cart/build.js'
import { runCart } from '../../src/host/headless.js'
import { locate } from '../../src/host/report.js'
import { REG } from '../../src/spec/memory.js'
import { HELLO_TEXT, buildHello, assertFrame, firstDifference } from './kit.js'

const CART = `lantern cart v1
title: Debug me
author: tests
desc: three levels of calls

== code ==
var depth = 0
var total = 0

fn leaf(n: int) -> int {
  depth = 3
  return n * 2
}

fn middle(n: int) -> int {
  depth = 2
  let r = leaf(n + 1)
  return r + 1
}

fn update() {
  depth = 1
  total += middle(total)
  depth = 0
}

fn draw() {
  clear(2)
  print(total, 4, 4, 6)
}
`

/** Code addresses of the statements that start on a line of the cart file. */
function addressesOfLine(built, fileLine) {
  const codeLine = fileLine - built.codeStartLine + 1
  return built.rom.debug.lines.filter(([, line]) => line === codeLine).map(([pc]) => pc)
}

const fileLineOf = (text, fragment) => text.split('\n').findIndex((l) => l.includes(fragment)) + 1

test('debugger: a breakpoint on a cart line stops there with the call stack of the source', () => {
  const built = buildCart(CART)
  assert.equal(built.ok, true, JSON.stringify(built.errors))
  const line = fileLineOf(CART, 'return n * 2')
  const [pc] = addressesOfLine(built, line)
  assert.equal(typeof pc, 'number', `line ${line} has a code address`)

  const m = new Machine()
  m.load(built.rom)
  m.breakpoints.add(pc)
  const r = m.tick(0, 0)
  assert.deepEqual(r, { presented: false })
  assert.equal(m.paused, true)
  assert.equal(m.state, 'running')
  assert.equal(m.cpu.pc, pc, 'stopped before executing the instruction at the breakpoint')
  assert.equal(m.ram[0x8000], 3, 'the statement before it has run: depth = 3')

  // where are we, innermost first: the pc, then the return addresses
  const here = locate(built.rom.debug, m.cpu.pc)
  assert.equal(here.fn, 'leaf')
  assert.equal(here.line + built.codeStartLine - 1, line)
  const stack = m.callStack()
  assert.equal(stack.length, 2)
  assert.equal(m.cpu.callDepth, 2)
  const callers = stack.map((frame) => locate(built.rom.debug, frame.pc)).reverse()
  assert.deepEqual(callers.map((c) => c.fn), ['middle', 'update'])
  assert.equal(callers[0].line + built.codeStartLine - 1, fileLineOf(CART, 'let r = leaf(n + 1)'))
  assert.equal(callers[1].line + built.codeStartLine - 1, fileLineOf(CART, 'total += middle(total)'))
  // leaf's parameter is local 0 of its frame: middle passed total + 1 = 1
  assert.equal(m.cpu.stack[m.cpu.fp], 1)

  // a paused machine does nothing until resumed
  assert.deepEqual(m.tick(0, 0), { presented: false })
  assert.equal(m.cpu.pc, pc)

  // step until the function returns: we land back in middle with the result on the stack
  let steps = 0
  while (locate(built.rom.debug, m.cpu.pc).fn === 'leaf') {
    assert.equal(m.step(), true)
    assert.ok(++steps < 20, 'leaf returns within a few instructions')
  }
  assert.equal(locate(built.rom.debug, m.cpu.pc).fn, 'middle')
  assert.equal(m.cpu.callDepth, 1)
  assert.equal(m.cpu.stack[m.cpu.sp - 1], 2, 'leaf(1) returned 2')

  // resume: the rest of the frame runs and is presented; the next frame stops again
  m.resume()
  assert.equal(m.paused, false)
  assert.deepEqual(m.tick(0, 0), { presented: true })
  assert.equal(m.ram[0x8004], 3, 'total = 0 + middle(0) = 2 + 1')
  assert.deepEqual(m.tick(0, 0), { presented: false })
  assert.equal(m.paused, true)
  assert.equal(m.cpu.pc, pc)
})

test('debugger: every statement line of a cart has an address inside the function that contains it', () => {
  const built = buildCart(CART)
  const lines = CART.split('\n')
  const statements = ['depth = 3', 'return n * 2', 'depth = 2', 'let r = leaf(n + 1)', 'return r + 1', 'depth = 1', 'total += middle(total)', 'depth = 0', 'clear(2)', 'print(total, 4, 4, 6)']
  const owner = { 'depth = 3': 'leaf', 'return n * 2': 'leaf', 'depth = 2': 'middle', 'let r = leaf(n + 1)': 'middle', 'return r + 1': 'middle', 'depth = 1': 'update', 'total += middle(total)': 'update', 'depth = 0': 'update', 'clear(2)': 'draw', 'print(total, 4, 4, 6)': 'draw' }
  for (const s of statements) {
    const fileLine = lines.findIndex((l) => l.trim() === s) + 1
    const pcs = addressesOfLine(built, fileLine)
    assert.equal(pcs.length, 1, `"${s}" has one address`)
    const where = locate(built.rom.debug, pcs[0])
    assert.equal(where.fn, owner[s])
    assert.equal(where.line + built.codeStartLine - 1, fileLine)
  }
})

test('debugger: stepping a whole cart instruction by instruction gives the frames that ticking gives', () => {
  const rom = buildHello().rom
  const ticked = new Machine()
  ticked.load(rom)
  const stepped = new Machine()
  stepped.load(rom)
  for (let frame = 1; frame <= 30; frame++) {
    ticked.tick(0, 0)
    const before = stepped.ram[REG.FRAME]
    let guard = 0
    while (stepped.ram[REG.FRAME] === before) {
      assert.equal(stepped.step(), true)
      assert.ok(++guard < 1000, 'a frame of hello.lantern is a few dozen instructions')
    }
    assert.deepEqual(stepped.front, ticked.front, `frame ${frame}`)
    assertFrame(stepped.front, frame, `stepped frame ${frame}`)
    assert.equal(stepped.cpu.cycles, ticked.cpu.cycles, `cycles after frame ${frame}`)
    // step() never runs the sound chip, so only the sound registers may differ
    assert.equal(firstDifference(stepped.ram, ticked.ram, 0, REG.APU_STATUS), null)
    assert.equal(firstDifference(stepped.ram, ticked.ram, REG.MUSIC_ROW + 1, 65536), null)
  }
})

test('host options reach the machine: seed, save memory and input script', () => {
  const cart = (code) => `lantern cart v1\ntitle: t\nauthor: t\ndesc: t\n\n== code ==\n${code}\n`
  const source = cart(`
var first = true
fn update() {
  if first {
    trace(rnd(1000))
    trace(load(2))
    save(2, load(2) * 2)
    first = false
  }
  if pressed(BTN_B, 1) { trace(frame()) }
}`)
  const save = new Uint8Array(64)
  save[8] = 21 // slot 2
  const run = runCart(source, { ticks: 12, seed: 1, save, input: '0:- 5:2.B 7:- 9:2.B+A' })
  assert.equal(run.fault, null)
  // seed 1: the first state is 270369 (01-machine.md §4); B on pad 2 goes down on ticks 5 and 9
  assert.deepEqual(run.traces, ['369', '21', '5', '9'])
  assert.deepEqual([...run.machine.ram.subarray(REG.SAVE + 8, REG.SAVE + 12)], [42, 0, 0, 0])
  // without a seed the default applies, and the result differs
  assert.notEqual(runCart(source, { ticks: 1 }).traces[0], '369')
  assert.equal(HELLO_TEXT.startsWith('lantern cart v1'), true)
})
