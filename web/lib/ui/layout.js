// Layout pieces: panels, split layouts, scroll areas, toolbars, empty states.

import { h, icon as makeIcon, pixelText, append, uid } from './dom.js'
import { createStorage } from './storage-core.js'

/**
 * A safe JSON value in localStorage (docs/spec/08-web.md §1: storage may be missing or
 * throw). Falls back to memory for the life of the page.
 *
 *   const prefs = storage('lantern.studio.layout')
 *   prefs.set({ split: 420 });  prefs.get({ split: 360 }).split;  prefs.remove()
 *
 * Keys start with 'lantern.' so the app's data is easy to find.
 *
 * @param {string} key
 * @returns {{ key: string, get(fallback?: any): any, set(value: any): boolean, remove(): void }}
 */
export function storage(key) {
  return createStorage(key, () => globalThis.localStorage)
}

/**
 * A panel: a bordered box with a header in the console font.
 *
 *   const p = panel({ title: 'Palette', icon: 'fill', actions: [iconButton({ … })], body: grid.el })
 *   p.body.append(more);  p.setTitle('Palette (custom)')
 *
 * @param {object} [o]
 * @param {string} [o.title]      omit for a bare box
 * @param {string} [o.icon]
 * @param {any} [o.actions]       nodes for the right side of the header
 * @param {any} [o.body]          nodes for the body
 * @param {any} [o.footer]        nodes for a footer strip
 * @param {boolean} [o.flush]     no padding in the body (for canvases, lists, editors)
 * @param {boolean} [o.scroll]    the body scrolls when the panel has a fixed height
 * @param {boolean} [o.grow]      take the remaining space in a flex column or row
 * @param {string} [o.class]
 * @returns {{ el: HTMLElement, header: HTMLElement | null, body: HTMLElement, setTitle(text: string): void }}
 */
export function panel({ title, icon, actions, body, footer, flush = false, scroll = false, grow = false, class: className } = {}) {
  const titleId = uid('panel')
  const titleEl = h('h3.lt-panel__title', { id: titleId, 'aria-label': title })
  const drawTitle = (text) => {
    titleEl.textContent = ''
    titleEl.setAttribute('aria-label', text)
    titleEl.appendChild(pixelText(text, { scale: 2, color: 'body', decorative: true }))
  }
  let header = null
  if (title !== undefined) {
    drawTitle(title)
    header = h('header.lt-panel__header', null, icon && makeIcon(icon, { scale: 1 }), titleEl, actions && h('div.lt-panel__actions', null, actions))
  }
  const bodyEl = h('div', { class: ['lt-panel__body', flush && 'lt-panel__body--flush', scroll && 'lt-scroll'] })
  append(bodyEl, body)
  const el = h(
    'section',
    { class: ['lt-panel', grow && 'lt-grow', className], 'aria-labelledby': title !== undefined ? titleId : undefined },
    header,
    bodyEl,
    footer && h('footer.lt-panel__footer', null, footer)
  )
  return {
    el,
    header,
    body: bodyEl,
    setTitle(text) {
      if (header) drawTitle(text)
    },
  }
}

/**
 * Two panes with a divider the user can drag.
 *
 *   const s = split({ first: toolEl, second: previewEl, fixed: 'second', size: 420, min: 320, max: 640,
 *                     storageKey: 'lantern.studio.split' })
 *
 * One pane has a fixed size in pixels (`fixed`), the other takes the rest. The divider
 * is a keyboard-operable separator: arrow keys move it by 16 px, Home/End go to the
 * limits, double-click restores the initial size.
 *
 * @param {object} o
 * @param {Node} o.first              left (or top) pane
 * @param {Node} o.second             right (or bottom) pane
 * @param {'row' | 'column'} [o.direction]  'row' = side by side (default)
 * @param {'first' | 'second'} [o.fixed]    which pane keeps its size; default 'second'
 * @param {number} [o.size]           initial size of the fixed pane in px; default 320
 * @param {number} [o.min]            default 160
 * @param {number} [o.max]            default 960
 * @param {string} [o.storageKey]     remember the size under this key
 * @param {string} [o.label]          accessible name of the divider; default 'Resize panes'
 * @param {(size: number) => void} [o.onResize]
 * @param {string} [o.class]
 * @returns {{ el: HTMLElement, size: number, setSize(px: number): void }}
 */
