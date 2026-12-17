// Memory map labels, sound channel status, the trace log and the CPU ring.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { REGIONS, regionAt, describeAddress, parseAddress } from '../../../../web/tools/debug/memmap.js'
import { channelStatus, musicStatus, noteName, nearestNote } from '../../../../web/tools/debug/sound.js'
import { Ring, TraceLog } from '../../../../web/tools/debug/logs.js'
import { Machine } from '../../../../src/machine/machine.js'
import { romOf, programOf } from './support.js'

test('the seven regions cover the 64 KB without gaps', () => {
  let at = 0
  for (const r of REGIONS) {
    assert.equal(r.start, at, `${r.name} starts where the previous region ends`)
    at = r.end
  }
  assert.equal(at, 0x10000)
  assert.equal(regionAt(0x2fff).name, 'VRAM')
  assert.equal(regionAt(0x3000).name, 'SPRITES')
  assert.equal(regionAt(0x7fff).name, 'AUDIO')
  assert.equal(regionAt(0xffff).name, 'PROGRAM')
})

test('bytes are described in the words of the spec', () => {
  const values = programOf('var lives = 3\nvar pos: fix[2]\nfn draw() { print("HI", 0, 0, 5) }').values
  const d = (a) => {
    const { region, detail } = describeAddress(a, values)
    return `${region.name} · ${detail}`
  }
  assert.equal(d(0x0000), 'VRAM · pixels (0, 0) and (1, 0)')
  assert.equal(d(0x0060 + 5), 'VRAM · pixels (10, 1) and (11, 1)')
  assert.equal(d(0x3000 + 64 * 8 + 4), 'SPRITES · sprite 17, row 0')
  assert.equal(d(0x5000 + 128 * 2 + 7), 'MAP · tile (7, 2)')
  assert.equal(d(0x7005), 'FLAGS · flags of sprite 5')
  assert.equal(d(0x7104), 'REGS · PALETTE 1.g')
  assert.equal(d(0x7142), 'REGS · CAMERA_X')
  assert.equal(d(0x715d), 'REGS · FRAME+1')
  assert.equal(d(0x7160 + 8 + 1), 'REGS · channel 1 level')
  assert.equal(d(0x7194), 'REGS · SAVE slot 1')
  assert.equal(d(0x714a), 'REGS · reserved')
  assert.equal(d(0x7200 + 8 * 3 + 2), 'AUDIO · instrument 3 decay')
  assert.equal(d(0x7280 + 66 * 4 + 2 + 2 * 7), 'AUDIO · pattern 4 row 7 note')
  assert.equal(d(0x7280 + 1), 'AUDIO · pattern 0 length')
  assert.equal(d(0x7ee0 + 9), 'AUDIO · order row 2 channel 1')
  assert.equal(d(0x7fe0 + 4 + 2), 'AUDIO · song 1 loop')
  assert.equal(d(0x8000), 'PROGRAM · lives')
  assert.equal(d(0x8008), 'PROGRAM · pos[1]')
  assert.equal(d(0x8100), 'PROGRAM · strings and free RAM')
})

test('addresses can be typed in many ways', () => {
  const values = programOf('var lives = 3\nstruct S { a: int, b: int }\nvar s: S[2]').values
  const p = (t) => {
    const r = parseAddress(t, values)
    return r.ok ? r.addr : r.error
  }
  assert.equal(p('0x7150'), 0x7150)
  assert.equal(p('7150h'), 0x7150)
  assert.equal(p('$7150'), 0x7150)
  assert.equal(p('28944'), 28944)
  assert.equal(p('map'), 0x5000)
  assert.equal(p('FRAME'), 0x715c)
  assert.equal(p('lives'), 0x8000)
  assert.equal(p('s[1].b'), 0x8004 + 8 + 4)
  assert.match(p('0x10000'), /outside the 64 KB/)
  assert.match(p('s[5]'), /index must be/)
  assert.match(p('nowhere'), /not an address, a region/)
  assert.match(p(''), /Type an address/)
})

