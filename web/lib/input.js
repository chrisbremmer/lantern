// Keyboard, gamepads and the on-screen pad → the machine's button bits.
// See docs/spec/08-web.md §5.
//
//   pad 1   arrow keys or WASD     A = Z, K or Space     B = X or L     START = Enter
//   gamepads (standard mapping): d-pad or left stick, buttons 0 / 1 = A / B, button 9 = START;
//   the first gamepad plays pad 1 together with the keyboard, the second is pad 2.
//
// The mapping itself is plain functions over plain objects, so it is unit-tested
// without a browser; InputMapper only adds the listeners.

import { BUTTON } from '../../src/spec/memory.js'

/** Button bit masks, as `machine.tick(buttons0, buttons1)` takes them. */
export const BTN = Object.freeze({
  LEFT: 1 << BUTTON.LEFT,
  RIGHT: 1 << BUTTON.RIGHT,
  UP: 1 << BUTTON.UP,
  DOWN: 1 << BUTTON.DOWN,
  A: 1 << BUTTON.A,
  B: 1 << BUTTON.B,
  START: 1 << BUTTON.START,
})

/**
 * Physical keys (`KeyboardEvent.code`) → button mask. Codes name the position of a
 * key, so WASD stays a diamond and Z/X stay neighbours on every keyboard layout.
 */
export const KEY_CODES = Object.freeze({
  ArrowLeft: BTN.LEFT,
  ArrowRight: BTN.RIGHT,
  ArrowUp: BTN.UP,
  ArrowDown: BTN.DOWN,
  KeyA: BTN.LEFT,
  KeyD: BTN.RIGHT,
  KeyW: BTN.UP,
  KeyS: BTN.DOWN,
  KeyZ: BTN.A,
  KeyK: BTN.A,
  Space: BTN.A,
  KeyX: BTN.B,
  KeyL: BTN.B,
  Enter: BTN.START,
  NumpadEnter: BTN.START,
})

/** `KeyboardEvent.key` (lower-cased) → button mask, for events that carry no code. */
const KEY_NAMES = Object.freeze({
  arrowleft: BTN.LEFT,
  arrowright: BTN.RIGHT,
  arrowup: BTN.UP,
  arrowdown: BTN.DOWN,
  left: BTN.LEFT,
  right: BTN.RIGHT,
  up: BTN.UP,
  down: BTN.DOWN,
  a: BTN.LEFT,
  d: BTN.RIGHT,
  w: BTN.UP,
  s: BTN.DOWN,
  z: BTN.A,
  k: BTN.A,
  ' ': BTN.A,
  spacebar: BTN.A,
  x: BTN.B,
  l: BTN.B,
  enter: BTN.START,
})

/** How the controls are described to a player (for a controls legend). */
export const CONTROLS = Object.freeze([
  { button: 'Move', keys: ['Arrow keys', 'W A S D'], gamepad: 'D-pad or left stick' },
  { button: 'A', keys: ['Z', 'K', 'Space'], gamepad: 'Button 1 (bottom)' },
  { button: 'B', keys: ['X', 'L'], gamepad: 'Button 2 (right)' },
  { button: 'START', keys: ['Enter'], gamepad: 'Start' },
])

/**
 * The name under which a key event's key is tracked while it is held: its code, or
 * its key when the event has no code (some virtual keyboards). '' if it has neither.
 * @param {{ code?: string, key?: string }} event
 * @returns {string}
 */
export function keyId(event) {
  if (typeof event.code === 'string' && event.code !== '') return event.code
  if (typeof event.key === 'string' && event.key !== '') return 'key:' + event.key.toLowerCase()
  return ''
}

/**
 * The button a key event stands for.
 * @param {{ code?: string, key?: string }} event
 * @returns {number} a button mask, or 0 when the key is not a console button
 */
export function keyToButton(event) {
  if (typeof event.code === 'string' && event.code !== '') return KEY_CODES[event.code] ?? 0
  if (typeof event.key === 'string') return KEY_NAMES[event.key.toLowerCase()] ?? 0
  return 0
}

/** How far a stick must be pushed before it counts as a direction. */
export const STICK_THRESHOLD = 0.5

/**
 * The buttons a gamepad is holding, read with the indices of the standard mapping.
 * A pad with fewer buttons or axes simply never presses the missing ones.
 *
 * @param {{ buttons?: ArrayLike<{ pressed: boolean } | number>, axes?: ArrayLike<number> } | null} pad
 * @returns {number} button bits
 */
