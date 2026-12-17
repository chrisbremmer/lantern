// Differential tests: thousands of seeded random graphics calls, each run on the real
// Gpu and on the reference model (model.js), with the whole 64 KB of RAM compared after
// every call. A failure prints a script that reproduces it (see harness.js).
//
// Arguments use the full 32-bit range, including the corners that
// docs/spec/02-graphics.md leaves open and notes/issues/gpu-reconcile.md settles:
//  - every `coord`-kind argument is clamped to 16 bits: positions, and also the sizes
//    of fill/rect and the radii of disc/ring;
//  - only arguments are clamped: tiles() cells and print's pen may pass 32767;
//  - print() returns clamp(x) + 6 per character on the last line.
import { test } from 'node:test'
import { SCREEN_W, SCREEN_H, MAP_W, MAP_H, MEM } from '../../../src/spec/memory.js'
import { clamp16 } from './model.js'
import {
  call,
  poke,
  pokeCamera,
  pokeClip,
  pokeRemap,
  pokeKey,
  randomBytes,
  randomPixels,
  differential,
} from './harness.js'

const INT_MIN = -2147483648
const INT_MAX = 2147483647
const EDGE_INTS = [-1, 0, 1, 15, 16, 17, 127, 128, 191, 192, 255, 256, 32767, 32768, -32768, -32769, 65535, 65536, INT_MAX, INT_MIN]

// ---- random ingredients ----------------------------------------------------------

/** Any 32-bit integer, biased towards small values and boundaries. */
function wildInt(rng) {
  const roll = rng.int(0, 9)
  if (roll < 4) return rng.int(-20, 300)
  if (roll < 6) return rng.int(-70000, 70000)
  if (roll < 8) return rng.pick(EDGE_INTS)
  return rng.int(INT_MIN, INT_MAX)
}

function colour(rng) {
  return rng.chance(0.9) ? rng.int(0, 15) : rng.pick([-1, 16, 0x17, 255, 256, -16, INT_MIN, INT_MAX, rng.int(INT_MIN, INT_MAX)])
}

function cameraValue(rng, screenSize) {
  const roll = rng.int(0, 99)
  if (roll < 45) return 0
  if (roll < 75) return rng.int(-40, 40)
  if (roll < 85) return rng.int(-500, 500)
  return rng.pick([-32768, 32767, 32767 - rng.int(0, screenSize), -32768 + rng.int(0, 12), 32767 - screenSize - rng.int(0, 40)])
}

/**
 * A position along one axis. `lo … hi` is the part of the screen (in screen
 * coordinates) where a pixel would be visible; `cam` turns it into logical coordinates.
 * Mostly lands inside or just around that window; sometimes far away, at the 16-bit
 * limits, or beyond them (to be clamped).
 */
function position(rng, cam, lo, hi) {
  const roll = rng.int(0, 99)
  if (roll < 72) return cam + rng.int(lo, hi)
  if (roll < 83) return cam + rng.int(lo - 24, hi + 24)
  if (roll < 88) return cam + rng.int(-400, 600)
  if (roll < 92) return rng.pick([-32768, -32767, 32766, 32767, 0, -1])
  if (roll < 95) return rng.int(-32768, 32767)
  return rng.pick([
    32768,
    40000,
    65535,
    65536,
    65536 + rng.int(lo, hi), // would land on screen if the value wrapped to 16 bits
    cam + 65536 + rng.int(lo, hi),
    cam - 65536 + rng.int(lo, hi),
    -32769,
    -40000,
    -65536,
    INT_MAX,
    INT_MIN,
    rng.int(INT_MIN, INT_MAX),
  ])
}

/** The whole screen as a window for position(). */
const FULL = Object.freeze({ x0: 0, x1: SCREEN_W - 1, y0: 0, y1: SCREEN_H - 1 })

function size(rng) {
  const roll = rng.int(0, 99)
  if (roll < 55) return rng.int(1, 40)
  if (roll < 70) return rng.int(-3, 3)
  if (roll < 85) return rng.int(40, 260)
  if (roll < 93) return rng.int(1000, 32767)
  if (roll < 96) return rng.pick([32767, -32768, 0, -1, 30000])
  // beyond 16 bits: clamped to 32767 (or to −32768, which draws nothing), never wrapped
  return rng.pick([32768, 32769, 40000, 65535, 65536, 65537, 65536 + rng.int(1, 40), 100000, INT_MAX, -32769, -65535, -65536, INT_MIN, rng.int(INT_MIN, INT_MAX)])
}

