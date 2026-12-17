// Running a library game without a screen: to its poster tick for the card picture,
// then on from there for the hover animation, fed by the game's demo input script
// (docs/spec/08-web.md §6). No DOM: the view turns `machine.front` into pixels.
//
// src/host/input.js is listed as a Node module, but it is pure parsing code that
// imports only the memory map, so it is reused here rather than copied.

import { Machine } from '../../../src/machine/machine.js'
import { parseInputScript } from '../../../src/host/input.js'
import { DEFAULT_POSTER_TICK } from './entry.js'

/**
 * Check a demo input script.
 * @param {string} demo
 * @returns {string | null} what is wrong with it, or null when it is fine (or empty)
 */
export function checkDemo(demo) {
  if (typeof demo !== 'string' || demo.trim() === '') return null
  try {
    parseInputScript(demo)
    return null
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

/**
 * A game being played by its demo script. Deterministic: the same ROM and script
 * give the same frames every time.
 */
export class PosterRun {
  /**
   * @param {object} rom  a ROM object (the `rom` of a built game)
   * @param {{ demo?: string, seed?: number }} [opts]  a demo script that does not parse
   *   is ignored (the game then runs with no buttons held); `demoProblem` says why
   */
  constructor(rom, opts = {}) {
    /** The machine; read `machine.front` and `machine.frontPalette` for the picture. */
    this.machine = new Machine(opts.seed === undefined ? {} : { seed: opts.seed })
    this.machine.load(rom)
    /** Ticks run so far. */
    this.tick = 0
    /** Frames the game has presented so far. */
    this.presented = 0
    /** Tick (0-based) on which the game faulted, or −1. */
    this.faultTick = -1
    /** @type {string | null} why the demo script was ignored, or null */
    this.demoProblem = checkDemo(opts.demo ?? '')
    this.input = this.demoProblem === null && opts.demo ? parseInputScript(opts.demo) : null
  }

  /** The machine's fault, or null. */
  get fault() {
    return this.machine.fault
  }

  /**
   * Run `count` more ticks.
   * @param {number} [count]
   * @returns {this}
   */
  advance(count = 1) {
    const machine = this.machine
    for (let i = 0; i < count; i++) {
      const pads = this.input ? this.input(this.tick) : null
      const result = machine.tick(pads ? pads[0] : 0, pads ? pads[1] : 0)
      if (result && result.presented) this.presented++
      if (this.faultTick < 0 && machine.state === 'fault') this.faultTick = this.tick
      this.tick++
    }
    return this
  }

  /**
   * Run until `tick` ticks have been run in total (nothing happens if already there).
   * @param {number} tick
   * @returns {this}
   */
  runTo(tick) {
    return this.advance(Math.max(0, tick - this.tick))
  }
}

/**
 * Build the picture state for a library card: run `rom` to the entry's poster tick.
 * @param {object} rom
 * @param {{ poster?: number, demo?: string }} [entry]  an index entry, or just the two keys
 * @returns {PosterRun}  already at the poster tick
 */
export function runPoster(rom, entry = {}) {
  return new PosterRun(rom, { demo: entry.demo }).runTo(entry.poster ?? DEFAULT_POSTER_TICK)
}
