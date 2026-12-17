// Black-box tests: the debugger interface of the machine
// (docs/spec/07-interfaces.md §1): step(), breakpoints, paused, resume(), callStack(),
// pixel() and the live cpu view.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { CYCLES_PER_TICK } from '../../../src/spec/isa.js'
import { SCREEN_W, SCREEN_H } from '../../../src/spec/memory.js'
import { boot, noFault, expectFault, prng, spin, END } from './util.js'

const T = 'SYS trace_int\nDROP\n'
const say = (n) => `PUSH8 ${n}\n${T}`
const frames = (m) => m.callStack().map(({ pc, fp }) => ({ pc, fp }))
const stackOf = (m) => Array.from(m.cpu.stack.subarray(0, m.cpu.sp))
const view = (m) => ({ pc: m.cpu.pc, sp: m.cpu.sp, fp: m.cpu.fp, cycles: m.cpu.cycles, depth: m.cpu.callDepth })

describe('step()', () => {
  test('executes exactly one instruction each time', () => {
    const { m } = boot('PUSH8 1\nPUSH8 2\nADD\nSTG8 0x9000\nHALT')
    assert.deepEqual(view(m), { pc: 0, sp: 0, fp: 0, cycles: 0, depth: 0 })

    assert.equal(m.step(), true)
    assert.deepEqual(view(m), { pc: 2, sp: 1, fp: 0, cycles: 1, depth: 0 })
    assert.deepEqual(stackOf(m), [1])

    assert.equal(m.step(), true)
    assert.deepEqual(view(m), { pc: 4, sp: 2, fp: 0, cycles: 2, depth: 0 })
    assert.deepEqual(stackOf(m), [1, 2])

    assert.equal(m.step(), true)
    assert.deepEqual(view(m), { pc: 5, sp: 1, fp: 0, cycles: 3, depth: 0 })
    assert.deepEqual(stackOf(m), [3])
    assert.equal(m.ram[0x9000], 0)

    assert.equal(m.step(), true)
    assert.deepEqual(view(m), { pc: 8, sp: 0, fp: 0, cycles: 4, depth: 0 })
    assert.equal(m.ram[0x9000], 3)
    assert.equal(m.state, 'running')

    m.step() // HALT
    assert.equal(m.state, 'halted')
    assert.equal(m.cpu.cycles, 5)
    assert.equal(m.step(), false)
    assert.equal(m.cpu.cycles, 5)
  })

  test('follows jumps', () => {
    const { m, labels } = boot(`
        PUSH8 0
        JZ there
        HALT
      there:
        PUSH8 1
        JNZ back
        HALT
      back:
        JMP end
        HALT
      end:
        HALT`)
    const pcs = []
    for (let i = 0; i < 5; i++) {
      assert.equal(m.step(), true)
      pcs.push(m.cpu.pc)
    }
    assert.deepEqual(pcs, [2, labels.there, labels.there + 2, labels.back, labels.end])
    assert.equal(m.cpu.sp, 0)
  })

  test('follows CALL and RET, with the frame registers visible at every step', () => {
    const { m, labels } = boot(`
        PUSH8 7
        PUSH8 8
        CALL f 1
      after:
        HALT
      f:
        ENTER 1
        LOAD 0
        RET`)
    m.step()
    m.step()
    assert.deepEqual(frames(m), [])
    m.step() // CALL
    assert.deepEqual(view(m), { pc: labels.f, sp: 2, fp: 1, cycles: 3, depth: 1 })
    assert.deepEqual(frames(m), [{ pc: labels.after, fp: 0 }])
    m.step() // ENTER 1
    assert.deepEqual(stackOf(m), [7, 8, 0])
    m.step() // LOAD 0
    assert.deepEqual(stackOf(m), [7, 8, 0, 8])
    m.step() // RET
    assert.deepEqual(view(m), { pc: labels.after, sp: 2, fp: 0, cycles: 6, depth: 0 })
    assert.deepEqual(stackOf(m), [7, 8])
    assert.deepEqual(frames(m), [])
  })

  test('stepping into a faulting instruction faults the machine at that pc', () => {
    const { m } = boot('PUSH8 1\nPUSH8 0\nDIV\nHALT')
    m.step()
    m.step()
    assert.equal(m.state, 'running')
    m.step()
    expectFault(m, 'DIV_ZERO', 4)
    assert.equal(m.step(), false)
  })

  test('the RET that ends an entry leaves SP = 0, and the firmware carries on at the next tick', () => {
    const { m } = boot(`init:\n${say(1)}PUSH8 5\nPUSH8 0\nRET\nupdate:\n${say(2)}${END}`, {
      entries: { init: 'init', update: 'update' },
    })
    for (let i = 0; i < 6; i++) assert.equal(m.step(), true)
    assert.equal(m.cpu.sp, 0)
    assert.equal(m.cpu.cycles, 6)
    assert.equal(m.state, 'running')
    assert.deepEqual(m.traceLog, ['1'])
    assert.equal(m.tick(0, 0).presented, true)
    assert.deepEqual(m.traceLog, ['1', '2'])
    assert.equal(m.cpu.cycles, 11)
  })

  test('stepping and ticking interleave: every instruction still runs exactly once', () => {
    const program = `${say(1)}${say(2)}${say(3)}${say(4)}${END}`
    const { m } = boot(program)
    for (let i = 0; i < 4; i++) m.step() // PUSH8 1, SYS, DROP, PUSH8 2
    assert.deepEqual(m.traceLog, ['1'])
    assert.equal(m.tick(0, 0).presented, true)
    assert.deepEqual(m.traceLog, ['1', '2', '3', '4'])
    assert.equal(m.cpu.cycles, 14)
  })

  test('steps are not charged to the next tick: it still gets its 500,000 cycles', () => {
    const { m } = boot('l:\nNOP\nJMP l')
    for (let i = 0; i < 10; i++) m.step()
    assert.equal(m.cpu.cycles, 10)
    m.tick(0, 0)
    assert.equal(m.cpu.cycles, 10 + CYCLES_PER_TICK)
    for (let i = 0; i < 3; i++) m.step()
    m.tick(0, 0)
    assert.equal(m.cpu.cycles, 13 + 2 * CYCLES_PER_TICK)
  })

  test('a stepped run and a ticked run of the same program agree', () => {
    const program = `
        ENTER 2
        PUSH8 20
        STORE 0
      top:
        LOAD 0
        LOAD 0
        MUL
        LOAD 1
        ADD
        STORE 1
        LOAD 1
        LOAD 0
        PUSH32 0x9000
        ADD
        SWAP
        ST8
        LOAD 0
        PUSH8 1
        SUB
        DUP
        STORE 0
        JNZ top
        LOAD 1
        SYS trace_int
        HALT`
    const ticked = boot(program).m
    ticked.tick(0, 0)
    const stepped = boot(program).m
    let steps = 0
    while (stepped.step()) steps += 1
    assert.equal(stepped.state, 'halted')
    assert.equal(stepped.cpu.cycles, ticked.cpu.cycles)
    assert.ok(steps === ticked.cpu.cycles || steps === ticked.cpu.cycles - 1, 'one step per instruction')
    assert.deepEqual(stepped.traceLog, ticked.traceLog)
    assert.deepEqual(stepped.traceLog, ['2870']) // 1² + 2² + … + 20²
    assert.deepEqual(stepped.ram.slice(0x9000, 0x9020), ticked.ram.slice(0x9000, 0x9020))
    assert.deepEqual(stackOf(stepped), stackOf(ticked))
  })
})

