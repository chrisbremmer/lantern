// Things that float above the page: toasts, dialogs, menus, and the clipboard and file
// helpers that go with them. The page never calls alert, confirm or prompt
// (docs/spec/08-web.md §1); these are the replacements.

import { h, icon as makeIcon, pixelText, uid, append } from './dom.js'
import { button, textField } from './controls.js'
import { placeNear, hideTooltip } from './tooltip.js'
import { keys } from './keys.js'

// ───────────────────────────── toasts ─────────────────────────────

const TOAST_ICONS = Object.freeze({ info: 'info', ok: 'check', error: 'error' })
const MAX_TOASTS = 4

/** @type {HTMLElement | null} */
let toastHost = null

/**
 * The toasts on screen, by kind and text, so that the same message twice is shown once.
 * @type {Map<string, { el: HTMLElement, again(action: any, life: number): void, dismiss(): void }>}
 */
const liveToasts = new Map()

function ensureToastHost() {
  if (!toastHost) toastHost = h('div.lt-toasts', { role: 'region', 'aria-label': 'Notifications' })
  if (toastHost.parentNode !== document.body) document.body.appendChild(toastHost)
  return toastHost
}

/**
 * A short message that goes away by itself. Toasts sit in a bottom corner where they
 * cover no controls (components.css). The same message again, while it is still on
 * screen, does not stack: the one toast moves to the front, counts "×2" and starts its
 * time again.
 *
 *   toast('Copied to clipboard', 'ok')
 *   toast('Could not read that file', 'error')
 *   toast('Sprite cleared', 'info', { action: { label: 'Undo', onClick: () => workspace.undo() } })
 *
 * @param {string} message
 * @param {'info' | 'ok' | 'error'} [kind]  default 'info'
 * @param {{ duration?: number, action?: { label: string, onClick: () => void } }} [options]
 *   duration in ms (default 3200; errors 6000; 0 keeps it until dismissed)
 * @returns {{ el: HTMLElement, dismiss(): void }}
 */
export function toast(message, kind = 'info', { duration, action } = {}) {
  const host = ensureToastHost()
  const type = kind in TOAST_ICONS ? kind : 'info'
  const life = duration ?? (type === 'error' ? 6000 : 3200)
  const key = `${type}\u0000${message}\u0000${action?.label ?? ''}`

  const same = liveToasts.get(key)
  if (same && same.el.isConnected) {
    same.again(action, life)
    return { el: same.el, dismiss: same.dismiss }
  }

  let timer = 0
  let gone = false
  let count = 1
  let lifeNow = life
  let onAction = action?.onClick
  const dismiss = () => {
    if (gone) return
    gone = true
    clearTimeout(timer)
    if (liveToasts.get(key)?.el === el) liveToasts.delete(key)
    el.classList.add('is-leaving')
    setTimeout(() => el.remove(), 160)
  }
  const counter = h('span.lt-toast__count', { hidden: true, 'aria-hidden': 'true' })
  const el = h(
    'div',
    { class: ['lt-toast', `lt-toast--${type}`], role: type === 'error' ? 'alert' : 'status', dataset: { kind: type } },
    makeIcon(TOAST_ICONS[type]),
    h('span.lt-toast__text', null, message),
    counter,
    action &&
      button({
        label: action.label,
        kind: 'ghost',
        size: 'sm',
        class: 'lt-toast__action',
        onClick: () => {
          dismiss()
          onAction?.()
        },
      }),
    h('button.lt-toast__close', { type: 'button', 'aria-label': 'Dismiss', onClick: dismiss }, makeIcon('close', { scale: 1 }))
  )

  const arm = () => {
    clearTimeout(timer)
    if (lifeNow > 0) timer = setTimeout(dismiss, lifeNow)
  }
  const again = (nextAction, nextLife) => {
    count++
    counter.textContent = `×${count}`
    counter.hidden = false
    el.dataset.count = String(count)
    if (nextAction) onAction = nextAction.onClick
    lifeNow = nextLife
    // To the front (the newest toast is the last one), and a fresh life.
    if (el !== host.lastElementChild) host.appendChild(el)
    el.classList.remove('is-again')
    void el.offsetWidth
    el.classList.add('is-again')
    arm()
  }

  host.appendChild(el)
  liveToasts.set(key, { el, again, dismiss })
  const live = [...host.children].filter((child) => !child.classList.contains('is-leaving'))
  for (const old of live.slice(0, Math.max(0, live.length - MAX_TOASTS))) old.remove()
  for (const [k, record] of liveToasts) if (!record.el.isConnected) liveToasts.delete(k)

  el.addEventListener('pointerenter', () => clearTimeout(timer))
  el.addEventListener('pointerleave', arm)
  arm()
  return { el, dismiss }
}

