// A virtualised list: thousands of fixed-height rows, of which only the visible ones
// exist in the DOM. Used for the disassembly, the source, memory and the trace log.

import { h } from '../../lib/ui.js'

/**
 * @param {object} o
 * @param {number} o.rowHeight             CSS pixels
 * @param {(i: number, row: HTMLElement) => void} o.render   fill a row element for item i
 * @param {string} o.label                 accessible name of the list
 * @param {string} [o.class]
 * @param {string} [o.role]                default 'list'
 * @param {(i: number, event: MouseEvent) => void} [o.onClick]
 * @param {(i: number, event: MouseEvent) => void} [o.onDblClick]
 * @param {number} [o.overscan]            extra rows drawn above and below
 * @returns {{ el: HTMLElement, viewport: HTMLElement, count: number, setCount(n: number): void,
 *             refresh(): void, scrollTo(i: number, how?: 'center' | 'nearest' | 'top' | 'bottom'): void,
 *             isVisible(i: number): boolean, setWidth(css: string): void, rowAt(i: number): HTMLElement | null,
 *             atBottom(): boolean, destroy(): void }}
 */
export function virtualList({ rowHeight, render, label, class: className, role = 'list', onClick, onDblClick, overscan = 6 }) {
  const spacer = h('div.debug-vlist__spacer')
  const viewport = h('div', { class: ['debug-vlist', className], tabIndex: 0, role, 'aria-label': label }, spacer)
  let count = 0
  /** @type {Map<number, HTMLElement>} */
  let shown = new Map()
  /** @type {HTMLElement[]} */
  const pool = []
  let pending = false

  const draw = (force) => {
    pending = false
    const height = viewport.clientHeight
    const top = viewport.scrollTop
    const first = Math.max(0, Math.floor(top / rowHeight) - overscan)
    const last = height > 0 ? Math.min(count - 1, Math.ceil((top + height) / rowHeight) + overscan) : -1
    const next = new Map()
    for (const [i, row] of shown) {
      if (i < first || i > last || force) {
        if (i >= first && i <= last) next.set(i, row)
        else {
          row.remove()
          pool.push(row)
        }
      } else next.set(i, row)
    }
    for (let i = first; i <= last; i++) {
      let row = next.get(i)
      const fresh = !row
      if (!row) {
        row = pool.pop() ?? h('div.debug-vlist__row', { role: role === 'listbox' ? 'option' : 'listitem' })
        row.style.transform = `translateY(${i * rowHeight}px)`
        row.dataset.index = String(i)
        next.set(i, row)
        spacer.appendChild(row)
      }
      if (fresh || force) {
        row.style.transform = `translateY(${i * rowHeight}px)`
        row.dataset.index = String(i)
        render(i, row)
      }
    }
    shown = next
  }

  const schedule = () => {
    if (pending) return
    pending = true
    requestAnimationFrame(() => draw(false))
  }
  viewport.addEventListener('scroll', () => draw(false), { passive: true })
  const observer = new ResizeObserver(() => schedule())
  observer.observe(viewport)

  const indexOf = (event) => {
    const row = /** @type {HTMLElement} */ (event.target).closest?.('.debug-vlist__row')
    return row && row.parentElement === spacer ? Number(row.dataset.index) : -1
  }
  if (onClick) viewport.addEventListener('click', (e) => {
    const i = indexOf(e)
    if (i >= 0) onClick(i, e)
  })
  if (onDblClick) viewport.addEventListener('dblclick', (e) => {
    const i = indexOf(e)
    if (i >= 0) onDblClick(i, e)
  })

  return {
    el: viewport,
    viewport,
    get count() {
      return count
    },
    setCount(n) {
      count = Math.max(0, n | 0)
      spacer.style.height = `${count * rowHeight}px`
      draw(true)
    },
    refresh() {
      draw(true)
    },
    scrollTo(i, how = 'nearest') {
      if (i < 0 || i >= count) return
      const height = viewport.clientHeight
      const y = i * rowHeight
      let target = viewport.scrollTop
      if (how === 'top') target = y
      else if (how === 'bottom') target = y + rowHeight - height
      else if (how === 'center') target = y - (height - rowHeight) / 2
      else if (y < viewport.scrollTop) target = y - rowHeight
      else if (y + rowHeight > viewport.scrollTop + height) target = y + 2 * rowHeight - height
      viewport.scrollTop = Math.max(0, target)
      draw(false)
    },
    isVisible(i) {
      const y = i * rowHeight
      return y >= viewport.scrollTop && y + rowHeight <= viewport.scrollTop + viewport.clientHeight
    },
    setWidth(css) {
      spacer.style.minWidth = css
    },
    rowAt(i) {
      return shown.get(i) ?? null
    },
    atBottom() {
      return viewport.scrollTop + viewport.clientHeight >= viewport.scrollHeight - rowHeight
    },
    destroy() {
      observer.disconnect()
    },
  }
}
