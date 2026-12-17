// A small PNG reader for comparing screenshots (8-bit RGB or RGBA, not interlaced:
// what headless Chrome writes). Node only; zero dependencies.

import fs from 'node:fs'
import zlib from 'node:zlib'

/**
 * @param {string} file
 * @returns {{ width: number, height: number, data: Uint8Array }}  RGBA, 4 bytes a pixel
 */
export function readPng(file) {
  const buf = fs.readFileSync(file)
  let at = 8
  let width = 0
  let height = 0
  let colorType = 0
  const idat = []
  while (at < buf.length) {
    const length = buf.readUInt32BE(at)
    const type = buf.toString('latin1', at + 4, at + 8)
    const body = buf.subarray(at + 8, at + 8 + length)
    if (type === 'IHDR') {
      width = body.readUInt32BE(0)
      height = body.readUInt32BE(4)
      const depth = body[8]
      colorType = body[9]
      if (depth !== 8 || (colorType !== 6 && colorType !== 2) || body[12] !== 0) {
        throw new Error(`readPng: ${file} is not an 8-bit RGB(A) PNG without interlacing`)
      }
    } else if (type === 'IDAT') idat.push(body)
    else if (type === 'IEND') break
    at += 12 + length
  }
  const raw = zlib.inflateSync(Buffer.concat(idat))
  const bpp = colorType === 6 ? 4 : 3
  const stride = width * bpp
  const out = new Uint8Array(width * height * 4)
  let prev = new Uint8Array(stride)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    const cur = new Uint8Array(stride)
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0
      const b = prev[x]
      const c = x >= bpp ? prev[x - bpp] : 0
      let v = line[x]
      if (filter === 1) v += a
      else if (filter === 2) v += b
      else if (filter === 3) v += (a + b) >> 1
      else if (filter === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a)
        const pb = Math.abs(p - b)
        const pc = Math.abs(p - c)
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      cur[x] = v & 255
    }
    for (let x = 0; x < width; x++) {
      out[(y * width + x) * 4] = cur[x * bpp]
      out[(y * width + x) * 4 + 1] = cur[x * bpp + 1]
      out[(y * width + x) * 4 + 2] = cur[x * bpp + 2]
      out[(y * width + x) * 4 + 3] = bpp === 4 ? cur[x * bpp + 3] : 255
    }
    prev = cur
  }
  return { width, height, data: out }
}

/**
 * Compare two images of the same size.
 * @returns {{ differing: number, inked: number }}  pixels that differ by more than `tolerance`
 *   in any channel, and pixels that are "ink" (red) in either picture
 */
export function comparePng(a, b, tolerance = 24) {
  if (a.width !== b.width || a.height !== b.height) throw new Error(`comparePng: ${a.width}×${a.height} vs ${b.width}×${b.height}`)
  let differing = 0
  let inked = 0
  for (let i = 0; i < a.data.length; i += 4) {
    const ink = a.data[i] > 120 && a.data[i + 1] < 90 ? 1 : b.data[i] > 120 && b.data[i + 1] < 90 ? 1 : 0
    inked += ink
    if (Math.abs(a.data[i] - b.data[i]) > tolerance || Math.abs(a.data[i + 1] - b.data[i + 1]) > tolerance || Math.abs(a.data[i + 2] - b.data[i + 2]) > tolerance) differing++
  }
  return { differing, inked }
}

/**
 * How far the red ink of `b` sits from the red ink of `a`. Each band of `bandH` rows
 * (one line of text) is cut into clusters of inked columns separated by blank columns
 * (roughly one glyph each); the ink centroids of a cluster in the two pictures are
 * compared. Anti-aliasing differences do not count; a shift of half a pixel does.
 *
 * @returns {{ dx: number, dy: number, clusters: number, missing: number }}  the largest
 *   shifts in px, how many clusters were compared, and how many had ink in one picture only
 */
export function inkDrift(a, b, bandH = 20) {
  let dx = 0
  let dy = 0
  let clusters = 0
  let missing = 0
  const W = a.width
  const red = (img, i) => Math.max(0, img.data[i] - img.data[i + 1] - 40)
  for (let y0 = 0; y0 < a.height; y0 += bandH) {
    const y1 = Math.min(a.height, y0 + bandH)
    const colA = new Float64Array(W)
    const colB = new Float64Array(W)
    const rowA = new Float64Array(W)
    const rowB = new Float64Array(W)
    for (let y = y0; y < y1; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4
        const ra = red(a, i)
        const rb = red(b, i)
        colA[x] += ra
        colB[x] += rb
        rowA[x] += ra * y
        rowB[x] += rb * y
      }
    }
    let x = 0
    while (x < W) {
      if (colA[x] + colB[x] === 0) {
        x++
        continue
      }
      const first = x
      let ax = 0, aw = 0, bx = 0, bw = 0, ay = 0, by = 0
      while (x < W && colA[x] + colB[x] > 0) {
        ax += colA[x] * x; aw += colA[x]; ay += rowA[x]
        bx += colB[x] * x; bw += colB[x]; by += rowB[x]
        x++
      }
      if (aw + bw < 300) continue // a speck at the edge of the band
      if (first === 0 || x === W) continue // a glyph cut off by the edge of the picture
      if (Math.min(aw, bw) < Math.max(aw, bw) * 0.6) {
        missing++
        continue
      }
      clusters++
      dx = Math.max(dx, Math.abs(bx / bw - ax / aw))
      dy = Math.max(dy, Math.abs(by / bw - ay / aw))
    }
  }
  return { dx, dy, clusters, missing }
}
