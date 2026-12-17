import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import {
  MAP_W,
  MAP_H,
  MAP_SIZE,
  inMap,
  getTile,
  setTile,
  rectFromPoints,
  clipRect,
  rectContains,
  singleBrush,
  brushFromSheet,
  sheetBlockOf,
  copyRegion,
  stamp,
  snapToBrush,
  stampLine,
  forEachLineCell,
  patternTile,
  fillRect,
  clearRect,
  floodFill,
  clampPosition,
  moveRegion,
  countDifferences,
  usedBounds,
  brushToText,
  brushFromText,
} from '../../../../web/tools/map/ops.js'

const blank = () => new Uint8Array(MAP_SIZE)
const at = (x, y) => y * MAP_W + x
const brush = (w, h, ...tiles) => ({ w, h, tiles: Uint8Array.from(tiles) })

describe('cells', () => {
  test('the map is 128 × 64 = 8192 bytes, row by row', () => {
    assert.equal(MAP_W, 128)
    assert.equal(MAP_H, 64)
    assert.equal(MAP_SIZE, 8192)
  })

  test('getTile reads row by row and gives 0 off the map, like tile()', () => {
    const map = blank()
    map[at(5, 3)] = 9
    map[at(127, 63)] = 200
    assert.equal(getTile(map, 5, 3), 9)
    assert.equal(getTile(map, 127, 63), 200)
    for (const [x, y] of [[-1, 0], [0, -1], [128, 0], [0, 64]]) assert.equal(getTile(map, x, y), 0)
    assert.equal(inMap(127, 63), true)
    assert.equal(inMap(128, 63), false)
  })

  test('setTile stores t & 255, reports a change, ignores cells off the map', () => {
    const map = blank()
    assert.equal(setTile(map, 1, 1, 0x1ff), 1)
    assert.equal(map[at(1, 1)], 0xff)
    assert.equal(setTile(map, 1, 1, 0xff), 0, 'same value: no change')
    assert.equal(setTile(map, -1, 0, 5), 0)
    assert.equal(setTile(map, 0, 64, 5), 0)
    assert.equal(countDifferences(map, blank()), 1)
  })
})

describe('rectangles', () => {
  test('rectFromPoints spans two cells in either order, both included', () => {
    assert.deepEqual(rectFromPoints(4, 6, 1, 2), { x: 1, y: 2, w: 4, h: 5 })
    assert.deepEqual(rectFromPoints(3, 3, 3, 3), { x: 3, y: 3, w: 1, h: 1 })
  })

  test('clipRect keeps the part on the map, null when none is', () => {
    assert.deepEqual(clipRect({ x: -2, y: 60, w: 5, h: 10 }), { x: 0, y: 60, w: 3, h: 4 })
    assert.equal(clipRect({ x: 128, y: 0, w: 4, h: 4 }), null)
    assert.equal(clipRect({ x: -4, y: 0, w: 4, h: 4 }), null)
  })

  test('rectContains', () => {
    const r = { x: 2, y: 2, w: 2, h: 3 }
    assert.equal(rectContains(r, 2, 2), true)
    assert.equal(rectContains(r, 3, 4), true)
    assert.equal(rectContains(r, 4, 2), false)
    assert.equal(rectContains(null, 0, 0), false)
  })
})

describe('brushes', () => {
  test('brushFromSheet takes a block of sprites, row by row, in either drag direction', () => {
    assert.deepEqual(brushFromSheet(3, 1), brush(1, 1, 19))
    assert.deepEqual(brushFromSheet(2, 0, 3, 1), brush(2, 2, 2, 3, 18, 19))
    assert.deepEqual(brushFromSheet(3, 1, 2, 0), brush(2, 2, 2, 3, 18, 19))
  })

  test('brushFromSheet clips to the 16 × 16 sheet', () => {
    const b = brushFromSheet(14, 15, 20, 20)
    assert.equal(b.w, 2)
    assert.equal(b.h, 1)
    assert.deepEqual([...b.tiles], [254, 255])
  })

  test('sheetBlockOf finds where a sheet brush came from, and null for tiles from the map', () => {
    assert.deepEqual(sheetBlockOf(brushFromSheet(2, 0, 3, 1)), { col: 2, row: 0, w: 2, h: 2 })
    assert.deepEqual(sheetBlockOf(singleBrush(37)), { col: 5, row: 2, w: 1, h: 1 })
    assert.equal(sheetBlockOf(brush(2, 1, 5, 9)), null)
    assert.equal(sheetBlockOf(brush(2, 1, 15, 16)), null, 'a block may not wrap past the right edge')
  })

  test('copyRegion copies a block, clipped to the map', () => {
    const map = blank()
    map[at(0, 0)] = 1
    map[at(1, 0)] = 2
    map[at(0, 1)] = 3
    assert.deepEqual(copyRegion(map, { x: 0, y: 0, w: 2, h: 2 }), brush(2, 2, 1, 2, 3, 0))
    assert.deepEqual(copyRegion(map, { x: -1, y: -1, w: 2, h: 2 }), brush(1, 1, 1))
    assert.equal(copyRegion(map, { x: 200, y: 0, w: 2, h: 2 }), null)
  })

  test('map text round trip, with .. for 0 and spaces allowed', () => {
    const b = brush(3, 2, 0, 1, 0xab, 16, 0, 255)
    const text = brushToText(b)
    assert.equal(text, '..01ab\n10..ff')
    assert.deepEqual(brushFromText(text), b)
    assert.deepEqual(brushFromText('  .. 01 AB\n\n 10 .. FF \n'), b)
  })

  test('brushFromText refuses what is not a block of map rows', () => {
    for (const bad of ['', '1', '0102\n01', 'zz', '01\n0g', null, 42, '00'.repeat(129)]) assert.equal(brushFromText(/** @type {any} */ (bad)), null, String(bad))
  })
})

