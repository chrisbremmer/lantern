// A minimal PNG writer (and a reader for the files it writes). Node-only: uses node:zlib.
// Format: 8-bit RGBA, no interlace, filter type 0 on every scanline.

import { deflateSync, inflateSync } from 'node:zlib'

const SIGNATURE = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)

const CRC_TABLE = new Uint32Array(256)
for (let n = 0; n < 256; n++) {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  CRC_TABLE[n] = c >>> 0
}

/**
 * CRC-32 (IEEE 802.3, as used by PNG and zip).
 * @param {Uint8Array} bytes
 * @param {number} [start]
 * @param {number} [end]
 * @returns {number} unsigned 32-bit
 */
export function crc32(bytes, start = 0, end = bytes.length) {
  let c = 0xffffffff
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/**
 * Encode RGBA pixels as a PNG file, optionally enlarged by a whole-number factor with
 * nearest-neighbour sampling (every source pixel becomes a scale × scale block).
 *
 * @param {Uint8Array | Uint8ClampedArray} rgba width × height × 4 bytes, row by row
 * @param {number} width source width in pixels
 * @param {number} height source height in pixels
 * @param {number} [scale] whole number ≥ 1
 * @returns {Uint8Array} the bytes of the .png file
 */
export function encodePNG(rgba, width, height, scale = 1) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new RangeError(`encodePNG: width and height must be whole numbers ≥ 1 (got ${width} × ${height})`)
  }
  if (!Number.isInteger(scale) || scale < 1) {
    throw new RangeError(`encodePNG: scale must be a whole number ≥ 1 (got ${scale})`)
  }
  if (!rgba || rgba.length !== width * height * 4) {
    throw new RangeError(
      `encodePNG: expected ${width * height * 4} bytes of RGBA for ${width} × ${height} pixels, ` +
        `got ${rgba ? rgba.length : rgba}`
    )
  }
  const outW = width * scale
  const outH = height * scale
  if (outW > 0x7fffffff || outH > 0x7fffffff || (outW * 4 + 1) * outH > 0x7fffffff) {
    throw new RangeError(`encodePNG: ${outW} × ${outH} pixels is too large`)
  }

  // Raw image data: each scanline is a filter byte (0 = none) followed by RGBA bytes.
  const stride = outW * 4 + 1
  const raw = new Uint8Array(stride * outH)
  for (let y = 0; y < height; y++) {
    const rowStart = y * scale * stride
    let o = rowStart + 1
    let i = y * width * 4
    for (let x = 0; x < width; x++, i += 4) {
      const r = rgba[i]
      const g = rgba[i + 1]
      const b = rgba[i + 2]
      const a = rgba[i + 3]
      for (let k = 0; k < scale; k++) {
        raw[o++] = r
        raw[o++] = g
        raw[o++] = b
        raw[o++] = a
      }
    }
    for (let k = 1; k < scale; k++) raw.copyWithin(rowStart + k * stride, rowStart, rowStart + stride)
  }

  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, outW)
  view.setUint32(4, outH)
  header[8] = 8 // bit depth
  header[9] = 6 // colour type: truecolour with alpha
  header[10] = 0 // compression: deflate
  header[11] = 0 // filter method
  header[12] = 0 // no interlace

  const chunks = [
    SIGNATURE,
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', new Uint8Array(0)),
  ]
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0))
  let offset = 0
  for (const c of chunks) {
    out.set(c, offset)
    offset += c.length
  }
  return out
}

/** One PNG chunk: length, type, data, CRC of type + data. */
function chunk(type, data) {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc32(out, 4, 8 + data.length))
  return out
}

/**
 * Decode a PNG file. Handles what Lantern's tools produce and the common cases beyond
 * it: 8-bit greyscale, RGB, palette, grey + alpha and RGBA, non-interlaced, all five
 * scanline filters. Checks the signature and every chunk CRC. Meant for tests and for
 * comparing screenshots, not as a general-purpose decoder.
 *
 * @param {Uint8Array} bytes
 * @returns {{ width: number, height: number, rgba: Uint8Array }}
 */