// ───────────────────────────── focus and layers ─────────────────────────────

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable="true"]',
].join(',')

/**
 * The elements inside `root` that Tab can reach, in order.
 * @param {Element} root
 * @returns {HTMLElement[]}
 */
export function focusableIn(root) {
  return /** @type {HTMLElement[]} */ ([...root.querySelectorAll(FOCUSABLE)]).filter(
    (el) => !el.hidden && !el.closest('[hidden],[inert]') && el.getClientRects().length > 0
  )
}

/** Open modal layers, innermost last. */
const layers = []

/**
 * Make `layerEl` modal: Tab stays inside it, the rest of the page is inert, and focus
 * returns to where it was when the layer closes.
 * @param {HTMLElement} layerEl  already in the document
 * @param {{ initialFocus?: HTMLElement | null, inertPage?: boolean }} [options]
 * @returns {() => void} release
 */
function trapFocus(layerEl, { initialFocus = null, inertPage = true } = {}) {
  const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
  const madeInert = []
  if (inertPage) {
    for (const sibling of document.body.children) {
      if (sibling === layerEl || sibling.matches('.lt-toasts, .lt-tooltip, script, style, link')) continue
      if (!sibling.hasAttribute('inert')) {
        sibling.setAttribute('inert', '')
        madeInert.push(sibling)
      }
    }
  }
  const onKeydown = (event) => {
    if (event.key !== 'Tab' || layers[layers.length - 1] !== layerEl) return
    const items = focusableIn(layerEl)
    if (items.length === 0) {
      event.preventDefault()
      layerEl.focus()
      return
    }
    const first = items[0]
    const last = items[items.length - 1]
    const active = document.activeElement
    if (event.shiftKey && (active === first || !layerEl.contains(active))) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && (active === last || !layerEl.contains(active))) {
      event.preventDefault()
      first.focus()
    }
  }
  // If focus escapes anyway (a click on the browser chrome and back), pull it in again.
  const onFocusIn = (event) => {
    if (layers[layers.length - 1] !== layerEl) return
    if (event.target instanceof Node && !layerEl.contains(event.target)) (focusableIn(layerEl)[0] ?? layerEl).focus()
  }
  document.addEventListener('keydown', onKeydown, true)
  document.addEventListener('focusin', onFocusIn)
  layers.push(layerEl)
  hideTooltip()
  ;(initialFocus ?? focusableIn(layerEl)[0] ?? layerEl).focus({ preventScroll: true })

  return () => {
    document.removeEventListener('keydown', onKeydown, true)
    document.removeEventListener('focusin', onFocusIn)
    const index = layers.indexOf(layerEl)
    if (index >= 0) layers.splice(index, 1)
    for (const el of madeInert) el.removeAttribute('inert')
    if (previous && previous.isConnected) previous.focus({ preventScroll: true })
  }
}

/** Is a dialog or menu open? */
export function isLayerOpen() {
  return layers.length > 0
}

// ───────────────────────────── dialog ─────────────────────────────

