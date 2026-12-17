import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inflateSync } from 'node:zlib'
import { encodePNG, decodePNG, crc32 } from '../../../src/host/png.js'

const ascii = (bytes, start, n) => String.fromCharCode(...bytes.subarray(start, start + n))

/** Split a PNG into chunks without trusting our own decoder. */
function chunksOf(png) {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  const chunks = []
  let o = 8
  while (o < png.length) {
    const length = view.getUint32(o)
    chunks.push({
      type: ascii(png, o + 4, 4),
      data: png.subarray(o + 8, o + 8 + length),
      crc: view.getUint32(o + 8 + length),
      crcOver: png.subarray(o + 4, o + 8 + length),
    })
    o += 12 + length
  }
  assert.equal(o, png.length, 'chunks must end exactly at the end of the file')
  return chunks
}

/** A bitwise CRC-32 written separately from the table-driven one under test. */
function slowCrc(bytes) {
  let c = 0xffffffff
  for (const b of bytes) {
    c ^= b
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1
  }
  return (c ^ 0xffffffff) >>> 0
}

function gradient(width, height) {
  const rgba = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      rgba[i] = (x * 37 + y) & 255
      rgba[i + 1] = (y * 53) & 255
      rgba[i + 2] = (x ^ y) & 255
      rgba[i + 3] = 255 - ((x + y) & 127)
    }
  }
  return rgba
}

test('crc32 matches the published check value', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926)
  assert.equal(crc32(new Uint8Array(0)), 0)
  assert.equal(crc32(new TextEncoder().encode('IEND')), 0xae426082)
})

test('crc32 honours start and end', () => {
  const bytes = new TextEncoder().encode('xx123456789yy')
  assert.equal(crc32(bytes, 2, 11), 0xcbf43926)
})

test('a 1 × 1 image has the right signature, chunks and CRCs', () => {
  const png = encodePNG(Uint8Array.of(10, 20, 30, 255), 1, 1)
  assert.ok(png instanceof Uint8Array)
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const chunks = chunksOf(png)
  assert.deepEqual(chunks.map((c) => c.type), ['IHDR', 'IDAT', 'IEND'])
  for (const c of chunks) assert.equal(c.crc, slowCrc(c.crcOver), `CRC of ${c.type}`)

  const [ihdr, idat, iend] = chunks
  assert.equal(ihdr.data.length, 13)
  assert.deepEqual([...ihdr.data], [0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0])
  assert.equal(iend.data.length, 0)
  assert.equal(iend.crc, 0xae426082)
  assert.deepEqual([...inflateSync(idat.data)], [0, 10, 20, 30, 255])
})

test('the IDAT stream holds one filter byte and the RGBA bytes per row', () => {
  const rgba = gradient(5, 3)
  const idat = chunksOf(encodePNG(rgba, 5, 3)).find((c) => c.type === 'IDAT')
  const raw = inflateSync(idat.data)
  assert.equal(raw.length, 3 * (1 + 5 * 4))
  for (let y = 0; y < 3; y++) {
    assert.equal(raw[y * 21], 0, 'filter type 0')
    assert.deepEqual([...raw.subarray(y * 21 + 1, y * 21 + 21)], [...rgba.subarray(y * 20, y * 20 + 20)])
  }
})

test('round trip through the decoder at scale 1', () => {
  const rgba = gradient(17, 9)
  const back = decodePNG(encodePNG(rgba, 17, 9))
  assert.equal(back.width, 17)
  assert.equal(back.height, 9)
  assert.deepEqual(back.rgba, rgba)
})

test('integer upscaling is nearest neighbour: every pixel becomes a scale × scale block', () => {
  const w = 7, h = 4
  const rgba = gradient(w, h)
  for (const scale of [2, 3, 5]) {
    const png = encodePNG(rgba, w, h, scale)
    const ihdr = chunksOf(png)[0].data
    const view = new DataView(ihdr.buffer, ihdr.byteOffset, ihdr.byteLength)
    assert.equal(view.getUint32(0), w * scale)
    assert.equal(view.getUint32(4), h * scale)
    const back = decodePNG(png)
    assert.equal(back.width, w * scale)
    assert.equal(back.height, h * scale)
    for (let y = 0; y < h * scale; y++) {
      for (let x = 0; x < w * scale; x++) {
        const s = (Math.floor(y / scale) * w + Math.floor(x / scale)) * 4
        const d = (y * w * scale + x) * 4
        for (let k = 0; k < 4; k++) {
          assert.equal(back.rgba[d + k], rgba[s + k], `scale ${scale} pixel (${x}, ${y}) channel ${k}`)
        }
      }
    }
  }
})

test('a full 192 × 128 screen at scale 3', () => {
  const rgba = gradient(192, 128)
  const png = encodePNG(rgba, 192, 128, 3)
  const back = decodePNG(png)
  assert.equal(back.width, 576)
  assert.equal(back.height, 384)
  assert.deepEqual([...back.rgba.subarray(0, 4)], [...rgba.subarray(0, 4)])
  const last = (383 * 576 + 575) * 4
  assert.deepEqual([...back.rgba.subarray(last, last + 4)], [...rgba.subarray(rgba.length - 4)])
})

test('accepts a Uint8ClampedArray and does not modify its input', () => {
  const rgba = new Uint8ClampedArray(gradient(3, 3))
  const copy = rgba.slice()
  const back = decodePNG(encodePNG(rgba, 3, 3, 2))
  assert.deepEqual(rgba, copy)
  assert.equal(back.width, 6)
})

test('the same pixels always give the same bytes', () => {
  const rgba = gradient(32, 32)
  assert.deepEqual(encodePNG(rgba, 32, 32, 2), encodePNG(rgba, 32, 32, 2))
})

test('bad arguments are refused with a clear message', () => {
  const px = new Uint8Array(4)
  assert.throws(() => encodePNG(px, 2, 1), /expected 8 bytes of RGBA for 2 × 1 pixels, got 4/)
  assert.throws(() => encodePNG(px, 0, 1), /width and height/)
  assert.throws(() => encodePNG(px, 1, 1.5), /width and height/)
  assert.throws(() => encodePNG(px, 1, 1, 0), /scale must be a whole number/)
  assert.throws(() => encodePNG(px, 1, 1, 2.5), /scale must be a whole number/)
  assert.throws(() => encodePNG(null, 1, 1), /expected 4 bytes/)
})

test('the decoder rejects damaged files', () => {
  const png = encodePNG(gradient(4, 4), 4, 4)
  const notPng = png.slice()
  notPng[1] = 0x51
  assert.throws(() => decodePNG(notPng), /bad signature/)
  const flipped = png.slice()
  flipped[20] ^= 1 // inside IHDR data
  assert.throws(() => decodePNG(flipped), /bad CRC in chunk IHDR/)
  assert.throws(() => decodePNG(png.subarray(0, png.length - 12)), /no IEND/)
  assert.throws(() => decodePNG(png.subarray(0, png.length - 5)), /truncated|past the end/)
})
