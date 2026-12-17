// Shared helpers for the black-box machine tests in tests/spec/cpu/.
//
// Everything here is derived from docs/spec/ only. The machine is driven through the
// interface in docs/spec/07-interfaces.md §1 with ROMs built by assemble().
//
// The tests normally run against src/machine/machine.js. Two environment variables
// exist for checking the tests themselves:
//   LANTERN_CPU_TARGET=reference   run the same tests against the spec model in
//                                  ./refmachine.js instead of the real machine (the
//                                  expectations here were checked this way);
//   LANTERN_CPU_MODEL=<file>       use another file as the spec model (a deliberately
//                                  broken copy, to see that the tests notice).
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { assemble } from '../../../src/asm/assembler.js'
import { NO_ENTRY, FAULTS } from '../../../src/spec/isa.js'

export const TARGET = process.env.LANTERN_CPU_TARGET === 'reference' ? 'reference' : 'machine'

const modelModule = process.env.LANTERN_CPU_MODEL
  ? await import(pathToFileURL(process.env.LANTERN_CPU_MODEL).href)
  : await import('./refmachine.js')

/** The spec model (see refmachine.js). */
export const RefMachine = modelModule.RefMachine

/** The machine class under test. */
export const Machine =
  TARGET === 'reference' ? RefMachine : (await import('../../../src/machine/machine.js')).Machine

export const INT_MIN = -2147483648
export const INT_MAX = 2147483647

/** The usual way an entry ends: return 0 to the firmware. */
export const END = 'PUSH8 0\nRET\n'

// ---------------------------------------------------------------------------
// Building and running ROMs

/**
 * Assemble `text` into a ROM object.
 * opts.entries: { init, update, draw } as label names or addresses (missing = absent).
 * Default: init at address 0 and nothing else.
 * opts.data / sprites / flags / map / audio are passed through as ROM sections.
 */
export function makeRom(text, opts = {}) {
  const { code, labels } = assemble(text)
  const want = opts.entries ?? { init: 0 }
  const addr = (e) => {
    if (e === undefined || e === null) return NO_ENTRY
    if (typeof e === 'number') return e
    assert.ok(Object.hasOwn(labels, e), `test bug: no label '${e}' in the assembly`)
    return labels[e]
  }
  const rom = {
    code,
    entries: { init: addr(want.init), update: addr(want.update), draw: addr(want.draw) },
  }
  for (const k of ['data', 'sprites', 'flags', 'map', 'audio']) if (opts[k]) rom[k] = opts[k]
  return { rom, labels }
}

/** Assemble, create a machine and load the ROM. Nothing has been ticked yet. */
export function boot(text, opts = {}) {
  const { rom, labels } = makeRom(text, opts)
  const m = new Machine({ seed: opts.seed, save: opts.save })
  m.load(rom)
  return { m, labels, rom }
}

/** boot() and then tick opts.ticks times (default 1) with no buttons. Returns the machine. */
export function run(text, opts = {}) {
  const { m } = boot(text, opts)
  const ticks = opts.ticks ?? 1
  for (let i = 0; i < ticks; i++) m.tick(0, 0)
  return m
}

/** Assert that the machine has not faulted (with a readable message). */
export function noFault(m) {
  assert.equal(m.fault, null, `unexpected fault: ${JSON.stringify(m.fault)}`)
}

/** Run `body` as init with the usual ending and return the trace log; no fault allowed. */
export function traceOf(body, opts = {}) {
  const m = run(`${body}\n${END}`, opts)
  noFault(m)
  assert.equal(m.state, 'running')
  return m.traceLog
}

/**
 * Run `body` followed by HALT and return the data stack as an array (bottom first).
 * HALT freezes the machine, so the stack is exactly what the code left behind.
 */
export function stackAfter(body, opts = {}) {
  const m = run(`${body}\nHALT\n`, opts)
  noFault(m)
  assert.equal(m.state, 'halted', 'the snippet should have reached its HALT')
  return Array.from(m.cpu.stack.subarray(0, m.cpu.sp))
}

const RESULT_BASE = 0x8000

/**
 * Evaluate many snippets, each of which must leave exactly one cell on the stack.
 * Snippet i is followed by `STG32 0x8000 + 4i`; the results are read back from RAM
 * as signed 32-bit values. Large batches are split over several ROMs.
 * opts.before: assembly run once before the snippets of every ROM.
 */
