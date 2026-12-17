// Sizes and pointer maths for the sprite editor's canvases. No DOM.
//
// The canvases are drawn at device resolution: the backing store has a whole number of
// device pixels per sprite pixel, and the CSS size is that divided by the device pixel
// ratio. Grid lines one device pixel wide then sit exactly between cells at any zoom
// and any ratio (1, 1.25, 1.5, 2, 3 …).

/**
 * How big to make a canvas that shows `cells × cells` pixels in a box.
 * @param {object} o
 * @param {number} o.cells       sprite pixels per side (8, 16 or 32 for the editor; 128 for the sheet)
 * @param {number} o.availWidth  room in CSS pixels
 * @param {number} o.availHeight room in CSS pixels
 * @param {number} [o.dpr]       window.devicePixelRatio
 * @param {number} [o.minCss]    smallest CSS pixels per cell; default 2
 * @param {number} [o.maxCss]    largest CSS pixels per cell; default 64
 * @returns {{ cell: number, backing: number, css: number, cssCell: number }}
 *   cell: device pixels per sprite pixel; backing: canvas width = height in device
 *   pixels; css: CSS width = height; cssCell: CSS pixels per sprite pixel
 */
export function fitCanvas({ cells, availWidth, availHeight, dpr = 1, minCss = 2, maxCss = 64 }) {
  const ratio = Number.isFinite(dpr) && dpr > 0 ? dpr : 1
  const room = Math.max(0, Math.min(availWidth, availHeight))
  let cell = Math.floor((room * ratio) / cells)
  const lowest = Math.max(1, Math.ceil(minCss * ratio))
  const highest = Math.max(lowest, Math.floor(maxCss * ratio))
  cell = Math.max(lowest, Math.min(highest, cell))
  const backing = cell * cells
  return { cell, backing, css: backing / ratio, cssCell: cell / ratio }
}

/**
 * The cell under a pointer.
 * @param {number} clientX
 * @param {number} clientY
 * @param {{ left: number, top: number, width: number, height: number }} rect  the canvas's getBoundingClientRect()
 * @param {number} cells  cells per side
 * @returns {{ x: number, y: number, inside: boolean }} not clamped: a drag off the canvas keeps going
 */
export function cellAt(clientX, clientY, rect, cells) {
  const x = Math.floor(((clientX - rect.left) * cells) / (rect.width || 1))
  const y = Math.floor(((clientY - rect.top) * cells) / (rect.height || 1))
  return { x, y, inside: x >= 0 && y >= 0 && x < cells && y < cells }
}

/**
 * The integer zoom (CSS px per pixel, snapped to whole device pixels) at which a
 * picture `size` pixels wide comes closest to `target` CSS pixels without going over,
 * but never below one device pixel per pixel.
 * @param {number} size
 * @param {number} target
 * @param {number} [dpr]
 */
export function previewScale(size, target, dpr = 1) {
  const ratio = Number.isFinite(dpr) && dpr > 0 ? dpr : 1
  return Math.max(1, Math.floor((target * ratio) / size)) / ratio
}
