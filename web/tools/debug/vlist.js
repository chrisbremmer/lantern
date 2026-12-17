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
 * @returns {{ el: HTMLElement, viewport: HTMLElement, count: number, setCount(n: number, same?: boolean): void,
 *             refresh(): void, scrollTo(i: number, how?: 'center' | 'nearest' | 'top' | 'bottom'): void,
 *             measure(): void, isVisible(i: number): boolean, setWidth(css: string): void, rowAt(i: number): HTMLElement | null,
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
  // The viewport's height and scroll position, kept from the resize observer and scroll
  // events so that drawing while the console runs does not force a layout to read them.
  let height = 0
  let top = 0

  const draw = (force) => {
    pending = false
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
  viewport.addEventListener('scroll', () => {
    top = viewport.scrollTop
    draw(false)
  }, { passive: true })
  const observer = new ResizeObserver(() => {
    height = viewport.clientHeight
    top = viewport.scrollTop
    schedule()
  })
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
    /**
     * @param {number} n
     * @param {boolean} [same] the rows already drawn still show the same items
     *   (a list that only grew at the end): draw only the new ones
     */
    setCount(n, same = false) {
      count = Math.max(0, n | 0)
      spacer.style.height = `${count * rowHeight}px`
      draw(!same)
    },
    refresh() {
      draw(true)
    },
    scrollTo(i, how = 'nearest') {
      if (i < 0 || i >= count) return
      if (height === 0) {
        // Not measured yet (just shown): read it once.
        height = viewport.clientHeight
        top = viewport.scrollTop
      }
      const y = i * rowHeight
      let target = top
      if (how === 'top') target = y
      else if (how === 'bottom') target = y + rowHeight - height
      else if (how === 'center') target = y - (height - rowHeight) / 2
      else if (y < top) target = y - rowHeight
      else if (y + rowHeight > top + height) target = y + 2 * rowHeight - height
      target = Math.round(Math.max(0, Math.min(target, count * rowHeight - height)))
      if (target !== top) {
        top = target
        viewport.scrollTop = target
      }
      draw(false)
    },
    /**
     * Read the viewport's size again now. The resize observer reports a change only
     * after the next layout, so a caller that has just changed the layout around the
     * list (a banner shown above it) and then reveals a row must measure first, or the
     * row is judged against the old height and can end up hidden.
     */
    measure() {
      height = viewport.clientHeight
      top = viewport.scrollTop
    },
    isVisible(i) {
      const y = i * rowHeight
      return y >= top && y + rowHeight <= top + height
    },
    setWidth(css) {
      spacer.style.minWidth = css
    },
    rowAt(i) {
      return shown.get(i) ?? null
    },
    atBottom() {
      return top + height >= count * rowHeight - rowHeight
    },
    destroy() {
      observer.disconnect()
    },
  }
}
