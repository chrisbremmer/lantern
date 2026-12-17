import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analyseSound, formatSound, envelope, noteName, noteFrequency } from '../../../src/host/sound.js'
import { parseCart } from '../../../src/cart/text.js'
import { runCart } from '../../../src/host/headless.js'
import { HELLO } from './kit.js'

const audioOf = (text) => {
  const parsed = parseCart(text)
  assert.ok(parsed.ok, JSON.stringify(parsed.errors))
  return parsed.cart.audio
}

const withSound = (sections) => `lantern cart v1
title: Sound
author: tests
desc: sound data

== code ==
fn update() { }
${sections}`

test('note names and frequencies follow 03-audio.md and 06-cart.md', () => {
  assert.equal(noteName(46), 'A-4')
  assert.equal(noteName(1), 'C-1')
  assert.equal(noteName(96), 'B-8')
  assert.equal(noteName(26), 'C#3')
  assert.equal(noteName(0), '')
  assert.equal(Math.round(noteFrequency(46)), 440)
  assert.equal(Math.round(noteFrequency(25)), 131)
})

test('envelope: the numbers of 03-audio.md §2, and they agree with the sound chip', () => {
  const ins = { attack: 2, decay: 10, sustain: 8, release: 12 }
  assert.equal(envelope(ins, 0), 0)
  assert.equal(envelope(ins, 1), 127)
  assert.equal(envelope(ins, 2), 255)
  assert.equal(envelope(ins, 7), 255 - Math.floor(((255 - 136) * 5) / 10))
  assert.equal(envelope(ins, 40), 136)
  assert.equal(envelope(ins, 40, 30), Math.floor((136 * 2) / 12))
  assert.equal(envelope(ins, 42, 30), 0)
  // hello's song: the level of channel 0 in the status mirror is volume × env / 15
  const levels = []
  runCart(HELLO, { ticks: 12, onTick: (m) => levels.push(m.ram[0x7161]) })
  const expected = Array.from({ length: 12 }, (_, age) => Math.floor((10 * envelope(ins, age)) / 15))
  assert.deepEqual(levels, expected)
})

test('analyseSound: hello has two instruments, two patterns and song 0 (all-zero bytes, row 0 looping)', () => {
  const s = analyseSound(audioOf(HELLO))
  assert.deepEqual(s.instruments.filter((i) => !i.empty).map((i) => [i.n, i.waveName]), [[0, 'triangle'], [1, 'square']])
  assert.equal(s.instruments[1].sweep, -8)
  assert.deepEqual(s.patterns.map((p) => [p.n, p.speed, p.length, p.ticks]), [[0, 12, 8, 96], [1, 3, 4, 12]])
  assert.equal(s.songs.length, 1)
  assert.deepEqual(s.songs[0].rows, [{ row: 0, patterns: [0, null, null, null], ticks: 96, lengths: [96, null, null, null] }])
  assert.deepEqual(s.warnings, [])
  const text = formatSound(s)
  assert.match(text, /0: triangle +attack 2 decay 10 sustain 8 release 12/)
  assert.match(text, /# 1 +speed 3, 4 rows = 12 ticks \(0\.20 s\) +— not in any song \(a sound effect\)/)
  assert.match(text, /0 C-5 523Hz i1 vf/)
  assert.match(text, /song 0: rows 0-0, loops to row 0; 96 ticks = 1\.6 s/)
  assert.match(text, /no warnings/)
})

test('analyseSound: warns about the mistakes that are easy to make and hard to hear in a test', () => {
  const s = analyseSound(audioOf(withSound(`== instruments ==
0: wave=2 attack=0 decay=6 sustain=0 release=0
1: wave=3 attack=1 decay=4 sustain=6 release=6
2: wave=4
== patterns ==
# 0 speed=4
C-4 1 c
E-4 1 c
# 1 speed=4
C#4 1 c
...
...
# 2 speed=2
G-5 0 f
C-6 0 0
# 3 speed=8
C-4 2 8
== order ==
00 01 -- --
03 -- -- --
== songs ==
0: start=0 end=1 loop=0
`)))
  const w = s.warnings.join('\n')
  assert.match(w, /song 0, order row 0: its patterns last different times \(ch0 pattern 0 8 ticks, ch1 pattern 1 12 ticks\)/)
  assert.match(w, /pattern 2 \(a sound effect: no song uses it\) plays instrument 0, whose release is 0/)
  assert.match(w, /pattern 2 row 1: C-6 has volume 0/)
  assert.match(w, /instrument 2 is played but silent/)
  assert.match(w, /song 0, order row 0, tick 0: C-4 \(ch0\) and C#4 \(ch1\) are a semitone apart and clash/)
  const only = formatSound(s, { pattern: 3 })
  assert.match(only, /# 3 +speed 8/)
  assert.doesNotMatch(only, /# 0 /)
})
