// The sound data of a cart as text, for judging it without listening: instrument
// envelopes as numbers and little graphs, patterns with note names and frequencies,
// songs with their timing, and warnings about common mistakes. Used by `lantern sound`.
// The arithmetic follows docs/spec/03-audio.md.

import { AUDIO, MEM } from '../spec/memory.js'

const WAVES = ['pulse 12.5%', 'pulse 25%', 'square', 'triangle', 'saw', 'noise']
const NOTE_NAMES = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-']
const INSTR = AUDIO.INSTRUMENTS - MEM.AUDIO
const PATTERNS = AUDIO.PATTERNS - MEM.AUDIO
const ORDER = AUDIO.ORDER - MEM.AUDIO
const SONGS = AUDIO.SONGS - MEM.AUDIO

/** "C-4" for note 37; '' for 0. */
export function noteName(note) {
  if (note < 1 || note > 96) return ''
  return NOTE_NAMES[(note - 1) % 12] + (Math.floor((note - 1) / 12) + 1)
}

/** Frequency in Hz of a note (no vibrato or sweep). */
export function noteFrequency(note) {
  return 32.7032 * 2 ** ((note - 1) / 12)
}

/**
 * The envelope value (0–255) of 03-audio.md §2.
 * @param {{ attack: number, decay: number, sustain: number, release: number }} ins
 * @param {number} age ticks since the note started
 * @param {number} [releasedAt] age at which the note was released (none: held)
 */
export function envelope(ins, age, releasedAt = Infinity) {
  const s255 = ins.sustain * 17
  const held = (a) => {
    if (a < ins.attack) return Math.floor((255 * a) / ins.attack)
    if (a < ins.attack + ins.decay) return 255 - Math.floor(((255 - s255) * (a - ins.attack)) / ins.decay)
    return s255
  }
  if (age < releasedAt) return held(age)
  const relAge = age - releasedAt
  if (relAge >= ins.release) return 0
  return Math.floor((held(releasedAt) * (ins.release - relAge)) / ins.release)
}

/**
 * Analyse the audio section of a cart or ROM.
 *
 * @param {Uint8Array} audio the 3,584 bytes of RAM 0x7200–0x7FFF (`cart.audio`)
 * @returns {object} { instruments, patterns, songs, warnings }
 */
