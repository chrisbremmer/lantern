// The smallest DOM helpers: the element builder, icons, and text and art drawn in
// console pixels. Everything else in web/lib/ui/ is built from these.

import { iconPath, ICON_SIZE } from './icons.js'
import { rasterizePixelText, bitmapRuns, wrapPixelText } from './pixel-font.js'
import { resolveColor, PALETTE_HEX } from './palette.js'

const SVG_NS = 'http://www.w3.org/2000/svg'

/**
 * Build an element.
 *
 *   h('button.lt-btn', { class: ['wide', on && 'is-on'], onClick: go, title: 'Run' }, icon('play'), 'Run')
 *
 * `tag` may carry classes and an id: 'div.card.big#first'.
 *
 * props:
 *   class     string, or an array of strings (false, null and '' entries are skipped)
 *   dataset   { key: value } → data-key attributes
 *   style     { prop: value } (custom properties such as '--glow' work) or a string
 *   on<Event> a listener: onClick, onInput, onPointerdown, onKeydown …
 *   attrs     { name: value } set with setAttribute; null/false removes, true sets ''
 *   anything else: role and names with a hyphen (aria-label, data-x) become
 *                  attributes; other names are set as properties when the element
 *                  has them (value, checked, disabled, href, type, tabIndex …),
 *                  and as attributes otherwise. null and undefined are skipped.
 *
 * children: nodes, strings and numbers (text), arrays of those; null, undefined and
 * false are skipped, so `cond && h(...)` works inline.
 *
 * @param {string} tag
 * @param {Record<string, any> | null} [props]
 * @param {...any} children
 * @returns {HTMLElement}
 */
