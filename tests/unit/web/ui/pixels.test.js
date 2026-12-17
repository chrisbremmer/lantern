import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { measurePixelText, rasterizePixelText, bitmapRuns, wrapPixelText, GLYPH_W, GLYPH_H } from '../../../../web/lib/ui/pixel-font.js'
import { PALETTE_HEX, COLOR_NAMES, resolveColor, rgbToHex, paletteBytesToHex, wantsDarkInk } from '../../../../web/lib/ui/palette.js'
import { fitPixelScale, snapCssScale, pointerToPixel } from '../../../../web/lib/ui/scale.js'
import { FONT } from '../../../../src/machine/font.js'
import { DEFAULT_PALETTE } from '../../../../src/spec/memory.js'

const picture = ({ width, height, data }) => {
  const rows = []
  for (let y = 0; y < height; y++) rows.push([...data.subarray(y * width, (y + 1) * width)].map((v) => (v ? '#' : '.')).join(''))
  return rows
}

// ── pixel font ──────────────────────────────────────────────────────────

test('measurePixelText hugs the ink', () => {
  assert.deepEqual(measurePixelText('A'), { width: 5, height: 7, lines: ['A'] })
  assert.equal(measurePixelText('LANTERN').width, 7 * GLYPH_W - 1)
  assert.equal(measurePixelText('ab\ncdef').width, 4 * GLYPH_W - 1)
  assert.equal(measurePixelText('ab\ncdef').height, GLYPH_H + 7)
  assert.equal(measurePixelText('').width, 1, 'never a zero-sized canvas')
})

test('rasterizePixelText draws the firmware font, bit for bit', () => {
  const bitmap = rasterizePixelText('Lg')
  for (const [index, ch] of [...'Lg'].entries()) {
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 6; col++) {
        const x = index * 6 + col
        if (x >= bitmap.width) continue
        const expected = FONT[(ch.charCodeAt(0) - 32) * 8 + row] & (0x20 >> col) ? 1 : 0
        assert.equal(bitmap.data[row * bitmap.width + x], expected, `${ch} row ${row} col ${col}`)
      }
    }
  }
})

test('a space is blank and characters outside ASCII become ?', () => {
  assert.equal(rasterizePixelText(' ').data.some(Boolean), false)
  assert.deepEqual(picture(rasterizePixelText('é')), picture(rasterizePixelText('?')))
  assert.deepEqual(picture(rasterizePixelText('\u0007')), picture(rasterizePixelText('?')))
})

test('lines are eight pixels apart', () => {
  const one = picture(rasterizePixelText('H'))
  const two = picture(rasterizePixelText('H\nH'))
  assert.deepEqual(two.slice(0, 7), one)
  assert.equal(two[7], '.....')
  assert.deepEqual(two.slice(8), one)
})

test('lineHeight spreads the lines and align centres the short ones', () => {
  const one = picture(rasterizePixelText('H'))
  const loose = picture(rasterizePixelText('H\nH', { lineHeight: 10 }))
  assert.equal(loose.length, 17)
  assert.deepEqual(loose.slice(0, 7), one)
  assert.deepEqual(loose.slice(7, 10), ['.....', '.....', '.....'])
  assert.deepEqual(loose.slice(10), one)
  assert.deepEqual(measurePixelText('a\nb', { lineHeight: 10 }).height, 17)
  assert.equal(rasterizePixelText('H\nH', { lineHeight: 2 }).height, 14, 'lines never overlap')

  const centred = picture(rasterizePixelText('HHH\nH', { align: 'center' }))
  assert.equal(centred[0].length, 17)
  assert.equal(centred[8], '......' + one[0] + '......')
  const left = picture(rasterizePixelText('HHH\nH'))
  assert.equal(left[8], one[0] + '............')
})

test('bitmapRuns covers exactly the ink', () => {
  const bitmap = rasterizePixelText('Wick 42!')
  const painted = new Uint8Array(bitmap.data.length)
  for (const [x, y, n] of bitmapRuns(bitmap)) for (let i = 0; i < n; i++) painted[y * bitmap.width + x + i]++
  assert.deepEqual([...painted], [...bitmap.data])
  assert.deepEqual(bitmapRuns({ width: 4, height: 1, data: Uint8Array.of(1, 1, 0, 1) }), [[0, 0, 2], [3, 0, 1]])
})

