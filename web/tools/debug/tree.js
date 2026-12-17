// A tree of Wick values (the watch list, the locals of a frame): expandable structs,
// arrays and refs, values that changed since the last stop marked, scalars editable
// while the console is paused. Rows are kept and updated in place, so a refresh while
// the game runs does not lose focus or an edit in progress.

import { h, icon, iconButton } from '../../lib/ui.js'

/**
 * @typedef {import('./types.js').ValueNode & { group?: [number, number], base?: string }} Node
 * @typedef {object} Root
 * @property {string} key        unique among the roots
 * @property {Node | null} node  null: the root names nothing (error shows instead)
 * @property {string} [error]
 * @property {boolean} [hint]  the error is only a hint (no value to show yet), not a fault
 * @property {string} [label]    shown when node is null
 * @property {boolean} [removable]
 * @property {(raw: number) => void} [write]   how to store an edited value (default: RAM)
 */

/**
 * @param {object} o
 * @param {string} o.label                 accessible name of the tree
 * @param {() => import('./types.js').Values | null} o.values
 * @param {() => Uint8Array} o.ram
 * @param {() => boolean} o.canEdit
 * @param {(node: Node, root: Root) => boolean} o.changed   differs from the last stop
 * @param {(root: Root) => void} [o.onRemove]
 * @param {(node: Node, root: Root, raw: number) => void} o.onWrite
 * @param {(message: string) => void} [o.onError]
 */
