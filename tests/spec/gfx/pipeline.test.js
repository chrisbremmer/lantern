// Black-box tests of the pixel pipeline and the state registers
// (docs/spec/02-graphics.md §1, §2, §6; docs/spec/01-machine.md §1).
// Every expected value here is worked out by hand from the spec.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SCREEN_W, SCREEN_H, MEM, REG, DEFAULT_PALETTE } from '../../../src/spec/memory.js'
import { Gpu, fresh, pixel, expectScreen, inked, i16 } from './harness.js'

const INT_MAX = 2147483647
const INT_MIN = -2147483648

const clipBytes = (ram) => [...ram.slice(REG.CLIP_X, REG.CLIP_H + 1)]
const cameraBytes = (ram) => [...ram.slice(REG.CAMERA_X, REG.CAMERA_Y + 2)]
const remapBytes = (ram) => [...ram.slice(REG.REMAP, REG.REMAP + 16)]
const IDENTITY = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]

/** Assert that VRAM is entirely colour `c`. */
function expectBlank(ram, c, what) {
  expectScreen(ram, () => c, what)
}

// ---- packing ------------------------------------------------------------------------

test('packing: screen pixel (x, y) is in byte y*96 + (x >> 1); even x low nibble, odd x high', () => {
  const { ram, gpu } = fresh()
  const colourAt = (x, y) => (x * 7 + y * 13 + 1) & 15
  for (let y = 0; y < SCREEN_H; y++) {
    for (let x = 0; x < SCREEN_W; x++) gpu.plot(x, y, colourAt(x, y))
  }
  for (let y = 0; y < SCREEN_H; y++) {
    for (let i = 0; i < 96; i++) {
      const want = colourAt(2 * i, y) | (colourAt(2 * i + 1, y) << 4)
      assert.equal(ram[y * 96 + i], want, `VRAM byte for pixels (${2 * i}, ${y}) and (${2 * i + 1}, ${y})`)
    }
  }
  for (let a = MEM.SPRITES; a < MEM.SPRITES + MEM.SPRITES_SIZE; a++) {
    assert.equal(ram[a], 0, `plotting the whole screen must not touch the sprite sheet (ram[0x${a.toString(16)}])`)
  }
})

test('packing: drawing one pixel keeps the other pixel of its byte', () => {
  const { ram, gpu } = fresh()
  ram[20 * 96 + 5] = 0xab // pixels (10, 20) = 0xb and (11, 20) = 0xa
  gpu.plot(10, 20, 3)
  assert.equal(ram[20 * 96 + 5], 0xa3)
  gpu.plot(11, 20, 4)
  assert.equal(ram[20 * 96 + 5], 0x43)
  // last pixel of the screen is the high nibble of the last VRAM byte
  gpu.plot(191, 127, 0xe)
  assert.equal(ram[0x2fff], 0xe0)
  gpu.plot(190, 127, 1)
  assert.equal(ram[0x2fff], 0xe1)
})

// ---- clear ---------------------------------------------------------------------------

test('clear: fills all 12,288 VRAM bytes with c & 15 in both nibbles', () => {
  const cases = [
    [0, 0x00],
    [3, 0x33],
    [15, 0xff],
    [16, 0x00],
    [0x17, 0x77],
    [-1, 0xff],
    [255, 0xff],
    [256 + 9, 0x99],
    [INT_MIN, 0x00],
    [INT_MAX, 0xff],
  ]
  for (const [c, byte] of cases) {
    const { ram, gpu } = fresh()
    ram.fill(0x5a, 0, MEM.VRAM_SIZE)
    ram.fill(0xc3, MEM.SPRITES, MEM.SPRITES + 64)
    gpu.clear(c)
    for (let a = 0; a < MEM.VRAM_SIZE; a++) assert.equal(ram[a], byte, `clear(${c}): VRAM byte ${a}`)
    for (let a = MEM.SPRITES; a < MEM.SPRITES + 64; a++) assert.equal(ram[a], 0xc3, `clear(${c}) must stop at the end of VRAM`)
  }
})

