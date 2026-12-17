import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { sheetPixel, sheetToRgba, spriteColors, minimapRgba, parseColor } from '../../../../web/tools/map/pixels.js'
import { hex2, flagBits, describeCell, describeRect, describeBrush } from '../../../../web/tools/map/status.js'
import { DEFAULT_PREFS, sanitizePrefs, prefsFrom } from '../../../../web/tools/map/prefs.js'
import { singleBrush, brushFromSheet, brushFromText, MAP_W } from '../../../../web/tools/map/ops.js'
import { createView } from '../../../../web/tools/map/view.js'
import { PALETTE_HEX } from '../../../../web/lib/ui/palette.js'

const PALETTE = PALETTE_HEX.map((hex) => parseColor(hex))
const DOM_FREE = ['ops.js', 'view.js', 'editor.js', 'pixels.js', 'status.js', 'prefs.js']
const codeOf = (name) =>
  fs
    .readFileSync(new URL(`../../../../web/tools/map/${name}`, import.meta.url), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '')

describe('pixels', () => {
  test('the logic modules of the map tool use no DOM and import only each other', () => {
    for (const name of DOM_FREE) {
      const code = codeOf(name)
      assert.doesNotMatch(code, /\b(document|window|ImageData|HTMLElement|HTMLCanvasElement|requestAnimationFrame|localStorage|navigator)\b/, name)
      for (const [, path] of code.matchAll(/from '([^']+)'/g)) assert.match(path, /^\.\/[a-z]+\.js$/, `${name} imports ${path}`)
    }
  })

  test('sheet pixels: 4 bits each, the even x in the low nibble', () => {
    const sprites = new Uint8Array(8192)
    sprites[0] = 0x21 // x 0 = 1, x 1 = 2
    sprites[64 * 9 + 4] = 0xf0 // row 9, x 9 = 15
    assert.equal(sheetPixel(sprites, 0, 0), 1)
    assert.equal(sheetPixel(sprites, 1, 0), 2)
    assert.equal(sheetPixel(sprites, 8, 9), 0)
    assert.equal(sheetPixel(sprites, 9, 9), 15)
  })

  test('sheetToRgba: the palette, and colour 0 transparent unless the key is off', () => {
    const sprites = new Uint8Array(8192)
    sprites[0] = 0x60
    const rgba = sheetToRgba(sprites, PALETTE)
    assert.deepEqual([...rgba.subarray(0, 4)], [...PALETTE[0], 0])
    assert.deepEqual([...rgba.subarray(4, 8)], [...PALETTE[6], 255])
    const solid = sheetToRgba(sprites, PALETTE, -1)
    assert.equal(solid[3], 255)
  })

  test('spriteColors: the average of visible pixels; sprite 0 and empty sprites are clear', () => {
    const sprites = new Uint8Array(8192)
    // Sprite 1 (x 8–15, y 0–7): every pixel colour 6.
    for (let y = 0; y < 8; y++) for (let b = 4; b < 8; b++) sprites[y * 64 + b] = 0x66
    // Sprite 0 has pixels too, but tile 0 is never drawn.
    sprites[0] = 0x66
    const colors = spriteColors(sprites, PALETTE)
    assert.deepEqual([...colors.subarray(4, 8)], [...PALETTE[6], 255])
    assert.equal(colors[3], 0)
    assert.equal(colors[2 * 4 + 3], 0)
  })

  test('minimapRgba: one opaque pixel per cell, the background where empty', () => {
    const colors = new Uint8Array(1024)
    colors.set([255, 0, 0, 255], 4)
    const map = new Uint8Array(8192)
    map[MAP_W + 2] = 1
    const out = minimapRgba(map, colors, [1, 2, 3])
    assert.deepEqual([...out.subarray(0, 4)], [1, 2, 3, 255])
    const i = (MAP_W + 2) * 4
    assert.deepEqual([...out.subarray(i, i + 4)], [255, 0, 0, 255])
  })

  test('parseColor reads the forms getComputedStyle gives', () => {
    assert.deepEqual(parseColor('#ffd866'), [255, 216, 102])
    assert.deepEqual(parseColor(' #fd6 '), [255, 221, 102])
    assert.deepEqual(parseColor('rgb(1, 2, 3)'), [1, 2, 3])
    assert.deepEqual(parseColor('rgba(1 2 3 / 0.5)'), [1, 2, 3])
    assert.deepEqual(parseColor('nonsense', [9, 9, 9]), [9, 9, 9])
  })
})

