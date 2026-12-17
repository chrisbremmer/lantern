// The on-screen pad: a d-pad, A, B and START for fingers. Pointer events come in here,
// web/views/play/pad-core.js decides which buttons they hold, and the result goes to
// `onChange(bits)` (the player hands it to `runtime.setTouchButtons`).
//
// Every finger is tracked by its pointer id, so a thumb on the d-pad and a thumb on A
// are independent, and a finger may slide from one button to the next.

import * as ui from '../../lib/ui.js'
import { PadState, BTN } from './pad-core.js'

const { h } = ui

const PARTS = [
  ['UP', 'arrow-up'],
  ['LEFT', 'arrow-left'],
  ['RIGHT', 'arrow-right'],
  ['DOWN', 'arrow-down'],
]

/**
 * @param {{ onChange: (bits: number) => void }} o
 * @returns {{ el: HTMLElement, bits: number, release(): void, destroy(): void }}
 */
export function touchPad({ onChange }) {
  const state = new PadState()

  const arms = PARTS.map(([name, icon]) => h('span.play-pad__arm', { dataset: { btn: name } }, ui.icon(icon)))
  const dpad = h('div.play-pad__dpad', { dataset: { zone: 'dpad' }, role: 'img', 'aria-label': 'Direction pad' }, arms, h('span.play-pad__hub', { 'aria-hidden': 'true' }))
  const a = h('span.play-pad__key.play-pad__key--a', { dataset: { btn: 'A' }, role: 'img', 'aria-label': 'Button A' }, ui.pixelText('A', { scale: 3, color: 'paper', decorative: true }))
  const b = h('span.play-pad__key.play-pad__key--b', { dataset: { btn: 'B' }, role: 'img', 'aria-label': 'Button B' }, ui.pixelText('B', { scale: 3, color: 'paper', decorative: true }))
  const start = h('span.play-pad__start', { dataset: { btn: 'START' }, role: 'img', 'aria-label': 'START button' }, ui.pixelText('START', { scale: 1, color: 'body', decorative: true }))
  const buttons = h('div.play-pad__buttons', { dataset: { zone: 'buttons' } }, b, a)
  const el = h('div.play-pad', { role: 'group', 'aria-label': 'On-screen pad' }, dpad, start, buttons)

  const marks = [
    [BTN.UP, arms[0]],
    [BTN.LEFT, arms[1]],
    [BTN.RIGHT, arms[2]],
    [BTN.DOWN, arms[3]],
    [BTN.A, a],
    [BTN.B, b],
    [BTN.START, start],
  ]

  const zones = () => ({
    dpad: dpad.getBoundingClientRect(),
    a: a.getBoundingClientRect(),
    b: b.getBoundingClientRect(),
    start: start.getBoundingClientRect(),
  })

  let shown = 0
  const changed = () => {
    const bits = state.bits
    if (bits === shown) return
    shown = bits
    for (const [mask, part] of marks) part.classList.toggle('is-held', (bits & mask) !== 0)
    onChange(bits)
  }

  const onDown = (event) => {
    // A second mouse button, or a pen's barrel button, is not a finger.
    if (event.pointerType === 'mouse' && event.button !== 0) return
    event.preventDefault()
    const zone = state.down(event.pointerId, zones(), event.clientX, event.clientY)
    if (zone !== null) {
      // Keep hearing from this finger when it slides off the pad.
      try {
        el.setPointerCapture(event.pointerId)
      } catch {
        // Not every pointer can be captured; the finger then stops counting when it leaves.
      }
    }
    changed()
  }
  const onMove = (event) => {
    if (state.fingers === 0) return
    if (state.move(event.pointerId, zones(), event.clientX, event.clientY)) changed()
  }
  const onUp = (event) => {
    if (state.up(event.pointerId)) changed()
  }
  // Only the pad's own capture counts: one that a child loses when the pad takes over is not a lift.
  const onLost = (event) => {
    if (event.target === el) onUp(event)
  }
  const stop = (event) => {
    if (event.cancelable) event.preventDefault()
  }

  el.addEventListener('pointerdown', onDown)
  el.addEventListener('pointermove', onMove)
  el.addEventListener('pointerup', onUp)
  el.addEventListener('pointercancel', onUp)
  el.addEventListener('lostpointercapture', onLost)
  // No menus, selections or drags from a long press.
  el.addEventListener('contextmenu', stop)
  el.addEventListener('dragstart', stop)
  el.addEventListener('selectstart', stop)
  // Where touch-action is not honoured, this still keeps the page from scrolling under a thumb.
  el.addEventListener('touchstart', stop, { passive: false })
  el.addEventListener('touchmove', stop, { passive: false })

  return {
    el,
    get bits() {
      return state.bits
    },
    release() {
      if (state.clear()) changed()
    },
    destroy() {
      state.clear()
      changed()
      el.remove()
    },
  }
}
