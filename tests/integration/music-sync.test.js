// docs/gamedev-guide.md §5.6 "Timing, to the tick": what code reads from MUSIC_ROW and
// the status mirror, and when, for games that sync to the music. Derived from
// docs/spec/01-machine.md §3 (the sound chip steps after update and draw) and
// docs/spec/03-audio.md §3 (the order row advances at the end of the old row's last tick).
// Reported as surprising in notes/issues/game-drumlight.md; triaged in notes/platform-triage.md.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runCart } from '../../src/host/headless.js'

const CART = `lantern cart v1
title: sync

== code ==
fn update() {
  if frame() == 10 { music(0) }
  trace(peek(0x7181))         // MUSIC_ROW
  trace(peek(0x7160 + 4))     // channel 0: pattern
  trace(peek(0x7160 + 5))     // channel 0: row last applied
  trace(peek(0x7160 + 1))     // channel 0: level
}
== instruments ==
0: wave=2 sustain=15 release=1
== patterns ==
# 0 speed=4
C-4 0 8
# 1 speed=4
E-4 0 f
G-4 0 4
== order ==
00 -- -- --
01 -- -- --
== songs ==
0: start=0 end=1
`

/** What update saw on each tick: { row, pattern, prow, level } indexed by tick. */
function observe() {
  const r = runCart(CART, { ticks: 30 })
  const seen = []
  for (let i = 0; i < r.traces.length; i += 4) {
    const [row, pattern, prow, level] = r.traces.slice(i, i + 4).map(Number)
    seen.push({ row, pattern, prow, level })
  }
  return seen
}

test('the update that first sees a new MUSIC_ROW is on the tick that starts that row; its notes sound from the next update', () => {
  const seen = observe()
  // music(0) runs in the update of tick 10; the chip plays order row 0 from its step on tick 10.
  assert.equal(seen[10].pattern, 0xff, 'nothing is playing when music() is called')
  assert.equal(seen[11].pattern, 0)
  const quiet = seen[11].level
  assert.ok(quiet > 0)
  // Pattern 0 is one row of speed 4: ticks 10-13. Order row 1 starts on tick 14.
  const first = seen.findIndex((s) => s.row === 1)
  assert.equal(first, 14)
  assert.equal(seen[first].pattern, 1, 'the pattern byte shows the new pattern on the same tick')
  assert.equal(seen[first].prow, 0)
  assert.equal(seen[first].level, quiet, "the new row's first note has not sounded yet")
  assert.ok(seen[first + 1].level > quiet, 'it was applied in the chip step at the end of that tick')
})

test('byte +5 (row last applied) changes one tick after that row was applied', () => {
  const seen = observe()
  // Pattern 1 row 1 is applied on tick 14 + 4 = 18, in the chip step after update.
  assert.equal(seen[18].prow, 0)
  assert.equal(seen[19].prow, 1)
})
