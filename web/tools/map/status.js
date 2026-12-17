// Words for the map tool's status line and brush panel. No DOM.

import { MAP_W, MAP_H, getTile, inMap, sheetBlockOf } from './ops.js'
import { screenOf } from './view.js'

/**
 * Two hex digits, upper case.
 * @param {number} n
 */
export function hex2(n) {
  return (n & 255).toString(16).toUpperCase().padStart(2, '0')
}

/**
 * The bits that are set in a flag byte, lowest first: 0x05 → [0, 2].
 * @param {number} byte
 * @returns {number[]}
 */
export function flagBits(byte) {
  const bits = []
  for (let bit = 0; bit < 8; bit++) if (byte & (1 << bit)) bits.push(bit)
  return bits
}

/**
 * What the status line says about the cell under the pointer.
 *
 * @param {Uint8Array} map
 * @param {Uint8Array} flags  256 bytes
 * @param {number | null} x   null when the pointer is not over the map view
 * @param {number | null} y
 * @returns {{ inside: boolean, cell: string, screen: string, sprite: string, flags: string, text: string }}
 */
export function describeCell(map, flags, x, y) {
  if (x === null || y === null || !inMap(x, y)) {
    const text = x === null ? 'Point at the map to see a tile' : 'Off the map'
    return { inside: false, cell: '', screen: '', sprite: '', flags: '', text }
  }
  const tile = getTile(map, x, y)
  const s = screenOf(x, y)
  const cell = `x ${x}  y ${y}`
  const screen = `screen ${s.sx},${s.sy} at ${s.cx},${s.cy}`
  const sprite = tile === 0 ? 'sprite 0 (empty)' : `sprite ${tile}`
  const byte = flags[tile] ?? 0
  const bits = flagBits(byte)
  const flagText = byte === 0 ? 'flags 00' : `flags ${hex2(byte)} (bit${bits.length > 1 ? 's' : ''} ${bits.join(' ')})`
  return { inside: true, cell, screen, sprite, flags: flagText, text: [cell, sprite, flagText, screen].join(' · ') }
}

/**
 * A rectangle in words: "4 × 3 at 10, 2".
 * @param {{ x: number, y: number, w: number, h: number } | null} rect
 */
export function describeRect(rect) {
  if (!rect) return ''
  return `${rect.w} × ${rect.h} at ${rect.x}, ${rect.y}`
}

/**
 * What the brush panel says about the brush.
 * @param {import('./ops.js').Brush} brush
 * @returns {string}
 */
export function describeBrush(brush) {
  if (brush.w === 1 && brush.h === 1) {
    const tile = brush.tiles[0]
    return tile === 0 ? 'Sprite 0: the empty tile (erases)' : `Sprite ${tile}`
  }
  const block = sheetBlockOf(brush)
  if (block) return `${brush.w} × ${brush.h} sprites from ${brush.tiles[0]}`
  return `${brush.w} × ${brush.h} tiles from the map`
}

/** The whole map, for messages. */
export const MAP_SIZE_TEXT = `${MAP_W} × ${MAP_H}`
