// Debugger support: step(), breakpoints, paused/resume(), callStack(), the cpu view.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CYCLES_PER_TICK } from '../../../src/spec/isa.js'
import { REG } from '../../../src/spec/memory.js'
import { bootAsm, peek32, END, T } from './util.js'

const GAME = `
  init:
    PUSH8 1
    ${T}
    ${END}
  update:
    LDG32 0x8000
    PUSH8 1
    ADD
  store:
    STG32 0x8000
    ${END}
  draw:
    LDG32 0x8000
    CALL show 1
    DROP
    ${END}
  show:
    LOAD 0
  inside:
    ${T}
    ${END}`

test('cpu is a live view of the registers and the data stack', () => {
  const { m } = bootAsm('PUSH8 5\nPUSH8 6\nENTER 2\nPUSH8 7\nSTORE 2\nl:\nJMP l')
  const cpu = m.cpu
  assert.ok(cpu.stack instanceof Int32Array)
  assert.equal(cpu.stack.length, 4096)
  assert.deepEqual([cpu.pc, cpu.sp, cpu.fp, cpu.cycles, cpu.callDepth], [0, 0, 0, 0, 0])
  m.tick(0, 0)
  assert.equal(m.cpu, cpu, 'the same object stays valid')
  assert.equal(cpu.sp, 4)
  assert.deepEqual([...cpu.stack.subarray(0, 4)], [5, 6, 7, 0])
  assert.equal(cpu.cycles, CYCLES_PER_TICK)
  assert.equal(cpu.pc, 10)
  m.reset()
  assert.equal(m.cpu.stack, cpu.stack)
  assert.deepEqual([cpu.pc, cpu.sp, cpu.cycles, cpu.stack[0]], [0, 0, 0, 0])
})

test('step executes exactly one instruction', () => {
  const { m } = bootAsm('PUSH8 5\nPUSH8 6\nADD\nSTG32 0x8000\nl:\nJMP l')
  assert.equal(m.step(), true)
  assert.deepEqual([m.cpu.pc, m.cpu.sp, m.cpu.cycles], [2, 1, 1])
  assert.equal(m.step(), true)
  assert.equal(m.step(), true)
  assert.deepEqual([m.cpu.pc, m.cpu.sp, m.cpu.cycles, m.cpu.stack[0]], [5, 1, 3, 11])
  m.step()
  assert.equal(peek32(m, 0x8000), 11)
  for (let i = 0; i < 10; i++) m.step()
  assert.equal(m.cpu.cycles, 14)
  assert.equal(m.cpu.pc, 8)
})

test('step walks through the firmware sequence and presents finished frames', () => {
  const { m, labels } = bootAsm(GAME)
  const pcs = []
  for (let i = 0; i < 5; i++) {
    pcs.push(m.cpu.pc)
    m.step()
  }
  // init is 5 instructions; its RET does not start update yet
  assert.deepEqual(m.traceLog, ['1'])
  assert.equal(peek32(m, REG.FRAME), 0)
  assert.equal(m.cpu.sp, 0)
  m.step() // first instruction of update (input is latched on the way in)
  assert.equal(m.cpu.pc, labels.update + 3)
  let steps = 0
  while (peek32(m, REG.FRAME) === 0 && steps++ < 100) m.step()
  // update: 6 instructions, draw: 5 + 5 in show
  assert.equal(m.cpu.cycles, 5 + 6 + 10)
  assert.deepEqual(m.traceLog, ['1', '1'])
  assert.equal(peek32(m, REG.FRAME), 1, 'the frame is presented by the step that finishes draw')
  assert.equal(m.state, 'running')
  // keep stepping: a second frame
  steps = 0
  while (peek32(m, REG.FRAME) === 1 && steps++ < 100) m.step()
  assert.deepEqual(m.traceLog, ['1', '1', '2'])
  assert.equal(m.cpu.cycles, 5 + 2 * 16)
})

test('step and tick can be mixed', () => {
  const { m } = bootAsm(GAME)
  m.step()
  m.step()
  assert.equal(m.tick(0, 0).presented, true) // finishes init, runs the first frame
  assert.deepEqual(m.traceLog, ['1', '1'])
  for (let i = 0; i < 7; i++) m.step() // update and the start of draw
  assert.equal(m.tick(0, 0).presented, true)
  assert.deepEqual(m.traceLog, ['1', '1', '2'])
  assert.equal(m.cpu.cycles, 5 + 2 * 16)
})

test('step latches input with the buttons of the last tick', () => {
  const { m } = bootAsm(`update:\nLDG8 0x7150\n${T}${END}`)
  m.tick(5, 0)
  m.step()
  assert.equal(m.ram[REG.BTN0], 5)
  assert.equal(m.ram[REG.BTN0_PREV], 5)
})