export function valueTree(o) {
  const el = h('div.debug-tree', { role: 'tree', 'aria-label': o.label })
  /** @type {Set<string>} paths that are open */
  const expanded = new Set()
  /** @type {Map<string, HTMLElement>} */
  let rows = new Map()
  /** @type {Root[]} */
  let roots = []
  let editing = null // { path, input }
  let focusPath = null

  /** @param {Root[]} list */
  function setRoots(list) {
    roots = list
    draw()
  }

  function flatten() {
    const out = []
    const values = o.values()
    const ram = o.ram()
    const walk = (node, depth, root) => {
      out.push({ node, depth, root })
      if (node.expandable && expanded.has(node.path) && values) {
        for (const child of values.children(ram, node)) walk(child, depth + 1, root)
      }
    }
    for (const root of roots) {
      if (root.node) walk(root.node, 0, root)
      else out.push({ node: null, depth: 0, root })
    }
    return out
  }

  function draw() {
    const list = flatten()
    const next = new Map()
    let index = 0
    for (const item of list) {
      const key = item.node ? item.node.path : `!${item.root.key}`
      let row = rows.get(key)
      if (!row) row = makeRow()
      next.set(key, row)
      fill(row, item)
      if (el.children[index] !== row) el.insertBefore(row, el.children[index] ?? null)
      index++
    }
    for (const [key, row] of rows) if (!next.has(key)) row.remove()
    rows = next
    // Keep exactly one row in the tab order.
    const target = (focusPath && rows.get(focusPath)) || el.firstElementChild
    for (const row of rows.values()) row.tabIndex = row === target ? 0 : -1
  }

  function makeRow() {
    const toggle = h('span.debug-tree__toggle', { 'aria-hidden': 'true' })
    const name = h('span.debug-tree__name')
    const value = h('span.debug-tree__value')
    const type = h('span.debug-tree__type')
    const row = h('div.debug-tree__row', { role: 'treeitem' }, toggle, name, value, type)
    row.addEventListener('click', (e) => {
      focusPath = row.dataset.path
      if (e.target.closest('.debug-tree__toggle')) flip(row)
    })
    row.addEventListener('dblclick', (e) => {
      if (e.target.closest('.debug-tree__value')) startEdit(row)
      else flip(row)
    })
    row.addEventListener('focus', () => {
      focusPath = row.dataset.path
    })
    return row
  }

  function fill(row, { node, depth, root }) {
    const [toggle, name, value, type] = row.children
    row.style.setProperty('--depth', String(depth))
    row.setAttribute('aria-level', String(depth + 1))
    if (!node) {
      // A hint row stands for a value not readable yet: it keeps the value's path, so
      // focus stays on it when the value appears.
      row.dataset.path = rootPath(root)
      row.removeAttribute('aria-expanded')
      toggle.textContent = ''
      name.textContent = root.label ?? root.key
      value.textContent = root.error ?? ''
      value.className = `debug-tree__value debug-tree__value--${root.hint ? 'hint' : 'error'}`
      type.textContent = ''
      setRemove(row, root, depth)
      return
    }
    row.dataset.path = node.path
    row.dataset.scalar = String(node.scalar)
    if (node.expandable) {
      const open = expanded.has(node.path)
      row.setAttribute('aria-expanded', String(open))
      if (toggle.dataset.open !== String(open)) {
        toggle.replaceChildren(icon(open ? 'chevron-down' : 'chevron-right', { scale: 1 }))
        toggle.dataset.open = String(open)
      }
    } else {
      row.removeAttribute('aria-expanded')
      if (toggle.dataset.open !== 'none') {
        toggle.textContent = ''
        toggle.dataset.open = 'none'
      }
    }
    if (name.textContent !== node.label) name.textContent = node.label
    if (type.textContent !== node.typeText) type.textContent = node.typeText
    const changed = o.changed(node, root)
    row.classList.toggle('is-changed', changed)
    if (!(editing && editing.path === node.path)) {
      if (value.textContent !== node.text) value.textContent = node.text
      value.className = 'debug-tree__value'
      value.title = node.addr >= 0 ? `${node.path} at 0x${node.addr.toString(16).toUpperCase().padStart(4, '0')}` : node.path
    }
    row.setAttribute('aria-label', `${node.label} = ${node.text}${changed ? ', changed' : ''}`)
    setRemove(row, root, depth)
  }

  function setRemove(row, root, depth) {
    const want = depth === 0 && root.removable
    let btn = row.querySelector(':scope > .debug-tree__remove')
    if (want && !btn) {
      btn = iconButton({ icon: 'close', label: `Stop watching ${root.label ?? root.key}`, size: 'sm', class: 'debug-tree__remove', onClick: (e) => {
        e.stopPropagation()
        o.onRemove?.(root)
      } })
      row.appendChild(btn)
    } else if (!want && btn) btn.remove()
  }

  function itemOf(row) {
    return flatten().find((x) => (x.node ? x.node.path : rootPath(x.root)) === row.dataset.path)
  }

  function flip(row) {
    const path = row.dataset.path
    if (!row.hasAttribute('aria-expanded')) return
    if (expanded.has(path)) expanded.delete(path)
    else expanded.add(path)
    focusPath = path
    draw()
    rows.get(path)?.focus()
  }

  function startEdit(row) {
    const item = itemOf(row)
    if (!item?.node?.scalar) return
    if (!o.canEdit()) {
      o.onError?.('Pause the console to change a value.')
      return
    }
    const node = item.node
    const value = row.querySelector('.debug-tree__value')
    const input = h('input.debug-tree__input', {
      type: 'text',
      value: node.type.kind === 'ref' || node.type.kind === 'str' ? (node.raw ? `0x${(node.raw & 0xffff).toString(16).toUpperCase()}` : 'nil') : node.text.replace(/ \(\d+\)$/, ''),
      'aria-label': `New value of ${node.path} (${node.typeText})`,
      spellcheck: false,
    })
    editing = { path: node.path, input }
    value.replaceChildren(input)
    input.focus()
    input.select()
    const finish = (commit) => {
      if (!editing || editing.input !== input) return
      if (commit) {
        const values = o.values()
        const parsed = values ? values.parse(o.ram(), node.type, input.value) : { ok: false, error: 'No program.' }
        if (!parsed.ok) {
          input.setCustomValidity(parsed.error)
          input.setAttribute('aria-invalid', 'true')
          o.onError?.(parsed.error)
          input.focus()
          return
        }
        editing = null
        o.onWrite(node, item.root, parsed.raw)
      } else editing = null
      draw()
      rows.get(node.path)?.focus()
    }
    input.addEventListener('keydown', (e) => {
      e.stopPropagation()
      if (e.key === 'Enter') {
        e.preventDefault()
        finish(true)
      } else if (e.key === 'Escape') {
        e.preventDefault()
        finish(false)
      }
    })
    input.addEventListener('input', () => {
      input.setCustomValidity('')
      input.removeAttribute('aria-invalid')
    })
    input.addEventListener('blur', () => finish(false))
  }

  el.addEventListener('keydown', (e) => {
    const row = /** @type {HTMLElement} */ (e.target).closest?.('.debug-tree__row')
    if (!row || e.target !== row) return
    const all = [...el.children]
    const i = all.indexOf(row)
    const go = (j) => {
      const r = all[Math.max(0, Math.min(all.length - 1, j))]
      if (r) {
        focusPath = r.dataset.path
        for (const x of all) x.tabIndex = x === r ? 0 : -1
        r.focus()
      }
    }
    if (e.key === 'ArrowDown') go(i + 1)
    else if (e.key === 'ArrowUp') go(i - 1)
    else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(all.length - 1)
    else if (e.key === 'ArrowRight' && row.getAttribute('aria-expanded') === 'false') flip(row)
    else if (e.key === 'ArrowLeft' && row.getAttribute('aria-expanded') === 'true') flip(row)
    else if (e.key === 'Enter' || e.key === 'F2') startEdit(row)
    else if (e.key === 'Delete' || e.key === 'Backspace') {
      const item = itemOf(row)
      if (item && item.depth === 0 && item.root.removable) o.onRemove?.(item.root)
      else return
    } else return
    e.preventDefault()
  })

  return {
    el,
    setRoots,
    refresh: draw,
    /** Forget open rows (a different program). */
    reset() {
      expanded.clear()
      editing = null
      focusPath = null
    },
    expand(path) {
      expanded.add(path)
    },
    get editing() {
      return editing !== null
    },
  }
}

/** The path a row without a node carries. */
function rootPath(root) {
  return root.hint ? root.key : `!${root.key}`
}