export function analyseSound(audio) {
  const a = audio ?? new Uint8Array(MEM.AUDIO_SIZE)
  const instruments = []
  for (let n = 0; n < AUDIO.INSTRUMENT_COUNT; n++) {
    const o = INSTR + n * AUDIO.INSTRUMENT_SIZE
    const b = a.subarray(o, o + 8)
    const ins = {
      n,
      wave: b[0],
      waveName: WAVES[b[0]] ?? `wave ${b[0]}?`,
      attack: b[1],
      decay: b[2],
      sustain: b[3],
      release: b[4],
      vibrato: b[5],
      vibspeed: b[6],
      sweep: (b[7] << 24) >> 24,
      empty: b.every((x) => x === 0),
    }
    ins.silent = ins.sustain === 0 && ins.decay === 0 && ins.attack === 0
    instruments.push(ins)
  }

  const patterns = []
  for (let n = 0; n < AUDIO.PATTERN_COUNT; n++) {
    const o = PATTERNS + n * AUDIO.PATTERN_SIZE
    const speed = a[o] || 1
    const length = Math.min(a[o + 1], AUDIO.PATTERN_ROWS)
    if (length === 0) continue
    const rows = []
    for (let r = 0; r < length; r++) {
      const note = a[o + 2 + r * 2]
      const iv = a[o + 3 + r * 2]
      rows.push({ row: r, note, inst: iv >> 4, vol: iv & 15 })
    }
    patterns.push({ n, speed, length, ticks: speed * length, rows })
  }
  const patternByN = new Map(patterns.map((p) => [p.n, p]))

  const songs = []
  const inSongs = new Set()
  for (let n = 0; n < AUDIO.SONG_COUNT; n++) {
    const o = SONGS + n * AUDIO.SONG_SIZE
    const [start, end, loop] = [a[o], a[o + 1], a[o + 2]]
    // An all-zero song is "rows 0-0, looping": a real song for music(0) when order row 0
    // has patterns. For songs 1-7 the same bytes are far more likely to mean "unused".
    const zero = start === 0 && end === 0 && loop === 0 && a[o + 3] === 0
    const row0 = [0, 1, 2, 3].some((c) => a[ORDER + c] < AUDIO.PATTERN_COUNT)
    if (zero && (n !== 0 || !row0)) continue
    const rows = []
    let ticks = 0
    for (let r = start; r <= end && r < AUDIO.ORDER_ROWS; r++) {
      const ch = [0, 1, 2, 3].map((c) => a[ORDER + r * 4 + c])
      const lengths = ch.map((p) => (p < AUDIO.PATTERN_COUNT && patternByN.has(p) ? patternByN.get(p).ticks : null))
      const lead = lengths.find((x) => x !== null) ?? 0
      for (const p of ch) if (patternByN.has(p)) inSongs.add(p)
      rows.push({ row: r, patterns: ch.map((p) => (p === 0xff ? null : p)), ticks: lead, lengths })
      ticks += lead
    }
    songs.push({ n, start, end, loop: loop === 0xff ? null : loop, rows, ticks })
  }

  const warnings = []
  const used = new Set()
  for (const p of patterns) {
    const notes = p.rows.filter((r) => r.note >= 1 && r.note <= 96)
    const mute = notes.filter((r) => r.vol === 0)
    // One line per pattern, not per note: a pattern of nothing but volume-0 notes is
    // usually deliberate (a chart or timing track that is data, not sound).
    if (mute.length === 1) {
      warnings.push(`pattern ${p.n} row ${mute[0].row}: ${noteName(mute[0].note)} has volume 0, so it is silent`)
    } else if (mute.length > 1 && mute.length === notes.length) {
      warnings.push(`pattern ${p.n} has volume 0 on all ${mute.length} of its notes, so it makes no sound (fine if it only holds data, such as a rhythm chart)`)
    } else if (mute.length > 1) {
      warnings.push(`pattern ${p.n} rows ${listRows(mute.map((r) => r.row))}: ${mute.length} notes have volume 0, so they are silent`)
    }
    for (const r of notes) {
      used.add(r.inst)
      if (r.note < 13 && instruments[r.inst].wave !== 5) warnings.push(`pattern ${p.n} row ${r.row}: ${noteName(r.note)} (${noteFrequency(r.note).toFixed(0)} Hz) is very low; it will sound like a buzz`)
      if (r.note > 84 && instruments[r.inst].wave !== 5) warnings.push(`pattern ${p.n} row ${r.row}: ${noteName(r.note)} (${noteFrequency(r.note).toFixed(0)} Hz) is very high and thin`)
    }
  }
  for (const i of used) {
    const ins = instruments[i]
    if (ins.silent) warnings.push(`instrument ${i} is played but silent: attack, decay and sustain are all 0 (give it sustain=8 or decay=10)`)
  }
  for (const p of patterns) {
    if (inSongs.has(p.n)) continue
    const releaseZero = new Set(p.rows.filter((r) => r.note >= 1 && r.note <= 96 && instruments[r.inst].release === 0).map((r) => r.inst))
    for (const i of releaseZero) {
      warnings.push(`pattern ${p.n} (a sound effect: no song uses it) plays instrument ${i}, whose release is 0: the last row loses its final tick; use release=1 or more`)
    }
  }
  for (const s of songs) {
    for (const r of s.rows) {
      const real = r.lengths.filter((x) => x !== null)
      if (new Set(real).size > 1) {
        const detail = r.patterns.map((p, c) => (p === null ? null : `ch${c} pattern ${p} ${r.lengths[c]} ticks`)).filter(Boolean).join(', ')
        warnings.push(`song ${s.n}, order row ${r.row}: its patterns last different times (${detail}); the row lasts ${r.ticks} ticks, as long as channel ${r.lengths.findIndex((x) => x !== null)}'s, so longer ones are cut and shorter ones leave a gap`)
      }
      for (const [c, p] of r.patterns.entries()) {
        if (p !== null && !patternByN.has(p)) warnings.push(`song ${s.n}, order row ${r.row}: channel ${c} names pattern ${p}, which is empty`)
      }
    }
    if (s.rows.length && s.rows.every((r) => r.patterns.every((p) => p === null || !patternByN.has(p)))) {
      warnings.push(`song ${s.n} has no patterns in its order rows; it stops at once`)
    }
    for (const clash of songClashes(s, patternByN, instruments).slice(0, 6)) warnings.push(clash)
  }
  return { instruments, patterns, songs, warnings }
}

/** Row numbers as a short list: "0, 4, 8 … 60 (16 rows)" when there are many. */
function listRows(rows) {
  if (rows.length <= 8) return rows.join(', ')
  return `${rows.slice(0, 6).join(', ')} … ${rows[rows.length - 1]} (${rows.length} rows)`
}

/**
 * Notes a semitone (or a major seventh) apart that start or sound together: on this
 * chip's bright waves they beat harshly. Reported per song with where they happen.
 */
function songClashes(song, patternByN, instruments) {
  const out = []
  for (const r of song.rows) {
    const chans = r.patterns.map((p) => (p === null ? null : patternByN.get(p) ?? null))
    const sounding = [0, 0, 0, 0]
    for (let t = 0; t < r.ticks; t++) {
      let changed = false
      chans.forEach((p, c) => {
        if (!p || t % p.speed !== 0) return
        const row = Math.floor(t / p.speed)
        if (row >= p.length) {
          sounding[c] = 0
          return
        }
        const ev = p.rows[row]
        if (ev.note >= 1 && ev.note <= 96) {
          sounding[c] = instruments[ev.inst].wave === 5 || ev.vol === 0 ? 0 : ev.note
          changed = true
        } else if (ev.note === 97) sounding[c] = 0
      })
      if (!changed) continue
      for (let i = 0; i < 4; i++) {
        for (let j = i + 1; j < 4; j++) {
          if (!sounding[i] || !sounding[j]) continue
          const d = Math.abs(sounding[i] - sounding[j]) % 12
          if (d === 1 || d === 11) {
            out.push(
              `song ${song.n}, order row ${r.row}, tick ${t}: ${noteName(sounding[i])} (ch${i}) and ${noteName(sounding[j])} (ch${j}) are a ${d === 1 ? 'semitone' : 'major seventh'} apart and clash`
            )
          }
        }
      }
    }
  }
  return out
}