export function evalAll(snippets, opts = {}) {
  const chunk = opts.chunk ?? 2000
  const out = []
  for (let start = 0; start < snippets.length; start += chunk) {
    const part = snippets.slice(start, start + chunk)
    const lines = [opts.before ?? '']
    part.forEach((s, i) => lines.push(s, `STG32 ${RESULT_BASE + 4 * i}`))
    lines.push(END)
    const { m, rom } = boot(lines.join('\n'), opts)
    assert.ok(rom.code.length <= 65536, 'test bug: batch too large for the code ROM')
    assert.ok(part.length * 4 <= 0x8000, 'test bug: batch too large for program RAM')
    const r = m.tick(0, 0)
    noFault(m)
    assert.equal(m.state, 'running')
    assert.equal(r.presented, true, 'the batch should finish within one tick')
    for (let i = 0; i < part.length; i++) out.push(rd32(m.ram, RESULT_BASE + 4 * i))
  }
  return out
}

/** Evaluate one snippet that leaves one cell. */
export function evalOne(snippet, opts = {}) {
  return evalAll([snippet], opts)[0]
}

/**
 * Compare machine results with expected values and report the first few mismatches
 * with their inputs (a plain deepEqual of thousands of numbers is unreadable).
 */
export function assertTable(actual, expected, describe) {
  assert.equal(actual.length, expected.length, 'test bug: result count mismatch')
  const bad = []
  for (let i = 0; i < actual.length; i++) {
    if (actual[i] !== expected[i]) {
      bad.push(`  ${describe(i)}: expected ${expected[i]}, machine gave ${actual[i]}`)
    }
  }
  if (bad.length) {
    assert.fail(
      `${bad.length} of ${actual.length} results differ from the spec:\n` +
        bad.slice(0, 12).join('\n') +
        (bad.length > 12 ? `\n  … and ${bad.length - 12} more` : '')
    )
  }
}

/** Signed little-endian 32-bit read; the address wraps like the machine's does. */
export function rd32(ram, addr) {
  const b = (i) => ram[(addr + i) & 0xffff]
  return (b(0) | (b(1) << 8) | (b(2) << 16) | (b(3) << 24)) | 0
}

/** Unsigned little-endian 32-bit read. */
export function rdU32(ram, addr) {
  return rd32(ram, addr) >>> 0
}

/** Assert a fault with the given name (and pc when given). Returns the machine. */
export function expectFault(m, name, pc) {
  assert.equal(m.state, 'fault', `expected a ${name} fault, state is '${m.state}'`)
  assert.ok(m.fault, 'machine.fault must be set')
  assert.equal(m.fault.name, name, `fault: ${JSON.stringify(m.fault)}`)
  assert.equal(m.fault.code, FAULTS[name])
  if (pc !== undefined) {
    assert.equal(m.fault.pc, pc, `fault pc (fault: ${JSON.stringify(m.fault)})`)
  }
  assert.equal(typeof m.fault.message, 'string')
  assert.ok(m.fault.message.length > 0, 'fault.message should say something')
  return m
}

/** Assemble and run `text` as init for one tick and expect a fault. */
export function faultOf(text, name, pc, opts = {}) {
  return expectFault(run(text, opts), name, pc)
}

/** `.byte` lines for n zero bytes (0x00 is HALT, so stray execution stops cleanly). */
export function pad(n) {
  assert.ok(n >= 0, 'test bug: negative padding')
  const lines = []
  for (let left = n; left > 0; left -= 64) {
    lines.push('.byte' + ' 0'.repeat(Math.min(64, left)))
  }
  return lines.join('\n')
}

/** Number of bytes `text` assembles to (it must not use labels defined elsewhere). */
export function sizeOf(text) {
  return assemble(text).code.length
}

/**
 * Lay out pieces of assembly at fixed addresses: placed([[0, a], [0x9000, b]]).
 * A piece may refer to another piece only by numeric address or by a label that the
 * later piece defines (the whole text is assembled together at the end), but the
 * sizes are measured piece by piece, so forward references must be numeric.
 */
export function placed(pieces) {
  let text = ''
  let at = 0
  for (const [addr, body] of pieces) {
    assert.ok(addr >= at, `test bug: piece at ${addr} overlaps the previous one (ends at ${at})`)
    text += pad(addr - at) + '\n' + body + '\n'
    at = addr + sizeOf(body)
  }
  return text
}

/**
 * A busy loop that costs exactly 4n + 2 cycles and leaves the stack as it found it:
 *   PUSH32 n; (PUSH8 1; SUB; DUP; JNZ) × n; DROP
 */
export function spin(n, label) {
  assert.ok(n >= 1)
  return `PUSH32 ${n}\n${label}:\nPUSH8 1\nSUB\nDUP\nJNZ ${label}\nDROP\n`
}
export const spinCycles = (n) => 4 * n + 2

