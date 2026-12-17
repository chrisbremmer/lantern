// Lantern sound chip — docs/spec/03-audio.md.
//
// Two halves, kept strictly apart:
//   * the sequencer (tick, play, music, silence): integer state, deterministic,
//     mirrored into RAM every tick;
//   * the synthesiser (render): turns the voices into samples for the host. It only
//     reads the voices and keeps its own oscillator state, so nothing the sequencer
//     does ever depends on whether, or how often, render() is called.
//
// Isomorphic: no node:* imports, no host globals.

import { AUDIO, REG } from '../spec/memory.js'

const NONE = AUDIO.NONE
const CHANNELS = AUDIO.CHANNELS
const FIRST_NOTE = 1
const LAST_NOTE = 96
const C1_HZ = 32.7032
const TICK_HZ = 60

const WAVE_PULSE_12 = 0
const WAVE_PULSE_25 = 1
const WAVE_SQUARE = 2
const WAVE_TRIANGLE = 3
const WAVE_SAW = 4
const WAVE_NOISE = 5

/** Each voice's share of the mix (03-audio.md §5). */
const VOICE_GAIN = 0.25
const LFSR_SEED = 0x7fff
/** Upper bound on noise clocks per output sample, so render() cost stays bounded. */
const MAX_NOISE_STEPS = 32

/** sin(2π k / 64), the vibrato shape (03-audio.md §2). */
const VIBRATO_SIN = new Float64Array(64)
for (let k = 0; k < 64; k++) VIBRATO_SIN[k] = Math.sin((2 * Math.PI * k) / 64)

/**
 * @typedef {object} Voice  The note a channel is sounding (03-audio.md §2).
 * @property {boolean} active
 * @property {number} note         1–96
 * @property {number} instrument   0–15
 * @property {number} volume       0–15
 * @property {number} age          ticks since the trigger
 * @property {boolean} released
 * @property {number} relAge       ticks since the note-off
 * @property {number} relStart     envelope value at the note-off
 * @property {number} sweepOffset  accumulated sweep, in 1/16 semitone
 * @property {number} env          envelope 0–255 computed by the last tick
 * @property {number} level        0–255 computed by the last tick (0 when inactive)
 * @property {number} freq         exact frequency in Hz computed by the last tick (0 when inactive)
 * @property {number} wave         wave byte of the instrument, as read by the last tick
 */

/** @returns {Voice} */
function makeVoice() {
  return {
    active: false,
    note: 0,
    instrument: 0,
    volume: 0,
    age: 0,
    released: false,
    relAge: 0,
    relStart: 0,
    sweepOffset: 0,
    env: 0,
    level: 0,
    freq: 0,
    wave: 0,
  }
}

function makeSlot() {
  return { pattern: NONE, row: 0, tick: 0, lastRow: 0 }
}

function makeOscillator() {
  return { wave: WAVE_SQUARE, phase: 0, inc: 0, freq: 0, gain: 0, lfsr: LFSR_SEED, serial: -1 }
}

/** True for an integer in lo…hi; syscall arguments that are anything else are out of range. */
function inRange(value, lo, hi) {
  return Number.isInteger(value) && value >= lo && value <= hi
}

function loadSlot(slot, pattern) {
  slot.pattern = pattern
  slot.row = 0
  slot.tick = 0
  slot.lastRow = 0
}

export class Apu {
  /** @param {Uint8Array} ram  the machine's 64 KB of RAM; sound data and registers live in it */
  constructor(ram) {
    this.ram = ram
    /** @type {Voice[]} one per channel; the same four objects for the life of the chip */
    this.voices = []
    this._music = []
    this._sfx = []
    this._osc = []
    /** How many notes each channel has triggered; lets render() tell a new note from a held one. */
    this._serial = new Int32Array(CHANNELS)
    for (let ch = 0; ch < CHANNELS; ch++) {
      this.voices.push(makeVoice())
      this._music.push(makeSlot())
      this._sfx.push(makeSlot())
      this._osc.push(makeOscillator())
    }
    /** Playing song 0–7, or 0xFF. */
    this.song = NONE
    /** Current order row of the playing song. */
    this.orderRow = 0
    this._rowTicksLeft = 0
    this.reset()
  }

