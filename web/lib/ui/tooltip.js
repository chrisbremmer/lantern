// Tooltips: one shared bubble for the whole page.
//
//   tooltip(buttonEl, 'Undo', { shortcut: 'mod+z' })
//
// Shown after a short hover, at once on keyboard focus; hidden on leave, blur, press
// and Escape. Never shown for touch. A tooltip is extra help: the control must still
// have its own accessible name (a label or aria-label). While a tooltip that says more
// than that name is showing, the control is aria-describedby it.

import { h, replaceChildren } from './dom.js'
import { keys } from './keys.js'

const HOVER_DELAY_MS = 450
const GAP = 8

/** @type {HTMLElement | null} */
let bubble = null
let showTimer = 0
/** @type {Element | null} */
let shownFor = null
/** @type {'top' | 'bottom' | 'left' | 'right'} */
let shownPlacement = 'bottom'

function ensureBubble() {
  if (!bubble) {
    bubble = h('div.lt-tooltip', { role: 'tooltip', id: 'lt-tooltip', hidden: true })
    document.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape') hide()
      },
      true
    )
    // Scrolling moves the control: follow it while it is on screen (focusing a control
    // with the keyboard often scrolls it into view), otherwise put the tooltip away.
    document.addEventListener(
      'scroll',
      () => {
        if (!shownFor || !bubble || bubble.hidden) return
        const rect = shownFor.getBoundingClientRect()
        const onScreen = rect.bottom > 0 && rect.right > 0 && rect.top < document.documentElement.clientHeight && rect.left < document.documentElement.clientWidth
        if (shownFor.isConnected && onScreen) placeNear(bubble, rect, shownPlacement)
        else hide()
      },
      true
    )
  }
  // Keep it last in the body so it is above dialogs and menus.
  if (bubble.parentNode !== document.body || bubble.nextSibling) document.body.appendChild(bubble)
  return bubble
}

function hide() {
  clearTimeout(showTimer)
  showTimer = 0
  if (bubble) bubble.hidden = true
  if (shownFor?.getAttribute('aria-describedby') === 'lt-tooltip') shownFor.removeAttribute('aria-describedby')
  shownFor = null
}

/**
 * Put `box` next to `anchor`, on the wanted side when there is room, inside the viewport.
 * @param {HTMLElement} box   position: fixed
 * @param {DOMRect} anchor
 * @param {'top' | 'bottom' | 'left' | 'right'} placement
 * @param {number} gap
 */
export function placeNear(box, anchor, placement = 'bottom', gap = GAP) {
  const width = box.offsetWidth
  const height = box.offsetHeight
  const vw = document.documentElement.clientWidth
  const vh = document.documentElement.clientHeight
  const room = { top: anchor.top, bottom: vh - anchor.bottom, left: anchor.left, right: vw - anchor.right }
  const opposite = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' }
  const need = placement === 'top' || placement === 'bottom' ? height + gap : width + gap
  let side = placement
  if (room[side] < need && room[opposite[side]] > room[side]) side = opposite[side]

  let x
  let y
  if (side === 'top' || side === 'bottom') {
    x = anchor.left + anchor.width / 2 - width / 2
    y = side === 'top' ? anchor.top - gap - height : anchor.bottom + gap
  } else {
    x = side === 'left' ? anchor.left - gap - width : anchor.right + gap
    y = anchor.top + anchor.height / 2 - height / 2
  }
  x = Math.max(4, Math.min(vw - width - 4, x))
  y = Math.max(4, Math.min(vh - height - 4, y))
  box.style.left = `${Math.round(x)}px`
  box.style.top = `${Math.round(y)}px`
  box.dataset.side = side
}

/**
 * Give an element a tooltip.
 * @param {Element} target
 * @param {string | (() => string)} text  a function is called each time the tooltip opens
 * @param {{ shortcut?: string, placement?: 'top' | 'bottom' | 'left' | 'right' }} [options]
 *   shortcut: a chord such as 'mod+z', drawn as key caps after the text
 * @returns {() => void} call to remove the tooltip again
 */
export function tooltip(target, text, { shortcut, placement = 'bottom' } = {}) {
  const show = () => {
    const content = typeof text === 'function' ? text() : text
    if (!content && !shortcut) return
    if (!target.isConnected) return
    const el = ensureBubble()
    replaceChildren(
      el,
      content && h('span', null, content),
      shortcut && h('kbd.lt-kbd', null, keys.parts(shortcut).map((part) => h('span.lt-kbd__key', null, part)))
    )
    if (shownFor && shownFor !== target) hide()
    el.hidden = false
    placeNear(el, target.getBoundingClientRect(), placement)
    shownFor = target
    shownPlacement = placement
    // When the tooltip says more than the control's own name, it describes the control.
    const name = target.getAttribute('aria-label') ?? target.textContent?.trim()
    if (content && content !== name && !target.hasAttribute('aria-describedby')) target.setAttribute('aria-describedby', 'lt-tooltip')
  }
  const onEnter = (event) => {
    if (event.pointerType === 'touch') return
    clearTimeout(showTimer)
    showTimer = setTimeout(show, HOVER_DELAY_MS)
  }
  const onLeave = () => {
    if (shownFor === target || showTimer) hide()
  }
  const onFocus = () => {
    let viaKeyboard = true
    try {
      viaKeyboard = target.matches(':focus-visible')
    } catch {
      // Older engines without :focus-visible: show it.
    }
    if (viaKeyboard) show()
  }

  target.addEventListener('pointerenter', onEnter)
  target.addEventListener('pointerleave', onLeave)
  target.addEventListener('pointerdown', onLeave)
  target.addEventListener('focus', onFocus)
  target.addEventListener('blur', onLeave)
  return () => {
    target.removeEventListener('pointerenter', onEnter)
    target.removeEventListener('pointerleave', onLeave)
    target.removeEventListener('pointerdown', onLeave)
    target.removeEventListener('focus', onFocus)
    target.removeEventListener('blur', onLeave)
    if (shownFor === target) hide()
  }
}

/** Hide the tooltip now (after a view change, for example). */
export function hideTooltip() {
  hide()
}
