// The firmware: boot state, the frame loop, input latching, the cycle budget
// (docs/spec/01-machine.md §1 and §3).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CYCLES_PER_TICK, NO_ENTRY } from '../../../src/spec/isa.js'
import { REG, MEM, DEFAULT_PALETTE, DEFAULT_SEED } from '../../../src/spec/memory.js'
import { Machine } from '../../../src/machine/machine.js'
import { assemble } from '../../../src/asm/assembler.js'
import { bootAsm, runAsm, romFromAsm, peek32, spyApu, spyGpu, END, T } from './util.js'

const trace = (n) => `PUSH8 ${n}\n${T}`
const THREE = `
  init:
    ${trace(1)}
    ${END}
  update:
    ${trace(2)}
    ${END}
  draw:
    ${trace(3)}
    ${END}`

/** A loop of exactly 6 instructions per iteration, counting local 0 down from n. */
const spin = (n) => `
    PUSH32 ${n}
    STORE 0
  spin_${n}:
    LOAD 0
    PUSH8 1
    SUB
    DUP
    STORE 0
    JNZ spin_${n}`

// ---------------------------------------------------------------------------
// Boot state

test('boot: RAM is zero except for the documented register defaults', () => {
  const { m } = bootAsm(END, { spy: true })
  const expected = new Uint8Array(65536)
  DEFAULT_PALETTE.forEach(([r, g, b], i) => expected.set([r, g, b], REG.PALETTE + i * 3))
  for (let i = 0; i < 16; i++) expected[REG.REMAP + i] = i
  expected[REG.CLIP_W] = 192
  expected[REG.CLIP_H] = 128
  expected.set([0x74, 0x6e, 0x61, 0x6c], REG.RNG) // 0x6C616E74, little-endian
  assert.deepEqual(m.ram, expected)
  assert.equal(m.ram.length, 65536)
  assert.equal(m.state, 'running')
  assert.equal(m.fault, null)
  assert.equal(m.paused, false)
  assert.deepEqual(m.traceLog, [])
  assert.deepEqual({ pc: m.cpu.pc, sp: m.cpu.sp, fp: m.cpu.fp, cycles: m.cpu.cycles, callDepth: m.cpu.callDepth }, { pc: 0, sp: 0, fp: 0, cycles: 0, callDepth: 0 })
  assert.equal(m.front.length, 192 * 128)
  assert.ok(m.front.every((c) => c === 0))
  assert.deepEqual([...m.frontPalette], DEFAULT_PALETTE.flat())
  assert.deepEqual(m.gpu.calls, [['reset']])
  assert.deepEqual(m.apu.calls, [['reset']])
})

test('boot: ROM sections are copied to their regions; short sections are zero-padded', () => {
  const sprites = new Uint8Array(8192).fill(0x12)
  const flags = Uint8Array.from([1, 2, 3])
  const map = new Uint8Array(8192)
  map[8191] = 0x77
  const audio = new Uint8Array(3584).fill(0xff)
  const data = Uint8Array.from([9, 8, 7, 6])
  const { m } = bootAsm(END, { spy: true, rom: { sprites, flags, map, audio, data } })
  assert.equal(m.ram[MEM.VRAM + 0x2fff], 0)
  assert.equal(m.ram[MEM.SPRITES], 0x12)
  assert.equal(m.ram[MEM.SPRITES + 8191], 0x12)
  assert.deepEqual([...m.ram.subarray(MEM.FLAGS, MEM.FLAGS + 4)], [1, 2, 3, 0])
  assert.equal(m.ram[MEM.MAP + 8191], 0x77)
  assert.equal(m.ram[MEM.MAP], 0)
  assert.equal(m.ram[MEM.AUDIO], 0xff)
  assert.equal(m.ram[MEM.AUDIO + 3583], 0xff)
  assert.deepEqual([...m.ram.subarray(0x8000, 0x8005)], [9, 8, 7, 6, 0])
  assert.equal(m.ram[REG.PALETTE], DEFAULT_PALETTE[0][0], 'registers are set after the copies')
  assert.equal(m.rom.data, data, 'machine.rom is the installed ROM object')
})