describe('stamping', () => {
  test('stamp writes a brush at its top-left cell and leaves cells off the map out', () => {
    const map = blank()
    assert.equal(stamp(map, 126, 62, brush(3, 3, 1, 2, 3, 4, 5, 6, 7, 8, 9)), 4)
    assert.equal(map[at(126, 62)], 1)
    assert.equal(map[at(127, 62)], 2)
    assert.equal(map[at(126, 63)], 4)
    assert.equal(map[at(127, 63)], 5)
    assert.equal(stamp(map, 126, 62, brush(3, 3, 1, 2, 3, 4, 5, 6, 7, 8, 9)), 0, 'nothing new')
  })

  test('a stamp of tile 0 erases', () => {
    const map = blank()
    map[at(3, 3)] = 7
    assert.equal(stamp(map, 3, 3, singleBrush(0)), 1)
    assert.equal(map[at(3, 3)], 0)
  })

  test('snapToBrush lays a brush like bricks from where the drag began', () => {
    assert.equal(snapToBrush(10, 10, 2), 10)
    assert.equal(snapToBrush(10, 11, 2), 10)
    assert.equal(snapToBrush(10, 12, 2), 12)
    assert.equal(snapToBrush(10, 9, 2), 8)
    assert.equal(snapToBrush(10, 7, 3), 7)
  })

  test('forEachLineCell visits every cell of the line, both ends', () => {
    const cells = []
    forEachLineCell(0, 0, 4, 2, (x, y) => cells.push(`${x},${y}`))
    assert.equal(cells[0], '0,0')
    assert.equal(cells[cells.length - 1], '4,2')
    assert.equal(cells.length, 5)
    const back = []
    forEachLineCell(3, 3, 3, 0, (x, y) => back.push(y))
    assert.deepEqual(back, [3, 2, 1, 0])
  })

  test('stampLine leaves an unbroken stroke when the pointer jumps', () => {
    const map = blank()
    stampLine(map, 0, 5, 9, 5, singleBrush(4))
    for (let x = 0; x <= 9; x++) assert.equal(map[at(x, 5)], 4, `cell ${x},5`)
    assert.equal(countDifferences(map, blank()), 10)
  })

  test('stampLine with a 2 × 2 brush repeats cleanly instead of smearing', () => {
    const map = blank()
    const b = brush(2, 2, 1, 2, 3, 4)
    stampLine(map, 0, 0, 5, 0, b)
    assert.deepEqual([...map.subarray(at(0, 0), at(6, 0))], [1, 2, 1, 2, 1, 2])
    assert.deepEqual([...map.subarray(at(0, 1), at(6, 1))], [3, 4, 3, 4, 3, 4])
  })
})

