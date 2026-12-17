// Corners that docs/spec/ leaves open or states only in passing, pinned to the readings
// settled when the machine and these tests were reconciled. Each test quotes the spec
// sentence it leans on; the reasoning is in notes/issues/machine-reconcile.md.
//
// Like the rest of this directory the tests drive the machine through the interface of
// docs/spec/07-interfaces.md §1 only, and also pass against the spec model
// (LANTERN_CPU_TARGET=reference).
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { OPCODES, OPERAND_SIZE, OP, NO_ENTRY, STACK_CELLS, CALL_DEPTH, TRACE_LIMIT } from '../../../src/spec/isa.js'
import { REG } from '../../../src/spec/memory.js'
import { Machine, boot, run, expectFault, evalAll, assertTable, rd32, prng, END, EDGES, INT_MAX, INT_MIN } from './util.js'

/** Assembly that leaves exactly `n` cells (all zero) on an empty stack. */
function cells(n) {
  const lines = []
  for (let left = n; left > 0; left -= 255) lines.push(`ENTER ${Math.min(255, left)}`)
  return lines.join('\n')
}

const stackOf = (m) => Array.from(m.cpu.stack.subarray(0, m.cpu.sp))
const frameOf = (m) => rd32(m.ram, REG.FRAME)

// ---------------------------------------------------------------------------

describe('what a faulting instruction leaves behind', () => {
  // 01-machine.md §2: "cycles (instructions executed since boot)" and "A fault stops the
  // machine … The PC reported is the address of the faulting instruction."
  // Settled: an instruction that faults has not executed. It is not counted in cycles,
  // its operands are still on the stack, and cpu.pc stays on it.
  const CASES = [
    { name: 'DIV by zero', asm: 'PUSH8 7\nPUSH8 0\nDIV', fault: 'DIV_ZERO', pc: 4, cycles: 2, stack: [7, 0] },
    { name: 'MOD by zero', asm: 'PUSH8 7\nPUSH8 0\nMOD', fault: 'DIV_ZERO', pc: 4, cycles: 2, stack: [7, 0] },
    { name: 'DIVF by zero', asm: 'PUSH8 7\nPUSH8 0\nDIVF', fault: 'DIV_ZERO', pc: 4, cycles: 2, stack: [7, 0] },
    { name: 'BOUND', asm: 'PUSH8 9\nBOUND 5', fault: 'BOUNDS', pc: 2, cycles: 1, stack: [9] },
    { name: 'ADD with one cell', asm: 'PUSH8 3\nADD', fault: 'STACK_UNDERFLOW', pc: 2, cycles: 1, stack: [3] },
    { name: 'ST32 with one cell', asm: 'PUSH8 3\nST32', fault: 'STACK_UNDERFLOW', pc: 2, cycles: 1, stack: [3] },
    { name: 'SYS poke with one of two arguments', asm: 'PUSH8 3\nSYS poke', fault: 'STACK_UNDERFLOW', pc: 2, cycles: 1, stack: [3] },
    { name: 'SYS with an unknown id', asm: 'PUSH8 3\nSYS 200', fault: 'BAD_SYSCALL', pc: 2, cycles: 1, stack: [3] },
    { name: 'a byte that is not an opcode', asm: 'PUSH8 3\n.byte 0x99', fault: 'BAD_OPCODE', pc: 2, cycles: 1, stack: [3] },
    { name: 'running off the end', asm: 'PUSH8 3\nNOP', fault: 'BAD_PC', pc: 3, cycles: 2, stack: [3] },
    { name: 'a jump out of the ROM', asm: 'PUSH8 3\nJMP 0x4000', fault: 'BAD_PC', pc: 0x4000, cycles: 2, stack: [3] },
    // 16 ENTERs (32 bytes), CALL at 32, HALT at 36, the callee at 37: FP = 4000, so local 96 is cell 4096
    { name: 'STORE beyond the stack', asm: `${cells(4000)}\nCALL 37 0\nHALT\nPUSH8 1\nSTORE 96`, fault: 'STACK_OVERFLOW', pc: 39, cycles: 18, sp: 4001 },
    { name: 'LOAD beyond the stack', asm: `${cells(4000)}\nCALL 37 0\nHALT\nPUSH8 1\nLOAD 96`, fault: 'STACK_OVERFLOW', pc: 39, cycles: 18, sp: 4001 },
    { name: 'a push on a full stack', asm: `${cells(STACK_CELLS)}\nPUSH8 1`, fault: 'STACK_OVERFLOW', pc: 34, cycles: 17, sp: STACK_CELLS },
    { name: 'ENTER that only partly fits', asm: `${cells(STACK_CELLS - 3)}\nENTER 4`, fault: 'STACK_OVERFLOW', pc: 34, cycles: 17, sp: STACK_CELLS - 3 },
  ]

  for (const c of CASES) {
    test(`${c.name}: not counted, operands kept, pc stays`, () => {
      const m = run(c.asm)
      expectFault(m, c.fault, c.pc)
      assert.equal(m.cpu.cycles, c.cycles, 'cycles count only the instructions that executed')
      assert.equal(m.cpu.pc, c.pc, 'cpu.pc is the faulting instruction')
      if (c.stack) assert.deepEqual(stackOf(m), c.stack, 'the operands are still on the stack')
      if (c.sp !== undefined) assert.equal(m.cpu.sp, c.sp)
      m.tick(0, 0)
      assert.equal(m.cpu.cycles, c.cycles, 'a faulted machine executes nothing more')
    })
  }

  test('CALL_OVERFLOW: the 257th CALL is not counted and pushes no frame', () => {
    const m = run('f:\nCALL f 0')
    expectFault(m, 'CALL_OVERFLOW', 0)
    assert.equal(m.cpu.cycles, CALL_DEPTH)
    assert.equal(m.cpu.callDepth, CALL_DEPTH)
    assert.equal(m.callStack().length, CALL_DEPTH)
  })

  test('HALT, by contrast, is an instruction that executes: it is counted', () => {
    const m = run('NOP\nHALT')
    assert.equal(m.state, 'halted')
    assert.equal(m.cpu.cycles, 2)
  })
})

