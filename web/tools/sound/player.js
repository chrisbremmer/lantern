// Playback for the sound tool: a private sound chip over a copy of the cart's audio
// bytes, played through the same output queue the console uses (web/lib/audio-out.js).
//
// Two chips run side by side and are mixed:
//   * the main chip plays a pattern (in channel 0's sfx slot, optionally looping) or a
//     song (the music slots), and its status mirror says which rows are playing;
//   * the audition chip plays single notes for the keyboard and for note entry, so a
//     note can be tried while a song plays. Its RAM holds the cart's instruments and
//     four scratch patterns, one per channel.
//
// The sequencer runs at 60 ticks a second from requestAnimationFrame (a fixed-step
// accumulator, at most 4 ticks of catch-up, as the console does). What is audible lags
// the sequencer by the output queue's lead, so `audible()` returns the position as it
// was that many ticks ago: the row cursor follows the sound, not the sequencer.
//
// Nothing here touches the DOM; `requestFrame`, `cancelFrame` and `now` can be replaced,
// and with `audioOut: null` it is silent and is driven by calling tick() (the tests do).

import { Apu } from '../../../src/machine/apu.js'
import { AUDIO, MEM, REG } from '../../../src/spec/memory.js'

const TICK_MS = 1000 / 60
const MAX_CATCH_UP = 4
/** Ticks of silence after which the loop stops by itself. */
const IDLE_TICKS = 20
/** Snapshots kept for the audible delay (more than any output lead). */
const HISTORY = 64
/** Sample rate used to render when there is no sound card (for the level meter). */
const FALLBACK_RATE = 44100
/** The longest a single auditioned note can be held, in ticks (a pattern speed byte). */
export const MAX_HOLD = 255

/**
 * @typedef {object} ChannelPosition
 * @property {number} pattern  pattern playing on the channel (sfx if busy, else music), 255 = none
 * @property {number} row      row of that pattern most recently applied
 * @property {boolean} active  the voice is sounding
 *
 * @typedef {object} Position
 * @property {'pattern' | 'song' | null} mode
 * @property {number} song      playing song, or 255
 * @property {number} orderRow  current order row while a song plays
 * @property {ChannelPosition[]} channels
 * @property {number} tick      ticks since playback started
 */

/**
 * @typedef {object} PlayerOptions
 * @property {{ begin(): Float32Array | null, commit(): void, unlock(): boolean, running: boolean,
 *   sampleRate: number, state: string, stats: { lead: number }, close(): void,
 *   muted: boolean, volume: number } | null} [audioOut]
 * @property {(fn: (t: number) => void) => any} [requestFrame]
 * @property {(id: any) => void} [cancelFrame]
 * @property {() => number} [now]  ms
 * @property {(player: SoundPlayer) => void} [onFrame]  after each animation frame that ticked
 * @property {(player: SoundPlayer) => void} [onStop]   when the loop stops by itself or by stop()
 */

export class SoundPlayer {
  /** @param {PlayerOptions} [opts] */
  constructor(opts = {}) {
    this.audioOut = opts.audioOut ?? null
    this._requestFrame = opts.requestFrame ?? ((fn) => globalThis.requestAnimationFrame(fn))
    this._cancelFrame = opts.cancelFrame ?? ((id) => globalThis.cancelAnimationFrame(id))
    this._now = opts.now ?? (() => globalThis.performance.now())
    this.onFrame = opts.onFrame ?? null
    this.onStop = opts.onStop ?? null

    this.ram = new Uint8Array(0x10000)
    this.apu = new Apu(this.ram)
    this.auditionRam = new Uint8Array(0x10000)
    this.audition = new Apu(this.auditionRam)

    /** @type {'pattern' | 'song' | null} */
    this.mode = null
    this.pattern = AUDIO.NONE
    this.loop = false
    this.ticks = 0
    /** Peak of the most recent tick's samples, 0–1. */
    this.peak = 0
    /** Largest peak since playback started (tests and the meter's memory). */
    this.maxPeak = 0

    this._frame = null
    this._last = 0
    this._acc = 0
    this._idle = 0
    this._scratch = new Float32Array(Math.floor(FALLBACK_RATE / 60))
    this._mix = new Float32Array(0)
    /** @type {Position[]} */
    this._history = []
    this._nextChannel = 0
    this._held = new Int32Array(AUDIO.CHANNELS) // audition note per channel, 0 = none
  }

  /**
   * Take a fresh copy of the cart's sound bytes. Safe while playing: the sequencer reads
   * the new bytes from its next tick on, so edits are heard at once.
   * @param {Uint8Array} audio  cart.audio (3584 bytes)
   */
  load(audio) {
    this.ram.set(audio, MEM.AUDIO)
    // The audition chip needs only the instruments; its patterns are scratch.
    this.auditionRam.set(audio.subarray(0, AUDIO.INSTRUMENT_COUNT * AUDIO.INSTRUMENT_SIZE), AUDIO.INSTRUMENTS)
  }

