// Helpers for the machine's own tests: build ROMs from assembly, spy hardware.
import { Machine } from '../../../src/machine/machine.js'
import { assemble } from '../../../src/asm/assembler.js'
import { NO_ENTRY } from '../../../src/spec/isa.js'

/** Return 0 from the current function / end the current entry. */
export const END = 'PUSH8 0\nRET\n'
/** Trace the int on top of the stack and discard the syscall result. */
export const T = 'SYS trace_int\nDROP\n'

/**
 * Assemble `text` into a ROM. The labels `init`, `update` and `draw` become the
 * entries; if none of them is present the code is one init entry at address 0.
 */
export function romFromAsm(text, extra = {}) {
  const { code, labels } = assemble(text)
  const has = (name) => Object.prototype.hasOwnProperty.call(labels, name)
  const any = has('init') || has('update') || has('draw')
  const entry = (name) => (has(name) ? labels[name] : NO_ENTRY)
  const entries = any
    ? { init: entry('init'), update: entry('update'), draw: entry('draw') }
    : { init: 0, update: NO_ENTRY, draw: NO_ENTRY }
  return { rom: { code, entries, ...extra }, labels }
}

/** Assemble, load into a fresh machine (not ticked). Returns { m, labels }. */
export function bootAsm(text, opts = {}) {
  const { rom, labels } = romFromAsm(text, opts.rom)
  const m = new Machine({ seed: opts.seed, save: opts.save })
  if (opts.spy) {
    m.gpu = spyGpu()
    m.apu = spyApu()
  }
  m.load(rom)
  return { m, labels }
}

/** Assemble, load and tick `ticks` times (default 1). Returns the machine. */
export function runAsm(text, opts = {}) {
  const { m } = bootAsm(text, opts)
  const ticks = opts.ticks ?? 1
  for (let i = 0; i < ticks; i++) m.tick(0, 0)
  return m
}

/** Run a snippet that leaves one value on the stack; return that value. */
export function evalAsm(body, opts = {}) {
  const m = runAsm(`${body}\n${T}${END}`, opts)
  if (m.fault) throw new Error(`unexpected fault: ${JSON.stringify(m.fault)}`)
  if (m.traceLog.length !== 1) throw new Error(`expected one trace, got ${JSON.stringify(m.traceLog)}`)
  return Number(m.traceLog[0])
}

/** Assembly that pushes each argument and calls a syscall (result left on the stack). */
export function sysCall(name, ...args) {
  return args.map((a) => `PUSH32 ${a}`).join('\n') + `\nSYS ${name}`
}

/** Call a syscall with integer arguments on a fresh machine and return its result. */
export function sys(name, ...args) {
  return evalAsm(sysCall(name, ...args))
}

/** A GPU stand-in that records every call as [method, ...args]. */
export function spyGpu(results = {}) {
  const calls = []
  const gpu = { calls }
  for (const name of [
    'reset', 'clear', 'plot', 'point', 'line', 'rect', 'fill', 'ring', 'disc', 'sprite', 'tiles',
    'tile', 'tileSet', 'flag', 'flagSet', 'print', 'camera', 'clip', 'remap', 'key', 'palette',
  ]) {
    gpu[name] = (...args) => {
      calls.push([name, ...args])
      const r = results[name]
      return typeof r === 'function' ? r(...args) : (r ?? 0)
    }
  }
  return gpu
}

/** An APU stand-in that records every call as [method, ...args]. */
export function spyApu() {
  const calls = []
  const apu = { calls, voices: [] }
  for (const name of ['reset', 'tick', 'play', 'music', 'silence']) {
    apu[name] = (...args) => {
      calls.push([name, ...args])
    }
  }
  apu.render = (out) => out.fill(0)
  return apu
}

/** Little-endian signed 32-bit read from machine RAM. */
export function peek32(m, addr) {
  const r = m.ram
  return (r[addr] | (r[addr + 1] << 8) | (r[addr + 2] << 16) | (r[addr + 3] << 24)) | 0
}

/** NUL-terminated ASCII bytes for a data image. */
export function cstr(text) {
  return [...text].map((ch) => ch.charCodeAt(0)).concat(0)
}
