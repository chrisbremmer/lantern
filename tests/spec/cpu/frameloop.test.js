// Black-box tests: the frame loop (docs/spec/01-machine.md §3).
//
//   tick: grant 500,000 cycles; run until the budget is used up or a frame is presented
//   sequence: init (once) → [ latch input → update → draw → present ] → repeat
//   present: VRAM → front buffer, snapshot PALETTE, FRAME += 1, end of the tick's work
//
// All drawing here is done by storing bytes into VRAM, so nothing depends on the GPU.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { CYCLES_PER_TICK, NO_ENTRY } from '../../../src/spec/isa.js'
import { REG, DEFAULT_PALETTE, SCREEN_W, SCREEN_H } from '../../../src/spec/memory.js'
import { Machine, boot, noFault, rd32, rdU32, spin, spinCycles, prng, END } from './util.js'

const T = 'SYS trace_int\nDROP\n'
const say = (n) => `PUSH8 ${n}\n${T}`
const BUDGET = CYCLES_PER_TICK

/** Tick with a list of [buttons0, buttons1] pairs (or plain numbers for pad 1). */
function tickAll(m, inputs) {
  return inputs.map((b) => (Array.isArray(b) ? m.tick(b[0], b[1]) : m.tick(b, 0)).presented)
}

describe('constants', () => {
  test('the budget is 500,000 cycles per tick', () => {
    assert.equal(CYCLES_PER_TICK, 500000)
    assert.equal(NO_ENTRY, 0xffff)
  })
})

describe('entry order', () => {
  const ALL = `
    init:
      ${say(1)}${END}
    update:
      ${say(2)}${END}
    draw:
      ${say(3)}${END}`

  test('init once, then update and draw every frame, one frame per tick', () => {
    const { m } = boot(ALL, { entries: { init: 'init', update: 'update', draw: 'draw' } })
    assert.deepEqual(m.traceLog, [], 'nothing runs before the first tick')
    assert.deepEqual(tickAll(m, [0, 0, 0]), [true, true, true])
    noFault(m)
    assert.deepEqual(m.traceLog, ['1', '2', '3', '2', '3', '2', '3'])
  })

  test('exact cycle counts: 5 instructions per entry', () => {
    const { m } = boot(ALL, { entries: { init: 'init', update: 'update', draw: 'draw' } })
    assert.equal(m.cpu.cycles, 0)
    m.tick(0, 0)
    assert.equal(m.cpu.cycles, 15)
    m.tick(0, 0)
    assert.equal(m.cpu.cycles, 25)
    m.tick(0, 0)
    assert.equal(m.cpu.cycles, 35)
  })

  const combos = [
    [{ init: 'init' }, ['1'], 5, 0],
    [{ update: 'update' }, ['2', '2', '2'], 5, 5],
    [{ draw: 'draw' }, ['3', '3', '3'], 5, 5],
    [{ update: 'update', draw: 'draw' }, ['2', '3', '2', '3', '2', '3'], 10, 10],
    [{ init: 'init', update: 'update' }, ['1', '2', '2', '2'], 10, 5],
    [{ init: 'init', draw: 'draw' }, ['1', '3', '3', '3'], 10, 5],
    [{}, [], 0, 0],
  ]
  for (const [entries, expected, firstTick, laterTicks] of combos) {
    const name = Object.keys(entries).join(' + ') || 'no entries at all'
    test(`absent entries are skipped: ${name}`, () => {
      const { m } = boot(ALL, { entries })
      assert.deepEqual(tickAll(m, [0, 0, 0]), [true, true, true])
      noFault(m)
      assert.equal(m.state, 'running')
      assert.deepEqual(m.traceLog, expected)
      assert.equal(m.cpu.cycles, firstTick + 2 * laterTicks)
      assert.equal(rd32(m.ram, REG.FRAME), 3)
    })
  }

  test('a ROM with empty code and no entries presents a frame every tick', () => {
    const m = new Machine()
    m.load({ code: new Uint8Array(0), entries: { init: NO_ENTRY, update: NO_ENTRY, draw: NO_ENTRY } })
    for (let i = 1; i <= 4; i++) {
      assert.equal(m.tick(0, 0).presented, true)
      assert.equal(rd32(m.ram, REG.FRAME), i)
    }
    assert.equal(m.cpu.cycles, 0)
    assert.equal(m.state, 'running')
  })

  test('tick() returns an object with a boolean `presented`, and buttons default to none', () => {
    const { m } = boot(ALL, { entries: { update: 'update' } })
    const r = m.tick()
    assert.equal(typeof r, 'object')
    assert.equal(r.presented, true)
    assert.equal(m.ram[REG.BTN0], 0)
    assert.equal(m.ram[REG.BTN1], 0)
  })

  test('every entry starts with SP = 0 and FP = 0', () => {
    // each entry pushes a marker and reads local 0: it must see its own marker
    const body = (n) => `PUSH8 ${n}\nLOAD 0\n${T}PUSH8 ${n}\nPUSH8 ${n}\n${END}`
    const { m } = boot(`init:\n${body(1)}update:\n${body(2)}draw:\n${body(3)}`, {
      entries: { init: 'init', update: 'update', draw: 'draw' },
    })
    tickAll(m, [0, 0])
    noFault(m)
    assert.deepEqual(m.traceLog, ['1', '2', '3', '2', '3'])
    assert.equal(m.cpu.sp, 0)
    assert.equal(m.cpu.fp, 0)
    assert.equal(m.cpu.callDepth, 0)
  })

  test('state set up by init is still there in update and draw', () => {
    const { m } = boot(
      `
      init:
        PUSH16 1000
        STG32 0x8000
        ${END}
      update:
        LDG32 0x8000
        PUSH8 1
        ADD
        STG32 0x8000
        ${END}
      draw:
        LDG32 0x8000
        ${T}
        ${END}`,
      { entries: { init: 'init', update: 'update', draw: 'draw' } }
    )
    tickAll(m, [0, 0, 0])
    assert.deepEqual(m.traceLog, ['1001', '1002', '1003'])
  })
})

