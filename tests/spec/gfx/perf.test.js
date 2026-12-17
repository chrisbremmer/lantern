// Performance guards (docs/spec/02-graphics.md §2: "Implementations must not loop over
// huge off-screen areas: intersect with the clip rectangle first"; §4: "skip cells that
// are entirely outside the clip rectangle").
//
// Each call below touches at most the 192 × 128 screen, so it should take well under a
// millisecond. A loop over the whole shape would take from one second to minutes. The
// limit is 100 ms for the fastest of five tries, which leaves a busy test machine plenty
// of room while still catching the loop. The results are also checked, so "fast because
// it draws nothing" does not pass.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MEM } from '../../../src/spec/memory.js'
import { fresh, expectScreen, inked, fastest } from './harness.js'

const LIMIT_MS = 100
const INT_MAX = 2147483647

function guard(what, fn) {
  const ms = fastest(fn)
  assert.ok(ms < LIMIT_MS, `${what} took ${ms.toFixed(1)} ms (limit ${LIMIT_MS} ms): clip before looping`)
}

test('perf: huge fills', () => {
  const { ram, gpu } = fresh()
  guard('fill(-30000, -30000, 30004, 30004, 2)', () => gpu.fill(-30000, -30000, 30004, 30004, 2))
  expectScreen(ram, (x, y) => (x <= 3 && y <= 3 ? 2 : 0), 'fill(-30000, -30000, 30004, 30004, 2)')
  guard('fill(190, 126, 30000, 30000, 3)', () => gpu.fill(190, 126, 30000, 30000, 3))
  guard('fill(-32768, -32768, 32767, 32767, 4)', () => gpu.fill(-32768, -32768, 32767, 32767, 4))
  expectScreen(ram, (x, y) => (x >= 190 && y >= 126 ? 3 : x <= 3 && y <= 3 ? 2 : 0), 'three huge fills')
  guard('fill(-16000, -16000, 32767, 32767, 5)', () => gpu.fill(-16000, -16000, 32767, 32767, 5))
  expectScreen(ram, () => 5, 'fill(-16000, -16000, 32767, 32767, 5)')
})

test('perf: huge fills under a tiny clip rectangle and a distant camera', () => {
  const { ram, gpu } = fresh()
  gpu.clip(100, 100, 1, 1)
  guard('fill of 32767 × 32767 under clip(100, 100, 1, 1)', () => gpu.fill(-100, -100, 32767, 32767, 6))
  assert.deepEqual(inked(ram), ['100,100'])
  gpu.clip(0, 0, 192, 128)
  gpu.camera(-32768, -32768)
  guard('fill of 32767 × 32767 with camera(-32768, -32768)', () => gpu.fill(-32768, -32768, 32767, 32767, 7))
  expectScreen(ram, () => 7, 'fill(-32768, -32768, 32767, 32767, 7) with camera(-32768, -32768)')
  gpu.camera(32767, 32767)
  guard('a fill that is 65,000 pixels away', () => gpu.fill(-32768, -32768, 32767, 32767, 8))
  expectScreen(ram, () => 7, 'a fill that misses the screen')
})

test('perf: huge rect outlines', () => {
  const { ram, gpu } = fresh()
  guard('rect(-16000, 10, 32767, 5, 5)', () => gpu.rect(-16000, 10, 32767, 5, 5))
  guard('rect(96, -16000, 3, 32767, 5)', () => gpu.rect(96, -16000, 3, 32767, 5))
  guard('rect(-16000, -16000, 32767, 32767, 6)', () => gpu.rect(-16000, -16000, 32767, 32767, 6))
  expectScreen(ram, (x, y) => (x === 96 || x === 98 || y === 10 || y === 14 ? 5 : 0), 'huge outlines')
})

test('perf: huge discs and rings', () => {
  const { ram, gpu } = fresh()
  guard('disc(96, 64, 32767, 3)', () => gpu.disc(96, 64, 32767, 3))
  expectScreen(ram, () => 3, 'disc(96, 64, 32767, 3)')
  guard('ring(96, 64, 32767, 9)', () => gpu.ring(96, 64, 32767, 9))
  expectScreen(ram, () => 3, 'ring(96, 64, 32767, 9) is entirely off screen')
  guard('disc(-30000, -30000, 32767, 4)', () => gpu.disc(-30000, -30000, 32767, 4)) // 42,426 away: misses
  guard('ring(-30000, -30000, 32767, 4)', () => gpu.ring(-30000, -30000, 32767, 4))
  expectScreen(ram, () => 3, 'a disc whose edge is 9,600 pixels short of the screen')
  guard('disc(-20000, -20000, 30000, 5)', () => gpu.disc(-20000, -20000, 30000, 5)) // 28,284 away: covers
  expectScreen(ram, () => 5, 'disc(-20000, -20000, 30000, 5)')
  // edge on screen: centre (−29900, 64), r = 30000 reaches x = 100 on row 64
  guard('disc(-29900, 64, 30000, 6)', () => gpu.disc(-29900, 64, 30000, 6))
  guard('ring(-29900, 64, 30000, 7)', () => gpu.ring(-29900, 64, 30000, 7))
})

