// Reference formulas for the sound chip, transcribed from docs/spec/03-audio.md §2.
// Pure functions, written from the spec alone. The tests compare the real Apu
// against these; nothing here was derived from the implementation.

/** Sustain level 0–15 scaled to the 0–255 envelope range. */
export function sustain255(sustain) {
  return sustain * 17
}

/**
 * Envelope of a voice that has not been released.
 * @param {number} age ticks since the trigger
 * @param {{attack: number, decay: number, sustain: number}} ins
 * @returns {number} 0–255
 */
export function heldEnvelope(age, ins) {
  const A = ins.attack
  const D = ins.decay
  const S255 = sustain255(ins.sustain)
  if (age < A) return Math.floor((255 * age) / A)
  if (age < A + D) return 255 - Math.floor(((255 - S255) * (age - A)) / D)
  return S255
}

/**
 * Envelope of a released voice, or null when the voice becomes inactive.
 * @param {number} relStart envelope value at the moment of release
 * @param {number} relAge ticks since release
 * @param {number} release the instrument's release time
 * @returns {number | null}
 */
export function releasedEnvelope(relStart, relAge, release) {
  if (relAge >= release) return null
  return Math.floor((relStart * (release - relAge)) / release)
}

/** level = floor(volume × env / 15). */
export function levelOf(volume, env) {
  return Math.floor((volume * env) / 15)
}

/**
 * The unrounded vibrato product, vibrato × sin(2π × ((age × vibspeed) mod 64) / 64).
 * Exposed so that tests can recognise values that sit on a rounding boundary.
 */
export function vibratoRaw(age, vibrato, vibspeed) {
  return vibrato * Math.sin((2 * Math.PI * ((age * vibspeed) % 64)) / 64)
}

/** Vibrato offset in 1/16 semitone. */
export function vibratoOffset(age, vibrato, vibspeed) {
  return Math.round(vibratoRaw(age, vibrato, vibspeed))
}

/** True when the vibrato product is so close to x.5 that rounding could go either way. */
export function vibratoIsBorderline(age, vibrato, vibspeed) {
  const frac = Math.abs(vibratoRaw(age, vibrato, vibspeed)) % 1
  return Math.abs(frac - 0.5) < 1e-7
}

/** Pitch in 1/16 semitone. */
export function pitchOf(note, sweepOffset, vib) {
  return (note - 1) * 16 + sweepOffset + vib
}

/** Frequency in Hz for a pitch in 1/16 semitone. */
export function hertz(pitch) {
  return 32.7032 * 2 ** (pitch / 192)
}

/** The instrument's sweep byte as a signed number. */
export function signedByte(b) {
  return (b << 24) >> 24
}

/**
 * The series of envelope values a single note produces, one per tick starting with the
 * tick on which it was triggered. `offTick` is the tick (0 = the trigger tick) whose
 * sequencer step delivers the note-off, or null for a note that is never released.
 * After the voice has become inactive the series holds null.
 * @returns {(number | null)[]}
 */
export function envelopeSeries(ins, offTick, count) {
  const out = []
  let relStart = 0
  for (let t = 0; t < count; t++) {
    if (offTick === null || t < offTick) {
      out.push(heldEnvelope(t, ins))
    } else {
      // The note-off arrives in the sequencer part of tick `offTick`, before the voice
      // step, so relStart is the envelope for the voice's current age (= offTick).
      if (t === offTick) relStart = heldEnvelope(t, ins)
      out.push(releasedEnvelope(relStart, t - offTick, ins.release))
      if (out[out.length - 1] === null) {
        while (out.length < count) out.push(null)
        break
      }
    }
  }
  return out
}
