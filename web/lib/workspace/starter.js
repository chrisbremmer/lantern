// The cart behind "New cart": the same starter that `lantern new` writes, so the
// browser and the command line begin from one cart.
//
// src/host/starter.js is listed as a Node module, but it is pure text-building code
// with no imports, so it is reused here rather than copied. A unit test
// (tests/unit/web/workspace/starter.test.js) fails if it ever grows a Node dependency.

import { starterCart, titleFromName } from '../../../src/host/starter.js'

export { titleFromName }

/** The title a new cart gets until its author names it. */
export const NEW_CART_TITLE = 'Untitled'

/**
 * The text of a fresh cart for "New cart": a lantern you can walk around a small
 * room, with a sprite, a tile map, a flag, music and a sound effect, each used in
 * the simplest way that works. It builds and runs as it is.
 *
 * @param {{ title?: string, author?: string }} [opts]
 * @returns {string} cart text (docs/spec/06-cart.md §1)
 */
export function newCartText(opts = {}) {
  return starterCart({ title: opts.title ?? NEW_CART_TITLE, author: opts.author ?? '' })
}
