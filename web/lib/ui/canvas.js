// Canvases whose pixels stay square and whole.
//
// `pixelCanvas` is a canvas with a small backing store (192 × 128 for the screen,
// 128 × 128 for the sprite sheet …) that CSS enlarges by a factor which is a whole
// number of device pixels, whatever window.devicePixelRatio is.
//
// `screenFrame` is the console's screen: a pixel canvas plus the glow behind it.

import { h } from './dom.js'
import { fitPixelScale, snapCssScale, pointerToPixel } from './scale.js'

function devicePixelRatio() {
  const ratio = globalThis.devicePixelRatio
  return Number.isFinite(ratio) && ratio > 0 ? ratio : 1
}

/**
 * A canvas scaled by a whole number of device pixels.
 *
 *   // as large as fits in a container, re-fitted when the container or the zoom changes
 *   const screen = pixelCanvas({ width: 192, height: 128, fit: stageEl, label: 'Game screen' })
 *   stageEl.append(screen.el)
 *
 *   // a zoom level chosen by the user
 *   const sheet = pixelCanvas({ width: 128, height: 128, scale: 3 })
 *   sheet.setScale(4)
 *   sheet.el.addEventListener('pointerdown', (e) => { const { x, y, inside } = sheet.pixelAt(e) })
 *
 * Draw through `ctx` in source pixels; never change the canvas's CSS size yourself.
 *
 * @param {object} o
 * @param {number} o.width         backing-store width in pixels
 * @param {number} o.height        backing-store height in pixels
 * @param {Element} [o.fit]        fill this element's content box (watches it for resizes)
 * @param {number} [o.scale]       or: a fixed zoom in CSS px per pixel (snapped to the display); default 1
 * @param {number} [o.min]         smallest zoom when fitting, in CSS px per pixel; default 1
 * @param {number} [o.max]         largest zoom when fitting, in CSS px per pixel; default none
 * @param {boolean} [o.wholeCss]   insist on a whole number of CSS pixels per pixel too; default false
 * @param {string} [o.label]       accessible name (makes the canvas role="img")
 * @param {boolean} [o.alpha]      keep an alpha channel; default false (opaque, faster)
 * @param {string} [o.class]
 * @param {(cssScale: number) => void} [o.onScale]  called when the zoom changes
 * @returns {{ el: HTMLCanvasElement, canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D,
 *             scale: number, setScale(cssScale: number): void, setSize(width: number, height: number): void,
 *             refit(): void, pixelAt(event: { clientX: number, clientY: number }): { x: number, y: number, inside: boolean },
 *             destroy(): void }}
 */
export function pixelCanvas({ width, height, fit, scale = 1, min = 1, max = Infinity, wholeCss = false, label, alpha = false, class: className, onScale }) {
  const canvas = /** @type {HTMLCanvasElement} */ (h('canvas', { class: ['lt-pixel-canvas', className], width, height }))
  if (label) {
    canvas.setAttribute('role', 'img')
    canvas.setAttribute('aria-label', label)
  }
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d', { alpha }))
  if (ctx) ctx.imageSmoothingEnabled = false

  let cssScale = 0
  let wanted = scale

  const apply = (next) => {
    canvas.style.width = `${canvas.width * next}px`
    canvas.style.height = `${canvas.height * next}px`
    if (next !== cssScale) {
      cssScale = next
      canvas.dataset.scale = String(next)
      onScale?.(next)
    }
  }

  const refit = () => {
    const dpr = devicePixelRatio()
    if (!fit) {
      apply(wholeCss ? Math.max(1, Math.round(wanted)) : snapCssScale(wanted, dpr))
      return
    }
    const style = getComputedStyle(fit)
    const availWidth = fit.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
    const availHeight = fit.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
    if (!(availWidth > 0) || !(availHeight > 0)) return // not laid out yet
    const result = fitPixelScale({
      width: canvas.width,
      height: canvas.height,
      availWidth,
      availHeight,
      dpr,
      min: Math.max(1, Math.round(min * dpr)),
      max: Number.isFinite(max) ? Math.max(1, Math.round(max * dpr)) : Infinity,
      wholeCss,
    })
    apply(result.cssScale)
  }

  /** @type {ResizeObserver | null} */
  let observer = null
  if (fit && typeof ResizeObserver === 'function') {
    observer = new ResizeObserver(() => refit())
    observer.observe(fit)
  }
  // The device pixel ratio changes when the user zooms the page or moves the window
  // to another display.
  let ratioQuery = null
  const onRatio = () => {
    watchRatio()
    refit()
  }
  const watchRatio = () => {
    ratioQuery?.removeEventListener('change', onRatio)
    ratioQuery = typeof matchMedia === 'function' ? matchMedia(`(resolution: ${devicePixelRatio()}dppx)`) : null
    ratioQuery?.addEventListener('change', onRatio)
  }
  watchRatio()
  refit()

  return {
    el: canvas,
    canvas,
    ctx,
    get scale() {
      return cssScale
    },
    setScale(next) {
      wanted = next
      refit()
    },
    setSize(nextWidth, nextHeight) {
      canvas.width = nextWidth
      canvas.height = nextHeight
      if (ctx) ctx.imageSmoothingEnabled = false
      cssScale = 0
      refit()
    },
    refit,
    pixelAt(event) {
      return pointerToPixel(event.clientX, event.clientY, canvas.getBoundingClientRect(), canvas.width, canvas.height)
    },
    destroy() {
      observer?.disconnect()
      ratioQuery?.removeEventListener('change', onRatio)
    },
  }
}

