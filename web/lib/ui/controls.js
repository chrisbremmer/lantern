// Controls: buttons, tabs and everything with a value.
//
// Conventions (see docs/web-style-guide.md):
//   - `button`, `iconButton`, `kbd`, `badge` return the element itself;
//   - anything that holds a value returns a handle `{ el, value, set(v), … }`;
//     `set` never calls `onChange` — callbacks are for what the user did;
//   - every control is labelled: `label` is shown, or read to screen readers only
//     with `hideLabel: true`.

import { h, icon as makeIcon, uid, replaceChildren } from './dom.js'
import { keys } from './keys.js'
import { tooltip } from './tooltip.js'
import { PALETTE_HEX, COLOR_LABELS, wantsDarkInk } from './palette.js'

const KINDS = new Set(['primary', 'ghost', 'danger'])
const SIZES = new Set(['sm', 'md', 'lg'])

/**
 * A button.
 *
 *   button({ label: 'Run', icon: 'play', kind: 'primary', onClick: run, shortcut: 'mod+enter' })
 *
 * @param {object} o
 * @param {string} [o.label]      the text on the button
 * @param {string} [o.icon]       icon name, shown before the label
 * @param {'primary' | 'ghost' | 'danger'} [o.kind]  default: a plain key-cap button.
 *        One primary per group; ghost for toolbars; danger for destructive actions
 * @param {string} [o.title]      tooltip text
 * @param {(event: MouseEvent) => void} [o.onClick]
 * @param {'sm' | 'md' | 'lg'} [o.size]   24 / 32 / 44 px tall; default 'md'
 * @param {string} [o.shortcut]   a chord such as 'mod+enter', shown in the tooltip (it is not bound)
 * @param {boolean} [o.pressed]   makes it a toggle button (aria-pressed); change it with setPressed()
 * @param {boolean} [o.disabled]
 * @param {string} [o.href]       makes it a link that looks like a button (e.g. '#studio')
 * @param {string} [o.class]
 * @returns {HTMLButtonElement | HTMLAnchorElement}
 */
export function button({ label, icon, kind, title, onClick, size = 'md', shortcut, pressed, disabled = false, href, class: className } = {}) {
  const classes = ['lt-btn', KINDS.has(kind) && `lt-btn--${kind}`, SIZES.has(size) && size !== 'md' && `lt-btn--${size}`, className]
  const content = [icon && makeIcon(icon, { scale: size === 'sm' ? 1 : 2 }), label !== undefined && label !== '' && h('span.lt-btn__label', null, label)]
  const el = href
    ? h('a', { class: classes, href, onClick }, content)
    : h('button', { class: classes, type: 'button', disabled, onClick }, content)
  if (pressed !== undefined) el.setAttribute('aria-pressed', String(Boolean(pressed)))
  if (title || shortcut) tooltip(el, title ?? label ?? '', { shortcut })
  return el
}

/**
 * A square button that shows only an icon. `label` is required: it is the accessible
 * name and the tooltip.
 *
 *   iconButton({ icon: 'undo', label: 'Undo', shortcut: 'mod+z', onClick: undo })
 *
 * @param {object} o
 * @param {string} o.icon
 * @param {string} o.label
 * @param {'ghost' | 'default' | 'primary' | 'danger'} [o.kind]  default 'ghost' (flat, for toolbars);
 *        'default' is a key cap like button()
 * @param {(event: MouseEvent) => void} [o.onClick]
 * @param {'sm' | 'md' | 'lg'} [o.size]
 * @param {string} [o.shortcut]
 * @param {boolean} [o.pressed]
 * @param {boolean} [o.disabled]
 * @param {string} [o.href]
 * @param {string} [o.class]
 * @returns {HTMLButtonElement | HTMLAnchorElement}
 */
export function iconButton({ icon, label, kind = 'ghost', onClick, size = 'md', shortcut, pressed, disabled = false, href, class: className } = {}) {
  if (!label) console.warn(`iconButton({ icon: "${icon}" }) needs a label: it is the button's accessible name.`)
  const el = button({ icon, kind, onClick, size, pressed, disabled, href, class: ['lt-btn--icon', className].filter(Boolean).join(' ') })
  el.setAttribute('aria-label', label ?? icon)
  tooltip(el, label ?? icon, { shortcut })
  return el
}

/**
 * Set the pressed state of a toggle button made with `button` or `iconButton`.
 * @param {Element} el
 * @param {boolean} pressed
 */
export function setPressed(el, pressed) {
  el.setAttribute('aria-pressed', String(Boolean(pressed)))
}

/**
 * A key chord drawn as key caps: kbd('mod+shift+z') → ⌘ ⇧ Z on a Mac, Ctrl Shift Z elsewhere.
 * @param {string} chord
 * @returns {HTMLElement}
 */
