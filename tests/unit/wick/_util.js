// Helpers shared by the Wick compiler's unit tests.
import assert from 'node:assert/strict'
import { compile } from '../../../src/wick/compile.js'
import { Machine } from '../../../src/machine/machine.js'
import { disassemble } from '../../../src/asm/assembler.js'

export { compile, disassemble }

const show = (list) => list.map((e) => `  ${e.line}:${e.col} ${e.code} ${e.message}`).join('\n')

/** Compile source that must be valid. */
export function good(src, opts) {
  const r = compile(src, opts)
  if (!r.ok) assert.fail(`expected this to compile:\n${src}\n--- but got ---\n${show(r.errors)}`)
  return r
}

/** Compile source that must be rejected; returns the diagnostics. */
export function errors(src) {
  const r = compile(src)
  if (r.ok) assert.fail(`expected a compile error in:\n${src}`)
  return r.errors
}

/** Diagnostics of a rejected program as "CODE@line:col". */
export const codes = (src) => errors(src).map((e) => `${e.code}@${e.line}:${e.col}`)

/** Assert that `src` is rejected and that its first diagnostic is `code` (optionally at line:col). */
export function rejects(src, code, at) {
  const list = errors(src)
  const first = list[0]
  assert.equal(first.code, code, `wrong first diagnostic for:\n${src}\n${show(list)}`)
  if (at) assert.equal(`${first.line}:${first.col}`, at, `wrong position for:\n${src}\n${show(list)}`)
  return first
}

/** Warnings of a valid program as "CODE@line:col". */
export const warnings = (src) => good(src).warnings.map((w) => `${w.code}@${w.line}:${w.col}`)

/** Compile, boot and run for `ticks` ticks; returns the machine. */
export function run(src, { ticks = 1, opts } = {}) {
  const r = good(src, opts)
  const m = new Machine()
  m.load({ code: r.code, data: r.data, entries: r.entries })
  for (let i = 0; i < ticks; i++) m.tick(0, 0)
  return m
}

/** Run and return the trace log; a fault is appended as "FAULT <NAME>". */
export function out(src, how) {
  const m = run(src, how)
  return m.fault ? [...m.traceLog, `FAULT ${m.fault.name}`] : [...m.traceLog]
}

/** Run statements as the body of init(); `decls` go before it. */
export const body = (stmts, decls = '') => out(`${decls}\nfn init() {\n${stmts}\n}\n`)

/** Instruction texts of the whole program, e.g. ["ENTER 0", "PUSH8 1", …]. */
export function asm(src, opts) {
  return disassemble(good(src, opts).code).map((i) => i.text)
}

/** Instruction texts of one function. */
export function asmOf(src, name, opts) {
  const r = good(src, opts)
  const fn = r.debug.functions.find((f) => f.name === name)
  assert.ok(fn, `no function ${name}`)
  return disassemble(r.code, { start: fn.addr, end: fn.end }).map((i) => i.text)
}
