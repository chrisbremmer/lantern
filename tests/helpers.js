// Shared test helpers. Owned by the architect — do not edit.
import assert from 'node:assert/strict'
import { Machine } from '../src/machine/machine.js'
import { compile } from '../src/wick/compile.js'
import { assemble } from '../src/asm/assembler.js'
import { NO_ENTRY } from '../src/spec/isa.js'

/** Compile Wick source; fail the test with the diagnostics if it does not compile. */
export function build(src) {
  const r = compile(src)
  if (!r.ok) {
    assert.fail(
      'expected the program to compile, but got:\n' +
        r.errors.map((e) => `  ${e.line}:${e.col} ${e.code} ${e.message}`).join('\n') +
        '\n--- source ---\n' +
        src
    )
  }
  return r
}

/** Compile and load into a fresh machine (not yet ticked). opts.rom adds ROM sections. */
export function boot(src, opts = {}) {
  const r = build(src)
  const m = new Machine({ seed: opts.seed, save: opts.save })
  m.load({ code: r.code, data: r.data, entries: r.entries, ...(opts.rom ?? {}) })
  return m
}

/** Compile, load and run for `ticks` ticks. opts.buttons[i] = pad-1 buttons for tick i. */
export function run(src, opts = {}) {
  const m = boot(src, opts)
  const ticks = opts.ticks ?? 1
  const buttons = opts.buttons ?? []
  for (let i = 0; i < ticks; i++) m.tick(buttons[i] ?? 0, 0)
  return m
}

/** Run and return the trace log, asserting that no fault happened. */
export function traces(src, opts = {}) {
  const m = run(src, opts)
  assert.equal(m.fault, null, `unexpected fault: ${JSON.stringify(m.fault)}`)
  return m.traceLog
}

/** Run a snippet as the body of init() and return its traces. `decls` go before it. */
export function initTraces(body, decls = '') {
  return traces(`${decls}\nfn init() {\n${body}\n}\n`)
}

/** Run a snippet as the body of init() and return the machine. */
export function initRun(body, decls = '', opts = {}) {
  return run(`${decls}\nfn init() {\n${body}\n}\n`, opts)
}

/** Compile source that must fail; returns the diagnostics. */
export function compileErrors(src) {
  const r = compile(src)
  assert.equal(r.ok, false, 'expected a compile error, but the program compiled:\n' + src)
  assert.ok(Array.isArray(r.errors) && r.errors.length > 0, 'errors must be a non-empty array')
  return r.errors
}

/** Assemble and run assembly text as the init entry. */
export function runAsm(text, opts = {}) {
  const { code } = assemble(text)
  const m = new Machine({ seed: opts.seed })
  m.load({ code, entries: { init: 0, update: NO_ENTRY, draw: NO_ENTRY } })
  const ticks = opts.ticks ?? 1
  for (let i = 0; i < ticks; i++) m.tick(0, 0)
  return m
}

/** Assembly that evaluates `body` (leaving one value), traces it and returns. */
export function asmTrace(body) {
  const m = runAsm(`${body}\nSYS trace_int\nDROP\nPUSH8 0\nRET\n`)
  assert.equal(m.fault, null, `unexpected fault: ${JSON.stringify(m.fault)}`)
  return m.traceLog
}

/** Read a little-endian signed 32-bit value from machine RAM. */
export function peek32(m, addr) {
  const r = m.ram
  return (r[addr] | (r[addr + 1] << 8) | (r[addr + 2] << 16) | (r[addr + 3] << 24)) | 0
}