test('clear: ignores clip, camera and remap', () => {
  const { ram, gpu } = fresh()
  gpu.clip(10, 10, 5, 5)
  gpu.camera(1000, -1000)
  gpu.remap(9, 2)
  gpu.clear(9)
  expectBlank(ram, 9, 'clear(9) with clip(10,10,5,5), camera(1000,-1000), remap(9,2)')
  ram.set([0, 0, 0, 0], REG.CLIP_X) // an empty clip rectangle, poked
  gpu.clear(4)
  expectBlank(ram, 4, 'clear(4) with an empty clip rectangle')
})

// ---- plot ----------------------------------------------------------------------------

test('plot: colour is c & 15', () => {
  const { ram, gpu } = fresh()
  const cases = [[0x17, 7], [16, 0], [-1, 15], [255, 15], [0x100 + 5, 5], [INT_MIN, 0], [INT_MAX, 15], [-16 + 3, 3]]
  gpu.clear(9)
  cases.forEach(([c, want], i) => {
    gpu.plot(i, 0, c)
    assert.equal(pixel(ram, i, 0), want, `plot(${i}, 0, ${c})`)
  })
})

test('plot: positions off the screen do nothing — no wrapping to another row, column or memory area', () => {
  const { ram, gpu } = fresh()
  const before = ram.slice()
  const off = [
    [-1, 5], [192, 5], [5, -1], [5, 128], [-1, -1], [192, 128], [193, 0], [-192, 0], [384, 3], [0, 256],
    [256, 0], [0, 129], [191, 128], [192, 127], [-2, 127], [1000, 1000], [-1000, -1000],
    [65536, 0], [0, 65536], [65536 + 7, 9], [-65536, 0], [0, -65536], [INT_MAX, 0], [INT_MIN, 0], [0, INT_MAX], [0, INT_MIN],
  ]
  for (const [x, y] of off) {
    gpu.plot(x, y, 5)
    assert.deepEqual(inked(ram), [], `plot(${x}, ${y}, 5) must not draw anything`)
  }
  assert.equal(Buffer.compare(ram, before), 0, 'off-screen plots must not change any byte of RAM')
  // the four corners are on screen
  gpu.plot(0, 0, 1)
  gpu.plot(191, 0, 2)
  gpu.plot(0, 127, 3)
  gpu.plot(191, 127, 4)
  assert.deepEqual(inked(ram), ['0,0', '191,0', '0,127', '191,127'])
})

// ---- coordinates are clamped to 16 bits --------------------------------------------------

test('coordinates beyond 16 bits are clamped to −32768 … 32767, not wrapped', () => {
  {
    // 40000 clamps to 32767, which the camera puts at screen x = 10
    const { ram, gpu } = fresh()
    gpu.camera(32757, 0)
    gpu.plot(40000, 5, 6)
    assert.deepEqual(inked(ram), ['10,5'], 'plot(40000, 5) with camera(32757, 0)')
  }
  {
    const { ram, gpu } = fresh()
    gpu.camera(-32768, -32768)
    gpu.plot(-40000, -99999, 6) // clamps to (−32768, −32768) = screen (0, 0)
    assert.deepEqual(inked(ram), ['0,0'], 'plot(-40000, -99999) with camera(-32768, -32768)')
  }
  {
    const { ram, gpu } = fresh()
    gpu.camera(0, 32767 - 20)
    gpu.plot(7, INT_MAX, 6)
    assert.deepEqual(inked(ram), ['7,20'], 'plot(7, 2147483647) with camera(0, 32747)')
  }
  {
    // 65536 + 3 must not behave like 3
    const { ram, gpu } = fresh()
    gpu.plot(65536 + 3, 0, 6)
    gpu.plot(0, 65536 + 3, 6)
    gpu.plot(-65536 + 3, 0, 6)
    assert.deepEqual(inked(ram), [], 'coordinates must not wrap modulo 65536')
  }
})