describe('breakpoints', () => {
  const THREE = `
      ${say(1)}
    second:
      ${say(2)}
    third:
      ${say(3)}
      ${END}`

  test('tick() stops before executing the instruction at a breakpoint', () => {
    const { m, labels } = boot(THREE)
    m.breakpoints.add(labels.second)
    const r = m.tick(0, 0)
    assert.equal(r.presented, false)
    assert.equal(m.paused, true)
    assert.equal(m.state, 'running')
    assert.equal(m.fault, null)
    assert.equal(m.cpu.pc, labels.second)
    assert.equal(m.cpu.cycles, 3)
    assert.deepEqual(m.traceLog, ['1'])
  })

  test('resume() clears paused and the next tick carries on past the breakpoint', () => {
    const { m, labels } = boot(THREE)
    m.breakpoints.add(labels.second)
    m.tick(0, 0)
    m.resume()
    assert.equal(m.paused, false)
    const r = m.tick(0, 0)
    assert.equal(r.presented, true)
    assert.equal(m.paused, false)
    assert.deepEqual(m.traceLog, ['1', '2', '3'])
    assert.equal(m.cpu.cycles, 11, 'a breakpoint costs no cycles')
  })

  test('several breakpoints are hit one after another', () => {
    const { m, labels } = boot(THREE)
    m.breakpoints.add(labels.second)
    m.breakpoints.add(labels.third)
    m.tick(0, 0)
    assert.equal(m.cpu.pc, labels.second)
    m.resume()
    assert.equal(m.tick(0, 0).presented, false)
    assert.equal(m.paused, true)
    assert.equal(m.cpu.pc, labels.third)
    assert.deepEqual(m.traceLog, ['1', '2'])
    m.resume()
    assert.equal(m.tick(0, 0).presented, true)
    assert.deepEqual(m.traceLog, ['1', '2', '3'])
  })

  test('while paused, tick() does not run the program', () => {
    const { m, labels } = boot(THREE)
    m.breakpoints.add(labels.second)
    m.tick(0, 0)
    for (let i = 0; i < 3; i++) {
      assert.equal(m.tick(0, 0).presented, false)
      assert.equal(m.paused, true)
      assert.equal(m.cpu.pc, labels.second)
      assert.equal(m.cpu.cycles, 3)
    }
    assert.deepEqual(m.traceLog, ['1'])
  })

  test('a breakpoint on the very first instruction stops before anything runs', () => {
    const { m } = boot(THREE)
    m.breakpoints.add(0)
    assert.equal(m.tick(0, 0).presented, false)
    assert.equal(m.paused, true)
    assert.equal(m.cpu.cycles, 0)
    assert.equal(m.cpu.pc, 0)
    assert.deepEqual(m.traceLog, [])
    m.resume()
    assert.equal(m.tick(0, 0).presented, true)
    assert.deepEqual(m.traceLog, ['1', '2', '3'])
  })

  test('a breakpoint inside a loop is hit on every pass', () => {
    const { m, labels } = boot(`
        PUSH8 0
      loop:
        PUSH8 1
        ADD
        DUP
        PUSH8 5
        LT
        JNZ loop
        ${T}
        ${END}`)
    m.breakpoints.add(labels.loop)
    const counters = []
    for (let guard = 0; guard < 20; guard++) {
      const r = m.tick(0, 0)
      if (!m.paused) {
        assert.equal(r.presented, true)
        break
      }
      assert.equal(m.cpu.pc, labels.loop)
      counters.push(m.cpu.stack[0])
      m.resume()
    }
    assert.deepEqual(counters, [0, 1, 2, 3, 4])
    assert.deepEqual(m.traceLog, ['5'])
    noFault(m)
  })

  test('a breakpoint on an entry address stops at the start of that entry, every frame', () => {
    const { m, labels } = boot(`init:\n${say(1)}${END}update:\n${say(2)}${END}draw:\n${say(3)}${END}`, {
      entries: { init: 'init', update: 'update', draw: 'draw' },
    })
    m.breakpoints.add(labels.update)
    assert.equal(m.tick(0, 0).presented, false)
    assert.equal(m.paused, true)
    assert.equal(m.cpu.pc, labels.update)
    assert.equal(m.cpu.sp, 0)
    assert.deepEqual(m.traceLog, ['1'])
    m.resume()
    assert.equal(m.tick(0, 0).presented, true)
    assert.deepEqual(m.traceLog, ['1', '2', '3'])
    assert.equal(m.tick(0, 0).presented, false)
    assert.equal(m.paused, true)
    assert.equal(m.cpu.pc, labels.update)
    assert.deepEqual(m.traceLog, ['1', '2', '3'])
  })

  test('removing the breakpoint lets the program run freely again', () => {
    const { m, labels } = boot(`update:\n${say(2)}${END}`, { entries: { update: 'update' } })
    m.breakpoints.add(labels.update)
    m.tick(0, 0)
    assert.equal(m.paused, true)
    m.breakpoints.delete(labels.update)
    m.resume()
    for (let i = 0; i < 3; i++) assert.equal(m.tick(0, 0).presented, true)
    assert.equal(m.paused, false)
    assert.deepEqual(m.traceLog, ['2', '2', '2'])
  })

  test('an address in the middle of an instruction never triggers', () => {
    const { m } = boot(`PUSH32 0x01010101\nDROP\n${say(1)}${END}`)
    for (const inside of [1, 2, 3, 4]) m.breakpoints.add(inside)
    m.breakpoints.add(0x4000) // beyond the code
    assert.equal(m.tick(0, 0).presented, true)
    assert.equal(m.paused, false)
    assert.deepEqual(m.traceLog, ['1'])
  })

  test('a breakpoint reached only on the second tick of a long entry', () => {
    const { m, labels } = boot(`${spin(150000, 'l')}here:\n${say(1)}${END}`)
    m.breakpoints.add(labels.here)
    assert.equal(m.tick(0, 0).presented, false)
    assert.equal(m.paused, false, 'the first tick just ran out of budget')
    assert.equal(m.cpu.cycles, CYCLES_PER_TICK)
    assert.equal(m.tick(0, 0).presented, false)
    assert.equal(m.paused, true)
    assert.equal(m.cpu.pc, labels.here)
    assert.equal(m.cpu.cycles, 600002)
    m.resume()
    assert.equal(m.tick(0, 0).presented, true)
    assert.deepEqual(m.traceLog, ['1'])
  })

  test('step() at a breakpoint executes the instruction it is stopped on', () => {
    const { m, labels } = boot(THREE)
    m.breakpoints.add(labels.second)
    m.tick(0, 0)
    assert.equal(m.cpu.pc, labels.second)
    assert.equal(m.step(), true) // PUSH8 2
    assert.equal(m.cpu.pc, labels.second + 2)
    assert.deepEqual(stackOf(m), [2])
    assert.equal(m.cpu.cycles, 4)
    assert.equal(m.step(), true) // SYS trace_int
    assert.deepEqual(m.traceLog, ['1', '2'])
    m.resume()
    assert.equal(m.tick(0, 0).presented, true)
    assert.deepEqual(m.traceLog, ['1', '2', '3'])
    assert.equal(m.cpu.cycles, 11)
  })

  test('step() does not stop for breakpoints', () => {
    const { m, labels } = boot(THREE)
    m.breakpoints.add(labels.second)
    m.breakpoints.add(labels.third)
    for (let i = 0; i < 9; i++) assert.equal(m.step(), true)
    assert.deepEqual(m.traceLog, ['1', '2', '3'])
    assert.equal(m.cpu.cycles, 9)
  })
})