/**
 * @typedef {object} DialogAction
 * @property {string} label
 * @property {'primary' | 'ghost' | 'danger'} [kind]
 * @property {any} [value]      what the dialog's promise resolves to; default the label
 * @property {string} [icon]
 * @property {boolean} [disabled]
 * @property {(close: (value: any) => void) => any} [onClick]  runs instead of closing;
 *        call `close(value)` yourself when done (return nothing to keep the dialog open)
 */

/**
 * A modal dialog. Resolves with the `value` of the action the user chose, or `null`
 * when it was dismissed with Escape, the close button or a click outside.
 *
 *   const answer = await dialog({
 *     title: 'Discard changes?',
 *     body: 'Your edits to Glow Worm have not been exported.',
 *     actions: [{ label: 'Keep editing', value: false }, { label: 'Discard', kind: 'danger', value: true }],
 *   })
 *
 * `body` is a string (paragraphs split on blank lines), a node, an array of those, or
 * a function `(close) => node` for content that closes the dialog itself. Focus goes
 * to the element marked `data-autofocus` in the body, else to the primary action, else
 * to the first action that is not `danger` (so Enter never destroys anything by itself).
 * Enter in a one-line text field triggers the primary action. The returned promise has
 * a `close(value)` method.
 *
 * @param {object} o
 * @param {string} o.title
 * @param {string | Node | any[] | ((close: (value: any) => void) => any)} [o.body]
 * @param {DialogAction[]} [o.actions]   default: one 'OK' button
 * @param {string} [o.icon]          an icon before the title
 * @param {'sm' | 'md' | 'lg'} [o.size]  360 / 480 / 720 px wide; default 'md'
 * @param {boolean} [o.dismissable]  Escape / click outside / close button; default true
 * @param {string} [o.class]
 * @returns {Promise<any> & { close(value?: any): void, el: HTMLElement }}
 */
export function dialog({ title, body, actions = [{ label: 'OK', kind: 'primary', value: true }], icon, size = 'md', dismissable = true, class: className } = {}) {
  let resolve
  const promise = /** @type {any} */ (new Promise((r) => (resolve = r)))
  let release = () => {}
  let closed = false

  const close = (value = null) => {
    if (closed) return
    closed = true
    release()
    backdrop.classList.add('is-leaving')
    setTimeout(() => backdrop.remove(), 120)
    resolve(value)
  }

  const titleId = uid('dialog-title')
  const bodyEl = h('div.lt-dialog__body')
  const content = typeof body === 'function' ? body(close) : body
  if (typeof content === 'string') {
    append(bodyEl, content.split(/\n\s*\n/).map((paragraph) => h('p', null, paragraph)))
  } else {
    append(bodyEl, content)
  }

  /** @type {HTMLElement | null} */
  let primaryButton = null
  /** The first action that destroys nothing: where focus rests when there is no primary. */
  /** @type {HTMLElement | null} */
  let safeButton = null
  const footer = h(
    'div.lt-dialog__actions',
    null,
    actions.map((action) => {
      const el = button({
        label: action.label,
        kind: action.kind,
        icon: action.icon,
        disabled: action.disabled,
        onClick: () => (action.onClick ? action.onClick(close) : close(action.value === undefined ? action.label : action.value)),
      })
      if (action.kind === 'primary' && !primaryButton) primaryButton = el
      if (action.kind !== 'danger' && !action.disabled && !safeButton) safeButton = el
      return el
    })
  )

  const panel = h(
    'div',
    { class: ['lt-dialog', `lt-dialog--${size}`, className], role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, tabIndex: -1 },
    h(
      'header.lt-dialog__header',
      null,
      icon && makeIcon(icon),
      h('h2.lt-dialog__title', { id: titleId, 'aria-label': title }, pixelText(title, { scale: 2, color: 'paper', decorative: true })),
      dismissable && h('button.lt-dialog__close', { type: 'button', 'aria-label': 'Close', onClick: () => close(null) }, makeIcon('close', { scale: 1 }))
    ),
    bodyEl,
    actions.length > 0 && footer
  )
  const backdrop = h('div.lt-backdrop', { dataset: { ltLayer: 'dialog' } }, panel)

  // A click on the scrim dismisses, but only one that both starts and ends there, so
  // dragging a text selection out of the dialog does not close it. Focus stays put.
  let pressedOnScrim = false
  backdrop.addEventListener('mousedown', (event) => {
    pressedOnScrim = event.target === backdrop
    if (pressedOnScrim) event.preventDefault()
  })
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop && pressedOnScrim && dismissable) close(null)
    pressedOnScrim = false
  })
  backdrop.addEventListener('keydown', (event) => {
    if (layers[layers.length - 1] !== backdrop) return
    if (event.key === 'Escape' && dismissable) {
      event.preventDefault()
      event.stopPropagation()
      close(null)
    } else if (event.key === 'Enter' && primaryButton && !primaryButton.disabled && event.target instanceof HTMLInputElement && !event.isComposing) {
      const type = event.target.type
      if (['text', 'search', 'url', 'email', 'number', 'password', 'tel'].includes(type)) {
        event.preventDefault()
        primaryButton.click()
      }
    }
  })

  document.body.appendChild(backdrop)
  const wanted = bodyEl.querySelector('[data-autofocus], [autofocus]')
  release = trapFocus(backdrop, { initialFocus: /** @type {HTMLElement | null} */ (wanted) ?? primaryButton ?? safeButton ?? null })
  if (wanted instanceof HTMLInputElement) wanted.select()

  promise.close = close
  promise.el = panel
  return promise
}

