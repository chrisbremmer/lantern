// The manual's code examples as things that can be built, run and opened in the studio.
// No DOM: the unit tests use this module to check every example with the real compiler
// and machine, and the page uses it for "Try it" and for the pictures beside examples.
//
// A fenced block is an example when its language is one of:
//
//   wick       a complete Wick program. Flags:
//                body         the block is statements; it is checked inside fn init() { … }
//                error=E_X    the block must NOT compile, and must report this code
//                fault=NAME   the program must stop with this fault
//   cart       a complete cart (the text of a .lantern file)
//   lantern    a piece of a cart, starting at a section line; it must parse
//
// Common flags: try (a "Try it" button), ticks=N (how long the check runs it; default
// 30), keys="0:- 10:A" (an input script for the run), shot or shot=N (show the screen
// at tick N beside the example), title="…".
//
// A `trace` block straight after an example lists the lines the program must have
// written to the trace log.

import { compile } from '../../../src/wick/compile.js'
import { Machine } from '../../../src/machine/machine.js'
import { parseCart, serializeCart } from '../../../src/cart/text.js'
import { buildCart } from '../../../src/cart/build.js'
import { parseInputScript } from '../../../src/host/input.js'

/** Ticks an example is run for when it does not say. */
export const DEFAULT_TICKS = 30

/** @typedef {import('./markup.js').Block & { type: 'code', cart?: string, expect?: string[] }} ExampleBlock */

/**
 * Is this code block something the manual promises will work?
 * @param {{ type: string, lang?: string }} block
 * @returns {boolean}
 */
export function isExample(block) {
  return block.type === 'code' && (block.lang === 'wick' || block.lang === 'cart' || block.lang === 'lantern')
}

/**
 * The Wick program a block stands for: the block itself, or its statements wrapped in
 * `fn init() { … }` when it is flagged `body`.
 * @param {ExampleBlock} block
 * @returns {string}
 */
export function exampleProgram(block) {
  if (!block.flags.body) return block.text
  const body = block.text
    .split('\n')
    .map((line) => (line === '' ? '' : '  ' + line))
    .join('\n')
  return `fn init() {\n${body}\n}`
}

/** How many ticks the check (and the picture) runs a block for. */
export function exampleTicks(block) {
  const ticks = Number(block.flags.ticks ?? DEFAULT_TICKS)
  return Number.isInteger(ticks) && ticks > 0 ? ticks : DEFAULT_TICKS
}

/** The tick whose frame is shown beside the block, or null when it has no picture. */
export function exampleShotTick(block) {
  if (block.flags.shot === undefined) return null
  if (block.flags.shot === true) return exampleTicks(block)
  const tick = Number(block.flags.shot)
  return Number.isInteger(tick) && tick > 0 ? tick : exampleTicks(block)
}

/**
 * The text of the cart "Try it" opens: the block's own cart, or its program placed in
 * the example cart (web/manual/assets.lantern), so that sprites, map and sound exist.
 *
 * @param {ExampleBlock} block
 * @param {string} assetsText the text of the example cart
 * @param {string} [title] the cart's title
 * @returns {string}
 */
export function exampleCartText(block, assetsText, title) {
  if (typeof block.cart === 'string') return block.cart
  if (block.lang === 'cart') return block.text
  const parsed = parseCart(assetsText)
  if (!parsed.ok) throw new Error('The example cart (web/manual/assets.lantern) does not parse: ' + parsed.errors.map((e) => e.message).join('; '))
  const cart = parsed.cart
  cart.code = exampleProgram(block)
  cart.meta.title = cleanTitle(title ?? block.flags.title ?? 'Manual example')
  cart.meta.author = ''
  cart.meta.desc = 'An example from the Lantern manual.'
  return serializeCart(cart)
}

function cleanTitle(title) {
  return String(title).replace(/\s+/g, ' ').trim().slice(0, 60) || 'Manual example'
}