export function gamepadToButtons(pad) {
  if (!pad) return 0
  const buttons = pad.buttons
  const axes = pad.axes
  let bits = 0
  if (buttons) {
    if (isDown(buttons[0])) bits |= BTN.A
    if (isDown(buttons[1])) bits |= BTN.B
    if (isDown(buttons[9])) bits |= BTN.START
    if (isDown(buttons[12])) bits |= BTN.UP
    if (isDown(buttons[13])) bits |= BTN.DOWN
    if (isDown(buttons[14])) bits |= BTN.LEFT
    if (isDown(buttons[15])) bits |= BTN.RIGHT
  }
  if (axes && axes.length >= 2) {
    const x = axes[0]
    const y = axes[1]
    if (x <= -STICK_THRESHOLD) bits |= BTN.LEFT
    else if (x >= STICK_THRESHOLD) bits |= BTN.RIGHT
    if (y <= -STICK_THRESHOLD) bits |= BTN.UP
    else if (y >= STICK_THRESHOLD) bits |= BTN.DOWN
  }
  return bits
}

function isDown(button) {
  if (button === undefined || button === null) return false
  if (typeof button === 'number') return button > 0.5
  return button.pressed === true || button.value > 0.5
}

/**
 * Which keys are held, and the button bits that makes. Two keys may stand for the
 * same button (left arrow and A): the button stays down until both are released.
 */
export class KeyState {
  constructor() {
    /** Held keys: keyId → button mask. @type {Map<string, number>} */
    this._held = new Map()
    /** Button bits of everything held. */
    this.bits = 0
  }

  /**
   * @param {{ code?: string, key?: string }} event a keydown
   * @returns {boolean} true if the key is a console button
   */
  down(event) {
    const mask = keyToButton(event)
    if (mask === 0) return false
    this._held.set(keyId(event), mask)
    this.bits |= mask
    return true
  }

  /**
   * @param {{ code?: string, key?: string }} event a keyup
   * @returns {boolean} true if the key was being held as a console button
   */
  up(event) {
    if (!this._held.delete(keyId(event))) return false
    let bits = 0
    for (const mask of this._held.values()) bits |= mask
    this.bits = bits
    return true
  }

  /** Let go of everything (the console lost focus). */
  clear() {
    this._held.clear()
    this.bits = 0
  }
}

function defaultGetGamepads() {
  try {
    const nav = globalThis.navigator
    if (nav && typeof nav.getGamepads === 'function') return nav.getGamepads()
  } catch {
    // Blocked by a permissions policy: no gamepads then.
  }
  return null
}

/**
 * @typedef {object} InputOptions
 * @property {EventTarget | null} [target] the element that must have focus for keys to
 *   count (see `attach`)
 * @property {EventTarget | null} [gamepadEvents] where `gamepadconnected` /
 *   `gamepaddisconnected` are announced; default: the window, if there is one
 * @property {() => ArrayLike<object | null> | null} [getGamepads] default:
 *   `navigator.getGamepads()`
 * @property {(pad1: number, pad2: number) => void} [onChange] called when the bits of
 *   either pad change
 */

/**
 * Merges every input device into the two pads' button bits.
 *
 * Keys count only while `target` has focus: the listeners sit on that element, and
 * everything is released when it loses focus. Console keys are `preventDefault`ed so
 * that arrows and Space do not scroll the page; keys pressed together with Ctrl, Alt
 * or the command key are left alone (they are shortcuts, not buttons).
 */
export class InputMapper {
  /** @param {InputOptions} [opts] */
  constructor(opts = {}) {
    this._keys = new KeyState()
    this._touch = 0
    this._pad1 = 0 // gamepad bits as of the last poll()
    this._pad2 = 0
    this._script1 = 0
    this._script2 = 0
    this._last1 = 0
    this._last2 = 0
    this._seen1 = 0 // every button that went down since the last latch()
    this._seen2 = 0
    this._target = null
    this._getGamepads = opts.getGamepads ?? defaultGetGamepads
    this._onChange = opts.onChange ?? null
    /** Whether a gamepad may be connected: only then is poll() worth its garbage. */
    this._gamepadsLikely = false

    this._onKeyDown = (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (event.repeat) {
        if (keyToButton(event) !== 0) event.preventDefault()
        return
      }
      if (this._keys.down(event)) {
        event.preventDefault()
        this._changed()
      }
    }
    this._onKeyUp = (event) => {
      if (this._keys.up(event)) {
        event.preventDefault()
        this._changed()
      }
    }
    this._onBlur = () => {
      if (this._keys.bits !== 0) {
        this._keys.clear()
        this._changed()
      }
    }
    this._onGamepad = () => {
      this._gamepadsLikely = true
    }

    this._gamepadEvents = opts.gamepadEvents === undefined ? defaultWindow() : opts.gamepadEvents
    if (this._gamepadEvents) {
      this._gamepadEvents.addEventListener('gamepadconnected', this._onGamepad)
      this._gamepadEvents.addEventListener('gamepaddisconnected', this._onGamepad)
    }
    // A pad that was already in use on this page before the console was made.
    this._gamepadsLikely = countGamepads(this._readGamepads()) > 0

    if (opts.target) this.attach(opts.target)
  }

