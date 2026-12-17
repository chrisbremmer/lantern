// The console's loudspeaker: a queue that plays the sound chip's output one tick's
// worth of samples at a time. See docs/spec/08-web.md §5.
//
// Each machine tick the runtime asks for a buffer (`begin`), lets the Apu render into
// it and hands it back (`commit`). The chunk is scheduled on an AudioBufferSourceNode
// to start exactly where the previous one ends — no worklets. The queue keeps about
// 80 ms of sound ahead of the playhead; if it runs dry (the tab stalled) it starts
// again 80 ms ahead, and if it grows too long (the game ran ahead of the sound card)
// a chunk is left out.
//
// A context that has only just been started says it is running a few ticks before its
// clock moves. Chunks rendered in that time are held back and scheduled the moment
// the clock starts, so the first notes are neither lost nor a permanent delay.
//
// The AudioContext only comes to life in `unlock()`, which must be called from a user
// gesture, and anything the browser refuses is swallowed: the console just stays
// silent. The only Web Audio objects touched are the ones the context hands out, so
// the scheduling is unit-tested with a fake context.

/** Machine ticks per second. */
const TICK_HZ = 60

/** Seconds of sound kept queued ahead of the playhead. */
export const DEFAULT_LEAD = 0.08

/** Longest the queue may grow before chunks are left out. */
export const DEFAULT_MAX_LEAD = 0.25

/** A chunk must start at least this far in the future to be scheduled as it stands. */
const MIN_AHEAD = 0.005

/** A buffer is reused only when its sound finished at least this long ago. */
const REUSE_MARGIN = 0.1

/** Chunks kept while a new context's clock has not started moving (4 ticks < 80 ms). */
const HELD_MAX = 4

let sharedContext = null

/**
 * The page's one AudioContext, created on first use. Browsers allow only a handful,
 * and the library, the player and the studio preview may all want sound.
 * @returns {AudioContext}
 */
function createSharedContext() {
  if (sharedContext !== null && sharedContext.state !== 'closed') return sharedContext
  const Ctor = globalThis.AudioContext ?? globalThis.webkitAudioContext
  if (typeof Ctor !== 'function') throw new Error('this browser has no Web Audio')
  sharedContext = new Ctor({ latencyHint: 'interactive' })
  return sharedContext
}

/**
 * A first-in first-out pool of AudioBuffers of one length. Buffers are handed out
 * again once the sound scheduled on them has certainly finished, so steady playback
 * creates no buffers at all.
 */
class BufferPool {
  /** @param {number} frames length of every buffer in sample frames */
  constructor(frames) {
    this.frames = frames
    /** @type {(AudioBuffer | null)[]} */
    this._buffers = new Array(64).fill(null)
    this._ends = new Float64Array(64)
    this._head = 0
    this._count = 0
  }

  /**
   * @param {BaseAudioContext} ctx
   * @param {number} now the context's current time
   * @returns {AudioBuffer}
   */
  take(ctx, now) {
    if (this._count > 0 && this._ends[this._head] + REUSE_MARGIN < now) {
      const buffer = this._buffers[this._head]
      this._buffers[this._head] = null
      this._head = (this._head + 1) % this._buffers.length
      this._count--
      return buffer
    }
    return ctx.createBuffer(1, this.frames, ctx.sampleRate)
  }

  /**
   * @param {AudioBuffer} buffer
   * @param {number} end context time at which its sound will be over
   */
  give(buffer, end) {
    const size = this._buffers.length
    if (this._count === size) return // more than a second queued: let it go
    const slot = (this._head + this._count) % size
    this._buffers[slot] = buffer
    this._ends[slot] = end
    this._count++
  }
}

/**
 * @typedef {object} AudioOutOptions
 * @property {() => AudioContext} [createContext] default: the page's shared context
 * @property {number} [lead] seconds of sound to keep queued (default 0.08)
 * @property {number} [maxLead] queue length beyond which chunks are left out (default 0.25)
 */

