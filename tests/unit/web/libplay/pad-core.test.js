// The on-screen pad's arithmetic: which buttons a set of fingers holds.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BTN, DEAD_ZONE, SLOP, dpadBits, zoneAt, zoneBits, PadState } from '../../../../web/views/play/pad-core.js'

// A pad laid out as on a 390 px phone: d-pad on the left, B and A staggered on the
// right, START below in the middle.
const ZONES = {
  dpad: { left: 24, top: 500, width: 168, height: 168 },
  b: { left: 218, top: 570, width: 68, height: 68 },
  a: { left: 298, top: 530, width: 68, height: 68 },
  start: { left: 153, top: 690, width: 84, height: 32 },
}
const centre = (r) => [r.left + r.width / 2, r.top + r.height / 2]
const [DX, DY] = centre(ZONES.dpad)

test('the d-pad gives four directions of 60° and four diagonals of 30°', () => {
  assert.equal(dpadBits(-50, 0, 84), BTN.LEFT)
  assert.equal(dpadBits(50, 0, 84), BTN.RIGHT)
  assert.equal(dpadBits(0, -50, 84), BTN.UP)
  assert.equal(dpadBits(0, 50, 84), BTN.DOWN)
  assert.equal(dpadBits(-50, -50, 84), BTN.LEFT | BTN.UP)
  assert.equal(dpadBits(50, -50, 84), BTN.RIGHT | BTN.UP)
  assert.equal(dpadBits(-50, 50, 84), BTN.LEFT | BTN.DOWN)
  assert.equal(dpadBits(50, 50, 84), BTN.RIGHT | BTN.DOWN)
  // 25° off the axis is still the axis; 35° is the diagonal.
  const at = (degrees) => dpadBits(60 * Math.cos((degrees * Math.PI) / 180), -60 * Math.sin((degrees * Math.PI) / 180), 84)
  assert.equal(at(25), BTN.RIGHT)
  assert.equal(at(35), BTN.RIGHT | BTN.UP)
  assert.equal(at(55), BTN.RIGHT | BTN.UP)
  assert.equal(at(65), BTN.UP)
  // Never opposite directions, wherever the thumb is.
  for (let degrees = 0; degrees < 360; degrees += 5) {
    const bits = at(degrees)
    assert.notEqual(bits, 0)
    assert.notEqual(bits & (BTN.LEFT | BTN.RIGHT), BTN.LEFT | BTN.RIGHT)
    assert.notEqual(bits & (BTN.UP | BTN.DOWN), BTN.UP | BTN.DOWN)
  }
})

test('the middle of the d-pad is dead, and a thumb far outside still steers', () => {
  assert.equal(dpadBits(0, 0, 84), 0)
  assert.equal(dpadBits(84 * DEAD_ZONE - 1, 0, 84), 0)
  assert.equal(dpadBits(84 * DEAD_ZONE + 1, 0, 84), BTN.RIGHT)
  assert.equal(dpadBits(-400, 10, 84), BTN.LEFT)
  assert.equal(dpadBits(10, 10, 0), 0, 'a pad with no size presses nothing')
})

test('a finger takes the zone it lands in, with a little slop, and nothing in the gaps', () => {
  assert.equal(zoneAt(ZONES, DX, DY), 'dpad')
  assert.equal(zoneAt(ZONES, ...centre(ZONES.a)), 'buttons')
  assert.equal(zoneAt(ZONES, ...centre(ZONES.b)), 'buttons')
  assert.equal(zoneAt(ZONES, ...centre(ZONES.start)), 'start')
  assert.equal(zoneAt(ZONES, ZONES.a.left + ZONES.a.width + SLOP - 1, ZONES.a.top + 10), 'buttons', 'just off the edge of A')
  assert.equal(zoneAt(ZONES, ZONES.dpad.left - SLOP + 1, DY), 'dpad', 'just off the edge of the d-pad')
  assert.equal(zoneAt(ZONES, 195, 420), null, 'above everything')
  assert.equal(zoneAt(ZONES, 380, 760), null, 'the corner')
  // Where the slop of two zones overlaps, an exact hit wins.
  assert.equal(zoneAt(ZONES, ZONES.b.left + 1, ZONES.b.top + 30), 'buttons')
})