export function decodePNG(bytes) {
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== SIGNATURE[i]) throw new Error('decodePNG: not a PNG file (bad signature)')
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let offset = 8
  let width = 0
  let height = 0
  let colourType = -1
  let palette = null
  let transparency = null
  let sawEnd = false
  const idat = []
  while (offset < bytes.length) {
    if (offset + 12 > bytes.length) throw new Error('decodePNG: truncated chunk header')
    const length = view.getUint32(offset)
    const type = String.fromCharCode(bytes[offset + 4], bytes[offset + 5], bytes[offset + 6], bytes[offset + 7])
    const dataStart = offset + 8
    const dataEnd = dataStart + length
    if (dataEnd + 4 > bytes.length) throw new Error(`decodePNG: chunk ${type} runs past the end of the file`)
    const expected = view.getUint32(dataEnd)
    const actual = crc32(bytes, offset + 4, dataEnd)
    if (expected !== actual) throw new Error(`decodePNG: bad CRC in chunk ${type}`)
    const data = bytes.subarray(dataStart, dataEnd)
    if (type === 'IHDR') {
      width = view.getUint32(dataStart)
      height = view.getUint32(dataStart + 4)
      colourType = data[9]
      if (data[8] !== 8) throw new Error(`decodePNG: only 8-bit images are supported (bit depth ${data[8]})`)
      if (data[12] !== 0) throw new Error('decodePNG: interlaced images are not supported')
    } else if (type === 'PLTE') {
      palette = data
    } else if (type === 'tRNS') {
      transparency = data
    } else if (type === 'IDAT') {
      idat.push(data)
    } else if (type === 'IEND') {
      sawEnd = true
      break
    }
    offset = dataEnd + 4
  }
  if (colourType < 0) throw new Error('decodePNG: no IHDR chunk')
  if (!sawEnd) throw new Error('decodePNG: no IEND chunk')
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colourType]
  if (!channels) throw new Error(`decodePNG: unsupported colour type ${colourType}`)
  if (colourType === 3 && !palette) throw new Error('decodePNG: palette image without a PLTE chunk')

  const packed = new Uint8Array(idat.reduce((n, c) => n + c.length, 0))
  let p = 0
  for (const c of idat) {
    packed.set(c, p)
    p += c.length
  }
  const raw = new Uint8Array(inflateSync(packed))
  const stride = width * channels
  if (raw.length !== (stride + 1) * height) {
    throw new Error(`decodePNG: image data is ${raw.length} bytes, expected ${(stride + 1) * height}`)
  }

  // Undo the scanline filters in place.
  const pixels = new Uint8Array(stride * height)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]
    const src = y * (stride + 1) + 1
    const dst = y * stride
    for (let x = 0; x < stride; x++) {
      const left = x >= channels ? pixels[dst + x - channels] : 0
      const up = y > 0 ? pixels[dst + x - stride] : 0
      const upLeft = y > 0 && x >= channels ? pixels[dst + x - stride - channels] : 0
      let predictor
      if (filter === 0) predictor = 0
      else if (filter === 1) predictor = left
      else if (filter === 2) predictor = up
      else if (filter === 3) predictor = (left + up) >> 1
      else if (filter === 4) {
        const pa = Math.abs(up - upLeft)
        const pb = Math.abs(left - upLeft)
        const pc = Math.abs(left + up - 2 * upLeft)
        predictor = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft
      } else throw new Error(`decodePNG: unknown filter type ${filter} on row ${y}`)
      pixels[dst + x] = (raw[src + x] + predictor) & 0xff
    }
  }

  const rgba = new Uint8Array(width * height * 4)
  for (let i = 0, o = 0; i < width * height; i++, o += 4) {
    const s = i * channels
    if (colourType === 6) {
      rgba[o] = pixels[s]
      rgba[o + 1] = pixels[s + 1]
      rgba[o + 2] = pixels[s + 2]
      rgba[o + 3] = pixels[s + 3]
    } else if (colourType === 2) {
      rgba[o] = pixels[s]
      rgba[o + 1] = pixels[s + 1]
      rgba[o + 2] = pixels[s + 2]
      rgba[o + 3] = 255
    } else if (colourType === 0 || colourType === 4) {
      rgba[o] = rgba[o + 1] = rgba[o + 2] = pixels[s]
      rgba[o + 3] = colourType === 4 ? pixels[s + 1] : 255
    } else {
      const index = pixels[s]
      rgba[o] = palette[index * 3]
      rgba[o + 1] = palette[index * 3 + 1]
      rgba[o + 2] = palette[index * 3 + 2]
      rgba[o + 3] = transparency && index < transparency.length ? transparency[index] : 255
    }
  }
  return { width, height, rgba }
}
