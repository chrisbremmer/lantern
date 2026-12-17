// Shared by the debug tool's unit tests: build real carts, run them on a real machine.

import { emptyCart } from '../../../../src/cart/text.js'
import { buildCart } from '../../../../src/cart/build.js'
import { Machine } from '../../../../src/machine/machine.js'
import { ConsoleRuntime } from '../../../../web/lib/runtime.js'
import { Program } from '../../../../web/tools/debug/program.js'

/**
 * Build Wick source into a ROM (throws with the compiler's messages if it does not build).
 * @param {string} code
 */
export function romOf(code) {
  const cart = emptyCart()
  cart.meta.title = 'Test'
  cart.code = code
  const built = buildCart(cart)
  if (!built.ok) throw new Error('test cart does not build: ' + built.errors.map((e) => `${e.line}:${e.col} ${e.message}`).join('; '))
  return built.rom
}

/** @param {string} code */
export function programOf(code) {
  return new Program(romOf(code))
}

/**
 * A machine running the code, stopped before the first instruction at `line` (1-based).
 * @param {string} code
 * @param {number} line
 * @param {{ hits?: number, maxTicks?: number }} [opts] stop at the hits-th arrival
 */
export function stopAtLine(code, line, opts = {}) {
  const program = programOf(code)
  const m = new Machine()
  m.load(program.rom)
  for (const pc of program.breakpointPcs(line)) m.breakpoints.add(pc)
  let hits = opts.hits ?? 1
  for (let t = 0; t < (opts.maxTicks ?? 100); t++) {
    m.tick()
    if (m.paused) {
      if (--hits === 0) return { program, machine: m }
      m.resume()
    }
    if (m.state !== 'running') break
  }
  throw new Error(`line ${line} was never reached`)
}

/** A page with nothing but a clock the test moves by hand. */
export function fakeHost() {
  let nextId = 1
  const pending = new Map()
  const host = {
    time: 1000,
    now: () => host.time,
    requestFrame(callback) {
      const id = nextId++
      pending.set(id, callback)
      return id
    },
    cancelFrame(id) {
      pending.delete(id)
    },
    document: null,
    window: null,
    navigator: null,
    get pending() {
      return pending.size
    },
    frame(dt = 1000 / 60) {
      host.time += dt
      const callbacks = [...pending.values()]
      pending.clear()
      for (const callback of callbacks) callback(host.time)
    },
    frames(n) {
      for (let i = 0; i < n; i++) host.frame()
    },
  }
  return host
}

/** A silent ConsoleRuntime with no screen, on a fake clock. */
export function makeRuntime() {
  const host = fakeHost()
  const runtime = new ConsoleRuntime({ canvas: null, audio: false, storage: false, keyTarget: false, host })
  return { runtime, host }
}

/** Run animation frames until `cond()` or give up. */
export function framesUntil(host, cond, max = 600) {
  for (let i = 0; i < max; i++) {
    if (cond()) return i
    host.frame()
  }
  if (cond()) return max
  throw new Error('the condition never came true')
}

/** Settle queued microtasks (the controller resumes from one). */
export function flush() {
  return new Promise((resolve) => setTimeout(resolve, 0))
}
