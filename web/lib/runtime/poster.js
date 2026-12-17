// Poster frames: run a ROM with no screen, no sound and no clock, as fast as the
// machine goes, to a given tick with an optional input script, and hand back what is
// on its screen. The library draws these on its cards (docs/spec/08-web.md §6).
// No DOM. The result is the same in a page, a worker and Node, and the same as
// `lantern run --shot <tick>` produces.

import { Machine } from '../../../src/machine/machine.js'
// Lives under src/host but is isomorphic (its only import is the memory map);
// tests/unit/web/runtime/imports.test.js keeps it that way.
import { parseInputScript } from '../../../src/host/input.js'

/** The tick a poster is taken at when the library index does not say. */
export const DEFAULT_POSTER_TICK = 120

/**
 * @typedef {object} PosterOptions
 * @property {number} [tick] how many ticks to run before taking the frame (default 120)
 * @property {string | null} [demo] an input script (docs/spec/07-interfaces.md §8),
 *   for example `"0:- 30:RIGHT 90:RIGHT+A"`
 * @property {number} [seed] random seed (default: the machine's)
 *
 * @typedef {object} Poster
 * @property {Uint8Array} pixels 192 × 128 colour indices: the frame on screen
 * @property {Uint8Array} palette 48 bytes: the palette that frame was presented with
 * @property {number} tick ticks that ran (fewer than asked if the game stopped)
 * @property {null | { code: number, name: string, pc: number, message: string }} fault
 * @property {string | null} demoError why the demo script was ignored, if it was
 */

/**
 * A headless game in progress. `advance(n)` runs it further; `pixels` and `palette`
 * always describe the frame now on its screen. Use it to animate a card: advance one
 * tick per animation frame and redraw.
 */
export class PosterRun {
  /**
   * @param {object} rom a ROM object (the `rom` of a successful `buildCart`)
   * @param {{ demo?: string | null, seed?: number }} [opts]
   * @throws {Error} if the ROM object is malformed (as `Machine.load`)
   */
  constructor(rom, opts = {}) {
    /** The machine itself, for anyone who wants more than pixels. */
    this.machine = new Machine({ seed: opts.seed })
    this.machine.load(rom)
    /** Ticks run so far. */
    this.tick = 0
    /** Why the demo script was ignored (a message for a person), or null. */
    this.demoError = null
    this._input = null
    if (typeof opts.demo === 'string' && opts.demo.trim() !== '') {
      try {
        this._input = parseInputScript(opts.demo)
      } catch (err) {
        // A poster with nobody at the controls beats no poster.
        this.demoError = err instanceof Error ? err.message : String(err)
      }
    }
  }

  /** False once the game has halted or faulted: more ticks would change nothing. */
  get alive() {
    return this.machine.state === 'running'
  }

  /** The frame on screen: 192 × 128 colour indices. A new array after each present. */
  get pixels() {
    return this.machine.front
  }

  /** The palette of the frame on screen: 48 bytes. */
  get palette() {
    return this.machine.frontPalette
  }

  /** The machine's fault, or null. */
  get fault() {
    return this.machine.fault
  }

  /**
   * Run up to `ticks` more ticks; stops early if the game halts or faults.
   * @param {number} [ticks]
   * @returns {number} ticks actually run
   */
  advance(ticks = 1) {
    const machine = this.machine
    const input = this._input
    let ran = 0
    while (ran < ticks && machine.state === 'running') {
      if (input !== null) {
        const pads = input(this.tick)
        machine.tick(pads[0], pads[1])
      } else {
        machine.tick(0, 0)
      }
      this.tick++
      ran++
    }
    return ran
  }

  /** @returns {Poster} a snapshot of where the run stands */
  poster() {
    return {
      pixels: this.machine.front,
      palette: this.machine.frontPalette,
      tick: this.tick,
      fault: this.machine.fault,
      demoError: this.demoError,
    }
  }
}

function targetTick(opts) {
  const tick = opts.tick ?? DEFAULT_POSTER_TICK
  if (!Number.isInteger(tick) || tick < 0) {
    throw new RangeError(`renderPoster: tick must be a whole number, 0 or more (got ${tick})`)
  }
  return tick
}

/**
 * Run a ROM headless to `tick` and return the frame on its screen.
 *
 * This blocks for as long as the game takes: a light game runs a few hundred ticks in
 * a few milliseconds, one that uses its whole cycle budget takes a millisecond or two
 * per tick. Use `renderPosterAsync` to keep the page responsive.
 *
 * @param {object} rom a ROM object (the `rom` of a successful `buildCart`)
 * @param {PosterOptions} [opts]
 * @returns {Poster}
 * @throws {Error} if the ROM object is malformed
 */
export function renderPoster(rom, opts = {}) {
  const tick = targetTick(opts)
  const run = new PosterRun(rom, opts)
  run.advance(tick)
  return run.poster()
}

/**
 * Like `renderPoster`, but in slices: it runs ticks for about `sliceMs` milliseconds,
 * lets the page breathe, and goes on. Abort with `signal` when the card scrolls away.
 *
 * @param {object} rom
 * @param {PosterOptions & { sliceMs?: number, signal?: AbortSignal,
 *   now?: () => number, pause?: () => Promise<void> }} [opts]
 *   `now` and `pause` are the clock and the breather (defaults: `performance.now` and
 *   a zero-delay timeout); tests pass their own.
 * @returns {Promise<Poster>} rejects with the signal's reason if aborted
 */
export async function renderPosterAsync(rom, opts = {}) {
  const tick = targetTick(opts)
  const sliceMs = opts.sliceMs ?? 6
  const now = opts.now ?? defaultNow
  const pause = opts.pause ?? defaultPause
  const signal = opts.signal ?? null
  const run = new PosterRun(rom, opts)
  while (run.tick < tick && run.alive) {
    if (signal !== null && signal.aborted) throw abortReason(signal)
    const deadline = now() + sliceMs
    do {
      if (run.advance(1) === 0) break
    } while (run.tick < tick && now() < deadline)
    if (run.tick < tick && run.alive) await pause()
  }
  if (signal !== null && signal.aborted) throw abortReason(signal)
  return run.poster()
}

function abortReason(signal) {
  if (signal.reason !== undefined) return signal.reason
  const err = new Error('renderPosterAsync: aborted')
  err.name = 'AbortError'
  return err
}

function defaultNow() {
  return globalThis.performance.now()
}

function defaultPause() {
  return new Promise((resolve) => setTimeout(resolve, 0))
}
