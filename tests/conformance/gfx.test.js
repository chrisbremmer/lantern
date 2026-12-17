// Golden conformance tests: graphics (docs/spec/02-graphics.md).
// Owned by the architect — do not edit. Report disagreements in notes/issues/.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initRun, initTraces } from '../helpers.js'

/** Run `body` in init() and return a pixel reader. */
function draw(body) {
  const m = initRun(body)
  assert.equal(m.fault, null, `unexpected fault: ${JSON.stringify(m.fault)}`)
  return (x, y) => m.pixel(x, y)
}

test('clear and plot; VRAM packing; presented frame', () => {
  const m = initRun('clear(3)\nplot(10, 20, 7)')
  assert.equal(m.pixel(10, 20), 7)
  assert.equal(m.pixel(0, 0), 3)
  assert.equal(m.pixel(191, 127), 3)
  assert.equal(m.pixel(11, 20), 3)
  // even x is the low nibble
  assert.equal(m.ram[20 * 96 + 5], 0x37)
  // init-only ROM presents on the first tick
  assert.equal(m.front.length, 192 * 128)
  assert.equal(m.front[20 * 192 + 10], 7)
  assert.equal(m.front[0], 3)
  // off-screen reads give 0
  assert.equal(m.pixel(-1, 0), 0)
  assert.equal(m.pixel(192, 0), 0)
})

test('odd x is the high nibble', () => {
  const m = initRun('plot(11, 0, 9)')
  assert.equal(m.ram[5], 0x90)
})

test('plot off screen is ignored; colours are masked to 4 bits', () => {
  const p = draw('plot(-1, 0, 5)\nplot(192, 0, 5)\nplot(0, 128, 5)\nplot(3, 3, 0x17)')
  assert.equal(p(0, 0), 0)
  assert.equal(p(191, 0), 0)
  assert.equal(p(3, 3), 7)
})

test('point reads the screen', () => {
  assert.deepEqual(initTraces('plot(5, 5, 9)\ntrace(point(5, 5))\ntrace(point(-1, 0))\ntrace(point(6, 5))'), [
    '9',
    '0',
    '0',
  ])
})

test('fix coordinates are floored', () => {
  const p = draw('plot(10.9, 20.5, 6)\nplot(-0.5, 0, 6)')
  assert.equal(p(10, 20), 6)
  assert.equal(p(0, 0), 0)
})

test('fill', () => {
  const p = draw('fill(2, 3, 4, 2, 5)\nfill(50, 50, 0, 5, 6)\nfill(60, 60, 5, -1, 6)')
  assert.equal(p(2, 3), 5)
  assert.equal(p(5, 4), 5)
  assert.equal(p(6, 3), 0)
  assert.equal(p(2, 5), 0)
  assert.equal(p(1, 3), 0)
  assert.equal(p(2, 2), 0)
  assert.equal(p(50, 50), 0)
  assert.equal(p(60, 60), 0)
})

test('fill is clipped to the screen and fast for huge sizes', () => {
  const p = draw('fill(-30000, -30000, 30000 + 4, 30000 + 4, 2)\nfill(190, 126, 30000, 30000, 3)')
  assert.equal(p(0, 0), 2)
  assert.equal(p(3, 3), 2)
  assert.equal(p(4, 4), 0)
  assert.equal(p(191, 127), 3)
  assert.equal(p(189, 127), 0)
})

test('rect draws an outline', () => {
  const p = draw('rect(10, 10, 4, 3, 6)\nrect(30, 30, 1, 1, 7)')
  assert.equal(p(10, 10), 6)
  assert.equal(p(13, 10), 6)
  assert.equal(p(10, 12), 6)
  assert.equal(p(13, 12), 6)
  assert.equal(p(10, 11), 6)
  assert.equal(p(13, 11), 6)
  assert.equal(p(11, 11), 0)
  assert.equal(p(12, 11), 0)
  assert.equal(p(14, 10), 0)
  assert.equal(p(10, 13), 0)
  assert.equal(p(30, 30), 7)
})

