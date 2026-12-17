// examples/hello.lantern from text to pixels and sound: buildCart → Machine.load →
// ticks. Every expectation is worked out here from the cart's text and the spec
// (art rows, note numbers, envelope arithmetic, the font table), not read back from
// the modules under test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Machine } from '../../src/machine/machine.js'
import { FONT } from '../../src/machine/font.js'
import { buildCart } from '../../src/cart/build.js'
import { parseCart, serializeCart } from '../../src/cart/text.js'
import { encodeRom, decodeRom } from '../../src/cart/rom.js'
import { runCart } from '../../src/host/headless.js'
import { locate } from '../../src/host/report.js'
import { MEM, REG, AUDIO } from '../../src/spec/memory.js'
import { NO_ENTRY } from '../../src/spec/isa.js'
import { HELLO_TEXT, buildHello, firstDifference } from './kit.js'

const W = 192
const H = 128
const A = 1 << 4

/** The lantern sprite exactly as drawn in the cart ('.' is colour 0). */
const LANTERN = ['..6666..', '.6....6.', '.677776.', '67766776', '67766776', '.677776.', '.6....6.', '..6666..']

/** Where draw() puts the sprite after `t` updates: 92 + sin(fix(t) / 120) * 8, floored. */
function lanternX(t) {
  const turn = Math.trunc((t * 65536 * 65536) / (120 * 65536)) // DIVF(fix(t), fix(120))
  const i = (turn >> 4) & 0xfff
  const sine = Math.round(Math.sin((2 * Math.PI * i) / 4096) * 65536)
  const x = 92 * 65536 + sine * 8 // MULF by 8.0 is exact
  return x >> 16
}

/** The frame hello.lantern must show after `t` updates. */
function expectedFrame(t) {
  const px = new Uint8Array(W * H).fill(1) // clear(1)
  const sx = lanternX(t)
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const ch = LANTERN[r][c]
      if (ch !== '.') px[(56 + r) * W + sx + c] = parseInt(ch, 16) // colour 0 is the key
    }
  }
  const text = 'LANTERN'
  for (let k = 0; k < text.length; k++) {
    const g = text.charCodeAt(k) - 32
    for (let r = 0; r < 8; r++) {
      const bits = FONT[g * 8 + r]
      for (let c = 0; c < 6; c++) {
        if (bits & (32 >> c)) px[(100 + r) * W + 75 + k * 6 + c] = 6
      }
    }
  }
  return px
}

function assertFrame(front, t, what) {
  const want = expectedFrame(t)
  for (let i = 0; i < want.length; i++) {
    if (front[i] !== want[i]) {
      assert.fail(`${what}: pixel (${i % W}, ${Math.floor(i / W)}) is ${front[i]}, expected ${want[i]}`)
    }
  }
}

function boot(rom = buildHello().rom) {
  const m = new Machine()
  m.load(rom)
  return m
}

test('hello: the cart builds without errors or warnings into a complete ROM', () => {
  const built = buildHello()
  assert.deepEqual(built.warnings, [])
  const { rom } = built
  assert.deepEqual(rom.meta, { title: 'Hello Lantern', author: 'Lantern', desc: 'A lantern that sways. Press A to chime.' })
  assert.equal(rom.source, HELLO_TEXT)
  for (const entry of ['init', 'update', 'draw']) {
    assert.notEqual(rom.entries[entry], NO_ENTRY, `${entry} entry`)
    const fn = rom.debug.functions.find((f) => f.name === entry)
    assert.equal(fn.addr, rom.entries[entry], `debug address of ${entry}`)
  }
  assert.deepEqual(rom.debug.globals, [{ name: 't', addr: 0x8000, size: 4, type: 'int' }])
  assert.equal(built.codeStartLine, 7, 'the first code line is line 7 of the file')
})

