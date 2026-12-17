// Breakpoints and run control, on the real ConsoleRuntime and Machine with a fake clock.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BreakpointList, lineMapping } from '../../../../web/tools/debug/breakpoints.js'
import { Control } from '../../../../web/tools/debug/control.js'
import { Program } from '../../../../web/tools/debug/program.js'
import { romOf, programOf, makeRuntime, framesUntil, flush } from './support.js'

const CODE = `var score = 0
var depth = 0

fn add(a: int, b: int) -> int {
  let c = a + b
  return c
}

fn down(n: int) -> int {
  if n == 0 { return 0 }
  return down(n - 1) + 1
}

fn update() {
  for i in 0..3 { score += add(i, 1) }
  depth = down(3)
  score += 1
}

fn draw() {
  clear(0)
}`

test('line breakpoints follow edits above them and go with deleted lines', () => {
  const list = new BreakpointList()
  list.toggleLine(5, null)
  list.toggleLine(10, null)
  const before = CODE
  const inserted = CODE.replace('var depth = 0\n', 'var depth = 0\nvar extra = 1\nvar more = 2\n')
  assert.equal(list.followEdit(before, inserted), true)
  assert.deepEqual(list.items.map((b) => b.line), [7, 12])
  const lines = inserted.split('\n')
  lines.splice(6, 1) // delete line 7 (the one with the first breakpoint)
  const deleted = lines.join('\n')
  list.followEdit(inserted, deleted)
  assert.deepEqual(list.items.map((b) => b.line), [11])
  // Typing on the line keeps it.
  list.followEdit(deleted, deleted.replace('if n == 0', 'if n <= 0'))
  assert.deepEqual(list.items.map((b) => b.line), [11])
  // Enter at the start of the line pushes it down; at the end leaves it.
  const map = lineMapping('a\nb\nc', 'a\n\nb\nc')
  assert.deepEqual([1, 2, 3].map(map), [1, 3, 4])
  const map2 = lineMapping('a\nb\nc', 'a\nb\n\nc')
  assert.deepEqual([1, 2, 3].map(map2), [1, 2, 4])
})

test('breakpoints resolve to code addresses and survive a rebuild', () => {
  const p1 = programOf(CODE)
  const list = new BreakpointList()
  assert.deepEqual(list.toggleLine(3, p1), { ok: true, added: true, line: 4 }, 'a blank line moves to the next line with code')
  assert.equal(list.toggleLine(4, p1).added, false, 'toggling again clears it')
  list.toggleLine(5, p1)
  const enter = p1.byName.get('down').addr
  const pcInDown = p1.instrs[p1.indexOfPc(enter) + 2].pc
  list.togglePc(pcInDown, p1)
  let r = list.resolve(p1)
  assert.deepEqual([...r.pcs].sort((a, b) => a - b), [p1.breakpointPcs(5)[0], pcInDown].sort((a, b) => a - b))

  // Rebuild with a new function in front: every address moves, the breakpoints follow.
  const code2 = 'fn first() -> int { return 1 }\n' + CODE
  const p2 = programOf(code2)
  list.followEdit(CODE, code2)
  r = list.resolve(p2)
  assert.ok(r.pcs.has(p2.breakpointPcs(6)[0]), 'the line breakpoint moved down one line')
  assert.ok(r.pcs.has(p2.instrs[p2.indexOfPc(p2.byName.get('down').addr) + 2].pc), 'the instruction breakpoint is at the same place in down()')

  list.setEnabled(list.items[0].id, false)
  assert.equal(list.resolve(p2).pcs.size, 1, 'a disabled breakpoint stops nowhere')
  const saved = JSON.parse(JSON.stringify(list.toJSON()))
  const back = BreakpointList.fromJSON(saved)
  assert.deepEqual(back.toJSON(), list.toJSON())
  assert.equal(BreakpointList.fromJSON('nonsense').items.length, 0)
})