export function kbd(chord) {
  return h('kbd.lt-kbd', { 'aria-label': keys.format(chord) }, keys.parts(chord).map((part) => h('span.lt-kbd__key', { 'aria-hidden': 'true' }, part)))
}

/**
 * A small label: badge('3', 'error'), badge('draft').
 * @param {string | number} text
 * @param {'info' | 'ok' | 'warn' | 'error' | 'accent'} [kind]
 * @returns {HTMLElement}
 */
export function badge(text, kind = 'info') {
  return h('span', { class: ['lt-badge', `lt-badge--${kind}`] }, String(text))
}

/**
 * Wrap a control with its label (and hint) the same way everywhere.
 * @param {object} o
 * @param {string} [o.label]
 * @param {Element} o.control
 * @param {string} [o.id]          id of the element the label is for
 * @param {boolean} [o.hideLabel]  keep the label for screen readers only
 * @param {boolean} [o.inline]     label to the left instead of above
 * @param {string} [o.hint]        a line of help under the control
 * @param {string} [o.class]
 * @returns {HTMLElement}
 */
export function field({ label, control, id, hideLabel = false, inline = false, hint, class: className }) {
  const hintId = hint ? uid('hint') : null
  if (hintId) (control.matches?.('input,select,textarea') ? control : control.querySelector?.('input,select,textarea') ?? control).setAttribute('aria-describedby', hintId)
  return h(
    'div',
    { class: ['lt-field', inline && 'lt-field--inline', className] },
    label !== undefined && label !== '' && h('label', { class: ['lt-field__label', hideLabel && 'lt-sr'], for: id }, label),
    control,
    hint && h('div.lt-field__hint', { id: hintId }, hint)
  )
}

/**
 * Tabs.
 *
 *   const t = tabs({ items: [{ id: 'code', label: 'Code', icon: 'code' }, …], active: 'code', onChange: show })
 *   parent.append(t.el);  t.setActive('map');  t.setBadge('code', '2')
 *
 * Arrow keys move between tabs, Home and End jump to the ends. `onChange(id)` is
 * called when the user picks a tab, not when you call `setActive`.
 *
 * @param {object} o
 * @param {{ id: string, label: string, icon?: string, title?: string, disabled?: boolean }[]} o.items
 * @param {string} [o.active]    default: the first item
 * @param {(id: string) => void} [o.onChange]
 * @param {string} [o.label]     accessible name of the tab list
 * @param {boolean} [o.vertical] stack the tabs
 * @param {boolean} [o.compact]  icons only (labels become tooltips)
 * @param {'md' | 'sm'} [o.size] 'sm' for tabs inside a tool or a panel: smaller type and
 *   one-pixel icons, so they read as a level below the studio's own tabs
 * @param {string} [o.class]
 * @returns {{ el: HTMLElement, active: string, setActive(id: string): void, setBadge(id: string, text: string | number | null, kind?: string): void, tab(id: string): HTMLElement | null }}
 */
export function tabs({ items, active, onChange, label, vertical = false, compact = false, size = 'md', class: className }) {
  const el = h('div', {
    class: ['lt-tabs', vertical && 'lt-tabs--vertical', compact && 'lt-tabs--compact', size === 'sm' && 'lt-tabs--sm', className],
    role: 'tablist',
    'aria-label': label,
    'aria-orientation': vertical ? 'vertical' : 'horizontal',
  })
  /** @type {Map<string, HTMLElement>} */
  const buttons = new Map()
  let current = active ?? items[0]?.id ?? ''

  const paint = () => {
    for (const [id, tabEl] of buttons) {
      const on = id === current
      tabEl.setAttribute('aria-selected', String(on))
      tabEl.tabIndex = on ? 0 : -1
    }
  }
  const choose = (id, byUser) => {
    if (!buttons.has(id) || id === current) return
    current = id
    paint()
    if (byUser) onChange?.(id)
  }

  for (const item of items) {
    const tabEl = h(
      'button.lt-tab',
      {
        type: 'button',
        role: 'tab',
        disabled: Boolean(item.disabled),
        dataset: { id: item.id },
        'aria-label': compact ? item.label : undefined,
        onClick: () => choose(item.id, true),
      },
      item.icon && makeIcon(item.icon, { scale: size === 'sm' ? 1 : 2 }),
      !compact && h('span.lt-tab__label', null, item.label),
      h('span.lt-tab__badge', { hidden: true })
    )
    if (item.title || compact) tooltip(tabEl, item.title ?? item.label)
    buttons.set(item.id, tabEl)
    el.appendChild(tabEl)
  }

  el.addEventListener('keydown', (event) => {
    const order = items.filter((item) => !item.disabled).map((item) => item.id)
    const index = order.indexOf(current)
    const [prev, next] = vertical ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight']
    let target = null
    if (event.key === next) target = order[(index + 1) % order.length]
    else if (event.key === prev) target = order[(index - 1 + order.length) % order.length]
    else if (event.key === 'Home') target = order[0]
    else if (event.key === 'End') target = order[order.length - 1]
    if (target === null || target === undefined) return
    event.preventDefault()
    choose(target, true)
    buttons.get(target)?.focus()
    // focus() leaves a half-hidden tab half hidden when the list scrolls sideways.
    buttons.get(target)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  })

  paint()
  return {
    el,
    get active() {
      return current
    },
    setActive(id) {
      choose(id, false)
    },
    setBadge(id, text, kind = 'accent') {
      const slot = buttons.get(id)?.querySelector('.lt-tab__badge')
      if (!slot) return
      const empty = text === null || text === undefined || text === ''
      slot.hidden = empty
      slot.textContent = empty ? '' : String(text)
      slot.className = `lt-tab__badge lt-badge lt-badge--${kind}`
    },
    tab(id) {
      return buttons.get(id) ?? null
    },
  }
}

