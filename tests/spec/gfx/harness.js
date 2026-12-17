// Test harness shared by the graphics black-box tests: run the same list of steps on
// the real Gpu and on the reference model, compare the whole 64 KB of RAM, and when
// they differ print a script that reproduces the difference by hand.
import assert from 'node:assert/strict'
import { Gpu } from '../../../src/machine/gpu.js'
import { SCREEN_W, SCREEN_H, VRAM_STRIDE, MEM, REG } from '../../../src/spec/memory.js'
import { Model, makeRng, fillRandomBytes, fillRandomNibbles } from './model.js'

export { Gpu }

// Bytes the graphics hardware has no business writing are set to this value before
// every case, so a stray write shows up in the RAM comparison.
export const SENTINEL = 0xa5
const RESERVED_AFTER_KEY = REG.KEY + 1 // 0x7141
const AFTER_CLIP = REG.CLIP_H + 1 // 0x714A … 0xFFFF: reserved, pads, RNG, SAVE, audio, program

function plantSentinels(bytes) {
  bytes[RESERVED_AFTER_KEY] = SENTINEL
  bytes.fill(SENTINEL, AFTER_CLIP)
}

// ---- steps ----------------------------------------------------------------------
// A case is a list of steps. Keeping them as data means the script printed on failure
// is exactly what was executed.

/** A Gpu method call. */
export const call = (name, ...args) => ({ op: 'call', name, args })
/** Write bytes straight into RAM (what a program's `poke` does). */
export const poke = (addr, bytes, note = '') => ({ op: 'poke', addr, bytes: [...bytes], note })
/** Fill a memory range with seeded random bytes (see fillRandomBytes in model.js). */
export const randomBytes = (addr, length, seed, zeroChance = 0, note = '') => ({
  op: 'fill',
  kind: 'bytes',
  addr,
  length,
  seed: seed >>> 0,
  zeroChance,
  note,
})
/** Fill a memory range with seeded random 4-bit pixels (see fillRandomNibbles). */
export const randomPixels = (addr, length, seed, zeroChance = 0, note = '') => ({
  op: 'fill',
  kind: 'nibbles',
  addr,
  length,
  seed: seed >>> 0,
  zeroChance,
  note,
})

const i16bytes = (v) => [v & 0xff, (v >> 8) & 0xff]
export const pokeCamera = (x, y) => poke(REG.CAMERA_X, [...i16bytes(x), ...i16bytes(y)], `CAMERA = (${x}, ${y})`)
export const pokeClip = (x, y, w, h) => poke(REG.CLIP_X, [x, y, w, h], 'CLIP_X, CLIP_Y, CLIP_W, CLIP_H')
export const pokeRemap = (table) => poke(REG.REMAP, table, 'REMAP')
export const pokeKey = (k) => poke(REG.KEY, [k], 'KEY')

const hex = (v, width = 4) => '0x' + v.toString(16).padStart(width, '0')

function stepSource(step) {
  if (step.op === 'call') {
    return `gpu.${step.name}(${step.args.map((a) => (typeof a === 'string' ? JSON.stringify(a) : String(a))).join(', ')})`
  }
  if (step.op === 'poke') {
    const note = step.note ? `   // ${step.note}` : ''
    if (step.bytes.length === 1) return `ram[${hex(step.addr)}] = ${step.bytes[0]}${note}`
    return `ram.set([${step.bytes.join(', ')}], ${hex(step.addr)})${note}`
  }
  const fn = step.kind === 'bytes' ? 'fillRandomBytes' : 'fillRandomNibbles'
  const note = step.note ? `   // ${step.note}` : ''
  return `${fn}(ram.subarray(${hex(step.addr)}, ${hex(step.addr + step.length)}), ${hex(step.seed, 8)}, ${step.zeroChance})${note}`
}

/** A complete script that replays `steps` on a fresh Gpu. */
export function script(steps) {
  const usesFill = steps.some((s) => s.op === 'fill')
  const lines = [
    "import { Gpu } from './src/machine/gpu.js'",
    usesFill ? "import { fillRandomBytes, fillRandomNibbles } from './tests/spec/gfx/model.js'" : null,
    'const ram = new Uint8Array(65536)',
    `ram[${hex(RESERVED_AFTER_KEY)}] = ${hex(SENTINEL, 2)}; ram.fill(${hex(SENTINEL, 2)}, ${hex(AFTER_CLIP)})   // marker bytes the Gpu must not change`,
    'const gpu = new Gpu(ram); gpu.reset()',
    ...steps.map(stepSource),
  ]
  return lines.filter((l) => l !== null).map((l) => '    ' + l).join('\n')
}

