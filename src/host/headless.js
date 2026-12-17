// The headless runner: build a cart, run it for a number of ticks with scripted input
// and collect screenshots, traces and any fault. See docs/spec/07-interfaces.md §8.

import { Machine } from '../machine/machine.js'
import { buildCart } from '../cart/build.js'
import { decodeRom } from '../cart/rom.js'
import { SCREEN_W, SCREEN_H, DEFAULT_PALETTE } from '../spec/memory.js'
import { parseInputScript } from './input.js'

/** Ticks per second. */
export const TICK_HZ = 60

/**
 * Thrown by `runCart` and `toRom` when the cart does not build. `errors` holds the
 * diagnostics exactly as `buildCart` returned them.
 */
export class CartBuildError extends Error {
  /** @param {object[]} errors */
  constructor(errors) {
    const lines = errors.map((e) => {
      const where = e.line ? `${e.section ? e.section + ' ' : ''}line ${e.line}${e.col ? ':' + e.col : ''}: ` : ''
      return `  ${where}${e.code ? e.code + ' ' : ''}${e.message}`
    })
    super(`the cart does not build:\n${lines.join('\n')}`)
    this.name = 'CartBuildError'
    this.errors = errors
  }
}

/**
 * Turn anything that describes a game into a ROM object the machine can load.
 *
 * @param {string | object | Uint8Array} source cart text, a cart object (06-cart.md §2),
 *   a ROM object (06-cart.md §3) or the bytes of a `.rom` file
 * @returns {object} ROM object
 * @throws {CartBuildError} when a cart has errors
 */
export function toRom(source) {
  if (source instanceof Uint8Array) return decodeRom(source)
  if (typeof source === 'string' || (source && typeof source === 'object' && typeof source.code === 'string')) {
    const built = buildCart(source)
    if (!built.ok) throw new CartBuildError(built.errors)
    return built.rom
  }
  if (source && typeof source === 'object' && source.code instanceof Uint8Array) return source
  throw new TypeError(
    'runCart: the source must be cart text, a cart object (code is a string), a ROM object ' +
      '(code is a Uint8Array) or the bytes of a .rom file'
  )
}

/**
 * @typedef {object} RunOptions
 * @property {number} [ticks] how many 1/60 s ticks to run (default 60)
 * @property {string | ((tick: number) => [number, number])} [input] an input script
 *   (see input.js) or a function from 0-based tick number to the two pads' button masks
 * @property {number} [seed] random seed (default: the machine's)
 * @property {Uint8Array} [save] 64 bytes of save memory to start with
 * @property {Iterable<number>} [shots] tick counts at which to keep the screen. Shot `n`
 *   is the frame on screen after `n` ticks have run, so 0 is the blank screen at boot
 *   and `ticks` is the last frame of the run.
 * @property {(machine: Machine, tick: number) => void} [onTick] called after every tick
 *   with the 0-based number of the tick that just ran
 * @property {number} [sampleRate] if given, the sound chip's output is recorded at this
 *   rate and returned as `audio`
 */

/**
 * @typedef {object} RunResult
 * @property {Machine} machine the machine after the last tick
 * @property {object} rom the ROM that ran
 * @property {number} ticks ticks run
 * @property {number} presentedFrames ticks on which a frame was presented
 * @property {Map<number, { front: Uint8Array, palette: Uint8Array }>} shots
 * @property {null | { code: number, name: string, pc: number, message: string }} fault
 * @property {number} faultTick 0-based tick on which the fault happened, −1 if none
 * @property {string[]} traces the trace log
 * @property {Float32Array | null} audio recorded samples (mono), when `sampleRate` was given
 */

/**
 * Build (if needed) and run a game without a screen.
 *
 * @param {string | object | Uint8Array} source cart text, cart object, ROM object or `.rom` bytes
 * @param {RunOptions} [opts]
 * @returns {RunResult}
 * @throws {CartBuildError} when the cart has errors; Error for a bad input script
 */