test('wrapPixelText breaks at spaces and cuts words that are too long', () => {
  assert.equal(wrapPixelText('The quick brown fox', 9), 'The quick\nbrown fox')
  assert.equal(wrapPixelText('The quick brown fox', 100), 'The quick brown fox')
  assert.equal(wrapPixelText('a\nb c', 1), 'a\nb\nc')
  assert.equal(wrapPixelText('abcdefgh ij', 3), 'abc\ndef\ngh\nij')
  assert.equal(wrapPixelText('', 5), '')
  for (const line of wrapPixelText('Lantern is a small glowing machine in a dark, warm workshop', 12).split('\n')) {
    assert.ok(line.length <= 12, line)
  }
})

// ── palette ─────────────────────────────────────────────────────────────

test('the UI palette is the machine palette', () => {
  assert.equal(PALETTE_HEX.length, 16)
  assert.equal(PALETTE_HEX[0], '#0d0b1a')
  assert.equal(PALETTE_HEX[6], '#ffd866')
  DEFAULT_PALETTE.forEach((rgb, i) => assert.equal(PALETTE_HEX[i], rgbToHex(rgb)))
})

test('tokens.css repeats Lantern-16 exactly', () => {
  const css = fs.readFileSync(new URL('../../../../web/styles/tokens.css', import.meta.url), 'utf8')
  COLOR_NAMES.forEach((name, index) => {
    const match = css.match(new RegExp(`--c-${name}:\\s*(#[0-9a-fA-F]{6});`))
    assert.ok(match, `tokens.css has no --c-${name}`)
    assert.equal(match[1].toLowerCase(), PALETTE_HEX[index], `--c-${name}`)
    assert.match(css, new RegExp(`--pal-${index}:\\s*var\\(--c-${name}\\);`), `--pal-${index}`)
  })
})

