// Black-box tests: boot and reset state (docs/spec/01-machine.md §1 "Boot state",
// docs/spec/07-interfaces.md §1, docs/spec/06-cart.md §3 for the ROM object).
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { NO_ENTRY } from '../../../src/spec/isa.js'
import { MEM, REG, DEFAULT_PALETTE, DEFAULT_SEED, SCREEN_W, SCREEN_H } from '../../../src/spec/memory.js'
import { assemble } from '../../../src/asm/assembler.js'
import { Machine, boot, makeRom, noFault, rd32, rdU32, prng, xorshift32, END } from './util.js'

const T = 'SYS trace_int\nDROP\n'

/** The sound chip owns APU_STATUS, MUSIC_SONG and MUSIC_ROW; these tests leave them alone. */
const SOUND_REGS = [REG.APU_STATUS, REG.MUSIC_ROW + 1]

function randomBytes(n, seed) {
  const rng = prng(seed)
  const out = new Uint8Array(n)
  for (let i = 0; i < n; i++) out[i] = rng.below(256)
  return out
}

/** A ROM with every section filled with recognisable noise. */
function noisySections() {
  return {
    sprites: randomBytes(MEM.SPRITES_SIZE, 1),
    map: randomBytes(MEM.MAP_SIZE, 2),
    flags: randomBytes(MEM.FLAGS_SIZE, 3),
    audio: randomBytes(MEM.AUDIO_SIZE, 4),
    data: randomBytes(1000, 5),
  }
}

/** The RAM image the spec prescribes after load/reset, built from the spec text. */
function expectedBootRam(rom, { seed = DEFAULT_SEED, save = new Uint8Array(64) } = {}) {
  const ram = new Uint8Array(65536) // "all RAM is zeroed"
  if (rom.sprites) ram.set(rom.sprites, 0x3000)
  if (rom.map) ram.set(rom.map, 0x5000)
  if (rom.flags) ram.set(rom.flags, 0x7000)
  if (rom.audio) ram.set(rom.audio, 0x7200)
  if (rom.data) ram.set(rom.data, 0x8000)
  ram.set(DEFAULT_PALETTE.flat(), 0x7100) // PALETTE = default palette
  for (let i = 0; i < 16; i++) ram[0x7130 + i] = i // REMAP = identity
  ram[0x7140] = 0 // KEY = 0
  // CAMERA = 0,0 (0x7142..0x7145 stay zero)
  ram.set([0, 0, 192, 128], 0x7146) // CLIP
  for (let i = 0; i < 4; i++) ram[0x7158 + i] = (seed >>> (8 * i)) & 0xff // RNG
  // FRAME = 0 (0x715C..0x715F stay zero)
  ram.set(save, 0x7190) // SAVE
  return ram
}

function assertRam(actual, expected, what) {
  const bad = []
  for (let a = 0; a < 65536 && bad.length < 10; a++) {
    if (a >= SOUND_REGS[0] && a < SOUND_REGS[1]) continue
    if (actual[a] !== expected[a]) {
      bad.push(`  0x${a.toString(16).padStart(4, '0')}: expected ${expected[a]}, found ${actual[a]}`)
    }
  }
  if (bad.length) assert.fail(`${what}: RAM is not what the spec prescribes\n${bad.join('\n')}`)
}

function assertCpuCleared(m) {
  assert.equal(m.cpu.pc, 0, 'pc')
  assert.equal(m.cpu.sp, 0, 'sp')
  assert.equal(m.cpu.fp, 0, 'fp')
  assert.equal(m.cpu.cycles, 0, 'cycles')
  assert.equal(m.cpu.callDepth, 0, 'callDepth')
  assert.deepEqual(m.callStack(), [])
  assert.equal(m.state, 'running')
  assert.equal(m.fault, null)
  assert.deepEqual(m.traceLog, [])
}