test('clamping applies to point, fill, disc, sprite and print positions too', () => {
  {
    const { gpu } = fresh()
    gpu.clear(0)
    gpu.plot(10, 5, 9)
    gpu.camera(32757, 0)
    // the pixel at screen (10, 5) is logical (32767, 5); 40000 clamps to it
    assert.equal(gpu.point(40000, 5), 9, 'point(40000, 5) with camera(32757, 0)')
    assert.equal(gpu.point(65536 + 10, 5), 9, 'point(65546, 5) clamps to 32767 as well')
  }
  {
    // x clamps to −32768, so a 7300-wide fill spans logical −32768 … −25469: the whole
    // screen width when the camera is at −32768. Without the clamp it would end at x = 67.
    const { ram, gpu } = fresh()
    gpu.camera(-32768, 0)
    gpu.fill(-40000, 3, 7300, 2, 6)
    expectScreen(ram, (x, y) => (y === 3 || y === 4 ? 6 : 0), 'fill(-40000, 3, 7300, 2) with camera(-32768, 0)')
  }
  {
    const { ram, gpu } = fresh()
    gpu.camera(32767 - 50, -50)
    gpu.disc(40000, 0, 1, 6) // centre clamps to (32767, 0) = screen (50, 50)
    expectScreen(ram, (x, y) => (Math.abs(x - 50) <= 1 && Math.abs(y - 50) <= 1 ? 6 : 0), 'disc(40000, 0, 1) with camera(32717, -50)')
  }
  {
    const { ram, gpu } = fresh()
    ram[MEM.SPRITES] = 0x07 // sprite 0, pixel (0, 0) = 7
    gpu.camera(32767 - 30, 32767 - 40)
    gpu.sprite(0, 99999, 99999, 0, 1, 1)
    assert.deepEqual(inked(ram), ['30,40'], 'sprite(0, 99999, 99999) with camera(32737, 32727)')
  }
  {
    const { ram, gpu } = fresh()
    gpu.line(-100000, 5, 100000, 5, 6) // clamps to a line right across the screen
    expectScreen(ram, (x, y) => (y === 5 ? 6 : 0), 'line(-100000, 5, 100000, 5)')
  }
})

test('line: clamped end points change the slope exactly as the spec says', () => {
  // (0,0) → (131072, 100) clamps to (0,0) → (32767, 100). Tracing the spec's algorithm:
  // err starts at 32767 − 100 and drops by 100 per step; y first steps when
  // 2·err <= 32767, i.e. on the step that drew x = 163. So row 0 holds x = 0 … 163 and
  // row 1 holds x = 164 … 191. (Unclamped, the whole visible part would be on row 0.)
  const { ram, gpu } = fresh()
  gpu.line(0, 0, 131072, 100, 6)
  expectScreen(ram, (x, y) => ((y === 0 && x <= 163) || (y === 1 && x >= 164) ? 6 : 0), 'line(0, 0, 131072, 100)')
})

// ---- camera --------------------------------------------------------------------------------

test('camera: register is two signed 16-bit little-endian values, clamped', () => {
  const cases = [
    [[0, 0], [0x00, 0x00, 0x00, 0x00]],
    [[1, 2], [0x01, 0x00, 0x02, 0x00]],
    [[-1, -2], [0xff, 0xff, 0xfe, 0xff]],
    [[300, -300], [0x2c, 0x01, 0xd4, 0xfe]],
    [[255, 256], [0xff, 0x00, 0x00, 0x01]],
    [[32767, -32768], [0xff, 0x7f, 0x00, 0x80]],
    [[32768, -32769], [0xff, 0x7f, 0x00, 0x80]],
    [[100000, -100000], [0xff, 0x7f, 0x00, 0x80]],
    [[65536, 65537], [0xff, 0x7f, 0xff, 0x7f]],
    [[-65536, -65535], [0x00, 0x80, 0x00, 0x80]],
    [[INT_MAX, INT_MIN], [0xff, 0x7f, 0x00, 0x80]],
  ]
  for (const [args, bytes] of cases) {
    const { ram, gpu } = fresh()
    gpu.camera(...args)
    assert.deepEqual(cameraBytes(ram), bytes, `camera(${args.join(', ')})`)
  }
})

test('camera: drawing and point use logical − camera', () => {
  const { ram, gpu } = fresh()
  gpu.camera(10, 5)
  gpu.plot(10, 5, 4)
  gpu.plot(201, 132, 6)
  gpu.plot(9, 5, 7) // screen (−1, 0): off
  gpu.plot(202, 132, 7) // screen (192, 127): off
  assert.deepEqual(inked(ram), ['0,0', '191,127'])
  assert.equal(pixel(ram, 0, 0), 4)
  assert.equal(pixel(ram, 191, 127), 6)
  assert.equal(gpu.point(10, 5), 4)
  assert.equal(gpu.point(201, 132), 6)
  assert.equal(gpu.point(0, 0), 0) // screen (−10, −5)

  gpu.camera(-10, -5)
  gpu.plot(0, 0, 9)
  assert.equal(pixel(ram, 10, 5), 9)
  assert.equal(gpu.point(0, 0), 9)
  assert.equal(gpu.point(-10, -5), 4) // screen (0, 0) again

  gpu.camera(0, 0)
  assert.equal(gpu.point(10, 5), 9)
})

