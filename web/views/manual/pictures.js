// The pictures beside examples: the example is built and run with no screen, and the
// frame it has drawn by a given tick is painted on a small canvas. Work starts only
// when a picture scrolls into view, and one picture is done per turn of the event
// loop, so a long reference page stays smooth.

import { buildCart } from '../../../src/cart/build.js'
import { renderPoster } from '../../lib/runtime/poster.js'
import { frameToRGBA } from '../../lib/runtime/video.js'
import { exampleCartText, exampleShotTick } from './examples.js'

/**
 * @param {string} assetsText the text of the example cart
 * @param {Element | null} root the element the pictures scroll in
 * @returns {{ add(canvas: HTMLCanvasElement, block: any): void, clear(): void }}
 */
export function createPictures(assetsText, root) {
  /** @type {Map<Element, any>} */
  const blocks = new Map()
  /** @type {HTMLCanvasElement[]} */
  const queue = []
  /** Frames already computed, by cart text and tick: a page is often rendered twice. */
  const cache = new Map()
  let timer = 0

  const observer =
    typeof IntersectionObserver === 'function'
      ? new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              if (!entry.isIntersecting) continue
              observer.unobserve(entry.target)
              queue.push(/** @type {HTMLCanvasElement} */ (entry.target))
            }
            pump()
          },
          { root, rootMargin: '400px 0px' }
        )
      : null

  function pump() {
    if (timer !== 0 || queue.length === 0) return
    timer = setTimeout(() => {
      timer = 0
      const canvas = queue.shift()
      if (canvas && blocks.has(canvas)) paint(canvas, blocks.get(canvas))
      pump()
    }, 0)
  }

  function paint(canvas, block) {
    const holder = canvas.parentElement
    try {
      const tick = exampleShotTick(block) ?? 30
      const text = exampleCartText(block, assetsText)
      const key = `${tick}\n${block.flags.keys ?? ''}\n${text}`
      let rgba = cache.get(key)
      if (!rgba) {
        const built = buildCart(text)
        if (!built.ok) throw new Error(built.errors[0]?.message ?? 'the example does not build')
        const poster = renderPoster(built.rom, { tick, demo: typeof block.flags.keys === 'string' ? block.flags.keys : null })
        rgba = frameToRGBA(poster.pixels, poster.palette)
        cache.set(key, rgba)
      }
      canvas.getContext('2d')?.putImageData(new ImageData(/** @type {Uint8ClampedArray} */ (rgba), 192, 128), 0, 0)
      if (holder) holder.dataset.state = 'ready'
    } catch (error) {
      console.warn('Lantern manual: a picture could not be drawn.', error)
      if (holder) holder.dataset.state = 'failed'
    }
  }

  return {
    add(canvas, block) {
      blocks.set(canvas, block)
      if (observer) observer.observe(canvas)
      else {
        queue.push(canvas)
        pump()
      }
    },
    /** Forget the pictures of the page that is going away. */
    clear() {
      observer?.disconnect()
      blocks.clear()
      queue.length = 0
      clearTimeout(timer)
      timer = 0
    },
  }
}