test('the other style sheets use tokens, not literal colours', () => {
  for (const file of ['base.css', 'components.css']) {
    const css = fs.readFileSync(new URL(`../../../../web/styles/${file}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    const literals = css.match(/#[0-9a-fA-F]{3,8}\b|\brgba?\(\s*\d/g) ?? []
    assert.deepEqual(literals, [], `${file} has literal colours`)
  }
})

test('resolveColor accepts indices, names, roles, triples and CSS colours', () => {
  assert.equal(resolveColor(6), '#ffd866')
  assert.equal(resolveColor('lantern'), '#ffd866')
  assert.equal(resolveColor('Paper'), '#fff8e7')
  assert.equal(resolveColor('deep teal'), '#1f5c5a')
  assert.equal(resolveColor('teal'), '#1f5c5a')
  assert.equal(resolveColor('accent'), '#ffd866')
  assert.equal(resolveColor('text'), '#fff8e7')
  assert.equal(resolveColor('danger'), '#e8553a')
  assert.match(resolveColor('dim'), /^#[0-9a-f]{6}$/)
  assert.equal(resolveColor([255, 0, 16]), '#ff0010')
  assert.equal(resolveColor('#123456'), '#123456')
  assert.equal(resolveColor('rebeccapurple'), 'rebeccapurple')
  assert.throws(() => resolveColor(16), /0–15/)
  assert.throws(() => resolveColor(1.5), /0–15/)
  assert.throws(() => resolveColor(/** @type {any} */ (null)), /Cannot use null as a colour/)
})

test('paletteBytesToHex reads 48 register bytes', () => {
  const bytes = new Uint8Array(48)
  DEFAULT_PALETTE.forEach((rgb, i) => bytes.set(rgb, i * 3))
  assert.deepEqual(paletteBytesToHex(bytes), [...PALETTE_HEX])
})

test('wantsDarkInk knows light paints from dark ones', () => {
  const light = ['mist', 'paper', 'lantern', 'flame', 'ice']
  COLOR_NAMES.forEach((name, i) => {
    if (light.includes(name)) assert.equal(wantsDarkInk(PALETTE_HEX[i]), true, name)
  })
  for (const dark of ['night', 'plum', 'dusk', 'wine', 'bark', 'teal']) assert.equal(wantsDarkInk(resolveColor(dark)), false, dark)
})

// ── integer scaling ─────────────────────────────────────────────────────

test('fitPixelScale picks the largest whole scale that fits', () => {
  assert.deepEqual(fitPixelScale({ width: 192, height: 128, availWidth: 1000, availHeight: 700 }), { scale: 5, cssScale: 5, cssWidth: 960, cssHeight: 640 })
  assert.equal(fitPixelScale({ width: 192, height: 128, availWidth: 960, availHeight: 640 }).scale, 5, 'an exact fit fits')
  assert.equal(fitPixelScale({ width: 192, height: 128, availWidth: 959, availHeight: 640 }).scale, 4)
  assert.equal(fitPixelScale({ width: 192, height: 128, availWidth: 5000, availHeight: 300 }).scale, 2, 'height limits too')
})

test('fitPixelScale counts device pixels, so a 2× display gets half steps', () => {
  const phone = fitPixelScale({ width: 192, height: 128, availWidth: 390, availHeight: 700, dpr: 2 })
  assert.deepEqual(phone, { scale: 4, cssScale: 2, cssWidth: 384, cssHeight: 256 })
  const half = fitPixelScale({ width: 192, height: 128, availWidth: 500, availHeight: 700, dpr: 2 })
  assert.deepEqual(half, { scale: 5, cssScale: 2.5, cssWidth: 480, cssHeight: 320 })
  const three = fitPixelScale({ width: 192, height: 128, availWidth: 390, availHeight: 700, dpr: 3 })
  assert.equal(three.scale, 6)
  assert.equal(three.cssWidth, 384)
  const odd = fitPixelScale({ width: 192, height: 128, availWidth: 600, availHeight: 600, dpr: 1.5 })
  assert.equal(odd.scale, 4, '600 × 1.5 = 900 device px → 4 device px per pixel')
  assert.equal(Number.isInteger(odd.scale), true)
  assert.equal(odd.cssWidth * 1.5, 192 * 4)
})

test('fitPixelScale never goes below the minimum and respects the maximum', () => {
  assert.equal(fitPixelScale({ width: 192, height: 128, availWidth: 100, availHeight: 50 }).scale, 1)
  assert.equal(fitPixelScale({ width: 192, height: 128, availWidth: 0, availHeight: 0 }).scale, 1)
  assert.equal(fitPixelScale({ width: 192, height: 128, availWidth: -5, availHeight: NaN }).scale, 1)
  assert.equal(fitPixelScale({ width: 192, height: 128, availWidth: 5000, availHeight: 5000, max: 4 }).scale, 4)
  assert.equal(fitPixelScale({ width: 192, height: 128, availWidth: 100, availHeight: 100, min: 2 }).scale, 2)
  assert.equal(fitPixelScale({ width: 192, height: 128, availWidth: 1000, availHeight: 700, dpr: 0 }).scale, 5, 'a broken ratio counts as 1')
})

test('wholeCss keeps the CSS scale whole as well', () => {
  const fit = fitPixelScale({ width: 192, height: 128, availWidth: 500, availHeight: 700, dpr: 2, wholeCss: true })
  assert.deepEqual(fit, { scale: 4, cssScale: 2, cssWidth: 384, cssHeight: 256 })
  const fractional = fitPixelScale({ width: 192, height: 128, availWidth: 600, availHeight: 600, dpr: 1.5, wholeCss: true })
  assert.equal(fractional.cssScale, 3)
  assert.equal(fractional.cssWidth, 576)
})

test('snapCssScale lands on whole device pixels', () => {
  assert.equal(snapCssScale(3, 1), 3)
  assert.equal(snapCssScale(3.4, 1), 3)
  assert.equal(snapCssScale(3.3, 2), 3.5)
  assert.equal(snapCssScale(0.1, 1), 1)
  assert.equal(snapCssScale(0.1, 2), 0.5)
  assert.equal(snapCssScale(4, 1.25) * 1.25, 5)
})

test('pointerToPixel maps the viewport to source pixels', () => {
  const rect = { left: 100, top: 50, width: 384, height: 256 }
  assert.deepEqual(pointerToPixel(100, 50, rect, 192, 128), { x: 0, y: 0, inside: true })
  assert.deepEqual(pointerToPixel(101.9, 51.9, rect, 192, 128), { x: 0, y: 0, inside: true })
  assert.deepEqual(pointerToPixel(102, 52, rect, 192, 128), { x: 1, y: 1, inside: true })
  assert.deepEqual(pointerToPixel(483.9, 305.9, rect, 192, 128), { x: 191, y: 127, inside: true })
  assert.deepEqual(pointerToPixel(484, 306, rect, 192, 128), { x: 192, y: 128, inside: false })
  assert.deepEqual(pointerToPixel(99, 49, rect, 192, 128), { x: -1, y: -1, inside: false })
  assert.doesNotThrow(() => pointerToPixel(0, 0, { left: 0, top: 0, width: 0, height: 0 }, 8, 8))
})