test('boot: the seed option sets RNG; 0 and missing mean the default', () => {
  const rng = (opts) => peek32(bootAsm(END, opts).m, REG.RNG) >>> 0
  assert.equal(rng({}), DEFAULT_SEED)
  assert.equal(rng({ seed: 0 }), DEFAULT_SEED)
  assert.equal(rng({ seed: 1 }), 1)
  assert.equal(rng({ seed: 0xdeadbeef }), 0xdeadbeef)
  assert.equal(rng({ seed: -1 }), 0xffffffff)
})

test('boot: host save bytes appear in SAVE on load; reset keeps SAVE as it is', () => {
  const save = new Uint8Array(64).map((_, i) => i + 1)
  const { m } = bootAsm(`PUSH8 77\nSTG8 0x7190\n${END}`, { save })
  assert.deepEqual([...m.ram.subarray(REG.SAVE, REG.SAVE + 64)], [...save])
  m.tick(0, 0)
  assert.equal(m.ram[REG.SAVE], 77)
  m.ram[REG.SAVE + 63] = 200
  m.reset()
  assert.equal(m.ram[REG.SAVE], 77, 'reset keeps what the program stored')
  assert.equal(m.ram[REG.SAVE + 63], 200)
  assert.equal(m.ram[REG.SAVE + 1], 2)
  // loading again starts from the host-supplied bytes
  m.load(romFromAsm(END).rom)
  assert.deepEqual([...m.ram.subarray(REG.SAVE, REG.SAVE + 64)], [...save])
  // a short save array is zero-padded; no save means zeros
  const short = bootAsm(END, { save: Uint8Array.from([5, 6]) }).m
  assert.deepEqual([...short.ram.subarray(REG.SAVE, REG.SAVE + 4)], [5, 6, 0, 0])
  assert.ok(bootAsm(END).m.ram.subarray(REG.SAVE, REG.SAVE + 64).every((b) => b === 0))
})

test('reset: reboots the ROM from scratch', () => {
  const data = Uint8Array.from([5])
  const { m } = bootAsm(
    `init:
       LDG8 0x8000
       ${T}
       PUSH8 99
       STG8 0x8000
       PUSH8 3
       STG8 0x0000
       PUSH8 1
       PUSH8 0
       DIV`,
    { rom: { data }, seed: 42 }
  )
  m.tick(1, 2)
  assert.equal(m.state, 'fault')
  assert.equal(m.ram[0x8000], 99)
  m.reset()
  assert.equal(m.state, 'running')
  assert.equal(m.fault, null)
  assert.deepEqual(m.traceLog, [])
  assert.equal(m.cpu.cycles, 0)
  assert.equal(m.cpu.sp, 0)
  assert.equal(m.ram[0x8000], 5, 'program data is copied again')
  assert.equal(m.ram[0x0000], 0, 'VRAM is cleared')
  assert.equal(peek32(m, REG.RNG), 42)
  assert.equal(peek32(m, REG.FRAME), 0)
  m.tick(0, 0)
  assert.deepEqual(m.traceLog, ['5'], 'init runs again')
})

test('reset: the front buffer is cleared and the trace log starts empty', () => {
  const { m } = bootAsm(`PUSH8 0x55\nSTG8 0x0000\n${trace(1)}${END}`)
  m.tick(0, 0)
  const oldLog = m.traceLog
  const shown = m.front
  assert.equal(m.front[0], 5)
  m.reset()
  assert.equal(m.front[0], 0)
  assert.equal(shown[0], 5, 'a frame taken before the reset is left alone')
  assert.deepEqual(m.traceLog, [])
  assert.deepEqual(oldLog, ['1'], 'a log taken before the reset is not emptied behind the host’s back')
})

test('before any ROM is loaded the machine is halted and tick/reset/step are harmless', () => {
  const m = new Machine()
  assert.equal(m.state, 'halted')
  assert.equal(m.rom, null)
  assert.deepEqual(m.tick(0, 0), { presented: false })
  m.reset()
  assert.equal(m.step(), false)
  assert.equal(m.state, 'halted')
  assert.equal(m.pixel(0, 0), 0)
  assert.deepEqual(m.callStack(), [])
})

