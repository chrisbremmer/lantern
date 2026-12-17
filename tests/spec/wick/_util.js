// Shared helpers for the black-box Wick tests in this directory.
//
// Everything here is derived from docs/spec/ only: the reference arithmetic follows
// 01-machine.md §2 and §5 literally (32-bit wrapping, BigInt for MULF/DIVF), and the
// machine is driven only through the interface documented in 07-interfaces.md §1.
// Nothing in this directory reads the compiler's source.
import assert from 'node:assert/strict'
import { compile } from '../../../src/wick/compile.js'
import { Machine } from '../../../src/machine/machine.js'
import { disassemble } from '../../../src/asm/assembler.js'
import { SYSCALLS } from '../../../src/spec/isa.js'

export { compile, Machine, disassemble }

// ---------------------------------------------------------------------------
// Reference arithmetic (01-machine.md §2 and §5)

export const INT_MIN = -2147483648
export const INT_MAX = 2147483647

/** Truncate any integer (number or bigint) to a signed 32-bit number. */
export const wrap = (n) => Number(BigInt.asIntN(32, BigInt(n)))

export const iadd = (a, b) => wrap(BigInt(a) + BigInt(b))
export const isub = (a, b) => wrap(BigInt(a) - BigInt(b))
export const imul = (a, b) => wrap(BigInt(a) * BigInt(b))
/** DIV: truncates toward zero; INT_MIN / -1 wraps back to INT_MIN. b must not be 0. */
export const idiv = (a, b) => wrap(BigInt(a) / BigInt(b))
/** MOD: sign follows the left operand; INT_MIN % -1 is 0. b must not be 0. */
export const imod = (a, b) => wrap(BigInt(a) % BigInt(b))
export const ineg = (a) => wrap(-BigInt(a))
export const ishl = (a, n) => wrap(BigInt(a) << BigInt(n & 31))
export const isar = (a, n) => wrap(BigInt(a) >> BigInt(n & 31))
/** MULF: floor(a * b / 65536) computed exactly, then truncated to 32 bits. */
export const mulf = (a, b) => wrap((BigInt(a) * BigInt(b)) >> 16n)
/** DIVF: trunc(a * 65536 / b) computed exactly, then truncated to 32 bits. b must not be 0. */
export const divf = (a, b) => wrap((BigInt(a) * 65536n) / BigInt(b))
/** int -> fix: raw = i << 16 (wraps). */
export const toFix = (i) => wrap(BigInt(i) << 16n)
/** fix -> int: raw >> 16, an arithmetic shift (floor). */
export const toInt = (raw) => raw >> 16

/**
 * Raw value of an unsigned fix literal such as "1.5": round(value * 65536), computed
 * exactly. (No literal used in these tests sits on a rounding tie.)
 */
export function fixRaw(text) {
  const m = /^(\d+)\.(\d+)$/.exec(text)
  assert.ok(m, `not a fix literal: ${text}`)
  const scale = 10n ** BigInt(m[2].length)
  const scaled = BigInt(m[1] + m[2]) * 65536n
  return Number((scaled * 2n + scale) / (scale * 2n))
}

/** Number formatting of a fix (01-machine.md §5); trace uses 4 digits, print 2. */
export function fmtFix(raw, digits = 4) {
  const neg = raw < 0
  const a = neg ? -raw : raw
  const ip = Math.floor(a / 65536)
  const fp = Math.floor(((a % 65536) * 10 ** digits) / 65536)
  return (neg ? '-' : '') + ip + '.' + String(fp).padStart(digits, '0')
}

// ---------------------------------------------------------------------------
// Diagnostics

export const ERROR_CODES = [
  'E_SYNTAX', 'E_UNDEFINED', 'E_REDEFINED', 'E_TYPE', 'E_ARGS',
  'E_CONST', 'E_LVALUE', 'E_CONTROL', 'E_ENTRY', 'E_LIMIT',
]