test('between A and B the nearer one counts', () => {
  const [ax, ay] = centre(ZONES.a)
  const [bx, by] = centre(ZONES.b)
  assert.equal(zoneBits(ZONES, 'buttons', ax, ay), BTN.A)
  assert.equal(zoneBits(ZONES, 'buttons', bx, by), BTN.B)
  assert.equal(zoneBits(ZONES, 'buttons', bx + (ax - bx) * 0.4, by + (ay - by) * 0.4), BTN.B)
  assert.equal(zoneBits(ZONES, 'buttons', bx + (ax - bx) * 0.6, by + (ay - by) * 0.6), BTN.A)
  assert.equal(zoneBits(ZONES, 'buttons', 30, 30), 0, 'a button finger that wandered far away holds nothing')
  assert.equal(zoneBits(ZONES, 'start', ...centre(ZONES.start)), BTN.START)
  assert.equal(zoneBits(ZONES, 'start', 30, 30), 0)
})

test('holding a direction with one finger and pressing A with another gives both', () => {
  const pad = new PadState()
  assert.equal(pad.down(1, ZONES, DX - 50, DY), 'dpad')
  assert.equal(pad.bits, BTN.LEFT)
  assert.equal(pad.down(2, ZONES, ...centre(ZONES.a)), 'buttons')
  assert.equal(pad.bits, BTN.LEFT | BTN.A)
  assert.equal(pad.fingers, 2)
  // A is released; LEFT stays.
  assert.equal(pad.up(2), true)
  assert.equal(pad.bits, BTN.LEFT)
  // A again, then the direction is released; A stays.
  pad.down(3, ZONES, ...centre(ZONES.a))
  assert.equal(pad.up(1), true)
  assert.equal(pad.bits, BTN.A)
  assert.equal(pad.up(3), true)
  assert.equal(pad.bits, 0)
  assert.equal(pad.fingers, 0)
})

test('a finger keeps its zone: it rolls round the d-pad and slides between A and B', () => {
  const pad = new PadState()
  pad.down(1, ZONES, DX - 50, DY)
  assert.equal(pad.move(1, ZONES, DX - 50, DY - 2), false, 'a small move changes nothing')
  assert.equal(pad.move(1, ZONES, DX - 50, DY - 50), true)
  assert.equal(pad.bits, BTN.LEFT | BTN.UP)
  pad.move(1, ZONES, DX, DY - 50)
  assert.equal(pad.bits, BTN.UP)
  // Off the d-pad altogether, onto the A button: it is still a d-pad finger.
  pad.move(1, ZONES, ...centre(ZONES.a))
  assert.equal(pad.bits, BTN.RIGHT, 'a d-pad finger never presses A')
  pad.move(1, ZONES, DX, DY)
  assert.equal(pad.bits, 0, 'back in the middle')

  pad.down(2, ZONES, ...centre(ZONES.b))
  assert.equal(pad.bits, BTN.B)
  pad.move(2, ZONES, ...centre(ZONES.a))
  assert.equal(pad.bits, BTN.A, 'sliding from B to A changes button without lifting')
  pad.move(2, ZONES, DX, DY)
  assert.equal(pad.bits, 0, 'a button finger never steers')
})

test('two fingers on the same button: lifting one does not release it', () => {
  const pad = new PadState()
  pad.down(1, ZONES, ...centre(ZONES.a))
  pad.down(2, ZONES, ZONES.a.left + 5, ZONES.a.top + 5)
  assert.equal(pad.up(1), false, 'the button is still held by the other finger')
  assert.equal(pad.bits, BTN.A)
  assert.equal(pad.up(2), true)
  assert.equal(pad.bits, 0)
})

test('touches that miss, unknown fingers and clear()', () => {
  const pad = new PadState()
  assert.equal(pad.down(1, ZONES, 195, 420), null)
  assert.equal(pad.fingers, 0)
  assert.equal(pad.move(1, ZONES, DX - 50, DY), false, 'a finger that missed does not start steering by sliding in')
  assert.equal(pad.up(99), false)
  pad.down(1, ZONES, DX + 50, DY)
  pad.down(2, ZONES, ...centre(ZONES.start))
  assert.equal(pad.bits, BTN.RIGHT | BTN.START)
  assert.equal(pad.clear(), true)
  assert.equal(pad.bits, 0)
  assert.equal(pad.clear(), false, 'nothing left to clear')
  // A pointer id that comes back (the browser reuses them) starts afresh.
  pad.down(1, ZONES, ...centre(ZONES.b))
  assert.equal(pad.bits, BTN.B)
})
