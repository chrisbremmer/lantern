import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  BTN,
  KEY_CODES,
  CONTROLS,
  STICK_THRESHOLD,
  keyId,
  keyToButton,
  gamepadToButtons,
  KeyState,
  InputMapper,
  buttonNames,
} from '../../../../web/lib/input.js'
import { BUTTON } from '../../../../src/spec/memory.js'

/** A key event as a browser would deliver it. */
function keyEvent(type, code, extra = {}) {
  return Object.assign(new Event(type, { cancelable: true }), { code, key: '', repeat: false, ...extra })
}

/** A standard-mapping gamepad with the given buttons down and stick position. */
function gamepad(down = [], axes = [0, 0, 0, 0], extra = {}) {
  const buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: down.includes(i), value: down.includes(i) ? 1 : 0 }))
  return { connected: true, mapping: 'standard', buttons, axes, ...extra }
}

function mapper(opts = {}) {
  const target = new EventTarget()
  const events = new EventTarget()
  const changes = []
  const input = new InputMapper({
    target,
    gamepadEvents: events,
    getGamepads: () => null,
    onChange: (a, b) => changes.push([a, b]),
    ...opts,
  })
  return { input, target, events, changes }
}

test('button masks follow the machine bit order', () => {
  assert.deepEqual(BTN, { LEFT: 1, RIGHT: 2, UP: 4, DOWN: 8, A: 16, B: 32, START: 64 })
  for (const [name, bit] of Object.entries(BUTTON)) assert.equal(BTN[name], 1 << bit)
})

test('the keyboard layout of the spec: arrows or WASD, Z K Space, X L, Enter', () => {
  const expected = {
    ArrowLeft: 'LEFT', KeyA: 'LEFT',
    ArrowRight: 'RIGHT', KeyD: 'RIGHT',
    ArrowUp: 'UP', KeyW: 'UP',
    ArrowDown: 'DOWN', KeyS: 'DOWN',
    KeyZ: 'A', KeyK: 'A', Space: 'A',
    KeyX: 'B', KeyL: 'B',
    Enter: 'START', NumpadEnter: 'START',
  }
  assert.deepEqual(Object.keys(KEY_CODES).sort(), Object.keys(expected).sort())
  for (const [code, name] of Object.entries(expected)) {
    assert.equal(keyToButton({ code }), BTN[name], code)
  }
})

test('keys that are not buttons map to 0', () => {
  for (const code of ['KeyQ', 'Tab', 'Escape', 'ShiftLeft', 'F5', 'Digit1', 'KeyB']) {
    assert.equal(keyToButton({ code }), 0, code)
  }
  assert.equal(keyToButton({}), 0)
})

test('events without a code fall back to the key name', () => {
  assert.equal(keyToButton({ code: '', key: 'ArrowLeft' }), BTN.LEFT)
  assert.equal(keyToButton({ code: '', key: 'Z' }), BTN.A)
  assert.equal(keyToButton({ key: ' ' }), BTN.A)
  assert.equal(keyToButton({ key: 'Enter' }), BTN.START)
  assert.equal(keyToButton({ key: 'q' }), 0)
  assert.equal(keyId({ code: 'KeyZ', key: 'z' }), 'KeyZ')
  assert.equal(keyId({ code: '', key: 'Z' }), 'key:z')
  assert.equal(keyId({}), '')
})

test('the code wins over the key: positions, not letters', () => {
  // On an AZERTY keyboard the key in the W position types "z".
  assert.equal(keyToButton({ code: 'KeyW', key: 'z' }), BTN.UP)
})

test('KeyState: a button stays down until every key for it is released', () => {
  const keys = new KeyState()
  assert.equal(keys.down({ code: 'ArrowLeft' }), true)
  assert.equal(keys.down({ code: 'KeyA' }), true)
  assert.equal(keys.bits, BTN.LEFT)
  assert.equal(keys.up({ code: 'ArrowLeft' }), true)
  assert.equal(keys.bits, BTN.LEFT, 'A is still held')
  assert.equal(keys.up({ code: 'KeyA' }), true)
  assert.equal(keys.bits, 0)
})