describe('status words', () => {
  test('hex2 and flagBits', () => {
    assert.equal(hex2(5), '05')
    assert.equal(hex2(0xab), 'AB')
    assert.deepEqual(flagBits(0x85), [0, 2, 7])
  })

  test('describeCell: map x, y, sprite, flags and the screen', () => {
    const map = new Uint8Array(8192)
    const flags = new Uint8Array(256)
    map[17 * MAP_W + 30] = 12
    flags[12] = 0x05
    const d = describeCell(map, flags, 30, 17)
    assert.equal(d.inside, true)
    assert.equal(d.cell, 'x 30  y 17')
    assert.equal(d.sprite, 'sprite 12')
    assert.equal(d.flags, 'flags 05 (bits 0 2)')
    assert.equal(d.screen, 'screen 1,1 at 6,1')
    assert.equal(describeCell(map, flags, 0, 0).sprite, 'sprite 0 (empty)')
    assert.equal(describeCell(map, flags, 0, 0).flags, 'flags 00')
  })

  test('describeCell off the map and with no pointer', () => {
    const map = new Uint8Array(8192)
    const flags = new Uint8Array(256)
    assert.equal(describeCell(map, flags, -1, 0).text, 'Off the map')
    assert.equal(describeCell(map, flags, null, null).inside, false)
  })

  test('describeRect and describeBrush', () => {
    assert.equal(describeRect({ x: 10, y: 2, w: 4, h: 3 }), '4 × 3 at 10, 2')
    assert.equal(describeRect(null), '')
    assert.equal(describeBrush(singleBrush(0)), 'Sprite 0: the empty tile (erases)')
    assert.equal(describeBrush(singleBrush(9)), 'Sprite 9')
    assert.equal(describeBrush(brushFromSheet(2, 1, 3, 2)), '2 × 2 sprites from 18')
    assert.equal(describeBrush({ w: 2, h: 1, tiles: Uint8Array.of(4, 1) }), '2 × 1 tiles from the map')
  })
})

describe('prefs', () => {
  test('nothing stored gives the defaults', () => {
    assert.deepEqual(sanitizePrefs(null), { ...DEFAULT_PREFS })
    assert.deepEqual(sanitizePrefs('junk'), { ...DEFAULT_PREFS })
  })

  test('bad values are repaired field by field', () => {
    const p = sanitizePrefs({ tool: 'laser', zoom: 5.6, grid: 'yes', flagBit: 12, left: -1e9, brush: 'zz', clipboard: '0102\n03' })
    assert.equal(p.tool, 'stamp')
    assert.equal(p.zoom, 6)
    assert.equal(p.grid, true)
    assert.equal(p.flagBit, 7)
    assert.equal(p.left, -64)
    assert.equal(p.brush, '01')
    assert.equal(p.clipboard, '')
  })

  test('prefsFrom stores what sanitizePrefs reads back', () => {
    const view = { ...createView({ width: 800, height: 600, zoom: 3, unit: 2 }), x: 120, y: 60 }
    const editor = { tool: 'fill', brush: brushFromSheet(1, 1, 2, 1), clipboard: singleBrush(5) }
    const p = prefsFrom(editor, view, { grid: false, screens: true, flagBit: 2 })
    assert.deepEqual(sanitizePrefs(JSON.parse(JSON.stringify(p))), p)
    assert.equal(p.left, 20)
    assert.equal(p.top, 10)
    assert.deepEqual(brushFromText(p.brush), editor.brush)
  })
})