/** A console running CODE with the controller on it, paused at the first stop of `line`. */
function setup(code = CODE) {
  const { runtime, host } = makeRuntime()
  const rom = romOf(code)
  runtime.load(rom)
  const program = new Program(rom)
  const control = new Control(runtime)
  control.setProgram(program)
  const stops = []
  control.addEventListener('stop', (e) => stops.push(e.detail))
  const line = () => program.lineAt(runtime.machine.cpu.pc)?.line
  const fn = () => program.functionAt(runtime.machine.cpu.pc)?.name
  return { runtime, host, program, control, stops, line, fn, m: runtime.machine }
}

async function settle(t, predicate = () => t.runtime.state !== 'running') {
  for (let i = 0; i < 300; i++) {
    await flush()
    if (predicate()) return
    t.host.frame()
  }
  throw new Error('the console never stopped')
}

test('a source breakpoint stops the running console; continue stops again next frame', async () => {
  const t = setup()
  const list = new BreakpointList()
  list.toggleLine(17, t.program)
  t.control.setBreakpoints(list.resolve(t.program).pcs)
  t.runtime.start()
  await settle(t)
  assert.equal(t.runtime.state, 'paused')
  assert.equal(t.runtime.pauseReason, 'breakpoint')
  assert.equal(t.line(), 17)
  assert.deepEqual(t.stops.map((s) => s.reason), ['breakpoint'])
  const frame = t.m.ram[0x715c]
  assert.equal(t.control.continue(), true)
  await settle(t)
  assert.equal(t.line(), 17)
  assert.equal(t.m.ram[0x715c], frame + 1, 'one frame later')
  t.control.dispose()
  assert.equal(t.m.breakpoints.size, 0, 'dispose takes the breakpoints out of the machine')
})

test('step line walks the source, over calls, out of the function and into the next entry', async () => {
  const t = setup()
  const list = new BreakpointList()
  list.toggleLine(15, t.program)
  t.control.setBreakpoints(list.resolve(t.program).pcs)
  t.runtime.start()
  await settle(t)
  assert.equal(t.line(), 15)
  const seen = []
  for (let i = 0; i < 4; i++) {
    t.control.stepLine()
    await settle(t)
    seen.push(`${t.fn()}:${t.line()}`)
  }
  assert.deepEqual(seen, ['update:16', 'update:17', 'update:18', 'draw:20'], 'the one-line loop and both calls are stepped over; the closing brace, then draw')
  assert.equal(t.m.ram[0x8000], 1 + 2 + 3 + 1, 'the loop and the calls really ran')
  assert.ok(t.stops.slice(1).every((s) => s.reason === 'step'))
  assert.equal(t.m.breakpoints.size, 1, 'only the person\'s breakpoint is left in the machine')
})

test('step over a call, step into it, step out, through recursion', async () => {
  const t = setup()
  const list = new BreakpointList()
  list.toggleLine(16, t.program) // depth = down(3)
  t.control.setBreakpoints(list.resolve(t.program).pcs)
  t.runtime.start()
  await settle(t)
  // Walk instruction by instruction to the CALL.
  while (t.program.instrAt(t.m.cpu.pc).name !== 'CALL') t.control.stepInstruction()
  const callPc = t.m.cpu.pc
  // Step into it: we are in down() at depth 1.
  t.control.stepInstruction()
  assert.equal(t.fn(), 'down')
  assert.equal(t.m.cpu.callDepth, 1)
  // Find the recursive CALL inside down and step over it: down(2) runs to the end, recursion and all.
  while (t.program.instrAt(t.m.cpu.pc).name !== 'CALL') t.control.stepInstruction()
  const inner = t.m.cpu.pc
  t.control.stepOver()
  await settle(t)
  assert.equal(t.m.cpu.pc, inner + 4, 'stopped just after the call it stepped over')
  assert.equal(t.m.cpu.callDepth, 1, 'at the same depth, not in a deeper copy of down()')
  assert.equal(t.m.cpu.stack[t.m.cpu.sp - 1], 2, 'down(2) returned 2')
  // Step out: back in update, just after the first CALL.
  t.control.stepOut()
  await settle(t)
  assert.equal(t.fn(), 'update')
  assert.equal(t.m.cpu.pc, callPc + 4)
  assert.equal(t.m.cpu.callDepth, 0)
  assert.equal(t.m.cpu.stack[t.m.cpu.sp - 1], 3)
  // Step out of an entry: the next entry starts.
  t.control.stepOut()
  await settle(t)
  assert.equal(t.fn(), 'draw')
  assert.equal(t.m.cpu.pc, t.program.byName.get('draw').addr)
})