// ---- running and comparing ---------------------------------------------------------

/** Read screen pixel (x, y) from RAM using the packing of 01-machine.md §1. */
export function pixel(ram, x, y) {
  const byte = ram[MEM.VRAM + y * VRAM_STRIDE + (x >> 1)]
  return x & 1 ? byte >> 4 : byte & 15
}

const REGIONS = [
  [MEM.SPRITES, MEM.SPRITES_SIZE, 'the sprite sheet'],
  [MEM.MAP, MEM.MAP_SIZE, 'the tile map'],
  [MEM.FLAGS, MEM.FLAGS_SIZE, 'the sprite flags'],
  [REG.PALETTE, 48, 'the PALETTE register'],
  [REG.REMAP, 16, 'the REMAP register'],
  [REG.KEY, 1, 'the KEY register'],
  [REG.CAMERA_X, 2, 'the CAMERA_X register'],
  [REG.CAMERA_Y, 2, 'the CAMERA_Y register'],
  [REG.CLIP_X, 1, 'the CLIP_X register'],
  [REG.CLIP_Y, 1, 'the CLIP_Y register'],
  [REG.CLIP_W, 1, 'the CLIP_W register'],
  [REG.CLIP_H, 1, 'the CLIP_H register'],
  [MEM.REGS, MEM.REGS_SIZE, 'a register the graphics hardware does not own'],
  [MEM.AUDIO, MEM.AUDIO_SIZE, 'the audio data'],
  [MEM.PROGRAM, MEM.PROGRAM_SIZE, 'program RAM'],
]

function regionName(addr) {
  for (const [start, size, name] of REGIONS) if (addr >= start && addr < start + size) return name
  return 'RAM'
}

/** Side-by-side hex pictures of the screen around (fx, fy). */
function crop(expectedScreen, ram, fx, fy) {
  const x0 = Math.max(0, Math.min(SCREEN_W - 32, fx - 12))
  const y0 = Math.max(0, Math.min(SCREEN_H - 12, fy - 4))
  const rows = [`    screen x ${x0}…${x0 + 31}, y ${y0}…${y0 + 11}   expected | actual | x marks a difference`]
  for (let y = y0; y < y0 + 12; y++) {
    let want = ''
    let got = ''
    let mark = ''
    for (let x = x0; x < x0 + 32; x++) {
      const e = expectedScreen[y * SCREEN_W + x]
      const a = pixel(ram, x, y)
      want += e.toString(16)
      got += a.toString(16)
      mark += e === a ? '.' : 'x'
    }
    rows.push(`    ${String(y).padStart(3)}  ${want} | ${got} | ${mark}`)
  }
  return rows.join('\n')
}

/** Describe how `ram` differs from the model, or return null when they agree. */
export function compare(ram, model) {
  const want = model.image()
  if (Buffer.compare(ram, want) === 0) return null
  const parts = []
  let first = null
  let differing = 0
  for (let y = 0; y < SCREEN_H; y++) {
    for (let x = 0; x < SCREEN_W; x++) {
      if (pixel(ram, x, y) !== model.screen[y * SCREEN_W + x]) {
        differing++
        if (!first) first = [x, y]
      }
    }
  }
  if (first) {
    const [x, y] = first
    parts.push(
      `  ${differing} screen pixel(s) differ. First: screen (${x}, ${y}) — logical (${x + model.camX}, ${y + model.camY}) — ` +
        `expected colour ${model.screen[y * SCREEN_W + x]}, got ${pixel(ram, x, y)}` +
        ` (VRAM byte ${hex(MEM.VRAM + y * VRAM_STRIDE + (x >> 1))}).`
    )
    parts.push(crop(model.screen, ram, x, y))
  }
  let others = 0
  let firstOther = -1
  for (let a = MEM.VRAM_SIZE; a < 0x10000; a++) {
    if (ram[a] !== want[a]) {
      others++
      if (firstOther < 0) firstOther = a
    }
  }
  if (others) {
    parts.push(
      `  ${others} byte(s) outside VRAM differ. First: ram[${hex(firstOther)}] in ${regionName(firstOther)} — ` +
        `expected ${hex(want[firstOther], 2)}, got ${hex(ram[firstOther], 2)}.`
    )
  }
  return parts.join('\n')
}

