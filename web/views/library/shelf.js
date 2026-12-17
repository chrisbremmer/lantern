// The shelf's arithmetic and wording: how large the cartridges are, how many stand in
// a row, and what a card says about its game. No DOM.
//
// "Pixels are sacred" (docs/spec/08-web.md §4): a poster is shown at a scale that is a
// whole number of device pixels per console pixel, so the size of a cartridge follows
// from the display, not the other way round.

/** The console's screen, which a poster shows. */
export const POSTER_W = 192
export const POSTER_H = 128

/** Plastic on each side of a cartridge's window, in CSS pixels: padding plus border. */
export const CART_SIDE = 14

/** The narrowest and widest gap between cartridges. */
export const GAP_MIN = 24
export const GAP_MAX = 48
/** The widest gap on a shelf of several rows, which spreads to both edges of the page. */
export const GAP_FULL_MAX = 96

/** A poster is never smaller than 1× or larger than this many CSS pixels per console pixel. */
export const SCALE_MAX = 2

/** A hovered or focused card plays this many ticks beyond its poster frame: six seconds. */
export const PREVIEW_TICKS = 360

/**
 * @typedef {object} ShelfLayout
 * @property {number} scale      CSS pixels per console pixel of every poster
 * @property {number} posterW    CSS width of a poster
 * @property {number} posterH    CSS height of a poster
 * @property {number} cardWidth  CSS width of a cartridge
 * @property {number} columns    cartridges in a row (at least 1)
 * @property {number} gap        CSS pixels between cartridges
 * @property {number} titleWrap  characters of the console font (at 2×) that fit on a label line
 */

/**
 * The poster scales this display can show exactly, smallest first: every k / dpr
 * between 1 and SCALE_MAX for a whole number k of device pixels.
 * @param {number} dpr window.devicePixelRatio
 * @returns {number[]} never empty
 */
export function posterScales(dpr) {
  const ratio = Number.isFinite(dpr) && dpr > 0 ? dpr : 1
  const scales = []
  for (let k = Math.max(1, Math.ceil(ratio - 1e-9)); k / ratio <= SCALE_MAX + 1e-9; k++) scales.push(k / ratio)
  // A display zoomed far out (ratio below a half) has no exact scale up to the limit:
  // one device pixel per console pixel is then the best there is.
  if (scales.length === 0) scales.push(Math.max(1, Math.ceil(ratio)) / ratio)
  return scales
}

/**
 * Lay out the shelf: the largest cartridges that still stand three in a row (two when
 * there are only two cards), or failing that as many as fit.
 *
 * @param {object} o
 * @param {number} o.width   room for the shelf in CSS pixels
 * @param {number} [o.dpr]   window.devicePixelRatio; default 1
 * @param {number} [o.cards] cards on the shelf, the "New cart" card included; default 1
 * @returns {ShelfLayout}
 */
export function shelfLayout({ width, dpr = 1, cards = 1 }) {
  const room = Number.isFinite(width) && width > 0 ? width : 0
  const scales = posterScales(dpr)
  const cardWidthAt = (scale) => Math.round(POSTER_W * scale) + CART_SIDE * 2
  const columnsAt = (scale) => Math.floor((room + GAP_MIN) / (cardWidthAt(scale) + GAP_MIN))

  const wanted = Math.min(3, Math.max(1, Math.floor(cards)))
  let scale = null
  for (let need = wanted; need >= 1 && scale === null; need--) {
    for (let i = scales.length - 1; i >= 0; i--) {
      if (columnsAt(scales[i]) >= need) {
        scale = scales[i]
        break
      }
    }
  }
  // Narrower than one cartridge at the smallest scale: show it anyway and let it overflow.
  if (scale === null) scale = scales[0]

  const cardWidth = cardWidthAt(scale)
  const columns = Math.max(1, columnsAt(scale))
  const spare = room - columns * cardWidth
  // A shelf of several rows lines up with both edges of the page; a single short row
  // keeps its cartridges together at the left.
  const widest = cards > columns ? GAP_FULL_MAX : GAP_MAX
  const gap = columns > 1 ? Math.max(GAP_MIN, Math.min(widest, Math.floor(spare / (columns - 1)))) : GAP_MIN
  return {
    scale,
    posterW: Math.round(POSTER_W * scale),
    posterH: Math.round(POSTER_H * scale),
    cardWidth,
    columns,
    gap,
    // One character of the console font at 2× is 12 CSS pixels wide.
    titleWrap: Math.max(8, Math.floor(Math.round(POSTER_W * scale) / 12)),
  }
}

/**
 * "3 games" / "1 game" / "No games yet".
 * @param {number} count
 * @returns {string}
 */
export function shelfCount(count) {
  if (!(count > 0)) return 'No games yet'
  return count === 1 ? '1 game' : `${count} games`
}

/**
 * The line under a title: who made it.
 * @param {{ author?: string }} entry
 * @returns {string} '' when the cart names no author
 */
export function byline(entry) {
  const author = typeof entry?.author === 'string' ? entry.author.trim() : ''
  return author === '' ? '' : `by ${author}`
}

/**
 * What a broken cartridge says: a short heading for its window and a sentence for its
 * label, from a failed `library.game()` result or a poster run that stopped.
 *
 * @param {{ stage?: string, message?: string, errors?: object[] }} failure
 * @returns {{ heading: string, text: string, canRetry: boolean, canOpen: boolean }}
 *   `canRetry`: loading it again might work; `canOpen`: the studio can open the cart to fix it
 */
export function brokenCard(failure) {
  const stage = failure?.stage
  const message = typeof failure?.message === 'string' && failure.message !== '' ? failure.message : 'This cart could not be read.'
  if (stage === 'fetch' || stage === 'index') {
    return { heading: 'NOT FOUND', text: message, canRetry: true, canOpen: false }
  }
  if (stage === 'compile') {
    return { heading: 'DOES NOT BUILD', text: message, canRetry: false, canOpen: true }
  }
  if (stage === 'boot') {
    return { heading: 'DOES NOT START', text: message, canRetry: false, canOpen: true }
  }
  return { heading: 'DAMAGED CART', text: message, canRetry: false, canOpen: typeof failure?.text === 'string' }
}

/**
 * A note for a card whose game stops by itself before its poster frame.
 * @param {{ name: string } | null} fault
 * @param {number} tick the tick the run stopped on
 * @returns {string} '' when there is nothing to say
 */
export function faultNote(fault, tick) {
  if (!fault) return ''
  return `Stops with ${fault.name} after ${tick} ${tick === 1 ? 'tick' : 'ticks'}.`
}