/** Assert that a value has the documented Diagnostic shape. */
export function checkDiagnostic(d, src = '') {
  assert.equal(typeof d, 'object', 'a diagnostic must be an object')
  assert.ok(ERROR_CODES.includes(d.code), `unknown diagnostic code ${d.code}\n${src}`)
  assert.equal(typeof d.message, 'string')
  assert.ok(d.message.length > 0, 'a diagnostic needs a message')
  assert.ok(Number.isInteger(d.line) && d.line >= 1, `line must be a 1-based integer, got ${d.line}`)
  assert.ok(Number.isInteger(d.col) && d.col >= 1, `col must be a 1-based integer, got ${d.col}`)
}

const show = (e) => `${e.line}:${e.col} ${e.code} ${e.message}`

/** Compile source that must fail and return all diagnostics (each shape-checked). */
export function errorsOf(src, opts) {
  let r
  assert.doesNotThrow(() => {
    r = compile(src, opts)
  }, `compile() threw on:\n${src}`)
  assert.equal(r.ok, false, 'expected a compile error, but the program compiled:\n' + src)
  assert.ok(Array.isArray(r.errors) && r.errors.length > 0, 'errors must be a non-empty array')
  for (const e of r.errors) checkDiagnostic(e, src)
  return r.errors
}

/** The first diagnostic must have the given code. Returns it. */
export function expectError(src, code, opts) {
  const errors = errorsOf(src, opts)
  assert.equal(errors[0].code, code, `expected ${code} but got ${show(errors[0])}\n--- source ---\n${src}`)
  return errors[0]
}

/** The first diagnostic must have one of the given codes (used where the spec allows more than one reading). */
export function expectErrorOneOf(src, codes) {
  const errors = errorsOf(src)
  assert.ok(
    codes.includes(errors[0].code),
    `expected one of ${codes.join(', ')} but got ${show(errors[0])}\n--- source ---\n${src}`
  )
  return errors[0]
}

/** The first diagnostic must have the given code and line. */
export function expectErrorLine(src, code, line) {
  const e = expectError(src, code)
  assert.equal(e.line, line, `expected ${code} on line ${line} but got ${show(e)}\n--- source ---\n${src}`)
  return e
}

/**
 * Strip one «…» marker pair from a source text. Returns the clean source and the
 * 1-based line and column range of the marked text (which must be on one line).
 */
export function marked(text) {
  const open = text.indexOf('«')
  const close = text.indexOf('»')
  assert.ok(open >= 0 && close > open, 'source needs a «…» marker')
  const before = text.slice(0, open)
  const inner = text.slice(open + 1, close)
  assert.ok(!inner.includes('\n'), 'a marker must not span lines')
  const line = before.split('\n').length
  const col = open - before.lastIndexOf('\n')
  return {
    src: before + inner + text.slice(close + 1),
    line,
    col,
    endCol: col + Math.max(inner.length, 1) - 1,
  }
}

/** First diagnostic: given code, pointing exactly at the start of the «marked» token. */
export function expectErrorAt(text, code) {
  const { src, line, col } = marked(text)
  const e = expectError(src, code)
  assert.deepEqual(
    [e.line, e.col],
    [line, col],
    `expected ${code} at ${line}:${col} but got ${show(e)}\n--- source ---\n${src}`
  )
  return e
}

/** First diagnostic: given code, on the marked line, at a column inside the «marked» span. */
export function expectErrorIn(text, code) {
  const { src, line, col, endCol } = marked(text)
  const e = expectError(src, code)
  assert.equal(e.line, line, `expected ${code} on line ${line} but got ${show(e)}\n--- source ---\n${src}`)
  assert.ok(
    e.col >= col && e.col <= endCol,
    `expected ${code} at ${line}:${col}-${endCol} but got ${show(e)}\n--- source ---\n${src}`
  )
  return e
}

/** Compile source that must succeed; returns the compile result. */
export function expectOk(src, opts) {
  let r
  assert.doesNotThrow(() => {
    r = compile(src, opts)
  }, `compile() threw on:\n${src}`)
  if (!r.ok) {
    assert.fail(
      'expected the program to compile, but got:\n' +
        r.errors.map((e) => '  ' + show(e)).join('\n') +
        '\n--- source ---\n' +
        src
    )
  }
  return r
}

// ---------------------------------------------------------------------------
// Running