function radius(rng) {
  const roll = rng.int(0, 99)
  if (roll < 50) return rng.int(0, 12)
  if (roll < 70) return rng.int(13, 80)
  if (roll < 80) return rng.int(-3, 0)
  if (roll < 90) return rng.int(81, 400)
  if (roll < 96) return rng.pick([32767, 30000, 1000, 5000, -32768, 181, 182, 23170, 23171])
  // beyond 16 bits: clamped to 32767 (or to −32768, which draws nothing), never wrapped
  return rng.pick([32768, 40000, 46341, 65535, 65536, 65536 + rng.int(0, 12), INT_MAX, -32769, -65536, INT_MIN, rng.int(INT_MIN, INT_MAX)])
}

/**
 * The state every drawing case starts from, written straight into the registers
 * (which is what the hardware reads): background, remap, key, camera, clip.
 */
function scene(rng, { sprites = false, noise = 0 } = {}) {
  const steps = []
  const bg = rng.int(0, 15)
  if (rng.chance(noise)) {
    steps.push(randomPixels(MEM.VRAM, MEM.VRAM_SIZE, rng.next(), 0, 'random screen contents'))
  } else {
    steps.push(call('clear', bg))
  }

  // REMAP
  const remap = Array.from({ length: 16 }, (_, i) => i)
  const remapRoll = rng.int(0, 99)
  if (remapRoll >= 50 && remapRoll < 80) {
    for (let n = rng.int(1, 4); n > 0; n--) remap[rng.int(0, 15)] = rng.int(0, 15)
  } else if (remapRoll >= 80 && remapRoll < 95) {
    for (let i = 0; i < 16; i++) remap[i] = rng.int(0, 15)
  } else if (remapRoll >= 95) {
    for (let i = 0; i < 16; i++) remap[i] = rng.int(0, 255) // poked garbage: only the low nibble counts
  }
  if (remapRoll >= 50) steps.push(pokeRemap(remap))

  // KEY (only matters to sprites and tiles)
  if (sprites) {
    const keyRoll = rng.int(0, 99)
    if (keyRoll >= 50 && keyRoll < 70) steps.push(pokeKey(0xff))
    else if (keyRoll >= 70 && keyRoll < 95) steps.push(pokeKey(rng.int(0, 15)))
    else if (keyRoll >= 95) steps.push(pokeKey(rng.int(16, 254))) // matches no colour: nothing is transparent
  }

  // CAMERA
  const camX = cameraValue(rng, SCREEN_W - 1)
  const camY = cameraValue(rng, SCREEN_H - 1)
  if (camX !== 0 || camY !== 0) steps.push(pokeCamera(camX, camY))

  // CLIP, and the window of the screen that stays visible under it
  let clip = [0, 0, SCREEN_W, SCREEN_H]
  const clipRoll = rng.int(0, 99)
  if (clipRoll >= 50 && clipRoll < 85) {
    const x = rng.int(0, SCREEN_W - 1)
    const y = rng.int(0, SCREEN_H - 1)
    clip = [x, y, rng.int(1, SCREEN_W - x), rng.int(1, SCREEN_H - y)]
  } else if (clipRoll >= 85 && clipRoll < 92) {
    clip = [rng.int(0, SCREEN_W), rng.int(0, SCREEN_H), rng.int(0, 2), rng.int(0, 2)]
  } else if (clipRoll >= 92) {
    // poked bytes may describe a rectangle that sticks out of the screen
    clip = [rng.int(0, 255), rng.int(0, 255), rng.int(0, 255), rng.int(0, 255)]
  }
  if (clipRoll >= 50) steps.push(pokeClip(...clip))
  let win = { x0: clip[0], x1: Math.min(clip[0] + clip[2], SCREEN_W) - 1, y0: clip[1], y1: Math.min(clip[1] + clip[3], SCREEN_H) - 1 }
  if (win.x1 < win.x0 || win.y1 < win.y0) win = FULL // nothing is visible anyway

  // a drawing colour that shows against the background where possible
  let c = colour(rng)
  for (let tries = 0; tries < 8 && (remap[c & 15] & 15) === bg; tries++) c = rng.int(0, 15)

  const x = () => position(rng, camX, win.x0, win.x1)
  const y = () => position(rng, camY, win.y0, win.y1)
  return { steps, camX, camY, c, win, x, y }
}

/** Random sprite sheet, map and flags. */
function assets(rng, steps) {
  steps.push(randomPixels(MEM.SPRITES, MEM.SPRITES_SIZE, rng.next(), rng.pick([0, 0.3, 0.6]), 'sprite sheet'))
  steps.push(randomBytes(MEM.MAP, MEM.MAP_SIZE, rng.next(), rng.pick([0.1, 0.4, 0.8]), 'tile map'))
  steps.push(randomBytes(MEM.FLAGS, MEM.FLAGS_SIZE, rng.next(), 0.25, 'sprite flags'))
}