  /**
   * Bring the sound card to life. Call from a click or key press: browsers refuse it
   * otherwise. Returns false when there is no sound (playback still runs, silently).
   */
  unlock() {
    if (!this.audioOut) return false
    try {
      return this.audioOut.unlock() && this.audioOut.state !== 'failed'
    } catch {
      return false
    }
  }

  /** 'none' | 'running' | 'suspended' | 'failed' | … (the output's state); 'none' without an output. */
  get soundState() {
    return this.audioOut ? this.audioOut.state : 'none'
  }

  /** True while anything is playing or still ringing out. */
  get busy() {
    if (this.mode !== null) return true
    for (let ch = 0; ch < AUDIO.CHANNELS; ch++) {
      if (this.apu.voices[ch].active || this.audition.voices[ch].active) return true
      if (this.auditionRam[REG.APU_STATUS + ch * 8 + 7] & 2) return true
    }
    return false
  }

  /** True while the animation loop is running. */
  get running() {
    return this._frame !== null
  }

  /**
   * Play one pattern on channel 0 from row 0.
   * @param {number} pattern 0–47
   * @param {{ loop?: boolean }} [opts]
   * @returns {boolean} false for an empty pattern
   */
  playPattern(pattern, { loop = false } = {}) {
    this._resetMain()
    if (this.apu.play(pattern, 0) < 0) return false
    this.mode = 'pattern'
    this.pattern = pattern
    this.loop = loop
    this._start()
    return true
  }

  /**
   * Play a song from its start row.
   * @param {number} song 0–7
   * @returns {boolean} false when the song's start row has no pattern
   */
  playSong(song) {
    this._resetMain()
    this.apu.music(song)
    if (this.apu.song === AUDIO.NONE) return false
    this.mode = 'song'
    this.pattern = AUDIO.NONE
    this._start()
    return true
  }

  /** Stop the pattern or song (notes ring out through their release). */
  stopPlayback() {
    if (this.mode === 'song') this.apu.music(-1)
    else if (this.mode === 'pattern') this.apu.silence(0)
    this.mode = null
    this.pattern = AUDIO.NONE
  }

  /**
   * Sound a note on the audition chip. It is released after `ticks` ticks, or by
   * noteOff(channel) — whichever is first.
   * @param {number} note 1–96
   * @param {number} instrument 0–15
   * @param {number} [volume] 0–15, default 15
   * @param {{ ticks?: number }} [opts]
   * @returns {number} the audition channel, for noteOff
   */
  noteOn(note, instrument, volume = 15, { ticks = MAX_HOLD } = {}) {
    let ch = -1
    for (let i = 0; i < AUDIO.CHANNELS; i++) {
      const c = (this._nextChannel + i) % AUDIO.CHANNELS
      if (this._held[c] === 0 && !this.audition.voices[c].active) {
        ch = c
        break
      }
    }
    if (ch < 0) ch = this._nextChannel
    this._nextChannel = (ch + 1) % AUDIO.CHANNELS
    const at = AUDIO.PATTERNS + ch * AUDIO.PATTERN_SIZE
    this.auditionRam[at] = Math.max(1, Math.min(MAX_HOLD, Math.round(ticks)))
    this.auditionRam[at + 1] = 1
    this.auditionRam[at + 2] = note
    this.auditionRam[at + 3] = ((instrument & 15) << 4) | (volume & 15)
    this.audition.play(ch, ch)
    this._held[ch] = note
    this._start()
    return ch
  }

  /** Release an auditioned note. @param {number} ch the channel noteOn returned */
  noteOff(ch) {
    if (!(ch >= 0 && ch < AUDIO.CHANNELS)) return
    this._held[ch] = 0
    this.audition.silence(ch)
  }

  /** Release every auditioned note. */
  allNotesOff() {
    for (let ch = 0; ch < AUDIO.CHANNELS; ch++) this.noteOff(ch)
  }

  /** Stop everything at once: no release tails, the loop ends. */
  stop() {
    const was = this._frame !== null || this.mode !== null
    this.apu.reset()
    this.audition.reset()
    this._held.fill(0)
    this.mode = null
    this.pattern = AUDIO.NONE
    this.peak = 0
    this._history.length = 0
    this._halt()
    if (was) this.onStop?.(this)
  }

  /** Stop and let go of the sound card (the shared context stays for others). */
  destroy() {
    this.stop()
    this.onFrame = null
    this.onStop = null
    try {
      this.audioOut?.close()
    } catch {
      // Nothing to let go of.
    }
  }

