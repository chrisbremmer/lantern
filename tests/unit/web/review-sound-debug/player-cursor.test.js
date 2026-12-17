// Review regression: while a pattern loops, the row cursor never blinks out. On a
// pattern's last tick the sfx slot is already empty (03-audio.md §3), so the status
// mirror says "no pattern" for one tick each pass and the tracker lost its cursor.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SoundPlayer } from '../../../../web/tools/sound/player.js'
import { emptyCart } from '../../../../src/cart/text.js'
import * as A from '../../../../web/tools/sound/audio-data.js'

function player() {
  const audio = emptyCart().audio
  A.setLength(audio, 0, 2)
  A.setSpeed(audio, 0, 3)
  A.setRow(audio, 0, 0, { note: 37, instrument: 0, volume: 15 })
  A.setRow(audio, 0, 1, { note: 41, instrument: 0, volume: 15 })
  const p = new SoundPlayer({ requestFrame: () => 1, cancelFrame: () => {}, now: () => 0 })
  p.load(audio)
  return p
}

test('a looping pattern shows a row on every tick, the last row through its last tick', () => {
  const p = player()
  p.playPattern(0, { loop: true })
  const rows = []
  for (let t = 0; t < 18; t++) {
    p.tick()
    const ch = p.audible().channels[0]
    rows.push(ch.pattern === 255 ? '-' : String(ch.row))
  }
  assert.equal(rows.join(''), '000111000111000111')
})

test('without the loop the cursor goes away once the pattern has ended', () => {
  const p = player()
  p.playPattern(0)
  let last = null
  for (let t = 0; t < 8; t++) {
    p.tick()
    last = p.mode
  }
  assert.equal(last, null)
})