/** Plays the sound chip's samples through Web Audio. Nothing here ever throws. */
export class AudioOut {
  /** @param {AudioOutOptions} [opts] */
  constructor(opts = {}) {
    this._createContext = opts.createContext ?? createSharedContext
    this._lead = opts.lead ?? DEFAULT_LEAD
    this._maxLead = Math.max(opts.maxLead ?? DEFAULT_MAX_LEAD, this._lead * 2)
    /** @type {AudioContext | null} */
    this._ctx = null
    /** @type {GainNode | null} */
    this._gain = null
    this._volume = 1
    this._muted = false
    this._failed = false

    // The queue: chunk n starts at _base + _queued / sampleRate.
    this._base = 0
    this._queued = 0
    this._synced = false

    // Until the context's clock is seen to move past _mark, chunks wait in _held.
    this._moving = false
    this._mark = 0
    /** @type {AudioBuffer[]} */
    this._held = []

    // sampleRate / 60 is not a whole number at every rate (22,050 Hz, a Bluetooth
    // headset's 16,000 Hz…): chunks then alternate between two lengths.
    this._rate = 0
    this._whole = 0
    this._remainder = 0
    this._carry = 0
    /** @type {BufferPool | null} */
    this._poolShort = null
    /** @type {BufferPool | null} */
    this._poolLong = null
    /** @type {Float32Array | null} */
    this._scratchShort = null
    /** @type {Float32Array | null} */
    this._scratchLong = null
    /** @type {Float32Array | null} */
    this._pending = null

    /**
     * Counters, for the curious and for tests. `chunks` scheduled; `resyncs` — times
     * the queue had run dry and started afresh (the first chunk counts); `skipped` —
     * chunks left out because the queue was too long; `lead` — seconds queued ahead
     * when the last chunk was scheduled.
     */
    this.stats = { chunks: 0, resyncs: 0, skipped: 0, lead: 0 }
  }

  /**
   * Bring the sound to life. Call from a click, key press or touch: browsers refuse
   * anything else. Safe to call again and again.
   * @returns {boolean} false if the browser has no sound for us (it is not an error)
   */
  unlock() {
    try {
      if (this._ctx === null || this._ctx.state === 'closed') {
        const ctx = this._createContext()
        const gain = ctx.createGain()
        gain.gain.value = this._muted ? 0 : this._volume
        gain.connect(ctx.destination)
        this._ctx = ctx
        this._gain = gain
        this._setRate(ctx.sampleRate)
        this._awaitClock()
      }
      this._failed = false
      if (this._ctx.state !== 'running' && typeof this._ctx.resume === 'function') {
        this._awaitClock()
        const resumed = this._ctx.resume()
        if (resumed && typeof resumed.catch === 'function') resumed.catch(() => {})
      }
      return true
    } catch {
      this._failed = true
      return false
    }
  }

  /**
   * 'none' before unlock(), 'failed' if the browser refused, otherwise the context's
   * state: 'suspended', 'running', 'closed' (or 'interrupted' on some phones).
   * @returns {string}
   */
  get state() {
    if (this._failed) return 'failed'
    if (this._ctx === null) return 'none'
    return this._ctx.state
  }

  /** True while samples handed over would be heard by the sound card. */
  get running() {
    return !this._failed && this._ctx !== null && this._ctx.state === 'running'
  }

  /** The context's sample rate; 0 before unlock(). */
  get sampleRate() {
    return this._rate
  }

  /** The AudioContext, once there is one (for meters and tests). @returns {AudioContext | null} */
  get context() {
    return this._ctx
  }

  /** The node every chunk plays into; connect an AnalyserNode here to watch. @returns {GainNode | null} */
  get output() {
    return this._gain
  }

  /** Loudness 0–1. */
  get volume() {
    return this._volume
  }

  set volume(value) {
    const v = Number(value)
    this._volume = v >= 0 ? (v > 1 ? 1 : v) : 0
    this._applyGain()
  }

  get muted() {
    return this._muted
  }

  set muted(value) {
    this._muted = Boolean(value)
    this._applyGain()
  }