/**
 * Ask a yes/no question. Resolves true only when the user confirms.
 *
 *   if (await confirmDialog({ title: 'Clear the map?', body: 'All 8,192 tiles become empty.', confirmLabel: 'Clear', danger: true })) …
 *
 * @param {{ title: string, body?: any, confirmLabel?: string, cancelLabel?: string, danger?: boolean, icon?: string }} o
 * @returns {Promise<boolean>}
 */
export function confirmDialog({ title, body, confirmLabel = 'OK', cancelLabel = 'Cancel', danger = false, icon }) {
  return dialog({
    title,
    body,
    icon: icon ?? (danger ? 'warning' : undefined),
    size: 'sm',
    actions: [
      { label: cancelLabel, kind: 'ghost', value: false },
      { label: confirmLabel, kind: danger ? 'danger' : 'primary', value: true },
    ],
  }).then((value) => value === true)
}

/**
 * Ask for one line of text. Resolves with the text, or null when cancelled.
 *
 *   const name = await promptDialog({ title: 'Rename cart', label: 'Title', value: 'Glow Worm',
 *     validate: (text) => (text.trim() ? null : 'A cart needs a title.') })
 *
 * @param {{ title: string, label: string, value?: string, placeholder?: string, hint?: string, confirmLabel?: string, maxLength?: number, validate?: (text: string) => string | null }} o
 * @returns {Promise<string | null>}
 */
export function promptDialog({ title, label, value = '', placeholder, hint, confirmLabel = 'OK', maxLength, validate }) {
  const input = textField({ label, value, placeholder, hint, maxLength, onInput: () => input.setError(null) })
  input.input.dataset.autofocus = ''
  return dialog({
    title,
    size: 'sm',
    body: input.el,
    actions: [
      { label: 'Cancel', kind: 'ghost', value: null },
      {
        label: confirmLabel,
        kind: 'primary',
        onClick: (close) => {
          const problem = validate ? validate(input.value) : null
          if (problem) {
            input.setError(problem)
            input.focus()
          } else close(input.value)
        },
      },
    ],
  })
}

// ───────────────────────────── menu ─────────────────────────────

/**
 * @typedef {object} MenuItem
 * @property {string} id
 * @property {string} label
 * @property {string} [icon]
 * @property {string} [shortcut]  a chord, shown as key caps (it is not bound)
 * @property {'danger'} [kind]
 * @property {boolean} [disabled]
 * @property {boolean} [checked]  makes it a check item
 */

