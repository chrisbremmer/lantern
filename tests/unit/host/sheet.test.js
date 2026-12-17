import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderSheet, inspectArt, Canvas, textWidth } from '../../../src/host/sheet.js'
import { parseCart, emptyCart } from '../../../src/cart/text.js'
import { DEFAULT_PALETTE } from '../../../src/spec/memory.js'
import { HELLO } from './kit.js'

const hello = parseCart(HELLO).cart
const px = (image, x, y) => [...image.rgba.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 3)]

/** Set sheet pixel (sx, sy) of a cart to colour c. */
function setSheet(cart, sx, sy, c) {
  const i = sy * 64 + (sx >> 1)
  cart.sprites[i] = sx & 1 ? (cart.sprites[i] & 0x0f) | (c << 4) : (cart.sprites[i] & 0xf0) | c
}

// The layout constants of renderSheet at the default scale of 4 (labels are 2×).
const SHEET_X = 8 + 3 * 12 + 6
const SHEET_Y = 8 + (16 + 6) + (16 + 4)
const PITCH = 33
const spriteOrigin = (n) => [SHEET_X + 1 + (n % 16) * PITCH, SHEET_Y + 1 + (n >> 4) * PITCH]

test('inspectArt lists used sprites, flags and the map bounding box', () => {
  assert.deepEqual(inspectArt(hello), {
    usedSprites: [1],
    flags: [{ sprite: 1, value: 1 }],
    map: { x: 2, y: 1, w: 4, h: 2, cells: 4, tiles: [1] },
  })
  assert.deepEqual(inspectArt(emptyCart()), { usedSprites: [], flags: [], map: null })
  assert.deepEqual(inspectArt({}), { usedSprites: [], flags: [], map: null })

  const cart = emptyCart()
  setSheet(cart, 127, 127, 3) // last pixel of sprite 255
  setSheet(cart, 8, 0, 1) // first pixel of sprite 1
  cart.map[63 * 128 + 127] = 255
  cart.map[0] = 9
  cart.flags[255] = 0x80
  assert.deepEqual(inspectArt(cart), {
    usedSprites: [1, 255],
    flags: [{ sprite: 255, value: 0x80 }],
    map: { x: 0, y: 0, w: 128, h: 64, cells: 2, tiles: [9, 255] },
  })
})

test('the sheet is drawn 4× with every sprite pixel in its palette colour', () => {
  const image = renderSheet(hello)
  assert.equal(image.rgba.length, image.width * image.height * 4)
  assert.ok(image.rgba.every((v, i) => i % 4 !== 3 || v === 255), 'opaque')
  const [ox, oy] = spriteOrigin(1)
  const rows = ['..6666..', '.6....6.', '.677776.', '67766776', '67766776', '.677776.', '.6....6.', '..6666..']
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const c = rows[y][x] === '.' ? 0 : parseInt(rows[y][x], 16)
      // all 16 output pixels of the 4 × 4 block
      for (const [dx, dy] of [[0, 0], [3, 0], [0, 3], [3, 3]]) {
        assert.deepEqual(px(image, ox + x * 4 + dx, oy + y * 4 + dy), DEFAULT_PALETTE[c], `sprite 1 pixel (${x}, ${y})`)
      }
    }
  }
  // sprite 0 is empty: colour 0 everywhere
  const [zx, zy] = spriteOrigin(0)
  assert.deepEqual(px(image, zx + 15, zy + 15), DEFAULT_PALETTE[0])
  // there is a grid line between sprites 0 and 1 that is neither colour
  const line = px(image, ox - 1, oy + 10)
  assert.notDeepEqual(line, DEFAULT_PALETTE[0])
  assert.notDeepEqual(line, DEFAULT_PALETTE[6])
})

test('the corner sprites land in the corner cells', () => {
  const cart = emptyCart()
  setSheet(cart, 0, 0, 8) // sprite 0, top-left pixel
  setSheet(cart, 127, 0, 12) // sprite 15, top-right pixel
  setSheet(cart, 0, 127, 14) // sprite 240, bottom-left pixel
  setSheet(cart, 127, 127, 15) // sprite 255, bottom-right pixel
  const image = renderSheet(cart)
  const [ax, ay] = spriteOrigin(0)
  const [bx, by] = spriteOrigin(15)
  const [cx, cy] = spriteOrigin(240)
  const [dx, dy] = spriteOrigin(255)
  assert.deepEqual(px(image, ax, ay), DEFAULT_PALETTE[8])
  assert.deepEqual(px(image, bx + 31, by), DEFAULT_PALETTE[12])
  assert.deepEqual(px(image, cx, cy + 31), DEFAULT_PALETTE[14])
  assert.deepEqual(px(image, dx + 31, dy + 31), DEFAULT_PALETTE[15])
  assert.deepEqual(px(image, ax + 4, ay), DEFAULT_PALETTE[0])
})