const BARS = ' ▁▂▃▄▅▆▇█'
const bar = (v) => BARS[Math.min(8, Math.ceil((v / 255) * 8))]

/**
 * The analysis as text.
 * @param {ReturnType<typeof analyseSound>} s
 * @param {{ song?: number, pattern?: number }} [opts]
 * @returns {string}
 */
export function formatSound(s, opts = {}) {
  const out = []
  let patterns = s.patterns
  let songs = s.songs
  if (opts.song !== undefined) {
    songs = songs.filter((x) => x.n === opts.song)
    const wanted = new Set(songs.flatMap((x) => x.rows.flatMap((r) => r.patterns)))
    patterns = patterns.filter((p) => wanted.has(p.n))
  }
  if (opts.pattern !== undefined) {
    patterns = patterns.filter((p) => p.n === opts.pattern)
    songs = []
  }
  const usedInstruments = new Set(patterns.flatMap((p) => p.rows.filter((r) => r.note >= 1 && r.note <= 96).map((r) => r.inst)))
  const instruments = s.instruments.filter((i) => !i.empty || usedInstruments.has(i.n))
  const showAll = opts.song === undefined && opts.pattern === undefined

  out.push('INSTRUMENTS — envelope level over time (one mark per tick, 60 a second):')
  out.push('  the note is held for 24 ticks, then released; | marks the release')
  for (const i of instruments) {
    if (!showAll && !usedInstruments.has(i.n)) continue
    const held = 24
    let graph = ''
    for (let t = 0; t < held; t++) graph += bar(envelope(i, t))
    graph += '|'
    for (let t = held; t < held + Math.min(30, i.release + 1); t++) graph += bar(envelope(i, t, held))
    const extras = [i.vibrato ? `vibrato ${i.vibrato}/16 st at speed ${i.vibspeed}` : '', i.sweep ? `sweep ${i.sweep > 0 ? '+' : ''}${i.sweep}/16 st per tick` : '']
      .filter(Boolean)
      .join(', ')
    out.push(
      `  ${String(i.n).padStart(2)}: ${i.waveName.padEnd(11)} attack ${i.attack} decay ${i.decay} sustain ${i.sustain} release ${i.release}` +
        (extras ? `, ${extras}` : '') +
        (i.silent ? '  (SILENT)' : '')
    )
    out.push(`      ${graph}`)
  }
  out.push('')
  out.push('PATTERNS — rows: note (frequency), instrument, volume; "off" is a note-off:')
  for (const p of patterns) {
    const sfx = !s.songs.some((x) => x.rows.some((r) => r.patterns.includes(p.n)))
    out.push(`  # ${p.n}  speed ${p.speed}, ${p.length} rows = ${p.ticks} ticks (${(p.ticks / 60).toFixed(2)} s)${sfx ? '  — not in any song (a sound effect)' : ''}`)
    const cells = p.rows.map((r) => {
      if (r.note === 0) return '...'
      if (r.note === 97) return 'off'
      if (r.note > 97) return `?${r.note}`
      return `${noteName(r.note)} ${Math.round(noteFrequency(r.note))}Hz i${r.inst.toString(16)} v${r.vol.toString(16)}`
    })
    for (let k = 0; k < cells.length; k += 4) {
      out.push('     ' + cells.slice(k, k + 4).map((c, j) => `${String(k + j).padStart(2)} ${c.padEnd(19)}`).join(' ').trimEnd())
    }
  }
  if (songs.length) {
    out.push('')
    out.push('SONGS — order rows: the pattern on each channel and how long the row lasts:')
    for (const song of songs) {
      out.push(
        `  song ${song.n}: rows ${song.start}-${song.end}, ${song.loop === null ? 'stops at the end' : `loops to row ${song.loop}`}; ` +
          `${song.ticks} ticks = ${(song.ticks / 60).toFixed(1)} s`
      )
      for (const r of song.rows) {
        const cells = r.patterns.map((p) => (p === null ? '--' : String(p).padStart(2, '0'))).join(' ')
        out.push(`     row ${String(r.row).padStart(2)}: ${cells}   ${r.ticks} ticks`)
      }
    }
  }
  out.push('')
  const warnings = showAll ? s.warnings : s.warnings.filter((w) => songs.some((x) => w.includes(`song ${x.n}`)) || patterns.some((p) => w.includes(`pattern ${p.n} `)))
  if (warnings.length === 0) out.push('no warnings')
  else {
    out.push(`WARNINGS (${warnings.length}):`)
    for (const w of warnings) out.push('  - ' + w)
  }
  return out.join('\n') + '\n'
}