/** Compile with compiler options, load into a fresh machine and run some ticks. */
export function runWith(src, copts = {}, { ticks = 1, seed, buttons = [] } = {}) {
  const r = expectOk(src, copts)
  const m = new Machine({ seed })
  m.load({ code: r.code, data: r.data, entries: r.entries })
  for (let i = 0; i < ticks; i++) m.tick(buttons[i] ?? 0, 0)
  return { m, r }
}

/** Byte `offset` of the data image (the image may be shorter than the globals when the tail is zero). */
export function dataByte(r, offset) {
  return offset < r.data.length ? r.data[offset] : 0
}

/** Little-endian signed 32-bit value at `offset` of the data image. */
export function data32(r, offset) {
  return (
    dataByte(r, offset) |
    (dataByte(r, offset + 1) << 8) |
    (dataByte(r, offset + 2) << 16) |
    (dataByte(r, offset + 3) << 24)
  )
}

/** Unsigned little-endian 16-bit value in machine RAM. */
export const ram16 = (m, addr) => m.ram[addr] | (m.ram[addr + 1] << 8)

/** Signed little-endian 32-bit value in machine RAM. */
export const ram32 = (m, addr) =>
  m.ram[addr] | (m.ram[addr + 1] << 8) | (m.ram[addr + 2] << 16) | (m.ram[addr + 3] << 24)

/** The NUL-terminated string at `addr` in machine RAM. */
export function ramString(m, addr) {
  let s = ''
  for (let a = addr & 0xffff; m.ram[a] !== 0 && s.length < 4096; a = (a + 1) & 0xffff) {
    s += String.fromCharCode(m.ram[a])
  }
  return s
}

/** Table entry of a syscall by its table name (for example "trace_int"). */
export function syscall(name) {
  const s = SYSCALLS.find((x) => x.name === name)
  assert.ok(s, `no syscall named ${name}`)
  return s
}

/** Code addresses of every `SYS <name>` instruction in compiled code. */
export function sysSites(code, name) {
  const id = syscall(name).id
  return disassemble(code)
    .filter((i) => i.name === 'SYS' && i.operands[0] === id)
    .map((i) => i.pc)
}

/**
 * Compile and run a program up to the first executed `SYS <name>` instruction, using
 * the machine's documented breakpoints, and return the argument cells that are on the
 * data stack at that moment (first argument first) together with the machine.
 * This observes exactly what 04-wick.md §7 promises: every argument pushed in order,
 * defaults filled in, already converted as its parameter kind demands.
 */
export function sysArgs(src, name, opts = {}) {
  const r = expectOk(src, opts.compile)
  const sys = syscall(name)
  const sites = sysSites(r.code, name)
  assert.ok(sites.length > 0, `the compiled code contains no SYS ${name} (id ${sys.id})\n${src}`)
  const m = new Machine({ seed: opts.seed })
  m.load({ code: r.code, data: r.data, entries: r.entries })
  for (const pc of sites) m.breakpoints.add(pc)
  for (let i = 0; i < (opts.ticks ?? 4) && !m.paused && m.state === 'running'; i++) m.tick(0, 0)
  assert.equal(m.fault, null, `unexpected fault: ${JSON.stringify(m.fault)}\n${src}`)
  assert.equal(m.paused, true, `execution never reached SYS ${name}\n${src}`)
  assert.ok(sites.includes(m.cpu.pc), `paused at ${m.cpu.pc}, which is not a SYS ${name} instruction`)
  const n = sys.params.length
  const sp = m.cpu.sp
  assert.ok(sp >= n, `SYS ${name} needs ${n} argument cells but only ${sp} are on the stack\n${src}`)
  const args = Array.from(m.cpu.stack.subarray(sp - n, sp))
  return { args, m, r }
}

// ---------------------------------------------------------------------------
// Deterministic random numbers for generated tests

/** mulberry32: a small seeded generator, so that failures are reproducible. */
export function rng(seed) {
  let a = seed >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    next,
    /** integer in [0, n) */
    int: (n) => Math.floor(next() * n),
    /** integer in [lo, hi] */
    range: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: (list) => list[Math.floor(next() * list.length)],
    chance: (p) => next() < p,
  }
}