test('line: endpoints, direction and the exact stepping rule', () => {
  const p = draw('line(0, 0, 3, 3, 8)\nline(5, 20, 2, 20, 9)\nline(0, 10, 4, 12, 4)\nline(40, 40, 40, 40, 5)')
  for (let i = 0; i <= 3; i++) assert.equal(p(i, i), 8)
  assert.equal(p(4, 4), 0)
  for (let x = 2; x <= 5; x++) assert.equal(p(x, 20), 9)
  assert.equal(p(1, 20), 0)
  assert.equal(p(6, 20), 0)
  const expected = [
    [0, 10],
    [1, 11],
    [2, 11],
    [3, 12],
    [4, 12],
  ]
  for (const [x, y] of expected) assert.equal(p(x, y), 4, `(${x},${y})`)
  assert.equal(p(1, 10), 0)
  assert.equal(p(2, 12), 0)
  assert.equal(p(40, 40), 5)
})

test('disc', () => {
  const p = draw('disc(20, 20, 2, 7)\ndisc(40, 40, 0, 6)\ndisc(60, 60, -1, 6)\ndisc(80, 80, 1, 5)')
  assert.equal(p(20, 20), 7)
  assert.equal(p(22, 20), 7)
  assert.equal(p(18, 20), 7)
  assert.equal(p(22, 19), 7)
  assert.equal(p(21, 18), 7)
  assert.equal(p(19, 22), 7)
  assert.equal(p(22, 18), 0)
  assert.equal(p(18, 18), 0)
  assert.equal(p(23, 20), 0)
  assert.equal(p(20, 23), 0)
  assert.equal(p(40, 40), 6)
  assert.equal(p(41, 40), 0)
  assert.equal(p(60, 60), 0)
  // r = 1 is a 3 × 3 block: dx² + dy² <= 2
  assert.equal(p(79, 79), 5)
  assert.equal(p(81, 81), 5)
  assert.equal(p(82, 80), 0)
})

test('ring is the boundary of the disc', () => {
  const p = draw('ring(20, 20, 2, 7)\nring(40, 40, 0, 6)')
  assert.equal(p(22, 20), 7)
  assert.equal(p(20, 22), 7)
  assert.equal(p(21, 18), 7)
  assert.equal(p(22, 19), 7)
  assert.equal(p(20, 20), 0)
  assert.equal(p(21, 20), 0)
  assert.equal(p(21, 19), 0)
  assert.equal(p(22, 18), 0)
  assert.equal(p(40, 40), 6)
})

test('camera offsets drawing and point', () => {
  const m = initRun('camera(10, 5)\nplot(10, 5, 4)\ntrace(point(10, 5))\ncamera()\ntrace(point(0, 0))\nplot(1, 1, 3)')
  assert.equal(m.pixel(0, 0), 4)
  assert.equal(m.pixel(1, 1), 3)
  assert.deepEqual(m.traceLog, ['4', '4'])
})

test('camera register is a signed 16-bit value in RAM', () => {
  const m = initRun('camera(-2, 300)')
  assert.equal(m.ram[0x7142], 0xfe)
  assert.equal(m.ram[0x7143], 0xff)
  assert.equal(m.ram[0x7144], 300 & 0xff)
  assert.equal(m.ram[0x7145], 300 >> 8)
})

test('clip restricts drawing; clip() resets; clear ignores clip', () => {
  const p = draw('clip(0, 0, 4, 4)\nfill(0, 0, 10, 10, 2)\nclip()\nplot(100, 100, 5)')
  assert.equal(p(3, 3), 2)
  assert.equal(p(4, 4), 0)
  assert.equal(p(4, 0), 0)
  assert.equal(p(100, 100), 5)
  const q = draw('clip(10, 10, 5, 5)\nclear(9)')
  assert.equal(q(0, 0), 9)
  assert.equal(q(191, 127), 9)
})