/**
 * The console's screen with the glow behind it — Lantern's signature effect. Used by
 * the player and by the studio's preview so the two look the same.
 *
 *   const screen = screenFrame({ label: 'Glow Worm' })
 *   stageEl.append(screen.el)                    // fills stageEl, integer-scaled, centred
 *   const runtime = new ConsoleRuntime({ canvas: screen.canvas })
 *   runtime.addEventListener('frame', () => screen.setGlow(runtime.averageColor()))
 *
 * `setGlow` may be called every frame: the colour is smoothed and the DOM is touched
 * only when it visibly changes. `setGlow(null)` turns the light off (console off).
 *
 * @param {object} [o]
 * @param {number} [o.width]    default 192
 * @param {number} [o.height]   default 128
 * @param {number} [o.max]      largest zoom in CSS px per pixel
 * @param {number} [o.scale]    a fixed zoom instead of filling the parent
 * @param {string} [o.label]    accessible name of the screen; default 'Game screen'
 * @param {string} [o.class]
 * @returns {{ el: HTMLElement, canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, scale: number,
 *             setGlow(rgb: ArrayLike<number> | null): void, refit(): void, destroy(): void }}
 */
export function screenFrame({ width = 192, height = 128, max, scale, label = 'Game screen', class: className } = {}) {
  const fixed = scale !== undefined
  const el = h('div', { class: ['lt-screen', fixed && 'lt-screen--fixed', className], dataset: { lit: 'false' } })
  const bezel = h('div.lt-screen__bezel')
  const view = pixelCanvas({
    width,
    height,
    fit: fixed ? undefined : el,
    scale: fixed ? scale : 1,
    max,
    label,
    class: 'lt-screen__canvas',
    onScale: (css) => el.style.setProperty('--screen-scale', String(css)),
  })
  if (view.ctx) {
    view.ctx.fillStyle = '#0d0b1a'
    view.ctx.fillRect(0, 0, width, height)
  }
  bezel.appendChild(view.el)
  el.appendChild(bezel)
  el.style.setProperty('--screen-scale', String(view.scale || 1))

  // Smoothed glow colour; written to the DOM only when it moves by a visible amount.
  const shown = [0, 0, 0]
  const written = [-999, -999, -999]
  let lit = false
  let first = true

  return {
    el,
    canvas: view.canvas,
    ctx: view.ctx,
    get scale() {
      return view.scale
    },
    setGlow(rgb) {
      if (!rgb) {
        if (lit) {
          lit = false
          first = true
          el.dataset.lit = 'false'
        }
        return
      }
      let moved = 0
      for (let i = 0; i < 3; i++) {
        shown[i] = first ? rgb[i] : shown[i] + (rgb[i] - shown[i]) * 0.12
        moved += Math.abs(shown[i] - written[i])
      }
      if (first || moved >= 3) {
        for (let i = 0; i < 3; i++) written[i] = Math.round(shown[i])
        el.style.setProperty('--glow', `${written[0]} ${written[1]} ${written[2]}`)
      }
      first = false
      if (!lit) {
        lit = true
        el.dataset.lit = 'true'
      }
    },
    refit: view.refit,
    destroy: view.destroy,
  }
}
