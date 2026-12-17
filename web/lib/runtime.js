// ConsoleRuntime: a Lantern machine with a screen, a loudspeaker, pads and a battery.
// See docs/spec/08-web.md §5.
//
// The pieces that need thought live in small modules that can be tested without a
// browser: the 60 Hz clock (runtime/clock.js), pixels (runtime/video.js), saves
// (runtime/storage.js), the audio queue (audio-out.js) and the pads (input.js). This
// file wires them to a Machine and to the page. Everything the page provides comes in
// through one `host` object, so the whole runtime also runs under Node with fakes.

import { Machine } from '../../src/machine/machine.js'
import { CYCLES_PER_TICK } from '../../src/spec/isa.js'
import { REG } from '../../src/spec/memory.js'
import { parseInputScript } from '../../src/host/input.js'
import { TickClock } from './runtime/clock.js'
import {
  SCREEN_W,
  SCREEN_H,
  PIXELS,
  DEFAULT_PALETTE_BYTES,
  blitFrame,
  frameToRGBA,
  averageColor as meanColor,
} from './runtime/video.js'
import { SAVE_BYTES, sharedStorage, readSave, writeSave } from './runtime/storage.js'
import { AudioOut } from './audio-out.js'
import { InputMapper } from './input.js'

export { renderPoster, renderPosterAsync, PosterRun, DEFAULT_POSTER_TICK } from './runtime/poster.js'
export { frameToRGBA, frameHash, rgbaHash, SCREEN_W, SCREEN_H } from './runtime/video.js'
export { BTN, CONTROLS, buttonNames } from './input.js'

/** A changed save is written at most once per this many ticks (and whenever the console stops). */
const SAVE_INTERVAL_TICKS = 30

/** stepFrame() gives a slow game this many ticks to finish its frame. */
const STEP_FRAME_TICKS = 16

/** At most this many 'trace' events per tick; a runaway loop must not drown the page. */
const TRACES_PER_TICK = 200

/** The fps and peak figures in `stats` are refreshed this often. */
const STATS_WINDOW_MS = 500

/** A dark screen: what the console shows when it is off. */
const BLANK_FRONT = new Uint8Array(PIXELS)

/**
 * @typedef {'off' | 'running' | 'paused' | 'fault' | 'halted'} RuntimeState
 *
 * @typedef {object} RuntimeStats
 * @property {number} cycles CPU cycles the last tick used
 * @property {number} budget cycles a tick may use (500,000)
 * @property {number} presented frames presented since boot
 * @property {number} lagTicks ticks since boot that ended with no frame presented
 *   because the game was still busy (it ran out of budget)
 * @property {number} fps frames presented per second, measured over the last half second
 * @property {number} ticks ticks run since boot
 * @property {number} dropped ticks the host skipped since the console last started or
 *   resumed, because the page could not keep up
 * @property {number} peakCycles the most cycles one tick used in the last half second
 * @property {number} tickMs milliseconds of host time a tick takes (smoothed)
 * @property {number} peakTickMs the slowest tick of the last half second
 *
 * @typedef {object} Host what the runtime needs from the page; tests pass fakes
 * @property {() => number} now milliseconds, monotonic
 * @property {(callback: (time: number) => void) => number} requestFrame
 * @property {(id: number) => void} cancelFrame
 * @property {Document | null} document
 * @property {Window | null} window
 * @property {Navigator | null} navigator
 *
 * @typedef {object} RuntimeOptions
 * @property {HTMLCanvasElement | null} [canvas] where frames are shown; its backing
 *   store is made 192 × 128 (scale it with CSS). Leave out for a console with no screen.
 * @property {EventTarget | null | false} [keyTarget] the element that must have focus
 *   for keys to count. Default: the canvas (which is made focusable). `false`: no keys.
 * @property {AudioOut | false} [audio] `false` for a silent console (posters); or an
 *   AudioOut of your own
 * @property {import('./runtime/storage.js').SafeStorage | false} [storage] `false`:
 *   saves are not kept. Default: the page's localStorage, wrapped
 * @property {number} [seed] random seed (default: the machine's)
 * @property {Partial<Host>} [host]
 */