describe('the documented constants', () => {
  test('memory map', () => {
    assert.deepEqual(
      [MEM.VRAM, MEM.SPRITES, MEM.MAP, MEM.FLAGS, MEM.REGS, MEM.AUDIO, MEM.PROGRAM],
      [0x0000, 0x3000, 0x5000, 0x7000, 0x7100, 0x7200, 0x8000]
    )
    assert.deepEqual(
      [MEM.VRAM_SIZE, MEM.SPRITES_SIZE, MEM.MAP_SIZE, MEM.FLAGS_SIZE, MEM.REGS_SIZE, MEM.AUDIO_SIZE, MEM.PROGRAM_SIZE],
      [12288, 8192, 8192, 256, 256, 3584, 32768]
    )
  })

  test('hardware registers', () => {
    assert.deepEqual(
      [REG.PALETTE, REG.REMAP, REG.KEY, REG.CAMERA_X, REG.CAMERA_Y, REG.CLIP_X, REG.CLIP_Y, REG.CLIP_W, REG.CLIP_H],
      [0x7100, 0x7130, 0x7140, 0x7142, 0x7144, 0x7146, 0x7147, 0x7148, 0x7149]
    )
    assert.deepEqual(
      [REG.BTN0, REG.BTN1, REG.BTN0_PREV, REG.BTN1_PREV, REG.RNG, REG.FRAME, REG.APU_STATUS, REG.MUSIC_SONG, REG.MUSIC_ROW, REG.SAVE],
      [0x7150, 0x7151, 0x7152, 0x7153, 0x7158, 0x715c, 0x7160, 0x7180, 0x7181, 0x7190]
    )
    assert.equal(DEFAULT_SEED, 0x6c616e74)
    assert.equal(DEFAULT_PALETTE.length, 16)
  })
})

describe('a new machine', () => {
  test('exposes the documented buffers', () => {
    const { m, rom } = boot(END)
    assert.ok(m.ram instanceof Uint8Array)
    assert.equal(m.ram.length, 65536)
    assert.ok(m.front instanceof Uint8Array)
    assert.equal(m.front.length, SCREEN_W * SCREEN_H)
    assert.ok(m.frontPalette instanceof Uint8Array)
    assert.equal(m.frontPalette.length, 48)
    assert.ok(m.cpu.stack instanceof Int32Array)
    assert.equal(m.cpu.stack.length, 4096)
    assert.ok(Array.isArray(m.traceLog))
    assert.ok(m.breakpoints instanceof Set)
    assert.equal(m.breakpoints.size, 0)
    assert.equal(m.paused, false)
    assert.ok(m.apu, 'machine.apu')
    assert.deepEqual(m.rom.code, rom.code)
    assert.deepEqual(m.rom.entries, rom.entries)
  })

  test('nothing has run yet: CPU registers and both stacks are clear', () => {
    const { m } = boot(`PUSH8 1\n${T}${END}`)
    assertCpuCleared(m)
    assert.ok(m.cpu.stack.every((c) => c === 0))
    assert.ok(m.front.every((c) => c === 0))
  })
})

describe('RAM after load', () => {
  test('code and entries alone: everything is zero except the documented defaults', () => {
    const { m, rom } = boot(END)
    assertRam(m.ram, expectedBootRam(rom), 'minimal ROM')
  })

  test('every documented register default, one by one', () => {
    const { m } = boot(END)
    assert.deepEqual([...m.ram.subarray(REG.PALETTE, REG.PALETTE + 48)], DEFAULT_PALETTE.flat())
    assert.deepEqual([...m.ram.subarray(REG.REMAP, REG.REMAP + 16)], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15])
    assert.equal(m.ram[REG.KEY], 0)
    assert.deepEqual([...m.ram.subarray(REG.CAMERA_X, REG.CAMERA_Y + 2)], [0, 0, 0, 0])
    assert.equal(m.ram[REG.CLIP_X], 0)
    assert.equal(m.ram[REG.CLIP_Y], 0)
    assert.equal(m.ram[REG.CLIP_W], 192)
    assert.equal(m.ram[REG.CLIP_H], 128)
    assert.deepEqual([...m.ram.subarray(REG.BTN0, REG.BTN1_PREV + 1)], [0, 0, 0, 0])
    assert.equal(rdU32(m.ram, REG.RNG), 0x6c616e74)
    assert.equal(rdU32(m.ram, REG.FRAME), 0)
    assert.ok(m.ram.subarray(REG.SAVE, REG.SAVE + 64).every((b) => b === 0))
    // reserved bytes between the registers are zero too
    for (const a of [0x7141, 0x714a, 0x714f, 0x7154, 0x7157, 0x7182, 0x718f, 0x71d0, 0x71ff]) {
      assert.equal(m.ram[a], 0, `reserved byte 0x${a.toString(16)}`)
    }
  })

  test('the first palette entries are the documented colours', () => {
    const { m } = boot(END)
    assert.deepEqual([...m.ram.subarray(0x7100, 0x7103)], [0x0d, 0x0b, 0x1a]) // night
    assert.deepEqual([...m.ram.subarray(0x7100 + 18, 0x7100 + 21)], [0xff, 0xd8, 0x66]) // lantern
    assert.deepEqual([...m.ram.subarray(0x7100 + 45, 0x7100 + 48)], [0x8f, 0xe0, 0xe8]) // ice
  })

  test('ROM sections are copied to their regions', () => {
    const sections = noisySections()
    const { m, rom } = boot(END, sections)
    assertRam(m.ram, expectedBootRam(rom), 'ROM with every section')
    assert.equal(m.ram[0x3000], sections.sprites[0])
    assert.equal(m.ram[0x4fff], sections.sprites[8191])
    assert.equal(m.ram[0x5000], sections.map[0])
    assert.equal(m.ram[0x6fff], sections.map[8191])
    assert.equal(m.ram[0x7000], sections.flags[0])
    assert.equal(m.ram[0x70ff], sections.flags[255])
    assert.equal(m.ram[0x7200], sections.audio[0])
    assert.equal(m.ram[0x7fff], sections.audio[3583])
    assert.equal(m.ram[0x8000], sections.data[0])
    assert.equal(m.ram[0x8000 + 999], sections.data[999])
    assert.equal(m.ram[0x8000 + 1000], 0)
  })

  test('a full 32,768-byte data image reaches 0xFFFF', () => {
    const data = randomBytes(32768, 6)
    const { m, rom } = boot(END, { data })
    assertRam(m.ram, expectedBootRam(rom), 'full data image')
    assert.equal(m.ram[0xffff], data[32767])
  })

  test('the ROM sections are copied, not aliased', () => {
    const data = Uint8Array.from([1, 2, 3])
    const { m } = boot(`PUSH8 9\nSTG8 0x8000\n${END}`, { data })
    m.tick(0, 0)
    assert.equal(m.ram[0x8000], 9)
    assert.deepEqual([...data], [1, 2, 3])
    m.ram[0x8001] = 77
    assert.equal(data[1], 2)
  })

  test('VRAM starts black', () => {
    const { m } = boot(END, noisySections())
    assert.ok(m.ram.subarray(0, 0x3000).every((b) => b === 0))
    assert.equal(m.pixel(0, 0), 0)
    assert.equal(m.pixel(191, 127), 0)
  })
})