/**
 * A pop-up menu under (or over) an anchor. Resolves with the id of the chosen item, or
 * null when it was closed with Escape, Tab or a click elsewhere.
 *
 *   const id = await menu({ anchor: moreButton, label: 'Cart', items: [
 *     { id: 'rename', label: 'Rename…', icon: 'edit' },
 *     '-',
 *     { id: 'clear', label: 'Clear sprites', icon: 'trash', kind: 'danger' },
 *   ] })
 *
 * Arrow keys, Home, End and first letters move; Enter or Space chooses.
 *
 * @param {object} o
 * @param {Element | { x: number, y: number }} o.anchor  an element, or a point for a context menu
 * @param {(MenuItem | '-')[]} o.items
 * @param {string} [o.label]  accessible name
 * @param {'bottom' | 'top' | 'left' | 'right'} [o.placement]
 * @param {(id: string) => void} [o.onSelect]
 * @returns {Promise<string | null> & { close(): void }}
 */
export function menu({ anchor, items, label = 'Menu', placement = 'bottom', onSelect }) {
  let resolve
  const promise = /** @type {any} */ (new Promise((r) => (resolve = r)))
  let release = () => {}
  let closed = false

  const close = (id = null) => {
    if (closed) return
    closed = true
    document.removeEventListener('pointerdown', onOutside, true)
    window.removeEventListener('resize', onResize)
    release()
    el.remove()
    if (anchor instanceof Element) anchor.removeAttribute('aria-expanded')
    if (id !== null) onSelect?.(id)
    resolve(id)
  }
  const onOutside = (event) => {
    if (event.target instanceof Node && !el.contains(event.target)) close(null)
  }
  const onResize = () => close(null)

  const el = h('div.lt-menu', { role: 'menu', 'aria-label': label, tabIndex: -1, dataset: { ltLayer: 'menu' } })
  /** @type {HTMLElement[]} */
  const rows = []
  for (const item of items) {
    if (item === '-' || item === null || /** @type {any} */ (item).separator) {
      el.appendChild(h('div.lt-menu__sep', { role: 'separator' }))
      continue
    }
    const checkable = item.checked !== undefined
    const row = h(
      'button',
      {
        class: ['lt-menu__item', item.kind === 'danger' && 'lt-menu__item--danger'],
        type: 'button',
        role: checkable ? 'menuitemcheckbox' : 'menuitem',
        'aria-checked': checkable ? String(Boolean(item.checked)) : undefined,
        disabled: Boolean(item.disabled),
        tabIndex: -1,
        dataset: { id: item.id },
        onClick: () => close(item.id),
        onPointermove: () => row.focus({ preventScroll: true }),
      },
      h('span.lt-menu__icon', null, checkable ? item.checked && makeIcon('check', { scale: 1 }) : item.icon && makeIcon(item.icon, { scale: 1 })),
      h('span.lt-menu__label', null, item.label),
      item.shortcut && h('kbd.lt-kbd', null, keys.parts(item.shortcut).map((part) => h('span.lt-kbd__key', null, part)))
    )
    rows.push(row)
    el.appendChild(row)
  }

  el.addEventListener('keydown', (event) => {
    const enabled = rows.filter((row) => !row.disabled)
    const index = enabled.indexOf(/** @type {HTMLElement} */ (document.activeElement))
    let target = null
    if (event.key === 'ArrowDown') target = enabled[(index + 1) % enabled.length]
    else if (event.key === 'ArrowUp') target = enabled[(index - 1 + enabled.length) % enabled.length]
    else if (event.key === 'Home') target = enabled[0]
    else if (event.key === 'End') target = enabled[enabled.length - 1]
    else if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault()
      event.stopPropagation()
      close(null)
      return
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey && event.key !== ' ') {
      const letter = event.key.toLowerCase()
      const after = [...enabled.slice(index + 1), ...enabled.slice(0, index + 1)]
      target = after.find((row) => row.textContent?.trim().toLowerCase().startsWith(letter)) ?? null
    }
    if (target) {
      event.preventDefault()
      target.focus()
    }
  })

  document.body.appendChild(el)
  const rect = anchor instanceof Element ? anchor.getBoundingClientRect() : new DOMRect(anchor.x, anchor.y, 0, 0)
  placeNear(el, rect, placement, anchor instanceof Element ? 4 : 0)
  if (anchor instanceof Element) {
    // Line the menu up with the left edge of its button when it opens below or above.
    if (el.dataset.side === 'bottom' || el.dataset.side === 'top') {
      const maxLeft = document.documentElement.clientWidth - el.offsetWidth - 4
      el.style.left = `${Math.round(Math.max(4, Math.min(maxLeft, rect.left)))}px`
    }
    anchor.setAttribute('aria-expanded', 'true')
  }
  release = trapFocus(el, { initialFocus: rows.find((row) => !row.disabled) ?? el, inertPage: false })
  document.addEventListener('pointerdown', onOutside, true)
  window.addEventListener('resize', onResize)

  promise.close = () => close(null)
  return promise
}