function browserHost() {
  const g = globalThis
  const perf = g.performance
  return {
    now: () => perf.now(),
    requestFrame:
      typeof g.requestAnimationFrame === 'function'
        ? (callback) => g.requestAnimationFrame(callback)
        : (callback) => setTimeout(() => callback(perf.now()), 16),
    cancelFrame:
      typeof g.cancelAnimationFrame === 'function' ? (id) => g.cancelAnimationFrame(id) : (id) => clearTimeout(id),
    document: g.document ?? null,
    window: g.window ?? null,
    navigator: g.navigator ?? null,
  }
}

/**
 * The console in a page.
 *
 * Events:
 * - `'frame'` — a new frame is on the canvas (at most one per animation frame)
 * - `'state'` — `state` changed; `detail` is `{ state, previous, reason }`, where
 *   `reason` says why the console is paused: `'user'`, `'breakpoint'`, `'hidden'`
 *   (the tab went to the background; it resumes by itself) or `'step'`
 * - `'fault'` — the program faulted; `detail` is `machine.fault`
 * - `'trace'` — the program called trace(); `detail` is the text
 */
export class ConsoleRuntime extends EventTarget {
  /** @param {RuntimeOptions} [opts] */
  constructor(opts = {}) {
    super()
    /** @type {Host} */
    this._host = { ...browserHost(), ...(opts.host ?? {}) }

    /** The machine. The same object for the life of the runtime. */
    this.machine = new Machine({ seed: opts.seed })
    this.machine.onTrace = (text) => this._onTrace(text)

    /** @type {RuntimeState} */
    this._state = 'off'
    /** @type {string | null} */
    this._reason = null
    this._fresh = false // booted and not yet run
    this._framePending = false
    this._frameId = 0

    /** @type {RuntimeStats} Updated in place; read it whenever you like. */
    this.stats = {
      cycles: 0,
      budget: CYCLES_PER_TICK,
      presented: 0,
      lagTicks: 0,
      fps: 0,
      ticks: 0,
      dropped: 0,
      peakCycles: 0,
      tickMs: 0,
      peakTickMs: 0,
    }
    this._clock = new TickClock()
    this._windowStart = -1
    this._windowFrames = 0
    this._windowCycles = 0
    this._windowTickMs = 0

    // Video.
    this._canvas = opts.canvas ?? null
    this._ctx = null
    this._image = null
    this._pixels32 = null
    this._lut = new Uint32Array(16)
    this._front = BLANK_FRONT
    this._palette = DEFAULT_PALETTE_BYTES
    this._average = [0, 0, 0]
    this._averageStale = true
    this._frameEvent = new Event('frame')
    if (this._canvas) this._initVideo(this._canvas)

    // Sound.
    /** The audio output queue, or null for a silent console. @type {AudioOut | null} */
    this.audio = opts.audio === false ? null : (opts.audio ?? new AudioOut())
    this._volume = 1
    this._muted = false

    // Pads.
    /** The input mapper (keyboard, gamepads, touch). */
    this.input = new InputMapper({ gamepadEvents: this._host.window })
    const keyTarget = opts.keyTarget === undefined ? this._canvas : opts.keyTarget
    if (keyTarget) {
      if (keyTarget === this._canvas && typeof keyTarget.hasAttribute === 'function' && !keyTarget.hasAttribute('tabindex')) {
        keyTarget.tabIndex = 0
      }
      this.input.attach(keyTarget)
    }
    this._demo = null
    this._demoCursor = 0

    // Battery.
    // undefined: the page's own storage, looked up only when a cart with a save key is loaded.
    this._storage = opts.storage === false ? null : (opts.storage ?? undefined)
    this._saveKey = null
    this._saveCopy = new Uint8Array(SAVE_BYTES)
    this._saveDirty = false
    this._saveTick = 0

    this._tracesThisTick = 0
    this._destroyed = false

    this._onFrame = (time) => this._frame(time)
    this._onVisibility = () => this._visibilityChanged()
    this._onPageHide = () => this._syncSave()
    this._onGesture = () => {
      if (this._state !== 'off') this._unlockAudio(true)
    }
    const doc = this._host.document
    if (doc && typeof doc.addEventListener === 'function') {
      doc.addEventListener('visibilitychange', this._onVisibility)
      doc.addEventListener('pointerdown', this._onGesture, true)
      doc.addEventListener('keydown', this._onGesture, true)
    }
    const win = this._host.window
    if (win && typeof win.addEventListener === 'function') win.addEventListener('pagehide', this._onPageHide)

    this._show(BLANK_FRONT, DEFAULT_PALETTE_BYTES)
  }

  // ---------------------------------------------------------------------------
  // Power