  /** Power-on state: silent, no music, every slot empty. Rewrites the status mirror. */
  reset() {
    for (let ch = 0; ch < CHANNELS; ch++) {
      Object.assign(this.voices[ch], makeVoice())
      loadSlot(this._music[ch], NONE)
      loadSlot(this._sfx[ch], NONE)
      Object.assign(this._osc[ch], makeOscillator())
      this._serial[ch] = 0
    }
    this.song = NONE
    this.orderRow = 0
    this._rowTicksLeft = 0
    this.ram[REG.MUSIC_ROW] = 0
    this._writeMirror()
  }

  // ───────────────────────────── syscalls ─────────────────────────────

  /**
   * Start a pattern as a sound effect (03-audio.md §4).
   * @param {number} pattern  0–47; anything else, or an empty pattern, does nothing
   * @param {number} [channel]  0–3, or -1 to pick the first free of 3, 2, 1, 0 (3 if none)
   * @returns {number} the channel used, or -1 if nothing was started
   */
  play(pattern, channel = -1) {
    if (!inRange(pattern, 0, AUDIO.PATTERN_COUNT - 1)) return -1
    if (!inRange(channel, -1, CHANNELS - 1)) return -1
    if (this._patternLength(pattern) === 0) return -1
    if (channel === -1) {
      channel = CHANNELS - 1
      for (let ch = CHANNELS - 1; ch >= 0; ch--) {
        if (this._sfx[ch].pattern === NONE) {
          channel = ch
          break
        }
      }
    }
    loadSlot(this._sfx[channel], pattern)
    return channel
  }

  /**
   * Start a song at its start row, or stop the music (03-audio.md §4). The first events
   * are applied by the next tick(). If a song was playing, the patterns its music slots
   * still hold are cut: their voices get a note-off (§3, "Cut patterns").
   * @param {number} [song]  0–7; anything else stops the music
   */
  music(song = -1) {
    if (!inRange(song, 0, AUDIO.SONG_COUNT - 1)) {
      this._stopSong()
    } else {
      this.song = song
      this._enterOrderRow(this.ram[AUDIO.SONGS + song * AUDIO.SONG_SIZE])
    }
    this._writeMusicRegisters()
  }

  /**
   * Empty the sfx slot of a channel and send its voice a note-off (03-audio.md §4).
   * @param {number} [channel]  0–3, or -1 for all four; anything else does nothing
   */
  silence(channel = -1) {
    if (!inRange(channel, -1, CHANNELS - 1)) return
    const first = channel === -1 ? 0 : channel
    const last = channel === -1 ? CHANNELS - 1 : channel
    for (let ch = first; ch <= last; ch++) {
      loadSlot(this._sfx[ch], NONE)
      this._noteOff(this.voices[ch])
    }
  }

  // ───────────────────────────── sequencer ─────────────────────────────

  /** One 60 Hz sequencer step: music, then sfx, then voices and the status mirror. */
  tick() {
    const voices = this.voices
    const music = this._music
    const sfx = this._sfx

    // 1. Music. Events first, then every position advances, then the order row.
    if (this.song !== NONE) {
      for (let ch = 0; ch < CHANNELS; ch++) {
        if (music[ch].pattern !== NONE) this._rowEvent(music[ch], ch, sfx[ch].pattern === NONE)
      }
      for (let ch = 0; ch < CHANNELS; ch++) {
        const slot = music[ch]
        if (slot.pattern !== NONE && this._advance(slot)) {
          loadSlot(slot, NONE)
          if (sfx[ch].pattern === NONE) this._noteOff(voices[ch])
        }
      }
      this._rowTicksLeft -= 1
      if (this._rowTicksLeft <= 0) this._nextOrderRow()
    }

    // 2. Sfx.
    for (let ch = 0; ch < CHANNELS; ch++) {
      const slot = sfx[ch]
      if (slot.pattern === NONE) continue
      this._rowEvent(slot, ch, true)
      if (this._advance(slot)) {
        loadSlot(slot, NONE)
        this._noteOff(voices[ch])
      }
    }

    // 3. Voices, from the current age; then they age.
    for (let ch = 0; ch < CHANNELS; ch++) {
      const v = voices[ch]
      if (v.active) this._stepVoice(v)
    }
    this._writeMirror()
  }

  /** Rows a pattern really has: its length byte, at most 32; 0 = empty. */
  _patternLength(pattern) {
    const length = this.ram[AUDIO.PATTERNS + pattern * AUDIO.PATTERN_SIZE + 1]
    return length > AUDIO.PATTERN_ROWS ? AUDIO.PATTERN_ROWS : length
  }

  /** Ticks per row of a pattern; a speed byte of 0 counts as 1. */
  _patternSpeed(pattern) {
    return this.ram[AUDIO.PATTERNS + pattern * AUDIO.PATTERN_SIZE] || 1
  }