/**
 * A segmented control: pick exactly one of a few options (a tool, a brush size, a mode).
 *
 *   const s = segmented({ label: 'Tool', hideLabel: true, value: 'pencil', onChange: setTool,
 *     items: [{ id: 'pencil', icon: 'pencil', label: 'Pencil', shortcut: 'b' }, …] })
 *
 * With `icon` and no visible text the label becomes the tooltip. Arrow keys move.
 *
 * @param {object} o
 * @param {{ id: string, label: string, icon?: string, shortcut?: string, disabled?: boolean, iconOnly?: boolean }[]} o.items
 * @param {string} [o.value]
 * @param {(id: string) => void} [o.onChange]
 * @param {string} [o.label]
 * @param {boolean} [o.hideLabel]
 * @param {boolean} [o.inline]
 * @param {boolean} [o.iconOnly]   show only the icons of items that have one
 * @param {boolean} [o.vertical]   a column (a tool box)
 * @param {'sm' | 'md'} [o.size]
 * @param {string} [o.class]
 * @returns {{ el: HTMLElement, value: string, set(id: string): void, item(id: string): HTMLElement | null }}
 */
export function segmented({ items, value, onChange, label, hideLabel = false, inline = false, iconOnly = false, vertical = false, size = 'md', class: className }) {
  const group = h('div', {
    class: ['lt-seg', vertical && 'lt-seg--vertical', size === 'sm' && 'lt-seg--sm'],
    role: 'radiogroup',
    'aria-label': label,
    'aria-orientation': vertical ? 'vertical' : undefined,
  })
  /** @type {Map<string, HTMLElement>} */
  const buttons = new Map()
  let current = value ?? items[0]?.id ?? ''

  const paint = () => {
    for (const [id, itemEl] of buttons) {
      const on = id === current
      itemEl.setAttribute('aria-checked', String(on))
      itemEl.tabIndex = on ? 0 : -1
    }
  }
  const choose = (id, byUser) => {
    if (!buttons.has(id) || id === current) return
    current = id
    paint()
    if (byUser) onChange?.(id)
  }

  for (const item of items) {
    const bare = Boolean(item.icon) && (iconOnly || item.iconOnly)
    const itemEl = h(
      'button.lt-seg__item',
      {
        type: 'button',
        role: 'radio',
        disabled: Boolean(item.disabled),
        dataset: { id: item.id },
        'aria-label': bare ? item.label : undefined,
        onClick: () => choose(item.id, true),
      },
      item.icon && makeIcon(item.icon, { scale: size === 'sm' ? 1 : 2 }),
      !bare && h('span', null, item.label)
    )
    if (bare || item.shortcut) tooltip(itemEl, item.label, { shortcut: item.shortcut })
    buttons.set(item.id, itemEl)
    group.appendChild(itemEl)
  }

  group.addEventListener('keydown', (event) => {
    const order = items.filter((item) => !item.disabled).map((item) => item.id)
    const index = order.indexOf(current)
    let target = null
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') target = order[(index + 1) % order.length]
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') target = order[(index - 1 + order.length) % order.length]
    else if (event.key === 'Home') target = order[0]
    else if (event.key === 'End') target = order[order.length - 1]
    if (target === null || target === undefined) return
    event.preventDefault()
    choose(target, true)
    buttons.get(target)?.focus()
  })

  paint()
  const el = label && !hideLabel ? field({ label, control: group, inline, class: className }) : group
  if (el === group && className) group.classList.add(...className.split(/\s+/).filter(Boolean))
  return {
    el,
    get value() {
      return current
    },
    set(id) {
      choose(id, false)
    },
    item(id) {
      return buttons.get(id) ?? null
    },
  }
}