describe('the seed', () => {
  const seedOf = (opts) => rdU32(boot(END, opts).m.ram, REG.RNG)

  test('defaults to 0x6C616E74', () => {
    assert.equal(seedOf({}), 0x6c616e74)
  })

  test('the host-supplied seed goes into RNG as an unsigned 32-bit value', () => {
    assert.equal(seedOf({ seed: 1 }), 1)
    assert.equal(seedOf({ seed: 0x01020304 }), 0x01020304)
    assert.equal(seedOf({ seed: 0x80000000 }), 0x80000000)
    assert.equal(seedOf({ seed: 0xffffffff }), 0xffffffff)
    const { m } = boot(END, { seed: 0x01020304 })
    assert.deepEqual([...m.ram.subarray(REG.RNG, REG.RNG + 4)], [4, 3, 2, 1])
  })

  test('a seed of 0 is replaced by the default', () => {
    assert.equal(seedOf({ seed: 0 }), 0x6c616e74)
  })

  test('the first random number comes from the seed', () => {
    for (const seed of [1, 777, 0xdeadbeef]) {
      const { m } = boot(`PUSH32 1000000\nSYS rnd\n${T}${END}`, { seed })
      m.tick(0, 0)
      assert.deepEqual(m.traceLog, [String(xorshift32(seed) % 1000000)])
    }
  })
})

describe('save memory at boot', () => {
  test('host save bytes appear in the SAVE block', () => {
    const save = randomBytes(64, 7)
    const { m, rom } = boot(END, { save })
    assert.deepEqual([...m.ram.subarray(REG.SAVE, REG.SAVE + 64)], [...save])
    assertRam(m.ram, expectedBootRam(rom, { save }), 'with save bytes')
    assert.equal(m.ram[REG.SAVE + 64], 0)
    assert.equal(m.ram[REG.SAVE - 1], 0)
  })

  test('with no save bytes the block is zero', () => {
    const { m } = boot(END)
    assert.ok(m.ram.subarray(REG.SAVE, REG.SAVE + 64).every((b) => b === 0))
  })

  test('the machine keeps its own copy: later changes to RAM do not touch the host array', () => {
    const save = new Uint8Array(64).fill(5)
    const { m } = boot(`PUSH8 0\nPUSH8 9\nSYS save\nDROP\n${END}`, { save })
    m.tick(0, 0)
    assert.equal(rd32(m.ram, REG.SAVE), 9)
    assert.ok(save.every((b) => b === 5), 'the host reads ram 0x7190..0x71CF itself when it wants to persist')
  })
})