  /**
   * One 60 Hz step: both sequencers, then one tick of sound into the output queue.
   * Called by the animation loop; tests call it directly.
   */
  tick() {
    const apu = this.apu
    apu.tick()
    this.audition.tick()
    this.ticks++

    if (this.mode === 'pattern' && (this.ram[REG.APU_STATUS + 7] & 2) === 0) {
      // The pattern has played all its rows.
      if (this.loop && apu.play(this.pattern, 0) >= 0) {
        // It starts again from row 0 on the next tick.
      } else {
        this.mode = null
      }
    } else if (this.mode === 'song' && apu.song === AUDIO.NONE) {
      this.mode = null
    }

    this._render()
    this._remember()
    this._idle = this.busy ? 0 : this._idle + 1
  }

  /**
   * Where playback is in what can be heard now: the sequencer position from as many
   * ticks ago as the output queue is ahead of the loudspeaker.
   * @returns {Position}
   */
  audible() {
    const h = this._history
    if (h.length === 0) return this._snapshot()
    const back = Math.min(h.length - 1, this.delayTicks)
    return h[h.length - 1 - back]
  }

  /** How many ticks the sound card lags the sequencer. */
  get delayTicks() {
    const out = this.audioOut
    if (!out || !out.running || out.muted) return 0
    return Math.max(0, Math.round(out.stats.lead * 60) - 1)
  }

  // ── internals ──────────────────────────────────────────────────────────────

  _resetMain() {
    this.apu.reset()
    this.mode = null
    this.ticks = 0
    this.maxPeak = 0
    this._history.length = 0
  }

  _start() {
    this._idle = 0
    if (this._frame !== null) return
    this._last = this._now()
    this._acc = 0
    this._frame = this._requestFrame((t) => this._loop(t))
  }

  _halt() {
    if (this._frame !== null) {
      try {
        this._cancelFrame(this._frame)
      } catch {
        // Already gone.
      }
    }
    this._frame = null
  }

  _loop() {
    this._frame = null
    const now = this._now()
    this._acc += now - this._last
    this._last = now
    let ran = 0
    while (this._acc >= TICK_MS && ran < MAX_CATCH_UP) {
      this.tick()
      this._acc -= TICK_MS
      ran++
    }
    if (this._acc >= TICK_MS) this._acc = 0 // too far behind: drop the rest
    if (ran > 0) this.onFrame?.(this)
    if (this._idle >= IDLE_TICKS && this.mode === null) {
      this.peak = 0
      this.onFrame?.(this)
      this.onStop?.(this)
      return
    }
    this._frame = this._requestFrame((t) => this._loop(t))
  }

  _render() {
    const out = this.audioOut
    let buffer = null
    let rate = FALLBACK_RATE
    if (out) {
      try {
        buffer = out.begin()
        if (buffer) rate = out.sampleRate
      } catch {
        buffer = null
      }
    }
    const target = buffer ?? this._scratch
    if (this._mix.length !== target.length) this._mix = new Float32Array(target.length)
    this.apu.render(target, rate)
    this.audition.render(this._mix, rate)
    let peak = 0
    for (let i = 0; i < target.length; i++) {
      let s = target[i] + this._mix[i]
      if (s > 1) s = 1
      else if (s < -1) s = -1
      target[i] = s
      const a = s < 0 ? -s : s
      if (a > peak) peak = a
    }
    this.peak = peak
    if (peak > this.maxPeak) this.maxPeak = peak
    if (buffer) {
      try {
        out.commit()
      } catch {
        // The output keeps its own failure state.
      }
    }
  }

  /** @returns {Position} */
  _snapshot() {
    const ram = this.ram
    const channels = []
    for (let ch = 0; ch < AUDIO.CHANNELS; ch++) {
      const at = REG.APU_STATUS + ch * 8
      channels.push({ pattern: ram[at + 4], row: ram[at + 5], active: (ram[at + 7] & 1) === 1 })
    }
    // On a pattern's last tick its slot is already empty (03-audio.md §3: the note-off
    // arrives on that tick), so the mirror names no pattern; the last row is still
    // sounding, so keep showing it rather than blinking the cursor out once a pass.
    const prev = this._history[this._history.length - 1]
    if (this.mode === 'pattern' && channels[0].pattern === AUDIO.NONE && prev && prev.channels[0].pattern !== AUDIO.NONE) {
      channels[0] = { ...prev.channels[0], active: channels[0].active }
    }
    return { mode: this.mode, song: ram[REG.MUSIC_SONG], orderRow: ram[REG.MUSIC_ROW], channels, tick: this.ticks }
  }

  _remember() {
    const h = this._history
    if (h.length >= HISTORY) h.shift()
    h.push(this._snapshot())
  }
}