describe('the cycle budget', () => {
  test('an endless loop uses exactly 500,000 cycles per tick and never presents', () => {
    const { m } = boot('l:\nJMP l')
    for (let i = 1; i <= 3; i++) {
      assert.equal(m.tick(0, 0).presented, false)
      assert.equal(m.cpu.cycles, i * BUDGET)
      assert.equal(m.state, 'running')
    }
    assert.equal(rd32(m.ram, REG.FRAME), 0)
  })

  test('the spin() helper costs 4n + 2 cycles', () => {
    const { m } = boot(spin(1000, 'l') + 'HALT')
    m.tick(0, 0)
    assert.equal(m.cpu.cycles, spinCycles(1000) + 1)
  })

  test('init of 499,999 cycles: the frame is presented in the first tick', () => {
    // spin(124998) = 499,994 cycles, + 3 NOPs + PUSH8 + RET = 499,999
    const { m } = boot(spin(124998, 'l') + 'NOP\nNOP\nNOP\n' + END)
    assert.equal(m.tick(0, 0).presented, true)
    assert.equal(m.cpu.cycles, 499999)
    assert.equal(rd32(m.ram, REG.FRAME), 1)
  })

  test('init of 500,004 cycles: suspended after 500,000, finished in the second tick', () => {
    const { m } = boot(spin(125000, 'l') + END)
    assert.equal(m.tick(0, 0).presented, false)
    assert.equal(m.cpu.cycles, BUDGET)
    assert.equal(m.state, 'running')
    assert.equal(rd32(m.ram, REG.FRAME), 0)
    assert.equal(m.tick(0, 0).presented, true)
    assert.equal(m.cpu.cycles, 500004)
    assert.equal(rd32(m.ram, REG.FRAME), 1)
    assert.equal(m.tick(0, 0).presented, true)
    assert.equal(m.cpu.cycles, 500004)
  })

  test('init of exactly 500,000 cycles uses the whole budget: the frame comes on the next tick', () => {
    // "Run until the budget is used up or a frame is presented": when the last cycle of
    // the budget is the RET that ends init, the budget is used up before the present.
    // spin(124999) = 499,998 cycles, + PUSH8 + RET = 500,000
    const { m } = boot(spin(124999, 'l') + END)
    assert.equal(m.tick(0, 0).presented, false)
    assert.equal(m.cpu.cycles, BUDGET)
    assert.equal(rd32(m.ram, REG.FRAME), 0)
    assert.equal(m.tick(0, 0).presented, true)
    assert.equal(m.cpu.cycles, BUDGET)
    assert.equal(rd32(m.ram, REG.FRAME), 1)
  })

  test('a slow update spreads one frame over three ticks, with exact cycle counts', () => {
    // init: 2 cycles. update: spin(300000) + PUSH8 + RET = 1,200,004 cycles. no draw.
    const { m } = boot(`init:\n${END}update:\n${spin(300000, 'l')}${END}`, {
      entries: { init: 'init', update: 'update' },
    })
    const seen = []
    for (let i = 0; i < 7; i++) {
      const r = m.tick(0, 0)
      seen.push([r.presented, m.cpu.cycles, rd32(m.ram, REG.FRAME)])
    }
    noFault(m)
    assert.deepEqual(seen, [
      [false, 500000, 0], // init (2) + 499,998 of update
      [false, 1000000, 0],
      [true, 1200006, 1], // the remaining 200,006; the tick ends at the present
      [false, 1700006, 1], // fresh budget, second update
      [false, 2200006, 1],
      [true, 2400010, 2],
      [false, 2900010, 2],
    ])
  })

  test('budget that a tick did not use is not carried over', () => {
    // frame 0 is short; from frame 1 on, update never returns
    const { m } = boot(
      `
      update:
        LDG32 ${REG.FRAME}
        JZ short
      forever:
        JMP forever
      short:
        ${END}`,
      { entries: { update: 'update' } }
    )
    assert.equal(m.tick(0, 0).presented, true)
    assert.equal(m.cpu.cycles, 4)
    assert.equal(m.tick(0, 0).presented, false)
    assert.equal(m.cpu.cycles, 4 + BUDGET)
    assert.equal(m.tick(0, 0).presented, false)
    assert.equal(m.cpu.cycles, 4 + 2 * BUDGET)
  })

  test('at most one present per tick, however short the frame', () => {
    const { m } = boot(`update:\n${say(1)}${END}`, { entries: { update: 'update' } })
    for (let i = 1; i <= 10; i++) {
      assert.equal(m.tick(0, 0).presented, true)
      assert.equal(m.traceLog.length, i)
      assert.equal(m.cpu.cycles, 5 * i)
    }
  })

  test('update and draw share one budget: a frame can be suspended inside draw', () => {
    // update: spin(100000) + 2 = 400,004. draw: trace + spin(50000) + 2 = 200,007.
    const { m } = boot(
      `
      update:
        ${spin(100000, 'a')}${END}
      draw:
        ${say(9)}${spin(50000, 'b')}${END}`,
      { entries: { update: 'update', draw: 'draw' } }
    )
    assert.equal(m.tick(0, 0).presented, false)
    assert.equal(m.cpu.cycles, BUDGET)
    assert.deepEqual(m.traceLog, ['9'], 'draw had already started')
    assert.equal(m.tick(0, 0).presented, true)
    assert.equal(m.cpu.cycles, 400004 + 200007)
    assert.deepEqual(m.traceLog, ['9'])
  })

  test('a suspended entry resumes exactly where it stopped: registers and stack survive', () => {
    const { m, labels } = boot(`
        PUSH8 11
        PUSH8 22
        CALL f 1
        HALT
      f:
        ENTER 1
        PUSH8 33
      stay:
        JMP stay`)
    m.tick(0, 0)
    const snapshot = () => ({
      pc: m.cpu.pc,
      sp: m.cpu.sp,
      fp: m.cpu.fp,
      depth: m.cpu.callDepth,
      stack: [...m.cpu.stack.subarray(0, m.cpu.sp)],
    })
    const expected = { pc: labels.stay, sp: 4, fp: 1, depth: 1, stack: [11, 22, 0, 33] }
    assert.deepEqual(snapshot(), expected)
    assert.equal(m.cpu.cycles, BUDGET)
    m.tick(0, 0)
    assert.deepEqual(snapshot(), expected)
    assert.equal(m.cpu.cycles, 2 * BUDGET)
  })

  test('a long computation gives the same answer however many ticks it takes', () => {
    // sum of i*i for i = 1..200000, wrapping; about 2.4 million cycles
    const { m } = boot(`
        ENTER 2
        PUSH32 200000
        STORE 0
      top:
        LOAD 0
        LOAD 0
        MUL
        LOAD 1
        ADD
        STORE 1
        LOAD 0
        PUSH8 1
        SUB
        DUP
        STORE 0
        JNZ top
        LOAD 1
        ${T}
        ${END}`)
    let ticks = 0
    while (!m.tick(0, 0).presented) {
      ticks += 1
      assert.ok(ticks < 20, 'the loop should finish')
    }
    noFault(m)
    let sum = 0n
    for (let i = 1n; i <= 200000n; i++) sum += i * i
    assert.deepEqual(m.traceLog, [String(Number(BigInt.asIntN(32, sum)))])
    // 3 to set up, 12 per iteration, 5 at the end
    const total = 3 + 12 * 200000 + 5
    assert.equal(m.cpu.cycles, total)
    assert.equal(ticks, Math.floor(total / BUDGET))
  })
})

