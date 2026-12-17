// Deliberately wrong sound chips: the reference model with one rule broken each.
// teeth.test.js checks that the generated scenarios notice every one of them, so a
// green fuzz run against the real chip means something. They can also stand in for the
// chip in the hand-written tests:
//
//   LANTERN_AUDIO_MUTANT=12 node --test "tests/spec/audio/*.test.js"    (expect failures)
//
// `mode` is the weakest scenario mode that must catch the mutant: 'safe' scripts avoid
// the readings R4–R6 (see model.js), so a mutant that only differs there needs 'literal'.
//
// The mutants of §3 "Cut patterns" are the one in the old place of that rule (see the
// note there) and the group at the end of the list.

import { AUDIO } from '../../../src/spec/memory.js'
import { RefApu } from './model.js'
import { heldEnvelope, releasedEnvelope, vibratoRaw, hertz, pitchOf } from './formulas.js'

const CH = AUDIO.CHANNELS

/** @type {{name: string, mode: 'safe' | 'literal', Chip: typeof RefApu}[]} */
export const MUTANTS = [
  {
    name: 'relStart is the envelope of the previous tick, not of the current age',
    mode: 'safe',
    Chip: class extends RefApu {
      _noteOff(ch) {
        const v = this._voice[ch]
        if (!v.active || v.released) return
        v.released = true
        v.relAge = 0
        v.relStart = v.age > 0 ? heldEnvelope(v.age - 1, this._ins(v.instrument)) : 0
      }
    },
  },
  {
    name: 'a second note-off restarts the release',
    mode: 'safe',
    Chip: class extends RefApu {
      _noteOff(ch) {
        const v = this._voice[ch]
        if (!v.active) return
        if (v.released) {
          const e = releasedEnvelope(v.relStart, v.relAge, this._ins(v.instrument).release)
          v.relStart = e ?? 0
          v.relAge = 0
          return
        }
        super._noteOff(ch)
      }
    },
  },
  {
    name: 'the release is one tick short',
    mode: 'safe',
    Chip: class extends RefApu {
      _relEnv(relStart, relAge, release) {
        return releasedEnvelope(relStart, relAge + 1, release)
      }
    },
  },
  {
    name: 'level is rounded instead of floored',
    mode: 'safe',
    Chip: class extends RefApu {
      _level(volume, env) {
        return Math.round((volume * env) / 15)
      }
    },
  },
  {
    name: 'the attack divides by A + 1',
    mode: 'safe',
    Chip: class extends RefApu {
      _heldEnv(age, ins) {
        if (age < ins.attack) return Math.floor((255 * age) / (ins.attack + 1))
        return heldEnvelope(age, ins)
      }
    },
  },
  {
    name: 'the sustain level is S × 16',
    mode: 'safe',
    Chip: class extends RefApu {
      _heldEnv(age, ins) {
        const S = ins.sustain * 16
        if (age < ins.attack) return Math.floor((255 * age) / ins.attack)
        if (age < ins.attack + ins.decay) return 255 - Math.floor(((255 - S) * (age - ins.attack)) / ins.decay)
        return S
      }
    },
  },
  {
    name: 'the decay is rounded the other way: floor(255 − …) instead of 255 − floor(…)',
    mode: 'safe',
    Chip: class extends RefApu {
      _heldEnv(age, ins) {
        const A = ins.attack
        const D = ins.decay
        if (age >= A && age < A + D) return Math.floor(255 - ((255 - ins.sustain * 17) * (age - A)) / D)
        return heldEnvelope(age, ins)
      }
    },
  },
  {
    name: 'vibrato is floored instead of rounded',
    mode: 'safe',
    Chip: class extends RefApu {
      _vib(age, ins) {
        return Math.floor(vibratoRaw(age, ins.vibrato, ins.vibspeed))
      }
    },
  },
  {
    name: 'the vibrato cycle is 256 steps long instead of 64',
    mode: 'safe',
    Chip: class extends RefApu {
      _vib(age, ins) {
        return Math.round(ins.vibrato * Math.sin((2 * Math.PI * ((age * ins.vibspeed) % 256)) / 256))
      }
    },
  },
  {
    name: 'the sweep is an unsigned byte',
    mode: 'safe',
    Chip: class extends RefApu {
      _ins(i) {
        const ins = super._ins(i)
        ins.sweep &= 0xff
        return ins
      }
    },
  },
  {
    name: 'a new note keeps the old sweep offset',
    mode: 'safe',
    Chip: class extends RefApu {
      _trigger(ch, note, instrument, volume) {
        const keep = this._voice[ch].sweepOffset
        super._trigger(ch, note, instrument, volume)
        this._voice[ch].sweepOffset = keep
      }
    },
  },
  {
    name: 'the mirror frequency is truncated instead of rounded',
    mode: 'safe',
    Chip: class extends RefApu {
      _mirrorFreq(f) {
        return Math.min(Math.floor(f), 0xffff)
      }
    },
  },
  {
    name: 'the base frequency is 32.0 Hz',
    mode: 'safe',
    Chip: class extends RefApu {
      _hertz(note, sweepOffset, vib) {
        return (hertz(pitchOf(note, sweepOffset, vib)) * 32.0) / 32.7032
      }
    },
  },
  {
    name: 'instrument and volume nibbles are swapped',
    mode: 'safe',
    Chip: class extends RefApu {
      _trigger(ch, note, instrument, volume) {
        super._trigger(ch, note, volume, instrument)
      }
    },
  },
  {
    name: 'note 97 is not a note-off',
    mode: 'safe',
    Chip: class extends RefApu {
      _applyRow(ch, slot) {
        const a = AUDIO.PATTERNS + slot.pattern * AUDIO.PATTERN_SIZE + 2 + slot.row * 2
        if (this.ram[a] !== AUDIO.NOTE_OFF) super._applyRow(ch, slot)
      }
    },
  },
  {
    name: 'speed 0 is treated as 256',
    mode: 'safe',
    Chip: class extends RefApu {
      _patSpeed(p) {
        return this.ram[AUDIO.PATTERNS + p * AUDIO.PATTERN_SIZE] || 256
      }
    },
  },
  {
    name: 'a pattern ends one tick late',
    mode: 'safe',
    Chip: class extends RefApu {
      _advance(slot) {
        if (slot.over) return true
        slot.over = super._advance(slot)
        return false
      }

      _applyRow(ch, slot) {
        if (!slot.over) super._applyRow(ch, slot)
      }
    },
  },
  {
    name: 'the end of an sfx pattern sends no note-off',
    mode: 'safe',
    Chip: class extends RefApu {
      _sfxEnded() {}
    },
  },
  {
    name: 'the mirror row is the slot position, not the row last applied',
    mode: 'safe',
    Chip: class extends RefApu {
      _mirrorRow(slot) {
        return slot.row
      }
    },
  },
  {
    name: 'the mirror row only counts rows that carry an event',
    mode: 'safe',
    Chip: class extends RefApu {
      _mirrorRow(slot) {
        // walk back from the last started row to one that has a note or note-off
        const base = AUDIO.PATTERNS + slot.pattern * AUDIO.PATTERN_SIZE + 2
        for (let r = slot.lastRow; r >= 0; r--) if (this.ram[base + r * 2] !== 0) return r
        return 0
      }
    },
  },
  {
    name: 'play(-1) tries channels 0, 1, 2, 3',
    mode: 'safe',
    Chip: class extends RefApu {
      _autoOrder() {
        return [0, 1, 2, 3]
      }
    },
  },
  {
    name: 'play(-1) does nothing when every slot is busy',
    mode: 'safe',
    Chip: class extends RefApu {
      play(pattern, channel = -1) {
        if (channel === -1 && this._sfx.every((s) => s !== null)) return
        super.play(pattern, channel)
      }
    },
  },
  {
    name: 'play() wraps an out-of-range channel into 0–3',
    mode: 'safe',
    Chip: class extends RefApu {
      play(pattern, channel = -1) {
        super.play(pattern, channel === -1 ? -1 : channel & 3)
      }
    },
  },
  {
    name: 'play() wraps an out-of-range pattern number',
    mode: 'safe',
    Chip: class extends RefApu {
      play(pattern, channel = -1) {
        super.play(((pattern % 48) + 48) % 48, channel)
      }
    },
  },
  {
    name: 'play() does not restart a pattern that is already in the slot',
    mode: 'safe',
    Chip: class extends RefApu {
      play(pattern, channel = -1) {
        if (channel >= 0 && channel < CH && this._sfx[channel]?.pattern === pattern) return
        super.play(pattern, channel)
      }
    },
  },
  {
    name: 'silence() empties the slot but leaves the voice sounding',
    mode: 'safe',
    Chip: class extends RefApu {
      silence(channel = -1) {
        for (let ch = 0; ch < CH; ch++) if (channel === -1 || channel === ch) this._sfx[ch] = null
      }
    },
  },
  {
    name: 'silence(n) for an out-of-range n silences everything',
    mode: 'safe',
    Chip: class extends RefApu {
      silence(channel = -1) {
        super.silence(channel >= 0 && channel < CH ? channel : -1)
      }
    },
  },
  {
    name: 'music events are applied even while the sfx slot is busy',
    mode: 'safe',
    Chip: class extends RefApu {
      _overridden() {
        return false
      }
    },
  },
  {
    name: 'the music pauses on a channel while its sfx slot is busy',
    mode: 'safe',
    Chip: class extends RefApu {
      tick() {
        // hold the overridden music slots still for this tick
        const held = []
        for (let ch = 0; ch < CH; ch++) {
          if (this._sfx[ch] && this._music[ch]) {
            held.push([ch, this._music[ch]])
            this._music[ch] = null
          }
        }
        const song = this._song
        const row = this._orderRow
        super.tick()
        if (this._song === song && this._orderRow === row) {
          for (const [ch, slot] of held) if (!this._music[ch]) this._music[ch] = slot
        }
      }
    },
  },
  {
    name: 'the highest-numbered channel leads the order row',
    mode: 'safe',
    Chip: class extends RefApu {
      _leadOrder() {
        return [3, 2, 1, 0]
      }
    },
  },
  {
    name: 'the row duration ignores the pattern speed',
    mode: 'safe',
    Chip: class extends RefApu {
      _rowDuration(p) {
        return this._patLength(p)
      }
    },
  },
  {
    name: 'an order entry with an empty pattern still leads (duration 0 → next row at once)',
    mode: 'safe',
    Chip: class extends RefApu {
      _enterRow(row) {
        const first = this.ram[AUDIO.ORDER + row * 4]
        super._enterRow(row)
        if (this._song >= 0 && first < AUDIO.PATTERN_COUNT && this._patLength(first) === 0) this._rowLeft = 1
      }
    },
  },
  {
    name: 'the song loops to its start row instead of its loop row',
    mode: 'safe',
    Chip: class extends RefApu {
      _leaveRow() {
        const s = AUDIO.SONGS + this._song * AUDIO.SONG_SIZE
        if (this._orderRow === this.ram[s + 1] && this.ram[s + 2] !== AUDIO.NONE) this._enterRow(this.ram[s])
        else super._leaveRow()
      }
    },
  },
  {
    name: 'the end row is exclusive',
    mode: 'safe',
    Chip: class extends RefApu {
      _leaveRow() {
        const s = AUDIO.SONGS + this._song * AUDIO.SONG_SIZE
        const end = this.ram[s + 1]
        const loop = this.ram[s + 2]
        if (this._orderRow + 1 >= end) {
          if (loop === AUDIO.NONE) this._stopSong()
          else this._enterRow(loop)
        } else {
          this._enterRow(this._orderRow + 1)
        }
      }
    },
  },
  {
    name: 'an all-empty order row is skipped instead of stopping the song',
    mode: 'safe',
    Chip: class extends RefApu {
      _enterRow(row) {
        for (let guard = 0; guard < 64; guard++) {
          const empty = [0, 1, 2, 3].every((ch) => {
            const p = this.ram[AUDIO.ORDER + row * 4 + ch]
            return p >= AUDIO.PATTERN_COUNT || this._patLength(p) === 0
          })
          const end = this.ram[AUDIO.SONGS + this._song * AUDIO.SONG_SIZE + 1]
          if (!empty || row === end || row >= 63) break
          row += 1
        }
        super._enterRow(row)
      }
    },
  },
  {
    name: 'stopping the song sends no note-offs',
    mode: 'safe',
    Chip: class extends RefApu {
      _stopSong() {
        this._song = -1
        this._music.fill(null)
      }
    },
  },
  {
    name: 'stopping the song also releases voices that an sfx is using',
    mode: 'safe',
    Chip: class extends RefApu {
      _stopSong() {
        super._stopSong()
        for (let ch = 0; ch < CH; ch++) this._noteOff(ch)
      }
    },
  },
  {
    name: 'music(song) outside 0–7 is ignored instead of stopping the music',
    mode: 'safe',
    Chip: class extends RefApu {
      music(song = -1) {
        if (song >= 0 && song < AUDIO.SONG_COUNT) super.music(song)
        else if (song === -1) super.music(-1)
      }
    },
  },
  {
    name: 'reset() forgets to stop the music',
    mode: 'safe',
    Chip: class extends RefApu {
      reset() {
        const song = this._song
        const row = this._orderRow
        const left = this._rowLeft
        const slots = this._music
        super.reset()
        if (song !== undefined && song >= 0) {
          this._song = song
          this._orderRow = row
          this._rowLeft = left
          this._music = slots
        }
      }
    },
  },
  // ---- mutants that differ only under the readings R4–R6 ---------------------------
  {
    name: 'play() releases the voice that is sounding in the channel',
    mode: 'literal',
    Chip: class extends RefApu {
      play(pattern, channel = -1) {
        const before = this._sfx.slice()
        super.play(pattern, channel)
        for (let ch = 0; ch < CH; ch++) if (this._sfx[ch] !== before[ch]) this._noteOff(ch)
      }
    },
  },
  // This place held "entering an order row releases every music voice", a mutant of
  // the old reading R4. Since §3 "Cut patterns" it is not a mutant at all: a channel
  // whose music and sfx slots are both empty never has an unreleased voice (every way
  // of emptying a slot sends the note-off, or leaves the other slot to send it), so a
  // note-off for every channel does exactly what a note-off for the slots that still
  // hold a pattern does. Its place is taken by the opposite mistake, the old reading.
  {
    name: 'a cut pattern gets no note-off: only a played-out pattern, a song stop and silence() release (the reading before "Cut patterns")',
    mode: 'safe',
    Chip: class extends RefApu {
      _cut() {}
    },
  },
  {
    name: 'silence() only sends a note-off when the sfx slot was busy',
    mode: 'literal',
    Chip: class extends RefApu {
      silence(channel = -1) {
        for (let ch = 0; ch < CH; ch++) {
          if (channel !== -1 && channel !== ch) continue
          if (!this._sfx[ch]) continue
          this._sfx[ch] = null
          this._noteOff(ch)
        }
      }
    },
  },
  // added at reconciliation; kept last so the earlier mutant numbers do not move
  {
    name: 'the mirror frequency wraps above 65,535 Hz instead of being mirrored as 65,535',
    mode: 'safe',
    Chip: class extends RefApu {
      _mirrorFreq(f) {
        return Math.round(f) & 0xffff
      }
    },
  },
  // ---- §3 "Cut patterns", added with the spec revision ------------------------------
  {
    name: 'music(n) over a playing song does not cut its patterns (only order rows do)',
    mode: 'safe',
    Chip: class extends RefApu {
      music(song = -1) {
        this._starting = true
        super.music(song)
        this._starting = false
      }

      _cut(ch, next) {
        if (!this._starting) super._cut(ch, next)
      }
    },
  },
  {
    name: 'an order row cuts nothing (only music(n) over a playing song does)',
    mode: 'safe',
    Chip: class extends RefApu {
      music(song = -1) {
        this._starting = true
        super.music(song)
        this._starting = false
      }

      _cut(ch, next) {
        if (this._starting) super._cut(ch, next)
      }
    },
  },
  {
    name: 'a cut reaches a voice that sfx is overriding',
    mode: 'safe',
    Chip: class extends RefApu {
      _cut(ch) {
        this._noteOff(ch)
      }
    },
  },
  {
    name: 'a slot is cut only when it is emptied, not when it is loaded with another pattern',
    mode: 'safe',
    Chip: class extends RefApu {
      _cut(ch, next) {
        if (next === null) super._cut(ch, next)
      }
    },
  },
  {
    name: 'a slot is cut only when it is loaded with another pattern, not when it is emptied',
    mode: 'safe',
    Chip: class extends RefApu {
      _cut(ch, next) {
        if (next !== null) super._cut(ch, next)
      }
    },
  },
  {
    name: 'a slot reloaded with the pattern number it already holds is not cut (against reading R8)',
    mode: 'safe',
    Chip: class extends RefApu {
      _cut(ch, next) {
        if (next === null || next.pattern !== this._music[ch].pattern) super._cut(ch, next)
      }
    },
  },
  {
    name: 'the note-off of a cut at a row change arrives one tick late',
    mode: 'safe',
    Chip: class extends RefApu {
      reset() {
        super.reset()
        this._late = [false, false, false, false]
      }

      _cut(ch) {
        if (!this._overridden(ch)) this._late[ch] = true
      }

      tick() {
        for (let ch = 0; ch < CH; ch++) {
          if (this._late[ch]) this._noteOff(ch)
          this._late[ch] = false
        }
        super.tick()
      }
    },
  },
  {
    name: "the note-off of a cut lands after the new pattern's first event and kills its note",
    mode: 'safe',
    Chip: class extends RefApu {
      reset() {
        super.reset()
        this._late = [false, false, false, false]
      }

      _cut(ch, next) {
        if (next === null) super._cut(ch, next)
        else if (!this._overridden(ch)) this._late[ch] = true
      }

      _applyRow(ch, slot) {
        super._applyRow(ch, slot)
        if (slot === this._music[ch] && this._late[ch]) {
          this._late[ch] = false
          this._noteOff(ch)
        }
      }
    },
  },
  {
    name: 'entering an order row sends a fresh note-off to a slot that had already finished (its release starts again)',
    mode: 'safe',
    Chip: class extends RefApu {
      _enterRow(row) {
        for (let ch = 0; ch < CH; ch++) {
          const v = this._voice[ch]
          if (this._music[ch] !== null || this._overridden(ch) || !v.active || !v.released) continue
          const env = releasedEnvelope(v.relStart, v.relAge, this._ins(v.instrument).release)
          if (env === null) continue
          v.relStart = env
          v.relAge = 0
        }
        super._enterRow(row)
      }
    },
  },
]