  /** @returns {RuntimeState} */
  get state() {
    return this._state
  }

  /**
   * Why the console is paused: `'user'`, `'breakpoint'`, `'hidden'` or `'step'`;
   * null when it is not paused.
   * @returns {string | null}
   */
  get pauseReason() {
    return this._reason
  }

  /**
   * Install a ROM and boot it, restoring the cart's SAVE bytes from storage. The
   * console is left switched off; call start().
   *
   * @param {object} rom a ROM object (the `rom` of a successful `buildCart`)
   * @param {{ saveKey?: string | null, demo?: string | null }} [opts] `saveKey`: the
   *   name the cart's battery is kept under (`lantern.save.<saveKey>`); without one
   *   nothing is kept. `demo`: an input script to play (see setDemo).
   * @throws {Error} if the ROM object is malformed; the console then carries on as it was
   */
  load(rom, opts = {}) {
    this._syncSave()
    this.machine.load(rom)
    this._cancelFrame()
    this._saveKey = opts.saveKey === undefined || opts.saveKey === null || opts.saveKey === '' ? null : String(opts.saveKey)
    if (this._saveKey !== null && this._storage === undefined) this._storage = sharedStorage()
    const save = this._storage ? readSave(this._storage, this._saveKey) : new Uint8Array(SAVE_BYTES)
    this.machine.ram.set(save, REG.SAVE)
    this._saveCopy.set(save)
    this._saveDirty = false
    this.setDemo(opts.demo ?? null)
    this._booted()
    this._setState('off', null)
  }

  /**
   * Switch on: boot the loaded ROM from the beginning and run it. Does nothing if it
   * is already running. Call it from a click if you can — that is also what lets the
   * sound start.
   * @returns {boolean} false if no ROM is loaded
   */
  start() {
    if (this.machine.rom === null || this._destroyed) return false
    if (this._state === 'running') return true
    if (!this._fresh) {
      this._syncSave()
      this.machine.reset()
      this._booted()
    }
    this._run()
    return true
  }

  /**
   * Freeze the game where it is.
   * @returns {boolean} false if it was not running
   */
  pause() {
    if (this._state !== 'running') return false
    this._syncSave()
    this._setState('paused', 'user')
    return true
  }

  /**
   * Carry on after a pause or a breakpoint.
   * @returns {boolean} false if it was not paused
   */
  resume() {
    if (this._state !== 'paused' || this._destroyed) return false
    this._continueMachine()
    this._run()
    return true
  }

  /**
   * Reboot the loaded ROM (SAVE bytes are kept). A running console keeps running, a
   * paused one stays paused at the very start, a faulted or halted one runs again.
   * @returns {boolean} false if no ROM is loaded
   */
  reset() {
    if (this.machine.rom === null) return false
    this._syncSave()
    this.machine.reset()
    this._booted()
    if (this._state === 'running') this._clock.reset()
    else if (this._state === 'fault' || this._state === 'halted') this._run()
    return true
  }

  /** Switch off: the screen goes dark. The ROM stays loaded; start() boots it again. */
  stop() {
    this._syncSave()
    this.input.setScriptButtons(0, 0)
    this._show(BLANK_FRONT, DEFAULT_PALETTE_BYTES)
    this._setState('off', null)
  }

  /** Switch off for good and let go of the page: listeners, sound, keys. */
  destroy() {
    if (this._destroyed) return
    this.stop()
    this._destroyed = true
    const doc = this._host.document
    if (doc && typeof doc.removeEventListener === 'function') {
      doc.removeEventListener('visibilitychange', this._onVisibility)
      doc.removeEventListener('pointerdown', this._onGesture, true)
      doc.removeEventListener('keydown', this._onGesture, true)
    }
    const win = this._host.window
    if (win && typeof win.removeEventListener === 'function') win.removeEventListener('pagehide', this._onPageHide)
    this.input.destroy()
    if (this.audio !== null) this.audio.close()
    this.machine.onTrace = null
  }

  // ---------------------------------------------------------------------------
  // Debugging

  /**
   * While paused: run until the next frame is presented (or a breakpoint, a fault, or
   * 16 ticks without a frame — a game stuck in a loop must not hang the page).
   * @returns {boolean} true if a frame was presented
   */
  stepFrame() {
    if (this._state !== 'paused') return false
    this._continueMachine()
    let presented = false
    for (let i = 0; i < STEP_FRAME_TICKS && !presented; i++) {
      presented = this._tick(false)
      if (this.machine.paused || this.machine.state !== 'running') break
    }
    this.stats.peakCycles = this.stats.cycles
    if (presented) this._present()
    if (this._state === 'paused' && !this.machine.paused) this._setState('paused', 'step')
    this._syncSave()
    return presented
  }

