import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseInputScript, formatButtons, BUTTON_NAMES } from '../../../src/host/input.js'

const LEFT = 1, RIGHT = 2, UP = 4, DOWN = 8, A = 16, B = 32, START = 64

test('the example from the spec', () => {
  const at = parseInputScript('0:- 30:RIGHT 90:RIGHT+A 96:RIGHT 200:-')
  assert.deepEqual(at(0), [0, 0])
  assert.deepEqual(at(29), [0, 0])
  assert.deepEqual(at(30), [RIGHT, 0])
  assert.deepEqual(at(89), [RIGHT, 0])
  assert.deepEqual(at(90), [RIGHT | A, 0])
  assert.deepEqual(at(95), [RIGHT | A, 0])
  assert.deepEqual(at(96), [RIGHT, 0])
  assert.deepEqual(at(199), [RIGHT, 0])
  assert.deepEqual(at(200), [0, 0])
  assert.deepEqual(at(100000), [0, 0])
})

test('every button has the bit the machine expects', () => {
  assert.deepEqual(BUTTON_NAMES, ['LEFT', 'RIGHT', 'UP', 'DOWN', 'A', 'B', 'START'])
  const at = parseInputScript('0:LEFT 1:RIGHT 2:UP 3:DOWN 4:A 5:B 6:START 7:LEFT+RIGHT+UP+DOWN+A+B+START')
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5, 6, 7].map((t) => at(t)[0]),
    [LEFT, RIGHT, UP, DOWN, A, B, START, 127]
  )
})

test('nothing is held before the first token, and the last token holds for ever', () => {
  const at = parseInputScript('10:A')
  assert.deepEqual(at(0), [0, 0])
  assert.deepEqual(at(9), [0, 0])
  assert.deepEqual(at(10), [A, 0])
  assert.deepEqual(at(1e9), [A, 0])
})

test('an empty script holds nothing', () => {
  for (const text of ['', '   \n\n', '# only a comment\n']) {
    const at = parseInputScript(text)
    assert.deepEqual(at(0), [0, 0])
    assert.deepEqual(at(500), [0, 0])
    assert.equal(at.lastTick, -1)
  }
})

test('pad 2 uses the 2. prefix and mixes with pad 1', () => {
  const at = parseInputScript('0:2.LEFT 5:A+2.B+2.START 9:1.UP+2.DOWN')
  assert.deepEqual(at(0), [0, LEFT])
  assert.deepEqual(at(5), [A, B | START])
  assert.deepEqual(at(9), [UP, DOWN])
})

test('comments, blank lines, tabs and CRLF line ends', () => {
  const at = parseInputScript('# walk right\r\n0:-\t30:RIGHT\r\n\r\n   # then jump\r\n  90:RIGHT+A\r\n')
  assert.deepEqual(at(30), [RIGHT, 0])
  assert.deepEqual(at(90), [RIGHT | A, 0])
  assert.equal(at.lastTick, 90)
})

// 07-interfaces §8: "whitespace-separated tokens … Lines starting with `#` are comments."
// A carriage return on its own ends a line as well, so a comment stops there and the
// tokens after it count (found at reconcile time: they used to vanish into the comment).
test('a lone carriage return ends a line, and so ends a comment', () => {
  const at = parseInputScript('# walk right\r0:-\r30:RIGHT\r# then jump\r90:RIGHT+A')
  assert.deepEqual(at.segments.map((s) => s.tick), [0, 30, 90])
  assert.deepEqual(at(30), [RIGHT, 0])
  assert.deepEqual(at(90), [RIGHT | A, 0])
  // the line number in an error counts such lines too
  assert.throws(() => parseInputScript('0:-\r5:FIRE'), /input script line 2, token "5:FIRE"/)
  // mixed line ends: CR LF is one line break, not two
  assert.throws(() => parseInputScript('0:-\r\n# c\r\n5:FIRE'), /input script line 3, token "5:FIRE"/)
})

test('a # in the middle of a line does not start a comment', () => {
  // "Lines starting with `#` are comments": only whole lines are.
  assert.throws(() => parseInputScript('0:A # hold it'), /input script line 1, token "#"/)
})