// ---------------------------------------------------------------------------

describe('instructions cut off by the end of the ROM', () => {
  // 01-machine.md §2 fault table: "BAD_PC — PC is outside the code ROM (including
  // running off the end)", and: "The PC reported is the address of the faulting
  // instruction." An instruction whose operand bytes are missing runs off the end while
  // it is being fetched; the faulting instruction is that one, so pc is its opcode's
  // address (not the end of the ROM).
  for (const def of OPCODES) {
    const size = def.operands.reduce((n, type) => n + OPERAND_SIZE[type], 0)
    if (size === 0) continue
    test(`${def.name}: BAD_PC at the opcode for every missing operand byte`, () => {
      for (let present = 0; present < size; present++) {
        const code = Uint8Array.from([OP.NOP, OP.NOP, def.op, ...new Array(present).fill(1)])
        const m = new Machine()
        m.load({ code, entries: { init: 0, update: NO_ENTRY, draw: NO_ENTRY } })
        m.tick(0, 0)
        expectFault(m, 'BAD_PC', 2)
        assert.equal(m.cpu.cycles, 2, `${present} of ${size} operand bytes: only the two NOPs ran`)
        assert.equal(m.cpu.sp, 0, 'the cut-off instruction had no effect')
      }
    })
  }

  test('the same instruction with all its bytes is fine, right at the end of the ROM', () => {
    const m = run('NOP\nPUSH32 0x11223344')
    expectFault(m, 'BAD_PC', 6) // ran off the end after the push
    assert.deepEqual(stackOf(m), [0x11223344])
  })
})

// ---------------------------------------------------------------------------

