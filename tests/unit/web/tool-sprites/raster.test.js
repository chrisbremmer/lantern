import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Machine } from '../../../../src/machine/machine.js'
import { buildCart } from '../../../../src/cart/build.js'
import {
  grid,
  painter,
  line,
  rect,
  ellipse,
  constrain,
  floodFill,
  flipH,
  flipV,
  rotate,
  shift,
  crop,
  blit,
  fillRect,
  boxBetween,
  sameGrid,
} from '../../../../web/tools/sprites/raster.js'

/** Points a shape plots, as a sorted list of "x,y". */
function points(draw) {
  const seen = []
  draw((x, y) => seen.push(`${x},${y}`))
  return seen
}
const sorted = (list) => [...list].sort()

/** A grid from rows of hex digits. */
function g(...rows) {
  const out = grid(rows[0].length, rows.length)
  rows.forEach((r, y) => [...r].forEach((ch, x) => (out.data[y * out.w + x] = ch === '.' ? 0 : parseInt(ch, 16))))
  return out
}
/** Rows of hex digits from a grid. */
function rows(x) {
  const out = []
  for (let y = 0; y < x.h; y++) out.push([...x.data.subarray(y * x.w, (y + 1) * x.w)].map((c) => (c ? c.toString(16) : '.')).join(''))
  return out
}

test('line follows the algorithm of 02-graphics §2, end points included', () => {
  assert.deepEqual(points((p) => line(0, 0, 3, 1, p)), ['0,0', '1,0', '2,1', '3,1'])
  assert.deepEqual(points((p) => line(2, 2, 2, 2, p)), ['2,2'])
  assert.deepEqual(points((p) => line(3, 0, 0, 3, p)), ['3,0', '2,1', '1,2', '0,3'])
  assert.deepEqual(points((p) => line(0, 4, 0, 0, p)), ['0,4', '0,3', '0,2', '0,1', '0,0'])
  // every step moves to an 8-neighbour, and there are max(|dx|, |dy|) + 1 points
  for (const [x0, y0, x1, y1] of [[0, 0, 7, 3], [5, 1, -3, 6], [0, 0, 31, 30], [10, 10, 2, 0]]) {
    const list = []
    line(x0, y0, x1, y1, (x, y) => list.push([x, y]))
    assert.equal(list.length, Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) + 1)
    for (let i = 1; i < list.length; i++) assert.ok(Math.abs(list[i][0] - list[i - 1][0]) <= 1 && Math.abs(list[i][1] - list[i - 1][1]) <= 1)
    assert.deepEqual(list[0], [x0, y0])
    assert.deepEqual(list[list.length - 1], [x1, y1])
  }
})

test('the editor line is the same as line() on the machine', () => {
  const cases = [[0, 0, 7, 3], [7, 0, 0, 5], [1, 6, 6, 1], [0, 0, 7, 7], [2, 0, 5, 7]]
  const code = `fn draw() { clear(0)\n${cases.map(([a, b, c, d], i) => `line(${a + i * 10}, ${b}, ${c + i * 10}, ${d}, 1)`).join('\n')}\n}`
  const built = buildCart(`lantern cart v1\ntitle: t\nauthor: a\ndesc: d\n\n== code ==\n${code}\n`)
  assert.ok(built.ok, JSON.stringify(built.errors))
  const m = new Machine()
  m.load(built.rom)
  m.tick()
  cases.forEach(([x0, y0, x1, y1], i) => {
    const mine = grid(8, 8)
    line(x0, y0, x1, y1, painter(mine, 1))
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) assert.equal(mine.data[y * 8 + x], m.pixel(x + i * 10, y), `case ${i} at ${x},${y}`)
  })
})