test('clip is intersected with the screen and stored in the registers', () => {
  const m = initRun('clip(-10, 120, 50, 50)')
  assert.deepEqual([...m.ram.slice(0x7146, 0x714a)], [0, 120, 40, 8])
  const d = initRun('fill(0, 0, 1, 1, 1)')
  assert.deepEqual([...d.ram.slice(0x7146, 0x714a)], [0, 0, 192, 128])
})

test('clip is in screen space, after the camera', () => {
  const p = draw('camera(100, 0)\nclip(0, 0, 4, 4)\nfill(100, 0, 10, 10, 2)')
  assert.equal(p(0, 0), 2)
  assert.equal(p(3, 3), 2)
  assert.equal(p(4, 0), 0)
})

test('remap swaps draw colours; remap() resets', () => {
  const m = initRun('remap(7, 9)\nplot(0, 0, 7)\nremap()\nplot(1, 0, 7)')
  assert.equal(m.pixel(0, 0), 9)
  assert.equal(m.pixel(1, 0), 7)
  const r = initRun('remap(3, 12)')
  assert.equal(r.ram[0x7130 + 3], 12)
  assert.equal(r.ram[0x7130 + 4], 4)
})

test('poking the REMAP register has the same effect as remap()', () => {
  const p = draw('poke(0x7130 + 2, 14)\nplot(0, 0, 2)')
  assert.equal(p(0, 0), 14)
})

// Sprite 1 lives at sheet pixels (8..15, 0..7): bytes 0x3004.. on each 64-byte row.
const SPRITE1 = `
  poke(0x3004, 0x65)       // row 0: pixel (8,0) = 5, (9,0) = 6
  poke(0x3004 + 64 * 7 + 3, 0x70)   // row 7: pixel (15,7) = 7
`

test('sprite: transparency, position and sheet addressing', () => {
  const p = draw(`${SPRITE1}\nclear(2)\nsprite(1, 100, 50)`)
  assert.equal(p(100, 50), 5)
  assert.equal(p(101, 50), 6)
  assert.equal(p(102, 50), 2) // colour 0 is transparent by default
  assert.equal(p(107, 57), 7)
  assert.equal(p(108, 57), 2)
})

test('sprite: flips', () => {
  const p = draw(`${SPRITE1}\nsprite(1, 100, 60, 1)\nsprite(1, 120, 60, 2)\nsprite(1, 140, 60, 3)`)
  assert.equal(p(107, 60), 5)
  assert.equal(p(106, 60), 6)
  assert.equal(p(100, 67), 7)
  assert.equal(p(120, 67), 5)
  assert.equal(p(121, 67), 6)
  assert.equal(p(127, 60), 7)
  assert.equal(p(147, 67), 5)
  assert.equal(p(140, 60), 7)
})

test('sprite: key(-1) draws colour 0; key(c) picks another transparent colour', () => {
  const p = draw(`${SPRITE1}\nclear(2)\nkey(-1)\nsprite(1, 100, 70)\nkey(5)\nsprite(1, 100, 90)`)
  assert.equal(p(102, 70), 0)
  assert.equal(p(100, 70), 5)
  assert.equal(p(100, 90), 2) // 5 is now transparent
  assert.equal(p(101, 90), 6)
  assert.equal(p(102, 90), 0)
})

test('sprite: remap applies after the transparency test', () => {
  const p = draw(`${SPRITE1}\nclear(2)\nremap(5, 0)\nremap(0, 9)\nsprite(1, 10, 10)`)
  assert.equal(p(10, 10), 0) // 5 drawn as 0
  assert.equal(p(12, 10), 2) // source 0 is still transparent
})

test('sprite: multi-sprite blocks and whole-block flip', () => {
  // sprite 0 pixel (0,0) = 3; sprite 1 pixel (8,0) = 5
  const p = draw(`poke(0x3000, 0x03)\n${SPRITE1}\nsprite(0, 20, 20, 0, 2, 1)\nsprite(0, 20, 40, 1, 2, 1)`)
  assert.equal(p(20, 20), 3)
  assert.equal(p(28, 20), 5)
  assert.equal(p(35, 40), 3)
  assert.equal(p(27, 40), 5)
})