describe('the FRAME register', () => {
  test('is 0 during init and the first update and draw, then counts presents', () => {
    const body = `SYS frame\n${T}LDG32 ${REG.FRAME}\n${T}${END}`
    const { m } = boot(`init:\n${body}update:\n${body}draw:\n${body}`, {
      entries: { init: 'init', update: 'update', draw: 'draw' },
    })
    tickAll(m, [0, 0, 0])
    assert.deepEqual(m.traceLog, ['0', '0', '0', '0', '0', '0', '1', '1', '1', '1', '2', '2', '2', '2'])
    assert.equal(rdU32(m.ram, REG.FRAME), 3)
  })

  test('does not advance on ticks that present nothing', () => {
    const { m } = boot(`update:\n${spin(300000, 'l')}${END}`, { entries: { update: 'update' } })
    const frames = []
    for (let i = 0; i < 6; i++) {
      m.tick(0, 0)
      frames.push(rd32(m.ram, REG.FRAME))
    }
    assert.deepEqual(frames, [0, 0, 1, 1, 1, 2])
  })

  test('is plain memory: a program can overwrite it and the firmware keeps counting from there', () => {
    const { m } = boot(`PUSH32 1000\nSTG32 ${REG.FRAME}\n${END}`)
    m.tick(0, 0)
    assert.equal(rd32(m.ram, REG.FRAME), 1001)
    m.tick(0, 0)
    assert.equal(rd32(m.ram, REG.FRAME), 1002)
  })

  test('is unsigned 32-bit: it wraps from 0xFFFFFFFF to 0, and frame() returns the raw cell', () => {
    const { m } = boot(`init:\nPUSH32 0x7FFFFFFF\nSTG32 ${REG.FRAME}\n${END}update:\nSYS frame\n${T}${END}`, {
      entries: { init: 'init', update: 'update' },
    })
    tickAll(m, [0, 0])
    assert.deepEqual(m.traceLog, ['2147483647', '-2147483648'])
    assert.equal(rdU32(m.ram, REG.FRAME), 0x80000001)

    const w = boot(`PUSH32 0xFFFFFFFE\nSTG32 ${REG.FRAME}\n${END}`).m
    w.tick(0, 0)
    assert.equal(rdU32(w.ram, REG.FRAME), 0xffffffff)
    w.tick(0, 0)
    assert.equal(rdU32(w.ram, REG.FRAME), 0)
    w.tick(0, 0)
    assert.equal(rdU32(w.ram, REG.FRAME), 1)
  })
})

