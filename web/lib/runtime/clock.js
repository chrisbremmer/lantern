// The console's heartbeat: turns the irregular timestamps of requestAnimationFrame
// into a whole number of 1/60 s machine ticks. See docs/spec/08-web.md §5.
// No DOM, no clock of its own: the caller passes the time in.

/** Machine ticks per second. */
export const TICK_HZ = 60

/** Length of one tick in milliseconds. */
export const TICK_MS = 1000 / TICK_HZ

/** After a stall the console catches up by at most this many ticks; the rest are dropped. */
export const MAX_CATCH_UP = 4

/**
 * A fixed-step accumulator.
 *
 * `advance(now)` adds the time since the previous call to a balance of owed time and
 * says how many ticks to run to pay it off. Two details keep a game smooth:
 *
 * - **Hysteresis.** A 60 Hz display calls back every 16.67 ms give or take a
 *   millisecond. A plain `floor(owed / tick)` would then run 0 ticks on one callback
 *   and 2 on the next whenever the balance sits near a tick boundary. Instead, one
 *   tick is run whenever the balance is anywhere between a quarter of a tick and one
 *   and three quarter ticks, so the balance has to drift a long way before a tick is
 *   doubled or skipped, and after that it is far from the edge again. Over time the
 *   console still runs at exactly 60 ticks per second of the caller's clock, whatever
 *   the refresh rate of the display.
 * - **Catch up, then drop.** After a stall at most `maxCatchUp` ticks run at once;
 *   the remaining debt is forgotten (`dropped` says how many ticks that was) so the
 *   game never fast-forwards.
 */
export class TickClock {
  /**
   * @param {{ tickMs?: number, maxCatchUp?: number }} [opts]
   */
  constructor(opts = {}) {
    /** @readonly */
    this.tickMs = opts.tickMs ?? TICK_MS
    /** @readonly */
    this.maxCatchUp = opts.maxCatchUp ?? MAX_CATCH_UP
    /** Ticks dropped by the last advance(). */
    this.dropped = 0
    /** Ticks dropped since the last reset(). */
    this.totalDropped = 0
    this._last = 0
    this._owed = 0
    this._started = false
  }

  /**
   * Forget the past: the next advance() starts a new run and asks for one tick at
   * once. Call it whenever the console starts or resumes, so that the time spent
   * paused is not owed.
   */
  reset() {
    this.dropped = 0
    this.totalDropped = 0
    this._owed = 0
    this._started = false
  }

  /**
   * @param {number} now a monotonic time in milliseconds (the timestamp
   *   requestAnimationFrame passes to its callback)
   * @returns {number} how many ticks to run now, 0 to `maxCatchUp`
   */
  advance(now) {
    this.dropped = 0
    if (!this._started) {
      this._started = true
      this._last = now
      this._owed = 0
      return 1
    }
    const elapsed = now - this._last
    this._last = now
    // A clock that stands still or runs backwards owes nothing.
    if (elapsed > 0) this._owed += elapsed

    const tick = this.tickMs
    const owed = this._owed
    let ticks
    if (owed < tick * 0.25) ticks = 0
    else if (owed <= tick * 1.75) ticks = 1
    else ticks = Math.round(owed / tick)

    if (ticks > this.maxCatchUp) {
      this.dropped = ticks - this.maxCatchUp
      this.totalDropped += this.dropped
      this._owed = 0
      return this.maxCatchUp
    }
    this._owed = owed - ticks * tick
    return ticks
  }
}