test('load: rejects malformed ROM objects with a plain Error', () => {
  const m = new Machine()
  const entries = { init: 0, update: NO_ENTRY, draw: NO_ENTRY }
  const code = assemble(END).code
  assert.throws(() => m.load(null), Error)
  assert.throws(() => m.load({ entries }), /code/)
  assert.throws(() => m.load({ code }), /entries/)
  assert.throws(() => m.load({ code: new Uint8Array(65537), entries }), /65536|65,536/)
  assert.throws(() => m.load({ code, entries: { init: 70000, update: NO_ENTRY, draw: NO_ENTRY } }), /init/)
  assert.throws(() => m.load({ code, entries: { init: 0, update: -1, draw: NO_ENTRY } }), /update/)
  assert.throws(() => m.load({ code, entries: { init: 0, update: NO_ENTRY, draw: 1.5 } }), /draw/)
  assert.throws(() => m.load({ code, entries, data: new Uint8Array(32769) }), /data/)
  assert.throws(() => m.load({ code, entries, sprites: new Uint8Array(8193) }), /sprites/)
  assert.throws(() => m.load({ code, entries, flags: new Uint8Array(257) }), /flags/)
  assert.throws(() => m.load({ code, entries, map: new Uint8Array(8193) }), /map/)
  assert.throws(() => m.load({ code, entries, audio: new Uint8Array(3585) }), /audio/)
  assert.equal(m.rom, null, 'a rejected ROM is not installed')
  // the largest legal ROM loads; missing entries count as absent
  m.load({ code: new Uint8Array(65536), entries: {}, data: new Uint8Array(32768) })
  assert.equal(m.state, 'running')
  assert.deepEqual(m.tick(0, 0), { presented: true })
})

test('load: a second ROM leaves nothing of the first behind', () => {
  const { m } = bootAsm(`PUSH8 7\nSTG8 0x9000\n${trace(1)}${END}`, { rom: { data: Uint8Array.from([1, 2, 3]) } })
  m.tick(0, 0)
  m.load(romFromAsm(`update:\n${trace(2)}${END}`).rom)
  assert.equal(m.ram[0x9000], 0)
  assert.equal(m.ram[0x8000], 0)
  assert.deepEqual(m.traceLog, [])
  m.tick(0, 0)
  assert.deepEqual(m.traceLog, ['2'])
})

// ---------------------------------------------------------------------------
// The frame sequence

test('init runs once, then update and draw every frame, one frame per tick', () => {
  const { m } = bootAsm(THREE)
  const presented = []
  for (let i = 0; i < 3; i++) presented.push(m.tick(0, 0).presented)
  assert.deepEqual(presented, [true, true, true])
  assert.deepEqual(m.traceLog, ['1', '2', '3', '2', '3', '2', '3'])
  assert.equal(peek32(m, REG.FRAME), 3)
  assert.equal(m.state, 'running')
})

test('FRAME is 0 during the first update and draw and counts presents', () => {
  const m = runAsm(`update:\nSYS frame\n${T}${END}draw:\nLDG32 0x715C\n${T}${END}`, { ticks: 3 })
  assert.deepEqual(m.traceLog, ['0', '0', '1', '1', '2', '2'])
})

test('absent entries are skipped', () => {
  assert.deepEqual(runAsm(`update:\n${trace(2)}${END}`, { ticks: 2 }).traceLog, ['2', '2'])
  assert.deepEqual(runAsm(`draw:\n${trace(3)}${END}`, { ticks: 2 }).traceLog, ['3', '3'])
  assert.deepEqual(runAsm(`init:\n${trace(1)}${END}draw:\n${trace(3)}${END}`, { ticks: 2 }).traceLog, ['1', '3', '3'])
  assert.deepEqual(runAsm(`init:\n${trace(1)}${END}`, { ticks: 3 }).traceLog, ['1'])
})

test('a ROM with no entries at all still presents a frame every tick', () => {
  const m = new Machine()
  m.load({ code: assemble('HALT').code, entries: { init: NO_ENTRY, update: NO_ENTRY, draw: NO_ENTRY } })
  for (let i = 0; i < 4; i++) assert.deepEqual(m.tick(0, 0), { presented: true })
  assert.equal(m.cpu.cycles, 0)
  assert.equal(peek32(m, REG.FRAME), 4)
  assert.equal(m.state, 'running')
})