/**
 * An on/off switch.
 *
 *   const grid = toggle({ label: 'Grid', checked: true, onChange: (on) => … })
 *
 * @param {object} o
 * @param {string} o.label
 * @param {boolean} [o.checked]
 * @param {(checked: boolean) => void} [o.onChange]
 * @param {boolean} [o.hideLabel]
 * @param {boolean} [o.disabled]
 * @param {string} [o.class]
 * @returns {{ el: HTMLElement, input: HTMLInputElement, value: boolean, set(checked: boolean): void }}
 */
export function toggle({ label, checked = false, onChange, hideLabel = false, disabled = false, class: className }) {
  const input = /** @type {HTMLInputElement} */ (
    h('input.lt-toggle__input', { type: 'checkbox', role: 'switch', checked: Boolean(checked), disabled, onChange: () => onChange?.(input.checked) })
  )
  const el = h(
    'label',
    { class: ['lt-toggle', className] },
    input,
    h('span.lt-toggle__track', { 'aria-hidden': 'true' }, h('span.lt-toggle__knob')),
    h('span', { class: ['lt-toggle__label', hideLabel && 'lt-sr'] }, label)
  )
  return {
    el,
    input,
    get value() {
      return input.checked
    },
    set(next) {
      input.checked = Boolean(next)
    },
  }
}

/**
 * A check box, for a list of independent options (the eight sprite flags).
 *
 *   checkbox({ label: 'Solid', checked: true, onChange })
 *
 * @param {object} o
 * @param {string} o.label
 * @param {boolean} [o.checked]
 * @param {(checked: boolean) => void} [o.onChange]
 * @param {boolean} [o.hideLabel]
 * @param {boolean} [o.disabled]
 * @param {string} [o.class]
 * @returns {{ el: HTMLElement, input: HTMLInputElement, value: boolean, set(checked: boolean): void }}
 */
export function checkbox({ label, checked = false, onChange, hideLabel = false, disabled = false, class: className }) {
  const input = /** @type {HTMLInputElement} */ (
    h('input.lt-check__input', { type: 'checkbox', checked: Boolean(checked), disabled, onChange: () => onChange?.(input.checked) })
  )
  const el = h(
    'label',
    { class: ['lt-check', className] },
    input,
    h('span.lt-check__box', { 'aria-hidden': 'true' }, makeIcon('check', { scale: 1 })),
    h('span', { class: ['lt-check__label', hideLabel && 'lt-sr'] }, label)
  )
  return {
    el,
    input,
    get value() {
      return input.checked
    },
    set(next) {
      input.checked = Boolean(next)
    },
  }
}

/**
 * A slider.
 *
 *   const attack = slider({ label: 'Attack', min: 0, max: 255, value: 8, onInput: (v) => … })
 *
 * `onInput` fires while dragging, `onChange` when the user lets go.
 *
 * @param {object} o
 * @param {string} o.label
 * @param {number} [o.min]  default 0
 * @param {number} [o.max]  default 100
 * @param {number} [o.step] default 1
 * @param {number} [o.value]
 * @param {(value: number) => void} [o.onInput]
 * @param {(value: number) => void} [o.onChange]
 * @param {(value: number) => string} [o.format]  the read-out; default the number
 * @param {boolean} [o.showValue]  default true
 * @param {boolean} [o.hideLabel]
 * @param {boolean} [o.inline]
 * @param {boolean} [o.disabled]
 * @param {string} [o.class]
 * @returns {{ el: HTMLElement, input: HTMLInputElement, value: number, set(value: number): void }}
 */
export function slider({ label, min = 0, max = 100, step = 1, value = min, onInput, onChange, format = String, showValue = true, hideLabel = false, inline = false, disabled = false, class: className }) {
  const id = uid('slider')
  const readout = h('output.lt-slider__value', { for: id })
  const input = /** @type {HTMLInputElement} */ (
    h('input.lt-slider__input', { type: 'range', id, min, max, step, disabled })
  )
  input.value = String(value)
  const paint = () => {
    const span = Number(input.max) - Number(input.min) || 1
    const fraction = (Number(input.value) - Number(input.min)) / span
    input.style.setProperty('--fill', `${(fraction * 100).toFixed(2)}%`)
    const text = format(Number(input.value))
    readout.textContent = text
    input.setAttribute('aria-valuetext', text)
  }
  input.addEventListener('input', () => {
    paint()
    onInput?.(Number(input.value))
  })
  input.addEventListener('change', () => onChange?.(Number(input.value)))
  paint()
  const control = h('div.lt-slider', null, input, showValue && readout)
  const el = field({ label, control, id, hideLabel, inline, class: className })
  return {
    el,
    input,
    get value() {
      return Number(input.value)
    },
    set(next) {
      input.value = String(next)
      paint()
    },
  }
}

