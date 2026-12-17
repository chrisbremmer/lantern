// Gpu state calls and their register side effects — docs/spec/02-graphics.md §6 and
// the register table in 01-machine.md §1. "The registers are the truth."
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Gpu } from '../../../src/machine/gpu.js'
import { MEM, REG, DEFAULT_PALETTE } from '../../../src/spec/memory.js'
import { fresh, px, lit, countLit, setSheet } from './support.js'

const clipBytes = (ram) => [...ram.slice(REG.CLIP_X, REG.CLIP_H + 1)]
const remapBytes = (ram) => [...ram.slice(REG.REMAP, REG.REMAP + 16)]
const IDENTITY = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]

test('the register addresses are the ones in the spec', () => {
  assert.equal(REG.PALETTE, 0x7100)
  assert.equal(REG.REMAP, 0x7130)
  assert.equal(REG.KEY, 0x7140)
  assert.equal(REG.CAMERA_X, 0x7142)
  assert.equal(REG.CAMERA_Y, 0x7144)
  assert.deepEqual([REG.CLIP_X, REG.CLIP_Y, REG.CLIP_W, REG.CLIP_H], [0x7146, 0x7147, 0x7148, 0x7149])
})

test('reset installs the boot values and touches nothing else', () => {
  const ram = new Uint8Array(65536).fill(0xa5)
  const gpu = new Gpu(ram)
  gpu.reset()
  for (let i = 0; i < 16; i++) {
    assert.deepEqual([...ram.slice(REG.PALETTE + i * 3, REG.PALETTE + i * 3 + 3)], [...DEFAULT_PALETTE[i]])
  }
  assert.deepEqual(remapBytes(ram), IDENTITY)
  assert.equal(ram[REG.KEY], 0)
  assert.deepEqual([...ram.slice(REG.CAMERA_X, REG.CAMERA_Y + 2)], [0, 0, 0, 0])
  assert.deepEqual(clipBytes(ram), [0, 0, 192, 128])
  const owned = new Set()
  for (let a = REG.PALETTE; a < REG.PALETTE + 48; a++) owned.add(a)
  for (let a = REG.REMAP; a < REG.REMAP + 16; a++) owned.add(a)
  for (const a of [REG.KEY, REG.CAMERA_X, REG.CAMERA_X + 1, REG.CAMERA_Y, REG.CAMERA_Y + 1]) owned.add(a)
  for (const a of [REG.CLIP_X, REG.CLIP_Y, REG.CLIP_W, REG.CLIP_H]) owned.add(a)
  for (let a = 0; a < 65536; a++) if (!owned.has(a)) assert.equal(ram[a], 0xa5, `address 0x${a.toString(16)}`)
})

test('camera stores signed 16-bit little-endian values', () => {
  const { ram, gpu } = fresh()
  gpu.camera(-2, 300)
  assert.deepEqual([...ram.slice(REG.CAMERA_X, REG.CAMERA_Y + 2)], [0xfe, 0xff, 300 & 0xff, 300 >> 8])
  gpu.camera(0x1234, -0x1234)
  assert.deepEqual([...ram.slice(REG.CAMERA_X, REG.CAMERA_Y + 2)], [0x34, 0x12, 0xcc, 0xed])
  gpu.camera()
  assert.deepEqual([...ram.slice(REG.CAMERA_X, REG.CAMERA_Y + 2)], [0, 0, 0, 0])
  gpu.camera(7)
  assert.deepEqual([...ram.slice(REG.CAMERA_X, REG.CAMERA_Y + 2)], [7, 0, 0, 0])
})

test('camera clamps to −32768 … 32767', () => {
  const { ram, gpu } = fresh()
  gpu.camera(40000, -40000)
  assert.deepEqual([...ram.slice(REG.CAMERA_X, REG.CAMERA_Y + 2)], [0xff, 0x7f, 0x00, 0x80])
  gpu.camera(-2147483648, 2147483647)
  assert.deepEqual([...ram.slice(REG.CAMERA_X, REG.CAMERA_Y + 2)], [0x00, 0x80, 0xff, 0x7f])
  gpu.camera(32767, -32768)
  assert.deepEqual([...ram.slice(REG.CAMERA_X, REG.CAMERA_Y + 2)], [0xff, 0x7f, 0x00, 0x80])
})

test('camera does not touch its neighbours', () => {
  const { ram, gpu } = fresh()
  ram[REG.CAMERA_X - 1] = 0x99 // reserved byte 0x7141
  gpu.clip(1, 2, 3, 4)
  gpu.camera(-1, -1)
  assert.equal(ram[REG.CAMERA_X - 1], 0x99)
  assert.equal(ram[REG.KEY], 0)
  assert.deepEqual(clipBytes(ram), [1, 2, 3, 4])
})