test('the map panel draws each used cell with its sprite, colour 0 see-through', () => {
  const image = renderSheet(hello)
  assert.equal(image.mapScale, 4)
  // find the panel: to the right of the sheet, first pixel of lantern colour on the map's first row of sprites
  const sheetRight = SHEET_X + 16 * PITCH + 1
  const mapX = sheetRight + 24 + 3 * 6 + 6
  const mapY = 8 + (16 + 6) + (8 + 4)
  // cell (0, 0) of the box is map cell (2, 1) = tile 1: its row 0 is "..6666.."
  assert.deepEqual(px(image, mapX + 2 * 4, mapY), DEFAULT_PALETTE[6])
  assert.deepEqual(px(image, mapX, mapY), DEFAULT_PALETTE[0], 'colour 0 of a drawn tile shows the background colour')
  assert.deepEqual(px(image, mapX + 3 * 4 + 1, mapY + 3 * 4 + 1), DEFAULT_PALETTE[6], 'centre of the lantern')
  // cell (2, 0) of the box is map cell (4, 1) = empty: a different shade from colour 0
  const empty = px(image, mapX + 2 * 32 + 8, mapY + 8)
  assert.notDeepEqual(empty, DEFAULT_PALETTE[0])
  assert.notDeepEqual(empty, DEFAULT_PALETTE[6])
  // cell (3, 0) = map cell (5, 1) = tile 1 again; cell (0, 1) = map cell (2, 2) = tile 1; cell (1, 1) empty
  assert.deepEqual(px(image, mapX + 3 * 32 + 8, mapY), DEFAULT_PALETTE[6])
  assert.deepEqual(px(image, mapX + 8, mapY + 32), DEFAULT_PALETTE[6])
  assert.deepEqual(px(image, mapX + 32 + 8, mapY + 32 + 8), empty)
})

test('no map panel for an empty map or when asked to leave it out', () => {
  const withMap = renderSheet(hello)
  const without = renderSheet(hello, { map: false })
  const none = renderSheet(emptyCart())
  assert.ok(without.width < withMap.width)
  assert.equal(without.width, none.width)
  assert.equal(without.height, none.height)
  assert.equal(without.mapScale, 0)
  assert.deepEqual(without.info.map, withMap.info.map, 'the info still describes the map')
})

test('a full 128 × 64 map is drawn at 1× and the picture stays a sane size', () => {
  const cart = emptyCart()
  setSheet(cart, 8, 0, 6)
  cart.map.fill(1)
  const image = renderSheet(cart)
  assert.equal(image.mapScale, 1)
  assert.ok(image.width < 1800 && image.height < 800, `${image.width} × ${image.height}`)
  assert.deepEqual(image.info.map, { x: 0, y: 0, w: 128, h: 64, cells: 8192, tiles: [1] })
})

test('scale changes the size; bad scales are refused', () => {
  const small = renderSheet(hello, { scale: 1, map: false })
  const big = renderSheet(hello, { scale: 8, map: false })
  assert.ok(small.width < 400 && small.height < 250, `${small.width} × ${small.height}`)
  assert.ok(big.width > 16 * 64)
  assert.throws(() => renderSheet(hello, { scale: 0 }), /scale must be a whole number from 1 to 16/)
  assert.throws(() => renderSheet(hello, { scale: 2.5 }), /scale/)
  assert.throws(() => renderSheet(hello, { scale: 17 }), /scale/)
})

test('a custom palette is used for sprites and swatches', () => {
  const palette = DEFAULT_PALETTE.map((c) => [...c])
  palette[6] = [1, 2, 3]
  const image = renderSheet(hello, { palette })
  const [ox, oy] = spriteOrigin(1)
  assert.deepEqual(px(image, ox + 2 * 4, oy), [1, 2, 3])
})

test('the palette strip shows all sixteen colours in order', () => {
  const image = renderSheet(hello, { map: false })
  const found = []
  // scan one row through the swatches (they sit under the sheet)
  const y = SHEET_Y + 16 * PITCH + 1 + 12 + 16 + 4 + 10
  for (let x = 0; x < image.width; x++) {
    const colour = px(image, x, y).join()
    const index = DEFAULT_PALETTE.findIndex((c) => c.join() === colour)
    if (index >= 0 && found[found.length - 1] !== index) found.push(index)
  }
  assert.deepEqual(found, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15])
})

test('Canvas: fill clips to the surface and text draws glyphs from the console font', () => {
  const canvas = new Canvas(20, 10, [9, 9, 9])
  canvas.fill(-5, -5, 8, 8, [1, 2, 3])
  canvas.fill(18, 8, 50, 50, [4, 5, 6])
  const at = (x, y) => [...canvas.rgba.subarray((y * 20 + x) * 4, (y * 20 + x) * 4 + 4)]
  assert.deepEqual(at(0, 0), [1, 2, 3, 255])
  assert.deepEqual(at(2, 2), [1, 2, 3, 255])
  assert.deepEqual(at(3, 3), [9, 9, 9, 255])
  assert.deepEqual(at(19, 9), [4, 5, 6, 255])

  const page = new Canvas(40, 20, [0, 0, 0])
  const end = page.text('Hi', 2, 2, [255, 255, 255])
  assert.equal(end, 2 + 12)
  const lit = page.rgba.filter((v, i) => i % 4 === 0 && v === 255).length
  assert.ok(lit > 10 && lit < 60, `lit pixels: ${lit}`)
  const doubled = new Canvas(80, 40, [0, 0, 0])
  doubled.text('Hi', 2, 2, [255, 255, 255], 2)
  assert.equal(doubled.rgba.filter((v, i) => i % 4 === 0 && v === 255).length, lit * 4)
  // spaces and characters outside the font draw nothing but still advance
  const blank = new Canvas(40, 10, [0, 0, 0])
  assert.equal(blank.text(' é\n', 0, 0, [255, 255, 255]), 18)
  assert.ok(blank.rgba.every((v, i) => i % 4 === 3 || v === 0))
  assert.equal(textWidth('abc', 2), 36)
})
