// Differential tests: the real Gpu against SlowGpu, the literal pixel-at-a-time model
// of 02-graphics.md, under random camera, clip, remap and key registers (including
// register values a program could only reach with poke).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Gpu } from '../../../src/machine/gpu.js'
import { MEM, REG, SCREEN_W, SCREEN_H } from '../../../src/spec/memory.js'
import { SlowGpu, COSTED, assertSameRam, rng, linePoints, px, fresh } from './support.js'

/** RAM with random sprites, map, flags and screen, and boot registers. */
function randomWorld(r) {
  const ram = new Uint8Array(65536)
  new Gpu(ram).reset()
  for (let a = MEM.VRAM; a < MEM.VRAM + MEM.VRAM_SIZE; a++) ram[a] = r.int(0, 255)
  for (let a = MEM.SPRITES; a < MEM.SPRITES + MEM.SPRITES_SIZE; a++) ram[a] = r.oneIn(3) ? 0 : r.int(0, 255)
  for (let a = MEM.MAP; a < MEM.MAP + MEM.MAP_SIZE; a++) ram[a] = r.oneIn(3) ? 0 : r.int(0, 255)
  for (let a = MEM.FLAGS; a < MEM.FLAGS + MEM.FLAGS_SIZE; a++) ram[a] = r.int(0, 255)
  return ram
}

/** Put random (sometimes hostile) values in the drawing registers. */
function randomRegisters(r, ram) {
  const gpu = new Gpu(ram)
  gpu.reset()
  if (!r.oneIn(4)) gpu.camera(r.int(-60, 60), r.int(-60, 60))
  if (r.oneIn(2)) gpu.clip(r.int(-20, 180), r.int(-20, 120), r.int(-5, 220), r.int(-5, 150))
  if (r.oneIn(8)) {
    // poked clip: any four bytes, possibly reaching past the screen
    ram[REG.CLIP_X] = r.int(0, 255)
    ram[REG.CLIP_Y] = r.int(0, 255)
    ram[REG.CLIP_W] = r.int(0, 255)
    ram[REG.CLIP_H] = r.int(0, 255)
  }
  if (r.oneIn(2)) for (let i = 0; i < 16; i++) ram[REG.REMAP + i] = r.int(0, 255)
  if (r.oneIn(2)) ram[REG.KEY] = r.pick([0, 1, 5, 15, 0xff, 0x10, 0x25])
}

/** Run one operation on the real Gpu and on the model and compare all of RAM and the cost. */
function compare(ram, name, args) {
  const expected = ram.slice()
  const model = new SlowGpu(expected)
  const real = new Gpu(ram)
  const modelResult = model[name](...args)
  const realResult = real[name](...args)
  const what = `${name}(${args.map((a) => JSON.stringify(a)).join(', ')})`
  assertSameRam(ram, expected, what)
  if (name === 'print') assert.equal(realResult, modelResult, `print result for ${JSON.stringify(args)}`)
  if (COSTED.includes(name)) assert.equal(real.cost, model.cost, `gpu.cost after ${what}`)
}

function fuzz(seed, rounds, makeCall) {
  const r = rng(seed)
  const ram = randomWorld(r)
  for (let i = 0; i < rounds; i++) {
    randomRegisters(r, ram)
    const [name, args] = makeCall(r)
    compare(ram, name, args)
  }
}

const nearX = (r) => r.int(-80, 270)
const nearY = (r) => r.int(-80, 200)

test('fuzz: plot matches the model', () => {
  fuzz(11, 3000, (r) => ['plot', [nearX(r), nearY(r), r.int(-40, 40)]])
})

test('fuzz: line matches the model (short and medium lines, all directions)', () => {
  fuzz(12, 4000, (r) => ['line', [nearX(r), nearY(r), nearX(r), nearY(r), r.int(0, 31)]])
  fuzz(13, 3000, (r) => {
    const x = r.int(-10, 200)
    const y = r.int(-10, 135)
    return ['line', [x, y, x + r.int(-9, 9), y + r.int(-9, 9), r.int(0, 15)]]
  })
})

test('fuzz: line with far-away end points lights exactly the model’s pixels', () => {
  const r = rng(14)
  const ram = randomWorld(r)
  for (let i = 0; i < 400; i++) {
    randomRegisters(r, ram)
    // Aim through a point near the screen so that most lines are actually visible.
    const tx = r.int(-20, 211)
    const ty = r.int(-20, 147)
    const far = () => r.pick([r.int(-32768, 32767), r.int(-2000, 2000), r.int(-300, 300), -32768, 32767])
    const ax = far()
    const ay = far()
    const k = r.int(1, 3)
    const args = r.oneIn(4)
      ? [ax, ay, far(), far(), r.int(0, 15)]
      : [ax, ay, tx + (tx - ax) * k, ty + (ty - ay) * k, r.int(0, 15)]
    compare(ram, 'line', args)
  }
})

test('fuzz: every pixel of a clipped line is a pixel of the unclipped line', () => {
  // Independent of the model: uses the spec's algorithm directly.
  const r = rng(15)
  for (let i = 0; i < 300; i++) {
    const { ram, gpu } = fresh()
    const args = [r.int(-400, 600), r.int(-400, 500), r.int(-400, 600), r.int(-400, 500)]
    const cx = r.int(0, 180)
    const cy = r.int(0, 120)
    const cw = r.int(1, 60)
    const ch = r.int(1, 60)
    gpu.clip(cx, cy, cw, ch)
    gpu.line(...args, 9)
    const expected = new Set()
    for (const [x, y] of linePoints(...args)) {
      if (x >= cx && x < Math.min(cx + cw, SCREEN_W) && y >= cy && y < Math.min(cy + ch, SCREEN_H)) expected.add(`${x},${y}`)
    }
    const got = new Set()
    for (let y = 0; y < SCREEN_H; y++) for (let x = 0; x < SCREEN_W; x++) if (px(ram, x, y) === 9) got.add(`${x},${y}`)
    assert.deepEqual([...got].sort(), [...expected].sort(), `line(${args}) clipped to ${cx},${cy},${cw},${ch}`)
  }
})