const RETURNS_A_VALUE = new Set(['point', 'tile', 'flag', 'print'])
// 07-interfaces.md §2: the calls that set gpu.cost. Every other call must leave it alone.
export const COSTED = new Set(['clear', 'line', 'rect', 'fill', 'ring', 'disc', 'sprite', 'tiles', 'print'])
const SLOW_MS = 500

/**
 * Run steps on a fresh Gpu and a fresh model, comparing after every call.
 * @returns {null | { at: number, why: string, slow?: boolean }} the first disagreement
 */
export function execute(steps) {
  const ram = new Uint8Array(0x10000)
  plantSentinels(ram)
  const gpu = new Gpu(ram)
  const model = new Model()
  plantSentinels(model.mem)
  try {
    gpu.reset()
  } catch (error) {
    return { at: -1, why: `  gpu.reset() threw: ${error?.stack ?? error}` }
  }
  model.reset()

  for (let at = 0; at < steps.length; at++) {
    const step = steps[at]
    if (step.op === 'poke') {
      ram.set(step.bytes, step.addr)
      model.poke(step.addr, step.bytes)
      continue
    }
    if (step.op === 'fill') {
      const bytes = new Uint8Array(step.length)
      if (step.kind === 'bytes') fillRandomBytes(bytes, step.seed, step.zeroChance)
      else fillRandomNibbles(bytes, step.seed, step.zeroChance)
      ram.set(bytes, step.addr)
      model.poke(step.addr, bytes)
      continue
    }
    let got
    const costBefore = gpu.cost
    const started = performance.now()
    try {
      got = gpu[step.name](...step.args)
    } catch (error) {
      return { at, why: `  ${stepSource(step)} threw: ${error?.stack ?? error}` }
    }
    const elapsed = performance.now() - started
    const want = model[step.name](...step.args)
    if (RETURNS_A_VALUE.has(step.name) && got !== want) {
      return { at, why: `  ${stepSource(step)} returned ${String(got)}, expected ${want}.` }
    }
    if (COSTED.has(step.name)) {
      if (gpu.cost !== model.cost) {
        return {
          at,
          why:
            `  after ${stepSource(step)}: gpu.cost is ${String(gpu.cost)}, expected ${model.cost} extra cycles ` +
            `(01-machine.md §2; the model counted ${model.pixels} distinct pixel(s) inside the clip rectangle).`,
        }
      }
    } else if (gpu.cost !== costBefore) {
      return {
        at,
        why: `  ${stepSource(step)} changed gpu.cost from ${String(costBefore)} to ${String(gpu.cost)}; only the costed drawing calls may (07-interfaces.md §2).`,
      }
    }
    const difference = compare(ram, model)
    if (difference) return { at, why: `  after ${stepSource(step)}:\n${difference}` }
    if (elapsed > SLOW_MS) {
      return {
        at,
        slow: true,
        why: `  ${stepSource(step)} took ${elapsed.toFixed(0)} ms — the Gpu must clip before it loops (02-graphics.md §2).`,
      }
    }
  }
  return null
}

/** Drop every step that is not needed to keep the case failing. */
export function reduce(steps, failure) {
  let current = steps.slice(0, failure.at + 1)
  let last = execute(current) ?? failure
  for (let i = current.length - 2; i >= 0; i--) {
    const candidate = current.filter((_, j) => j !== i)
    const result = execute(candidate)
    if (result && !result.slow) {
      current = candidate
      last = result
    }
  }
  return { steps: current, failure: last }
}

/** Assert that one hand-written case matches the model. */
export function agree(steps, what = 'the Gpu') {
  const failure = execute(steps)
  if (!failure) return
  assert.fail(`${what} disagrees with the reference model.\n\n  Reproduce:\n${script(steps.slice(0, failure.at + 1))}\n\n${failure.why}\n`)
}