test('camera: the extreme positions work without wrapping', () => {
  {
    const { ram, gpu } = fresh()
    gpu.camera(32767, 32767)
    gpu.plot(32767, 32767, 3)
    gpu.plot(32766, 32767, 5) // screen (−1, 0)
    assert.deepEqual(inked(ram), ['0,0'])
  }
  {
    const { ram, gpu } = fresh()
    gpu.camera(-32768, -32768)
    gpu.plot(-32768 + 191, -32768 + 127, 3)
    gpu.plot(-32768, -32768, 4)
    gpu.plot(32767, 32767, 5) // screen (65535, 65535): far off, and must not wrap to (−1, −1) or anywhere else
    gpu.plot(0, 0, 5) // screen (32768, 32768)
    assert.deepEqual(inked(ram), ['0,0', '191,127'])
  }
  {
    const { ram, gpu } = fresh()
    gpu.camera(32767, 0)
    gpu.fill(-32768, 0, 300, 5, 5) // screen x = −65535 …: nowhere near
    gpu.line(-32768, 3, -32000, 3, 5)
    gpu.disc(-32768, 3, 20, 5)
    assert.deepEqual(inked(ram), [])
  }
})

test('camera: a poked CAMERA register has the same effect as camera()', () => {
  const { ram, gpu } = fresh()
  ram.set([0x0a, 0x00, 0xfb, 0xff], REG.CAMERA_X) // (10, −5)
  gpu.plot(10, -5, 4)
  gpu.plot(12, 0, 6)
  assert.deepEqual(inked(ram), ['0,0', '2,5'])
  assert.equal(gpu.point(12, 0), 6)
  // and the Gpu keeps no private copy: after camera(), a poke still wins
  gpu.camera(100, 100)
  ram.fill(0, REG.CAMERA_X, REG.CAMERA_X + 4)
  gpu.plot(50, 60, 8)
  assert.equal(pixel(ram, 50, 60), 8)
})

// ---- point ---------------------------------------------------------------------------------

test('point: reads either nibble; 0 off screen; ignores clip and remap', () => {
  const { ram, gpu } = fresh()
  gpu.clear(7)
  gpu.plot(6, 3, 12)
  gpu.plot(7, 3, 9)
  assert.equal(gpu.point(6, 3), 12)
  assert.equal(gpu.point(7, 3), 9)
  assert.equal(gpu.point(8, 3), 7)
  ram[MEM.SPRITES] = 0xff // what a read just past the end of VRAM would find
  ram[MEM.VRAM_SIZE - 1] = 0x21
  assert.equal(gpu.point(190, 127), 1)
  assert.equal(gpu.point(191, 127), 2)
  const off = [[-1, 0], [192, 0], [0, -1], [0, 128], [192, 127], [-1, 127], [191, 128], [1000, 5], [5, -1000], [65536, 0], [0, 65536], [INT_MAX, 0], [0, INT_MIN]]
  for (const [x, y] of off) assert.equal(gpu.point(x, y), 0, `point(${x}, ${y}) is off screen`)

  gpu.clip(0, 0, 1, 1)
  assert.equal(gpu.point(6, 3), 12, 'point ignores the clip rectangle')
  gpu.remap(12, 4)
  gpu.remap(7, 1)
  assert.equal(gpu.point(6, 3), 12, 'point ignores REMAP')
  assert.equal(gpu.point(100, 100), 7)
})

test('point: does not draw or change anything', () => {
  const { ram, gpu } = fresh()
  gpu.clear(5)
  gpu.camera(3, 3)
  const before = ram.slice()
  for (let i = -5; i < 200; i += 7) gpu.point(i, i - 20)
  assert.equal(Buffer.compare(ram, before), 0)
})