export function h(tag, props, ...children) {
  const [name, ...marks] = String(tag).split(/(?=[.#])/)
  const el = document.createElement(name || 'div')
  for (const mark of marks) {
    if (mark[0] === '.') el.classList.add(mark.slice(1))
    else el.id = mark.slice(1)
  }
  if (props) setProps(el, props)
  append(el, children)
  return el
}

/**
 * Apply `h`-style props to an existing element.
 * @param {Element} el
 * @param {Record<string, any>} props
 */
export function setProps(el, props) {
  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined) continue
    if (key === 'class') {
      const names = Array.isArray(value) ? value : String(value).split(/\s+/)
      for (const item of names.flat(Infinity)) {
        if (item) el.classList.add(...String(item).split(/\s+/).filter(Boolean))
      }
    } else if (key === 'dataset') {
      for (const [k, v] of Object.entries(value)) {
        if (v !== null && v !== undefined && v !== false) el.dataset[k] = String(v)
      }
    } else if (key === 'style') {
      if (typeof value === 'string') el.style.cssText += ';' + value
      else {
        for (const [k, v] of Object.entries(value)) {
          if (v === null || v === undefined || v === false) continue
          if (k.startsWith('--') || k.includes('-')) el.style.setProperty(k, String(v))
          else el.style[k] = v
        }
      }
    } else if (key === 'attrs') {
      for (const [k, v] of Object.entries(value)) setAttr(el, k, v)
    } else if (/^on[A-Z]/.test(key) && typeof value === 'function') {
      el.addEventListener(key.slice(2).toLowerCase(), value)
    } else if (key === 'role' || key === 'for' || key.includes('-')) {
      setAttr(el, key, value)
    } else if (key in el) {
      try {
        el[key] = value
      } catch {
        setAttr(el, key, value)
      }
    } else {
      setAttr(el, key, value)
    }
  }
}

function setAttr(el, name, value) {
  if (value === null || value === undefined || value === false) el.removeAttribute(name)
  else el.setAttribute(name, value === true ? '' : String(value))
}

/**
 * Append children the way `h` does (skips null/false, flattens arrays, strings become text).
 * @param {Node} parent
 * @param {any} children
 * @returns {Node} the parent
 */
export function append(parent, children) {
  for (const child of Array.isArray(children) ? children : [children]) {
    if (child === null || child === undefined || child === false || child === true) continue
    if (Array.isArray(child)) append(parent, child)
    else if (child instanceof Node) parent.appendChild(child)
    else parent.appendChild(document.createTextNode(String(child)))
  }
  return parent
}

/**
 * Remove every child of an element, then append the new ones.
 * @param {Element} el
 * @param {...any} children
 * @returns {Element}
 */
export function replaceChildren(el, ...children) {
  el.textContent = ''
  append(el, children)
  return el
}

let nextId = 1

/**
 * A fresh id for wiring a label to a control: uid('field') → 'field-7'.
 * @param {string} [prefix]
 * @returns {string}
 */
export function uid(prefix = 'lt') {
  return `${prefix}-${nextId++}`
}

/**
 * A pixel icon as an inline SVG that takes the current text colour.
 *
 *   icon('play')                       24 × 24 CSS px, hidden from screen readers
 *   icon('bug', { scale: 1 })          12 × 12
 *   icon('warning', { label: 'Warning' })   announced as an image
 *
 * Names are listed in web/lib/ui/icons.js and shown at #kit. An unknown name gives a
 * visible placeholder box and a console warning, never an exception.
 *
 * @param {string} name
 * @param {{ scale?: number, label?: string, class?: string }} [options]
 * @returns {SVGSVGElement}
 */
export function icon(name, { scale = 2, label, class: className } = {}) {
  let d = iconPath(name)
  if (d === null) {
    console.warn(`icon("${name}"): there is no icon with this name. See web/lib/ui/icons.js or #kit for the list.`)
    d = 'M1 1h10v1h-10zM1 10h10v1h-10zM1 2h1v8h-1zM10 2h1v8h-1zM4 4h4v1h-4zM7 5h1v2h-1zM5 6h2v1h-2zM5 8h2v1h-2z'
  }
  const size = ICON_SIZE * scale
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('class', 'lt-icon' + (className ? ' ' + className : ''))
  svg.setAttribute('viewBox', `0 0 ${ICON_SIZE} ${ICON_SIZE}`)
  svg.setAttribute('width', String(size))
  svg.setAttribute('height', String(size))
  svg.setAttribute('shape-rendering', 'crispEdges')
  svg.setAttribute('focusable', 'false')
  svg.dataset.icon = name
  if (label) {
    svg.setAttribute('role', 'img')
    svg.setAttribute('aria-label', label)
  } else {
    svg.setAttribute('aria-hidden', 'true')
  }
  const path = document.createElementNS(SVG_NS, 'path')
  path.setAttribute('d', d)
  path.setAttribute('fill', 'currentColor')
  svg.appendChild(path)
  return svg
}

/**
 * Text drawn with the console's built-in font, as a canvas scaled by a whole number.
 *
 *   pixelText('LANTERN', { scale: 3, color: 'lantern' })
 *
 * The canvas has one bitmap pixel per font pixel and is enlarged with CSS
 * (`image-rendering: pixelated`), so it is crisp on every display. Screen readers get
 * the text through `aria-label`. For a real heading use `heading()`.
 *
 * @param {string} text  printable ASCII; '\n' starts a new line
 * @param {object} [options]
 * @param {number} [options.scale]   CSS pixels per font pixel, a whole number; default 2
 * @param {number | string} [options.color]  palette index or name, role or CSS colour; default 'paper'
 * @param {number | string} [options.shadow] a second colour drawn one pixel down-right
 * @param {number} [options.wrap]    break lines at this many characters (a canvas cannot wrap by
 *                                   itself: one character is 6 × scale CSS pixels wide)
 * @param {'left' | 'center'} [options.align]  where the shorter lines of several sit; default left
 * @param {number} [options.lineHeight]  font pixels from line to line; default 10 (the console uses 8)
 * @param {string} [options.label]   accessible name when it should differ from the text
 * @param {boolean} [options.decorative]  true to hide it from screen readers
 * @returns {HTMLCanvasElement}
 */
export function pixelText(text, { scale = 2, color = 'paper', shadow, wrap, align = 'left', lineHeight = 10, label, decorative = false } = {}) {
  const bitmap = rasterizePixelText(wrap ? wrapPixelText(text, wrap) : String(text), { align, lineHeight })
  const pad = shadow === undefined || shadow === null ? 0 : 1
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width + pad
  canvas.height = bitmap.height + pad
  canvas.className = 'lt-pixel-text'
  const size = Math.max(1, Math.round(scale))
  canvas.style.width = `${canvas.width * size}px`
  canvas.style.height = `${canvas.height * size}px`
  canvas.dataset.text = String(text)
  if (decorative) canvas.setAttribute('aria-hidden', 'true')
  else {
    canvas.setAttribute('role', 'img')
    canvas.setAttribute('aria-label', label ?? String(text).replace(/\n/g, ' '))
  }
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const runs = bitmapRuns(bitmap)
    if (pad) {
      ctx.fillStyle = resolveColor(shadow)
      for (const [x, y, n] of runs) ctx.fillRect(x + 1, y + 1, n, 1)
    }
    ctx.fillStyle = resolveColor(color)
    for (const [x, y, n] of runs) ctx.fillRect(x, y, n, 1)
  }
  return canvas
}

