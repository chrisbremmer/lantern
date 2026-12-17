// Integer pixel scaling. No DOM.
//
// "Pixels are sacred" (docs/spec/08-web.md §4): one source pixel must cover a whole
// number of *device* pixels, or some rows and columns come out fatter than others.
// On a 2× display a CSS pixel is two device pixels, so the CSS size of a canvas may be
// a multiple of half a source pixel and still be exact.

/**
 * @typedef {object} PixelFit
 * @property {number} scale      device pixels per source pixel (an integer ≥ 1)
 * @property {number} cssScale   CSS pixels per source pixel (scale / dpr)
 * @property {number} cssWidth   CSS width to give the canvas
 * @property {number} cssHeight  CSS height to give the canvas
 */

/**
 * The largest integer scale at which a `width × height` picture fits into
 * `availWidth × availHeight` CSS pixels.
 *
 * @param {object} o
 * @param {number} o.width        source width in pixels (192 for the screen)
 * @param {number} o.height       source height in pixels
 * @param {number} o.availWidth   room in CSS pixels
 * @param {number} o.availHeight  room in CSS pixels
 * @param {number} [o.dpr]        window.devicePixelRatio; default 1
 * @param {number} [o.min]        smallest scale in device pixels; default 1 (the picture
 *                                may then overflow the room rather than vanish)
 * @param {number} [o.max]        largest scale in device pixels; default no limit
 * @param {boolean} [o.wholeCss]  true to insist on a whole number of CSS pixels per
 *                                source pixel as well (keeps overlays on a CSS-pixel
 *                                grid); default false
 * @returns {PixelFit}
 */
export function fitPixelScale({ width, height, availWidth, availHeight, dpr = 1, min = 1, max = Infinity, wholeCss = false }) {
  const ratio = Number.isFinite(dpr) && dpr > 0 ? dpr : 1
  // With a fractional ratio (1.25, 1.5 …) whole CSS pixels and whole device pixels
  // cannot both be had; `wholeCss` then wins and the scale is counted in CSS pixels.
  const unit = wholeCss && !Number.isInteger(ratio) ? 1 : ratio
  // The smallest step the scale may move in, in units of 1/unit CSS pixels.
  const step = wholeCss && Number.isInteger(ratio) ? ratio : 1

  const fit = Math.min((Math.max(0, availWidth) * unit) / width, (Math.max(0, availHeight) * unit) / height)
  const lowest = Math.max(step, Math.ceil(min / step) * step)
  const highest = Number.isFinite(max) ? Math.max(lowest, Math.floor(max / step) * step) : Infinity
  let scale = Number.isFinite(fit) ? Math.floor(fit / step) * step : lowest
  scale = Math.max(lowest, Math.min(highest, scale))
  return {
    scale,
    cssScale: scale / unit,
    cssWidth: (width * scale) / unit,
    cssHeight: (height * scale) / unit,
  }
}

/**
 * Snap a zoom level chosen by the user to the nearest scale that is exact on this
 * display: a whole number of device pixels per source pixel, expressed in CSS pixels.
 * @param {number} cssScale wanted CSS pixels per source pixel
 * @param {number} [dpr]
 * @returns {number} CSS pixels per source pixel
 */
export function snapCssScale(cssScale, dpr = 1) {
  const ratio = Number.isFinite(dpr) && dpr > 0 ? dpr : 1
  return Math.max(1, Math.round(cssScale * ratio)) / ratio
}

/**
 * Which source pixel is under a pointer?
 * @param {number} clientX  pointer position in the viewport
 * @param {number} clientY
 * @param {{ left: number, top: number, width: number, height: number }} rect
 *   the canvas's getBoundingClientRect()
 * @param {number} width    source width in pixels
 * @param {number} height   source height in pixels
 * @returns {{ x: number, y: number, inside: boolean }} integer pixel coordinates; they
 *   are not clamped, so a drag that leaves the canvas keeps giving sensible numbers
 */
export function pointerToPixel(clientX, clientY, rect, width, height) {
  const x = Math.floor(((clientX - rect.left) * width) / (rect.width || 1))
  const y = Math.floor(((clientY - rect.top) * height) / (rect.height || 1))
  return { x, y, inside: x >= 0 && y >= 0 && x < width && y < height }
}