describe('input latch', () => {
  const regs = (m) => [m.ram[REG.BTN0], m.ram[REG.BTN1], m.ram[REG.BTN0_PREV], m.ram[REG.BTN1_PREV]]
  const NOTHING = `update:\n${END}`

  test('each frame: PREV = current, then current = the buttons passed to this tick', () => {
    const { m } = boot(NOTHING, { entries: { update: 'update' } })
    assert.deepEqual(regs(m), [0, 0, 0, 0])
    m.tick(0x11, 0x22)
    assert.deepEqual(regs(m), [0x11, 0x22, 0, 0])
    m.tick(0x33, 0x44)
    assert.deepEqual(regs(m), [0x33, 0x44, 0x11, 0x22])
    m.tick(0, 0x7f)
    assert.deepEqual(regs(m), [0, 0x7f, 0x33, 0x44])
    m.tick(0, 0)
    assert.deepEqual(regs(m), [0, 0, 0, 0x7f])
  })

  test('only the low 7 bits of each pad are kept', () => {
    const { m } = boot(NOTHING, { entries: { update: 'update' } })
    m.tick(0xff, 0x180)
    assert.deepEqual(regs(m), [0x7f, 0x00, 0, 0])
    m.tick(0x1d5, 0xaa)
    assert.deepEqual(regs(m), [0x55, 0x2a, 0x7f, 0x00])
  })

  test('the latch happens even when there is no update entry', () => {
    const { m } = boot(`draw:\n${END}`, { entries: { draw: 'draw' } })
    m.tick(5, 6)
    assert.deepEqual(regs(m), [5, 6, 0, 0])
    m.tick(7, 8)
    assert.deepEqual(regs(m), [7, 8, 5, 6])
    const none = new Machine()
    none.load({ code: new Uint8Array(0), entries: { init: NO_ENTRY, update: NO_ENTRY, draw: NO_ENTRY } })
    none.tick(1, 2)
    none.tick(3, 4)
    assert.deepEqual(regs(none), [3, 4, 1, 2])
  })

  test('init runs before the first latch: it sees no buttons', () => {
    const peekPads = `LDG8 ${REG.BTN0}\n${T}LDG8 ${REG.BTN1}\n${T}${END}`
    const { m } = boot(`init:\n${peekPads}update:\n${peekPads}`, {
      entries: { init: 'init', update: 'update' },
    })
    m.tick(0x55, 0x2a)
    assert.deepEqual(m.traceLog, ['0', '0', '85', '42'])
  })

  test('buttons passed while init is still running are not latched', () => {
    const { m } = boot(`init:\n${spin(125000, 'l')}${END}update:\n${END}`, {
      entries: { init: 'init', update: 'update' },
    })
    assert.equal(m.tick(0x01, 0x02).presented, false)
    assert.deepEqual(regs(m), [0, 0, 0, 0])
    assert.equal(m.tick(0x04, 0x08).presented, true)
    assert.deepEqual(regs(m), [0x04, 0x08, 0, 0])
  })

  test('a frame keeps the buttons of the tick it started on, however long it runs', () => {
    // update reads BTN0 at its start and again after 1.2 million cycles
    const { m } = boot(
      `
      update:
        LDG8 ${REG.BTN0}
        ${T}
        ${spin(300000, 'l')}
        LDG8 ${REG.BTN0}
        ${T}
        LDG8 ${REG.BTN0_PREV}
        ${T}
        ${END}`,
      { entries: { update: 'update' } }
    )
    const seen = []
    for (const b of [1, 2, 3, 4, 5, 6, 7]) {
      const r = m.tick(b, b + 8)
      seen.push([r.presented, ...regs(m)])
    }
    assert.deepEqual(seen, [
      [false, 1, 9, 0, 0], // frame 1 starts: latch tick 1
      [false, 1, 9, 0, 0],
      [true, 1, 9, 0, 0], // frame 1 presented; the tick ends, no new latch
      [false, 4, 12, 1, 9], // frame 2 starts: latch tick 4
      [false, 4, 12, 1, 9],
      [true, 4, 12, 1, 9],
      [false, 7, 15, 4, 12],
    ])
    assert.deepEqual(m.traceLog, ['1', '1', '0', '4', '4', '1', '7'])
  })

  test('the registers are plain memory between latches', () => {
    // update scribbles on all four; the next latch copies the scribble into PREV
    const { m } = boot(
      `
      update:
        PUSH8 0x7F
        STG8 ${REG.BTN0}
        PUSH8 0x40
        STG8 ${REG.BTN1}
        PUSH8 0x11
        STG8 ${REG.BTN0_PREV}
        ${END}`,
      { entries: { update: 'update' } }
    )
    m.tick(1, 2)
    assert.deepEqual(regs(m), [0x7f, 0x40, 0x11, 0])
    m.tick(3, 4)
    assert.deepEqual(regs(m), [0x7f, 0x40, 0x11, 0x40], 'PREV took the scribbled values, then update ran again')
  })
})

