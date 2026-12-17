// Repository rules that apply to the sound chip as a whole (CLAUDE.md rules 4 and 5,
// 00-overview.md design principle 1, 07-interfaces.md). Added at reconciliation: none of
// this was covered by the behaviour tests.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Apu } from '../../../src/machine/apu.js'
import { chip, instrument, pattern, order, song, OFF, NOTE } from './kit.js'

const SOURCE = readFileSync(new URL('../../../src/machine/apu.js', import.meta.url), 'utf8')

/** The source with comments and string literals blanked, so only code is searched. */
function codeOnly(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/.*$/gm, ' ')
    .replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g, "''")
}

// 07-interfaces.md: "Modules under src/spec, src/asm, src/machine, src/wick and src/cart
// are isomorphic: they must run unchanged in Node and in a browser, so they may not
// import node:* modules or touch process, Buffer, window or document."
test('apu.js is isomorphic: its only import is the memory table and it touches no host globals', () => {
  const imports = [...SOURCE.matchAll(/^\s*import\s[^'"]*['"]([^'"]+)['"]/gm)].map((m) => m[1])
  assert.deepEqual(imports, ['../spec/memory.js'])
  const code = codeOnly(SOURCE)
  assert.doesNotMatch(code, /\bimport\s*\(/, 'no dynamic imports')
  for (const name of ['process', 'Buffer', 'window', 'document', 'globalThis', 'require', 'navigator', 'self']) {
    assert.doesNotMatch(code, new RegExp(`(?<![.\\w$])${name}\\b`), `apu.js must not touch ${name}`)
  }
})

// CLAUDE.md rule 5: "No Date.now(), Math.random() or float state inside the machine."
test('apu.js uses no clock and no host randomness', () => {
  const code = codeOnly(SOURCE)
  for (const pattern of [/\bDate\b/, /Math\s*\.\s*random/, /\bperformance\b/, /\bcrypto\b/, /\bsetTimeout\b|\bsetInterval\b/]) {
    assert.doesNotMatch(code, pattern)
  }
})

/** A chip with a four-channel looping song using envelopes, vibrato and sweeps, plus sfx patterns. */
function busyChip() {
  const c = chip()
  instrument(c.ram, 0, { wave: 3, attack: 3, decay: 7, sustain: 9, release: 5, vibrato: 37, vibspeed: 11 })
  instrument(c.ram, 1, { wave: 0, attack: 0, decay: 4, sustain: 3, release: 9, sweep: -13 })
  instrument(c.ram, 2, { wave: 5, attack: 1, decay: 0, sustain: 15, release: 2, sweep: 127 })
  instrument(c.ram, 3, { wave: 4, attack: 5, decay: 5, sustain: 0, release: 0, vibrato: 255, vibspeed: 255 })
  pattern(c.ram, 0, 4, [[NOTE.C3, 0, 11], null, [NOTE.G3, 1, 7], OFF, [NOTE.A4, 2, 15], null])
  pattern(c.ram, 1, 3, [[NOTE.B8, 2, 15], [NOTE.C1, 1, 9], null, [NOTE.A5, 3, 13], OFF, null, null, [NOTE.C4, 0, 1]])
  pattern(c.ram, 2, 6, [[NOTE.C5, 3, 15], [NOTE.C5, 3, 0], OFF, [NOTE.A4, 0, 15]])
  pattern(c.ram, 3, 1, [[NOTE.A5, 1, 15], [NOTE.A4, 2, 15], OFF, [NOTE.C3, 3, 8]])
  order(c.ram, 0, [0, 1, 2, null])
  order(c.ram, 1, [1, null, 0, 2])
  song(c.ram, 0, 0, 1, 0)
  return c
}

// 03-audio.md: the sequencer "is fully deterministic — its state is integers".
test('every sequencer field of every voice stays an integer in its documented range', () => {
  const { apu } = busyChip()
  apu.music(0)
  for (let t = 0; t < 600; t++) {
    if (t % 7 === 3) apu.play(3)
    if (t % 31 === 30) apu.silence(t % 4)
    if (t === 300) apu.music(0)
    apu.tick()
    for (const [ch, v] of apu.voices.entries()) {
      const at = `voice ${ch} on tick ${t}`
      assert.equal(typeof v.active, 'boolean', at)
      assert.equal(typeof v.released, 'boolean', at)
      for (const key of ['note', 'instrument', 'volume', 'age', 'relAge', 'relStart', 'sweepOffset', 'env', 'level', 'wave']) {
        assert.ok(Number.isInteger(v[key]), `${key} of ${at} is ${v[key]}`)
      }
      assert.ok(v.note >= 0 && v.note <= 96, at)
      assert.ok(v.instrument >= 0 && v.instrument <= 15, at)
      assert.ok(v.volume >= 0 && v.volume <= 15, at)
      assert.ok(v.env >= 0 && v.env <= 255 && v.relStart >= 0 && v.relStart <= 255, at)
      assert.ok(v.level >= 0 && v.level <= 255, at)
      assert.ok(v.age >= 0 && v.relAge >= 0, at)
      assert.ok(v.freq >= 0 && !Number.isNaN(v.freq), at)
      if (!v.active) assert.deepEqual([v.level, v.freq], [0, 0], at)
    }
  }
})

// 00-overview.md: "Given the same ROM, seed and per-tick button inputs, the machine
// produces the same pixels, the same memory and the same sound registers".
test('reset() restores the power-on sound exactly: the same registers and the same samples as a new chip', () => {
  const script = (apu, ram) => {
    const mirror = []
    const audio = []
    apu.music(0)
    for (let t = 0; t < 120; t++) {
      if (t % 13 === 5) apu.play(3)
      apu.tick()
      mirror.push(ram.slice(0x7160, 0x7182))
      const out = new Float32Array(735)
      apu.render(out, 44100)
      audio.push(out)
    }
    return { mirror, audio }
  }
  const fresh = busyChip()
  const expected = script(fresh.apu, fresh.ram)
  const used = busyChip()
  script(used.apu, used.ram) // leaves notes sounding, noise registers advanced, a song playing
  used.apu.reset()
  const again = script(used.apu, used.ram)
  // compared element by element: a deepEqual on this much data takes minutes to
  // describe a difference
  for (let t = 0; t < expected.mirror.length; t++) {
    for (let i = 0; i < expected.mirror[t].length; i++) {
      if (again.mirror[t][i] !== expected.mirror[t][i]) {
        assert.fail(`tick ${t}: register 0x${(0x7160 + i).toString(16)} is ${again.mirror[t][i]}, a new chip has ${expected.mirror[t][i]}`)
      }
    }
    for (let i = 0; i < expected.audio[t].length; i++) {
      if (again.audio[t][i] !== expected.audio[t][i]) {
        assert.fail(`tick ${t}: sample ${i} is ${again.audio[t][i]}, a new chip gives ${expected.audio[t][i]}`)
      }
    }
  }
  assert.ok(expected.audio.some((buf) => buf.some((s) => s !== 0)), 'the script makes sound')
})

// 07-interfaces.md §3: `constructor(ram)`; the chip keeps no sound data of its own.
test('the chip reads its data from the RAM it was given, live, and owns none of it', () => {
  const { apu, ram } = chip()
  assert.equal(apu.ram, ram)
  const second = new Apu(ram) // a second chip on the same RAM starts silent and independent
  instrument(ram, 0, {})
  pattern(ram, 0, 2, [[NOTE.A4, 0, 15], null])
  apu.play(0, 0)
  apu.tick()
  assert.equal(apu.voices[0].active, true)
  assert.equal(second.voices[0].active, false)
})