test('tile map: tile, tile_set, flags and tiles()', () => {
  const m = initRun(`${SPRITE1}
    tile_set(0, 0, 1)
    tile_set(2, 1, 1)
    tile_set(200, 0, 1)
    trace(tile(0, 0))
    trace(tile(1, 0))
    trace(tile(-1, 0))
    trace(tile(128, 0))
    flag_set(1, 0x181)
    trace(flag(1))
    tiles(0, 0, 16, 16, 4, 2)
  `)
  assert.equal(m.fault, null)
  assert.deepEqual(m.traceLog, ['1', '0', '0', '0', '129'])
  assert.equal(m.ram[0x5000], 1)
  assert.equal(m.ram[0x5000 + 128 + 2], 1)
  assert.equal(m.ram[0x7001], 0x81)
  assert.equal(m.pixel(16, 16), 5)
  assert.equal(m.pixel(17, 16), 6)
  assert.equal(m.pixel(16 + 16, 16 + 8), 5)
  assert.equal(m.pixel(24, 16), 0)
})

test('tiles(): mask selects tiles by flag', () => {
  const p = draw(`${SPRITE1}
    poke(0x3008, 0x04)       // sprite 2 pixel (16,0) = 4
    tile_set(0, 0, 1)
    tile_set(1, 0, 2)
    flag_set(1, 1)
    flag_set(2, 2)
    tiles(0, 0, 0, 0, 2, 1, 2)
    tiles(0, 0, 0, 20, 2, 1, 1)
    tiles(0, 0, 0, 40, 2, 1, 4)
  `)
  assert.equal(p(0, 0), 0)
  assert.equal(p(8, 0), 4)
  assert.equal(p(0, 20), 5)
  assert.equal(p(8, 20), 0)
  assert.equal(p(0, 40), 0)
  assert.equal(p(8, 40), 0)
})

test('print: pen advance, numbers and newlines', () => {
  assert.deepEqual(
    initTraces(`
      trace(print("AB", 10, 20, 7))
      trace(print(-42, 0, 40, 7))
      trace(print(1.5, 0, 50, 7))
      trace(print(-0.25, 0, 60, 7))
      trace(print("AB\\nC", 5, 70, 7))
      trace(print("", 9, 0, 7))
    `),
    ['22', '18', '24', '30', '11', '9']
  )
})

test('print: glyphs stay inside their 6 × 8 cells and use the given colour', () => {
  const m = initRun('print("AB", 10, 20, 7)\nprint(" ", 60, 60, 7)')
  let inside = 0
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 192; x++) {
      const c = m.pixel(x, y)
      if (c === 0) continue
      assert.equal(c, 7)
      assert.ok(x >= 10 && x < 22 && y >= 20 && y < 28, `stray pixel at (${x},${y})`)
      inside++
    }
  }
  assert.ok(inside >= 10, 'the glyphs for A and B should light at least 10 pixels')
  // A and B must look different
  let differ = false
  for (let y = 20; y < 28 && !differ; y++) {
    for (let x = 0; x < 6; x++) {
      if (m.pixel(10 + x, y) !== m.pixel(16 + x, y)) differ = true
    }
  }
  assert.ok(differ)
})

test('palette: default values, palette(), reset and the presented snapshot', () => {
  const m = initRun('palette(1, 255, 0, 128)')
  assert.deepEqual([...m.ram.slice(0x7100, 0x7103)], [0x0d, 0x0b, 0x1a])
  assert.deepEqual([...m.ram.slice(0x7103, 0x7106)], [255, 0, 128])
  assert.deepEqual([...m.ram.slice(0x7100 + 45, 0x7100 + 48)], [0x8f, 0xe0, 0xe8])
  assert.equal(m.frontPalette.length, 48)
  assert.deepEqual([...m.frontPalette.slice(3, 6)], [255, 0, 128])
  const r = initRun('palette(1, 255, 0, 128)\npalette()')
  assert.deepEqual([...r.ram.slice(0x7103, 0x7106)], [0x2b, 0x21, 0x40])
})
