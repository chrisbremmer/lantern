// A reference model of the whole sound chip, written from docs/spec/03-audio.md alone.
// It has the same interface as src/machine/apu.js (07-interfaces.md §3) so that the
// tests can (a) compare the real chip against it tick by tick and (b) run against the
// model itself (LANTERN_AUDIO_SELFTEST=1) to prove the hand-written expectations and
// the model agree with each other.
//
// Readings chosen where the spec leaves room (also listed in the report):
//   R1  relStart is the envelope formula evaluated at the voice's current age when
//       the note-off arrives (not the value output on the previous tick).
//   R2  Mirror byte 5 is the row whose tick-0 step ran most recently in the audible
//       slot, whether or not that row carried a note and whether or not an sfx
//       suppressed it; 0 for an empty slot or one that has not run yet.
//   R3  The slot that finishes a pattern is emptied in the same tick (the tick numbered
//       speed × length − 1), and the song moves to its next order row in that tick.
//   R4  play() over a busy sfx slot replaces the pattern and sends no note-off: §4
//       says only "replacing any sfx there". (R4 used to cover music slots as well:
//       a cut pattern or a song started over another left the voice ringing. The
//       "Cut patterns" paragraph of §3 replaced that reading; see _enterRow and _cut.)
//   R5  play() of a pattern with length 0 does nothing at all.
//   R6  silence() sends the note-off whether or not the sfx slot was busy.
//   R8  "Loaded with another pattern" in "Cut patterns" means any load of a slot that
//       still holds a pattern, also one with the same pattern number (a row that loops
//       to itself, music(n) of the song that is playing). The paragraph's own summary
//       decides it: "a note never rings on across a song change or past the end of an
//       order row".
// The mirror frequency saturating at 65,535 was reading R7 until §3 said so itself
// ("A frequency above 65,535 Hz is mirrored as 65,535"); _mirrorFreq.
// The tests avoid depending on R4–R6 except where a test says so in its name. R8 is
// taken as what the text means: the generated "safe" scenarios rely on it as well.

import { AUDIO, REG } from '../../../src/spec/memory.js'
import {
  heldEnvelope,
  releasedEnvelope,
  levelOf,
  vibratoOffset,
  vibratoIsBorderline,
  pitchOf,
  hertz,
  signedByte,
} from './formulas.js'

const CH = AUDIO.CHANNELS

export class RefApu {
  /** @param {Uint8Array} ram */
  constructor(ram) {
    this.ram = ram
    this.reset()
  }

  reset() {
    this._voice = Array.from({ length: CH }, () => ({
      active: false,
      note: 0,
      instrument: 0,
      volume: 0,
      age: 0,
      released: false,
      relAge: 0,
      relStart: 0,
      sweepOffset: 0,
      level: 0,
      freq: 0,
      triggered: false, // since reset
      borderline: false, // the last vibrato value sat on a rounding boundary
    }))
    this._music = [null, null, null, null]
    this._sfx = [null, null, null, null]
    this._song = -1
    this._orderRow = 0
    this._rowLeft = 0
    this.ram[REG.MUSIC_SONG] = AUDIO.NONE
    this.ram[REG.MUSIC_ROW] = 0
    // synthesiser (not part of the conformance contract)
    this._phase = [0, 0, 0, 0]
    this._noisePhase = [0, 0, 0, 0]
    this._lfsr = [1, 1, 1, 1]
    this._prevLevel = [0, 0, 0, 0]
  }

  get voices() {
    return this._voice.map((v) => ({
      active: v.active,
      note: v.note,
      instrument: v.instrument,
      volume: v.volume,
      age: v.age,
      released: v.released,
      level: v.level,
      freq: v.freq,
    }))
  }

  // ---- data access -------------------------------------------------------