/**
 * A number with − and + buttons.
 *
 *   const speed = stepper({ label: 'Speed', min: 1, max: 255, value: 6, onChange: (n) => … })
 *
 * The number can be typed; ↑ and ↓ change it by one step, Page Up/Down by ten. Holding
 * a button repeats. Values are clamped to min … max (or wrap around with `wrap`).
 *
 * @param {object} o
 * @param {string} o.label
 * @param {number} [o.min]   default 0
 * @param {number} [o.max]   default 99
 * @param {number} [o.step]  default 1
 * @param {number} [o.value]
 * @param {(value: number) => void} [o.onChange]
 * @param {(value: number) => string} [o.format]  how the number is written (e.g. two hex digits)
 * @param {(text: string) => number} [o.parse]    the inverse of `format`; default Number
 * @param {boolean} [o.wrap]   going past an end comes round to the other
 * @param {number} [o.digits]  width of the number box in characters; default fits `max`
 * @param {boolean} [o.hideLabel]
 * @param {boolean} [o.inline]
 * @param {boolean} [o.disabled]
 * @param {string} [o.class]
 * @returns {{ el: HTMLElement, input: HTMLInputElement, value: number, set(value: number): void }}
 */
export function stepper({ label, min = 0, max = 99, step = 1, value = min, onChange, format = String, parse = Number, wrap = false, digits, hideLabel = false, inline = false, disabled = false, class: className }) {
  const id = uid('stepper')
  let current = clampStep(value, min, max, wrap)
  const input = /** @type {HTMLInputElement} */ (
    h('input.lt-stepper__input', {
      id,
      type: 'text',
      inputMode: 'numeric',
      autocomplete: 'off',
      spellcheck: false,
      disabled,
      role: 'spinbutton',
      'aria-valuemin': min,
      'aria-valuemax': max,
      style: { width: `calc(${digits ?? Math.max(format(max).length, format(min).length)}ch + 16px)` },
    })
  )
  const paint = () => {
    input.value = format(current)
    input.setAttribute('aria-valuenow', String(current))
    input.setAttribute('aria-valuetext', format(current))
    if (!wrap) {
      minus.disabled = disabled || current <= min
      plus.disabled = disabled || current >= max
    }
  }
  const commit = (next, byUser) => {
    const clamped = clampStep(next, min, max, wrap)
    const changed = clamped !== current
    current = clamped
    paint()
    if (changed && byUser) onChange?.(current)
  }
  const nudge = (delta) => commit(current + delta, true)

  const minus = stepButton('minus', `Decrease ${label}`, () => nudge(-step))
  const plus = stepButton('plus', `Increase ${label}`, () => nudge(step))
  minus.disabled = plus.disabled = disabled

  input.addEventListener('change', () => {
    const typed = parse(input.value.trim())
    commit(Number.isFinite(typed) ? Math.round(typed / step) * step : current, true)
  })
  input.addEventListener('focus', () => input.select())
  input.addEventListener('keydown', (event) => {
    const delta = { ArrowUp: step, ArrowDown: -step, PageUp: step * 10, PageDown: -step * 10 }[event.key]
    if (delta !== undefined) {
      event.preventDefault()
      // Paging stops at the ends even when single steps wrap round.
      if (Math.abs(delta) > step) commit(Math.min(max, Math.max(min, current + delta)), true)
      else nudge(delta)
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      commit(event.key === 'Home' ? min : max, true)
      input.select()
    } else if (event.key === 'Enter') {
      // Take what was typed now; Enter must not also press a dialog's default button.
      event.preventDefault()
      event.stopPropagation()
      const typed = parse(input.value.trim())
      commit(Number.isFinite(typed) ? Math.round(typed / step) * step : current, true)
      input.select()
    }
  })

  paint()
  const control = h('div.lt-stepper', null, minus, input, plus)
  const el = field({ label, control, id, hideLabel, inline, class: className })
  return {
    el,
    input,
    get value() {
      return current
    },
    set(next) {
      commit(next, false)
    },
  }
}

function clampStep(value, min, max, wrap) {
  if (!Number.isFinite(value)) return min
  if (wrap) {
    const span = max - min + 1
    return ((((value - min) % span) + span) % span) + min
  }
  return Math.min(max, Math.max(min, value))
}

