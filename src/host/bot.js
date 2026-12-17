// Recording input scripts from a bot: a function that looks at the running game (its
// globals, by name) and decides which buttons to hold. The result is an ordinary input
// script (docs/spec/07-interfaces.md §8) that replays the same game exactly, so it can
// be a cart's `demo:` line or a playtest script.

import { Machine } from '../machine/machine.js'
import { BUTTON_NAMES, formatButtons } from './input.js'
import { toRom } from './headless.js'
import { resolveWatch, readWatch } from './watch.js'

/**
 * @typedef {object} BotView
 * @property {number} tick the 0-based tick about to run
 * @property {Machine} machine the machine (read it, do not change it)
 * @property {(expr: string) => any} read the current value of a global, e.g. read('player.x')
 *   or read('embers[2]'); fix values come back as numbers (1.5), structs as objects
 */

/**
 * Run a game with a bot choosing the buttons, and return the input script it played.
 *
 * @param {string | object | Uint8Array} source cart text, cart or ROM object, or .rom bytes
 * @param {(view: BotView) => string | number | [number, number]} bot returns the buttons
 *   to hold on this tick: names like 'LEFT+A' ('' or '-' for none), a pad-1 bit mask, or
 *   [pad1, pad2] masks
 * @param {{ ticks?: number, seed?: number, save?: Uint8Array }} [opts]
 * @returns {{ script: string, machine: Machine }} `script` replays the run exactly
 */
export function recordScript(source, bot, opts = {}) {
  const rom = toRom(source)
  const ticks = opts.ticks ?? 600
  const machine = new Machine({ seed: opts.seed, save: opts.save })
  machine.load(rom)
  const cache = new Map()
  const read = (expr) => {
    let w = cache.get(expr)
    if (!w) {
      w = resolveWatch(expr, rom.debug)
      cache.set(expr, w)
    }
    return readWatch(machine.ram, w, rom.debug)
  }
  const tokens = []
  let last = null
  for (let tick = 0; tick < ticks; tick++) {
    const pads = toMasks(bot({ tick, machine, read }))
    const key = pads[0] + ',' + pads[1]
    if (key !== last) {
      tokens.push(`${tick}:${formatButtons(pads[0], pads[1])}`)
      last = key
    }
    machine.tick(pads[0], pads[1])
  }
  return { script: tokens.join(' '), machine }
}

function toMasks(choice) {
  if (Array.isArray(choice)) return [choice[0] & 0x7f, (choice[1] ?? 0) & 0x7f]
  if (typeof choice === 'number') return [choice & 0x7f, 0]
  const text = String(choice ?? '').trim()
  if (text === '' || text === '-') return [0, 0]
  let p0 = 0
  let p1 = 0
  for (const part of text.split('+')) {
    const two = part.startsWith('2.')
    const name = (two ? part.slice(2) : part).toUpperCase()
    const bit = BUTTON_NAMES.indexOf(name)
    if (bit < 0) throw new Error(`recordScript: the bot returned "${text}"; button names are ${BUTTON_NAMES.join(' ')}`)
    if (two) p1 |= 1 << bit
    else p0 |= 1 << bit
  }
  return [p0, p1]
}