  _ins(i) {
    const a = AUDIO.INSTRUMENTS + i * AUDIO.INSTRUMENT_SIZE
    const r = this.ram
    return {
      wave: r[a],
      attack: r[a + 1],
      decay: r[a + 2],
      sustain: r[a + 3],
      release: r[a + 4],
      vibrato: r[a + 5],
      vibspeed: r[a + 6],
      sweep: signedByte(r[a + 7]),
    }
  }

  _patSpeed(p) {
    return this.ram[AUDIO.PATTERNS + p * AUDIO.PATTERN_SIZE] || 1
  }

  _patLength(p) {
    return this.ram[AUDIO.PATTERNS + p * AUDIO.PATTERN_SIZE + 1]
  }

  // ---- voices ------------------------------------------------------------

  _trigger(ch, note, instrument, volume) {
    const v = this._voice[ch]
    v.active = true
    v.note = note
    v.instrument = instrument
    v.volume = volume
    v.age = 0
    v.released = false
    v.sweepOffset = 0
    v.triggered = true
  }

  _noteOff(ch) {
    const v = this._voice[ch]
    if (!v.active || v.released) return
    v.released = true
    v.relAge = 0
    v.relStart = this._heldEnv(v.age, this._ins(v.instrument)) // reading R1
  }

  // The formulas, as methods so that teeth.test.js can break them one at a time.
  _heldEnv(age, ins) {
    return heldEnvelope(age, ins)
  }

  _relEnv(relStart, relAge, release) {
    return releasedEnvelope(relStart, relAge, release)
  }

  _level(volume, env) {
    return levelOf(volume, env)
  }

  _vib(age, ins) {
    return vibratoOffset(age, ins.vibrato, ins.vibspeed)
  }

  _hertz(note, sweepOffset, vib) {
    return hertz(pitchOf(note, sweepOffset, vib))
  }

  /** True when music events on this channel must be ignored. */
  _overridden(ch) {
    return this._sfx[ch] !== null
  }

  /** Channels in the order play(-1) tries them. */
  _autoOrder() {
    return [3, 2, 1, 0]
  }

  /** Channels in the order they are considered for the lead pattern. */
  _leadOrder() {
    return [0, 1, 2, 3]
  }

  /** An sfx pattern has played all its rows. */
  _sfxEnded(ch) {
    this._noteOff(ch)
  }

  /** Mirror byte 5 for a busy slot (reading R2). */
  _mirrorRow(slot) {
    return slot.lastRow
  }

  /** Mirror bytes 2–3 for an active voice: rounded; above 65,535 Hz it is 65,535 (§3, "Worth knowing"). */
  _mirrorFreq(f) {
    return Math.min(Math.round(f), 0xffff)
  }

  _applyRow(ch, slot) {
    const a = AUDIO.PATTERNS + slot.pattern * AUDIO.PATTERN_SIZE + 2 + slot.row * 2
    const note = this.ram[a]
    const b = this.ram[a + 1]
    if (note >= 1 && note <= 96) this._trigger(ch, note, b >> 4, b & 15)
    else if (note === AUDIO.NOTE_OFF) this._noteOff(ch)
  }

  /** Advance a slot by one tick; true when the pattern has played all its rows. */
  _advance(slot) {
    slot.tick += 1
    if (slot.tick === this._patSpeed(slot.pattern)) {
      slot.tick = 0
      slot.row += 1
    }
    return slot.row === this._patLength(slot.pattern)
  }

  // ---- syscalls ----------------------------------------------------------

  play(pattern, channel = -1) {
    if (!(pattern >= 0 && pattern < AUDIO.PATTERN_COUNT)) return
    let ch = channel
    if (ch === -1) {
      ch = 3
      for (const c of this._autoOrder()) {
        if (!this._sfx[c]) {
          ch = c
          break
        }
      }
    } else if (!(ch >= 0 && ch < CH)) {
      return
    }
    if (this._patLength(pattern) === 0) return // reading R5
    this._sfx[ch] = { pattern, row: 0, tick: 0, lastRow: 0 }
  }

