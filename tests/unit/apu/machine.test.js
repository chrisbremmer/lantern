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
