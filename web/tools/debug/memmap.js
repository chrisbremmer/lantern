// The 64 KB address space for people: which region an address is in, what the byte
// there means (01-machine.md §1, 03-audio.md §1), and reading an address someone typed.
// No DOM.

import { MEM, REG, AUDIO, VRAM_STRIDE, SHEET_STRIDE, MAP_W } from '../../../src/spec/memory.js'
import { hex4, parseInteger } from './types.js'

/**
 * @typedef {{ id: string, name: string, start: number, end: number, about: string }} Region
 */

/** The seven regions of the memory map, in address order. @type {Region[]} */
export const REGIONS = Object.freeze([
  { id: 'vram', name: 'VRAM', start: MEM.VRAM, end: MEM.VRAM + MEM.VRAM_SIZE, about: 'Screen, 192 × 128 at 4 bits per pixel' },
  { id: 'sprites', name: 'SPRITES', start: MEM.SPRITES, end: MEM.SPRITES + MEM.SPRITES_SIZE, about: 'Sprite sheet, 128 × 128 at 4 bits per pixel' },
  { id: 'map', name: 'MAP', start: MEM.MAP, end: MEM.MAP + MEM.MAP_SIZE, about: 'Tile map, 128 × 64, one byte per tile' },
  { id: 'flags', name: 'FLAGS', start: MEM.FLAGS, end: MEM.FLAGS + MEM.FLAGS_SIZE, about: 'One flag byte per sprite' },
  { id: 'regs', name: 'REGS', start: MEM.REGS, end: MEM.REGS + MEM.REGS_SIZE, about: 'Hardware registers' },
  { id: 'audio', name: 'AUDIO', start: MEM.AUDIO, end: MEM.AUDIO + MEM.AUDIO_SIZE, about: 'Instruments, patterns, order list, songs' },
  { id: 'program', name: 'PROGRAM', start: MEM.PROGRAM, end: MEM.PROGRAM + MEM.PROGRAM_SIZE, about: 'Program data: globals, strings, free RAM' },
])

/** Hardware registers by address: [address, size, name]. */
const REGISTERS = [
  [REG.PALETTE, 48, 'PALETTE'],
  [REG.REMAP, 16, 'REMAP'],
  [REG.KEY, 1, 'KEY'],
  [REG.CAMERA_X, 2, 'CAMERA_X'],
  [REG.CAMERA_Y, 2, 'CAMERA_Y'],
  [REG.CLIP_X, 1, 'CLIP_X'],
  [REG.CLIP_Y, 1, 'CLIP_Y'],
  [REG.CLIP_W, 1, 'CLIP_W'],
  [REG.CLIP_H, 1, 'CLIP_H'],
  [REG.BTN0, 1, 'BTN0'],
  [REG.BTN1, 1, 'BTN1'],
  [REG.BTN0_PREV, 1, 'BTN0_PREV'],
  [REG.BTN1_PREV, 1, 'BTN1_PREV'],
  [REG.RNG, 4, 'RNG'],
  [REG.FRAME, 4, 'FRAME'],
  [REG.APU_STATUS, 32, 'APU_STATUS'],
  [REG.MUSIC_SONG, 1, 'MUSIC_SONG'],
  [REG.MUSIC_ROW, 1, 'MUSIC_ROW'],
  [REG.SAVE, 64, 'SAVE'],
]

const RGB = ['r', 'g', 'b']
const INSTRUMENT_FIELDS = ['wave', 'attack', 'decay', 'sustain', 'release', 'vibrato', 'vibspeed', 'sweep']
const STATUS_FIELDS = ['wave', 'level', 'freq lo', 'freq hi', 'pattern', 'row', 'instrument', 'flags']
const SONG_FIELDS = ['start', 'end', 'loop', 'reserved']

/** @param {number} addr @returns {Region} */
export function regionAt(addr) {
  const a = addr & 0xffff
  for (const r of REGIONS) if (a >= r.start && a < r.end) return r
  return REGIONS[REGIONS.length - 1]
}

