// The sound chip inside the machine: syscalls made by a program take effect in the same
// tick's APU step, and the status mirror is visible in machine RAM. This is the scenario
// of the last golden test in tests/conformance/cart.test.js, driven from assembly so it
// needs neither the compiler nor the cart parser.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Machine } from '../../../src/machine/machine.js'
import { assemble } from '../../../src/asm/assembler.js'
import { NO_ENTRY } from '../../../src/spec/isa.js'
import { MEM, AUDIO } from '../../../src/spec/memory.js'
import { instrument, pattern, order, song, status, OFF } from './kit.js'

/** The audio section of examples/hello.lantern, built byte by byte. */
function helloAudio() {
  const ram = new Uint8Array(65536)
  ram.fill(AUDIO.NONE, AUDIO.ORDER, AUDIO.ORDER + AUDIO.ORDER_ROWS * 4)
  instrument(ram, 0, { wave: 3, attack: 2, decay: 10, sustain: 8, release: 12 })
  instrument(ram, 1, { wave: 2, attack: 0, decay: 6, sustain: 0, release: 4, sweep: -8 })
  pattern(ram, 0, 12, [[25, 0, 10], null, [32, 0, 10], null, [29, 0, 10], null, [32, 0, 10], OFF])
  pattern(ram, 1, 3, [[49, 1, 15], [53, 1, 15], [56, 1, 15], [61, 1, 12]])
  order(ram, 0, [0, null, null, null])
  song(ram, 0, 0, 0, 0)
  return ram.slice(MEM.AUDIO, MEM.AUDIO + MEM.AUDIO_SIZE)
}

const PROGRAM = `
init:
  PUSH8 0
  SYS music
  DROP
  PUSH8 0
  RET
update:
  PUSH8 4        ; pressed(A, pad 0)
  PUSH8 0
  SYS pressed
  JZ quiet
  PUSH8 1        ; play(1, -1)
  PUSH8 -1
  SYS play
  DROP
quiet:
  PUSH8 6        ; pressed(START, pad 0) → silence(-1), music(-1)
  PUSH8 0
  SYS pressed
  JZ done
  PUSH8 -1
  SYS silence
  DROP
  PUSH8 -1
  SYS music
  DROP
done:
  PUSH8 0
  RET
`

function boot() {
  const { code, labels } = assemble(PROGRAM)
  const m = new Machine()
  m.load({ code, entries: { init: labels.init, update: labels.update, draw: NO_ENTRY }, audio: helloAudio() })
  return m
}

test('machine: music starts, the mirror follows the pattern, sfx overrides, silence stops', () => {
  const m = boot()
  assert.equal(m.ram[0x7180], 0xff, 'no music at boot')
  m.tick(0, 0) // init calls music(0); this tick's APU step applies row 0
  assert.equal(m.fault, null)
  assert.equal(m.ram[0x7180], 0)
  assert.equal(m.ram[0x7181], 0)
  assert.deepEqual(status(m.ram, 0), {
    wave: 3, level: 0, freq: 131, pattern: 0, row: 0, instrument: 0, active: true, sfx: false,
  })
  m.tick(0, 0)
  assert.equal(status(m.ram, 0).level, 84)
  m.tick(0, 0)
  assert.equal(status(m.ram, 0).level, 170)
  for (let i = 3; i < 25; i++) m.tick(0, 0)
  assert.equal(status(m.ram, 0).row, 2)
  assert.equal(status(m.ram, 0).freq, 196)
  m.tick(16, 0) // press A: play(1) picks channel 3
  assert.deepEqual(status(m.ram, 3), {
    wave: 2, level: 255, freq: 523, pattern: 1, row: 0, instrument: 1, active: true, sfx: true,
  })
  for (let i = 0; i < 12; i++) m.tick(16, 0) // held, not pressed again
  assert.equal(status(m.ram, 3).sfx, false)
  assert.equal(status(m.ram, 3).pattern, 0xff)
  assert.equal(m.apu.voices.length, 4)
  assert.equal(m.apu.voices[0].active, true)
  m.tick(64, 0) // START: silence() and music()
  assert.equal(m.ram[0x7180], 0xff)
  assert.equal(status(m.ram, 0).pattern, 0xff)
  assert.equal(m.apu.voices[0].released, true)
  for (let i = 0; i < 12; i++) m.tick(64, 0)
  assert.equal(status(m.ram, 0).active, false)
  assert.equal(m.fault, null)
})

test('machine: the sound chip keeps time whatever the CPU does, and reset() silences it', () => {
  const m = boot()
  for (let i = 0; i < 30; i++) m.tick(0, 0)
  assert.equal(status(m.ram, 0).row, 2)
  const out = new Float32Array(735)
  m.apu.render(out, 44100)
  assert.ok(out.some((s) => s !== 0))
  m.reset()
  assert.equal(m.ram[0x7180], 0xff)
  assert.equal(m.apu.voices[0].active, false)
  m.apu.render(out, 44100)
  assert.ok(out.every((s) => s === 0))
  m.tick(0, 0) // init runs again
  assert.equal(m.ram[0x7180], 0)
  assert.equal(status(m.ram, 0).freq, 131)
})

// ---- added at reconciliation: the machine side of the sound contract ----------------