test('each entry starts with an empty data stack and call stack', () => {
  const m = runAsm(
    `init:
       PUSH8 1
       PUSH8 2
       PUSH8 3
       RET
     update:
       ENTER 1         ; local 0 must be a fresh zero, not init's leftovers
       LOAD 0
       ${T}
       ${END}`,
    { ticks: 2 }
  )
  assert.equal(m.fault, null)
  assert.deepEqual(m.traceLog, ['0', '0'])
})

test('present copies VRAM into the front buffer, low nibble first', () => {
  const m = runAsm(`
    PUSH8 0x21
    STG8 0x0000        ; pixels (0,0) = 1 and (1,0) = 2
    PUSH32 0xF0
    STG8 0x2FFF        ; pixels (190,127) = 0 and (191,127) = 15
    PUSH8 0x0A
    STG8 96            ; pixel (0,1) = 10
    ${END}`)
  assert.equal(m.front[0], 1)
  assert.equal(m.front[1], 2)
  assert.equal(m.front[192], 10)
  assert.equal(m.front[192 * 128 - 2], 0)
  assert.equal(m.front[192 * 128 - 1], 15)
  assert.equal(m.pixel(0, 0), 1)
  assert.equal(m.pixel(1, 0), 2)
  assert.equal(m.pixel(0, 1), 10)
  assert.equal(m.pixel(191, 127), 15)
  assert.equal(m.pixel(1.9, 0.5), 2, 'fractional coordinates are floored')
  for (const [x, y] of [[-1, 0], [192, 0], [0, -1], [0, 128], [1e9, 1e9], [NaN, 0]]) assert.equal(m.pixel(x, y), 0)
})

test('the front buffer and palette snapshot only change at a present', () => {
  const { m } = bootAsm(`
    update:
      SYS frame
      PUSH8 1
      ADD
      DUP
      STG8 0x0000       ; pixel (0,0) = frame + 1
      PUSH8 100
      ADD
      STG8 0x7100       ; palette byte 0 = frame + 101
      ${END}`)
  const front = m.front
  const palette = m.frontPalette
  m.tick(0, 0)
  const first = { front: m.front, palette: m.frontPalette }
  assert.equal(m.front[0], 1)
  assert.equal(m.frontPalette[0], 101)
  m.ram[0x0000] = 9
  m.ram[0x7100] = 9
  assert.equal(m.pixel(0, 0), 9, 'pixel() reads VRAM')
  assert.equal(m.front[0], 1, 'front is the last presented frame')
  assert.equal(m.frontPalette[0], 101)
  m.tick(0, 0)
  assert.equal(m.front[0], 2)
  assert.equal(m.frontPalette[0], 102)
  assert.equal(m.frontPalette.length, 48)
  // a frame the host kept is a snapshot: later presents do not change it
  assert.notEqual(m.front, first.front)
  assert.equal(first.front[0], 1)
  assert.equal(first.palette[0], 101)
  assert.ok(front.every((c) => c === 0), 'nor the blank frame from before the first present')
  assert.equal(palette[0], 0x0d)
})

// ---------------------------------------------------------------------------
// Input

test('input is latched before update: BTN = this tick, BTN_PREV = the previous frame', () => {
  const { m } = bootAsm(`
    update:
      LDG8 0x7150
      ${T}
      LDG8 0x7152
      ${T}
      LDG8 0x7151
      ${T}
      LDG8 0x7153
      ${T}
      ${END}`)
  m.tick(16, 0)
  m.tick(33, 64)
  m.tick(0xff, 0x80) // only the low 7 bits are buttons
  assert.deepEqual(m.traceLog, ['16', '0', '0', '0', '33', '16', '64', '0', '127', '33', '0', '64'])
})

test('input is latched even when there is no update entry', () => {
  const { m } = bootAsm(`draw:\n${END}`)
  m.tick(5, 6)
  m.tick(9, 10)
  assert.deepEqual([...m.ram.subarray(REG.BTN0, REG.BTN0 + 4)], [9, 10, 5, 6])
})