test('hello: load puts every section of the cart at its address', () => {
  const m = boot()
  const ram = m.ram
  // sprite 1: sheet pixels (8..15, 0..7), even x in the low nibble
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sx = 8 + c
      const byte = ram[MEM.SPRITES + r * 64 + (sx >> 1)]
      const got = sx & 1 ? byte >> 4 : byte & 15
      const want = LANTERN[r][c] === '.' ? 0 : parseInt(LANTERN[r][c], 16)
      assert.equal(got, want, `sheet pixel (${sx}, ${r})`)
    }
  }
  // two pixels per byte: count the pairs of the drawing that are not ".."
  const inked = LANTERN.join('').match(/../g).filter((pair) => pair !== '..').length
  assert.equal(inked, 24)
  assert.equal(ram.subarray(MEM.SPRITES, MEM.SPRITES + 0x2000).filter((b) => b !== 0).length, inked, 'only sprite 1 is drawn')
  assert.equal(ram[MEM.FLAGS + 1], 1)
  // map: "@ 2 1", then rows "0101..01" and "01"
  const cells = []
  for (let i = 0; i < 0x2000; i++) if (ram[MEM.MAP + i]) cells.push([i % 128, i >> 7, ram[MEM.MAP + i]])
  assert.deepEqual(cells, [[2, 1, 1], [3, 1, 1], [5, 1, 1], [2, 2, 1]])
  // instruments (03-audio.md §1): wave attack decay sustain release vibrato vibspeed sweep
  assert.deepEqual([...ram.subarray(0x7200, 0x7208)], [3, 2, 10, 8, 12, 0, 0, 0])
  assert.deepEqual([...ram.subarray(0x7208, 0x7210)], [2, 0, 6, 0, 4, 0, 0, 0xf8])
  // pattern 0: speed 12, 8 rows; C-3 = 25, G-3 = 32, E-3 = 29, off = 97; instrument 0 volume a
  assert.deepEqual(
    [...ram.subarray(0x7280, 0x7280 + 18)],
    [12, 8, 25, 0x0a, 0, 0, 32, 0x0a, 0, 0, 29, 0x0a, 0, 0, 32, 0x0a, 97, 0]
  )
  // pattern 1: speed 3, 4 rows; C-5 = 49, E-5 = 53, G-5 = 56, C-6 = 61; instrument 1
  assert.deepEqual([...ram.subarray(0x7280 + 66, 0x7280 + 66 + 10)], [3, 4, 49, 0x1f, 53, 0x1f, 56, 0x1f, 61, 0x1c])
  assert.deepEqual([...ram.subarray(AUDIO.ORDER, AUDIO.ORDER + 8)], [0, 255, 255, 255, 255, 255, 255, 255])
  assert.deepEqual([...ram.subarray(AUDIO.SONGS, AUDIO.SONGS + 4)], [0, 0, 0, 0])
  // data image: the global t, then the string literal
  assert.deepEqual([...ram.subarray(0x8000, 0x8004)], [0, 0, 0, 0])
  assert.equal(String.fromCharCode(...ram.subarray(0x8004, 0x800b)), 'LANTERN')
  assert.equal(ram[0x800b], 0)
  // nothing has run yet
  assert.equal(m.state, 'running')
  assert.equal(m.ram[REG.MUSIC_SONG], 0xff)
  assert.equal(m.cpu.cycles, 0)
  assert.equal(m.front.every((p) => p === 0), true, 'the front buffer is blank before the first tick')
})

test('hello: every frame is the background, the swaying lantern and the title', () => {
  const m = boot()
  const seen = new Set()
  for (let tick = 1; tick <= 240; tick++) {
    const r = m.tick(0, 0)
    assert.equal(r.presented, true, `tick ${tick} presents a frame`)
    assert.equal(m.fault, null)
    assertFrame(m.front, tick, `frame after tick ${tick}`)
    seen.add(lanternX(tick))
  }
  assert.equal(m.ram[REG.FRAME], 240)
  assert.deepEqual([Math.min(...seen), Math.max(...seen)], [84, 100], 'the lantern sways 8 pixels either way')
  // the default palette was snapshotted with the frame
  assert.deepEqual([...m.frontPalette.subarray(18, 21)], [0xff, 0xd8, 0x66], 'colour 6 is lantern yellow')
})