  music(song = -1) {
    if (!(song >= 0 && song < AUDIO.SONG_COUNT)) {
      this._stopSong()
      return
    }
    this._song = song
    this._enterRow(this.ram[AUDIO.SONGS + song * AUDIO.SONG_SIZE])
  }

  silence(channel = -1) {
    for (let ch = 0; ch < CH; ch++) {
      if (channel !== -1 && channel !== ch) continue
      this._sfx[ch] = null
      this._noteOff(ch) // reading R6
    }
  }

  // ---- song --------------------------------------------------------------

  _enterRow(row) {
    this._orderRow = row
    for (let ch = 0; ch < CH; ch++) {
      const p = this.ram[AUDIO.ORDER + row * 4 + ch]
      const next = p >= AUDIO.PATTERN_COUNT || this._patLength(p) === 0 ? null : { pattern: p, row: 0, tick: 0, lastRow: 0 }
      // §3 "Cut patterns": a slot that still holds a pattern is about to be loaded
      // with another one or emptied, so its voice first gets a note-off. A slot whose
      // pattern played all its rows was emptied when it did and gets nothing more.
      if (this._music[ch] !== null) this._cut(ch, next)
      this._music[ch] = next
    }
    const lead = this._leadOrder().find((ch) => this._music[ch] !== null) ?? -1
    if (lead < 0) {
      this._stopSong()
      return
    }
    this._rowLeft = this._rowDuration(this._music[lead].pattern)
  }

  /**
   * The music slot of `ch` still holds a pattern and is being replaced by `next` (a
   * fresh slot, or null for "emptied"): note-off, unless sfx is busy on the channel.
   * `next` does not matter to the rule (reading R8); it is here for mutants.js.
   */
  _cut(ch, next) {
    if (!this._overridden(ch)) this._noteOff(ch)
  }

  /** How many ticks an order row led by pattern p lasts. */
  _rowDuration(p) {
    return this._patSpeed(p) * this._patLength(p)
  }

  /** The row duration has elapsed: loop, stop or move to the next order row. */
  _leaveRow() {
    const s = AUDIO.SONGS + this._song * AUDIO.SONG_SIZE
    const end = this.ram[s + 1]
    const loop = this.ram[s + 2]
    if (this._orderRow === end) {
      if (loop === AUDIO.NONE) this._stopSong()
      else this._enterRow(loop)
    } else {
      this._enterRow(this._orderRow + 1)
    }
  }

  _stopSong() {
    this._song = -1
    for (let ch = 0; ch < CH; ch++) {
      this._music[ch] = null
      if (!this._overridden(ch)) this._noteOff(ch)
    }
  }

  // ---- the tick ----------------------------------------------------------

  tick() {
    const ram = this.ram

    // 1. music
    if (this._song >= 0) {
      for (let ch = 0; ch < CH; ch++) {
        const slot = this._music[ch]
        if (!slot) continue
        if (slot.tick === 0) {
          slot.lastRow = slot.row
          if (!this._overridden(ch)) this._applyRow(ch, slot)
        }
        if (this._advance(slot)) {
          this._music[ch] = null
          if (!this._overridden(ch)) this._noteOff(ch)
        }
      }
      this._rowLeft -= 1
      if (this._rowLeft <= 0) this._leaveRow()
    }

    // 2. sfx
    for (let ch = 0; ch < CH; ch++) {
      const slot = this._sfx[ch]
      if (!slot) continue
      if (slot.tick === 0) {
        slot.lastRow = slot.row
        this._applyRow(ch, slot)
      }
      if (this._advance(slot)) {
        this._sfx[ch] = null
        this._sfxEnded(ch)
      }
    }

    // 3. voices and the status mirror
    for (let ch = 0; ch < CH; ch++) {
      const v = this._voice[ch]
      const ins = this._ins(v.instrument)
      if (v.active) {
        let env
        if (v.released) {
          const e = this._relEnv(v.relStart, v.relAge, ins.release)
          if (e === null) {
            v.active = false
            env = 0
          } else {
            env = e
          }
        } else {
          env = this._heldEnv(v.age, ins)
        }
        if (v.active) {
          v.level = this._level(v.volume, env)
          const vib = this._vib(v.age, ins)
          v.borderline = vibratoIsBorderline(v.age, ins.vibrato, ins.vibspeed)
          v.freq = this._hertz(v.note, v.sweepOffset, vib)
          v.age += 1
          v.sweepOffset += ins.sweep
          if (v.released) v.relAge += 1
        }
      }
      if (!v.active) {
        v.level = 0
        v.freq = 0
      }

      const slot = this._sfx[ch] ?? this._music[ch]
      const m = REG.APU_STATUS + 8 * ch
      const f = v.active ? this._mirrorFreq(v.freq) : 0
      ram[m] = ins.wave
      ram[m + 1] = v.active ? v.level : 0
      ram[m + 2] = f & 255
      ram[m + 3] = f >> 8
      ram[m + 4] = slot ? slot.pattern : AUDIO.NONE
      ram[m + 5] = slot ? this._mirrorRow(slot) : 0
      ram[m + 6] = v.instrument
      ram[m + 7] = (v.active ? 1 : 0) | (this._sfx[ch] ? 2 : 0)
    }
    ram[REG.MUSIC_SONG] = this._song < 0 ? AUDIO.NONE : this._song
    if (this._song >= 0) ram[REG.MUSIC_ROW] = this._orderRow
  }