describe('reset()', () => {
  // A program that dirties every kind of state and then keeps running.
  const MESSY = `
    init:
      PUSH8 1
      ${T}
      PUSH32 0x12345678
      STG32 0x0000          ; VRAM
      PUSH8 -1
      STG32 0x3000          ; sprites
      PUSH8 -1
      STG32 0x5000          ; map
      PUSH8 -1
      STG8 0x7000           ; flags
      PUSH8 -1
      STG32 ${REG.PALETTE}
      PUSH8 5
      STG8 ${REG.REMAP + 3}
      PUSH8 9
      STG8 ${REG.KEY}
      PUSH16 -300
      STG32 ${REG.CAMERA_X}
      PUSH32 0x10203040
      STG32 ${REG.CLIP_X}
      PUSH8 -1
      STG32 0x7200          ; audio data
      PUSH8 -1
      STG32 0x8000          ; program data
      PUSH8 -1
      STG32 0xFFFC
      PUSH8 7
      STG8 0x71F0           ; a reserved register byte
      PUSH8 3
      PUSH32 0x0BADF00D
      SYS save
      DROP
      PUSH8 77
      STG8 ${REG.SAVE + 63}
      ${END}
    update:
      PUSH8 100
      SYS rnd
      DROP
      PUSH8 1
      PUSH8 2
      PUSH8 3
      ${END}
    draw:
      LDG32 ${REG.FRAME}
      STG8 0x0010
      ${END}`
  const ENTRIES = { init: 'init', update: 'update', draw: 'draw' }

  function messyMachine(opts = {}) {
    const sections = noisySections()
    const b = boot(MESSY, { entries: ENTRIES, ...sections, ...opts })
    b.m.tick(0x15, 0x2a)
    b.m.tick(0x0a, 0x55)
    b.m.tick(0x7f, 0x7f)
    noFault(b.m)
    return b
  }

  test('restores the documented boot RAM, keeping only the SAVE bytes', () => {
    const { m, rom } = messyMachine({ seed: 4242 })
    // the program really did change things
    assert.equal(rd32(m.ram, 0x0000), 0x12345678)
    assert.notEqual(rdU32(m.ram, REG.RNG), 4242)
    assert.equal(rd32(m.ram, REG.FRAME), 3)
    assert.equal(m.ram[REG.BTN0], 0x7f)
    const saveNow = m.ram.slice(REG.SAVE, REG.SAVE + 64)
    assert.equal(rd32(saveNow, 12), 0x0badf00d)
    assert.equal(saveNow[63], 77)

    m.reset()
    assertRam(m.ram, expectedBootRam(rom, { seed: 4242, save: saveNow }), 'after reset')
  })

  test('keeps SAVE exactly as it is, including bytes the host poked', () => {
    const save = randomBytes(64, 8)
    const { m } = messyMachine({ save })
    m.ram[REG.SAVE + 20] = 0xab
    const before = m.ram.slice(REG.SAVE, REG.SAVE + 64)
    m.reset()
    assert.deepEqual(m.ram.slice(REG.SAVE, REG.SAVE + 64), before)
    m.reset()
    assert.deepEqual(m.ram.slice(REG.SAVE, REG.SAVE + 64), before)
  })

  test('clears the CPU, the fault and the trace log', () => {
    const { m } = messyMachine()
    assert.ok(m.cpu.cycles > 0)
    assert.ok(m.traceLog.length > 0)
    m.reset()
    assertCpuCleared(m)
  })

  test('sets RNG back to the seed the host supplied, not to wherever it had got to', () => {
    const { m } = messyMachine({ seed: 99 })
    m.reset()
    assert.equal(rdU32(m.ram, REG.RNG), 99)
    const d = messyMachine().m
    d.reset()
    assert.equal(rdU32(d.ram, REG.RNG), DEFAULT_SEED)
  })

  test('marks init as pending again: the program replays identically', () => {
    const first = messyMachine({ seed: 5 }).m
    const again = messyMachine({ seed: 5 }).m
    again.reset()
    again.tick(0x15, 0x2a)
    again.tick(0x0a, 0x55)
    again.tick(0x7f, 0x7f)
    noFault(again)
    assert.deepEqual(again.traceLog, ['1'])
    assert.equal(again.cpu.cycles, first.cpu.cycles)
    assertRam(again.ram, first.ram, 'replay after reset')
    assert.deepEqual(again.front, first.front)
  })

  test('in the middle of a suspended entry: the entry is abandoned', () => {
    const { m } = boot(`PUSH8 1\n${T}PUSH8 5\nPUSH8 6\nCALL f 1\nf:\nl:\nJMP l`)
    m.tick(0, 0)
    assert.equal(m.cpu.cycles, 500000)
    assert.equal(m.cpu.callDepth, 1)
    m.reset()
    assertCpuCleared(m)
    m.tick(0, 0)
    assert.equal(m.cpu.cycles, 500000)
    assert.deepEqual(m.traceLog, ['1'])
  })

  test('can be called before the first tick and twice in a row', () => {
    const { m, rom } = boot(`PUSH8 1\n${T}${END}`, { seed: 31 })
    m.reset()
    m.reset()
    assertCpuCleared(m)
    assertRam(m.ram, expectedBootRam(rom, { seed: 31 }), 'reset before any tick')
    m.tick(0, 0)
    assert.deepEqual(m.traceLog, ['1'])
  })
})