// ---- clip ----------------------------------------------------------------------------------

test('clip: stores x0, y0, x1 − x0, y1 − y0 of the intersection with the screen', () => {
  const cases = [
    [[0, 0, 192, 128], [0, 0, 192, 128]],
    [[10, 20, 30, 40], [10, 20, 30, 40]],
    [[-10, 120, 50, 50], [0, 120, 40, 8]],
    [[-10, -10, 5, 5], [0, 0, 0, 0]], // entirely left of and above the screen
    [[-5, -5, 10, 10], [0, 0, 5, 5]],
    [[190, 126, 100, 100], [190, 126, 2, 2]],
    [[191, 127, 1, 1], [191, 127, 1, 1]],
    [[192, 128, 5, 5], [192, 128, 0, 0]],
    [[300, 300, 10, 10], [192, 128, 0, 0]],
    [[50, 50, -10, -10], [50, 50, 0, 0]], // negative sizes give an empty rectangle
    [[50, 50, 0, 5], [50, 50, 0, 5]],
    [[50, 50, 5, 0], [50, 50, 5, 0]],
    [[-100, -100, 1000, 1000], [0, 0, 192, 128]],
    [[0, 0, 193, 129], [0, 0, 192, 128]],
    [[1, 1, 191, 127], [1, 1, 191, 127]],
    [[100, 60, -200, 10], [100, 60, 0, 10]],
    [[-1000000, -1000000, 1000100, 1000050], [0, 0, 100, 50]],
    [[INT_MIN, INT_MIN, INT_MAX, INT_MAX], [0, 0, 0, 0]], // x + w = −1
    [[INT_MAX, INT_MAX, 0, 0], [192, 128, 0, 0]],
    [[0, 0, INT_MAX, INT_MAX], [0, 0, 192, 128]],
  ]
  for (const [args, bytes] of cases) {
    const { ram, gpu } = fresh()
    gpu.clip(...args)
    assert.deepEqual(clipBytes(ram), bytes, `clip(${args.join(', ')})`)
  }
})

test('clip: x + w is computed without 32-bit overflow', () => {
  // "everything to the right of x = 100": 100 + 2147483647 is far beyond the screen, so
  // x1 = 192. A wrapping 32-bit sum would be negative and give an empty rectangle.
  const { ram, gpu } = fresh()
  gpu.clip(100, 60, INT_MAX, INT_MAX)
  assert.deepEqual(clipBytes(ram), [100, 60, 92, 68], 'clip(100, 60, 2147483647, 2147483647)')
})

test('clip: restricts every pixel; edges are inclusive at x0, y0 and exclusive at x0 + w, y0 + h', () => {
  const { ram, gpu } = fresh()
  gpu.clip(10, 20, 30, 40)
  gpu.fill(0, 0, 192, 128, 5)
  expectScreen(ram, (x, y) => (x >= 10 && x < 40 && y >= 20 && y < 60 ? 5 : 0), 'fill of the whole screen under clip(10, 20, 30, 40)')
  gpu.plot(9, 20, 7)
  gpu.plot(40, 20, 7)
  gpu.plot(10, 19, 7)
  gpu.plot(10, 60, 7)
  gpu.plot(10, 20, 8)
  gpu.plot(39, 59, 9)
  expectScreen(
    ram,
    (x, y) => (x === 10 && y === 20 ? 8 : x === 39 && y === 59 ? 9 : x >= 10 && x < 40 && y >= 20 && y < 60 ? 5 : 0),
    'plots at the edges of clip(10, 20, 30, 40)'
  )
})

test('clip: empty rectangles draw nothing at all', () => {
  for (const args of [[50, 50, 0, 10], [50, 50, 10, 0], [50, 50, -5, -5], [192, 0, 10, 10], [0, 128, 10, 10], [-20, -20, 10, 10]]) {
    const { ram, gpu } = fresh()
    gpu.clip(...args)
    gpu.fill(-100, -100, 1000, 1000, 5)
    gpu.line(0, 0, 191, 127, 6)
    gpu.disc(96, 64, 100, 7)
    gpu.plot(50, 50, 8)
    assert.deepEqual(inked(ram), [], `clip(${args.join(', ')})`)
  }
})