describe('RET and CALL at the edges of the data stack', () => {
  test('RET that ends an entry still needs its value: SP = 0 is STACK_UNDERFLOW', () => {
    // 01-machine.md §2: "RET ( v -- ) return v" and fault 3 "Pop with SP = 0". The
    // sentence "If RET executes with an empty call stack … SP is reset to 0" describes
    // what happens after the pop, not instead of it.
    expectFault(run('RET'), 'STACK_UNDERFLOW', 0)
    const m = boot(`init:\n${END}update:\nNOP\nRET`, { entries: { init: 'init', update: 'update' } }).m
    m.tick(0, 0)
    expectFault(m, 'STACK_UNDERFLOW', 4)
    assert.equal(m.cpu.cycles, 3)
  })

  test('CALL with more arguments than the stack holds is STACK_UNDERFLOW', () => {
    // 01-machine.md §2: "set FP = SP - nargs … Arguments are locals 0 … nargs-1": the
    // arguments must be on the stack, so nargs > SP is a pop of cells that are not there.
    const { m, labels } = boot('PUSH8 1\ncall:\nCALL f 2\nHALT\nf:\nPUSH8 0\nRET')
    m.tick(0, 0)
    expectFault(m, 'STACK_UNDERFLOW', labels.call)
    assert.equal(m.cpu.callDepth, 0, 'no frame was pushed')
    assert.equal(m.cpu.fp, 0)
    assert.deepEqual(stackOf(m), [1])
  })

  test('CALL with exactly as many arguments as the stack holds is fine (FP = 0)', () => {
    const { m, labels } = boot('PUSH8 1\nPUSH8 2\nCALL f 2\nHALT\nf:\nstop:\nJMP stop')
    m.tick(0, 0)
    assert.equal(m.fault, null)
    assert.equal(m.cpu.pc, labels.stop)
    assert.equal(m.cpu.fp, 0)
    assert.equal(m.cpu.callDepth, 1)
  })

  test('RET into a full stack: with FP = 4096 there is no cell for the result', () => {
    // 01-machine.md §2: "RET: pop return value v; set SP = FP; pop (PC, FP) …; push v"
    // and fault 2 "Data stack would exceed 4,096 cells". A zero-argument CALL on a full
    // stack sets FP = 4096; the push of v would be the 4,097th cell.
    const { m, labels } = boot(`${cells(STACK_CELLS)}\nCALL f 0\nHALT\nf:\nRET`)
    m.tick(0, 0)
    expectFault(m, 'STACK_OVERFLOW', labels.f)
    assert.equal(m.cpu.sp, STACK_CELLS)
    assert.equal(m.cpu.callDepth, 1, 'the frame is still on the call stack')
  })

  test('one cell below that, the same call returns normally', () => {
    const m = run(`${cells(STACK_CELLS - 1)}\nCALL f 0\nHALT\nf:\nPUSH8 7\nRET`)
    assert.equal(m.fault, null)
    assert.equal(m.state, 'halted')
    assert.equal(m.cpu.sp, STACK_CELLS)
    assert.equal(m.cpu.stack[STACK_CELLS - 1], 7)
    assert.equal(m.cpu.callDepth, 0)
  })
})

// ---------------------------------------------------------------------------

describe('ceil and round at the top of the fix range', () => {
  // 01-machine.md §5: "ceil(x) = (raw + 65535) >> 16; round(x) = (raw + 32768) >> 16".
  // Cells are 32 bits and "ADD … wraps to 32 bits", so the sums wrap before the shift:
  // the largest fix values round "up" to -32768.
  const ceil = (raw) => ((raw + 65535) | 0) >> 16
  const round = (raw) => ((raw + 32768) | 0) >> 16

  test('by hand, on both sides of the wrap', () => {
    const got = evalAll([
      'PUSH32 0x7FFF0000\nSYS ceil', // 32767.0 exactly
      'PUSH32 0x7FFF0001\nSYS ceil', // just above: the sum passes 2^31
      'PUSH32 0x7FFFFFFF\nSYS ceil',
      'PUSH32 0x7FFF7FFF\nSYS round', // just below 32767.5
      'PUSH32 0x7FFF8000\nSYS round', // 32767.5
      'PUSH32 0x7FFFFFFF\nSYS round',
      `PUSH32 ${INT_MIN}\nSYS ceil`,
      `PUSH32 ${INT_MIN}\nSYS round`,
    ])
    assert.deepEqual(got, [32767, -32768, -32768, 32767, -32768, -32768, -32768, -32768])
  })

  test('the whole range: edge values, the 70,000 raw values below INT_MAX in steps, and random ones', () => {
    const rng = prng(0xce11)
    const inputs = [...EDGES]
    for (let raw = INT_MAX; raw > INT_MAX - 70000; raw -= 257) inputs.push(raw)
    for (let i = 0; i < 1500; i++) inputs.push(rng.i32())
    assertTable(evalAll(inputs.map((v) => `PUSH32 ${v}\nSYS ceil`)), inputs.map(ceil), (i) => `ceil(raw ${inputs[i]})`)
    assertTable(evalAll(inputs.map((v) => `PUSH32 ${v}\nSYS round`)), inputs.map(round), (i) => `round(raw ${inputs[i]})`)
  })
})

// ---------------------------------------------------------------------------

describe('onTrace past the trace limit', () => {
  test('traceLog stops at 10,000 entries but onTrace still hears every trace', () => {
    // 05-syscalls.md: "The trace log keeps at most 10,000 entries; further traces are
    // discarded." 07-interfaces.md §1: "onTrace — optional (text) => void, called for
    // each trace". The limit is on the log the machine keeps; a listener keeps its own.
    const extra = 7
    const { m } = boot(`PUSH32 ${TRACE_LIMIT + extra}\nl:\nDUP\nSYS trace_int\nDROP\nPUSH8 1\nSUB\nDUP\nJNZ l\nDROP\n${END}`)
    const heard = []
    m.onTrace = (text) => heard.push(text)
    m.tick(0, 0)
    assert.equal(m.fault, null)
    assert.equal(m.traceLog.length, TRACE_LIMIT)
    assert.equal(heard.length, TRACE_LIMIT + extra)
    assert.deepEqual(heard.slice(-3), ['3', '2', '1'])
    assert.equal(m.traceLog[TRACE_LIMIT - 1], String(extra + 1))
  })
})