describe('load()', () => {
  test('loading a second ROM boots it from scratch', () => {
    const { m } = boot(`PUSH8 1\n${T}PUSH8 -1\nSTG32 0x9000\nl:\nJMP l`, { seed: 12 })
    m.tick(0, 0)
    assert.deepEqual(m.traceLog, ['1'])
    const second = makeRom(`PUSH8 2\n${T}${END}`, { data: Uint8Array.from([9, 8, 7]) }).rom
    m.load(second)
    assertCpuCleared(m)
    assertRam(m.ram, expectedBootRam(second, { seed: 12 }), 'second ROM')
    assert.equal(m.tick(0, 0).presented, true)
    assert.deepEqual(m.traceLog, ['2'])
  })

  test('load puts the host save bytes back; reset does not', () => {
    const save = new Uint8Array(64)
    save[0] = 42
    const { m, rom } = boot(`PUSH8 0\nPUSH16 1234\nSYS save\nDROP\n${END}`, { save })
    m.tick(0, 0)
    assert.equal(rd32(m.ram, REG.SAVE), 1234)
    m.reset()
    assert.equal(rd32(m.ram, REG.SAVE), 1234, 'reset keeps the battery-backed bytes')
    m.load(rom)
    assert.equal(rd32(m.ram, REG.SAVE), 42, '"On load, SAVE = the host-supplied save bytes"')
  })

  test('throws a plain Error for code longer than 65,536 bytes', () => {
    const m = new Machine()
    const entries = { init: 0, update: NO_ENTRY, draw: NO_ENTRY }
    assert.throws(() => m.load({ code: new Uint8Array(65537), entries }), Error)
    assert.doesNotThrow(() => m.load({ code: new Uint8Array(65536), entries }))
  })

  test('missing optional sections are all zeros', () => {
    const { code } = assemble(END)
    const m = new Machine()
    m.load({ code, entries: { init: 0, update: NO_ENTRY, draw: NO_ENTRY } })
    for (const [start, size] of [
      [MEM.SPRITES, MEM.SPRITES_SIZE],
      [MEM.MAP, MEM.MAP_SIZE],
      [MEM.FLAGS, MEM.FLAGS_SIZE],
      [MEM.AUDIO, MEM.AUDIO_SIZE],
      [MEM.PROGRAM, MEM.PROGRAM_SIZE],
    ]) {
      assert.ok(m.ram.subarray(start, start + size).every((b) => b === 0), `region at 0x${start.toString(16)}`)
    }
  })

  test('two machines with the same ROM, seed and inputs end up identical', () => {
    const program = `
      update:
        PUSH16 1000
        SYS rnd
        LDG32 ${REG.FRAME}
        PUSH8 4
        MUL
        PUSH32 0x8000
        ADD
        SWAP
        ST32
        LDG8 ${REG.BTN0}
        LDG32 ${REG.FRAME}
        SWAP
        ST8
        ${END}`
    const runOne = (seed) => {
      const { m } = boot(program, { entries: { update: 'update' }, seed })
      for (let i = 0; i < 50; i++) m.tick((i * 37) & 0x7f, (i * 11) & 0x7f)
      noFault(m)
      return m
    }
    const a = runOne(321)
    const b = runOne(321)
    const c = runOne(322)
    assertRam(a.ram, b.ram, 'same seed and inputs')
    assert.deepEqual(a.front, b.front)
    assert.equal(a.cpu.cycles, b.cpu.cycles)
    assert.notDeepEqual(a.ram.slice(0x8000, 0x80c8), c.ram.slice(0x8000, 0x80c8))
    // and the stored numbers are the xorshift sequence for that seed
    let x = 321
    for (let i = 0; i < 50; i++) {
      x = xorshift32(x)
      assert.equal(rd32(a.ram, 0x8000 + 4 * i), x % 1000)
    }
  })
})