describe('callStack()', () => {
  const NESTED = `
      PUSH8 10
      PUSH8 20
      PUSH8 30
      CALL f 2
    r1:
      ${say(1)}
      ${END}
    f:
      ENTER 2
      PUSH8 40
      CALL g 1
    r2:
      RET
    g:
      PUSH8 50
      PUSH8 60
      PUSH8 70
      CALL h 3
    r3:
      RET
    h:
      NOP
    inner:
      LOAD 1
      RET`

  test('is empty outside any call', () => {
    const { m } = boot(NESTED)
    assert.deepEqual(m.callStack(), [])
    m.step()
    assert.deepEqual(m.callStack(), [])
    assert.equal(m.cpu.callDepth, 0)
  })

  test('lists return addresses and saved FPs, innermost last', () => {
    const { m, labels } = boot(NESTED)
    m.breakpoints.add(labels.inner)
    m.tick(0, 0)
    assert.equal(m.paused, true)
    // entry FP 0; f: FP 1 (two arguments below SP 3); g: FP 5; h: FP 6
    assert.deepEqual(frames(m), [
      { pc: labels.r1, fp: 0 },
      { pc: labels.r2, fp: 1 },
      { pc: labels.r3, fp: 5 },
    ])
    assert.equal(m.cpu.callDepth, 3)
    assert.equal(m.cpu.fp, 6)
    assert.deepEqual(stackOf(m), [10, 20, 30, 0, 0, 40, 50, 60, 70])
  })

  test('shrinks as the calls return', () => {
    const { m, labels } = boot(NESTED)
    for (const l of ['inner', 'r3', 'r2', 'r1']) m.breakpoints.add(labels[l])
    const depths = []
    const tops = []
    for (let i = 0; i < 4; i++) {
      m.tick(0, 0)
      assert.equal(m.paused, true)
      depths.push(m.callStack().length)
      tops.push(m.cpu.stack[m.cpu.sp - 1])
      assert.equal(m.cpu.callDepth, m.callStack().length)
      m.resume()
    }
    assert.deepEqual(depths, [3, 2, 1, 0])
    // h returns its local 1 (60) and each caller passes it on
    assert.deepEqual(tops, [70, 60, 60, 60])
    assert.equal(m.tick(0, 0).presented, true)
    assert.deepEqual(m.traceLog, ['1'])
  })
})