// ───────────────────────────── clipboard and files ─────────────────────────────

/**
 * Copy text to the clipboard. Call it from a click handler. Tries the async clipboard
 * API first, then the old way through a hidden textarea. Resolves false when both are
 * refused — then show the text in a textarea so the user can copy it by hand (this is
 * what `exportDialog` does).
 * @param {string} text
 * @returns {Promise<boolean>}
 */
export async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Refused (no permission, sandboxed frame, not focused): try the fallback.
  }
  const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
  // Inside an open dialog the page behind is inert, so the helper must live in the layer.
  const host = layers[layers.length - 1] ?? document.body
  const area = /** @type {HTMLTextAreaElement} */ (h('textarea.lt-sr', { readOnly: true, tabIndex: -1, 'aria-hidden': 'true' }))
  area.value = text
  host.appendChild(area)
  let ok = false
  try {
    area.focus({ preventScroll: true })
    area.select()
    area.setSelectionRange(0, text.length)
    ok = document.execCommand('copy')
  } catch {
    ok = false
  }
  area.remove()
  previous?.focus({ preventScroll: true })
  return ok
}

/**
 * Try to save a file through a download link. Downloads may be refused where the app
 * is hosted, so this fails quietly: it returns false and shows nothing.
 * @param {string} filename
 * @param {string | Uint8Array | Blob} data
 * @param {string} [mime]  default 'text/plain'
 * @returns {boolean} true when the download was started (not proof that it arrived)
 */
export function saveFile(filename, data, mime = 'text/plain') {
  try {
    const blob = data instanceof Blob ? data : new Blob([data], { type: mime })
    const url = URL.createObjectURL(blob)
    const link = h('a.lt-sr', { href: url, download: filename, tabIndex: -1, 'aria-hidden': 'true' })
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
    return true
  } catch {
    return false
  }
}

/**
 * The export dialog every tool uses: the text in a box, **Copy to clipboard** as the
 * primary action, and "Save file" as a second try that may be refused.
 *
 *   exportDialog({ title: 'Export cart', text: workspace.toText(), filename: 'glow-worm.lantern' })
 *
 * If the clipboard is refused the text is selected so Ctrl/⌘+C works.
 *
 * @param {object} o
 * @param {string} o.title
 * @param {string} o.text
 * @param {string} [o.filename]  offer "Save file" under this name
 * @param {string} [o.mime]
 * @param {string} [o.note]      a sentence above the text
 * @param {string} [o.label]     accessible name of the text box; default 'Text to copy'
 * @returns {Promise<void>} resolves when the dialog closes
 */