test('clip: is in screen space — the camera moves the picture, not the clip rectangle', () => {
  const { ram, gpu } = fresh()
  gpu.camera(100, 50)
  gpu.clip(10, 10, 5, 5)
  gpu.fill(100, 50, 100, 100, 2) // logical (100,50) is screen (0,0)
  expectScreen(ram, (x, y) => (x >= 10 && x < 15 && y >= 10 && y < 15 ? 2 : 0), 'camera(100, 50) + clip(10, 10, 5, 5)')
  assert.deepEqual(clipBytes(ram), [10, 10, 5, 5], 'camera() must not rewrite the clip registers')
  gpu.camera(-3, -3)
  assert.deepEqual(clipBytes(ram), [10, 10, 5, 5])
})

test('clip: poked CLIP registers are obeyed, and a rectangle that sticks out is still cut at the screen', () => {
  {
    const { ram, gpu } = fresh()
    ram.set([188, 124, 100, 100], REG.CLIP_X)
    const before = ram.slice(MEM.VRAM_SIZE)
    gpu.fill(0, 0, 192, 128, 5)
    gpu.fill(180, 120, 300, 300, 6)
    expectScreen(ram, (x, y) => (x >= 188 && y >= 124 ? 6 : 0), 'CLIP = 188, 124, 100, 100 (poked)')
    assert.equal(Buffer.compare(ram.subarray(MEM.VRAM_SIZE), before), 0, 'nothing outside VRAM may change')
  }
  {
    // CLIP_X + CLIP_W = 260 does not fit in a byte; it must not wrap round to 4
    const { ram, gpu } = fresh()
    ram.set([250, 0, 10, 128], REG.CLIP_X)
    gpu.fill(0, 0, 192, 128, 5)
    assert.deepEqual(inked(ram), [], 'CLIP_X = 250, CLIP_W = 10')
  }
  {
    const { ram, gpu } = fresh()
    ram.set([100, 0, 255, 255], REG.CLIP_X)
    gpu.fill(0, 0, 192, 128, 5)
    expectScreen(ram, (x) => (x >= 100 ? 5 : 0), 'CLIP = 100, 0, 255, 255 (poked)')
  }
  {
    // no private copy: clip() then a poke
    const { ram, gpu } = fresh()
    gpu.clip(0, 0, 4, 4)
    ram.set([0, 0, 192, 128], REG.CLIP_X)
    gpu.plot(100, 100, 5)
    assert.equal(pixel(ram, 100, 100), 5)
  }
})

// ---- remap ---------------------------------------------------------------------------------

test('remap: REMAP[from & 15] = to & 15; a negative `from` restores the identity table', () => {
  const { ram, gpu } = fresh()
  assert.deepEqual(remapBytes(ram), IDENTITY)
  gpu.remap(3, 12)
  assert.deepEqual(remapBytes(ram), [0, 1, 2, 12, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15])
  gpu.remap(16 + 5, 0x1f) // from & 15 = 5, to & 15 = 15
  assert.deepEqual(remapBytes(ram), [0, 1, 2, 12, 4, 15, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15])
  gpu.remap(0, -1) // to & 15 = 15
  gpu.remap(15, 256) // to & 15 = 0
  gpu.remap(255, 7) // from & 15 = 15 (255 is not negative)
  assert.deepEqual(remapBytes(ram), [15, 1, 2, 12, 4, 15, 6, 7, 8, 9, 10, 11, 12, 13, 14, 7])
  gpu.remap(-1, 9) // `to` is irrelevant
  assert.deepEqual(remapBytes(ram), IDENTITY)
  gpu.remap(2, 2)
  gpu.remap(4, 6)
  gpu.remap(INT_MIN, 0)
  assert.deepEqual(remapBytes(ram), IDENTITY, 'any negative `from` resets')
  gpu.remap(4, 6)
  gpu.remap(-16, 3) // −16 & 15 would be 0, but negative means reset
  assert.deepEqual(remapBytes(ram), IDENTITY)
})