test('camera offsets every kind of drawing, and point', () => {
  const { ram, gpu } = fresh()
  setSheet(ram, 8, 0, 5)
  ram[MEM.MAP] = 1
  gpu.camera(10, 5)
  gpu.plot(10, 5, 4) // → (0, 0)
  gpu.line(12, 5, 13, 5, 3) // → (2, 0), (3, 0)
  gpu.fill(15, 5, 1, 1, 2) // → (5, 0)
  gpu.rect(17, 5, 1, 1, 2) // → (7, 0)
  gpu.disc(19, 5, 0, 2) // → (9, 0)
  gpu.ring(21, 5, 0, 2) // → (11, 0)
  gpu.sprite(1, 23, 5) // → (13, 0)
  gpu.tiles(0, 0, 25, 5, 1, 1) // → (15, 0)
  assert.deepEqual(lit(ram).slice(0, 9), ['0,0:4', '2,0:3', '3,0:3', '5,0:2', '7,0:2', '9,0:2', '11,0:2', '13,0:5', '15,0:5'])
  assert.equal(gpu.point(10, 5), 4)
  gpu.camera()
  assert.equal(gpu.point(0, 0), 4)
  assert.equal(gpu.point(10, 5), 0)
})

test('a negative camera moves drawing right and down', () => {
  const { ram, gpu } = fresh()
  gpu.camera(-100, -60)
  gpu.plot(0, 0, 8)
  assert.deepEqual(lit(ram), ['100,60:8'])
})

test('clip stores the intersection of the rectangle and the screen', () => {
  const cases = [
    [[], [0, 0, 192, 128]],
    [[10, 20, 30, 40], [10, 20, 30, 40]],
    [[-10, 120, 50, 50], [0, 120, 40, 8]],
    [[-10, -10, 20, 20], [0, 0, 10, 10]],
    [[180, 100, 100, 100], [180, 100, 12, 28]],
    [[-50, -50, 500, 500], [0, 0, 192, 128]],
    [[10, 10, 0, 0], [10, 10, 0, 0]],
    [[10, 10, -5, -5], [10, 10, 0, 0]], // x1 = clamp(5, 10, 192) = 10
    [[-20, -20, 10, 10], [0, 0, 0, 0]], // ends before the screen starts
    [[300, 200, 10, 10], [192, 128, 0, 0]],
    [[192, 128, 5, 5], [192, 128, 0, 0]],
    [[191, 127, 5, 5], [191, 127, 1, 1]],
    [[5], [5, 0, 187, 128]], // defaults: y = 0, w = 192, h = 128
    [[5, 6], [5, 6, 187, 122]],
    [[5, 6, 7], [5, 6, 7, 122]],
  ]
  for (const [args, expected] of cases) {
    const { ram, gpu } = fresh()
    gpu.clip(...args)
    assert.deepEqual(clipBytes(ram), expected, `clip(${args})`)
  }
})

test('clip follows its formula literally for very large arguments', () => {
  const { ram, gpu } = fresh()
  gpu.clip(-100000, -100000, 100050, 100020) // x + w = 50, y + h = 20
  assert.deepEqual(clipBytes(ram), [0, 0, 50, 20])
  gpu.clip(-2147483648, -2147483648, 2147483647, 2147483647) // x + w = −1
  assert.deepEqual(clipBytes(ram), [0, 0, 0, 0])
  gpu.clip(0, 0, 2147483647, 2147483647)
  assert.deepEqual(clipBytes(ram), [0, 0, 192, 128])
  gpu.clip(2147483647, 2147483647, 2147483647, 2147483647) // no 32-bit wrap-around
  assert.deepEqual(clipBytes(ram), [192, 128, 0, 0])
  // x + w = 2147483747: wrapped to 32 bits it would be negative and close the rectangle
  gpu.clip(100, 60, 2147483647, 2147483647)
  assert.deepEqual(clipBytes(ram), [100, 60, 92, 68])
})

test('clip is in screen space: the camera does not move it', () => {
  const { ram, gpu } = fresh()
  gpu.camera(100, 0)
  gpu.clip(0, 0, 4, 4)
  assert.deepEqual(clipBytes(ram), [0, 0, 4, 4])
  gpu.fill(100, 0, 10, 10, 2)
  assert.equal(countLit(ram), 16)
  assert.equal(px(ram, 3, 3), 2)
  assert.equal(px(ram, 4, 0), 0)
})

test('clip() with no arguments opens the whole screen again', () => {
  const { ram, gpu } = fresh()
  gpu.clip(0, 0, 4, 4)
  gpu.clip()
  gpu.plot(100, 100, 5)
  assert.equal(px(ram, 100, 100), 5)
})