test('hello: the song plays its four notes and loops, 12 ticks to a row', () => {
  const m = boot()
  const mirror = (ch) => m.ram.subarray(REG.APU_STATUS + 8 * ch, REG.APU_STATUS + 8 * ch + 8)
  const notes = [25, 25, 32, 32, 29, 29, 32, 32] // the note sounding in each row
  for (let tick = 1; tick <= 300; tick++) {
    m.tick(0, 0)
    const step = (tick - 1) % 96 // pattern 0 lasts 12 × 8 ticks, then the song loops
    const row = Math.floor(step / 12)
    assert.equal(m.ram[REG.MUSIC_SONG], 0, `song register after tick ${tick}`)
    assert.equal(m.ram[REG.MUSIC_ROW], 0)
    const v = m.apu.voices[0]
    assert.equal(v.note, notes[row], `note after tick ${tick}`)
    assert.equal(v.instrument, 0)
    assert.equal(v.volume, 10)
    assert.equal(mirror(0)[0], 3, 'triangle wave')
    assert.equal(mirror(0)[6], 0, 'instrument')
    if (step < 95) {
      assert.equal(mirror(0)[4], 0, `pattern after tick ${tick}`)
      assert.equal(mirror(0)[5], row, `row after tick ${tick}`)
    }
    // an idle voice still shows "wave of the voice's instrument": instrument 0, a triangle
    for (let ch = 1; ch < 4; ch++) assert.deepEqual([...mirror(ch)], [3, 0, 0, 0, 255, 0, 0, 0], `channel ${ch} is idle`)
  }
})

test('hello: the first note follows the envelope arithmetic of 03-audio.md §2', () => {
  // instrument 0: attack 2, decay 10, sustain 8 (136), release 12; volume 10; C-3
  const m = boot()
  const levels = []
  const freqs = []
  for (let tick = 1; tick <= 14; tick++) {
    m.tick(0, 0)
    levels.push(m.ram[REG.APU_STATUS + 1])
    freqs.push(m.ram[REG.APU_STATUS + 2] | (m.ram[REG.APU_STATUS + 3] << 8))
  }
  const env = (age) => (age < 2 ? Math.floor((255 * age) / 2) : age < 12 ? 255 - Math.floor(((255 - 136) * (age - 2)) / 10) : 136)
  const want = []
  for (let age = 0; age < 12; age++) want.push(Math.floor((10 * env(age)) / 15))
  // row 1 ("...") leaves the note alone, so the envelope carries on to the sustain level
  want.push(Math.floor((10 * env(12)) / 15), Math.floor((10 * env(13)) / 15))
  assert.deepEqual(levels, want)
  assert.deepEqual(levels.slice(0, 3), [0, 84, 170])
  assert.deepEqual(freqs, new Array(14).fill(131), 'C-3 is 32.7032 × 4 = 130.8 Hz')
})

test('hello: pressing A plays the chime once on channel 3, over the song', () => {
  const m = boot()
  const status = () => m.ram[REG.APU_STATUS + 8 * 3 + 7]
  const busy = []
  for (let tick = 1; tick <= 60; tick++) {
    m.tick(tick >= 20 && tick < 45 ? A : 0, 0) // held for 25 ticks: one press
    busy.push((status() >> 1) & 1)
    if (tick === 20) {
      const ch3 = m.ram.subarray(REG.APU_STATUS + 24, REG.APU_STATUS + 32)
      assert.equal(ch3[0], 2, 'square wave')
      assert.equal(ch3[4], 1, 'pattern 1')
      assert.equal(ch3[6], 1, 'instrument 1')
      assert.equal(ch3[2] | (ch3[3] << 8), 523, 'C-5 is 523 Hz')
      assert.equal(m.apu.voices[3].note, 49)
      assert.equal(m.apu.voices[3].volume, 15)
    }
    assert.equal(m.apu.voices[0].instrument, 0, 'the song carries on underneath')
    assert.equal(m.ram[REG.MUSIC_SONG], 0)
  }
  // pattern 1 lasts 3 × 4 = 12 ticks: its slot is busy after ticks 20..30 and free
  // again in the mirror written by tick 31
  const want = busy.map((_, i) => (i + 1 >= 20 && i + 1 <= 30 ? 1 : 0))
  assert.deepEqual(busy, want)
  assert.equal(m.ram[0x8000], 60, 't counted every update')
})