test('remap: applies once to every drawn colour, after masking the colour to 4 bits', () => {
  const { ram, gpu } = fresh()
  gpu.remap(1, 2)
  gpu.remap(2, 3)
  gpu.plot(0, 0, 1) // → 2, not 3: the table is looked up once
  gpu.plot(1, 0, 2) // → 3
  gpu.plot(2, 0, 0x11) // 0x11 & 15 = 1 → 2
  gpu.plot(3, 0, 5) // untouched entry
  gpu.remap(7, 0)
  gpu.plot(4, 0, 7) // drawn as 0 on top of…
  assert.deepEqual([0, 1, 2, 3].map((x) => pixel(ram, x, 0)), [2, 3, 2, 5])
  gpu.clear(9)
  gpu.plot(4, 0, 7)
  assert.equal(pixel(ram, 4, 0), 0, 'a colour remapped to 0 is drawn as 0, not skipped')
  gpu.fill(10, 10, 2, 2, 1)
  gpu.line(20, 20, 22, 20, 1)
  gpu.disc(30, 30, 0, 1)
  gpu.ring(40, 40, 0, 1)
  gpu.rect(50, 50, 1, 1, 1)
  for (const [x, y] of [[10, 10], [11, 11], [20, 20], [22, 20], [30, 30], [40, 40], [50, 50]]) {
    assert.equal(pixel(ram, x, y), 2, `shape pixel (${x}, ${y}) drawn with colour 1 under remap(1, 2)`)
  }
})

test('remap: a poked REMAP table is obeyed, low nibble only', () => {
  const { ram, gpu } = fresh()
  ram[REG.REMAP + 2] = 14
  ram[REG.REMAP + 3] = 0xab // only 0xb counts
  ram[REG.REMAP + 4] = 0xf0 // → 0
  gpu.clear(5)
  gpu.plot(0, 0, 2)
  gpu.plot(1, 0, 3)
  gpu.plot(2, 0, 4)
  assert.deepEqual([pixel(ram, 0, 0), pixel(ram, 1, 0), pixel(ram, 2, 0), pixel(ram, 3, 0)], [14, 0xb, 0, 5])
  assert.equal(ram[0], 0xbe, 'the high nibble of a REMAP byte must not leak into the neighbouring pixel')
  assert.equal(ram[1], 0x50)
  // no private copy: remap() then a poke
  gpu.remap(6, 1)
  ram[REG.REMAP + 6] = 8
  gpu.plot(10, 0, 6)
  assert.equal(pixel(ram, 10, 0), 8)
})

// ---- key -----------------------------------------------------------------------------------

test('key: KEY = c & 15, or 0xFF for any negative c', () => {
  const cases = [[0, 0], [5, 5], [15, 15], [16, 0], [0x25, 5], [255, 15], [256, 0], [-1, 0xff], [-2, 0xff], [-16, 0xff], [INT_MIN, 0xff], [INT_MAX, 15]]
  for (const [c, want] of cases) {
    const { ram, gpu } = fresh()
    ram[REG.KEY] = 0x77
    gpu.key(c)
    assert.equal(ram[REG.KEY], want, `key(${c})`)
  }
})

// ---- palette -------------------------------------------------------------------------------

test('palette: boot values are Lantern-16', () => {
  const { ram } = fresh()
  const hexes = ['0d0b1a', '2b2140', '4a3a6b', '7b6aa0', 'c9c3d9', 'fff8e7', 'ffd866', 'ff9e3d', 'e8553a', '9c2f4a', '5a3a2e', 'a8704a', '3fa66b', '1f5c5a', '3b8fd9', '8fe0e8']
  hexes.forEach((h, i) => {
    const got = [...ram.slice(REG.PALETTE + 3 * i, REG.PALETTE + 3 * i + 3)].map((b) => b.toString(16).padStart(2, '0')).join('')
    assert.equal(got, h, `palette entry ${i}`)
    assert.deepEqual([...ram.slice(REG.PALETTE + 3 * i, REG.PALETTE + 3 * i + 3)], [...DEFAULT_PALETTE[i]])
  })
})

