// Helpers for the integration tests: the seams between compiler, cart, machine,
// graphics and sound that no single area's tests own.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Machine } from '../../src/machine/machine.js'
import { FONT } from '../../src/machine/font.js'
import { compile } from '../../src/wick/compile.js'
import { disassemble } from '../../src/asm/assembler.js'
import { buildCart } from '../../src/cart/build.js'
import { SYSCALLS } from '../../src/spec/isa.js'
import { REG, SCREEN_W, SCREEN_H, VRAM_STRIDE } from '../../src/spec/memory.js'

export const REPO = fileURLToPath(new URL('../../', import.meta.url))
export const HELLO_PATH = fileURLToPath(new URL('../../examples/hello.lantern', import.meta.url))
export const HELLO_TEXT = readFileSync(HELLO_PATH, 'utf8')

/** Build examples/hello.lantern, failing the test if it does not build. */
export function buildHello() {
  const built = buildCart(HELLO_TEXT)
  assert.equal(built.ok, true, `examples/hello.lantern must build: ${JSON.stringify(built.errors)}`)
  return built
}

/** A small deterministic byte stream (not the machine's generator, on purpose). */
export function bytes(n, seed) {
  const out = new Uint8Array(n)
  let x = seed >>> 0
  for (let i = 0; i < n; i++) {
    x = (Math.imul(x, 1103515245) + 12345) >>> 0
    out[i] = x >>> 16
  }
  return out
}

/**
 * ROM assets with no symmetry, so that a swapped x/y, a mirrored sprite or a wrong
 * tile shows up as a different picture: a noisy sprite sheet, a noisy map, flag bytes
 * that all differ, and the sound data of examples/hello.lantern.
 */
export function assets() {
  const flags = new Uint8Array(256)
  for (let n = 0; n < 256; n++) flags[n] = (n * 7 + 3) & 0xff
  return { sprites: bytes(8192, 1), map: bytes(8192, 2), flags, audio: buildHello().rom.audio }
}

/** Compile Wick or fail the test with the diagnostics. */
export function compileOk(source) {
  const r = compile(source)
  if (!r.ok) {
    assert.fail(
      'expected the program to compile:\n' +
        r.errors.map((e) => `  ${e.line}:${e.col} ${e.code} ${e.message}`).join('\n') +
        '\n--- source ---\n' +
        source
    )
  }
  return r
}

/** The table names of the syscalls a compiled program contains, from its disassembly. */
export function syscallsUsed(code) {
  const used = new Set()
  for (const ins of disassemble(code)) {
    if (ins.name === 'SYS') used.add(SYSCALLS[ins.operands[0]].name)
  }
  return used
}

/**
 * Compile `source`, load it with the shared assets and run it.
 * @param {string} source Wick
 * @param {{ ticks?: number, buttons?: [number, number][], seed?: number, save?: Uint8Array }} [opts]
 */
export function runWick(source, opts = {}) {
  const r = compileOk(source)
  const m = new Machine({ seed: opts.seed, save: opts.save })
  m.load({ code: r.code, data: r.data, entries: r.entries, ...assets() })
  const ticks = opts.ticks ?? 1
  for (let i = 0; i < ticks; i++) {
    const b = opts.buttons?.[i] ?? [0, 0]
    m.tick(b[0], b[1])
  }
  return { m, compiled: r, used: syscallsUsed(r.code) }
}

/** The RAM of a machine that booted the shared assets and ran no program at all. */
export function bootRam() {
  const m = new Machine()
  m.load({ code: new Uint8Array(0), entries: {}, ...assets() })
  return m.ram.slice()
}

/** Colour index of screen pixel (x, y) straight from VRAM bytes (01-machine.md §1). */
export function vramPixel(ram, x, y) {
  const b = ram[y * VRAM_STRIDE + (x >> 1)]
  return x & 1 ? b >> 4 : b & 15
}

/** Describe the first byte at which two memory ranges differ, or null. */
export function firstDifference(a, b, from, to) {
  for (let i = from; i < to; i++) {
    if (a[i] !== b[i]) return `address 0x${i.toString(16)}: ${a[i]} versus ${b[i]}`
  }
  return null
}

// ---------------------------------------------------------------------------
// What examples/hello.lantern must show, worked out from its text and the spec.

const W = SCREEN_W
const H = SCREEN_H

/** The lantern sprite exactly as drawn in examples/hello.lantern ('.' is colour 0). */
export const LANTERN = ['..6666..', '.6....6.', '.677776.', '67766776', '67766776', '.677776.', '.6....6.', '..6666..']

/** Where draw() puts the sprite after `t` updates: 92 + sin(fix(t) / 120) * 8, floored. */
export function lanternX(t) {
  const turn = Math.trunc((t * 65536 * 65536) / (120 * 65536)) // DIVF(fix(t), fix(120))
  const i = (turn >> 4) & 0xfff
  const sine = Math.round(Math.sin((2 * Math.PI * i) / 4096) * 65536)
  const x = 92 * 65536 + sine * 8 // MULF by 8.0 is exact
  return x >> 16
}

/** The frame hello.lantern must show after `t` updates. */
export function expectedFrame(t) {
  const px = new Uint8Array(W * H).fill(1) // clear(1)
  const sx = lanternX(t)
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const ch = LANTERN[r][c]
      if (ch !== '.') px[(56 + r) * W + sx + c] = parseInt(ch, 16) // colour 0 is the key
    }
  }
  const text = 'LANTERN'
  for (let k = 0; k < text.length; k++) {
    const g = text.charCodeAt(k) - 32
    for (let r = 0; r < 8; r++) {
      const bits = FONT[g * 8 + r]
      for (let c = 0; c < 6; c++) {
        if (bits & (32 >> c)) px[(100 + r) * W + 75 + k * 6 + c] = 6
      }
    }
  }
  return px
}

export function assertFrame(front, t, what) {
  const want = expectedFrame(t)
  for (let i = 0; i < want.length; i++) {
    if (front[i] !== want[i]) {
      assert.fail(`${what}: pixel (${i % W}, ${Math.floor(i / W)}) is ${front[i]}, expected ${want[i]}`)
    }
  }
}

export { REG, SCREEN_W, SCREEN_H }