  // ---- synthesis (03-audio.md §5), only used by the self-test -----------------

  render(out, sampleRate) {
    const n = out.length
    out.fill(0)
    for (let ch = 0; ch < CH; ch++) {
      const v = this._voice[ch]
      const from = this._prevLevel[ch]
      const to = v.active ? v.level : 0
      this._prevLevel[ch] = to
      if (from === 0 && to === 0) continue
      const wave = this._ins(v.instrument).wave
      // A sweep can take the frequency past anything a host would play, even to
      // Infinity; capped here so the loops below always end.
      const step = Math.min(v.freq, sampleRate * 4) / sampleRate
      let phase = this._phase[ch]
      let noisePhase = this._noisePhase[ch]
      let lfsr = this._lfsr[ch]
      for (let i = 0; i < n; i++) {
        const level = from + ((to - from) * (i + 1)) / n
        let s
        if (wave === 0) s = phase < 0.125 ? 1 : -1
        else if (wave === 1) s = phase < 0.25 ? 1 : -1
        else if (wave === 2) s = phase < 0.5 ? 1 : -1
        else if (wave === 3) s = phase < 0.5 ? 4 * phase - 1 : 3 - 4 * phase
        else if (wave === 4) s = 2 * phase - 1
        else s = lfsr & 1 ? 1 : -1
        out[i] += s * (level / 255) * 0.25
        phase += step
        phase -= Math.floor(phase)
        noisePhase += step * 8
        while (noisePhase >= 1) {
          noisePhase -= 1
          const bit = (lfsr ^ (lfsr >> 1)) & 1
          lfsr = (lfsr >> 1) | (bit << 14)
        }
      }
      this._phase[ch] = phase
      this._noisePhase[ch] = noisePhase
      this._lfsr[ch] = lfsr
    }
  }

  // ---- introspection for the fuzz driver (not part of the Apu interface) ---------

  /** True when the channel's sfx slot is busy. */
  sfxBusy(ch) {
    return this._sfx[ch] !== null
  }

  /** True when a song is playing. */
  get songPlaying() {
    return this._song >= 0
  }

  /** Unrounded frequency of an active voice, for tolerant comparison. */
  exactFreq(ch) {
    return this._voice[ch].active ? this._voice[ch].freq : 0
  }

  /** True when the voice has been triggered at least once since the last reset. */
  everTriggered(ch) {
    return this._voice[ch].triggered
  }

  /** True when the reported frequency should not be compared (vibrato on a rounding boundary). */
  freqUncertain(ch) {
    const v = this._voice[ch]
    return v.active && v.borderline
  }
}