/** Boot an assembly program on the hello audio data. */
function bootAsm(text) {
  const { code, labels } = assemble(text)
  const entries = {
    init: labels.init ?? NO_ENTRY,
    update: labels.update ?? NO_ENTRY,
    draw: labels.draw ?? NO_ENTRY,
  }
  const m = new Machine()
  m.load({ code, entries, audio: helloAudio() })
  return m
}

const START_MUSIC = `
init:
  PUSH8 0
  SYS music
  DROP
  PUSH8 0
  RET
`

// 01-machine.md §3 step 4: "The sound chip advances one step (apu.tick()), every tick,
// whatever the CPU did."
for (const [what, update, state] of [
  ['faulted (division by zero)', 'update:\n  PUSH8 1\n  PUSH8 0\n  DIV\n  RET\n', 'fault'],
  ['halted', 'update:\n  HALT\n', 'halted'],
  ['stuck in a loop that never presents a frame', 'update:\nspin:\n  JMP spin\n', 'running'],
]) {
  test(`machine: the song keeps playing after the CPU has ${what}`, () => {
    const m = bootAsm(START_MUSIC + update)
    const rows = []
    const levels = []
    for (let t = 0; t < 40; t++) {
      m.tick(0, 0)
      rows.push(status(m.ram, 0).row)
      levels.push(status(m.ram, 0).level)
    }
    assert.equal(m.state, state)
    assert.equal(m.ram[0x7180], 0, 'the song is still playing')
    // pattern 0 at speed 12: row 0 for ticks 0–11, row 1 for 12–23, row 2 for 24–35, row 3 after
    assert.deepEqual([rows[0], rows[11], rows[12], rows[23], rows[24], rows[35], rows[36]], [0, 0, 1, 1, 2, 2, 3])
    // instrument 0 at volume 10: attack 2, then decaying from 170 towards 90
    assert.deepEqual(levels.slice(0, 4), [0, 84, 170, 162])
    assert.equal(status(m.ram, 0).freq, 196)
  })
}

// 03-audio.md §4: "pattern outside 0–47 does nothing", "Other channels outside 0–3 do
// nothing", "song outside 0–7 stops the music". Checked with full-width 32-bit cells,
// which must not be masked into range on their way to the chip.
test('machine: out-of-range sound arguments from a program do nothing and never fault', () => {
  const calls = [
    ['play', 48, 0], ['play', -1, 0], ['play', 256 + 1, 0], ['play', 65536 + 1, 0], ['play', 0x7fffffff, 0],
    ['play', -2147483648, 0], ['play', 1, 4], ['play', 1, -2], ['play', 1, 256], ['play', 1, 65536],
    ['play', 1, -2147483648], ['silence', 4], ['silence', -2], ['silence', 256], ['silence', 0x7fffffff],
  ]
  let program = START_MUSIC + 'update:\n'
  for (const [name, ...args] of calls) {
    for (const a of args) program += `  PUSH32 ${a}\n`
    program += `  SYS ${name}\n  DROP\n`
  }
  program += '  PUSH8 0\n  RET\n'
  const m = bootAsm(program)
  for (let t = 0; t < 20; t++) m.tick(0, 0)
  assert.equal(m.fault, null)
  assert.equal(m.state, 'running')
  for (let ch = 0; ch < 4; ch++) assert.equal(status(m.ram, ch).sfx, false, `channel ${ch} has no sfx`)
  assert.equal(m.ram[0x7180], 0, 'the song is still playing')
  assert.equal(m.apu.voices[0].released, false, 'no silence() reached channel 0')
  // tick 19: still the C-3 of row 0 (row 1 has no event), sustaining at 8 × 17 = 136,
  // and level = floor(10 × 136 / 15) = 90
  assert.deepEqual(status(m.ram, 0), {
    wave: 3, level: 90, freq: 131, pattern: 0, row: 1, instrument: 0, active: true, sfx: false,
  })
})

test('machine: a song number outside 0–7, however large, stops the music', () => {
  for (const n of [8, 255, 256, 65536, 0x7fffffff, -2, -2147483648]) {
    const m = bootAsm(`${START_MUSIC}update:\n  PUSH8 6\n  PUSH8 0\n  SYS pressed\n  JZ done\n  PUSH32 ${n}\n  SYS music\n  DROP\ndone:\n  PUSH8 0\n  RET\n`)
    for (let t = 0; t < 5; t++) m.tick(0, 0)
    assert.equal(m.ram[0x7180], 0, `music(${n}): playing before`)
    m.tick(64, 0)
    assert.equal(m.fault, null)
    assert.equal(m.ram[0x7180], 0xff, `music(${n}) stops the music`)
    assert.equal(status(m.ram, 0).pattern, 0xff)
    assert.equal(m.apu.voices[0].released, true)
  }
})

// 03-audio.md §3: the mirror is plain RAM that a program can read back.
test('machine: a program can read the status mirror of the previous tick with peek', () => {
  const m = bootAsm(`${START_MUSIC}update:\n  PUSH16 0x7161\n  SYS peek\n  SYS trace_int\n  DROP\n  PUSH16 0x7180\n  SYS peek\n  SYS trace_int\n  DROP\n  PUSH8 0\n  RET\n`)
  for (let t = 0; t < 4; t++) m.tick(0, 0)
  assert.equal(m.fault, null)
  // update on tick t sees the level written by the APU step of tick t − 1; music(0) is
  // visible in MUSIC_SONG at once
  assert.deepEqual(m.traceLog, ['0', '0', '0', '0', '84', '0', '170', '0'])
})