  /**
   * While paused: execute exactly one instruction, ignoring breakpoints. A frame that
   * this completes is shown at once.
   * @returns {boolean} false if nothing ran (not paused, or the machine has stopped)
   */
  stepInstruction() {
    if (this._state !== 'paused') return false
    const machine = this.machine
    const front = machine.front
    this._tracesThisTick = 0
    this._fresh = false
    this._continueMachine() // the machine is no longer "stopped at a breakpoint"
    const ran = machine.step()
    if (machine.front !== front) {
      this.stats.presented++
      this._present()
    }
    this._settle()
    if (this._state === 'paused') this._setState('paused', 'step')
    return ran
  }

  // ---------------------------------------------------------------------------
  // Sound

  /** Loudness 0–1. */
  get volume() {
    return this._volume
  }

  set volume(value) {
    const v = Number(value)
    this._volume = v >= 0 ? (v > 1 ? 1 : v) : 0
    if (this.audio !== null) this.audio.volume = this._volume
  }

  get muted() {
    return this._muted
  }

  set muted(value) {
    this._muted = Boolean(value)
    if (this.audio !== null) this.audio.muted = this._muted
  }

  // ---------------------------------------------------------------------------
  // Pads

  /** Pad 1's button bits right now: keyboard, first gamepad, touch and demo, merged. */
  get buttons() {
    return this.input.buttons
  }

  /** Pad 2's button bits right now (the second gamepad). */
  get buttons2() {
    return this.input.buttons2
  }

  /**
   * Buttons held on the on-screen pad.
   * @param {number} bits bit 0 LEFT, 1 RIGHT, 2 UP, 3 DOWN, 4 A, 5 B, 6 START
   */
  setTouchButtons(bits) {
    this.input.setTouchButtons(bits)
  }

  /**
   * Let an input script (docs/spec/07-interfaces.md §8) play the game: its buttons
   * are held in addition to whatever the player presses, tick for tick from boot.
   * @param {string | null} script null or '' to stop
   * @returns {boolean} false if the script has a mistake (it is then ignored)
   */
  setDemo(script) {
    this._demo = null
    this._demoCursor = 0
    this.input.setScriptButtons(0, 0)
    if (typeof script !== 'string' || script.trim() === '') return true
    try {
      const segments = parseInputScript(script).segments
      if (segments.length > 0) this._demo = segments
      return true
    } catch {
      return false
    }
  }

  // ---------------------------------------------------------------------------
  // Screen

  /** The frame now on screen: 192 × 128 colour indices. Do not write to it. */
  get framePixels() {
    return this._front
  }

  /** The palette of the frame now on screen: 48 bytes. Do not write to it. */
  get framePalette() {
    return this._palette
  }

  /**
   * The mean colour of the frame on screen, for the glow.
   * @param {number[]} [out] a 3-element array to fill, to avoid making one per call
   * @returns {number[]} [r, g, b]
   */
  averageColor(out = [0, 0, 0]) {
    if (this._averageStale) {
      meanColor(this._front, this._palette, this._average)
      this._averageStale = false
    }
    out[0] = this._average[0]
    out[1] = this._average[1]
    out[2] = this._average[2]
    return out
  }

  /**
   * A picture of the frame on screen at 1×.
   * @returns {HTMLCanvasElement | null} a new 192 × 128 canvas; null where there is no DOM
   */
  screenshot() {
    const doc = this._host.document
    if (!doc || typeof doc.createElement !== 'function') return null
    const canvas = doc.createElement('canvas')
    canvas.width = SCREEN_W
    canvas.height = SCREEN_H
    const ctx = canvas.getContext('2d')
    if (ctx) {
      const image = ctx.createImageData(SCREEN_W, SCREEN_H)
      frameToRGBA(this._front, this._palette, image.data)
      ctx.putImageData(image, 0, 0)
    }
    return canvas
  }

  // ---------------------------------------------------------------------------
  // The loop

  _run() {
    this._clock.reset()
    this._windowStart = -1
    this._unlockAudio(false)
    this._setState('running', null)
    this._requestFrame()
  }