test('button names are accepted in any letter case', () => {
  const at = parseInputScript('0:right+a 3:2.Start')
  assert.deepEqual(at(0), [RIGHT | A, 0])
  assert.deepEqual(at(3), [0, START])
})

test('naming a button twice is harmless', () => {
  assert.deepEqual(parseInputScript('0:A+A')(0), [A, 0])
})

test('ticks can be asked for in any order', () => {
  const at = parseInputScript('0:LEFT 10:RIGHT 20:UP 30:DOWN')
  assert.deepEqual(at(35), [DOWN, 0])
  assert.deepEqual(at(5), [LEFT, 0])
  assert.deepEqual(at(25), [UP, 0])
  assert.deepEqual(at(10), [RIGHT, 0])
  assert.deepEqual(at(0), [LEFT, 0])
  assert.deepEqual(at(19), [RIGHT, 0])
})

test('each call returns a fresh pair', () => {
  const at = parseInputScript('0:A')
  const first = at(0)
  first[0] = 99
  assert.deepEqual(at(0), [A, 0])
})

test('the parsed segments are exposed', () => {
  const at = parseInputScript('0:- 4:B+2.A')
  assert.deepEqual(at.segments, [
    { tick: 0, pads: [0, 0] },
    { tick: 4, pads: [B, A] },
  ])
})

test('errors say which line and token, and how to fix it', () => {
  const bad = (text, ...patterns) => {
    assert.throws(
      () => parseInputScript(text),
      (err) => {
        assert.ok(err instanceof Error)
        for (const p of patterns) assert.match(err.message, p)
        return true
      },
      `expected an error for ${JSON.stringify(text)}`
    )
  }
  bad('0:- \n# c\n30:RIHGT', /line 3/, /"30:RIHGT"/, /unknown button "RIHGT"/, /Did you mean RIGHT\?/, /LEFT RIGHT UP DOWN A B START/)
  bad('0:JUMP', /unknown button "JUMP"/, /LEFT RIGHT UP DOWN A B START/)
  bad('30', /line 1/, /tick:BUTTONS/)
  bad('RIGHT', /tick:BUTTONS/)
  bad('x:A', /"x" is not a tick number/)
  bad('-5:A', /not a tick number/)
  bad('1.5:A', /not a tick number/)
  bad(':A', /not a tick number/)
  bad('30:', /nothing after ":"/, /30:-/)
  bad('30:A+', /stray "\+"/)
  bad('30:+A', /stray "\+"/)
  bad('30:A+-', /cannot be combined/)
  bad('30:3.A', /unknown pad "3"/, /2\.LEFT/)
  bad('30:2.', /unknown button ""/)
  bad('30:A 30:B', /tick 30 is given twice/, /30:RIGHT\+A/)
  bad('30:A 10:B', /tick 10 comes after tick 30/)
  bad('0:A, 5:B', /unknown button "A,"/)
  bad('99999999999999999999:A', /too large/)
})

test('a space inside a token is reported as a missing colon', () => {
  assert.throws(() => parseInputScript('30: RIGHT'), /nothing after ":"/)
  assert.throws(() => parseInputScript('30:RIGHT +A'), /"\+A".*tick:BUTTONS/)
})

test('a script that is not a string is rejected', () => {
  assert.throws(() => parseInputScript(undefined), TypeError)
  assert.throws(() => parseInputScript(null), /expected a string, got null/)
})

test('formatButtons writes what parseInputScript reads', () => {
  assert.equal(formatButtons(0, 0), '-')
  assert.equal(formatButtons(RIGHT | A), 'RIGHT+A')
  assert.equal(formatButtons(0, LEFT), '2.LEFT')
  assert.equal(formatButtons(127, 127), 'LEFT+RIGHT+UP+DOWN+A+B+START+2.LEFT+2.RIGHT+2.UP+2.DOWN+2.A+2.B+2.START')
  for (let b0 = 0; b0 < 128; b0 += 7) {
    for (let b1 = 0; b1 < 128; b1 += 11) {
      assert.deepEqual(parseInputScript(`0:${formatButtons(b0, b1)}`)(0), [b0, b1])
    }
  }
})