test('a breakpoint inside a call stops a step over; pause cancels a step', async () => {
  const t = setup()
  const list = new BreakpointList()
  list.toggleLine(15, t.program)
  list.toggleLine(5, t.program) // inside add()
  t.control.setBreakpoints(list.resolve(t.program).pcs)
  t.runtime.start()
  await settle(t)
  assert.equal(t.line(), 15)
  t.control.stepLine()
  await settle(t)
  assert.equal(t.fn(), 'add', 'the person\'s breakpoint wins over the step')
  assert.equal(t.stops[t.stops.length - 1].reason, 'breakpoint')
  assert.equal(t.control.busy, false)

  // A step that would take a long time can be paused.
  const t2 = setup(`var n = 0
fn slow() { for i in 0..100000000 { n += 1 } }
fn update() {
  slow()
  n = 0
}`)
  const l2 = new BreakpointList()
  l2.toggleLine(4, t2.program)
  t2.control.setBreakpoints(l2.resolve(t2.program).pcs)
  t2.runtime.start()
  await settle(t2)
  t2.control.stepLine()
  for (let i = 0; i < 5; i++) t2.host.frame()
  assert.equal(t2.runtime.state, 'running')
  assert.equal(t2.control.busy, true)
  assert.ok(t2.m.breakpoints.size > 1, 'temporary breakpoints are in')
  t2.control.pause()
  assert.equal(t2.control.busy, false)
  assert.equal(t2.m.breakpoints.size, 1, 'and gone after the pause')
  assert.equal(t2.stops[t2.stops.length - 1].reason, 'pause')
})

test('step frame and a fault end in the right stop', async () => {
  const t = setup(`var d = 1
fn update() {
  d -= 1
  let x = 10 / d
}`)
  t.runtime.start()
  t.runtime.pause()
  assert.deepEqual(t.stops.map((s) => s.reason), ['pause'])
  t.control.stepFrame()
  assert.equal(t.stops[1].reason, 'fault', 'the first frame divides by zero')
  assert.equal(t.stops.length, 2, 'one stop for the fault, not two')
  assert.equal(t.runtime.state, 'fault')
  assert.equal(t.m.fault.name, 'DIV_ZERO')
  assert.equal(t.line(), 4, 'the fault pc maps to the line that divides')
  assert.equal(t.control.stepInstruction(), false, 'nothing steps a faulted machine')
})

test('commands that make no sense in the current state say so', () => {
  const t = setup()
  assert.equal(t.control.stepInstruction(), false, 'off')
  assert.equal(t.control.continue(), false)
  assert.equal(t.control.pause(), false)
  t.runtime.start()
  assert.equal(t.control.stepLine(), false, 'running')
  assert.equal(t.control.pause(), true)
  assert.equal(t.control.stepInstruction(), true)
  t.host.frame()
})

test('line breakpoints of edited code resolve against the older build that runs', () => {
  const build = 'var a = 0\nfn update() {\n  a += 1\n  a += 2\n}'
  const edited = '// new\n' + build
  const program = programOf(build)
  const list = new BreakpointList()
  list.toggleLine(5, null) // `a += 2` in the edited code
  list.toggleLine(1, null) // the inserted comment: not in the build
  const toBuild = lineMapping(edited, build)
  const r = list.resolve(program, toBuild)
  assert.deepEqual([...r.lines.keys()], [4], 'line 5 of the edited code is line 4 of the build')
  assert.deepEqual(r.pcs.size, 1)
  assert.equal(program.lineAt([...r.pcs][0]).line, 4)
  const comment = list.items.find((b) => b.line === 1)
  assert.deepEqual(r.places.get(comment.id), [], 'a line that is not in the build stops nowhere')
})