// ---------------------------------------------------------------------------

describe('step() and the firmware', () => {
  // 07-interfaces.md §1: "step() — execute exactly one instruction (debugger); returns
  // false if not running". The interface does not say what happens to the firmware work
  // of 01-machine.md §3 around that instruction. Settled:
  //   - work that is due before the instruction is done first (present, latch, start);
  //   - the latch uses the buttons of the last tick(), since step() takes none;
  //   - a frame is presented by the step that executes its last instruction;
  //   - with neither update nor draw, each step after init presents one frame.
  const entries = { update: 'update', draw: 'draw' }
  const FRAME_ROM = `
    update:
      ${END}
    draw:
      PUSH8 0x33
      STG8 0x0000
      ${END}`

  test('the step that runs the last instruction of draw presents the frame', () => {
    const { m } = boot(FRAME_ROM, { entries })
    for (let i = 0; i < 5; i++) {
      assert.equal(m.step(), true)
      assert.equal(frameOf(m), 0, `after step ${i + 1} the frame is not finished`)
    }
    assert.equal(m.front[0], 0)
    assert.equal(m.step(), true) // the RET of draw
    assert.equal(frameOf(m), 1)
    assert.deepEqual([m.front[0], m.front[1], m.front[2]], [3, 3, 0])
    assert.equal(m.cpu.cycles, 6)
    assert.equal(m.cpu.sp, 0)
  })

  test('a tick after such a step runs one whole new frame', () => {
    const { m } = boot(FRAME_ROM, { entries })
    for (let i = 0; i < 6; i++) m.step()
    assert.equal(m.tick(0, 0).presented, true)
    assert.equal(frameOf(m), 2)
    assert.equal(m.cpu.cycles, 12)
  })

  test('with no draw entry the frame ends with update: its last step presents', () => {
    // 01-machine.md §3: "Absent entries are skipped."
    const { m } = boot(`update:\nNOP\n${END}`, { entries: { update: 'update' } })
    m.step()
    m.step()
    assert.equal(frameOf(m), 0)
    m.step() // RET
    assert.equal(frameOf(m), 1)
    m.step()
    m.step()
    m.step()
    assert.equal(frameOf(m), 2)
    assert.equal(m.cpu.cycles, 6)
  })

  test('the RET of init presents nothing and latches nothing: the frame has not started', () => {
    const { m } = boot(`init:\n${END}update:\nLDG8 ${REG.BTN0}\nSYS trace_int\nDROP\n${END}`, {
      entries: { init: 'init', update: 'update' },
    })
    m.step()
    m.step() // init is over
    assert.equal(frameOf(m), 0)
    assert.equal(m.cpu.sp, 0)
    // the first frame starts in this tick, so it latches this tick's buttons
    assert.equal(m.tick(9, 0).presented, true)
    assert.deepEqual(m.traceLog, ['9'])
    assert.equal(m.ram[REG.BTN0_PREV], 0)
  })

  test('a step that starts a frame latches the buttons of the last tick', () => {
    const { m } = boot(`update:\nNOP\n${END}`, { entries: { update: 'update' } })
    m.step() // before any tick: nothing is held
    assert.deepEqual([m.ram[REG.BTN0], m.ram[REG.BTN1]], [0, 0])
    m.tick(0x15, 0x2a) // finishes that frame, presents; the buttons arrive too late for it
    assert.deepEqual([m.ram[REG.BTN0], m.ram[REG.BTN1]], [0, 0])
    m.step() // starts the next frame
    assert.deepEqual([m.ram[REG.BTN0], m.ram[REG.BTN1]], [0x15, 0x2a])
    assert.deepEqual([m.ram[REG.BTN0_PREV], m.ram[REG.BTN1_PREV]], [0, 0])
    m.step()
    m.step() // RET: frame presented
    m.step() // next frame: PREV = current, current = the same buttons again
    assert.deepEqual([m.ram[REG.BTN0], m.ram[REG.BTN0_PREV]], [0x15, 0x15])
    assert.deepEqual([m.ram[REG.BTN1], m.ram[REG.BTN1_PREV]], [0x2a, 0x2a])
  })

  test('a ROM with neither update nor draw: every step after init presents exactly one frame', () => {
    const { m } = boot(`PUSH8 0x44\nSTG8 0x0000\n${END}`)
    for (let i = 0; i < 4; i++) assert.equal(m.step(), true)
    assert.equal(frameOf(m), 0, 'the RET of init starts no frame')
    assert.equal(m.step(), true)
    assert.equal(frameOf(m), 1)
    assert.equal(m.front[0], 4)
    assert.equal(m.step(), true)
    assert.equal(frameOf(m), 2)
    assert.equal(m.cpu.cycles, 4, 'no instruction is executed by those steps')
  })

  test('such a step latches input once, for the frame it presents, and no further ahead', () => {
    const { m } = boot('', { entries: {} })
    assert.equal(m.tick(1, 0).presented, true)
    m.ram[REG.BTN0] = 0x40 // visible in PREV after exactly one latch
    assert.equal(m.step(), true)
    assert.equal(frameOf(m), 2)
    assert.equal(m.ram[REG.BTN0_PREV], 0x40)
    assert.equal(m.ram[REG.BTN0], 1)
  })

  test('step() returns true on the step that halts or faults, and false from then on', () => {
    const halting = boot('NOP\nHALT').m
    assert.equal(halting.step(), true)
    assert.equal(halting.step(), true)
    assert.equal(halting.state, 'halted')
    assert.equal(halting.step(), false)
    assert.equal(halting.cpu.cycles, 2)

    const faulting = boot('NOP\nDROP').m
    assert.equal(faulting.step(), true)
    assert.equal(faulting.step(), true)
    expectFault(faulting, 'STACK_UNDERFLOW', 1)
    assert.equal(faulting.step(), false)
    assert.equal(faulting.cpu.cycles, 1)
  })
})