test('KeyState: unknown keys and stray key-ups change nothing', () => {
  const keys = new KeyState()
  assert.equal(keys.down({ code: 'KeyQ' }), false)
  assert.equal(keys.up({ code: 'KeyZ' }), false)
  assert.equal(keys.bits, 0)
  keys.down({ code: 'KeyZ' })
  keys.down({ code: 'ArrowUp' })
  assert.equal(keys.bits, BTN.A | BTN.UP)
  keys.clear()
  assert.equal(keys.bits, 0)
  assert.equal(keys.up({ code: 'KeyZ' }), false)
})

test('gamepad: buttons 0 / 1 are A / B, 9 is START, 12–15 the d-pad', () => {
  assert.equal(gamepadToButtons(gamepad([0])), BTN.A)
  assert.equal(gamepadToButtons(gamepad([1])), BTN.B)
  assert.equal(gamepadToButtons(gamepad([9])), BTN.START)
  assert.equal(gamepadToButtons(gamepad([12])), BTN.UP)
  assert.equal(gamepadToButtons(gamepad([13])), BTN.DOWN)
  assert.equal(gamepadToButtons(gamepad([14])), BTN.LEFT)
  assert.equal(gamepadToButtons(gamepad([15])), BTN.RIGHT)
  assert.equal(gamepadToButtons(gamepad([0, 1, 9, 12, 15])), BTN.A | BTN.B | BTN.START | BTN.UP | BTN.RIGHT)
  assert.equal(gamepadToButtons(gamepad([2, 3, 4, 5, 6, 7, 8, 10, 11, 16])), 0, 'other buttons do nothing')
})

test('gamepad: the left stick is a d-pad past the threshold', () => {
  assert.equal(STICK_THRESHOLD, 0.5)
  assert.equal(gamepadToButtons(gamepad([], [-1, 0])), BTN.LEFT)
  assert.equal(gamepadToButtons(gamepad([], [1, 0])), BTN.RIGHT)
  assert.equal(gamepadToButtons(gamepad([], [0, -1])), BTN.UP)
  assert.equal(gamepadToButtons(gamepad([], [0, 1])), BTN.DOWN)
  assert.equal(gamepadToButtons(gamepad([], [0.7, -0.7])), BTN.RIGHT | BTN.UP)
  assert.equal(gamepadToButtons(gamepad([], [0.49, -0.49])), 0)
  assert.equal(gamepadToButtons(gamepad([], [0.5, 0])), BTN.RIGHT)
  assert.equal(gamepadToButtons(gamepad([], [0, 0, 1, 1])), 0, 'the right stick does nothing')
})

test('gamepad: odd pads never throw', () => {
  assert.equal(gamepadToButtons(null), 0)
  assert.equal(gamepadToButtons({}), 0)
  assert.equal(gamepadToButtons({ buttons: [], axes: [] }), 0)
  assert.equal(gamepadToButtons({ buttons: [{ pressed: true }], axes: [1] }), BTN.A)
  assert.equal(gamepadToButtons({ buttons: [0, 1] }), BTN.B, 'numbers as button values')
  assert.equal(gamepadToButtons({ buttons: [{ pressed: false, value: 0.9 }] }), BTN.A, 'an analogue button pressed far enough')
})

test('InputMapper: key presses on the target change pad 1', () => {
  const { input, target, changes } = mapper()
  assert.equal(input.buttons, 0)
  target.dispatchEvent(keyEvent('keydown', 'ArrowRight'))
  assert.equal(input.buttons, BTN.RIGHT)
  target.dispatchEvent(keyEvent('keydown', 'KeyZ'))
  assert.equal(input.buttons, BTN.RIGHT | BTN.A)
  target.dispatchEvent(keyEvent('keyup', 'ArrowRight'))
  assert.equal(input.buttons, BTN.A)
  target.dispatchEvent(keyEvent('keyup', 'KeyZ'))
  assert.equal(input.buttons, 0)
  assert.deepEqual(changes, [[2, 0], [18, 0], [16, 0], [0, 0]])
  assert.equal(input.buttons2, 0)
})