  /** On the first tick of a row, note the row and (if `audible`) apply its event. */
  _rowEvent(slot, ch, audible) {
    if (slot.tick !== 0) return
    slot.lastRow = slot.row
    if (!audible) return
    const at = AUDIO.PATTERNS + slot.pattern * AUDIO.PATTERN_SIZE + 2 + slot.row * 2
    const note = this.ram[at]
    if (note >= FIRST_NOTE && note <= LAST_NOTE) {
      const byte = this.ram[at + 1]
      this._trigger(ch, note, byte >> 4, byte & 15)
    } else if (note === AUDIO.NOTE_OFF) {
      this._noteOff(this.voices[ch])
    }
  }

  /** Advance a slot by one tick. Returns true when the pattern has played all its rows. */
  _advance(slot) {
    slot.tick += 1
    if (slot.tick >= this._patternSpeed(slot.pattern)) {
      slot.tick = 0
      slot.row += 1
    }
    return slot.row >= this._patternLength(slot.pattern)
  }

  _trigger(ch, note, instrument, volume) {
    const v = this.voices[ch]
    v.active = true
    v.note = note
    v.instrument = instrument
    v.volume = volume
    v.age = 0
    v.released = false
    v.relAge = 0
    v.relStart = 0
    v.sweepOffset = 0
    this._serial[ch] = (this._serial[ch] + 1) | 0
  }

  _noteOff(v) {
    if (!v.active || v.released) return
    v.relStart = this._heldEnvelope(v)
    v.released = true
    v.relAge = 0
  }

  /** Envelope 0–255 of a voice that has not been released, from its current age. */
  _heldEnvelope(v) {
    const at = AUDIO.INSTRUMENTS + v.instrument * AUDIO.INSTRUMENT_SIZE
    const attack = this.ram[at + 1]
    const decay = this.ram[at + 2]
    const sustain = Math.min(this.ram[at + 3], 15) * 17
    const age = v.age
    if (age < attack) return Math.floor((255 * age) / attack)
    if (age < attack + decay) return 255 - Math.floor(((255 - sustain) * (age - attack)) / decay)
    return sustain
  }

  /** Step 3 for one active voice: envelope, level and frequency, then ageing. */
  _stepVoice(v) {
    const ram = this.ram
    const at = AUDIO.INSTRUMENTS + v.instrument * AUDIO.INSTRUMENT_SIZE
    let env
    if (v.released) {
      const release = ram[at + 4]
      if (v.relAge >= release) {
        v.active = false
        v.env = 0
        v.level = 0
        v.freq = 0
        return
      }
      env = Math.floor((v.relStart * (release - v.relAge)) / release)
    } else {
      env = this._heldEnvelope(v)
    }
    const vibrato = ram[at + 5]
    const vibspeed = ram[at + 6]
    const sweep = (ram[at + 7] << 24) >> 24
    // "+ 0" turns the -0 that Math.round gives for tiny negative products into 0.
    const vib = Math.round(vibrato * VIBRATO_SIN[(v.age * vibspeed) % 64]) + 0
    const pitch = (v.note - 1) * 16 + v.sweepOffset + vib
    v.env = env
    v.level = Math.floor((v.volume * env) / 15)
    v.freq = C1_HZ * Math.pow(2, pitch / 192)
    v.wave = ram[at]

    v.age += 1
    v.sweepOffset += sweep
    if (v.released) v.relAge += 1
  }

  /**
   * Load every channel's music slot from an order row (rows past the end of the order
   * list hold nothing). A slot that still holds a pattern is cut first: its voice gets
   * a note-off unless sfx is overriding the channel (03-audio.md §3, "Cut patterns").
   * A slot whose pattern already played all its rows is empty and gets nothing more.
   * With no pattern on any channel the song stops.
   */
  _enterOrderRow(row) {
    this.orderRow = row
    let duration = 0
    for (let ch = 0; ch < CHANNELS; ch++) {
      const slot = this._music[ch]
      if (slot.pattern !== NONE && this._sfx[ch].pattern === NONE) this._noteOff(this.voices[ch])
      const entry = row < AUDIO.ORDER_ROWS ? this.ram[AUDIO.ORDER + row * 4 + ch] : NONE
      if (entry < AUDIO.PATTERN_COUNT && this._patternLength(entry) > 0) {
        loadSlot(slot, entry)
        if (duration === 0) duration = this._patternSpeed(entry) * this._patternLength(entry)
      } else {
        loadSlot(slot, NONE)
      }
    }
    if (duration === 0) this._stopSong()
    else this._rowTicksLeft = duration
  }