export function runCart(source, opts = {}) {
  opts = opts ?? {}
  const rom = toRom(source)
  const ticks = opts.ticks ?? 60
  if (!Number.isInteger(ticks) || ticks < 0) {
    throw new RangeError(`runCart: ticks must be a whole number ≥ 0 (got ${ticks})`)
  }
  const input =
    typeof opts.input === 'string' ? parseInputScript(opts.input) : typeof opts.input === 'function' ? opts.input : null
  if (opts.input != null && !input) {
    throw new TypeError('runCart: input must be an input script (a string) or a function (tick) => [buttons0, buttons1]')
  }

  const machine = new Machine({ seed: opts.seed, save: opts.save })
  machine.load(rom)

  const wanted = new Set(opts.shots ?? [])
  /** @type {Map<number, { front: Uint8Array, palette: Uint8Array }>} */
  const shots = new Map()
  const capture = (n) => {
    shots.set(n, { front: Uint8Array.from(machine.front), palette: Uint8Array.from(machine.frontPalette) })
  }

  const sampleRate = opts.sampleRate
  let audio = null
  if (sampleRate !== undefined) {
    if (!Number.isInteger(sampleRate) || sampleRate < 1) {
      throw new RangeError(`runCart: sampleRate must be a whole number ≥ 1 (got ${sampleRate})`)
    }
    audio = new Float32Array(Math.floor((ticks * sampleRate) / TICK_HZ))
  }

  let presentedFrames = 0
  let faultTick = -1
  if (wanted.has(0)) capture(0)
  for (let tick = 0; tick < ticks; tick++) {
    const pads = input ? input(tick) : null
    const result = machine.tick(pads ? pads[0] | 0 : 0, pads ? pads[1] | 0 : 0)
    if (result && result.presented) presentedFrames++
    if (faultTick < 0 && machine.state === 'fault') faultTick = tick
    if (audio) {
      // One tick's worth of samples; the boundaries are rounded so that no sample is lost
      // when the rate is not a multiple of 60.
      const from = Math.floor((tick * sampleRate) / TICK_HZ)
      const to = Math.floor(((tick + 1) * sampleRate) / TICK_HZ)
      if (to > from) machine.apu.render(audio.subarray(from, to), sampleRate)
    }
    if (wanted.has(tick + 1)) capture(tick + 1)
    if (opts.onTick) opts.onTick(machine, tick)
  }

  return {
    machine,
    rom,
    ticks,
    presentedFrames,
    shots,
    fault: machine.fault,
    faultTick,
    traces: machine.traceLog.slice(),
    audio,
  }
}

const DEFAULT_PALETTE_BYTES = Uint8Array.from(DEFAULT_PALETTE.flat())

/**
 * Turn a presented frame into RGBA pixels (alpha is always 255).
 *
 * @param {Uint8Array} front 192 × 128 colour indices, row by row
 * @param {Uint8Array} [palette] 48 bytes, 16 × (R, G, B); default: the Lantern-16 palette
 * @returns {Uint8Array} 192 × 128 × 4 bytes
 */
export function toRGBA(front, palette = DEFAULT_PALETTE_BYTES) {
  const count = SCREEN_W * SCREEN_H
  if (!front || front.length !== count) {
    throw new RangeError(`toRGBA: front must hold ${count} colour indices (got ${front ? front.length : front})`)
  }
  if (!palette || palette.length < 48) {
    throw new RangeError(`toRGBA: palette must hold 48 bytes (got ${palette ? palette.length : palette})`)
  }
  const rgba = new Uint8Array(count * 4)
  for (let i = 0, o = 0; i < count; i++, o += 4) {
    const c = (front[i] & 15) * 3
    rgba[o] = palette[c]
    rgba[o + 1] = palette[c + 1]
    rgba[o + 2] = palette[c + 2]
    rgba[o + 3] = 255
  }
  return rgba
}