/** A − or + button that repeats while it is held down. */
function stepButton(iconName, label, action) {
  let timer = 0
  const stop = () => {
    clearTimeout(timer)
    timer = 0
  }
  const el = h(
    'button.lt-stepper__btn',
    {
      type: 'button',
      tabIndex: -1,
      'aria-label': label,
      onPointerdown: (event) => {
        if (event.button !== 0) return
        action()
        let delay = 350
        const repeat = () => {
          if (el.disabled) return stop()
          action()
          delay = 60
          timer = setTimeout(repeat, delay)
        }
        timer = setTimeout(repeat, delay)
      },
      onPointerup: stop,
      onPointerleave: stop,
      onPointercancel: stop,
      // Keyboard and assistive-technology activation arrives as a click with no pointer.
      onClick: (event) => {
        if (event.detail === 0) action()
      },
    },
    makeIcon(iconName, { scale: 1 })
  )
  return /** @type {HTMLButtonElement} */ (el)
}

/**
 * A drop-down list (a native <select>, so it works with touch and screen readers).
 *
 *   const wave = select({ label: 'Wave', value: 2, onChange: (v) => …,
 *     options: [{ value: 0, label: 'Pulse 12.5%' }, { value: 2, label: 'Square' }] })
 *
 * Option values keep their type: pass numbers, get numbers back.
 *
 * @param {object} o
 * @param {string} o.label
 * @param {(string | number | { value: any, label: string, disabled?: boolean })[]} o.options
 * @param {any} [o.value]
 * @param {(value: any) => void} [o.onChange]
 * @param {boolean} [o.hideLabel]
 * @param {boolean} [o.inline]
 * @param {boolean} [o.disabled]
 * @param {string} [o.class]
 * @returns {{ el: HTMLElement, input: HTMLSelectElement, value: any, set(value: any): void, setOptions(options: any[], value?: any): void }}
 */
export function select({ label, options, value, onChange, hideLabel = false, inline = false, disabled = false, class: className }) {
  const id = uid('select')
  const input = /** @type {HTMLSelectElement} */ (h('select.lt-select__input', { id, disabled }))
  let list = []
  const setOptions = (next, selected) => {
    list = next.map((option) => (option !== null && typeof option === 'object' ? option : { value: option, label: String(option) }))
    replaceChildren(input, list.map((option, index) => h('option', { value: String(index), disabled: Boolean(option.disabled) }, option.label)))
    if (selected !== undefined) set(selected)
  }
  const set = (next) => {
    const index = list.findIndex((option) => option.value === next)
    input.selectedIndex = index
  }
  setOptions(options, value === undefined ? undefined : value)
  if (value === undefined && list.length) input.selectedIndex = 0
  input.addEventListener('change', () => onChange?.(list[input.selectedIndex]?.value))
  const control = h('div.lt-select', null, input, makeIcon('chevron-down', { scale: 1, class: 'lt-select__arrow' }))
  const el = field({ label, control, id, hideLabel, inline, class: className })
  return {
    el,
    input,
    get value() {
      return list[input.selectedIndex]?.value
    },
    set,
    setOptions,
  }
}

/**
 * A text box (or a multi-line one).
 *
 *   const title = textField({ label: 'Title', value: cart.meta.title, maxLength: 40, onChange: rename })
 *   const find  = textField({ label: 'Find', hideLabel: true, icon: 'search', placeholder: 'Find', onInput: search })
 *
 * @param {object} o
 * @param {string} o.label
 * @param {string} [o.value]
 * @param {string} [o.placeholder]
 * @param {(value: string) => void} [o.onInput]   every keystroke
 * @param {(value: string) => void} [o.onChange]  on blur or Enter
 * @param {(value: string) => void} [o.onEnter]   Enter in a single-line field
 * @param {string} [o.type]        'text' (default), 'search', 'password', 'url' …
 * @param {string} [o.icon]        an icon inside the box, on the left
 * @param {boolean} [o.multiline]  a <textarea>
 * @param {number} [o.rows]        for multiline; default 4
 * @param {number} [o.maxLength]
 * @param {boolean} [o.mono]       monospace (code, cart text)
 * @param {string} [o.hint]
 * @param {boolean} [o.readOnly]
 * @param {boolean} [o.hideLabel]
 * @param {boolean} [o.inline]
 * @param {boolean} [o.disabled]
 * @param {string} [o.class]
 * @returns {{ el: HTMLElement, input: HTMLInputElement | HTMLTextAreaElement, value: string, set(value: string): void, focus(): void, setError(message: string | null): void }}
 */
