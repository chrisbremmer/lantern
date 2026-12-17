// The library bar as code: everything docs/games/brief.md asks of a finished cart that a
// program can check. Used by `lantern verify`, tests/games/library.test.js and
// tests/integration/examples.test.js, so that all three apply the same rules.

import { buildCart } from '../cart/build.js'
import { parseInputScript } from './input.js'
import { runCart } from './headless.js'
import { CYCLES_PER_TICK } from './profile.js'

/** Header keys every library cart has (brief.md, "The cart header"). */
export const REQUIRED_HEADER = Object.freeze(['title', 'author', 'desc', 'genre', 'poster', 'demo'])

/** Warnings that do not mean anything is wrong with the game. */
export const HARMLESS_WARNINGS = Object.freeze(['W_UNUSED'])

/** Default length of the demo run: one minute. */
export const VERIFY_TICKS = 3600

/**
 * @typedef {object} VerifyResult
 * @property {boolean} ok no problems
 * @property {string[]} problems what is wrong, each a sentence for a person
 * @property {string[]} notes things worth knowing that are not failures
 * @property {object[]} warnings the build warnings that matter
 * @property {object} meta the cart header
 * @property {null | { ticks: number, presented: number, presentedShare: number,
 *   fault: null | object, faultTick: number, avgCycles: number, peakCycles: number,
 *   peakTick: number, posterColours: number, posterShare: number,
 *   deterministic: boolean | null }} run
 */

/**
 * Check a cart against the library bar: it builds without warnings that matter, its
 * header has every key with sensible values, a run with its demo script has no fault
 * and presents a frame on at least `minShare` of ticks, the poster frame is not blank,
 * and (with `twice`) a second run gives exactly the same frames.
 *
 * @param {string} text the cart text
 * @param {{ ticks?: number, minShare?: number, twice?: boolean, requireHeader?: boolean }} [opts]
 *   `requireHeader: false` skips the header keys (for example carts) and runs with no
 *   input when there is no demo
 * @returns {VerifyResult}
 */
export function verifyCart(text, opts = {}) {
  const ticks = opts.ticks ?? VERIFY_TICKS
  const minShare = opts.minShare ?? 0.99
  const twice = opts.twice ?? true
  const requireHeader = opts.requireHeader ?? true
  /** @type {string[]} */
  const problems = []
  /** @type {string[]} */
  const notes = []

  const built = buildCart(text)
  const warnings = (built.warnings ?? []).filter((w) => !HARMLESS_WARNINGS.includes(w.code))
  for (const w of warnings) {
    problems.push(`build warning ${w.code} on cart line ${w.cartLine ?? w.line}: ${w.message}`)
  }
  if (!built.ok) {
    for (const e of built.errors) problems.push(`build error ${e.code} on cart line ${e.cartLine ?? e.line}: ${e.message}`)
    return { ok: false, problems, notes, warnings, meta: {}, run: null }
  }
  const meta = built.cart.meta

  // The header.
  if (requireHeader) {
    for (const key of REQUIRED_HEADER) {
      if (!meta[key] || !String(meta[key]).trim()) problems.push(`the header has no "${key}:" line (see docs/games/brief.md, "The cart header")`)
    }
  }
  let poster = null
  if (meta.poster !== undefined) {
    poster = Number(meta.poster)
    if (!/^\d+$/.test(String(meta.poster).trim()) || poster < 1) {
      problems.push(`"poster: ${meta.poster}" must be a tick number of 1 or more: the tick whose frame is the thumbnail`)
      poster = null
    }
  }
  let input = null
  if (meta.demo !== undefined) {
    try {
      input = parseInputScript(meta.demo)
      if (input.lastTick < 600) {
        notes.push(
          `the demo's last input is on tick ${input.lastTick}; the brief asks for a demo that plays ` +
            'for at least ten seconds (600 ticks)'
        )
      }
    } catch (err) {
      problems.push(`"demo:" is not a valid input script: ${err.message}`)
    }
  }

  // The run.
  const length = Math.max(ticks, poster ?? 0)
  const first = playOnce(built.rom, length, input, poster)
  const run = {
    ticks: length,
    presented: first.presented,
    presentedShare: first.presented / Math.max(1, length),
    fault: first.fault,
    faultTick: first.faultTick,
    avgCycles: Math.round(first.cycles / Math.max(1, first.stopTick)),
    peakCycles: first.peak,
    peakTick: first.peakTick,
    posterColours: 0,
    posterShare: 0,
    deterministic: null,
  }
  if (first.fault) {
    problems.push(`the demo run stops with a ${first.fault.name} fault on tick ${first.faultTick}: ${first.fault.message}`)
  } else if (first.state === 'halted') {
    notes.push(`the program halted on tick ${first.stopTick}`)
  }
  if (first.presented < Math.ceil(length * minShare)) {
    const share = Math.round((first.presented / length) * 1000) / 10
    problems.push(
      `a frame was presented on ${first.presented} of ${length} ticks (${share}%); the bar is ` +
        `${minShare * 100}%. Find the slow ticks with "lantern profile"`
    )
  }
  if (first.peak > CYCLES_PER_TICK * 0.8) {
    const share = Math.round((first.peak / CYCLES_PER_TICK) * 100)
    notes.push(
      first.peakTick === 0
        ? `the busiest tick (0, which runs init) uses ${share}% of the cycle budget; a long init only delays the first frame, so this is harmless`
        : `the busiest tick (${first.peakTick}) uses ${share}% of the cycle budget`
    )
  }
  if (first.posterFrame) {
    const { colours, share } = frameVariety(first.posterFrame)
    run.posterColours = colours
    run.posterShare = share
    if (colours < 2 || share < 0.01) {
      problems.push(
        `the poster frame (tick ${poster}) is blank: ${colours} colour${colours === 1 ? '' : 's'}, ` +
          `${Math.round(share * 1000) / 10}% of pixels differ from the background; pick a tick of real gameplay`
      )
    }
  }

  if (twice) {
    const second = playOnce(built.rom, length, input, poster)
    run.deterministic = second.hash === first.hash && second.presented === first.presented
    if (!run.deterministic) {
      problems.push(
        'two runs with the same input gave different frames: something depends on state outside the ' +
          'machine (see "Deterministic" in docs/games/brief.md)'
      )
    }
  }

  return { ok: problems.length === 0, problems, notes, warnings, meta, run }
}

