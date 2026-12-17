// The sprite sheet as bytes. No DOM.
//
// The sheet is the 8192 bytes of RAM 0x3000–0x4FFF (docs/spec/06-cart.md §2): 128 × 128
// pixels at 4 bits each, two pixels per byte, the pixel with the EVEN x in the LOW
// nibble (docs/spec/01-machine.md §1). Sprite n is the 8 × 8 block whose top-left
// pixel is ((n % 16) × 8, (n >> 4) × 8).
//
// Everything else in the sprite editor works on "regions": a plain Uint8Array of
// w × h colour indices (one byte per pixel, row by row), read from and written back to
// the sheet with readRegion / writeRegion.

export const SHEET_SIZE = 128
export const SHEET_BYTES = 8192
export const SPRITE_SIZE = 8
export const SPRITES_PER_ROW = 16
export const SPRITE_COUNT = 256
/** Selection sizes the editor offers, in sprites per side. */
export const BLOCK_SIZES = Object.freeze([1, 2, 4])

/**
 * Colour index of one sheet pixel; 0 outside the sheet.
 * @param {Uint8Array} sheet 8192 bytes
 * @param {number} x 0–127
 * @param {number} y 0–127
 * @returns {number} 0–15
 */
export function getPixel(sheet, x, y) {
  if (x < 0 || y < 0 || x >= SHEET_SIZE || y >= SHEET_SIZE) return 0
  const byte = sheet[y * 64 + (x >> 1)]
  return x & 1 ? byte >> 4 : byte & 15
}

/**
 * Set one sheet pixel; does nothing outside the sheet.
 * @param {Uint8Array} sheet
 * @param {number} x
 * @param {number} y
 * @param {number} c colour 0–15 (higher bits ignored)
 */
export function setPixel(sheet, x, y, c) {
  if (x < 0 || y < 0 || x >= SHEET_SIZE || y >= SHEET_SIZE) return
  const i = y * 64 + (x >> 1)
  const v = c & 15
  sheet[i] = x & 1 ? (sheet[i] & 0x0f) | (v << 4) : (sheet[i] & 0xf0) | v
}

/**
 * Copy a rectangle of the sheet into a region (one byte per pixel). Pixels outside the
 * sheet read as 0.
 * @param {Uint8Array} sheet
 * @param {number} x left, in sheet pixels
 * @param {number} y top
 * @param {number} w
 * @param {number} h
 * @returns {Uint8Array} w × h colour indices
 */
export function readRegion(sheet, x, y, w, h) {
  const out = new Uint8Array(w * h)
  for (let row = 0; row < h; row++) {
    for (let col = 0; col < w; col++) out[row * w + col] = getPixel(sheet, x + col, y + row)
  }
  return out
}

/**
 * Write a region back to the sheet. Pixels that would land outside the sheet are dropped.
 * @param {Uint8Array} sheet
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h
 * @param {ArrayLike<number>} pixels w × h colour indices
 */
export function writeRegion(sheet, x, y, w, h, pixels) {
  for (let row = 0; row < h; row++) {
    for (let col = 0; col < w; col++) setPixel(sheet, x + col, y + row, pixels[row * w + col])
  }
}

/**
 * The 128 × 128 sheet as one byte per pixel (for drawing the navigator).
 * @param {Uint8Array} sheet
 * @param {Uint8Array} [out] reused when given (16384 bytes)
 * @returns {Uint8Array}
 */
export function unpackSheet(sheet, out = new Uint8Array(SHEET_SIZE * SHEET_SIZE)) {
  for (let i = 0; i < SHEET_BYTES; i++) {
    const byte = sheet[i]
    out[i * 2] = byte & 15
    out[i * 2 + 1] = byte >> 4
  }
  return out
}

/**
 * Top-left sheet pixel of sprite n.
 * @param {number} n 0–255
 * @returns {{ x: number, y: number }}
 */
export function spriteOrigin(n) {
  const s = n & 255
  return { x: (s % SPRITES_PER_ROW) * SPRITE_SIZE, y: (s >> 4) * SPRITE_SIZE }
}

/**
 * The sprite under a sheet pixel.
 * @param {number} x 0–127
 * @param {number} y 0–127
 * @returns {number} 0–255, or -1 outside the sheet
 */
export function spriteAt(x, y) {
  if (x < 0 || y < 0 || x >= SHEET_SIZE || y >= SHEET_SIZE) return -1
  return (y >> 3) * SPRITES_PER_ROW + (x >> 3)
}

/**
 * The block of `size × size` sprites the editor shows when sprite `n` is picked. The
 * block never runs off the sheet: near the right or bottom edge it moves left or up
 * so that it still contains `n`.
 * @param {number} n 0–255
 * @param {number} size 1, 2 or 4
 * @returns {{ first: number, col: number, row: number, size: number, x: number, y: number, w: number, h: number }}
 *   first: top-left sprite of the block; x, y, w, h: the block in sheet pixels
 */
