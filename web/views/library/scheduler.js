// Background work for the library, a few milliseconds per animation frame, so that
// building seventeen games and running each to its poster never makes the page miss a
// click or a scroll (docs/spec/08-web.md §6). No DOM: the clock and the frame callback
// are passed in, so tests drive it by hand.
//
// A job is an object with one method:
//
//   step(expired) → 'done' | 'more' | Promise
//
// `step` does a little work and checks `expired()` between pieces. It returns 'more'
// when it ran out of time, 'done' when it has finished, or a promise when it is waiting
// for something (a fetch): the scheduler then stands still until the promise settles
// and calls `step` again. Jobs run one at a time, lowest `priority` number first, then
// in the order they were added.

/** Milliseconds of work per frame: well under a 60 Hz frame, so input stays smooth. */
export const FRAME_BUDGET_MS = 6

/**
 * @typedef {object} Job
 * @property {(expired: () => boolean) => 'done' | 'more' | PromiseLike<any>} step
 *
 * @typedef {object} SchedulerOptions
 * @property {number} [budgetMs] work per frame; default 6
 * @property {() => number} [now] milliseconds, monotonic; default performance.now
 * @property {(callback: () => void) => any} [requestFrame] default requestAnimationFrame
 *   (a 16 ms timer where there is none)
 * @property {(handle: any) => void} [cancelFrame]
 * @property {(id: string, error: unknown) => void} [onError] a job threw or its promise
 *   rejected; the job is dropped. Default: ignore
 */

export class FrameScheduler {
  /** @param {SchedulerOptions} [opts] */
  constructor(opts = {}) {
    const g = globalThis
    this._budget = opts.budgetMs ?? FRAME_BUDGET_MS
    this._now = opts.now ?? (() => g.performance.now())
    this._requestFrame =
      opts.requestFrame ??
      (typeof g.requestAnimationFrame === 'function' ? (callback) => g.requestAnimationFrame(callback) : (callback) => setTimeout(callback, 16))
    this._cancelFrame =
      opts.cancelFrame ?? (typeof g.cancelAnimationFrame === 'function' ? (handle) => g.cancelAnimationFrame(handle) : (handle) => clearTimeout(handle))
    this._onError = opts.onError ?? (() => {})
    /** @type {Map<string, { id: string, job: Job, priority: number, order: number }>} */
    this._jobs = new Map()
    this._order = 0
    /** The job whose promise we are waiting for, if any. */
    this._waiting = null
    this._frame = null
    this._scheduled = false
    this._destroyed = false
    this._onFrame = () => this._run()
  }

  /** Jobs not yet finished. */
  get size() {
    return this._jobs.size
  }

  /** @param {string} id */
  has(id) {
    return this._jobs.has(id)
  }

  /**
   * Queue a job. A job already queued under this id is replaced.
   * @param {string} id
   * @param {Job} job
   * @param {number} [priority] lower runs first; default 0
   */
  add(id, job, priority = 0) {
    if (this._destroyed) return
    if (this._waiting !== null && this._waiting.id === id) this._waiting = null
    this._jobs.set(id, { id, job, priority, order: this._order++ })
    this._schedule()
  }

  /**
   * Forget a job. If it is in the middle of waiting for a promise, the promise's
   * result is ignored.
   * @param {string} id
   * @returns {boolean} true if there was one
   */
  remove(id) {
    const entry = this._jobs.get(id)
    if (!entry) return false
    this._jobs.delete(id)
    if (this._waiting === entry) {
      this._waiting = null
      this._schedule()
    }
    return true
  }

  /**
   * Change how soon a queued job runs.
   * @param {string} id
   * @param {number} priority lower runs first
   */
  setPriority(id, priority) {
    const entry = this._jobs.get(id)
    if (entry) entry.priority = priority
  }

  /** Drop every job and stop asking for frames. */
  destroy() {
    this._destroyed = true
    this._jobs.clear()
    this._waiting = null
    if (this._scheduled) {
      this._scheduled = false
      this._cancelFrame(this._frame)
    }
  }

  _schedule() {
    if (this._scheduled || this._destroyed || this._waiting !== null || this._jobs.size === 0) return
    this._scheduled = true
    this._frame = this._requestFrame(this._onFrame)
  }

  _next() {
    let best = null
    for (const entry of this._jobs.values()) {
      if (best === null || entry.priority < best.priority || (entry.priority === best.priority && entry.order < best.order)) best = entry
    }
    return best
  }

  /** One frame's worth of work. */
  _run() {
    this._scheduled = false
    if (this._destroyed || this._waiting !== null) return
    const deadline = this._now() + this._budget
    const expired = () => this._now() >= deadline
    for (;;) {
      const entry = this._next()
      if (entry === null) return
      let result
      try {
        result = entry.job.step(expired)
      } catch (error) {
        this._fail(entry, error)
        if (expired()) break
        continue
      }
      if (result === 'done') {
        if (this._jobs.get(entry.id) === entry) this._jobs.delete(entry.id)
        if (expired()) break
        continue
      }
      if (result && typeof result.then === 'function') {
        // The step may have removed or replaced its own job; then there is nothing to wait for.
        if (this._jobs.get(entry.id) !== entry) continue
        this._waiting = entry
        const settle = (error, failed) => {
          if (this._waiting !== entry) return
          this._waiting = null
          if (failed) this._fail(entry, error)
          this._schedule()
        }
        result.then(
          () => settle(null, false),
          (error) => settle(error, true)
        )
        return
      }
      break // 'more': out of time for this frame
    }
    this._schedule()
  }

  _fail(entry, error) {
    if (this._jobs.get(entry.id) === entry) this._jobs.delete(entry.id)
    try {
      this._onError(entry.id, error)
    } catch {
      // A broken error handler must not stop the queue.
    }
  }
}