test('palette: entry i & 15 becomes (r & 255, g & 255, b & 255); negative i restores all 16', () => {
  const { ram, gpu } = fresh()
  const original = ram.slice(REG.PALETTE, REG.PALETTE + 48)
  gpu.palette(1, 255, 0, 128)
  assert.deepEqual([...ram.slice(REG.PALETTE + 3, REG.PALETTE + 6)], [255, 0, 128])
  gpu.palette(16 + 2, 256 + 1, -1, 0x1ff) // entry 2 = (1, 255, 255)
  assert.deepEqual([...ram.slice(REG.PALETTE + 6, REG.PALETTE + 9)], [1, 255, 255])
  gpu.palette(15, 1, 2, 3)
  assert.deepEqual([...ram.slice(REG.PALETTE + 45, REG.PALETTE + 48)], [1, 2, 3])
  gpu.palette(255, 9, 8, 7) // 255 & 15 = 15
  assert.deepEqual([...ram.slice(REG.PALETTE + 45, REG.PALETTE + 48)], [9, 8, 7])
  gpu.palette(0, INT_MIN, INT_MAX, -256)
  assert.deepEqual([...ram.slice(REG.PALETTE, REG.PALETTE + 3)], [0, 255, 0])
  // entries that were not set keep their defaults
  assert.deepEqual([...ram.slice(REG.PALETTE + 9, REG.PALETTE + 45)], [...original.slice(9, 45)])
  assert.equal(ram[REG.REMAP], 0, 'palette(15, …) must not write past the palette')
  gpu.palette(-1, 50, 60, 70)
  assert.deepEqual([...ram.slice(REG.PALETTE, REG.PALETTE + 48)], [...original], 'palette(-1, …) restores the defaults')
  gpu.palette(3, 1, 1, 1)
  gpu.palette(INT_MIN, 0, 0, 0)
  assert.deepEqual([...ram.slice(REG.PALETTE, REG.PALETTE + 48)], [...original])
})

test('palette: changes colours only when a frame is presented — VRAM and drawing are untouched', () => {
  const { ram, gpu } = fresh()
  gpu.clear(3)
  gpu.plot(5, 5, 7)
  const vram = ram.slice(0, MEM.VRAM_SIZE)
  gpu.palette(3, 1, 2, 3)
  gpu.palette(7, 0, 0, 0)
  assert.equal(Buffer.compare(ram.subarray(0, MEM.VRAM_SIZE), vram), 0)
  gpu.plot(6, 5, 7)
  assert.equal(pixel(ram, 6, 5), 7, 'the palette does not change which index is drawn')
  assert.equal(gpu.point(6, 5), 7)
})

// ---- reset ---------------------------------------------------------------------------------

test('reset: sets palette, remap, key, camera and clip to their boot values — and nothing else', () => {
  const ram = new Uint8Array(0x10000).fill(0x5a)
  const gpu = new Gpu(ram)
  ram.fill(0x5a) // whatever the constructor did, start from a known image
  gpu.reset()
  const want = new Uint8Array(0x10000).fill(0x5a)
  DEFAULT_PALETTE.forEach(([r, g, b], i) => want.set([r, g, b], 0x7100 + 3 * i))
  want.set(IDENTITY, 0x7130)
  want[0x7140] = 0
  want.set([0, 0, 0, 0], 0x7142)
  want.set([0, 0, 192, 128], 0x7146)
  for (let a = 0; a < 0x10000; a++) {
    if (ram[a] !== want[a]) {
      assert.fail(`after reset(), ram[0x${a.toString(16)}] is 0x${ram[a].toString(16)} but should be 0x${want[a].toString(16)}`)
    }
  }
})

test('reset: undoes camera, clip, remap, key and palette calls', () => {
  const { ram, gpu } = fresh()
  const boot = ram.slice()
  gpu.camera(-7, 900)
  gpu.clip(3, 4, 5, 6)
  gpu.remap(1, 9)
  gpu.key(-1)
  gpu.palette(4, 1, 2, 3)
  gpu.reset()
  assert.equal(Buffer.compare(ram, boot), 0)
  assert.equal(i16(ram, REG.CAMERA_X), 0)
  gpu.plot(191, 127, 1)
  assert.equal(pixel(ram, 191, 127), 1)
})

test('two Gpus on two RAMs do not share any state', () => {
  const a = fresh()
  const b = fresh()
  a.gpu.camera(50, 50)
  a.gpu.clip(0, 0, 1, 1)
  a.gpu.remap(5, 9)
  b.gpu.plot(60, 60, 5)
  assert.equal(pixel(b.ram, 60, 60), 5)
  assert.deepEqual(inked(a.ram), [])
  assert.deepEqual(clipBytes(b.ram), [0, 0, 192, 128])
})
