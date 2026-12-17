// The pictures of an instrument: its envelope, computed tick by tick with the formula
// of docs/spec/03-audio.md §2, and one or two cycles of its waveform (§5).
// No DOM; tested in tests/unit/web/tool-sound/envelope.test.js.

/**
 * The envelope value 0–255 of a voice that has not been released, `age` ticks after
 * its trigger (03-audio.md §2).
 * @param {{ attack: number, decay: number, sustain: number }} inst
 * @param {number} age
 * @returns {number}
 */
export function heldEnvelope(inst, age) {
  const A = inst.attack
  const D = inst.decay
  const S255 = Math.min(inst.sustain, 15) * 17
  if (age < A) return Math.floor((255 * age) / A)
  if (age < A + D) return 255 - Math.floor(((255 - S255) * (age - A)) / D)
  return S255
}

/**
 * The envelope after a note-off: `relStart` is the value at the note-off, `relAge` the
 * ticks since. Returns −1 once the voice has become inactive (`relAge >= R`).
 * @param {{ release: number }} inst
 * @param {number} relStart
 * @param {number} relAge
 */
export function releasedEnvelope(inst, relStart, relAge) {
  const R = inst.release
  if (relAge >= R) return -1
  return Math.floor((relStart * (R - relAge)) / R)
}

/**
 * The envelope of a note held for `hold` ticks and then released, one value per tick
 * as the sequencer computes it (the value the voice has on each tick it is active).
 * The note-off is sent after tick `hold − 1`, as a pattern's next row would.
 * @param {{ attack: number, decay: number, sustain: number, release: number }} inst
 * @param {number} hold ticks before the note-off (≥ 1)
 * @returns {{ values: number[], releaseAt: number }}  releaseAt: index of the first released tick
 */
export function envelopeCurve(inst, hold) {
  const values = []
  let age = 0
  for (; age < hold; age++) values.push(heldEnvelope(inst, age))
  const relStart = heldEnvelope(inst, age)
  for (let relAge = 0; ; relAge++) {
    const v = releasedEnvelope(inst, relStart, relAge)
    if (v < 0) break
    values.push(v)
  }
  return { values, releaseAt: hold }
}

/**
 * How long to hold the note in the picture: through attack and decay and a little
 * sustain, so that every stage is visible.
 * @param {{ attack: number, decay: number, release: number }} inst
 */
export function pictureHold(inst) {
  const ad = inst.attack + inst.decay
  return Math.max(8, ad + Math.max(8, Math.round((ad + inst.release) / 4)))
}

/**
 * Samples of a waveform for drawing, −1…1: `cycles` periods over `count` points.
 * Noise is the 15-bit LFSR of 03-audio.md §5, one register step per point.
 * @param {number} wave 0–5
 * @param {number} count
 * @param {number} [cycles]
 * @returns {number[]}
 */
export function waveShape(wave, count, cycles = 2) {
  const out = []
  if (wave === 5) {
    let lfsr = 0x7fff
    for (let i = 0; i < count; i++) {
      out.push(lfsr & 1 ? 1 : -1)
      const bit = (lfsr ^ (lfsr >> 1)) & 1
      lfsr = (lfsr >> 1) | (bit << 14)
    }
    return out
  }
  const duty = wave === 0 ? 0.125 : wave === 1 ? 0.25 : 0.5
  for (let i = 0; i < count; i++) {
    const phase = ((i / count) * cycles) % 1
    if (wave === 3) out.push(phase < 0.5 ? 4 * phase - 1 : 3 - 4 * phase)
    else if (wave === 4) out.push(2 * phase - 1)
    else out.push(phase < duty ? 1 : -1)
  }
  return out
}

/** Ticks as a person reads them: "12 ticks · 200 ms". */
export function ticksText(ticks) {
  if (ticks === 0) return 'instant'
  const ms = Math.round((ticks * 1000) / 60)
  return `${ticks} tick${ticks === 1 ? '' : 's'} · ${ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(2)} s`}`
}