export function textField({ label, value = '', placeholder, onInput, onChange, onEnter, type = 'text', icon, multiline = false, rows = 4, maxLength, mono = false, hint, readOnly = false, hideLabel = false, inline = false, disabled = false, class: className }) {
  const id = uid('text')
  const shared = { id, placeholder, maxLength, readOnly, disabled, spellcheck: false, autocomplete: 'off', autocapitalize: 'off' }
  const input = /** @type {HTMLInputElement | HTMLTextAreaElement} */ (
    multiline ? h('textarea.lt-text__input', { ...shared, rows }) : h('input.lt-text__input', { ...shared, type })
  )
  input.value = value
  input.addEventListener('input', () => onInput?.(input.value))
  input.addEventListener('change', () => onChange?.(input.value))
  if (!multiline) {
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && onEnter && !event.isComposing) {
        event.preventDefault()
        onEnter(input.value)
      }
    })
  }
  const errorEl = h('div.lt-field__error', { id: uid('error'), role: 'alert', hidden: true })
  const box = h('div', { class: ['lt-text', mono && 'lt-text--mono', multiline && 'lt-text--multiline'] }, icon && makeIcon(icon, { scale: 1, class: 'lt-text__icon' }), input)
  const el = field({ label, control: box, id, hideLabel, inline, hint, class: className })
  el.appendChild(errorEl)
  return {
    el,
    input,
    get value() {
      return input.value
    },
    set(next) {
      input.value = next
    },
    focus() {
      input.focus()
      if (!multiline) input.select()
    },
    setError(message) {
      const has = Boolean(message)
      errorEl.hidden = !has
      errorEl.textContent = has ? String(message) : ''
      box.classList.toggle('is-invalid', has)
      if (has) input.setAttribute('aria-invalid', 'true')
      else input.removeAttribute('aria-invalid')
      if (has) input.setAttribute('aria-errormessage', errorEl.id)
      else input.removeAttribute('aria-errormessage')
    },
  }
}

/**
 * A meter: a row of lamps that light up, for CPU and memory use.
 *
 *   const cpu = meter({ label: 'CPU', max: 500000, format: (v, max) => `${Math.round(v / max * 100)}%` })
 *   cpu.set(runtime.stats.cycles)
 *
 * Cheap to update every frame: the DOM changes only when a lamp changes.
 *
 * @param {object} o
 * @param {string} o.label
 * @param {number} [o.value]
 * @param {number} [o.max]        default 100
 * @param {number} [o.segments]   how many lamps; default 20
 * @param {(value: number, max: number) => string} [o.format]  the read-out; default a percentage
 * @param {number} [o.warnAt]     fraction from which lamps are flame-coloured; default 0.75
 * @param {number} [o.dangerAt]   fraction from which lamps are ember-coloured; default 0.9
 * @param {boolean} [o.showValue] default true
 * @param {boolean} [o.hideLabel]
 * @param {string} [o.class]
 * @returns {{ el: HTMLElement, value: number, set(value: number, max?: number): void }}
 */