test('rectangles: outline and filled, corners in any order', () => {
  assert.deepEqual(sorted(points((p) => rect(3, 2, 1, 0, false, p))), sorted(['1,0', '2,0', '3,0', '1,1', '3,1', '1,2', '2,2', '3,2']))
  assert.equal(points((p) => rect(0, 0, 3, 2, true, p)).length, 12)
  assert.deepEqual(points((p) => rect(4, 4, 4, 4, false, p)), ['4,4'])
  assert.deepEqual(points((p) => rect(0, 0, 0, 2, false, p)), ['0,0', '0,1', '0,2'], 'a one-pixel-wide box plots each pixel once')
  assert.deepEqual(points((p) => rect(0, 1, 2, 1, false, p)), ['0,1', '1,1', '2,1'])
})

test('ellipses fit their box exactly, are symmetric, connected and plot each pixel once', () => {
  for (let w = 1; w <= 32; w++) {
    for (let h = 1; h <= 32; h += w > 8 ? 3 : 1) {
      for (const filled of [false, true]) {
        const list = points((p) => ellipse(2, 3, 2 + w - 1, 3 + h - 1, filled, p))
        const set = new Set(list)
        assert.equal(set.size, list.length, `${w}×${h} filled=${filled}: no pixel twice`)
        const xy = list.map((s) => s.split(',').map(Number))
        const xs = xy.map((p) => p[0])
        const ys = xy.map((p) => p[1])
        assert.deepEqual([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], [2, 2 + w - 1, 3, 3 + h - 1], `${w}×${h} touches all four sides of its box`)
        for (const [x, y] of xy) {
          assert.ok(set.has(`${2 + (2 + w - 1) - x},${y}`), `${w}×${h} mirror left-right of ${x},${y}`)
          assert.ok(set.has(`${x},${3 + (3 + h - 1) - y}`), `${w}×${h} mirror top-bottom of ${x},${y}`)
        }
        // 8-connected
        const seen = new Set([list[0]])
        const todo = [xy[0]]
        while (todo.length) {
          const [x, y] = todo.pop()
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const k = `${x + dx},${y + dy}`
              if (set.has(k) && !seen.has(k)) {
                seen.add(k)
                todo.push([x + dx, y + dy])
              }
            }
          }
        }
        assert.equal(seen.size, set.size, `${w}×${h} is in one piece`)
        if (filled) {
          // every row is one solid run
          for (let y = 3; y < 3 + h; y++) {
            const row = xs.filter((_, i) => ys[i] === y)
            assert.equal(Math.max(...row) - Math.min(...row) + 1, row.length, `${w}×${h} row ${y} is solid`)
          }
        }
      }
    }
  }
})

test('a few ellipses look the way they should', () => {
  const draw = (w, h, filled) => {
    const out = grid(w, h)
    ellipse(0, 0, w - 1, h - 1, filled, painter(out, 1))
    return rows(out)
  }
  assert.deepEqual(draw(8, 8, false), ['..1111..', '.1....1.', '1......1', '1......1', '1......1', '1......1', '.1....1.', '..1111..'])
  assert.deepEqual(draw(5, 5, true), ['.111.', '11111', '11111', '11111', '.111.'])
  assert.deepEqual(draw(1, 1, false), ['1'])
  assert.deepEqual(draw(3, 1, false), ['111'])
  assert.deepEqual(draw(1, 3, false), ['1', '1', '1'])
  assert.deepEqual(draw(2, 2, false), ['11', '11'])
  // corners reversed give the same ellipse
  const a = points((p) => ellipse(7, 5, 0, 0, false, p))
  const b = points((p) => ellipse(0, 0, 7, 5, false, p))
  assert.deepEqual(sorted(a), sorted(b))
})

test('constrain: lines snap to 0°, 45° and 90°, boxes become squares', () => {
  assert.deepEqual(constrain('line', 0, 0, 7, 1), { x: 7, y: 0 })
  assert.deepEqual(constrain('line', 0, 0, 1, -7), { x: 0, y: -7 })
  assert.deepEqual(constrain('line', 0, 0, 5, 4), { x: 5, y: 5 })
  assert.deepEqual(constrain('line', 4, 4, 0, 1), { x: 0, y: 0 })
  assert.deepEqual(constrain('box', 2, 2, 5, 9), { x: 9, y: 9 })
  assert.deepEqual(constrain('box', 5, 5, 2, 4), { x: 2, y: 2 })
})