test('perf: huge discs under a tiny clip rectangle', () => {
  const { ram, gpu } = fresh()
  gpu.clip(50, 50, 2, 1)
  guard('disc(0, 0, 30000, 6) under clip(50, 50, 2, 1)', () => gpu.disc(0, 0, 30000, 6))
  guard('ring(0, 0, 30000, 7) under clip(50, 50, 2, 1)', () => gpu.ring(0, 0, 30000, 7))
  assert.deepEqual(inked(ram), ['50,50', '51,50'])
})

test('perf: huge tile regions', () => {
  const { ram, gpu } = fresh()
  ram.fill(0x11, MEM.SPRITES, MEM.SPRITES + MEM.SPRITES_SIZE) // every sheet pixel is colour 1
  ram.fill(0x01, MEM.MAP, MEM.MAP + MEM.MAP_SIZE) // every cell is tile 1
  guard('tiles(0, 0, 0, 0, 32767, 32767, 0)', () => gpu.tiles(0, 0, 0, 0, 32767, 32767, 0))
  expectScreen(ram, () => 1, 'tiles(0, 0, 0, 0, 32767, 32767, 0) over a full map')
  gpu.clear(0)
  // the map starts 1000 cells into the region; the screen shows map cells from (0, 0)
  guard('tiles(-1000, -1000, -8000, -8000, 30000, 30000, 0)', () => gpu.tiles(-1000, -1000, -8000, -8000, 30000, 30000, 0))
  expectScreen(ram, () => 1, 'tiles(-1000, -1000, -8000, -8000, 30000, 30000, 0)')
  gpu.clear(0)
  guard('tiles(-32768, -32768, 0, 0, 32767, 32767, 0)', () => gpu.tiles(-32768, -32768, 0, 0, 32767, 32767, 0))
  assert.deepEqual(inked(ram), [], 'that region ends one cell before the map starts')
  guard('tiles(0, 0, 0, 0, 1, 2147483647, 0)', () => gpu.tiles(0, 0, 0, 0, 1, INT_MAX, 0))
  guard('tiles(0, 0, 0, 0, 2147483647, 1, 0)', () => gpu.tiles(0, 0, 0, 0, INT_MAX, 1, 0))
  expectScreen(ram, (x, y) => (x < 8 || y < 8 ? 1 : 0), 'one column and one row of the map')
})

test('perf: a whole-map tiles() call under a small clip rectangle', () => {
  const { ram, gpu } = fresh()
  ram.fill(0x11, MEM.SPRITES, MEM.SPRITES + MEM.SPRITES_SIZE)
  ram.fill(0x01, MEM.MAP, MEM.MAP + MEM.MAP_SIZE)
  gpu.camera(500, 250)
  gpu.clip(90, 60, 3, 2)
  guard('tiles(0, 0, 0, 0, 128, 64, 0) under clip(90, 60, 3, 2)', () => gpu.tiles(0, 0, 0, 0, 128, 64, 0))
  expectScreen(ram, (x, y) => (x >= 90 && x < 93 && y >= 60 && y < 62 ? 1 : 0), 'tiles under a 3 × 2 clip')
})

test('perf: sprite blocks far larger than the sheet', () => {
  const { ram, gpu } = fresh()
  ram.fill(0x11, MEM.SPRITES, MEM.SPRITES + MEM.SPRITES_SIZE)
  guard('sprite(0, 0, 0, 0, 4096, 4096)', () => gpu.sprite(0, 0, 0, 0, 4096, 4096))
  expectScreen(ram, (x) => (x < 128 ? 1 : 0), 'sprite(0, 0, 0, 0, 4096, 4096) draws the 128 × 128 sheet')
  gpu.clear(0)
  guard('sprite(0, 10, 10, 0, 32767, 1)', () => gpu.sprite(0, 10, 10, 0, 32767, 1))
  guard('sprite(0, 10, 30, 0, 1, 32767)', () => gpu.sprite(0, 10, 30, 0, 1, 32767))
  expectScreen(
    ram,
    (x, y) => ((x >= 10 && x < 138 && y >= 10 && y < 18) || (x >= 10 && x < 18 && y >= 30) ? 1 : 0),
    'a 32767 × 1 and a 1 × 32767 block'
  )
})

test('perf: the longest possible lines', () => {
  const { ram, gpu } = fresh()
  guard('line(-32768, 64, 32767, 64, 9)', () => gpu.line(-32768, 64, 32767, 64, 9))
  guard('line(-32768, -32768, 32767, 32767, 4)', () => gpu.line(-32768, -32768, 32767, 32767, 4))
  guard('line(-100000, 5, 100000, 5, 6)', () => gpu.line(-100000, 5, 100000, 5, 6))
  expectScreen(ram, (x, y) => (y === 5 ? 6 : x === y ? 4 : y === 64 ? 9 : 0), 'three very long lines')
})

test('perf: long text far off screen', () => {
  const { gpu } = fresh()
  const text = 'lantern '.repeat(1000)
  guard('print of 8000 characters starting at x = -30000', () => gpu.print(text, -30000, 60, 7))
  assert.equal(gpu.print(text, -30000, 60, 7), -30000 + 6 * 8000)
})