test('InputMapper: console keys are preventDefaulted, other keys are left alone', () => {
  const { target } = mapper()
  const space = keyEvent('keydown', 'Space')
  target.dispatchEvent(space)
  assert.equal(space.defaultPrevented, true, 'Space must not scroll the page')
  const up = keyEvent('keyup', 'Space')
  target.dispatchEvent(up)
  assert.equal(up.defaultPrevented, true)
  const tab = keyEvent('keydown', 'Tab')
  target.dispatchEvent(tab)
  assert.equal(tab.defaultPrevented, false, 'Tab must still move focus')
  const q = keyEvent('keydown', 'KeyQ')
  target.dispatchEvent(q)
  assert.equal(q.defaultPrevented, false)
})

test('InputMapper: auto-repeat is swallowed without changing anything', () => {
  const { input, target, changes } = mapper()
  target.dispatchEvent(keyEvent('keydown', 'ArrowDown'))
  const repeat = keyEvent('keydown', 'ArrowDown', { repeat: true })
  target.dispatchEvent(repeat)
  assert.equal(repeat.defaultPrevented, true)
  assert.equal(input.buttons, BTN.DOWN)
  assert.equal(changes.length, 1)
})

test('InputMapper: shortcuts with Ctrl, Alt or the command key are not buttons', () => {
  const { input, target } = mapper()
  for (const mod of ['ctrlKey', 'metaKey', 'altKey']) {
    const e = keyEvent('keydown', 'Enter', { [mod]: true })
    target.dispatchEvent(e)
    assert.equal(input.buttons, 0, mod)
    assert.equal(e.defaultPrevented, false, mod)
  }
  // Shift is fine: it is not a shortcut modifier.
  target.dispatchEvent(keyEvent('keydown', 'KeyX', { shiftKey: true }))
  assert.equal(input.buttons, BTN.B)
})

test('InputMapper: a key released while a modifier is held is still released', () => {
  const { input, target } = mapper()
  target.dispatchEvent(keyEvent('keydown', 'KeyZ'))
  target.dispatchEvent(keyEvent('keyup', 'KeyZ', { metaKey: true }))
  assert.equal(input.buttons, 0)
})

test('InputMapper: losing focus releases every key', () => {
  const { input, target, changes } = mapper()
  target.dispatchEvent(keyEvent('keydown', 'ArrowLeft'))
  target.dispatchEvent(keyEvent('keydown', 'KeyX'))
  target.dispatchEvent(new Event('blur'))
  assert.equal(input.buttons, 0)
  assert.deepEqual(changes.at(-1), [0, 0])
  // The key-up that arrives later (or never) is harmless.
  target.dispatchEvent(keyEvent('keyup', 'ArrowLeft'))
  assert.equal(input.buttons, 0)
})

test('InputMapper: keys elsewhere on the page are not seen', () => {
  const { input } = mapper()
  const elsewhere = new EventTarget()
  elsewhere.dispatchEvent(keyEvent('keydown', 'KeyZ'))
  assert.equal(input.buttons, 0)
})

test('InputMapper: attach moves the listeners, detach removes them and releases keys', () => {
  const { input, target } = mapper()
  const other = new EventTarget()
  target.dispatchEvent(keyEvent('keydown', 'KeyZ'))
  input.attach(other)
  assert.equal(input.buttons, 0, 'keys held on the old target are released')
  target.dispatchEvent(keyEvent('keydown', 'KeyZ'))
  assert.equal(input.buttons, 0)
  other.dispatchEvent(keyEvent('keydown', 'KeyX'))
  assert.equal(input.buttons, BTN.B)
  input.detach()
  assert.equal(input.buttons, 0)
  other.dispatchEvent(keyEvent('keydown', 'KeyX'))
  assert.equal(input.buttons, 0)
})