  _requestFrame() {
    if (this._framePending) return
    this._framePending = true
    this._frameId = this._host.requestFrame(this._onFrame)
  }

  _cancelFrame() {
    if (!this._framePending) return
    this._framePending = false
    this._host.cancelFrame(this._frameId)
  }

  /** One animation frame: zero to four machine ticks, then the screen. */
  _frame(time) {
    this._framePending = false
    if (this._state !== 'running') return
    // Ask for the next frame first: nothing that goes wrong below may stop the console.
    this._requestFrame()

    const stats = this.stats
    const ticks = this._clock.advance(time)
    stats.dropped = this._clock.totalDropped
    let presented = false
    for (let i = 0; i < ticks; i++) {
      if (this._tick(true)) presented = true
      if (this._state !== 'running') break
    }
    if (presented) {
      this._windowFrames++
      this._present()
    }

    if (this._windowStart < 0) {
      this._windowStart = time
      this._windowFrames = 0
    } else if (time - this._windowStart >= STATS_WINDOW_MS) {
      stats.fps = Math.round((this._windowFrames * 1000) / (time - this._windowStart))
      stats.peakCycles = this._windowCycles
      stats.peakTickMs = this._windowTickMs
      this._windowStart = time
      this._windowFrames = 0
      this._windowCycles = 0
      this._windowTickMs = 0
    }
  }

  /**
   * One machine tick with everything around it: pads in, sound out, battery, and
   * whatever the machine did to its own state. Allocates nothing of its own.
   * @param {boolean} withSound false while single-stepping
   * @returns {boolean} true if the machine presented a frame
   */
  _tick(withSound) {
    const machine = this.machine
    const stats = this.stats
    const input = this.input
    const host = this._host
    this._tracesThisTick = 0
    this._fresh = false

    input.poll()
    if (this._demo !== null) this._playDemo(stats.ticks)

    const started = host.now()
    const cyclesBefore = machine.cpu.cycles
    const presented = machine.tick(input.buttons, input.buttons2).presented

    const cycles = machine.cpu.cycles - cyclesBefore
    stats.cycles = cycles
    if (cycles > this._windowCycles) this._windowCycles = cycles
    stats.ticks++
    if (presented) stats.presented++
    else if (machine.state === 'running' && !machine.paused) stats.lagTicks++

    if (withSound && this.audio !== null && !machine.paused) {
      const audio = this.audio
      const samples = audio.begin()
      if (samples !== null) {
        machine.apu.render(samples, audio.sampleRate)
        audio.commit()
      }
    }

    const elapsed = host.now() - started
    stats.tickMs += (elapsed - stats.tickMs) * 0.1
    if (elapsed > this._windowTickMs) this._windowTickMs = elapsed

    if (this._saveKey !== null) this._watchSave()
    if (this._tracesThisTick > TRACES_PER_TICK) {
      this._emitTrace(`(${this._tracesThisTick - TRACES_PER_TICK} more traces this tick are not shown; machine.traceLog has them)`)
    }
    this._settle()
    if (machine.paused && (this._state === 'running' || this._state === 'paused')) {
      this._syncSave()
      this._setState('paused', 'breakpoint')
    }
    return presented
  }

  /** Follow the machine into a fault or a halt. */
  _settle() {
    const machine = this.machine
    if (machine.state === 'fault') {
      if (this._state === 'fault') return
      this._syncSave()
      this._show(machine.front, machine.frontPalette)
      this._setState('fault', null)
      this.dispatchEvent(new CustomEvent('fault', { detail: machine.fault }))
    } else if (machine.state === 'halted') {
      if (this._state === 'halted') return
      this._syncSave()
      this._show(machine.front, machine.frontPalette)
      this._setState('halted', null)
    }
  }

  /**
   * Tell the machine to go on from exactly where it stands without stopping again on
   * a breakpoint at that very instruction. `machine.resume()` does this, but only
   * when the machine itself stopped at a breakpoint; a console paused by the user, or
   * stepped onto a breakpoint, needs the same (see notes/issues/web-runtime.md).
   */
  _continueMachine() {
    this.machine.paused = true
    this.machine.resume()
  }

  _setState(state, reason) {
    if (state === this._state && reason === this._reason) return
    const previous = this._state
    this._state = state
    this._reason = reason
    if (state !== 'running') this._cancelFrame()
    this.dispatchEvent(new CustomEvent('state', { detail: { state, previous, reason } }))
  }