  /** The row duration has elapsed: loop or stop at the song's end row, else move on. */
  _nextOrderRow() {
    const at = AUDIO.SONGS + this.song * AUDIO.SONG_SIZE
    const end = this.ram[at + 1]
    const loop = this.ram[at + 2]
    if (this.orderRow !== end) this._enterOrderRow(this.orderRow + 1)
    else if (loop === NONE) this._stopSong()
    else this._enterOrderRow(loop)
  }

  /** Empty all music slots and release every voice that sfx is not overriding. */
  _stopSong() {
    this.song = NONE
    this._rowTicksLeft = 0
    for (let ch = 0; ch < CHANNELS; ch++) {
      loadSlot(this._music[ch], NONE)
      if (this._sfx[ch].pattern === NONE) this._noteOff(this.voices[ch])
    }
  }

  /** MUSIC_SONG always; MUSIC_ROW only while a song plays (it keeps its last value after). */
  _writeMusicRegisters() {
    this.ram[REG.MUSIC_SONG] = this.song
    if (this.song !== NONE) this.ram[REG.MUSIC_ROW] = this.orderRow
  }

  /** Status mirror of every channel (03-audio.md §3), plus MUSIC_SONG and MUSIC_ROW. */
  _writeMirror() {
    const ram = this.ram
    for (let ch = 0; ch < CHANNELS; ch++) {
      const v = this.voices[ch]
      const sfxBusy = this._sfx[ch].pattern !== NONE
      const slot = sfxBusy ? this._sfx[ch] : this._music[ch]
      // 03-audio.md §3: "A frequency above 65,535 Hz is mirrored as 65,535." (A long
      // upward sweep gets there.) Wrapping instead would put the last bits of the
      // host's pow() into RAM; below 65535.5 Hz every reachable pitch is at least
      // 2.6e-8 (relative) away from a rounding boundary, so rounding is host-independent.
      const hz = v.active ? Math.min(Math.round(v.freq), 0xffff) : 0
      const at = REG.APU_STATUS + ch * 8
      ram[at] = ram[AUDIO.INSTRUMENTS + v.instrument * AUDIO.INSTRUMENT_SIZE]
      ram[at + 1] = v.active ? v.level : 0
      ram[at + 2] = hz & 0xff
      ram[at + 3] = hz >> 8
      ram[at + 4] = slot.pattern
      ram[at + 5] = slot.pattern !== NONE ? slot.lastRow : 0
      ram[at + 6] = v.instrument
      ram[at + 7] = (v.active ? 1 : 0) | (sfxBusy ? 2 : 0)
    }
    this._writeMusicRegisters()
  }

  // ───────────────────────────── synthesiser ─────────────────────────────

  /**
   * Fill `out` with the next `out.length` mono samples in −1…1 (03-audio.md §5). The
   * host calls this once per tick with sampleRate / 60 samples. Oscillator phase
   * carries over between calls; each voice's level (and, within one note, its pitch)
   * glides from where the previous call left it over at most one tick's worth of
   * samples, so note boundaries do not click.
   * @param {Float32Array} out
   * @param {number} sampleRate  samples per second, e.g. 44100
   */
  render(out, sampleRate) {
    const n = out.length
    for (let i = 0; i < n; i++) out[i] = 0
    // A rate that is not a positive finite number gives silence. (An infinite rate
    // would turn the phase step into NaN and leave the oscillator stuck.)
    if (n === 0 || !(sampleRate > 0) || sampleRate === Infinity) return
    const ramp = Math.min(n, Math.max(1, Math.round(sampleRate / TICK_HZ)))

    for (let ch = 0; ch < CHANNELS; ch++) {
      const v = this.voices[ch]
      const o = this._osc[ch]
      const target = v.active ? (v.level / 255) * VOICE_GAIN : 0
      let from = o.gain
      if (from === 0 && target === 0) continue

      // A voice that is silent this tick just lets the old sound fade at its old pitch.
      let freq = o.freq
      if (target > 0) {
        const wave = v.wave > WAVE_NOISE ? WAVE_SQUARE : v.wave
        if (from > 0 && wave !== o.wave) {
          // A different waveform: fade the old one out underneath the new one.
          mixVoice(out, n, ramp, o, o.freq, o.freq, from, 0, sampleRate)
          from = 0
        }
        if (from === 0) {
          o.wave = wave
          o.phase = 0
          o.inc = 0
          o.freq = v.freq
        } else if (o.serial !== this._serial[ch]) {
          o.freq = v.freq // a new note jumps to its pitch; only a held note glides
        }
        o.serial = this._serial[ch]
        freq = v.freq
      }
      mixVoice(out, n, ramp, o, o.freq, freq, from, target, sampleRate)
      o.freq = freq
      o.gain = target
    }

    // Four voices at 0.25 each cannot exceed ±1; this only guards against rounding.
    for (let i = 0; i < n; i++) {
      if (out[i] > 1) out[i] = 1
      else if (out[i] < -1) out[i] = -1
    }
  }
}