test('an empty clip rectangle stops all drawing but not clear', () => {
  const { ram, gpu } = fresh()
  setSheet(ram, 0, 0, 5)
  ram[MEM.MAP] = 1
  setSheet(ram, 8, 0, 5)
  for (const args of [[50, 50, 0, 10], [50, 50, 10, 0], [192, 0, 10, 10], [0, 128, 10, 10]]) {
    gpu.clip(...args)
    gpu.plot(50, 50, 7)
    gpu.line(0, 0, 191, 127, 7)
    gpu.fill(0, 0, 192, 128, 7)
    gpu.rect(40, 40, 30, 30, 7)
    gpu.disc(55, 55, 20, 7)
    gpu.ring(55, 55, 20, 7)
    gpu.key(-1)
    gpu.sprite(0, 50, 50, 0, 2, 2)
    gpu.tiles(0, 0, 48, 48, 4, 4)
    gpu.print('HELLO', 48, 50, 7)
    assert.equal(countLit(ram), 0, `clip(${args})`)
  }
  gpu.clear(2)
  assert.equal(countLit(ram), 192 * 128)
})

test('a poked CLIP works like clip(), and is cut to the screen when it reaches past it', () => {
  const { ram, gpu } = fresh()
  ram[REG.CLIP_X] = 10
  ram[REG.CLIP_Y] = 20
  ram[REG.CLIP_W] = 2
  ram[REG.CLIP_H] = 3
  gpu.fill(0, 0, 192, 128, 4)
  assert.equal(countLit(ram), 6)
  assert.equal(px(ram, 10, 20), 4)
  assert.equal(px(ram, 11, 22), 4)
  gpu.clear()
  ram[REG.CLIP_X] = 180 // 180 + 255 is far past the right edge
  ram[REG.CLIP_Y] = 120
  ram[REG.CLIP_W] = 255
  ram[REG.CLIP_H] = 255
  gpu.fill(0, 0, 192, 128, 4)
  gpu.line(0, 127, 191, 127, 5)
  assert.equal(countLit(ram), 12 * 8)
  assert.equal(px(ram, 180, 120), 4)
  assert.equal(px(ram, 191, 127), 5)
  assert.equal(ram[MEM.SPRITES], 0) // nothing written past VRAM
  gpu.clear()
  ram[REG.CLIP_X] = 200 // starts beyond the screen
  ram[REG.CLIP_Y] = 0
  gpu.fill(0, 0, 192, 128, 4)
  gpu.plot(191, 0, 4)
  gpu.print('X', 186, 0, 4)
  ram[REG.CLIP_X] = 0
  ram[REG.CLIP_Y] = 130
  gpu.fill(0, 0, 192, 128, 4)
  gpu.disc(96, 127, 9, 4)
  assert.equal(countLit(ram), 0)
  assert.equal(ram[MEM.SPRITES], 0)
})

test('a poked CAMERA works like camera()', () => {
  const { ram, gpu } = fresh()
  ram[REG.CAMERA_X] = 0xf6 // −10
  ram[REG.CAMERA_X + 1] = 0xff
  ram[REG.CAMERA_Y] = 0x2c // 300
  ram[REG.CAMERA_Y + 1] = 0x01
  gpu.plot(0, 300, 9)
  assert.deepEqual(lit(ram), ['10,0:9'])
  assert.equal(gpu.point(0, 300), 9)
})

test('remap sets one entry, masked to 4 bits; a negative `from` resets the table', () => {
  const { ram, gpu } = fresh()
  gpu.remap(3, 12)
  assert.equal(ram[REG.REMAP + 3], 12)
  assert.equal(ram[REG.REMAP + 4], 4)
  gpu.remap(16 + 5, 32 + 9)
  assert.equal(ram[REG.REMAP + 5], 9)
  gpu.remap(1, -1)
  assert.equal(ram[REG.REMAP + 1], 15)
  gpu.remap()
  assert.deepEqual(remapBytes(ram), IDENTITY)
  gpu.remap(2, 7)
  gpu.remap(-1, 9) // `to` is ignored when resetting
  assert.deepEqual(remapBytes(ram), IDENTITY)
  gpu.remap(2, 7)
  gpu.remap(-5)
  assert.deepEqual(remapBytes(ram), IDENTITY)
  assert.equal(ram[REG.REMAP - 1], DEFAULT_PALETTE[15][2]) // last palette byte untouched
  assert.equal(ram[REG.KEY], 0)
})

test('remap swaps draw colours until it is reset', () => {
  const { ram, gpu } = fresh()
  gpu.remap(7, 9)
  gpu.plot(0, 0, 7)
  gpu.plot(1, 0, 9) // 9 itself is unchanged: the table is not chained
  gpu.remap(9, 1)
  gpu.plot(2, 0, 7) // 7 → 9, and no further
  gpu.remap()
  gpu.plot(3, 0, 7)
  assert.deepEqual(lit(ram), ['0,0:9', '1,0:9', '2,0:9', '3,0:7'])
})

