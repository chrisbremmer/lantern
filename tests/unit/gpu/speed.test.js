// "Nothing may loop over huge off-screen areas" (02-graphics.md §2): calls with
// enormous arguments must cost no more than a screenful of work. Each case repeats a
// call enough times that an implementation which walks the whole shape would take
// minutes, while a clipped one takes a few milliseconds; the time limits are
// deliberately loose so a busy machine does not make the tests flaky.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MEM } from '../../../src/spec/memory.js'
import { fresh, countLit, setSheet } from './support.js'

const LIMIT_MS = 2500

function timed(label, fn) {
  const start = performance.now()
  fn()
  const ms = performance.now() - start
  assert.ok(ms < LIMIT_MS, `${label} took ${ms.toFixed(0)} ms (limit ${LIMIT_MS} ms)`)
}

/** RAM with a fully painted sheet and a fully populated map. */
function busyWorld() {
  const { ram, gpu } = fresh()
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) setSheet(ram, x, y, 1 + ((x + y) % 15))
  for (let a = MEM.MAP; a < MEM.MAP + MEM.MAP_SIZE; a++) ram[a] = 1 + (a % 255)
  return { ram, gpu }
}

test('speed: 2,000 fills of 30,000 × 30,000', () => {
  const { ram, gpu } = fresh()
  timed('fill', () => {
    for (let i = 0; i < 2000; i++) gpu.fill(-15000 + (i % 7), -15000, 30000, 30000, i)
  })
  assert.equal(countLit(ram), 192 * 128)
})

test('speed: 5,000 huge rect outlines', () => {
  const { ram, gpu } = fresh()
  timed('rect', () => {
    for (let i = 0; i < 5000; i++) gpu.rect(-30000, -30000, 30000 + (i % 190), 30000 + (i % 120), 3)
  })
  assert.ok(countLit(ram) > 0)
})

test('speed: 1,000 discs and 5,000 rings of radius up to 32,767', () => {
  const { ram, gpu } = fresh()
  timed('disc', () => {
    for (let i = 0; i < 1000; i++) gpu.disc(96 + (i % 50) * 600, 64 - (i % 30) * 900, 20000 + i * 12, 1 + (i % 15))
  })
  assert.ok(countLit(ram) > 0)
  timed('ring', () => {
    for (let i = 0; i < 5000; i++) gpu.ring(96 - 30000 + (i % 100), 64 + (i % 40), 30000, 1 + (i % 15))
  })
})

test('speed: 20,000 lines between far-away end points', () => {
  const { ram, gpu } = fresh()
  timed('line', () => {
    for (let i = 0; i < 20000; i++) {
      const k = i % 100
      gpu.line(-30000 - k, -30000 + k * 3, 30000 + k * 5, 30000 - k, 1 + (i % 15))
    }
  })
  assert.ok(countLit(ram) > 100)
  timed('line (steep and reversed)', () => {
    for (let i = 0; i < 20000; i++) {
      const k = i % 100
      gpu.line(100 + k, 32767, 90 - k, -32768, 1 + (i % 15))
    }
  })
})

test('speed: 300 sprite blocks of 30,000 × 30,000 sprites, plain and flipped', () => {
  const { ram, gpu } = busyWorld()
  timed('sprite', () => {
    for (let i = 0; i < 300; i++) gpu.sprite(i, (i % 9) - 4, (i % 5) - 2, i & 3, 30000, 30000)
  })
  assert.ok(countLit(ram) > 0)
})

test('speed: 300 tile regions of 30,000 × 30,000 cells', () => {
  const { ram, gpu } = busyWorld()
  timed('tiles', () => {
    for (let i = 0; i < 300; i++) gpu.tiles(-(i % 50), -(i % 20), -8 * (i % 50) - (i % 8), -8 * (i % 20), 30000, 30000, i % 2)
  })
  assert.ok(countLit(ram) > 192 * 100)
})

test('speed: 100,000 shapes that are entirely off screen', () => {
  const { ram, gpu } = busyWorld()
  timed('off-screen', () => {
    for (let i = 0; i < 20000; i++) {
      gpu.fill(20000, 20000, 5000, 5000, 3)
      gpu.disc(-20000, 64, 5000, 3)
      gpu.line(-30000, -1, 30000, -1, 3)
      gpu.sprite(7, 5000, 5000, 3, 4, 4)
      gpu.tiles(0, 0, 200, 0, 128, 64)
    }
  })
  assert.equal(countLit(ram), 0)
})

test('speed: printing a 30,000-character string that runs far off both sides of the screen', () => {
  const { ram, gpu } = fresh()
  const text = 'Lantern '.repeat(3750)
  timed('print', () => {
    // x clamps to −32768, so character k sits at −32768 + 6k every time
    for (let i = 0; i < 50; i++) assert.equal(gpu.print(text, -90000 + i, 60, 7), -32768 + 180000)
  })
  // Characters 5461 … 5493 are the ones that touch the screen (the first starts at x = −2).
  const visible = fresh()
  visible.gpu.print(text.slice(5461, 5494), -2, 60, 7)
  assert.deepEqual(ram.slice(MEM.VRAM, MEM.VRAM + MEM.VRAM_SIZE), visible.ram.slice(MEM.VRAM, MEM.VRAM + MEM.VRAM_SIZE))
  assert.ok(countLit(ram) > 100)
  timed('print off screen', () => {
    for (let i = 0; i < 50; i++) gpu.print(text, 200, 60, 9)
  })
  assert.deepEqual(ram.slice(MEM.VRAM, MEM.VRAM + MEM.VRAM_SIZE), visible.ram.slice(MEM.VRAM, MEM.VRAM + MEM.VRAM_SIZE))
})

test('speed: a busy frame (full-screen tiles, 64 sprites, text, shapes) drawn 200 times', () => {
  const { ram, gpu } = busyWorld()
  timed('frame', () => {
    for (let f = 0; f < 200; f++) {
      gpu.clear(1)
      gpu.camera(f % 64, f % 32)
      gpu.tiles(0, 0, 0, 0, 33, 21)
      for (let s = 0; s < 64; s++) gpu.sprite(s, (s * 37 + f) % 250, (s * 23 + f) % 150, s & 3)
      gpu.camera()
      gpu.fill(0, 0, 192, 9, 0)
      gpu.print('SCORE 001250   LIVES 3   LEVEL 4', 0, 1, 5)
      gpu.disc(96, 64, 20, 6)
      gpu.ring(96, 64, 30, 5)
      gpu.line(0, 127, 191, 10, 8)
      gpu.rect(2, 12, 188, 114, 4)
    }
  })
  assert.ok(countLit(ram) > 0)
})