// ---------------------------------------------------------------------------

describe('resume()', () => {
  // 07-interfaces.md §1: "breakpoints — tick() stops before executing one" and
  // "paused — true after tick() hit a breakpoint; cleared by resume()". Settled:
  // resume() lets the machine past the one instruction it is suspended at, and nothing
  // else.
  test('without a pause it does nothing: a breakpoint at the current instruction still stops', () => {
    const { m, labels } = boot(`NOP\nhere:\nNOP\nNOP\n${END}`)
    m.step()
    assert.equal(m.cpu.pc, labels.here)
    m.breakpoints.add(labels.here)
    m.resume()
    assert.equal(m.paused, false)
    assert.equal(m.tick(0, 0).presented, false)
    assert.equal(m.paused, true)
    assert.equal(m.cpu.pc, labels.here)
    assert.equal(m.cpu.cycles, 1)
  })

  test('after stepping out of an entry, a breakpoint on the first instruction of the next entry is not skipped', () => {
    // draw starts at the address right after the RET of update, where a careless
    // "skip the breakpoint at the current pc" would hide it
    const { m, labels } = boot(
      `update:
         NOP
       last:
         ${END}
       draw:
         NOP
         ${END}`,
      { entries: { update: 'update', draw: 'draw' } }
    )
    m.breakpoints.add(labels.last)
    m.breakpoints.add(labels.draw)
    m.tick(0, 0)
    assert.equal(m.paused, true)
    assert.equal(m.cpu.pc, labels.last)
    m.step() // PUSH8 0
    m.step() // RET: update is over, draw has not started
    assert.equal(m.cpu.cycles, 3)
    m.resume()
    assert.equal(m.tick(0, 0).presented, false)
    assert.equal(m.paused, true, 'stopped at the start of draw')
    assert.equal(m.cpu.pc, labels.draw)
    assert.equal(m.cpu.cycles, 3)
    m.resume()
    assert.equal(m.tick(0, 0).presented, true)
    assert.equal(m.cpu.cycles, 6)
  })

  test('after resume() the same breakpoint stops again on its next visit', () => {
    const { m, labels } = boot(`update:\nhere:\nNOP\n${END}`, { entries: { update: 'update' } })
    m.breakpoints.add(labels.here)
    m.tick(0, 0)
    assert.equal(m.paused, true)
    m.resume()
    assert.equal(m.tick(0, 0).presented, true) // carries on past it and finishes the frame
    assert.equal(m.paused, false)
    assert.equal(m.tick(0, 0).presented, false) // the next frame visits it again
    assert.equal(m.paused, true)
    assert.equal(m.cpu.cycles, 3)
  })
})