/**
 * One run, hashing every presented frame and the final RAM.
 * @returns {{ presented: number, fault: object | null, faultTick: number, state: string,
 *   stopTick: number, cycles: number, peak: number, peakTick: number,
 *   posterFrame: Uint8Array | null, hash: number }}
 */
function playOnce(rom, ticks, input, poster) {
  let hash = 2166136261
  let last = 0
  let peak = 0
  let peakTick = 0
  let stopTick = ticks
  const result = runCart(rom, {
    ticks,
    input: input ?? undefined,
    shots: poster ? [poster] : [],
    onTick(machine, tick) {
      const used = machine.cpu.cycles - last
      last = machine.cpu.cycles
      if (used > peak) {
        peak = used
        peakTick = tick
      }
      if (machine.state !== 'running' && stopTick === ticks) stopTick = tick + 1
      hash = mix(hash, machine.front)
    },
  })
  hash = mix(hash, result.machine.ram)
  return {
    presented: result.presentedFrames,
    fault: result.fault,
    faultTick: result.faultTick,
    state: result.machine.state,
    stopTick,
    cycles: result.machine.cpu.cycles,
    peak,
    peakTick,
    posterFrame: poster ? result.shots.get(poster)?.front ?? null : null,
    hash,
  }
}

function mix(h, bytes) {
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 16777619)
  return h >>> 0
}

/** How many colours a frame uses and the share of pixels not in its most common colour. */
export function frameVariety(front) {
  const counts = new Uint32Array(16)
  for (let i = 0; i < front.length; i++) counts[front[i] & 15]++
  let colours = 0
  let most = 0
  for (const c of counts) {
    if (c > 0) colours++
    if (c > most) most = c
  }
  return { colours, share: (front.length - most) / front.length }
}

/**
 * The result as text, for `lantern verify`.
 * @param {string} file
 * @param {VerifyResult} r
 */
export function formatVerify(file, r) {
  const lines = []
  const run = r.run
  if (run) {
    const pct = (n) => `${Math.round((n / CYCLES_PER_TICK) * 1000) / 10}%`
    lines.push(
      `${file}: ${run.ticks} ticks with the demo — ${run.presented} frames presented ` +
        `(${Math.round(run.presentedShare * 1000) / 10}%), cycles average ${pct(run.avgCycles)}, ` +
        `peak ${pct(run.peakCycles)} on tick ${run.peakTick}` +
        (run.posterColours ? `; poster has ${run.posterColours} colours` : '') +
        (run.deterministic === true ? '; two runs identical' : '')
    )
  }
  for (const n of r.notes) lines.push(`  note: ${n}`)
  for (const p of r.problems) lines.push(`  problem: ${p}`)
  lines.push(r.ok ? `${file}: meets the library bar` : `${file}: ${r.problems.length} problem${r.problems.length === 1 ? '' : 's'}`)
  return lines.join('\n') + '\n'
}