describe('present', () => {
  test('front is a 192 × 128 array of colour indices, unpacked from VRAM (even x = low nibble)', () => {
    const { m } = boot(`
      PUSH8 0x21
      STG8 0x0000
      PUSH16 0xA5
      STG8 ${3 * 96 + 5}
      PUSH16 0xF7
      STG8 0x2FFF
      ${END}`)
    assert.equal(m.front.length, SCREEN_W * SCREEN_H)
    assert.ok(m.front instanceof Uint8Array)
    m.tick(0, 0)
    noFault(m)
    const at = (x, y) => m.front[y * SCREEN_W + x]
    assert.deepEqual([at(0, 0), at(1, 0), at(2, 0)], [1, 2, 0])
    assert.deepEqual([at(9, 3), at(10, 3), at(11, 3), at(12, 3)], [0, 5, 10, 0])
    assert.deepEqual([at(189, 127), at(190, 127), at(191, 127)], [0, 7, 15])
    assert.equal(m.front.reduce((n, c) => n + (c !== 0 ? 1 : 0), 0), 6)
  })

  test('the whole screen is copied: a pseudo-random VRAM image', () => {
    const { m } = boot(END)
    const rng = prng(0x5c4ee7)
    for (let a = 0; a < 0x3000; a++) m.ram[a] = rng.below(256)
    const expected = new Uint8Array(SCREEN_W * SCREEN_H)
    for (let y = 0; y < SCREEN_H; y++) {
      for (let x = 0; x < SCREEN_W; x++) {
        const byte = m.ram[y * 96 + (x >> 1)]
        expected[y * SCREEN_W + x] = x % 2 === 0 ? byte & 15 : byte >> 4
      }
    }
    assert.equal(m.tick(0, 0).presented, true)
    assert.deepEqual(m.front, expected)
    assert.ok(m.front.every((c) => c < 16))
  })

  test('front is a copy: it does not follow VRAM until the next present', () => {
    const { m } = boot(END)
    m.tick(0, 0)
    assert.equal(m.front[0], 0)
    m.ram[0] = 0x0c
    assert.equal(m.pixel(0, 0), 12)
    assert.equal(m.front[0], 0)
    m.tick(0, 0)
    assert.equal(m.front[0], 12)
  })

  test('nothing is copied on a tick that does not present', () => {
    // frame 0 paints pixel (0,0) with 3; frame 1 paints it 9 and then takes three ticks
    const { m } = boot(
      `
      update:
        LDG32 ${REG.FRAME}
        JNZ second
        PUSH8 3
        STG8 0x0000
        ${END}
      second:
        PUSH8 9
        STG8 0x0000
        PUSH8 0x40
        STG8 ${REG.PALETTE}
        ${spin(300000, 'l')}
        ${END}`,
      { entries: { update: 'update' } }
    )
    assert.equal(m.tick(0, 0).presented, true)
    assert.equal(m.front[0], 3)
    const firstRed = DEFAULT_PALETTE[0][0]
    assert.equal(m.frontPalette[0], firstRed)
    for (let i = 0; i < 2; i++) {
      assert.equal(m.tick(0, 0).presented, false)
      assert.equal(m.pixel(0, 0), 9, 'VRAM already has the new pixel')
      assert.equal(m.front[0], 3, 'the front buffer does not')
      assert.equal(m.ram[REG.PALETTE], 0x40)
      assert.equal(m.frontPalette[0], firstRed)
    }
    assert.equal(m.tick(0, 0).presented, true)
    assert.equal(m.front[0], 9)
    assert.equal(m.frontPalette[0], 0x40)
  })

  test('frontPalette is the 48 PALETTE bytes at the last present', () => {
    const { m } = boot(
      `
      update:
        LDG32 ${REG.FRAME}
        JZ skip
        PUSH8 1
        STG8 ${REG.PALETTE + 3}
        PUSH8 2
        STG8 ${REG.PALETTE + 4}
        PUSH8 3
        STG8 ${REG.PALETTE + 47}
      skip:
        ${END}`,
      { entries: { update: 'update' } }
    )
    assert.ok(m.frontPalette instanceof Uint8Array)
    assert.equal(m.frontPalette.length, 48)
    m.tick(0, 0)
    assert.deepEqual([...m.frontPalette], DEFAULT_PALETTE.flat())
    m.tick(0, 0)
    const changed = DEFAULT_PALETTE.flat()
    changed[3] = 1
    changed[4] = 2
    changed[47] = 3
    assert.deepEqual([...m.frontPalette], changed)
    // a host-side poke after the present is not in the snapshot
    m.ram[REG.PALETTE] = 0xee
    assert.equal(m.frontPalette[0], changed[0])
  })

  test('the screen is not cleared between frames', () => {
    const { m } = boot(
      `
      update:
        LDG32 ${REG.FRAME}
        PUSH8 1
        ADD
        LDG32 ${REG.FRAME}
        SWAP
        ST8
        ${END}`,
      { entries: { update: 'update' } }
    )
    // frame n stores n + 1 into VRAM byte n
    tickAll(m, [0, 0, 0])
    assert.deepEqual([...m.ram.subarray(0, 4)], [1, 2, 3, 0])
    assert.deepEqual([...m.front.subarray(0, 6)], [1, 0, 2, 0, 3, 0])
  })
})