test('input is latched once per frame, not once per tick', () => {
  const { m } = bootAsm(`
    update:
      ENTER 1
      LDG8 0x7150
      ${T}
      LDG8 0x7152
      ${T}
      ${spin(100000)}   ; 600,000 cycles: this frame needs two ticks
      ${END}`)
  assert.equal(m.tick(1, 0).presented, false) // frame 1 starts with buttons 1
  assert.equal(m.ram[REG.BTN0], 1)
  assert.equal(m.tick(2, 0).presented, true) // still frame 1: the 2 is never seen
  assert.equal(m.ram[REG.BTN0], 1)
  assert.equal(m.tick(4, 0).presented, false) // frame 2 starts: prev = 1, now = 4
  assert.deepEqual(m.traceLog, ['1', '0', '4', '1'])
})

// ---------------------------------------------------------------------------
// The cycle budget

test('a long entry is suspended at the budget and resumes exactly where it was', () => {
  const N = 200000
  const { m } = bootAsm(`
    init:
      ENTER 2
      ${spin(N)}
      LOAD 1
      ${trace(7)}
      ${END}
    update:
      ${trace(8)}
      ${END}`)
  const initCycles = 1 + 2 + 6 * N + 1 + 3 + 2 // ENTER, spin setup, loop, LOAD, trace, END
  assert.deepEqual(m.tick(0, 0), { presented: false })
  assert.equal(m.cpu.cycles, CYCLES_PER_TICK)
  assert.equal(m.state, 'running')
  assert.deepEqual(m.tick(0, 0), { presented: false })
  assert.equal(m.cpu.cycles, 2 * CYCLES_PER_TICK)
  assert.deepEqual(m.traceLog, [])
  assert.equal(peek32(m, REG.FRAME), 0)
  assert.deepEqual(m.tick(0, 0), { presented: true })
  assert.deepEqual(m.traceLog, ['7', '8'])
  assert.equal(m.cpu.cycles, initCycles + 5, 'the tick ends at the present, leaving budget unused')
  assert.equal(peek32(m, REG.FRAME), 1)
})

test('a slow frame is presented once, when it is finally done', () => {
  const { m } = bootAsm(`
    update:
      ENTER 1
      ${spin(250000)}   ; 1,500,000 cycles
      ${END}
    draw:
      SYS frame
      ${T}
      ${END}`)
  const presented = []
  for (let i = 0; i < 9; i++) presented.push(m.tick(0, 0).presented)
  // 1,500,005 cycles of update per frame: three full ticks and a bit. The tick that
  // presents ends there, so every frame takes four ticks.
  assert.deepEqual(presented, [false, false, false, true, false, false, false, true, false])
  assert.deepEqual(m.traceLog, ['0', '1'])
})

test('at most one frame per tick, however little work a frame is', () => {
  const { m } = bootAsm(THREE)
  m.tick(0, 0)
  const before = m.cpu.cycles
  m.tick(0, 0)
  assert.equal(m.cpu.cycles - before, 10, 'one update and one draw, then the tick is over')
})

test('budget edge: an entry that ends on the last cycle of the budget ends the tick', () => {
  // 3 NOPs + PUSH32 + 5 × 99,999 + RET = exactly 500,000 cycles
  const exact = `
    init:
      NOP
      NOP
      NOP
      PUSH32 99999
    again:
      PUSH8 1
      SUB
      DUP
      NOP
      JNZ again
      RET`
  // "Run until the budget is used up or a frame is presented": the budget is used up
  // first, so the present waits for the next tick (which then costs no cycles).
  const only = bootAsm(exact).m
  assert.deepEqual(only.tick(0, 0), { presented: false })
  assert.equal(only.cpu.cycles, CYCLES_PER_TICK)
  assert.equal(only.cpu.sp, 0, 'init did finish')
  assert.deepEqual(only.tick(0, 0), { presented: true })
  assert.equal(only.cpu.cycles, CYCLES_PER_TICK)

  // With an update entry, the frame (and its input latch) starts on the next tick.
  const withUpdate = bootAsm(`${exact}\nupdate:\nLDG8 0x7150\n${T}${END}`).m
  assert.deepEqual(withUpdate.tick(1, 0), { presented: false })
  assert.equal(withUpdate.ram[REG.BTN0], 0, 'no frame has started yet')
  assert.deepEqual(withUpdate.traceLog, [])
  assert.deepEqual(withUpdate.tick(2, 0), { presented: true })
  assert.deepEqual(withUpdate.traceLog, ['2'])
})