export function split({ first, second, direction = 'row', fixed = 'second', size = 320, min = 160, max = 960, storageKey, label = 'Resize panes', onResize, class: className }) {
  const store = storageKey ? storage(storageKey) : null
  const horizontal = direction === 'row'
  const saved = store?.get()
  let current = clamp(typeof saved === 'number' ? saved : size, min, max)

  const divider = h('div.lt-split__divider', {
    role: 'separator',
    tabIndex: 0,
    'aria-orientation': horizontal ? 'vertical' : 'horizontal',
    'aria-label': label,
    'aria-valuemin': min,
    'aria-valuemax': max,
  })
  const el = h(
    'div',
    { class: ['lt-split', `lt-split--${direction}`, `lt-split--fixed-${fixed}`, className] },
    h('div.lt-split__pane.lt-split__pane--first', null, first),
    divider,
    h('div.lt-split__pane.lt-split__pane--second', null, second)
  )

  const apply = (next, save) => {
    current = clamp(Math.round(next), min, max)
    el.style.setProperty('--split-size', `${current}px`)
    divider.setAttribute('aria-valuenow', String(current))
    if (save) {
      store?.set(current)
      onResize?.(current)
    }
  }

  divider.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return
    event.preventDefault()
    divider.setPointerCapture(event.pointerId)
    const start = horizontal ? event.clientX : event.clientY
    const startSize = current
    const sign = fixed === 'first' ? 1 : -1
    el.classList.add('is-dragging')
    const onMove = (move) => apply(startSize + sign * ((horizontal ? move.clientX : move.clientY) - start), false)
    const onUp = () => {
      divider.removeEventListener('pointermove', onMove)
      divider.removeEventListener('pointerup', onUp)
      divider.removeEventListener('pointercancel', onUp)
      el.classList.remove('is-dragging')
      apply(current, true)
    }
    divider.addEventListener('pointermove', onMove)
    divider.addEventListener('pointerup', onUp)
    divider.addEventListener('pointercancel', onUp)
  })
  divider.addEventListener('dblclick', () => apply(size, true))
  divider.addEventListener('keydown', (event) => {
    const grow = fixed === 'first' ? 1 : -1
    const [less, more] = horizontal ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown']
    if (event.key === more) apply(current + grow * 16, true)
    else if (event.key === less) apply(current - grow * 16, true)
    else if (event.key === 'Home') apply(min, true)
    else if (event.key === 'End') apply(max, true)
    else return
    event.preventDefault()
  })

  apply(current, false)
  return {
    el,
    get size() {
      return current
    },
    setSize(px) {
      apply(px, true)
    },
  }
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

/**
 * A box that scrolls, with the app's thin scroll bars.
 *
 *   scrollArea({ axis: 'both' }, bigCanvas)
 *
 * It needs a height from its parent (a grid cell, a flex child with `lt-grow`, or a
 * fixed height) to have something to scroll in.
 *
 * @param {{ axis?: 'y' | 'x' | 'both', class?: string, label?: string } | null} [options]
 *   label: when given, the area can take keyboard focus (so arrow keys scroll it) and is
 *   announced with this name
 * @param {...any} children
 * @returns {HTMLElement}
 */
export function scrollArea(options, ...children) {
  const { axis = 'y', class: className, label } = options ?? {}
  return h(
    'div',
    { class: ['lt-scroll', axis !== 'y' && `lt-scroll--${axis}`, className], tabIndex: label ? 0 : undefined, role: label ? 'region' : undefined, 'aria-label': label },
    children
  )
}

/**
 * A row of controls that belong together.
 *
 *   toolbar({ label: 'Drawing tools' }, tools.el, separator(), undoBtn, redoBtn, spacer(), zoom.el)
 *
 * `strip: true` is the bar along the top edge of a studio tool or panel: the bench
 * colour, a rule underneath and one height everywhere (--strip-h), so the bars of all
 * the tools line up with each other and with the preview's Run bar.
 *
 * @param {{ label?: string, class?: string, wrap?: boolean, vertical?: boolean, strip?: boolean } | null} [options]
 * @param {...any} children
 * @returns {HTMLElement}
 */
export function toolbar(options, ...children) {
  const { label, class: className, wrap = false, vertical = false, strip = false } = options ?? {}
  return h(
    'div',
    { class: ['lt-toolbar', wrap && 'lt-toolbar--wrap', vertical && 'lt-toolbar--vertical', strip && 'lt-toolbar--strip', className], role: 'toolbar', 'aria-label': label, 'aria-orientation': vertical ? 'vertical' : undefined },
    children
  )
}

/** A thin rule between groups in a toolbar. @returns {HTMLElement} */
export function separator() {
  return h('span.lt-sep', { role: 'separator' })
}

/** Elastic space in a toolbar or row: pushes what follows to the far end. @returns {HTMLElement} */
export function spacer() {
  return h('span.lt-spacer', { 'aria-hidden': 'true' })
}

/**
 * What to show when there is nothing to show: a picture, a line in the console font,
 * a sentence, and what to do next.
 *
 *   emptyState({ icon: 'cart', title: 'No carts yet', text: 'Make the first one.',
 *                actions: [button({ label: 'New cart', kind: 'primary', href: '#studio' })] })
 *
 * @param {object} o
 * @param {string} [o.icon]     icon name, drawn large
 * @param {Node} [o.art]        or your own picture (pixelArt, a canvas)
 * @param {string} o.title
 * @param {any} [o.text]        a sentence or nodes
 * @param {any} [o.actions]     buttons
 * @param {boolean} [o.compact] for small panels
 * @param {string} [o.class]
 * @returns {HTMLElement}
 */
export function emptyState({ icon, art, title, text, actions, compact = false, class: className }) {
  return h(
    'div',
    { class: ['lt-empty', compact && 'lt-empty--compact', className] },
    art ? h('div.lt-empty__art', null, art) : icon && h('div.lt-empty__art', null, makeIcon(icon, { scale: compact ? 2 : 4 })),
    // The console font needs room; in a small panel the title is plain text.
    compact ? h('p.lt-empty__title', null, title) : h('p.lt-empty__title', { 'aria-label': title.replace(/\n/g, ' ') }, pixelText(title, { scale: 2, color: 'paper', align: 'center', decorative: true })),
    text && h('p.lt-empty__text', null, text),
    actions && h('div.lt-empty__actions', null, actions)
  )
}

/**
 * A small "working on it" indicator: three lamps chasing each other.
 *
 *   loading('Building cart')
 *
 * @param {string} [label]  read to screen readers and shown next to the lamps
 * @param {{ hideLabel?: boolean }} [options]
 * @returns {HTMLElement}
 */
export function loading(label = 'Loading', { hideLabel = false } = {}) {
  return h('span.lt-loading', { role: 'status' }, h('span.lt-loading__lamps', { 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), h('span', { class: hideLabel && 'lt-sr' }, label))
}