// ---- one generator per primitive ------------------------------------------------------

function plotCase(rng) {
  const s = scene(rng)
  s.steps.push(call('plot', s.x(), s.y(), s.c))
  return s.steps
}

function pointCase(rng) {
  const s = scene(rng, { noise: 1 })
  for (let i = 0; i < 4; i++) s.steps.push(call('point', s.x(), s.y()))
  return s.steps
}

function lineCase(rng) {
  const s = scene(rng)
  const x0 = s.x()
  const y0 = s.y()
  let x1 = s.x()
  let y1 = s.y()
  const shape = rng.int(0, 19)
  if (shape === 0 || shape === 1) y1 = y0 // horizontal
  if (shape === 2 || shape === 3) x1 = x0 // vertical
  if (shape === 4) {
    x1 = x0
    y1 = y0
  }
  if (shape === 5) {
    // short, so the stepping rule decides every pixel
    x1 = x0 + rng.int(-9, 9)
    y1 = y0 + rng.int(-9, 9)
  }
  s.steps.push(call('line', x0, y0, x1, y1, s.c))
  return s.steps
}

function boxCase(name) {
  return (rng) => {
    const s = scene(rng)
    let x = s.x()
    let y = s.y()
    const w = size(rng)
    const h = size(rng)
    // sometimes put the far corner on screen instead of the near one (the far corner
    // the size as given would have: for a size beyond 16 bits the clamped rectangle
    // must then stop short of the screen)
    if (rng.chance(0.2) && w > 0) x = s.camX + rng.int(s.win.x0, s.win.x1) - (w - 1)
    if (rng.chance(0.2) && h > 0) y = s.camY + rng.int(s.win.y0, s.win.y1) - (h - 1)
    s.steps.push(call(name, x, y, w, h, s.c))
    return s.steps
  }
}

function roundCase(name) {
  return (rng) => {
    const s = scene(rng)
    const r = radius(rng)
    let x = s.x()
    let y = s.y()
    if (r > 40 && rng.chance(0.5)) {
      // put the edge of a big circle on screen, where the inequality is decided
      if (rng.chance(0.5)) x = s.camX + rng.int(s.win.x0, s.win.x1) + rng.pick([-r, r])
      else y = s.camY + rng.int(s.win.y0, s.win.y1) + rng.pick([-r, r])
    }
    s.steps.push(call(name, x, y, r, s.c))
    return s.steps
  }
}

function spriteArgs(rng, camX, camY, win = FULL) {
  const n = rng.chance(0.85) ? rng.int(0, 255) : rng.pick([-1, 256, 511, 1000, -256, 255 + 256 * rng.int(1, 9), rng.int(INT_MIN, INT_MAX)])
  const flip = rng.chance(0.8) ? rng.int(0, 3) : rng.pick([4, 5, 6, 7, -1, -2, 255, 257, 0x102])
  const blocks = () => {
    const roll = rng.int(0, 99)
    if (roll < 60) return 1
    if (roll < 85) return rng.int(1, 4)
    if (roll < 92) return rng.int(-1, 0)
    if (roll < 97) return rng.int(5, 20)
    return rng.pick([32767, 1000, 4096, 17, 16])
  }
  const w = blocks()
  const h = blocks()
  // aim the block, not just its corner, at the visible window
  let x = position(rng, camX, win.x0, win.x1) - rng.int(0, 7)
  let y = position(rng, camY, win.y0, win.y1) - rng.int(0, 7)
  // a flipped block puts the sheet's pixels at its far side: aim that side at the screen
  if (flip & 1 && w > 2 && rng.chance(0.7)) x = camX + rng.int(win.x0, win.x1) - (8 * w - 1) + rng.int(0, 40)
  if (flip & 2 && h > 2 && rng.chance(0.7)) y = camY + rng.int(win.y0, win.y1) - (8 * h - 1) + rng.int(0, 40)
  return [n, x, y, flip, w, h]
}

function spriteCase(rng) {
  const s = scene(rng, { sprites: true, noise: 0.25 })
  assets(rng, s.steps)
  s.steps.push(call('sprite', ...spriteArgs(rng, s.camX, s.camY, s.win)))
  return s.steps
}