// ---------------------------------------------------------------------------
// Stopping, sound, determinism

test('HALT or a fault inside update stops the frame loop: nothing more is presented', () => {
  for (const [stopper, state] of [['HALT', 'halted'], ['PUSH8 1\nPUSH8 0\nDIV', 'fault']]) {
    const { m } = bootAsm(`
      update:
        SYS frame
        PUSH8 2
        LT
        JNZ fine
        ${stopper}
      fine:
        ${END}
      draw:
        ${trace(3)}
        ${END}`)
    assert.deepEqual([m.tick().presented, m.tick().presented, m.tick().presented, m.tick().presented], [true, true, false, false])
    assert.equal(m.state, state)
    assert.deepEqual(m.traceLog, ['3', '3'])
    assert.equal(peek32(m, REG.FRAME), 2)
  }
})

test('the sound chip steps exactly once per tick, after the CPU, whatever the CPU did', () => {
  const run = (asm, ticks) => {
    const { m } = bootAsm(asm, { spy: true })
    m.apu.calls.length = 0
    for (let i = 0; i < ticks; i++) m.tick(0, 0)
    return m.apu.calls.map((c) => c.join(' '))
  }
  assert.deepEqual(run(`update:\nPUSH8 3\nPUSH8 -1\nSYS play\nDROP\n${END}`, 2), ['play 3 -1', 'tick', 'play 3 -1', 'tick'])
  assert.deepEqual(run('l:\nJMP l', 3), ['tick', 'tick', 'tick'], 'a frame that never finishes')
  assert.deepEqual(run('HALT', 3), ['tick', 'tick', 'tick'], 'halted')
  assert.deepEqual(run('DROP', 3), ['tick', 'tick', 'tick'], 'faulted')
  const idle = new Machine()
  idle.apu = spyApu()
  idle.tick(0, 0)
  assert.deepEqual(idle.apu.calls, [['tick']], 'no ROM loaded')
})

test('same ROM, seed and inputs give the same machine state', () => {
  const asm = `
    init:
      ENTER 1
      ${END}
    update:
      PUSH16 1000
      SYS rnd
      LDG8 0x7150
      ADD
      LDG32 0x8000
      ADD
      STG32 0x8000
      LDG32 0x8000
      PUSH32 0x2FFF
      AND
      SYS rndf
      ST8               ; scribble on VRAM
      ${END}`
  const play = (seed) => {
    const { m } = bootAsm(asm, { seed, spy: true })
    for (let i = 0; i < 60; i++) m.tick((i * 7) & 0x7f, i & 3)
    return m
  }
  const a = play(777)
  const b = play(777)
  const c = play(778)
  assert.equal(a.fault, null)
  assert.deepEqual(a.ram, b.ram)
  assert.deepEqual(a.front, b.front)
  assert.equal(a.cpu.cycles, b.cpu.cycles)
  assert.notDeepEqual(a.ram, c.ram)
})

test('tick() defaults both pads to no buttons', () => {
  const { m } = bootAsm(`update:\n${END}`)
  m.tick(127, 127)
  m.tick()
  assert.deepEqual([...m.ram.subarray(REG.BTN0, REG.BTN0 + 4)], [0, 0, 127, 127])
})

test('machines do not share state', () => {
  const a = bootAsm(`update:\nLDG32 0x8000\nPUSH8 1\nADD\nSTG32 0x8000\n${END}`).m
  const b = bootAsm(`update:\nLDG32 0x8000\nPUSH8 1\nADD\nSTG32 0x8000\n${END}`).m
  for (let i = 0; i < 5; i++) a.tick(0, 0)
  b.tick(0, 0)
  assert.equal(peek32(a, 0x8000), 5)
  assert.equal(peek32(b, 0x8000), 1)
  assert.notEqual(a.cpu.stack, b.cpu.stack)
  // a spy GPU is only called by its own machine
  const g = spyGpu()
  a.gpu = g
  b.tick(0, 0)
  assert.deepEqual(g.calls, [])
})