test('sound channels read from the status mirror of a real machine', () => {
  const m = new Machine()
  const rom = romOf('fn init() { music(0) }\nfn update() { }')
  // One instrument and a one-row pattern on channel 0, song 0 = order row 0.
  rom.audio[0] = 2 // instrument 0: square
  rom.audio[3] = 15 // sustain
  const pat = 0x80 // pattern 0 at AUDIO + 0x80
  rom.audio[pat] = 4 // speed
  rom.audio[pat + 1] = 8 // length
  rom.audio[pat + 2] = 46 // A-4
  rom.audio[pat + 3] = 0x0f // instrument 0, volume 15
  rom.audio.fill(0xff, 0xce0, 0xde0)
  rom.audio[0xce0] = 0 // order row 0: pattern 0 on channel 0
  rom.audio[0xde0] = 0 // song 0: start 0
  rom.audio[0xde1] = 0 // end 0
  rom.audio[0xde2] = 0 // loop to 0
  m.load(rom)
  for (let i = 0; i < 4; i++) m.tick()
  const c0 = channelStatus(m.ram, 0)
  assert.equal(c0.active, true)
  assert.equal(c0.waveName, 'square')
  assert.equal(c0.freq, 440)
  assert.equal(c0.note, 'A-4')
  assert.equal(c0.pattern, 0)
  assert.equal(c0.sfx, false)
  assert.ok(c0.level > 0)
  const c3 = channelStatus(m.ram, 3)
  assert.equal(c3.active, false)
  assert.equal(c3.note, '---')
  assert.equal(c3.pattern, null)
  assert.deepEqual(musicStatus(m.ram), { song: 0, row: 0 })
})

test('note names follow the tracker convention', () => {
  assert.equal(noteName(1), 'C-1')
  assert.equal(noteName(46), 'A-4')
  assert.equal(noteName(96), 'B-8')
  assert.equal(noteName(0), '---')
  assert.deepEqual(nearestNote(440), { note: 46, cents: 0 })
  assert.equal(nearestNote(466).note, 47)
  assert.equal(nearestNote(0), null)
})

test('the trace log keeps the newest lines and counts the rest', () => {
  const log = new TraceLog(100)
  for (let i = 0; i < 1000; i++) log.add(`t${i}`)
  assert.ok(log.lines.length <= 100)
  assert.equal(log.lines[log.lines.length - 1].text, 't999')
  assert.equal(log.dropped + log.lines.length, 1000)
  log.add('Console started', 'note')
  assert.match(log.text(), /-- Console started --$/)
  log.clear()
  assert.equal(log.lines.length, 0)
  assert.equal(log.dropped, 0)
})

test('the CPU ring keeps the last values in order', () => {
  const r = new Ring(4)
  for (let i = 1; i <= 6; i++) r.push(i * 10, i === 5 ? 1 : 0)
  assert.equal(r.length, 4)
  assert.deepEqual([0, 1, 2, 3].map((i) => r.at(i)), [30, 40, 50, 60])
  assert.deepEqual([0, 1, 2, 3].map((i) => r.flagAt(i)), [0, 0, 1, 0])
  assert.equal(r.last(), 60)
  assert.deepEqual(r.summary(), { max: 60, mean: 45, count: 4 })
  r.clear()
  assert.equal(r.last(), 0)
})

test('the memory viewer labels what starts in each row', async () => {
  const { labelsInRange } = await import('../../../../web/tools/debug/memmap.js')
  const values = programOf('var lives = 3\nvar pos: fix[2]\nvar name = "x"').values
  assert.deepEqual(labelsInRange(0x0000, 0x0010), ['VRAM', 'y 0'])
  assert.deepEqual(labelsInRange(0x0060, 0x0070), ['y 1'])
  assert.deepEqual(labelsInRange(0x7140, 0x7150), ['KEY', 'CAMERA_X', 'CAMERA_Y', 'CLIP_X', 'CLIP_Y', 'CLIP_W', 'CLIP_H'])
  assert.deepEqual(labelsInRange(0x7200, 0x7210), ['AUDIO', 'instrument 0', 'instrument 1'])
  assert.deepEqual(labelsInRange(0x8000, 0x8010, values), ['PROGRAM', 'lives', 'pos', 'name'])
  assert.deepEqual(labelsInRange(0x8010, 0x8020, values), ['strings'])
  assert.deepEqual(labelsInRange(0x3200, 0x3210), ['sprites 16–31'])
})
