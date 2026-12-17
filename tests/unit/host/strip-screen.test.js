import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseStrip, stripLayout, renderStrip, MAX_SHEET_WIDTH } from '../../../src/host/strip.js'
import { screenText, formatScreenText, screenDump } from '../../../src/host/screen.js'
import { runCart } from '../../../src/host/headless.js'
import { DEFAULT_PALETTE } from '../../../src/spec/memory.js'
import { HELLO, cartWith } from './kit.js'

// --- filmstrips -----------------------------------------------------------

test('parseStrip: FROM:TO:STEP, STEP defaults to 10, mistakes are explained', () => {
  assert.deepEqual(parseStrip('0:30:10'), [0, 10, 20, 30])
  assert.deepEqual(parseStrip('5:12:3'), [5, 8, 11])
  assert.deepEqual(parseStrip('60:80'), [60, 70, 80])
  assert.deepEqual(parseStrip(' 7 : 7 : 1 '), [7])
  assert.throws(() => parseStrip('10-20'), /write FROM:TO:STEP/)
  assert.throws(() => parseStrip('20:10:1'), /TO \(10\) comes before its FROM \(20\)/)
  assert.throws(() => parseStrip('0:10:0'), /at least 1/)
  assert.throws(() => parseStrip('0:5000:1'), /under 400/)
})

test('stripLayout: sheets stay under 1,600 pixels wide at every scale', () => {
  for (const scale of [1, 2, 3, 4]) {
    for (const count of [1, 3, 16, 40]) {
      const l = stripLayout(count, { scale })
      assert.ok(l.width <= MAX_SHEET_WIDTH, `scale ${scale}, ${count} frames: ${l.width}`)
      assert.ok(l.columns >= 1)
      assert.equal(l.sheets, Math.ceil(count / l.perSheet))
    }
  }
  const two = stripLayout(16, { scale: 2 })
  assert.equal(two.columns, 4)
  assert.equal(two.perSheet, 16)
  assert.equal(stripLayout(1, { scale: 2 }).columns, 1, 'one frame makes a narrow sheet')
})

test('renderStrip: frames in reading order, each at its place, several sheets when needed', () => {
  const ticks = parseStrip('0:120:4') // 31 frames
  const run = runCart(HELLO, { ticks: 120, shots: ticks })
  const frames = ticks.map((t) => ({ tick: t, ...run.shots.get(t) }))
  const sheets = renderStrip(frames, { scale: 2, title: 'hello' })
  assert.equal(sheets.length, 2)
  assert.deepEqual(sheets[0].ticks, ticks.slice(0, 16))
  assert.deepEqual(sheets[1].ticks, ticks.slice(16))
  const l = stripLayout(31, { scale: 2 })
  for (const s of sheets) assert.equal(s.width, l.width)
  // Frame 5 (tick 20) is second row, second column. Its top-left screen pixel is the
  // plum background; check the pixel in the middle of its first 2 x 2 block.
  const titleH = 8 * l.labelScale + 6
  const x = l.gap + 1 * (l.cellW + l.gap)
  const y = l.gap + titleH + 1 * (l.labelH + l.cellH + l.gap) + l.labelH
  const px = (s, X, Y) => Array.from(s.rgba.subarray((Y * s.width + X) * 4, (Y * s.width + X) * 4 + 3))
  assert.deepEqual(px(sheets[0], x, y), DEFAULT_PALETTE[1])
  assert.deepEqual(px(sheets[0], x + 1, y + 1), DEFAULT_PALETTE[1])
  // The lantern sprite (colour 6 outline) appears inside that frame somewhere.
  let found = false
  for (let yy = 0; yy < l.cellH && !found; yy++) {
    for (let xx = 0; xx < l.cellW; xx++) {
      const c = px(sheets[0], x + xx, y + yy)
      if (c.join() === DEFAULT_PALETTE[6].join()) {
        found = true
        break
      }
    }
  }
  assert.ok(found, 'the lantern is in the frame')
})

// --- reading the screen -----------------------------------------------------

const TEXT_CART = cartWith(`fn draw() {
  clear(1)
  fill(50, 56, 90, 20, 2)          // a panel behind some of the text
  print("SCORE 120", 10, 20, 6)
  print("GAME OVER", 60, 60, 8)
  print("A  B", 4, 100, 5)         // two spaces between letters
  plot(150, 10, 5)                 // a lone pixel is not text
  disc(170, 100, 6, 6)
  print(-42, 120, 4, 15)
}`)

test('screenText: finds printed text, its position and colour, on plain and busy backgrounds', () => {
  const run = runCart(TEXT_CART, { ticks: 1 })
  const lines = screenText(run.machine.front)
  assert.deepEqual(lines, [
    { x: 120, y: 4, colour: 15, text: '-42' },
    { x: 10, y: 20, colour: 6, text: 'SCORE 120' },
    { x: 60, y: 60, colour: 8, text: 'GAME OVER' },
    { x: 4, y: 100, colour: 5, text: 'A  B' },
  ])
  assert.equal(formatScreenText(lines).split('\n')[1], '@(10,20) c6: SCORE 120')
  assert.equal(formatScreenText([]), '(no text on screen)')
})

test('screenText: hello.lantern says LANTERN', () => {
  const run = runCart(HELLO, { ticks: 30 })
  assert.deepEqual(screenText(run.machine.front).map((l) => l.text), ['LANTERN'])
})

test('screenDump: one hex digit per pixel, the most common colour as a dot', () => {
  const run = runCart(TEXT_CART, { ticks: 1 })
  const dump = screenDump(run.machine.front)
  const rows = dump.split('\n')
  assert.match(rows[0], /^screen 192x128 at \(0,0\); '\.' is colour 1/)
  assert.equal(rows.length, 129)
  assert.ok(rows.slice(1).every((r) => r.length === 192))
  assert.equal(rows[1 + 10][150], '5', 'the lone pixel')
  assert.equal(rows[1 + 56][50], '2', 'the panel')
  const part = screenDump(run.machine.front, { x: 148, y: 9, w: 5, h: 3 }).split('\n')
  assert.deepEqual(part.slice(1), ['.....', '..5..', '.....'])
  const half = screenDump(run.machine.front, { step: 2 }).split('\n')
  assert.equal(half.length, 65)
  assert.equal(half[1].length, 96)
})