describe('fills', () => {
  test('patternTile repeats a brush from an origin, also to the left and above it', () => {
    const b = brush(2, 2, 1, 2, 3, 4)
    assert.equal(patternTile(b, 5, 5, 5, 5), 1)
    assert.equal(patternTile(b, 6, 5, 5, 5), 2)
    assert.equal(patternTile(b, 4, 5, 5, 5), 2)
    assert.equal(patternTile(b, 5, 4, 5, 5), 3)
  })

  test('fillRect fills a rectangle with the brush as a pattern, clipped to the map', () => {
    const map = blank()
    assert.equal(fillRect(map, { x: 125, y: 0, w: 6, h: 2 }, brush(2, 1, 7, 8)), 6)
    assert.deepEqual([...map.subarray(at(125, 0), at(128, 0))], [7, 8, 7])
    assert.deepEqual([...map.subarray(at(125, 1), at(128, 1))], [7, 8, 7])
    assert.equal(map[at(124, 0)], 0)
  })

  test('clearRect empties a block', () => {
    const map = blank().fill(3)
    assert.equal(clearRect(map, { x: 1, y: 1, w: 2, h: 2 }), 4)
    assert.equal(countDifferences(map, new Uint8Array(MAP_SIZE).fill(3)), 4)
  })

  test('floodFill replaces the connected area of one tile (4-way), not diagonals or others', () => {
    const map = blank()
    // A box of 9s with a hole in its wall at the top-right, and a diagonal neighbour.
    for (let i = 0; i < 5; i++) {
      map[at(i, 0)] = 9
      map[at(i, 4)] = 9
      map[at(0, i)] = 9
      map[at(4, i)] = 9
    }
    map[at(5, 5)] = 0
    const inside = blank()
    inside.set(map)
    const changed = floodFill(inside, 2, 2, singleBrush(5))
    assert.equal(changed, 9, 'the 3 × 3 inside of the box')
    assert.equal(inside[at(2, 2)], 5)
    assert.equal(inside[at(0, 0)], 9)
    assert.equal(inside[at(6, 6)], 0, 'outside the box stays')

    const wall = blank()
    wall.set(map)
    assert.equal(floodFill(wall, 0, 0, singleBrush(1)), 16, 'the box wall: 16 cells, connected')
  })

  test('floodFill with the tile already there changes nothing and stops', () => {
    const map = blank()
    assert.equal(floodFill(map, 10, 10, singleBrush(0)), 0)
  })

  test('floodFill with a brush that contains the target tile still terminates and patterns', () => {
    const map = blank()
    const changed = floodFill(map, 0, 0, brush(2, 1, 0, 6))
    assert.equal(changed, MAP_SIZE / 2)
    assert.equal(map[at(0, 0)], 0)
    assert.equal(map[at(1, 0)], 6)
  })

  test('floodFill stays inside the bounds it is given', () => {
    const map = blank()
    floodFill(map, 2, 2, singleBrush(1), { x: 1, y: 1, w: 3, h: 3 })
    assert.equal(countDifferences(map, blank()), 9)
    assert.equal(floodFill(map, 50, 50, singleBrush(1), { x: 1, y: 1, w: 3, h: 3 }), 0, 'a start outside the bounds does nothing')
  })

  test('floodFill off the map does nothing', () => {
    assert.equal(floodFill(blank(), -1, 0, singleBrush(1)), 0)
  })
})

describe('moving blocks', () => {
  test('clampPosition keeps a block wholly on the map', () => {
    assert.deepEqual(clampPosition(-3, 70, 4, 4), { x: 0, y: 60 })
    assert.deepEqual(clampPosition(126, 0, 4, 1), { x: 124, y: 0 })
  })

  test('moveRegion moves a block, empties where it was, and can be called again from the source', () => {
    const source = blank()
    source[at(0, 0)] = 1
    source[at(1, 0)] = 2
    const map = blank()
    const from = { x: 0, y: 0, w: 2, h: 1 }
    assert.deepEqual(moveRegion(map, source, from, 1, 0), { x: 1, y: 0, w: 2, h: 1 })
    assert.deepEqual([...map.subarray(0, 3)], [0, 1, 2])
    assert.deepEqual(moveRegion(map, source, from, 5, 5), { x: 5, y: 5, w: 2, h: 1 })
    assert.deepEqual([...map.subarray(0, 3)], [0, 0, 0], 'the earlier place is undone')
    assert.equal(map[at(5, 5)], 1)
    assert.equal(source[at(0, 0)], 1, 'the source is not changed')
  })

  test('moveRegion with copy leaves the original', () => {
    const source = blank()
    source[at(0, 0)] = 4
    const map = blank()
    moveRegion(map, source, { x: 0, y: 0, w: 1, h: 1 }, 3, 0, { copy: true })
    assert.equal(map[at(0, 0)], 4)
    assert.equal(map[at(3, 0)], 4)
  })
})

describe('usedBounds', () => {
  test('the box round the non-empty cells, or null', () => {
    const map = blank()
    assert.equal(usedBounds(map), null)
    map[at(3, 4)] = 1
    map[at(10, 2)] = 1
    assert.deepEqual(usedBounds(map), { x: 3, y: 2, w: 8, h: 3 })
  })
})
