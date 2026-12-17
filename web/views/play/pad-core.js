// The on-screen pad without the screen: which buttons a set of fingers is holding.
// No DOM — positions and rectangles come in as plain numbers, so this is unit-tested
// in Node. web/views/play/pad.js feeds it pointer events.
//
// Each finger belongs to the zone it first touched and stays there until it lifts:
// a thumb that rolls off the edge of the d-pad keeps steering, and a thumb that slides
// from B to A changes button without letting go. Fingers are independent, so holding
// a direction with one and pressing A with another gives both.

import { BTN } from '../../lib/input.js'

export { BTN }

/** Within this fraction of the d-pad's half-size from its centre, nothing is pressed. */
export const DEAD_ZONE = 0.18

/**
 * A direction counts as a diagonal when the smaller of |dx| and |dy| is at least this
 * fraction of the larger: tan 30°, so the four directions get 60° each and the four
 * diagonals 30°.
 */
export const DIAGONAL = 0.5774

/** A finger this many CSS pixels outside a zone still counts as touching it. */
export const SLOP = 12

/**
 * The directions a thumb at (dx, dy) from the centre of the d-pad is pressing.
 * @param {number} dx  to the right of the centre
 * @param {number} dy  below the centre
 * @param {number} half  half the size of the d-pad
 * @returns {number} button bits: LEFT, RIGHT, UP, DOWN or two neighbours
 */
export function dpadBits(dx, dy, half) {
  const ax = Math.abs(dx)
  const ay = Math.abs(dy)
  if (!(half > 0) || Math.max(ax, ay) < half * DEAD_ZONE) return 0
  let bits = 0
  if (ax >= ay * DIAGONAL) bits |= dx < 0 ? BTN.LEFT : BTN.RIGHT
  if (ay >= ax * DIAGONAL) bits |= dy < 0 ? BTN.UP : BTN.DOWN
  return bits
}

/**
 * @typedef {{ left: number, top: number, width: number, height: number }} Rect
 *
 * @typedef {object} PadZones where the parts of the pad are, in viewport coordinates
 * @property {Rect} dpad
 * @property {Rect} a
 * @property {Rect} b
 * @property {Rect} start
 */

function inside(rect, x, y, slop = 0) {
  return x >= rect.left - slop && x < rect.left + rect.width + slop && y >= rect.top - slop && y < rect.top + rect.height + slop
}

function distanceSquared(rect, x, y) {
  const dx = x - (rect.left + rect.width / 2)
  const dy = y - (rect.top + rect.height / 2)
  return dx * dx + dy * dy
}

/**
 * Which zone a new finger lands in.
 * @param {PadZones} zones
 * @param {number} x
 * @param {number} y
 * @returns {'dpad' | 'buttons' | 'start' | null}
 */
export function zoneAt(zones, x, y) {
  // Exact hits first, so that slop never steals a touch from a neighbour.
  if (inside(zones.a, x, y) || inside(zones.b, x, y)) return 'buttons'
  if (inside(zones.start, x, y)) return 'start'
  if (inside(zones.dpad, x, y)) return 'dpad'
  if (inside(zones.a, x, y, SLOP) || inside(zones.b, x, y, SLOP)) return 'buttons'
  if (inside(zones.start, x, y, SLOP)) return 'start'
  if (inside(zones.dpad, x, y, SLOP)) return 'dpad'
  return null
}

/**
 * The buttons a finger of `zone` presses at (x, y).
 * @param {PadZones} zones
 * @param {'dpad' | 'buttons' | 'start'} zone
 * @param {number} x
 * @param {number} y
 * @returns {number} button bits
 */
export function zoneBits(zones, zone, x, y) {
  if (zone === 'dpad') {
    const r = zones.dpad
    return dpadBits(x - (r.left + r.width / 2), y - (r.top + r.height / 2), Math.min(r.width, r.height) / 2)
  }
  if (zone === 'buttons') {
    // Between and around A and B the nearer one counts; far away from both, neither.
    const reach = SLOP * 2
    const nearA = inside(zones.a, x, y, reach)
    const nearB = inside(zones.b, x, y, reach)
    if (nearA && nearB) return distanceSquared(zones.a, x, y) <= distanceSquared(zones.b, x, y) ? BTN.A : BTN.B
    if (nearA) return BTN.A
    if (nearB) return BTN.B
    return 0
  }
  if (zone === 'start') return inside(zones.start, x, y, SLOP * 2) ? BTN.START : 0
  return 0
}

/** The fingers on the pad and the buttons they hold together. */
export class PadState {
  constructor() {
    /** @type {Map<number, { zone: 'dpad' | 'buttons' | 'start', bits: number }>} */
    this._fingers = new Map()
    /** Button bits of all fingers together. */
    this.bits = 0
  }

  /** How many fingers are down. */
  get fingers() {
    return this._fingers.size
  }

  /**
   * A finger touched the pad.
   * @param {number} id  the pointer's id
   * @param {PadZones} zones
   * @param {number} x
   * @param {number} y
   * @returns {'dpad' | 'buttons' | 'start' | null} the zone it took, or null if it missed everything
   */
  down(id, zones, x, y) {
    const zone = zoneAt(zones, x, y)
    if (zone === null) {
      this.up(id)
      return null
    }
    this._fingers.set(id, { zone, bits: zoneBits(zones, zone, x, y) })
    this._merge()
    return zone
  }

  /**
   * A finger moved. Unknown fingers are ignored.
   * @returns {boolean} true if the buttons held changed
   */
  move(id, zones, x, y) {
    const finger = this._fingers.get(id)
    if (!finger) return false
    const bits = zoneBits(zones, finger.zone, x, y)
    if (bits === finger.bits) return false
    finger.bits = bits
    return this._merge()
  }

  /**
   * A finger lifted (or its touch was cancelled).
   * @returns {boolean} true if the buttons held changed
   */
  up(id) {
    if (!this._fingers.delete(id)) return false
    return this._merge()
  }

  /** Every finger gone (the pad was hidden, the page lost the touches). */
  clear() {
    this._fingers.clear()
    return this._merge()
  }

  _merge() {
    let bits = 0
    for (const finger of this._fingers.values()) bits |= finger.bits
    const changed = bits !== this.bits
    this.bits = bits
    return changed
  }
}