export function blockFor(n, size) {
  const s = n & 255
  const k = BLOCK_SIZES.includes(size) ? size : 1
  const col = Math.min(s % SPRITES_PER_ROW, SPRITES_PER_ROW - k)
  const row = Math.min(s >> 4, SPRITES_PER_ROW - k)
  return { first: row * SPRITES_PER_ROW + col, col, row, size: k, x: col * 8, y: row * 8, w: k * 8, h: k * 8 }
}

/**
 * The sprite numbers in a block, row by row.
 * @param {{ col: number, row: number, size: number }} block
 * @returns {number[]}
 */
export function spritesInBlock(block) {
  const out = []
  for (let r = 0; r < block.size; r++) for (let c = 0; c < block.size; c++) out.push((block.row + r) * 16 + block.col + c)
  return out
}

/**
 * The first sprite of each frame of an animation preview: `count` blocks of
 * `size × size` sprites laid side by side from `start`, moving down a block row at the
 * right edge of the sheet and coming round to the top after the bottom.
 * @param {number} start first sprite (its block is blockFor(start, size))
 * @param {number} count frames, 1–64
 * @param {number} size 1, 2 or 4
 * @returns {number[]}
 */
export function animationFrames(start, count, size) {
  const block = blockFor(start, size)
  // An unaligned start keeps its offset within the size × size grid on every row.
  const out = []
  let col = block.col
  let row = block.row
  for (let i = 0; i < Math.max(1, Math.min(64, count | 0)); i++) {
    out.push(row * 16 + col)
    col += block.size
    if (col + block.size > SPRITES_PER_ROW) {
      col = block.col % block.size
      row += block.size
      if (row + block.size > SPRITES_PER_ROW) row = block.row % block.size
    }
  }
  return out
}

/**
 * Does any pixel of the sprite differ from 0?
 * @param {Uint8Array} sheet
 * @param {number} n
 */
export function spriteIsEmpty(sheet, n) {
  const { x, y } = spriteOrigin(n)
  for (let row = 0; row < 8; row++) {
    const at = (y + row) * 64 + (x >> 1)
    for (let i = 0; i < 4; i++) if (sheet[at + i] !== 0) return false
  }
  return true
}

const HEX = '0123456789abcdef'

/**
 * Write pixels as text: rows of hex digits with `.` for 0, as in the cart's sprites
 * section. When the region is whole sprites and `first` is given, a `# N` / `# N WxH`
 * header comes first, so the text can be pasted straight into a cart.
 * @param {ArrayLike<number>} pixels
 * @param {number} w
 * @param {number} h
 * @param {number} [first] sprite number for the header
 * @returns {string}
 */
export function pixelsToText(pixels, w, h, first) {
  const lines = []
  if (first !== undefined && w % 8 === 0 && h % 8 === 0 && w > 0 && h > 0) {
    lines.push(w === 8 && h === 8 ? `# ${first}` : `# ${first} ${w / 8}x${h / 8}`)
  }
  for (let row = 0; row < h; row++) {
    let line = ''
    for (let col = 0; col < w; col++) {
      const c = pixels[row * w + col] & 15
      line += c === 0 ? '.' : HEX[c]
    }
    lines.push(line)
  }
  return lines.join('\n') + '\n'
}

/**
 * Read pixels written by pixelsToText, a block copied from a cart's sprites section, or
 * any rectangle of hex digits and dots. Header (`# …`), comment (`; …`) and blank lines
 * are skipped; every other line is a row and all rows must be the same length.
 * @param {string} text
 * @returns {{ ok: true, w: number, h: number, pixels: Uint8Array } | { ok: false, error: string }}
 */
export function textToPixels(text) {
  if (typeof text !== 'string') return { ok: false, error: 'There is no text to paste.' }
  const rows = []
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\r+$/, '').trim()
    if (line === '' || line.startsWith('#') || line.startsWith(';')) continue
    if (!/^[0-9a-fA-F.]+$/.test(line)) {
      return { ok: false, error: `Line ${i + 1} is not a row of pixels: use hex digits 0–f, or . for 0.` }
    }
    rows.push(line)
  }
  if (rows.length === 0) return { ok: false, error: 'The text has no rows of pixels.' }
  const w = rows[0].length
  const bad = rows.findIndex((r) => r.length !== w)
  if (bad >= 0) return { ok: false, error: `Row ${bad + 1} has ${rows[bad].length} pixels; the first row has ${w}. Every row must be as long as the first.` }
  if (w > SHEET_SIZE || rows.length > SHEET_SIZE) return { ok: false, error: `That is ${w} × ${rows.length} pixels; the sheet is only 128 × 128.` }
  const pixels = new Uint8Array(w * rows.length)
  rows.forEach((r, y) => {
    for (let x = 0; x < w; x++) pixels[y * w + x] = r[x] === '.' ? 0 : parseInt(r[x], 16)
  })
  return { ok: true, w, h: rows.length, pixels }
}