  /**
   * Listen for keys on `target` (and stop listening on the previous target).
   * @param {EventTarget | null} target
   */
  attach(target) {
    this.detach()
    if (!target) return
    this._target = target
    target.addEventListener('keydown', this._onKeyDown)
    target.addEventListener('keyup', this._onKeyUp)
    target.addEventListener('blur', this._onBlur)
  }

  /** Stop listening for keys and release the ones that were held. */
  detach() {
    const target = this._target
    if (!target) return
    target.removeEventListener('keydown', this._onKeyDown)
    target.removeEventListener('keyup', this._onKeyUp)
    target.removeEventListener('blur', this._onBlur)
    this._target = null
    this._onBlur()
  }

  /** Remove every listener. */
  destroy() {
    this.detach()
    if (this._gamepadEvents) {
      this._gamepadEvents.removeEventListener('gamepadconnected', this._onGamepad)
      this._gamepadEvents.removeEventListener('gamepaddisconnected', this._onGamepad)
      this._gamepadEvents = null
    }
  }

  /**
   * Buttons held on the on-screen pad (they play pad 1).
   * @param {number} bits
   */
  setTouchButtons(bits) {
    const next = bits & 0x7f
    if (next === this._touch) return
    this._touch = next
    this._changed()
  }

  /**
   * Buttons held by something that is not a device: a demo script, a test.
   * @param {number} bits1 pad 1
   * @param {number} [bits2] pad 2
   */
  setScriptButtons(bits1, bits2 = 0) {
    const a = bits1 & 0x7f
    const b = bits2 & 0x7f
    if (a === this._script1 && b === this._script2) return
    this._script1 = a
    this._script2 = b
    this._changed()
  }

  /** Release everything: keys, touch and script buttons. */
  releaseAll() {
    this._keys.clear()
    this._touch = 0
    this._script1 = 0
    this._script2 = 0
    this._changed()
  }

  /**
   * Read the gamepads. Call once per machine tick, before reading `buttons`.
   * Costs nothing until a gamepad has announced itself.
   */
  poll() {
    if (!this._gamepadsLikely) return
    const pads = this._readGamepads()
    let first = 0
    let second = 0
    let seen = 0
    if (pads) {
      for (let i = 0; i < pads.length && seen < 2; i++) {
        const pad = pads[i]
        if (!pad || pad.connected === false) continue
        if (seen === 0) first = gamepadToButtons(pad)
        else second = gamepadToButtons(pad)
        seen++
      }
    }
    if (seen === 0) this._gamepadsLikely = false
    if (first !== this._pad1 || second !== this._pad2) {
      this._pad1 = first
      this._pad2 = second
      this._changed()
    }
  }

  /** Pad 1: keyboard, first gamepad, the on-screen pad and any script, merged. */
  get buttons() {
    return this._keys.bits | this._pad1 | this._touch | this._script1
  }

  /** Pad 2: the second gamepad (and any script). */
  get buttons2() {
    return this._pad2 | this._script2
  }

  /**
   * Pad 1's bits for the machine tick that is about to run: what is held now, plus
   * anything that was pressed and already let go again since the previous latch. A
   * tap that falls between two ticks (a quick finger, or a page that hitched) is thus
   * still seen by the game, for one tick.
   * @returns {number}
   */
  latch() {
    const bits = this._seen1 | this.buttons
    this._seen1 = 0
    return bits
  }

  /** Pad 2's bits for the next machine tick; see latch(). @returns {number} */
  latch2() {
    const bits = this._seen2 | this.buttons2
    this._seen2 = 0
    return bits
  }

  _readGamepads() {
    try {
      return this._getGamepads()
    } catch {
      return null
    }
  }

  _changed() {
    const a = this.buttons
    const b = this.buttons2
    this._seen1 |= a
    this._seen2 |= b
    if (a === this._last1 && b === this._last2) return
    this._last1 = a
    this._last2 = b
    if (this._onChange) this._onChange(a, b)
  }
}

function countGamepads(pads) {
  let n = 0
  if (pads) {
    for (let i = 0; i < pads.length; i++) {
      if (pads[i] && pads[i].connected !== false) n++
    }
  }
  return n
}

function defaultWindow() {
  const w = globalThis.window
  return w && typeof w.addEventListener === 'function' ? w : null
}

/**
 * Button bits as text, in bit order: `LEFT+A`, or `-` for none.
 * @param {number} bits
 * @returns {string}
 */
export function buttonNames(bits) {
  const names = []
  for (const name of Object.keys(BTN)) {
    if (bits & BTN[name]) names.push(name)
  }
  return names.length ? names.join('+') : '-'
}