test('fuzz: fill and rect match the model', () => {
  fuzz(16, 600, (r) => ['fill', [nearX(r), nearY(r), r.int(-3, 120), r.int(-3, 90), r.int(0, 31)]])
  fuzz(17, 600, (r) => ['rect', [nearX(r), nearY(r), r.int(-3, 120), r.int(-3, 90), r.int(0, 31)]])
  fuzz(18, 600, (r) => ['rect', [r.int(-4, 195), r.int(-4, 130), r.int(0, 4), r.int(0, 4), r.int(0, 15)]])
})

test('fuzz: disc and ring match the model', () => {
  fuzz(19, 500, (r) => ['disc', [nearX(r), nearY(r), r.int(-2, 12), r.int(0, 31)]])
  fuzz(20, 250, (r) => ['disc', [nearX(r), nearY(r), r.int(0, 140), r.int(0, 15)]])
  fuzz(21, 500, (r) => ['ring', [nearX(r), nearY(r), r.int(-2, 12), r.int(0, 31)]])
  fuzz(22, 250, (r) => ['ring', [nearX(r), nearY(r), r.int(0, 140), r.int(0, 15)]])
})

test('fuzz: sprite matches the model (blocks, flips, sheet edges)', () => {
  fuzz(23, 1500, (r) => ['sprite', [r.int(-300, 600), nearX(r), nearY(r), r.int(0, 7), r.int(-1, 4), r.int(-1, 4)]])
  fuzz(24, 300, (r) => ['sprite', [r.int(0, 255), r.int(-200, 200), r.int(-200, 200), r.int(0, 3), r.int(1, 20), r.int(1, 20)]])
})

test('fuzz: tiles matches the model (map edges, masks, key, remap)', () => {
  fuzz(25, 500, (r) => [
    'tiles',
    [r.int(-6, 130), r.int(-6, 66), r.int(-120, 200), r.int(-120, 140), r.int(-1, 30), r.int(-1, 22), r.oneIn(2) ? 0 : r.int(-3, 255)],
  ])
})

test('fuzz: print matches the model (newlines, odd characters, clipping)', () => {
  const alphabet = 'ABC xyz 0189 gjpqy,;_\n\n\t\u0000\u007f\u00e9\u2603\ud83d\ude00~!|'
  fuzz(26, 1200, (r) => {
    let text = ''
    const n = r.int(0, 24)
    for (let i = 0; i < n; i++) text += r.oneIn(3) ? String.fromCharCode(r.int(0, 140)) : r.pick([...alphabet])
    return ['print', [text, r.int(-60, 220), r.int(-40, 150), r.int(0, 31)]]
  })
})

test('fuzz: every call matches the model at both ends of the coordinate range', () => {
  // 02-graphics.md §1: "Coordinate arguments are clamped to the range −32768 … 32767
  // before use." With the camera parked next to a limit, positions that clamp, and
  // pixels, sprite cells, tile cells and text that run past 32767, are all on screen.
  const r = rng(27)
  const ram = randomWorld(r)
  const gpu = new Gpu(ram)
  for (let i = 0; i < 2500; i++) {
    randomRegisters(r, ram)
    const high = r.oneIn(2)
    const camX = high ? 32767 - r.int(0, 230) : -32768 + r.int(0, 60)
    const camY = high ? 32767 - r.int(0, 160) : -32768 + r.int(0, 60)
    gpu.camera(camX, camY)
    const x = () => (r.oneIn(12) ? r.pick([40000, 65536 + r.int(0, 191), 2147483647, -40000, -65536, -2147483648]) : camX + nearX(r))
    const y = () => (r.oneIn(12) ? r.pick([40000, 65536 + r.int(0, 127), 2147483647, -40000, -65536, -2147483648]) : camY + nearY(r))
    const c = r.int(0, 31)
    switch (r.int(0, 8)) {
      case 0:
        compare(ram, 'plot', [x(), y(), c])
        break
      case 1: {
        const x0 = camX + nearX(r)
        const y0 = camY + nearY(r)
        compare(ram, 'line', [x0, y0, x0 + r.int(-150, 150), y0 + r.int(-150, 150), c])
        break
      }
      case 2:
        compare(ram, 'fill', [x(), y(), r.int(-3, 120), r.int(-3, 90), c])
        break
      case 3:
        compare(ram, 'rect', [x(), y(), r.int(-3, 120), r.int(-3, 90), c])
        break
      case 4:
        compare(ram, 'disc', [x(), y(), r.int(-2, 60), c])
        break
      case 5:
        compare(ram, 'ring', [x(), y(), r.int(-2, 60), c])
        break
      case 6:
        compare(ram, 'sprite', [r.int(0, 255), x(), y(), r.int(0, 3), r.int(1, 4), r.int(1, 4)])
        break
      case 7:
        compare(ram, 'tiles', [r.int(-3, 120), r.int(-3, 60), x() - r.int(0, 60), y() - r.int(0, 60), r.int(1, 30), r.int(1, 22), r.oneIn(2) ? 0 : r.int(1, 255)])
        break
      default:
        compare(ram, 'print', [r.pick(['Lantern', 'a\nbc', 'gjpqy 0189', '~!|\n\nzz', '']), x() - r.int(0, 30), y(), c])
    }
  }
})