test('step returns false and does nothing once halted or faulted', () => {
  const halted = bootAsm('NOP\nHALT').m
  assert.equal(halted.step(), true)
  assert.equal(halted.step(), true) // the HALT itself
  assert.equal(halted.state, 'halted')
  assert.equal(halted.step(), false)
  assert.equal(halted.cpu.cycles, 2)

  const faulted = bootAsm('PUSH8 1\nPUSH8 0\nDIV').m
  faulted.step()
  faulted.step()
  assert.equal(faulted.step(), true) // the step that faults
  assert.equal(faulted.fault?.name, 'DIV_ZERO')
  assert.equal(faulted.fault.pc, 4)
  assert.equal(faulted.step(), false)
  assert.equal(faulted.cpu.cycles, 2)
})

test('step on a ROM with nothing to run presents one frame per step', () => {
  const { m } = bootAsm(`init:\n${END}`)
  m.step()
  m.step() // RET: init is over
  assert.equal(peek32(m, REG.FRAME), 0)
  assert.equal(m.step(), true)
  assert.equal(peek32(m, REG.FRAME), 1)
  assert.equal(m.step(), true)
  assert.equal(peek32(m, REG.FRAME), 2)
  assert.equal(m.cpu.cycles, 2)
})

test('a breakpoint stops tick() before the instruction executes', () => {
  const { m, labels } = bootAsm(GAME)
  m.breakpoints.add(labels.store)
  const r = m.tick(0, 0)
  assert.deepEqual(r, { presented: false })
  assert.equal(m.paused, true)
  assert.equal(m.state, 'running')
  assert.equal(m.cpu.pc, labels.store)
  assert.equal(m.cpu.cycles, 5 + 3)
  assert.equal(m.cpu.stack[0], 1, 'the value about to be stored is on the stack')
  assert.equal(peek32(m, 0x8000), 0, 'the store has not happened')
})

test('tick() does nothing while paused; resume() continues from the breakpoint', () => {
  const { m, labels } = bootAsm(GAME, { spy: true })
  m.breakpoints.add(labels.store)
  m.tick(0, 0)
  const apuTicks = () => m.apu.calls.filter((c) => c[0] === 'tick').length
  assert.equal(apuTicks(), 1)
  const cycles = m.cpu.cycles
  assert.deepEqual(m.tick(0, 0), { presented: false })
  assert.deepEqual(m.tick(0, 0), { presented: false })
  assert.equal(m.cpu.cycles, cycles)
  assert.equal(m.paused, true)
  assert.equal(apuTicks(), 1, 'the sound chip waits too')
  m.resume()
  assert.equal(m.paused, false)
  assert.deepEqual(m.tick(0, 0), { presented: true }, 'the rest of the frame runs')
  assert.equal(peek32(m, 0x8000), 1)
  assert.equal(peek32(m, REG.FRAME), 1)
  // the breakpoint is still set: the next frame stops there again
  assert.deepEqual(m.tick(0, 0), { presented: false })
  assert.equal(m.paused, true)
  assert.equal(m.cpu.pc, labels.store)
  assert.equal(peek32(m, 0x8000), 1)
  m.breakpoints.delete(labels.store)
  m.resume()
  assert.deepEqual(m.tick(0, 0), { presented: true })
  assert.deepEqual(m.tick(0, 0), { presented: true })
  assert.equal(peek32(m, 0x8000), 3)
  assert.equal(m.paused, false)
})

test('a breakpoint inside a loop is hit on every iteration', () => {
  const { m, labels } = bootAsm(`
    ENTER 1
  loop:
    LOAD 0
    PUSH8 1
    ADD
  here:
    STORE 0
    LOAD 0
    PUSH8 4
    LT
    JNZ loop
    ${END}`)
  m.breakpoints.add(labels.here)
  const seen = []
  for (let i = 0; i < 10; i++) {
    const r = m.tick(0, 0)
    if (!m.paused) {
      assert.equal(r.presented, true)
      break
    }
    seen.push(m.cpu.stack[m.cpu.sp - 1])
    m.resume()
  }
  assert.deepEqual(seen, [1, 2, 3, 4])
})

test('a breakpoint on an entry address stops before the entry’s first instruction', () => {
  const { m, labels } = bootAsm(GAME)
  m.breakpoints.add(labels.draw)
  m.tick(3, 0)
  assert.equal(m.paused, true)
  assert.equal(m.cpu.pc, labels.draw)
  assert.equal(m.cpu.sp, 0)
  assert.equal(peek32(m, 0x8000), 1, 'update already ran')
  assert.equal(m.ram[REG.BTN0], 3)
})

test('step works while paused and leaves the machine paused', () => {
  const { m, labels } = bootAsm(GAME)
  m.breakpoints.add(labels.store)
  m.tick(0, 0)
  assert.equal(m.step(), true)
  assert.equal(m.paused, true)
  assert.equal(peek32(m, 0x8000), 1)
  assert.equal(m.cpu.pc, labels.store + 3)
  m.resume()
  assert.deepEqual(m.tick(0, 0), { presented: true })
})