test('hello: the same ROM and inputs give the same machine, tick for tick; reset replays it', () => {
  const rom = buildHello().rom
  const a = boot(rom)
  const b = boot(rom)
  const buttons = (tick) => ((tick * 7) % 11 === 0 ? A : 0)
  const frames = []
  const rams = []
  for (let tick = 0; tick < 150; tick++) {
    a.tick(buttons(tick), 0)
    b.tick(buttons(tick), 0)
    assert.equal(firstDifference(a.ram, b.ram, 0, 65536), null, `RAM after tick ${tick}`)
    assert.deepEqual(a.front, b.front)
    frames.push(a.front)
    rams.push(a.ram.slice())
  }
  assert.notEqual(firstDifference(rams[0], rams[149], 0, 65536), null)
  a.reset()
  assert.equal(a.ram[REG.FRAME], 0)
  assert.equal(a.ram[0x8000], 0, 'globals are back to their initial values')
  for (let tick = 0; tick < 150; tick++) {
    a.tick(buttons(tick), 0)
    assert.equal(firstDifference(a.ram, rams[tick], 0, 65536), null, `RAM after tick ${tick} of the replay`)
    assert.deepEqual(a.front, frames[tick])
  }
})

test('hello: a .rom file, a re-serialised cart and a cart object all run identically', () => {
  const built = buildHello()
  const reference = runCart(built.rom, { ticks: 100, shots: [1, 50, 100], input: '0:- 30:A 40:-' })
  const cart = parseCart(HELLO_TEXT).cart
  const variants = {
    'the bytes of a .rom file': encodeRom(built.rom),
    'the decoded .rom file': decodeRom(encodeRom(built.rom)),
    'the cart text': HELLO_TEXT,
    'the cart object': cart,
    'the canonical text': serializeCart(cart),
    'the text with CR LF line ends': HELLO_TEXT.replaceAll('\n', '\r\n'),
  }
  for (const [what, source] of Object.entries(variants)) {
    const run = runCart(source, { ticks: 100, shots: [1, 50, 100], input: '0:- 30:A 40:-' })
    assert.equal(run.fault, null, what)
    assert.deepEqual(run.rom.code, built.rom.code, `${what}: code`)
    assert.deepEqual(run.rom.entries, built.rom.entries, `${what}: entries`)
    assert.equal(firstDifference(run.machine.ram, reference.machine.ram, 0, 65536), null, `${what}: RAM after 100 ticks`)
    for (const n of [1, 50, 100]) {
      assert.deepEqual(run.shots.get(n).front, reference.shots.get(n).front, `${what}: shot ${n}`)
      assertFrame(run.shots.get(n).front, n, `${what}: shot ${n}`)
    }
  }
  assert.equal(reference.presentedFrames, 100)
})

test('hello: a fault in a cart is reported at the right line of the cart file', () => {
  // The same cart with a bug planted in update(): the eleventh update indexes past the array.
  const text = HELLO_TEXT.replace('var t = 0\n', 'var t = 0\nvar seen: byte[10]\n').replace('  t += 1\n', '  seen[t] = 1\n  t += 1\n')
  assert.notEqual(text, HELLO_TEXT)
  const built = buildCart(text)
  assert.equal(built.ok, true, JSON.stringify(built.errors))
  const run = runCart(built.rom, { ticks: 30 })
  assert.equal(run.fault.name, 'BOUNDS')
  assert.equal(run.faultTick, 10)
  assert.equal(run.machine.state, 'fault')
  const where = locate(built.rom.debug, run.fault.pc)
  const cartLine = where.line + built.codeStartLine - 1
  assert.equal(text.split('\n')[cartLine - 1], '  seen[t] = 1')
  assert.equal(where.fn, 'update')
  // the screen keeps the last good frame and the song keeps time
  assertFrame(run.machine.front, 10, 'the frame left on screen')
  assert.equal(run.presentedFrames, 10)
  assert.equal(run.machine.apu.voices[0].note, 32, 'row 2 of the song was reached after the fault')
})