test('InputMapper: touch bits merge into pad 1', () => {
  const { input, target, changes } = mapper()
  input.setTouchButtons(BTN.A | BTN.UP)
  assert.equal(input.buttons, BTN.A | BTN.UP)
  target.dispatchEvent(keyEvent('keydown', 'ArrowLeft'))
  assert.equal(input.buttons, BTN.A | BTN.UP | BTN.LEFT)
  input.setTouchButtons(0)
  assert.equal(input.buttons, BTN.LEFT)
  input.setTouchButtons(0xfff)
  assert.equal(input.buttons, 0x7f, 'only the 7 button bits')
  assert.equal(changes.length, 4)
  input.setTouchButtons(0xfff)
  assert.equal(changes.length, 4, 'no change, no callback')
})

test('InputMapper: the first gamepad joins pad 1, the second is pad 2', () => {
  let pads = [gamepad([0]), gamepad([1], [-1, 0])]
  const { input, target } = mapper({ getGamepads: () => pads })
  input.poll()
  assert.equal(input.buttons, BTN.A)
  assert.equal(input.buttons2, BTN.B | BTN.LEFT)
  target.dispatchEvent(keyEvent('keydown', 'ArrowUp'))
  assert.equal(input.buttons, BTN.A | BTN.UP)
  pads = [gamepad([]), gamepad([9])]
  input.poll()
  assert.equal(input.buttons, BTN.UP)
  assert.equal(input.buttons2, BTN.START)
})

test('InputMapper: empty slots and disconnected pads are skipped', () => {
  const pads = [null, gamepad([0], [0, 0], { connected: false }), gamepad([1]), null, gamepad([9])]
  const { input } = mapper({ getGamepads: () => pads })
  input.poll()
  assert.equal(input.buttons, BTN.B)
  assert.equal(input.buttons2, BTN.START)
})

test('InputMapper: gamepads are not read until one announces itself', () => {
  let reads = 0
  let pads = [null, null, null, null]
  const { input, events } = mapper({
    getGamepads: () => {
      reads++
      return pads
    },
  })
  const afterConstruction = reads
  for (let i = 0; i < 100; i++) input.poll()
  assert.equal(reads, afterConstruction, 'no gamepad: poll() must cost nothing')

  pads = [gamepad([0]), null, null, null]
  events.dispatchEvent(new Event('gamepadconnected'))
  input.poll()
  assert.equal(input.buttons, BTN.A)
  assert.equal(reads, afterConstruction + 1)

  // Unplugged: one more read notices, the button is released, and polling stops again.
  pads = [null, null, null, null]
  events.dispatchEvent(new Event('gamepaddisconnected'))
  input.poll()
  assert.equal(input.buttons, 0)
  const settled = reads
  for (let i = 0; i < 10; i++) input.poll()
  assert.equal(reads, settled)
})

test('InputMapper: a getGamepads that throws means no gamepads', () => {
  const { input, events } = mapper({
    getGamepads: () => {
      throw new DOMException('blocked by permissions policy', 'SecurityError')
    },
  })
  events.dispatchEvent(new Event('gamepadconnected'))
  input.poll()
  assert.equal(input.buttons, 0)
})

test('InputMapper: script buttons play either pad and are cleared by releaseAll', () => {
  const { input, target } = mapper()
  input.setScriptButtons(BTN.RIGHT, BTN.A)
  assert.equal(input.buttons, BTN.RIGHT)
  assert.equal(input.buttons2, BTN.A)
  target.dispatchEvent(keyEvent('keydown', 'KeyZ'))
  input.setTouchButtons(BTN.B)
  input.releaseAll()
  assert.equal(input.buttons, 0)
  assert.equal(input.buttons2, 0)
})

