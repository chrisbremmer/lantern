// Lantern memory map and display constants.
// NORMATIVE DATA — see docs/spec/01-machine.md §1. Data only; isomorphic.

export const SCREEN_W = 192
export const SCREEN_H = 128
export const VRAM_STRIDE = 96 // bytes per screen row (2 pixels per byte)

export const SHEET_W = 128 // sprite sheet size in pixels
export const SHEET_H = 128
export const SHEET_STRIDE = 64
export const SPRITE_COUNT = 256
export const SPRITE_SIZE = 8

export const MAP_W = 128
export const MAP_H = 64

export const FONT_W = 6
export const FONT_H = 8

export const MEM = Object.freeze({
  VRAM: 0x0000,
  VRAM_SIZE: 0x3000,
  SPRITES: 0x3000,
  SPRITES_SIZE: 0x2000,
  MAP: 0x5000,
  MAP_SIZE: 0x2000,
  FLAGS: 0x7000,
  FLAGS_SIZE: 0x100,
  REGS: 0x7100,
  REGS_SIZE: 0x100,
  AUDIO: 0x7200,
  AUDIO_SIZE: 0xe00,
  PROGRAM: 0x8000,
  PROGRAM_SIZE: 0x8000,
})

export const REG = Object.freeze({
  PALETTE: 0x7100, // 16 × (R, G, B)
  REMAP: 0x7130, // 16 bytes
  KEY: 0x7140, // u8, 0xFF = none
  CAMERA_X: 0x7142, // i16
  CAMERA_Y: 0x7144, // i16
  CLIP_X: 0x7146,
  CLIP_Y: 0x7147,
  CLIP_W: 0x7148,
  CLIP_H: 0x7149,
  BTN0: 0x7150,
  BTN1: 0x7151,
  BTN0_PREV: 0x7152,
  BTN1_PREV: 0x7153,
  RNG: 0x7158, // u32
  FRAME: 0x715c, // u32
  APU_STATUS: 0x7160, // 4 × 8 bytes
  MUSIC_SONG: 0x7180,
  MUSIC_ROW: 0x7181,
  SAVE: 0x7190, // 16 × i32
})

export const SAVE_SLOTS = 16

// Audio data layout (docs/spec/03-audio.md §1)
export const AUDIO = Object.freeze({
  INSTRUMENTS: 0x7200,
  INSTRUMENT_COUNT: 16,
  INSTRUMENT_SIZE: 8,
  PATTERNS: 0x7280,
  PATTERN_COUNT: 48,
  PATTERN_SIZE: 66,
  PATTERN_ROWS: 32,
  ORDER: 0x7ee0,
  ORDER_ROWS: 64,
  SONGS: 0x7fe0,
  SONG_COUNT: 8,
  SONG_SIZE: 4,
  CHANNELS: 4,
  NOTE_OFF: 97,
  NONE: 0xff,
})

export const BUTTON = Object.freeze({ LEFT: 0, RIGHT: 1, UP: 2, DOWN: 3, A: 4, B: 5, START: 6 })

export const DEFAULT_SEED = 0x6c616e74

/** "Lantern-16", the default palette: 16 × [r, g, b]. */
export const DEFAULT_PALETTE = Object.freeze([
  [0x0d, 0x0b, 0x1a], // 0 night
  [0x2b, 0x21, 0x40], // 1 plum
  [0x4a, 0x3a, 0x6b], // 2 dusk
  [0x7b, 0x6a, 0xa0], // 3 lavender
  [0xc9, 0xc3, 0xd9], // 4 mist
  [0xff, 0xf8, 0xe7], // 5 paper
  [0xff, 0xd8, 0x66], // 6 lantern
  [0xff, 0x9e, 0x3d], // 7 flame
  [0xe8, 0x55, 0x3a], // 8 ember
  [0x9c, 0x2f, 0x4a], // 9 wine
  [0x5a, 0x3a, 0x2e], // 10 bark
  [0xa8, 0x70, 0x4a], // 11 clay
  [0x3f, 0xa6, 0x6b], // 12 moss
  [0x1f, 0x5c, 0x5a], // 13 deep teal
  [0x3b, 0x8f, 0xd9], // 14 sky
  [0x8f, 0xe0, 0xe8], // 15 ice
])

export const PALETTE_NAMES = Object.freeze([
  'night', 'plum', 'dusk', 'lavender', 'mist', 'paper', 'lantern', 'flame',
  'ember', 'wine', 'bark', 'clay', 'moss', 'deep teal', 'sky', 'ice',
])