function tilesArgs(rng, camX, camY, win = FULL) {
  const cell = (limit) => {
    const roll = rng.int(0, 99)
    if (roll < 70) return rng.int(-2, limit - 1)
    if (roll < 85) return rng.int(-20, limit + 12)
    if (roll < 95) return rng.int(limit - 28, limit - 1)
    return rng.pick([-32768, 32767, 65536, -65536, limit, -1, 256, INT_MAX, INT_MIN])
  }
  const count = () => {
    const roll = rng.int(0, 99)
    if (roll < 35) return rng.int(1, 6)
    if (roll < 72) return rng.int(7, 30)
    if (roll < 80) return rng.int(-2, 0)
    if (roll < 90) return rng.int(31, 200)
    return rng.pick([32767, 1000, 128, 64, 129, 65, 30000])
  }
  const maskRoll = rng.int(0, 99)
  const mask = maskRoll < 70 ? 0 : maskRoll < 87 ? 1 << rng.int(0, 7) : maskRoll < 95 ? rng.int(1, 255) : rng.pick([256, -1, 0x101, INT_MIN, 0xff00])

  // Cells whose pixel position passes 32767 are included on purpose (a camera at the
  // end of the range puts them on screen): they keep their 8-pixel spacing.
  const mx = cell(MAP_W)
  const my = cell(MAP_H)
  const w = count()
  const h = count()
  const x = position(rng, camX, win.x0, win.x1) - rng.int(0, 24)
  const y = position(rng, camY, win.y0, win.y1) - rng.int(0, 24)
  return [mx, my, x, y, w, h, mask]
}

function tilesCase(rng) {
  const s = scene(rng, { sprites: true, noise: 0.25 })
  assets(rng, s.steps)
  s.steps.push(call('tiles', ...tilesArgs(rng, s.camX, s.camY, s.win)))
  return s.steps
}

function text(rng) {
  const length = rng.chance(0.9) ? rng.int(0, 12) : rng.int(30, 80)
  let out = ''
  for (let i = 0; i < length; i++) {
    const roll = rng.int(0, 99)
    if (roll < 75) out += String.fromCharCode(rng.int(32, 126))
    else if (roll < 85) out += '\n'
    else out += String.fromCharCode(rng.pick([0, 1, 9, 11, 13, 31, 127, 128, 160, 255, rng.int(0, 31), rng.int(127, 255)]))
  }
  return out
}

function printCase(rng) {
  const s = scene(rng)
  s.steps.push(call('print', text(rng), s.x() - rng.int(0, 20), s.y() - rng.int(0, 7), s.c))
  return s.steps
}

// ---- state calls with any arguments at all ----------------------------------------------

function clipArgs(rng) {
  for (;;) {
    const args = [wildInt(rng), wildInt(rng), wildInt(rng), wildInt(rng)]
    // x + w and y + h stay inside 32 bits here; the overflow case has its own test.
    const sumX = args[0] + args[2]
    const sumY = args[1] + args[3]
    if (sumX >= INT_MIN && sumX <= INT_MAX && sumY >= INT_MIN && sumY <= INT_MAX) return args
  }
}

function stateCall(rng) {
  switch (rng.int(0, 9)) {
    case 0:
      return call('camera', wildInt(rng), wildInt(rng))
    case 1:
      return call('clip', ...clipArgs(rng))
    case 2:
      return call('remap', wildInt(rng), wildInt(rng))
    case 3:
      return call('key', wildInt(rng))
    case 4:
      return call('palette', wildInt(rng), wildInt(rng), wildInt(rng), wildInt(rng))
    case 5:
      return call('tileSet', mapCell(rng, MAP_W), mapCell(rng, MAP_H), wildInt(rng))
    case 6:
      return call('tile', mapCell(rng, MAP_W), mapCell(rng, MAP_H))
    case 7:
      return call('flagSet', wildInt(rng), wildInt(rng))
    case 8:
      return call('flag', wildInt(rng))
    default:
      return call('plot', rng.int(-4, SCREEN_W + 4), rng.int(-4, SCREEN_H + 4), rng.int(0, 15))
  }
}

function mapCell(rng, limit) {
  const roll = rng.int(0, 9)
  if (roll < 6) return rng.int(0, limit - 1)
  if (roll < 8) return rng.int(-3, limit + 3)
  return wildInt(rng)
}

function stateCase(rng) {
  const steps = [
    randomBytes(MEM.MAP, MEM.MAP_SIZE, rng.next(), 0.5, 'tile map'),
    randomBytes(MEM.FLAGS, MEM.FLAGS_SIZE, rng.next(), 0.25, 'sprite flags'),
  ]
  for (let i = 0; i < 12; i++) steps.push(stateCall(rng))
  return steps
}

// ---- everything together, state set through the Gpu's own methods ------------------------

