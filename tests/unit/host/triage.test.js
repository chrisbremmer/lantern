// Regression tests for the tool problems game makers reported in notes/issues/game-*.md
// (triaged in notes/platform-triage.md). Each test names the report it guards.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { main } from '../../../src/cli/lantern.js'
import { parseStrip, parseStripRange } from '../../../src/host/strip.js'
import { screenText } from '../../../src/host/screen.js'
import { runCart } from '../../../src/host/headless.js'
import { analyseSound } from '../../../src/host/sound.js'
import { verifyCart } from '../../../src/host/verify.js'
import { buildCart } from '../../../src/cart/build.js'
import { HELLO, cartWith, scratchDir } from './kit.js'

const dir = scratchDir('triage')
after(() => fs.rmSync(dir, { recursive: true, force: true }))

function lantern(...argv) {
  let out = ''
  let err = ''
  const code = main(argv, { out: (t) => (out += t), err: (t) => (err += t), cwd: dir })
  return { code, out, err }
}
const summaryOf = (r) => JSON.parse(r.out.trimEnd().split('\n').at(-1))

// game-ember-run.md: "--strip 10:45:3" wrote strip-10-43.png although the help promises
// DIR/strip-FROM-TO.png.
test('run --strip names the file after the FROM and TO asked for, even when STEP does not land on TO', () => {
  fs.writeFileSync(path.join(dir, 'hello.lantern'), HELLO)
  const r = lantern('run', 'hello.lantern', '--ticks', '60', '--strip', '10:45:3', '--out', 'ember')
  assert.equal(r.code, 0, r.err)
  assert.deepEqual(summaryOf(r).strip, [path.join('ember', 'strip-10-45.png')])
  assert.ok(fs.existsSync(path.join(dir, 'ember', 'strip-10-45.png')))
  assert.deepEqual(parseStripRange('10:45:3'), { from: 10, to: 45, step: 3, ticks: [10, 13, 16, 19, 22, 25, 28, 31, 34, 37, 40, 43] })
  assert.deepEqual(parseStrip('10:45:3'), parseStripRange('10:45:3').ticks)
})

// game-moth-patrol.md: a sprite of the text's colour touching the left edge of a glyph hid
// the "A" of "HOLD A FIRE".
const TOUCHED = cartWith(`fn draw() {
  clear(2)
  fill(42, 86, 6, 14, 4)          // a "moth" in the space before the A, touching its left column
  print("HOLD A FIRE", 18, 90, 4)
  fill(150, 20, 1, 8, 6)          // a lone glyph with a touching neighbour and no text beside it
  print("Q", 151, 20, 6)
}`)

test('screenText: a glyph whose left edge is touched by the same colour is still read inside a line of text', () => {
  const run = runCart(TOUCHED, { ticks: 1 })
  const lines = screenText(run.machine.front)
  assert.deepEqual(
    lines.filter((l) => l.colour === 4).map((l) => [l.x, l.y, l.text]),
    [[18, 90, 'HOLD A FIRE']]
  )
  // Without text on its grid, a touched glyph is still not reported: it may be part of a shape.
  assert.equal(lines.some((l) => l.colour === 6), false)
})

// game-drumlight.md: one warning per volume-0 note, about 200 for a cart whose charts are
// deliberately silent patterns.
const SOUND = `lantern cart v1
title: S

== code ==
fn draw() { clear(0) }
== instruments ==
0: wave=2 decay=6 release=2
== patterns ==
# 0 speed=4
C-4 0 0
C-4 0 0
C-4 0 0
...
C-4 0 0
# 1 speed=4
C-4 0 c
C-4 0 0
E-4 0 c
C-4 0 0
G-4 0 0
# 2 speed=4
C-4 0 c
C-4 0 0
`

test('lantern sound: volume-0 notes give one warning per pattern, and say when a pattern is silent on purpose', () => {
  const built = buildCart(SOUND)
  assert.ok(built.ok, JSON.stringify(built.errors))
  const { warnings } = analyseSound(built.cart.audio)
  const mute = warnings.filter((w) => w.includes('volume 0'))
  assert.deepEqual(mute, [
    'pattern 0 has volume 0 on all 4 of its notes, so it makes no sound (fine if it only holds data, such as a rhythm chart)',
    'pattern 1 rows 1, 3, 4: 3 notes have volume 0, so they are silent',
    'pattern 2 row 1: C-4 has volume 0, so it is silent',
  ])
})

// game-lumen-racer.md: "the busiest tick (0)" read like a problem when it was only init.
test('lantern verify says when the busiest tick is init on tick 0, and that it is harmless', () => {
  const cart = `lantern cart v1
title: T
author: A
desc: D
genre: Test
poster: 30
demo: 0:- 700:-

== code ==
var g = 0
fn init() { for i in 0..70000 { g += 1 } }
fn draw() { clear(1); print("HELLO", 10, 10, 5) }
`
  const r = verifyCart(cart, { ticks: 60, twice: false })
  assert.equal(r.run.peakTick, 0)
  assert.ok(r.notes.some((n) => n.startsWith('the busiest tick (0, which runs init)') && n.includes('harmless')), r.notes.join('\n'))
})