  /** The machine has just booted: fresh statistics and a dark screen. */
  _booted() {
    const stats = this.stats
    stats.cycles = 0
    stats.presented = 0
    stats.lagTicks = 0
    stats.fps = 0
    stats.ticks = 0
    stats.dropped = 0
    stats.peakCycles = 0
    stats.tickMs = 0
    stats.peakTickMs = 0
    this._windowStart = -1
    this._windowCycles = 0
    this._windowTickMs = 0
    this._saveTick = 0
    this._demoCursor = 0
    this._fresh = true
    this.input.setScriptButtons(0, 0)
    this._show(this.machine.front, this.machine.frontPalette)
  }

  _visibilityChanged() {
    const doc = this._host.document
    const hidden = doc.visibilityState === 'hidden' || doc.hidden === true
    if (hidden) {
      if (this._state === 'running') {
        this._syncSave()
        this._setState('paused', 'hidden')
      } else {
        this._syncSave()
      }
    } else if (this._state === 'paused' && this._reason === 'hidden') {
      this.resume()
    }
  }

  // ---------------------------------------------------------------------------
  // Screen, sound, pads, battery, traces

  _initVideo(canvas) {
    if (canvas.width !== SCREEN_W) canvas.width = SCREEN_W
    if (canvas.height !== SCREEN_H) canvas.height = SCREEN_H
    const ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null
    if (!ctx) return
    this._ctx = ctx
    this._image = ctx.createImageData(SCREEN_W, SCREEN_H)
    const data = this._image.data
    this._pixels32 = new Uint32Array(data.buffer, data.byteOffset, PIXELS)
  }

  /** Put a frame on the canvas and remember it as the one on screen. */
  _show(front, palette) {
    this._front = front
    this._palette = palette
    this._averageStale = true
    if (this._pixels32 !== null) {
      blitFrame(front, palette, this._pixels32, this._lut)
      this._ctx.putImageData(this._image, 0, 0)
    }
  }

  /** Show the machine's newest frame and announce it. */
  _present() {
    this._show(this.machine.front, this.machine.frontPalette)
    try {
      this.dispatchEvent(this._frameEvent)
    } catch {
      // A listener stepped the console from inside a 'frame' event: the shared event
      // object is still in flight, so this frame gets one of its own.
      this.dispatchEvent(new Event('frame'))
    }
  }

  _unlockAudio(fromGesture) {
    const audio = this.audio
    if (audio === null || audio.running) return
    if (!fromGesture) {
      // Outside a user gesture the browser would refuse (and complain in the
      // console). The gesture listeners will try again on the next click or key.
      const activation = this._host.navigator ? this._host.navigator.userActivation : null
      if (activation && activation.isActive === false) return
    }
    audio.volume = this._volume
    audio.muted = this._muted
    audio.unlock()
  }

  _playDemo(tick) {
    const segments = this._demo
    let cursor = this._demoCursor
    if (segments[cursor].tick > tick) cursor = 0
    while (cursor + 1 < segments.length && segments[cursor + 1].tick <= tick) cursor++
    this._demoCursor = cursor
    const segment = segments[cursor]
    if (segment.tick > tick) this.input.setScriptButtons(0, 0)
    else this.input.setScriptButtons(segment.pads[0], segment.pads[1])
  }

  /** Per tick: notice changed SAVE bytes; write them out, but not more than twice a second. */
  _watchSave() {
    const ram = this.machine.ram
    const copy = this._saveCopy
    for (let i = 0; i < SAVE_BYTES; i++) {
      const b = ram[REG.SAVE + i]
      if (b !== copy[i]) {
        copy[i] = b
        this._saveDirty = true
      }
    }
    if (this._saveDirty && this.stats.ticks - this._saveTick >= SAVE_INTERVAL_TICKS) this._writeSave()
  }

  /** Whenever the console stops: write the SAVE bytes now if they changed. */
  _syncSave() {
    if (this._saveKey === null || this.machine.rom === null) return
    this._watchSave()
    if (this._saveDirty) this._writeSave()
  }

  _writeSave() {
    this._saveDirty = false
    this._saveTick = this.stats.ticks
    if (this._storage) writeSave(this._storage, this._saveKey, this._saveCopy)
  }

  _onTrace(text) {
    if (++this._tracesThisTick > TRACES_PER_TICK) return
    this._emitTrace(text)
  }

  _emitTrace(text) {
    this.dispatchEvent(new CustomEvent('trace', { detail: text }))
  }
}