test('flood fill is 4-connected and stays inside the grid', () => {
  const x = g('11.1', '1..1', '.111', '1...')
  assert.equal(floodFill(x, 2, 1, 5), 3)
  assert.deepEqual(rows(x), ['1151', '1551', '.111', '1...'])
  // diagonal neighbours are not joined
  const d = g('1.', '.1')
  assert.equal(floodFill(d, 0, 0, 2), 1)
  assert.deepEqual(rows(d), ['2.', '.1'])
  // filling with the same colour changes nothing
  assert.equal(floodFill(d, 1, 1, 1), 0)
  // out of range
  assert.equal(floodFill(d, 2, 0, 3), 0)
  assert.equal(floodFill(d, -1, 0, 3), 0)
  // a whole empty 32×32 block
  const big = grid(32, 32)
  assert.equal(floodFill(big, 31, 31, 7), 1024)
})

test('flips, quarter turns and shifts', () => {
  const x = g('123', '456')
  assert.deepEqual(rows(flipH(x)), ['321', '654'])
  assert.deepEqual(rows(flipV(x)), ['456', '123'])
  assert.deepEqual(rows(rotate(x)), ['41', '52', '63'])
  assert.deepEqual(rows(rotate(x, true)), ['36', '25', '14'])
  assert.deepEqual(rows(shift(x, 1, 0)), ['312', '645'])
  assert.deepEqual(rows(shift(x, 0, 1)), ['456', '123'])
  assert.deepEqual(rows(shift(x, -1, -1)), ['564', '231'])
  assert.deepEqual(rows(shift(x, 4, 3)), rows(shift(x, 1, 1)))

  const sq = grid(8, 8, Array.from({ length: 64 }, (_, i) => (i * 7) & 15))
  assert.ok(sameGrid(flipH(flipH(sq)), sq))
  assert.ok(sameGrid(flipV(flipV(sq)), sq))
  assert.ok(sameGrid(rotate(rotate(rotate(rotate(sq)))), sq))
  assert.ok(sameGrid(rotate(rotate(sq, true)), sq))
  assert.ok(sameGrid(rotate(rotate(sq)), flipH(flipV(sq))))
  assert.ok(sameGrid(shift(shift(sq, 3, -2), -3, 2), sq))
  // the input is never changed
  const copy = grid(8, 8, sq.data)
  flipH(sq), flipV(sq), rotate(sq), shift(sq, 1, 1)
  assert.ok(sameGrid(copy, sq))
})

test('crop, blit, fillRect and boxBetween clip to the grid', () => {
  const x = g('1234', '5678', '9abc')
  assert.deepEqual(rows(crop(x, { x: 1, y: 1, w: 2, h: 2 })), ['67', 'ab'])
  assert.deepEqual(rows(crop(x, { x: 3, y: 2, w: 2, h: 2 })), ['c.', '..'])
  const dst = grid(4, 3)
  blit(dst, g('12', '34'), 3, 2)
  assert.deepEqual(rows(dst), ['....', '....', '...1'])
  blit(dst, g('1.', '.2'), -1, -1, 0)
  assert.deepEqual(rows(dst), ['2...', '....', '...1'])
  fillRect(dst, { x: 2, y: 0, w: 9, h: 2 }, 15)
  assert.deepEqual(rows(dst), ['2.ff', '..ff', '...1'])
  fillRect(dst, { x: 0, y: 0, w: 0, h: 3 }, 1)
  assert.deepEqual(rows(dst), ['2.ff', '..ff', '...1'])
  assert.deepEqual(boxBetween(5, 1, -2, 0, 4, 3), { x: 0, y: 0, w: 4, h: 2 })
  assert.equal(boxBetween(5, 5, 9, 9, 4, 3), null)
})

test('painter ignores points outside the grid and keeps four bits', () => {
  const x = grid(2, 2)
  const p = painter(x, 0x1f)
  p(-1, 0), p(0, -1), p(2, 0), p(0, 2), p(1, 1)
  assert.deepEqual([...x.data], [0, 0, 0, 15])
})