describe('pixel()', () => {
  test('reads the colour index in VRAM at every screen position', () => {
    const { m } = boot(END)
    const rng = prng(0x91e1)
    for (let a = 0; a < 0x3000; a++) m.ram[a] = rng.below(256)
    for (let y = 0; y < SCREEN_H; y++) {
      for (let x = 0; x < SCREEN_W; x++) {
        const byte = m.ram[y * 96 + (x >> 1)]
        const expected = x % 2 === 0 ? byte & 0x0f : byte >> 4
        if (m.pixel(x, y) !== expected) assert.fail(`pixel(${x}, ${y}) is ${m.pixel(x, y)}, VRAM says ${expected}`)
      }
    }
  })

  test('is 0 off screen, whatever the neighbouring memory holds', () => {
    const { m } = boot(END, { sprites: new Uint8Array(8192).fill(0xff) })
    m.ram.fill(0xff, 0, 0x3000)
    assert.equal(m.pixel(0, 0), 15)
    assert.equal(m.pixel(191, 127), 15)
    for (const [x, y] of [
      [-1, 0],
      [0, -1],
      [192, 0], // would be the first pixel of the next row
      [0, 128], // would be the first byte of the sprite sheet
      [191, 128],
      [192, 127],
      [-1, -1],
      [1000, 1000],
      [-1000, 5],
      [5, -1000],
      [65536, 0],
      [0, 65536],
    ]) {
      assert.equal(m.pixel(x, y), 0, `pixel(${x}, ${y})`)
    }
  })

  test('follows VRAM immediately, not the last presented frame', () => {
    const { m } = boot('PUSH16 0xB4\nSTG8 0x0000\nl:\nJMP l')
    assert.equal(m.pixel(0, 0), 0)
    assert.equal(m.tick(0, 0).presented, false)
    assert.equal(m.pixel(0, 0), 4)
    assert.equal(m.pixel(1, 0), 11)
    assert.equal(m.front[0], 0)
    m.ram[0] = 0x21
    assert.equal(m.pixel(0, 0), 1)
    assert.equal(m.pixel(1, 0), 2)
  })
})

describe('the live cpu view', () => {
  test('cpu fields track the machine without being re-read through a method', () => {
    const { m } = boot('PUSH8 5\nPUSH8 6\nl:\nJMP l')
    assert.equal(m.cpu.cycles, 0)
    m.tick(0, 0)
    assert.equal(m.cpu.cycles, CYCLES_PER_TICK)
    assert.equal(m.cpu.sp, 2)
    assert.deepEqual([...m.cpu.stack.subarray(0, 2)], [5, 6])
    m.tick(0, 0)
    assert.equal(m.cpu.cycles, 2 * CYCLES_PER_TICK)
    assert.equal(typeof m.cpu.pc, 'number')
    assert.equal(typeof m.cpu.fp, 'number')
    assert.equal(typeof m.cpu.callDepth, 'number')
  })

  test('cycles count instructions since boot and start again at reset', () => {
    const { m } = boot(`update:\n${say(1)}${END}`, { entries: { update: 'update' } })
    for (let i = 0; i < 7; i++) m.tick(0, 0)
    assert.equal(m.cpu.cycles, 35)
    m.reset()
    assert.equal(m.cpu.cycles, 0)
    m.tick(0, 0)
    assert.equal(m.cpu.cycles, 5)
  })
})