/**
 * What the byte at an address is: "VRAM · pixels (10, 3)–(11, 3)", "REGS · PALETTE 2.g",
 * "AUDIO · pattern 4 row 7 note", "PROGRAM · ships[2].x".
 * @param {number} addr
 * @param {import('./types.js').Values | null} [values]  the program's globals
 * @returns {{ region: Region, detail: string }}
 */
export function describeAddress(addr, values = null) {
  const a = addr & 0xffff
  const region = regionAt(a)
  const off = a - region.start
  let detail = ''
  switch (region.id) {
    case 'vram': {
      const y = Math.floor(off / VRAM_STRIDE)
      const x = (off % VRAM_STRIDE) * 2
      detail = `pixels (${x}, ${y}) and (${x + 1}, ${y})`
      break
    }
    case 'sprites': {
      const sy = Math.floor(off / SHEET_STRIDE)
      const sx = (off % SHEET_STRIDE) * 2
      detail = `sprite ${(sy >> 3) * 16 + (sx >> 3)}, row ${sy & 7}`
      break
    }
    case 'map':
      detail = `tile (${off % MAP_W}, ${Math.floor(off / MAP_W)})`
      break
    case 'flags':
      detail = `flags of sprite ${off}`
      break
    case 'regs': {
      const reg = REGISTERS.find(([start, size]) => a >= start && a < start + size)
      if (!reg) detail = 'reserved'
      else {
        const [start, size, name] = reg
        const i = a - start
        if (name === 'PALETTE') detail = `PALETTE ${Math.floor(i / 3)}.${RGB[i % 3]}`
        else if (name === 'REMAP') detail = `REMAP ${i}`
        else if (name === 'APU_STATUS') detail = `channel ${i >> 3} ${STATUS_FIELDS[i & 7]}`
        else if (name === 'SAVE') detail = `SAVE slot ${i >> 2}`
        else detail = size > 1 && i > 0 ? `${name}+${i}` : name
      }
      break
    }
    case 'audio': {
      if (a < AUDIO.PATTERNS) {
        const i = a - AUDIO.INSTRUMENTS
        detail = `instrument ${i >> 3} ${INSTRUMENT_FIELDS[i & 7]}`
      } else if (a < AUDIO.ORDER) {
        const i = a - AUDIO.PATTERNS
        const p = Math.floor(i / AUDIO.PATTERN_SIZE)
        const b = i % AUDIO.PATTERN_SIZE
        detail = b === 0 ? `pattern ${p} speed` : b === 1 ? `pattern ${p} length` : `pattern ${p} row ${(b - 2) >> 1} ${(b & 1) === 0 ? 'note' : 'instrument/volume'}`
      } else if (a < AUDIO.SONGS) {
        const i = a - AUDIO.ORDER
        detail = `order row ${i >> 2} channel ${i & 3}`
      } else {
        const i = a - AUDIO.SONGS
        detail = `song ${i >> 2} ${SONG_FIELDS[i & 3]}`
      }
      break
    }
    default: {
      const name = values?.symbolize(a)
      if (name) detail = name
      else if (values && a >= values.globalsEnd) detail = 'strings and free RAM'
      else detail = ''
    }
  }
  return { region, detail }
}

/**
 * Read an address someone typed: "0x7150", "7150h", "$7150", "28944", a region name
 * ("map"), a register ("FRAME"), or a global ("ships[2].x").
 * @param {string} text
 * @param {import('./types.js').Values | null} [values]
 * @param {Uint8Array} [ram]  to follow refs in a global's path
 * @returns {{ ok: true, addr: number, what: string } | { ok: false, error: string }}
 */