// ---------------------------------------------------------------------------
// Reference arithmetic, written with BigInt straight from docs/spec/01-machine.md

/** Low 32 bits of a BigInt as a signed JS number. */
export const s32 = (big) => Number(BigInt.asIntN(32, big))

/** MULF: floor(a × b / 65536), low 32 bits. (>> on BigInt is an exact floor.) */
export const refMulf = (a, b) => s32((BigInt(a) * BigInt(b)) >> 16n)

/** DIVF: trunc(a × 65536 / b), low 32 bits. (BigInt division truncates toward zero.) */
export const refDivf = (a, b) => s32((BigInt(a) * 65536n) / BigInt(b))

/** Integer square root of a non-negative BigInt (Newton's method). */
export function isqrt(n) {
  if (n < 2n) return n
  let x = n
  let y = (x + 1n) >> 1n
  while (y < x) {
    x = y
    y = (x + n / x) >> 1n
  }
  return x
}

/** sqrt(x) on raw fix values: 0 for x <= 0, else floor(sqrt(raw × 65536)). */
export const refSqrt = (raw) => (raw <= 0 ? 0 : Number(isqrt(BigInt(raw) << 16n)))

/** sin on a raw turn value: table index (raw >> 4) & 0xFFF. */
export function refSin(raw) {
  const i = (raw >> 4) & 0xfff
  return Math.round(Math.sin((2 * Math.PI * i) / 4096) * 65536) | 0
}

/** cos(t) = sin(t + 0.25): add raw 16384 before indexing. */
export const refCos = (raw) => refSin((raw + 16384) | 0)

/** atan2 on raw values: round(atan2(dy, dx) / 2π × 65536) & 0xFFFF. */
export const refAtan2 = (dy, dx) =>
  Math.round((Math.atan2(dy, dx) / (2 * Math.PI)) * 65536) & 0xffff

/** Number formatting of a fix with d digits, as specified for print/trace. */
export function refFormatFix(raw, d) {
  const neg = raw < 0
  const a = neg ? -BigInt(raw) : BigInt(raw)
  const ip = a >> 16n
  const fp = ((a & 0xffffn) * 10n ** BigInt(d)) >> 16n
  return (neg ? '-' : '') + ip.toString() + '.' + fp.toString().padStart(d, '0')
}

/** One xorshift32 step on an unsigned 32-bit state. */
export function xorshift32(x) {
  const M = 0xffffffffn
  let v = BigInt(x >>> 0)
  v ^= (v << 13n) & M
  v ^= v >> 17n
  v ^= (v << 5n) & M
  return Number(v)
}

// ---------------------------------------------------------------------------
// Test data

/** Interesting 32-bit values: zero, ones, sign boundaries, 16.16 landmarks. */
export const EDGES = [
  0, 1, -1, 2, -2, 3, -3, 7, -7, 10, 31, 32, 33, 255, 256, -256, 0x7fff, 0x8000, -0x8000,
  0xffff, 0x10000, -0x10000, 0x10001, -0x10001, 0x18000, -0x18000, 46340, 46341, -46341,
  0x12345678, -0x12345678, 0x40000000, -0x40000000, 0x7ffeffff, 0x7fff0000, 0x7fffffff,
  -0x7fffffff, INT_MIN, INT_MIN + 0x10000,
]

/**
 * A small seeded generator for test inputs (a splitmix-style mixer). It is deliberately
 * not xorshift32, so it shares nothing with the machine's own generator.
 */
export function prng(seed) {
  let s = seed >>> 0
  const u32 = () => {
    s = (s + 0x9e3779b9) >>> 0
    let z = s
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b)
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35)
    return (z ^ (z >>> 16)) >>> 0
  }
  const below = (n) => u32() % n
  return {
    u32,
    /** uniform signed 32-bit */
    i32: () => u32() | 0,
    /** integer in [0, n) */
    below,
    /** integer in [lo, hi] */
    between: (lo, hi) => lo + below(hi - lo + 1),
    pick: (list) => list[below(list.length)],
    /** signed value whose magnitude has a random bit length, so small values are common */
    varied: () => {
      const bits = 1 + below(32)
      const mag = bits === 32 ? u32() : u32() & ((2 ** bits - 1) >>> 0)
      return (below(2) ? mag : -mag) | 0
    },
  }
}

/** All ordered pairs of a list. */
export function pairs(list) {
  const out = []
  for (const a of list) for (const b of list) out.push([a, b])
  return out
}