  /**
   * The buffer for the next tick's samples, or null when nothing should be rendered
   * this tick: no running context, muted, or the queue is long enough already.
   * Fill it completely, then call commit().
   * @returns {Float32Array | null}
   */
  begin() {
    this._pending = null
    if (!this.running) {
      if (this._ctx !== null && this._moving) this._awaitClock()
      return null
    }
    if (this._muted) return null
    try {
      const ctx = this._ctx
      if (ctx.sampleRate !== this._rate) this._setRate(ctx.sampleRate)
      const now = ctx.currentTime
      const next = this._base + this._queued / this._rate
      if (this._synced && next - now > this._maxLead) {
        this.stats.skipped++
        return null
      }
      this._carry += this._remainder
      let long = false
      if (this._carry >= TICK_HZ) {
        this._carry -= TICK_HZ
        long = true
      }
      this._pending = long ? this._scratchLong : this._scratchShort
      return this._pending
    } catch {
      this._failed = true
      return null
    }
  }

  /** Schedule the buffer begin() returned to play right after the previous one. */
  commit() {
    const samples = this._pending
    this._pending = null
    if (samples === null || !this.running) return
    try {
      const ctx = this._ctx
      const now = ctx.currentTime
      const pool = samples.length === this._whole ? this._poolShort : this._poolLong
      const buffer = pool.take(ctx, now)
      buffer.copyToChannel(samples, 0)

      if (!this._moving) {
        const held = this._held
        if (now === this._mark) {
          // The clock has not started: keep the newest few chunks for when it does.
          if (held.length === HELD_MAX) held.shift()
          held.push(buffer)
          return
        }
        this._moving = true
        // Start the queue so that, with the held chunks in front, this chunk lands
        // the usual lead ahead of the playhead.
        let heldFrames = 0
        for (let i = 0; i < held.length; i++) heldFrames += held[i].length
        this._base = Math.max(now + MIN_AHEAD, now + this._lead - heldFrames / this._rate)
        this._queued = 0
        this._synced = true
        this.stats.resyncs++
        for (let i = 0; i < held.length; i++) this._play(held[i], now)
        held.length = 0
      } else if (!this._synced || this._base + this._queued / this._rate < now + MIN_AHEAD) {
        // First chunk, or the queue ran dry while the page was stalled: start again
        // a little in the future rather than play late and on top of itself.
        this._base = now + this._lead
        this._queued = 0
        this._synced = true
        this.stats.resyncs++
      }
      this._play(buffer, now)
    } catch {
      this._failed = true
    }
  }

  /** Put one filled buffer at the end of the queue. */
  _play(buffer, now) {
    const ctx = this._ctx
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.connect(this._gain)
    source.start(this._base + this._queued / this._rate)
    this._queued += buffer.length
    const end = this._base + this._queued / this._rate
    const pool = buffer.length === this._whole ? this._poolShort : this._poolLong
    pool.give(buffer, end)
    this.stats.chunks++
    this.stats.lead = end - now
  }

  /** Wait for the context's clock to move before scheduling anything on it. */
  _awaitClock() {
    this._moving = false
    this._synced = false
    this._held.length = 0
    try {
      this._mark = this._ctx.currentTime
    } catch {
      this._mark = 0
    }
  }

  /** Stop playing through this output. The shared context itself stays for others. */
  close() {
    try {
      if (this._gain !== null) this._gain.disconnect()
    } catch {
      // Already gone.
    }
    this._gain = null
    this._ctx = null
    this._pending = null
    this._synced = false
    this._moving = false
    this._held.length = 0
  }

  _setRate(rate) {
    this._rate = rate
    this._whole = Math.floor(rate / TICK_HZ)
    this._remainder = rate - this._whole * TICK_HZ
    this._carry = 0
    this._poolShort = new BufferPool(this._whole)
    this._poolLong = new BufferPool(this._whole + 1)
    this._scratchShort = new Float32Array(this._whole)
    this._scratchLong = new Float32Array(this._whole + 1)
    this._synced = false
    this._held.length = 0
  }

  _applyGain() {
    try {
      if (this._gain !== null) this._gain.gain.value = this._muted ? 0 : this._volume
    } catch {
      // A closed context: nothing to turn down.
    }
  }
}