export function parseAddress(text, values = null, ram = new Uint8Array(65536)) {
  const t = String(text ?? '').trim()
  if (t === '') return { ok: false, error: 'Type an address such as 0x8000, a region such as MAP, or the name of a global.' }
  let n = parseInteger(t.replace(/_/g, ''))
  if (n === null && /^\$[0-9a-f]+$/i.test(t)) n = parseInt(t.slice(1), 16)
  if (n === null && /^[0-9a-f]+h$/i.test(t)) n = parseInt(t.slice(0, -1), 16)
  if (n !== null) {
    if (n < 0 || n > 0xffff) return { ok: false, error: `${t} is outside the 64 KB address space (0x0000 to 0xFFFF).` }
    return { ok: true, addr: n, what: hex4(n) }
  }
  const upper = t.toUpperCase()
  const region = REGIONS.find((r) => r.name === upper)
  if (region) return { ok: true, addr: region.start, what: region.name }
  const reg = REGISTERS.find(([, , name]) => name === upper)
  if (reg) return { ok: true, addr: reg[0], what: reg[2] }
  if (values) {
    const at = values.resolve(ram, t)
    if (at.ok) return { ok: true, addr: at.addr, what: at.path }
    if (values.byName.has(/^[A-Za-z_]\w*/.exec(t)?.[0] ?? '')) return at
  }
  return { ok: false, error: `"${t}" is not an address, a region (VRAM, SPRITES, MAP, FLAGS, REGS, AUDIO, PROGRAM), a register or a global of this program.` }
}

/**
 * Names of the things that start inside [start, end): a region, registers, sprites,
 * instruments and patterns, globals. For the label column of the memory viewer.
 * @param {number} start
 * @param {number} end
 * @param {import('./types.js').Values | null} [values]
 * @returns {string[]}
 */
export function labelsInRange(start, end, values = null) {
  const out = []
  for (const r of REGIONS) if (r.start >= start && r.start < end) out.push(r.name)
  const region = regionAt(start)
  if (region.id === 'regs') {
    for (const [addr, , name] of REGISTERS) if (addr >= start && addr < end) out.push(name)
  } else if (region.id === 'sprites') {
    // Sprite rows: a sheet row of 8 sprites spans 8 pixel rows of 64 bytes.
    const off = start - MEM.SPRITES
    if (off % (SHEET_STRIDE * 8) === 0) out.push(`sprites ${(off / (SHEET_STRIDE * 8)) * 16}–${(off / (SHEET_STRIDE * 8)) * 16 + 15}`)
  } else if (region.id === 'map') {
    const off = start - MEM.MAP
    if (off % MAP_W === 0) out.push(`row ${off / MAP_W}`)
  } else if (region.id === 'vram') {
    const off = start - MEM.VRAM
    if (off % VRAM_STRIDE === 0) out.push(`y ${off / VRAM_STRIDE}`)
    else if (Math.floor(off / VRAM_STRIDE) !== Math.floor((end - 1 - MEM.VRAM) / VRAM_STRIDE)) out.push(`y ${Math.floor((end - 1 - MEM.VRAM) / VRAM_STRIDE)}`)
  } else if (region.id === 'audio') {
    for (let a = start; a < end; a++) {
      if (a >= AUDIO.INSTRUMENTS && a < AUDIO.PATTERNS && (a - AUDIO.INSTRUMENTS) % AUDIO.INSTRUMENT_SIZE === 0) out.push(`instrument ${(a - AUDIO.INSTRUMENTS) / AUDIO.INSTRUMENT_SIZE}`)
      else if (a >= AUDIO.PATTERNS && a < AUDIO.ORDER && (a - AUDIO.PATTERNS) % AUDIO.PATTERN_SIZE === 0) out.push(`pattern ${(a - AUDIO.PATTERNS) / AUDIO.PATTERN_SIZE}`)
      else if (a === AUDIO.ORDER) out.push('order list')
      else if (a === AUDIO.SONGS) out.push('songs')
    }
  } else if (region.id === 'program' && values) {
    for (const g of values.globals) if (g.addr >= start && g.addr < end) out.push(g.name)
    if (values.globalsEnd >= start && values.globalsEnd < end && values.globalsEnd > MEM.PROGRAM) out.push('strings')
  }
  return out
}