function mixedCase(rng) {
  const steps = [call('clear', rng.int(0, 15))]
  assets(rng, steps)
  let camX = 0
  let camY = 0
  const px = () => position(rng, camX, 0, SCREEN_W - 1)
  const py = () => position(rng, camY, 0, SCREEN_H - 1)
  for (let i = 0; i < 28; i++) {
    switch (rng.int(0, 17)) {
      case 0: {
        camX = clamp16(cameraValue(rng, SCREEN_W - 1))
        camY = clamp16(cameraValue(rng, SCREEN_H - 1))
        steps.push(call('camera', camX, camY))
        break
      }
      case 1:
        steps.push(
          rng.chance(0.3)
            ? call('clip', 0, 0, SCREEN_W, SCREEN_H)
            : call('clip', rng.int(-20, 180), rng.int(-20, 120), rng.int(-5, 220), rng.int(-5, 150))
        )
        break
      case 2:
        steps.push(rng.chance(0.25) ? call('remap', -1, 0) : call('remap', rng.int(0, 15), rng.int(0, 15)))
        break
      case 3:
        steps.push(call('key', rng.pick([0, 0, -1, rng.int(0, 15)])))
        break
      case 4:
        steps.push(call('plot', px(), py(), colour(rng)))
        break
      case 5:
        steps.push(call('point', px(), py()))
        break
      case 6:
      case 7:
        steps.push(call('line', px(), py(), px(), py(), colour(rng)))
        break
      case 8:
        steps.push(call('fill', px(), py(), size(rng), size(rng), colour(rng)))
        break
      case 9:
        steps.push(call('rect', px(), py(), size(rng), size(rng), colour(rng)))
        break
      case 10:
        steps.push(call('disc', px(), py(), radius(rng), colour(rng)))
        break
      case 11:
        steps.push(call('ring', px(), py(), radius(rng), colour(rng)))
        break
      case 12:
      case 13:
        steps.push(call('sprite', ...spriteArgs(rng, camX, camY)))
        break
      case 14:
        steps.push(call('tiles', ...tilesArgs(rng, camX, camY)))
        break
      case 15:
        steps.push(call('print', text(rng), px(), py(), colour(rng)))
        break
      case 16:
        steps.push(call('tileSet', rng.int(-2, MAP_W + 1), rng.int(-2, MAP_H + 1), rng.int(0, 300)))
        steps.push(call('flagSet', rng.int(0, 255), rng.int(0, 255)))
        break
      default:
        steps.push(poke(MEM.SPRITES + rng.int(0, MEM.SPRITES_SIZE - 1), [rng.int(0, 255)], 'one sheet byte'))
        if (rng.chance(0.15)) steps.push(call('clear', colour(rng)))
    }
  }
  return steps
}

// ---- the suites -------------------------------------------------------------------------

test('differential: plot — 1500 random pixels through camera, clip and remap', () => {
  differential('plot', 0x0a11ce01, 1500, plotCase)
})

test('differential: point — 4000 random reads of a random screen', () => {
  differential('point', 0x0a11ce02, 1000, pointCase)
})

test('differential: line — 1500 random lines, near and far, clamped ends included', () => {
  differential('line', 0x0a11ce03, 1500, lineCase)
})

test('differential: fill — 1500 random rectangles: zero, negative, huge and beyond-16-bit sizes included', () => {
  differential('fill', 0x0a11ce04, 1500, boxCase('fill'))
})

test('differential: rect — 1500 random outlines', () => {
  differential('rect', 0x0a11ce05, 1500, boxCase('rect'))
})

test('differential: disc — 1200 random discs, any 32-bit radius', () => {
  differential('disc', 0x0a11ce06, 1200, roundCase('disc'))
})

test('differential: ring — 1200 random rings', () => {
  differential('ring', 0x0a11ce07, 1200, roundCase('ring'))
})

test('differential: sprite — 2500 random sprites: every flip, block sizes, key and remap, random sheets', () => {
  differential('sprite', 0x0a11ce08, 2500, spriteCase)
})

test('differential: tiles — 1200 random map regions with random maps, flags and masks, cells past 32767 included', () => {
  differential('tiles', 0x0a11ce09, 1200, tilesCase)
})

test('differential: print — 1000 random strings with newlines and codes outside 32–126, at any 32-bit position', () => {
  differential('print', 0x0a11ce0a, 1000, printCase)
})

test('differential: state — 3600 random camera/clip/remap/key/palette/tile/flag calls with any arguments', () => {
  differential('state', 0x0a11ce0b, 300, stateCase)
})

test('differential: mixed — 150 scenes of 28 calls each, state set through the Gpu itself', () => {
  differential('mixed scene', 0x0a11ce0c, 150, mixedCase)
})