export function meter({ label, value = 0, max = 100, segments = 20, format = (v, m) => `${Math.round((v / (m || 1)) * 100)}%`, warnAt = 0.75, dangerAt = 0.9, showValue = true, hideLabel = false, class: className }) {
  const lamps = []
  for (let i = 0; i < segments; i++) {
    const at = (i + 1) / segments
    lamps.push(h('i', { class: ['lt-meter__lamp', at > dangerAt ? 'lt-meter__lamp--danger' : at > warnAt ? 'lt-meter__lamp--warn' : null] }))
  }
  const bar = h('div.lt-meter__bar', { role: 'meter', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': max }, lamps)
  const readout = h('span.lt-meter__value')
  const el = h('div', { class: ['lt-meter', className] }, h('span', { class: ['lt-meter__label', hideLabel && 'lt-sr'], 'aria-hidden': 'true' }, label), bar, showValue && readout)

  let current = NaN
  let limit = max
  let lit = -1
  let text = ''
  const set = (next, nextMax = limit) => {
    current = next
    limit = nextMax
    const fraction = Math.min(1, Math.max(0, next / (limit || 1)))
    // Any use at all lights the first lamp; only a full meter lights the last.
    const count = fraction === 0 ? 0 : Math.max(1, Math.min(segments, fraction >= 1 ? segments : Math.floor(fraction * segments + 0.5)))
    if (count !== lit) {
      for (let i = 0; i < segments; i++) lamps[i].classList.toggle('is-on', i < count)
      lit = count
    }
    const nextText = format(next, limit)
    if (nextText !== text) {
      text = nextText
      readout.textContent = text
      bar.setAttribute('aria-valuenow', String(next))
      bar.setAttribute('aria-valuemax', String(limit))
      bar.setAttribute('aria-valuetext', text)
    }
  }
  set(value, max)
  return {
    el,
    get value() {
      return current
    },
    set,
  }
}

/**
 * The 16 colours of the palette, with a primary and a secondary selection.
 *
 *   const pal = swatchGrid({ primary: 6, secondary: 0, onChange: ({ primary, secondary }) => … })
 *   pal.setColors(paletteBytesToHex(machine.frontPalette))   // when a cart reprograms the palette
 *
 * Click (or Enter/Space) picks the primary colour; right-click, Shift+click or
 * Shift+Enter picks the secondary. Arrow keys move; X swaps the two.
 *
 * @param {object} o
 * @param {number} [o.primary]     default 6 (lantern)
 * @param {number} [o.secondary]   default 0 (night); pass null for a single-selection grid
 * @param {(selection: { primary: number, secondary: number | null }) => void} [o.onChange]
 * @param {string[]} [o.colors]    16 CSS colours; default Lantern-16
 * @param {number} [o.columns]     default 8 (two rows); 16 for a strip, 4 for a block
 * @param {number} [o.size]        swatch size in CSS px; default 24
 * @param {string} [o.label]       accessible name; default 'Palette'
 * @param {string} [o.class]
 * @returns {{ el: HTMLElement, primary: number, secondary: number | null, set(selection: { primary?: number, secondary?: number | null }): void, swap(): void, setColors(colors: string[]): void }}
 */
export function swatchGrid({ primary = 6, secondary = 0, onChange, colors = PALETTE_HEX, columns = 8, size = 24, label = 'Palette', class: className } = {}) {
  const single = secondary === null
  let first = primary
  let second = secondary
  let focusIndex = primary
  const el = h('div', {
    class: ['lt-swatches', className],
    role: 'group',
    'aria-label': label,
    style: { '--swatch-columns': columns, '--swatch-size': `${size}px` },
  })
  /** @type {HTMLElement[]} */
  const cells = []

  const paint = () => {
    cells.forEach((cell, index) => {
      cell.setAttribute('aria-pressed', String(index === first))
      cell.toggleAttribute('data-primary', index === first)
      cell.toggleAttribute('data-secondary', !single && index === second)
      cell.tabIndex = index === focusIndex ? 0 : -1
      const marks = [!single && index === first && 'primary', !single && index === second && 'secondary'].filter(Boolean)
      cell.setAttribute('aria-label', [describe(index), ...marks].join(', '))
    })
  }
  const pick = (index, asSecondary, byUser) => {
    if (asSecondary && !single) second = index
    else first = index
    focusIndex = index
    paint()
    if (byUser) onChange?.({ primary: first, secondary: second })
  }
  const swap = (byUser) => {
    if (single) return
    ;[first, second] = [second, first]
    paint()
    if (byUser) onChange?.({ primary: first, secondary: second })
  }
  const describe = (index) => `${index} ${COLOR_LABELS[index] ?? ''}`.trim()
  const setColors = (next) => {
    cells.forEach((cell, index) => {
      const color = next[index] ?? '#000000'
      cell.style.setProperty('--swatch', color)
      cell.classList.toggle('lt-swatch--light', /^#[0-9a-f]{6}$/i.test(color) && wantsDarkInk(color))
    })
  }

  for (let index = 0; index < 16; index++) {
    const cell = h('button.lt-swatch', {
      type: 'button',
      dataset: { index },
      'aria-label': describe(index),
      onClick: (event) => pick(index, event.shiftKey, true),
      onContextmenu: (event) => {
        event.preventDefault()
        pick(index, true, true)
      },
    })
    tooltip(cell, describe(index))
    cells.push(cell)
    el.appendChild(cell)
  }

  // Arrow keys start from the swatch that really has focus, however it got it.
  el.addEventListener('focusin', (event) => {
    const index = cells.indexOf(/** @type {HTMLElement} */ (event.target))
    if (index < 0 || index === focusIndex) return
    focusIndex = index
    paint()
  })
  el.addEventListener('keydown', (event) => {
    const moves = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }
    if (event.key in moves) {
      const next = focusIndex + moves[event.key]
      if (next >= 0 && next < 16) {
        focusIndex = next
        paint()
        cells[next].focus()
      }
      event.preventDefault()
    } else if ((event.key === 'Enter' || event.key === ' ') && event.shiftKey) {
      pick(focusIndex, true, true)
      event.preventDefault()
    } else if (event.key.toLowerCase() === 'x' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      swap(true)
      event.preventDefault()
    }
  })

  setColors(colors)
  paint()
  return {
    el,
    get primary() {
      return first
    },
    get secondary() {
      return second
    },
    set({ primary: nextPrimary, secondary: nextSecondary } = {}) {
      if (nextPrimary !== undefined) first = nextPrimary
      if (nextSecondary !== undefined && !single) second = nextSecondary
      focusIndex = first
      paint()
    },
    swap() {
      swap(false)
    },
    setColors,
  }
}