test('InputMapper: latch() still reports a tap that came and went between two ticks', () => {
  const { input, target } = mapper()
  assert.equal(input.latch(), 0)
  target.dispatchEvent(keyEvent('keydown', 'KeyZ'))
  target.dispatchEvent(keyEvent('keyup', 'KeyZ'))
  assert.equal(input.buttons, 0, 'nothing is held any more')
  assert.equal(input.latch(), BTN.A, 'but the next tick sees the press')
  assert.equal(input.latch(), 0, 'for one tick only')
})

test('InputMapper: latch() of a held button is just the held button, tick after tick', () => {
  const { input, target } = mapper()
  target.dispatchEvent(keyEvent('keydown', 'ArrowLeft'))
  assert.equal(input.latch(), BTN.LEFT)
  assert.equal(input.latch(), BTN.LEFT)
  target.dispatchEvent(keyEvent('keyup', 'ArrowLeft'))
  target.dispatchEvent(keyEvent('keydown', 'ArrowRight'))
  assert.equal(input.latch(), BTN.RIGHT, 'a button the game already saw held is simply released')
  assert.equal(input.latch(), BTN.RIGHT)
  target.dispatchEvent(keyEvent('keyup', 'ArrowRight'))
  assert.equal(input.latch(), 0)
})

test('InputMapper: latch() does not invent presses out of the live getter', () => {
  const { input, target } = mapper()
  target.dispatchEvent(keyEvent('keydown', 'KeyZ'))
  for (let i = 0; i < 5; i++) assert.equal(input.buttons, BTN.A)
  assert.equal(input.latch(), BTN.A)
  target.dispatchEvent(keyEvent('keyup', 'KeyZ'))
  for (let i = 0; i < 5; i++) assert.equal(input.buttons, 0)
  assert.equal(input.latch(), 0)
})

test('InputMapper: latch() catches quick taps on the touch pad and from scripts, and latch2() on pad 2', () => {
  const { input } = mapper()
  input.setTouchButtons(BTN.B)
  input.setTouchButtons(0)
  assert.equal(input.latch(), BTN.B)
  assert.equal(input.latch(), 0)
  input.setScriptButtons(BTN.UP, BTN.START)
  input.setScriptButtons(0, 0)
  assert.equal(input.latch(), BTN.UP)
  assert.equal(input.latch2(), BTN.START)
  assert.equal(input.latch2(), 0)
})

test('InputMapper: keys released by losing focus are still latched once', () => {
  const { input, target } = mapper()
  target.dispatchEvent(keyEvent('keydown', 'KeyX'))
  target.dispatchEvent(new Event('blur'))
  assert.equal(input.latch(), BTN.B)
  assert.equal(input.latch(), 0)
})

test('InputMapper: destroy removes every listener', () => {
  const { input, target, events } = mapper({ getGamepads: () => [gamepad([0])] })
  input.destroy()
  target.dispatchEvent(keyEvent('keydown', 'KeyZ'))
  assert.equal(input.buttons, 0)
  events.dispatchEvent(new Event('gamepadconnected'))
  input.destroy() // twice is fine
})

test('InputMapper: works with no target and no window', () => {
  const input = new InputMapper({ target: null, gamepadEvents: null, getGamepads: () => null })
  input.poll()
  input.setTouchButtons(BTN.START)
  assert.equal(input.buttons, BTN.START)
  input.detach()
  input.destroy()
})

test('buttonNames spells bits the way input scripts do', () => {
  assert.equal(buttonNames(0), '-')
  assert.equal(buttonNames(BTN.LEFT | BTN.A), 'LEFT+A')
  assert.equal(buttonNames(0x7f), 'LEFT+RIGHT+UP+DOWN+A+B+START')
})

test('the controls legend names every button', () => {
  assert.deepEqual(CONTROLS.map((c) => c.button), ['Move', 'A', 'B', 'START'])
  for (const c of CONTROLS) assert.ok(c.keys.length > 0 && c.gamepad.length > 0)
})