/**
 * Two-sample polynomial correction for a unit step at phase 0 ("polyBLEP"): takes the
 * aliasing edge off pulse and saw waves without overshoot. `dtIn` is the phase step
 * that led to this sample and `dtOut` the one that follows it; keeping the two apart
 * keeps each edge's pair of corrections consistent while the pitch is changing.
 */
function blep(t, dtIn, dtOut) {
  if (t < dtIn) {
    const x = t / dtIn
    return x + x - x * x - 1
  }
  if (t > 1 - dtOut) {
    const x = (t - 1) / dtOut
    return x * x + x + x + 1
  }
  return 0
}

/**
 * Add one oscillator to `out`. Gain runs linearly from g0 to g1 and frequency from f0
 * to f1 over the first `ramp` samples, then both hold. Updates the oscillator's phase
 * (and noise register).
 */
function mixVoice(out, n, ramp, o, f0, f1, g0, g1, sampleRate) {
  const top = o.wave === WAVE_NOISE ? sampleRate * MAX_NOISE_STEPS : sampleRate * 0.45
  const inc1 = Math.min(f1, top) / sampleRate
  let inc = Math.min(f0, top) / sampleRate
  const incStep = (inc1 - inc) / ramp
  let gain = g0
  const gainStep = (g1 - g0) / ramp
  // Once a voice has faded to nothing there is no more of it to add.
  const count = g1 === 0 ? ramp : n
  let phase = o.phase

  if (o.wave === WAVE_NOISE) {
    // 15-bit LFSR clocked f × 8 times a second; each sample is the average of the
    // output over that sample's span, which keeps fast noise from aliasing harshly.
    let lfsr = o.lfsr
    let bit = lfsr & 1 ? 1 : -1
    let left = 1 - phase // clocks until the register steps again
    for (let i = 0; i < count; i++) {
      if (i < ramp) {
        gain = i === ramp - 1 ? g1 : gain + gainStep
        inc = i === ramp - 1 ? inc1 : inc + incStep
      }
      const rate = Math.min(inc * 8, MAX_NOISE_STEPS)
      let sample = bit
      if (rate > 1e-9) {
        let need = rate
        let sum = 0
        while (need >= left) {
          sum += bit * left
          need -= left
          lfsr = (lfsr >> 1) | (((lfsr ^ (lfsr >> 1)) & 1) << 14)
          bit = lfsr & 1 ? 1 : -1
          left = 1
        }
        sum += bit * need
        left -= need
        sample = sum / rate
      }
      out[i] += sample * gain
    }
    o.lfsr = lfsr
    o.phase = 1 - left
    return
  }

  const duty = o.wave === WAVE_PULSE_12 ? 0.125 : o.wave === WAVE_PULSE_25 ? 0.25 : 0.5
  const wave = o.wave
  let lastInc = o.inc // the step that brought the phase to where it is now
  for (let i = 0; i < count; i++) {
    if (i < ramp) {
      gain = i === ramp - 1 ? g1 : gain + gainStep
      inc = i === ramp - 1 ? inc1 : inc + incStep
    }
    let sample
    if (wave === WAVE_TRIANGLE) {
      sample = phase < 0.5 ? 4 * phase - 1 : 3 - 4 * phase
    } else if (wave === WAVE_SAW) {
      sample = 2 * phase - 1 - blep(phase, lastInc, inc)
    } else {
      let fall = phase - duty
      if (fall < 0) fall += 1
      sample = (phase < duty ? 1 : -1) + blep(phase, lastInc, inc) - blep(fall, lastInc, inc)
    }
    out[i] += sample * gain
    phase += inc
    if (phase >= 1) phase -= 1
    lastInc = inc
  }
  o.phase = phase
  o.inc = lastInc
}
