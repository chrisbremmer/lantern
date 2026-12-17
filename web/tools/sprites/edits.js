// The sprite editor's changes to the cart, each one workspace edit (one undo step).
// No DOM: tests drive these with a real Workspace in Node.

import { readRegion, writeRegion, blockFor, spritesInBlock } from './sheet.js'
import { grid } from './raster.js'

/**
 * @typedef {import('./raster.js').Grid} Grid
 * @typedef {ReturnType<typeof blockFor>} Block
 */

/**
 * The pixels of a block as they are in the cart now.
 * @param {{ cart: { sprites: Uint8Array } }} workspace
 * @param {Block} block
 * @returns {Grid}
 */
export function readBlock(workspace, block) {
  return grid(block.w, block.h, readRegion(workspace.cart.sprites, block.x, block.y, block.w, block.h))
}

/** "sprite 12" or "sprites 12–29" for undo labels. */
export function describeBlock(block) {
  const list = spritesInBlock(block)
  return list.length === 1 ? `sprite ${list[0]}` : `sprites ${list[0]}–${list[list.length - 1]}`
}

/**
 * Write a block of pixels to the cart as one undo step labelled "<label> on sprite N".
 * @param {any} workspace
 * @param {Block} block
 * @param {Grid} pixels  block.w × block.h
 * @param {string} label  e.g. 'Draw'
 * @returns {boolean} true when the cart changed
 */
export function writeBlock(workspace, block, pixels, label) {
  if (pixels.w !== block.w || pixels.h !== block.h) {
    throw new Error(`writeBlock: the pixels are ${pixels.w} × ${pixels.h} but the block is ${block.w} × ${block.h}`)
  }
  return workspace.edit('sprites', `${label} on ${describeBlock(block)}`, (cart) => {
    writeRegion(cart.sprites, block.x, block.y, block.w, block.h, pixels.data)
  })
}

/**
 * Turn one flag bit of a sprite on or off (one undo step).
 * @param {any} workspace
 * @param {number} sprite 0–255
 * @param {number} bit 0–7
 * @param {boolean} on
 * @returns {boolean} true when the cart changed
 */
export function setFlagBit(workspace, sprite, bit, on) {
  const mask = 1 << (bit & 7)
  return workspace.edit('flags', `${on ? 'Set' : 'Clear'} flag ${bit & 7} of sprite ${sprite & 255}`, (cart) => {
    const v = cart.flags[sprite & 255]
    cart.flags[sprite & 255] = on ? v | mask : v & ~mask
  })
}

/**
 * Set the whole flag byte of a sprite (one undo step).
 * @param {any} workspace
 * @param {number} sprite
 * @param {number} value 0–255
 */
export function setFlags(workspace, sprite, value) {
  return workspace.edit('flags', `Set the flags of sprite ${sprite & 255}`, (cart) => {
    cart.flags[sprite & 255] = value & 255
  })
}

/**
 * The block to show for sprite n at a selection size; re-exported for the view.
 */
export { blockFor }