export function exportDialog({ title, text, filename, mime = 'text/plain', note, label = 'Text to copy' }) {
  const area = textField({ label, hideLabel: true, value: text, multiline: true, rows: 12, mono: true, readOnly: true })
  area.input.wrap = 'off'
  const status = h('p.lt-dialog__status', { role: 'status' }, `${text.length.toLocaleString('en')} characters`)
  const selectAll = () => {
    area.input.focus()
    area.input.select()
  }
  return dialog({
    title,
    icon: 'export',
    size: 'lg',
    body: [note && h('p', null, note), area.el, status],
    actions: [
      { label: 'Close', kind: 'ghost', value: null },
      filename && {
        label: 'Save file',
        icon: 'save',
        onClick: () => {
          const started = saveFile(filename, text, mime)
          status.textContent = started ? `Asked the browser to save ${filename}. If nothing arrives, use Copy.` : 'This page is not allowed to save files. Use Copy instead.'
        },
      },
      {
        label: 'Copy to clipboard',
        icon: 'copy',
        kind: 'primary',
        onClick: async () => {
          const ok = await copyText(text)
          if (ok) {
            status.textContent = 'Copied to the clipboard.'
            toast('Copied to clipboard', 'ok')
          } else {
            selectAll()
            status.textContent = `The clipboard is not available here. The text is selected: press ${keys.format('mod+c')} to copy it.`
          }
        },
      },
    ].filter(Boolean),
  }).then(() => undefined)
}

/**
 * Let the user choose files. Call it from a click handler. Resolves with the chosen
 * files, or an empty array when the picker was cancelled.
 *
 *   const [file] = await pickFile({ accept: '.lantern,.txt' });  if (file) load(await file.text())
 *
 * @param {{ accept?: string, multiple?: boolean }} [options]
 * @returns {Promise<File[]>}
 */
export function pickFile({ accept, multiple = false } = {}) {
  return new Promise((resolve) => {
    const input = /** @type {HTMLInputElement} */ (h('input.lt-sr', { type: 'file', accept, multiple, tabIndex: -1, 'aria-hidden': 'true' }))
    const finish = (files) => {
      input.remove()
      resolve(files)
    }
    input.addEventListener('change', () => finish([...(input.files ?? [])]))
    input.addEventListener('cancel', () => finish([]))
    document.body.appendChild(input)
    try {
      input.click()
    } catch {
      finish([])
    }
  })
}

/**
 * Accept files (and dragged text) dropped on an element. While something is dragged
 * over it the element has the class `is-drop-target`.
 *
 *   const off = dropTarget(studioEl, { onFiles: async ([file]) => importText(await file.text()) })
 *
 * @param {HTMLElement} el
 * @param {{ onFiles?: (files: File[]) => void, onText?: (text: string) => void }} handlers
 * @returns {() => void} call to stop accepting drops
 */
export function dropTarget(el, { onFiles, onText }) {
  let depth = 0
  const accepts = (event) => {
    const types = [...(event.dataTransfer?.types ?? [])]
    return (onFiles && types.includes('Files')) || (onText && types.includes('text/plain'))
  }
  const onEnter = (event) => {
    if (!accepts(event)) return
    event.preventDefault()
    depth++
    el.classList.add('is-drop-target')
  }
  const onOver = (event) => {
    if (!accepts(event)) return
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
  }
  const onLeave = () => {
    depth = Math.max(0, depth - 1)
    if (depth === 0) el.classList.remove('is-drop-target')
  }
  const onDrop = (event) => {
    if (!accepts(event)) return
    event.preventDefault()
    depth = 0
    el.classList.remove('is-drop-target')
    const files = [...(event.dataTransfer?.files ?? [])]
    if (files.length && onFiles) onFiles(files)
    else if (onText) {
      const text = event.dataTransfer?.getData('text/plain')
      if (text) onText(text)
    }
  }
  el.addEventListener('dragenter', onEnter)
  el.addEventListener('dragover', onOver)
  el.addEventListener('dragleave', onLeave)
  el.addEventListener('drop', onDrop)
  return () => {
    el.removeEventListener('dragenter', onEnter)
    el.removeEventListener('dragover', onOver)
    el.removeEventListener('dragleave', onLeave)
    el.removeEventListener('drop', onDrop)
    el.classList.remove('is-drop-target')
  }
}