/**
 * @typedef {object} ExampleResult
 * @property {boolean} ok
 * @property {string[]} problems   what is wrong, in words; empty when ok
 * @property {string[]} traces     the trace log of the run
 * @property {Machine | null} machine  the machine after the run
 * @property {number} ticks        ticks run
 */

/**
 * Build and run an example the way the manual promises it behaves.
 *
 * @param {ExampleBlock} block
 * @param {string} assetsText the text of the example cart
 * @returns {ExampleResult}
 */
export function checkExample(block, assetsText) {
  /** @type {string[]} */
  const problems = []
  const result = { ok: false, problems, traces: /** @type {string[]} */ ([]), machine: /** @type {Machine | null} */ (null), ticks: 0 }

  if (block.lang === 'lantern') {
    const parsed = parseCart('lantern cart v1\n' + block.text + '\n')
    if (!parsed.ok) problems.push(...parsed.errors.map((e) => `cart line ${e.line - 1}: ${e.message}`))
    result.ok = problems.length === 0
    return result
  }

  if (block.lang === 'wick' && typeof block.flags.error === 'string') {
    const compiled = compile(exampleProgram(block))
    if (compiled.ok) problems.push(`it compiles, but the manual says it fails with ${block.flags.error}`)
    else if (!compiled.errors.some((e) => e.code === block.flags.error)) {
      problems.push(`the manual says ${block.flags.error}, the compiler says ${compiled.errors.map((e) => `${e.code} (${e.message})`).join(', ')}`)
    }
    result.ok = problems.length === 0
    return result
  }

  let text
  try {
    text = exampleCartText(block, assetsText)
  } catch (error) {
    problems.push(error instanceof Error ? error.message : String(error))
    return result
  }
  const built = buildCart(text)
  if (!built.ok) {
    problems.push(...built.errors.map((e) => `${e.stage === 'compile' ? `line ${e.line}:${e.col}` : `cart line ${e.cartLine}`} ${e.code} ${e.message}`))
    return result
  }

  const machine = new Machine()
  machine.load(built.rom)
  let input = null
  if (typeof block.flags.keys === 'string') {
    try {
      input = parseInputScript(block.flags.keys)
    } catch (error) {
      problems.push('keys: ' + (error instanceof Error ? error.message : String(error)))
    }
  }
  const ticks = exampleTicks(block)
  for (let tick = 0; tick < ticks && machine.state === 'running'; tick++) {
    const pads = input ? input(tick) : [0, 0]
    machine.tick(pads[0], pads[1])
    result.ticks = tick + 1
  }
  result.machine = machine
  result.traces = machine.traceLog.slice()

  const wantedFault = typeof block.flags.fault === 'string' ? block.flags.fault : null
  if (wantedFault) {
    if (!machine.fault) problems.push(`it runs without a fault, but the manual says it stops with ${wantedFault}`)
    else if (machine.fault.name !== wantedFault) problems.push(`the manual says ${wantedFault}, the machine says ${machine.fault.name}`)
  } else if (machine.fault) {
    problems.push(`fault ${machine.fault.name} at pc ${machine.fault.pc}: ${machine.fault.message}`)
  }

  if (Array.isArray(block.expect)) {
    const got = result.traces.slice(0, block.expect.length)
    if (got.join('\n') !== block.expect.join('\n')) {
      problems.push(`the trace log is not what the manual shows.\n    expected: ${JSON.stringify(block.expect)}\n    actual:   ${JSON.stringify(got)}`)
    }
  }
  result.ok = problems.length === 0
  return result
}

/**
 * How many different colours are on the machine's presented screen. A picture with one
 * colour shows nothing.
 * @param {Machine} machine
 * @returns {number}
 */
export function coloursOnScreen(machine) {
  const seen = new Set()
  const front = machine.front
  for (let i = 0; i < front.length; i++) seen.add(front[i])
  return seen.size
}
