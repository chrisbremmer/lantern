// The two small previews: the selected block tiled 3 × 3 (to check that it repeats
// seamlessly) and an animation over a run of blocks. Transparent pixels are left
// transparent so the checker behind the canvas shows through. DOM glue only.

import { pixelCanvas } from '../../lib/ui.js'
import { readRegion } from './sheet.js'
import { previewScale } from './fit.js'

const TARGET_CSS = 132

const dpr = () => (Number.isFinite(globalThis.devicePixelRatio) && globalThis.devicePixelRatio > 0 ? globalThis.devicePixelRatio : 1)

/**
 * Paint a block of the sheet into an ImageData at (ox, oy).
 * @param {ImageData} image
 * @param {Uint8Array} sheet
 * @param {{ x: number, y: number, w: number, h: number }} block
 * @param {number} ox
 * @param {number} oy
 * @param {[number, number, number][]} rgb
 * @param {number} key  colour drawn transparent, or -1
 */
function paintBlock(image, sheet, block, ox, oy, rgb, key) {
  const px = readRegion(sheet, block.x, block.y, block.w, block.h)
  const d = image.data
  for (let y = 0; y < block.h; y++) {
    for (let x = 0; x < block.w; x++) {
      const c = px[y * block.w + x]
      const i = ((oy + y) * image.width + ox + x) * 4
      if (c === key) {
        d[i + 3] = 0
        continue
      }
      d[i] = rgb[c][0]
      d[i + 1] = rgb[c][1]
      d[i + 2] = rgb[c][2]
      d[i + 3] = 255
    }
  }
}

/** The selected block repeated 3 × 3. */
export function tiledPreview() {
  const view = pixelCanvas({ width: 24, height: 24, scale: 4, alpha: true, label: 'Tiled preview', class: 'sprites-preview__canvas' })
  return {
    el: view.el,
    /**
     * @param {Uint8Array} sheet
     * @param {{ x: number, y: number, w: number, h: number }} block
     * @param {[number, number, number][]} rgb
     * @param {number} key
     */
    draw(sheet, block, rgb, key) {
      const size = block.w * 3
      if (view.canvas.width !== size) view.setSize(size, size)
      view.setScale(previewScale(size, TARGET_CSS, dpr()))
      const image = view.ctx.createImageData(size, size)
      for (let ty = 0; ty < 3; ty++) for (let tx = 0; tx < 3; tx++) paintBlock(image, sheet, block, tx * block.w, ty * block.h, rgb, key)
      view.ctx.putImageData(image, 0, 0)
    },
    destroy: view.destroy,
  }
}

/** One frame of the animation at a time. */
export function animationPreview() {
  const view = pixelCanvas({ width: 8, height: 8, scale: 8, alpha: true, label: 'Animation preview', class: 'sprites-preview__canvas' })
  return {
    el: view.el,
    /**
     * @param {Uint8Array} sheet
     * @param {{ x: number, y: number, w: number, h: number }} block  the frame to show
     * @param {[number, number, number][]} rgb
     * @param {number} key
     */
    draw(sheet, block, rgb, key) {
      if (view.canvas.width !== block.w) view.setSize(block.w, block.h)
      view.setScale(previewScale(block.w, TARGET_CSS, dpr()))
      const image = view.ctx.createImageData(block.w, block.h)
      paintBlock(image, sheet, block, 0, 0, rgb, key)
      view.ctx.putImageData(image, 0, 0)
    },
    destroy: view.destroy,
  }
}