test('key stores c & 15, or 0xFF for any negative value', () => {
  const { ram, gpu } = fresh()
  ram[REG.KEY + 1] = 0x77 // reserved byte 0x7141
  gpu.key(5)
  assert.equal(ram[REG.KEY], 5)
  gpu.key(0x13)
  assert.equal(ram[REG.KEY], 3)
  gpu.key(-1)
  assert.equal(ram[REG.KEY], 0xff)
  gpu.key()
  assert.equal(ram[REG.KEY], 0)
  gpu.key(-1000)
  assert.equal(ram[REG.KEY], 0xff)
  gpu.key(255)
  assert.equal(ram[REG.KEY], 15)
  assert.equal(ram[REG.KEY + 1], 0x77)
  assert.equal(ram[REG.REMAP + 15], 15)
})

test('palette sets one entry (masked) or restores the defaults', () => {
  const { ram, gpu } = fresh()
  gpu.palette(1, 255, 0, 128)
  assert.deepEqual([...ram.slice(REG.PALETTE, REG.PALETTE + 6)], [0x0d, 0x0b, 0x1a, 255, 0, 128])
  gpu.palette(16 + 2, 0x1ff, -1, 256)
  assert.deepEqual([...ram.slice(REG.PALETTE + 6, REG.PALETTE + 9)], [0xff, 0xff, 0x00])
  gpu.palette(15, 1, 2, 3)
  assert.deepEqual([...ram.slice(REG.PALETTE + 45, REG.PALETTE + 48)], [1, 2, 3])
  assert.equal(ram[REG.REMAP], 0) // first remap byte untouched
  gpu.palette(3) // omitted channels default to 0
  assert.deepEqual([...ram.slice(REG.PALETTE + 9, REG.PALETTE + 12)], [0, 0, 0])
  gpu.palette()
  for (let i = 0; i < 16; i++) {
    assert.deepEqual([...ram.slice(REG.PALETTE + i * 3, REG.PALETTE + i * 3 + 3)], [...DEFAULT_PALETTE[i]])
  }
  gpu.palette(4, 9, 9, 9)
  gpu.palette(-7, 1, 2, 3)
  assert.deepEqual([...ram.slice(REG.PALETTE + 12, REG.PALETTE + 15)], [...DEFAULT_PALETTE[4]])
})

test('palette does not change any pixel: it only recolours at present time', () => {
  const { ram, gpu } = fresh()
  gpu.fill(0, 0, 10, 10, 6)
  const before = ram.slice(MEM.VRAM, MEM.VRAM + MEM.VRAM_SIZE)
  gpu.palette(6, 1, 2, 3)
  assert.deepEqual(ram.slice(MEM.VRAM, MEM.VRAM + MEM.VRAM_SIZE), before)
})

test('drawing never modifies a register or anything outside VRAM', () => {
  const { ram, gpu } = fresh()
  for (let a = MEM.SPRITES; a < MEM.FLAGS + MEM.FLAGS_SIZE; a++) ram[a] = (a * 31 + 7) & 0xff
  gpu.camera(3, -4)
  gpu.clip(5, 6, 150, 100)
  gpu.remap(1, 2)
  gpu.key(3)
  const before = ram.slice(MEM.VRAM + MEM.VRAM_SIZE)
  gpu.clear(1)
  gpu.plot(10, 10, 5)
  gpu.point(10, 10)
  gpu.line(-500, -500, 500, 500, 5)
  gpu.rect(-10, -10, 400, 400, 5)
  gpu.fill(-10, -10, 400, 400, 5)
  gpu.ring(96, 64, 300, 5)
  gpu.disc(96, 64, 300, 5)
  gpu.sprite(250, 180, 120, 3, 4, 4)
  gpu.tiles(120, 60, -20, -20, 40, 40, 1)
  gpu.tile(5, 5)
  gpu.flag(5)
  gpu.print('The registers\nare the truth.', 150, 120, 5)
  assert.deepEqual(ram.slice(MEM.VRAM + MEM.VRAM_SIZE), before)
})

test('the Gpu keeps no state of its own: any instance on the same RAM behaves the same', () => {
  const { ram, gpu } = fresh()
  gpu.camera(50, 50)
  gpu.clip(0, 0, 10, 10)
  gpu.remap(1, 6)
  const other = new Gpu(ram) // constructing must not reset anything
  assert.equal(ram[REG.CAMERA_X], 50)
  other.plot(55, 55, 1)
  assert.deepEqual(lit(ram), ['5,5:6'])
  // registers changed behind the Gpu's back take effect on the very next call
  ram[REG.CAMERA_X] = 0
  ram[REG.CAMERA_Y] = 0
  ram[REG.REMAP + 1] = 1
  gpu.plot(7, 7, 1)
  assert.deepEqual(lit(ram), ['5,5:6', '7,7:1'])
})