/**
 * A heading in the console font: a real <h1>…<h6> whose content is `pixelText`.
 *
 *   heading('Library', { level: 1, scale: 3 })
 *
 * @param {string} text
 * @param {{ level?: number, scale?: number, color?: number | string, shadow?: number | string, wrap?: number, class?: string }} [options]
 * @returns {HTMLHeadingElement}
 */
export function heading(text, { level = 2, scale = 2, color = 'paper', shadow, wrap, class: className } = {}) {
  const tag = `h${Math.min(6, Math.max(1, Math.round(level)))}`
  const el = h(tag, { class: ['lt-heading', className], 'aria-label': String(text).replace(/\n/g, ' ') })
  el.appendChild(pixelText(text, { scale, color, shadow, wrap, decorative: true }))
  return /** @type {HTMLHeadingElement} */ (el)
}

/**
 * Pixel art from rows of palette digits, in the cart's sprite notation: one hex digit
 * per pixel, '.' for transparent.
 *
 *   pixelArt(['..66..', '.6776.', '..66..'], { scale: 4, label: 'A flame' })
 *
 * @param {string[]} rows  all the same length
 * @param {object} [options]
 * @param {number} [options.scale]   CSS pixels per art pixel; default 2
 * @param {string[]} [options.colors]  16 CSS colours; default Lantern-16
 * @param {string} [options.label]   accessible name; without it the art is decorative
 * @returns {HTMLCanvasElement}
 */
export function pixelArt(rows, { scale = 2, colors = PALETTE_HEX, label } = {}) {
  const width = rows.reduce((n, row) => Math.max(n, row.length), 1)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = Math.max(1, rows.length)
  canvas.className = 'lt-pixel-art'
  canvas.style.width = `${canvas.width * scale}px`
  canvas.style.height = `${canvas.height * scale}px`
  if (label) {
    canvas.setAttribute('role', 'img')
    canvas.setAttribute('aria-label', label)
  } else {
    canvas.setAttribute('aria-hidden', 'true')
  }
  const ctx = canvas.getContext('2d')
  if (ctx) {
    for (let y = 0; y < rows.length; y++) {
      for (let x = 0; x < rows[y].length; x++) {
        const index = parseInt(rows[y][x], 16)
        if (Number.isNaN(index)) continue
        ctx.fillStyle = colors[index]
        ctx.fillRect(x, y, 1, 1)
      }
    }
  }
  return canvas
}

/** The lantern of the wordmark: 14 × 16, in palette digits. */
export const LANTERN_ART = Object.freeze([
  '.....3333.....',
  '....3....3....',
  '....3....3....',
  '...bbbbbbbb...',
  '..bbbbbbbbbb..',
  '...a666666a...',
  '..a66666666a..',
  '..a66655666a..',
  '..a66577566a..',
  '..a66577566a..',
  '..a66655666a..',
  '..a66666666a..',
  '...a666666a...',
  '..bbbbbbbbbb..',
  '...bbbbbbbb...',
  '....aaaaaa....',
])

/**
 * The Lantern wordmark: the lantern and the name in the console font.
 *
 *   wordmark()                 the size used in the top bar
 *   wordmark({ scale: 4 })     a hero
 *
 * @param {{ scale?: number, text?: string, glow?: boolean }} [options]
 *   `glow: false` leaves out the soft light behind the lantern
 * @returns {HTMLElement} a <span>; wrap it in a link or heading as needed
 */
export function wordmark({ scale = 2, text = 'LANTERN', glow = true } = {}) {
  return h(
    'span.lt-wordmark',
    { role: 'img', 'aria-label': 'Lantern', style: { '--wm-scale': scale }, class: glow && 'lt-wordmark--glow' },
    h('span.lt-wordmark__lamp', null, pixelArt(LANTERN_ART, { scale })),
    pixelText(text, { scale, color: 'paper', decorative: true })
  )
}