/**
 * Differential test: `count` seeded random cases, each a list of steps from
 * makeCase(rng, index). Fails with the number of disagreeing cases and up to three of
 * them, each reduced to the fewest steps that still fail and printed as a script.
 */
export function differential(name, seed, count, makeCase) {
  // For a longer soak: GFX_FUZZ_SCALE=20 multiplies the number of cases, and
  // GFX_FUZZ_SEED=<n> shifts every suite onto different cases. Defaults are fixed, so a
  // normal run is the same every time.
  count = Math.max(1, Math.round(count * (Number(process.env.GFX_FUZZ_SCALE) || 1)))
  seed = (seed + (Number(process.env.GFX_FUZZ_SEED) || 0)) >>> 0
  const shown = []
  let failed = 0
  let ran = 0
  for (let index = 0; index < count; index++) {
    const caseSeed = (seed + Math.imul(index, 0x9e3779b1)) >>> 0
    const steps = makeCase(makeRng(caseSeed), index)
    const failure = execute(steps)
    ran++
    if (!failure) continue
    failed++
    if (shown.length < 3) {
      const reduced = failure.slow ? { steps: steps.slice(0, failure.at + 1), failure } : reduce(steps, failure)
      shown.push(
        `  ${name} case ${index} (suite seed ${hex(seed, 8)}, case seed ${hex(caseSeed, 8)}). Reproduce:\n` +
          `${script(reduced.steps)}\n\n${reduced.failure.why}`
      )
    }
    if (failure.slow) break // do not sit through hundreds of slow calls
  }
  if (failed) {
    assert.fail(
      `${failed} of ${ran} random ${name} cases differ from the reference model ` +
        `(tests/spec/gfx/model.js, written from docs/spec/02-graphics.md).\n` +
        `Showing ${shown.length}, each reduced to the fewest steps that still fail:\n\n` +
        shown.join('\n\n  ----\n\n') +
        '\n'
    )
  }
}

// ---- small helpers for the hand-written tests ------------------------------------------

/** A fresh RAM + Gpu, reset. */
export function fresh() {
  const ram = new Uint8Array(0x10000)
  const gpu = new Gpu(ram)
  gpu.reset()
  return { ram, gpu }
}

/**
 * Assert every screen pixel: expected(x, y) gives the colour that must be there.
 * The message names the first wrong pixel and how many are wrong.
 */
export function expectScreen(ram, expected, what) {
  let wrong = 0
  let first = ''
  for (let y = 0; y < SCREEN_H; y++) {
    for (let x = 0; x < SCREEN_W; x++) {
      const want = expected(x, y)
      const got = pixel(ram, x, y)
      if (want !== got) {
        if (!wrong) first = `screen (${x}, ${y}) should be ${want} but is ${got}`
        wrong++
      }
    }
  }
  if (wrong) assert.fail(`${what}: ${wrong} pixel(s) wrong; first: ${first}`)
}

/**
 * Turn ASCII art into an expected-colour function. The art's top-left character sits at
 * screen (x0, y0); '#' means `ink`, anything else (and everything outside) `paper`.
 */
export function picture(art, x0, y0, ink, paper = 0) {
  const rows = art
    .split('\n')
    .map((r) => r.trim())
    .filter((r) => r.length > 0)
  return (x, y) => {
    const row = rows[y - y0]
    if (row === undefined) return paper
    return row[x - x0] === '#' ? ink : paper
  }
}

/** Screen positions (as "x,y" strings) whose colour is not `paper`. */
export function inked(ram, paper = 0) {
  const out = []
  for (let y = 0; y < SCREEN_H; y++) {
    for (let x = 0; x < SCREEN_W; x++) if (pixel(ram, x, y) !== paper) out.push(`${x},${y}`)
  }
  return out
}

/** Read a signed 16-bit little-endian register. */
export function i16(ram, addr) {
  const v = ram[addr] | (ram[addr + 1] << 8)
  return v >= 0x8000 ? v - 0x10000 : v
}

/** Run fn up to `tries` times and return the fastest time in milliseconds. */
export function fastest(fn, tries = 5) {
  let best = Infinity
  for (let i = 0; i < tries; i++) {
    const started = performance.now()
    fn()
    best = Math.min(best, performance.now() - started)
    if (best < 5) break
  }
  return best
}