test('resume() never stops again on the instruction it resumes from, but step() onto a breakpoint does not skip it', () => {
  const { m, labels } = bootAsm(GAME)
  m.breakpoints.add(labels.store)
  m.breakpoints.add(labels.store + 3) // the PUSH8 0 right after it
  m.tick(0, 0)
  assert.equal(m.cpu.pc, labels.store)
  m.resume()
  m.tick(0, 0)
  assert.equal(m.paused, true)
  assert.equal(m.cpu.pc, labels.store + 3, 'adjacent breakpoints are both hit')
  m.resume()
  assert.deepEqual(m.tick(0, 0), { presented: true })
})

test('stepping out of an entry while paused does not hide a breakpoint at the start of the next', () => {
  const { m, labels } = bootAsm(GAME)
  m.breakpoints.add(labels.store)
  m.breakpoints.add(labels.draw)
  m.tick(0, 0)
  assert.equal(m.cpu.pc, labels.store)
  m.step() // STG32
  m.step() // PUSH8 0
  m.step() // RET: update is over, draw has not started
  m.resume()
  assert.deepEqual(m.tick(0, 0), { presented: false })
  assert.equal(m.paused, true)
  assert.equal(m.cpu.pc, labels.draw)
  m.resume()
  assert.deepEqual(m.tick(0, 0), { presented: true })
})

test('callStack lists return addresses, innermost last', () => {
  const { m, labels } = bootAsm(`
    init:
      ENTER 2
      PUSH8 7
      CALL outer 1
    after_outer:
      DROP
      ${END}
    outer:
      ENTER 1
      LOAD 0
      PUSH8 1
      CALL inner 2
    after_inner:
      RET
    inner:
      LOAD 0
    here:
      RET`)
  assert.deepEqual(m.callStack(), [])
  m.breakpoints.add(labels.here)
  m.tick(0, 0)
  assert.equal(m.paused, true)
  assert.deepEqual(m.callStack(), [
    { pc: labels.after_outer, fp: 0 },
    { pc: labels.after_inner, fp: 2 },
  ])
  assert.equal(m.cpu.callDepth, 2)
  assert.equal(m.cpu.fp, 4, 'inner: two cells of init, two of outer below its arguments')
  assert.deepEqual([...m.cpu.stack.subarray(0, m.cpu.sp)], [0, 0, 7, 0, 7, 1, 7])
  m.step() // RET from inner
  assert.deepEqual(m.callStack(), [{ pc: labels.after_outer, fp: 0 }])
  assert.equal(m.cpu.fp, 2)
  m.resume()
  m.tick(0, 0)
  assert.deepEqual(m.callStack(), [])
})

test('breakpoints that are never reached change nothing', () => {
  const run = (breaks) => {
    const { m } = bootAsm(GAME)
    for (const b of breaks) m.breakpoints.add(b)
    const presented = []
    for (let i = 0; i < 5; i++) presented.push(m.tick(i, 0).presented)
    return { presented, log: m.traceLog, cycles: m.cpu.cycles, ram: m.ram, paused: m.paused }
  }
  const plain = run([])
  // 1 is the operand byte of the first PUSH8: not an instruction boundary
  const armed = run([1, 0xfff0, 70000, -5, 2.5, NaN])
  assert.deepEqual(armed.presented, plain.presented)
  assert.deepEqual(armed.log, plain.log)
  assert.equal(armed.cycles, plain.cycles)
  assert.deepEqual(armed.ram, plain.ram)
  assert.equal(armed.paused, false)
})

test('faults and BAD_PC are still reported while breakpoints are armed', () => {
  const { m } = bootAsm('NOP\nNOP')
  m.breakpoints.add(0x100)
  m.tick(0, 0)
  assert.equal(m.fault?.name, 'BAD_PC')
  assert.equal(m.fault.pc, 2)
  const { m: t } = bootAsm('NOP\n.byte 0x04 1 2')
  t.breakpoints.add(0x100)
  t.tick(0, 0)
  assert.equal(t.fault?.name, 'BAD_PC')
  assert.equal(t.fault.pc, 1)
})

test('reset and load clear the paused state', () => {
  const { m, labels } = bootAsm(GAME)
  m.breakpoints.add(labels.store)
  m.tick(0, 0)
  assert.equal(m.paused, true)
  m.reset()
  assert.equal(m.paused, false)
  assert.equal(m.breakpoints.has(labels.store), true, 'breakpoints belong to the host and are kept')
  m.tick(0, 0)
  assert.equal(m.paused, true)
  assert.equal(m.cpu.pc, labels.store)
})

test('resume() without a pause is a no-op', () => {
  const { m, labels } = bootAsm(GAME)
  m.resume()
  m.breakpoints.add(labels.store)
  m.tick(0, 0)
  assert.equal(m.paused, true, 'a stray resume() does not make the next breakpoint invisible')
})

test('onTrace can read the pc of the trace call from the cpu view', () => {
  const { m, labels } = bootAsm(GAME)
  const at = []
  m.onTrace = () => at.push(m.cpu.pc)
  m.tick(0, 0)
  assert.deepEqual(at, [2, labels.inside])
})
