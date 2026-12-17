// Every code example in the manual is checked with the real compiler and machine:
// it compiles (or fails with exactly the error the manual names), runs without a
// fault (or stops with exactly the fault the manual names), logs what the manual
// says it logs, and, where the manual shows a picture of it, draws something.

import test from 'node:test'
import assert from 'node:assert/strict'
import { manual } from './helpers.js'
import { checkExample, coloursOnScreen, exampleShotTick, exampleCartText, exampleProgram, isExample } from '../../../../web/views/manual/examples.js'
import { buildCart } from '../../../../src/cart/build.js'
import { compile } from '../../../../src/wick/compile.js'
import { Machine } from '../../../../src/machine/machine.js'
import { parseInputScript } from '../../../../src/host/input.js'
import { TUTORIAL_STEPS } from '../../../../web/manual/index.js'

const book = manual()

test('the manual has examples on every kind of page', () => {
  assert.ok(book.examples.length > 100, `only ${book.examples.length} examples were found`)
  for (const page of ['start', 'tutorial', 'wick', 'errors', 'machine', 'memory', 'screen', 'sound', 'cart', 'cheatsheet']) {
    assert.ok(book.examples.some((example) => example.page === page), `no example on the page "${page}"`)
  }
})

test('every code example does what the manual says', () => {
  const failures = []
  for (const example of book.examples) {
    const result = checkExample(example.block, book.assetsText)
    if (!result.ok) failures.push(`${example.label}:\n  ${result.problems.join('\n  ')}`)
  }
  assert.equal(failures.length, 0, `${failures.length} of ${book.examples.length} examples are wrong:\n\n${failures.join('\n\n')}`)
})

test('every Wick example that should compile does compile on its own', () => {
  for (const example of book.examples) {
    const { block } = example
    if (block.lang !== 'wick' || block.flags.error) continue
    const result = compile(exampleProgram(block))
    assert.ok(result.ok, `${example.label} does not compile: ${result.ok ? '' : result.errors.map((e) => `${e.line}:${e.col} ${e.code} ${e.message}`).join('; ')}`)
  }
})

test('an example with a picture draws something', () => {
  let pictures = 0
  for (const example of book.examples) {
    if (exampleShotTick(example.block) === null) continue
    pictures++
    const result = checkExample(example.block, book.assetsText)
    assert.ok(result.machine, `${example.label} did not run`)
    assert.ok(coloursOnScreen(result.machine) >= 2, `${example.label}: its picture would be one flat colour`)
  }
  assert.ok(pictures > 40, `only ${pictures} examples have a picture`)
})

test('"Try it" opens a cart that builds, for every example that offers it', () => {
  let offered = 0
  for (const example of book.examples) {
    if (!example.block.flags.try) continue
    offered++
    const text = exampleCartText(example.block, book.assetsText)
    const built = buildCart(text)
    assert.ok(built.ok, `${example.label}: the cart "Try it" would open does not build`)
    assert.match(text, /^lantern cart v1\n/)
  }
  assert.ok(offered > 80, `only ${offered} examples offer "Try it"`)
})

test('examples that cannot work are not offered as "Try it"', () => {
  for (const example of book.examples) {
    const { flags } = example.block
    if (flags.error || example.block.lang === 'lantern') assert.ok(!flags.try, `${example.label} offers "Try it" but is not a runnable cart`)
  }
})

test('error examples name a real compiler code and fault examples a real fault', async () => {
  const { FAULTS } = await import('../../../../src/spec/isa.js')
  const codes = ['E_SYNTAX', 'E_UNDEFINED', 'E_REDEFINED', 'E_TYPE', 'E_ARGS', 'E_CONST', 'E_LVALUE', 'E_CONTROL', 'E_ENTRY', 'E_LIMIT']
  for (const example of book.examples) {
    const { flags } = example.block
    if (flags.error) assert.ok(codes.includes(flags.error), `${example.label}: ${flags.error} is not a compiler code`)
    if (flags.fault) assert.ok(flags.fault in FAULTS, `${example.label}: ${flags.fault} is not a fault`)
  }
})

test(`the tutorial has ${TUTORIAL_STEPS} steps, each shown once and in order`, () => {
  const shown = book.examples.filter((example) => example.block.step).map((example) => example.block.step)
  assert.deepEqual(shown, Array.from({ length: TUTORIAL_STEPS }, (_, i) => i + 1))
  assert.equal(book.steps.length, TUTORIAL_STEPS)
})

test('every tutorial step builds, runs a whole night without a fault and draws', () => {
  for (const step of book.steps) {
    const built = buildCart(step.text)
    assert.ok(built.ok, `step ${step.n} does not build: ${built.ok ? '' : built.errors.map((e) => `${e.line}: ${e.message}`).join('; ')}`)
    assert.equal(built.warnings.length, 0, `step ${step.n} builds with warnings: ${built.warnings.map((w) => w.message).join('; ')}`)
    const machine = new Machine()
    machine.load(built.rom)
    const input = step.demo ? parseInputScript(step.demo) : () => [0, 0]
    // 2,400 ticks: the title screen, a full 30-second night and the return to the title.
    for (let tick = 0; tick < 2400; tick++) {
      const pads = input(tick)
      machine.tick(pads[0], pads[1])
      assert.equal(machine.fault, null, `step ${step.n} faulted at tick ${tick}: ${machine.fault?.name} ${machine.fault?.message}`)
    }
    assert.equal(machine.state, 'running', `step ${step.n} stopped`)
    assert.ok(coloursOnScreen(machine) >= 2, `step ${step.n} shows a flat screen`)
    assert.ok(machine.cpu.cycles / 2400 < 100_000, `step ${step.n} uses more than a fifth of the cycle budget per tick`)
  }
})

test('each tutorial step grows out of the one before', () => {
  for (const step of book.steps) {
    const lines = step.code.split('\n')
    assert.equal(step.marks.length, lines.length)
    const fresh = step.marks.filter(Boolean).length
    if (step.n === 1) assert.equal(fresh, 0, 'step 1 has nothing to compare with')
    else {
      assert.ok(fresh > 0, `step ${step.n} adds no line to step ${step.n - 1}`)
      assert.ok(fresh < lines.length * 0.8, `step ${step.n} rewrites almost everything (${fresh} of ${lines.length} lines): too big a step`)
    }
  }
})

test('the finished tutorial game can be played: catching a firefly scores and is saved', () => {
  const last = book.steps[book.steps.length - 1]
  const built = buildCart(last.text)
  assert.ok(built.ok)
  const machine = new Machine()
  machine.load(built.rom)
  const score = built.rom.debug.globals.find((g) => g.name === 'score')
  const best = built.rom.debug.globals.find((g) => g.name === 'best')
  assert.ok(score && best, 'the game has globals named score and best')
  const read = (g) => machine.ram[g.addr] | (machine.ram[g.addr + 1] << 8) | (machine.ram[g.addr + 2] << 16) | (machine.ram[g.addr + 3] << 24)
  const input = parseInputScript(last.demo)
  for (let tick = 0; tick < 2400; tick++) {
    const pads = input(tick)
    machine.tick(pads[0], pads[1])
  }
  assert.ok(read(score) > 0, 'the demo input catches at least one firefly')
  assert.equal(read(best), read(score), 'the best score is updated when the night ends')
  // Save slot 0 (0x7190) holds the best score.
  const slot = machine.ram[0x7190] | (machine.ram[0x7191] << 8) | (machine.ram[0x7192] << 16) | (machine.ram[0x7193] << 24)
  assert.equal(slot, read(best))
})

test('the example cart builds and has what the manual says it has', () => {
  const built = buildCart(book.assetsText)
  assert.ok(built.ok)
  const cart = book.assets
  const sprite = (n) => {
    for (let y = 0; y < 8; y++) for (let x = 0; x < 4; x++) if (cart.sprites[((n >> 4) * 8 + y) * 64 + (n % 16) * 4 + x] !== 0) return true
    return false
  }
  for (const n of [1, 2, 3, 4, 5, 16, 17, 32, 33]) assert.ok(sprite(n), `sprite ${n} is drawn`)
  assert.equal(cart.flags[2], 1, 'the brick is solid (flag bit 0)')
  assert.equal(cart.flags[3], 2, 'the spark can be picked up (flag bit 1)')
  let sparks = 0
  for (let my = 0; my < 16; my++) for (let mx = 0; mx < 24; mx++) if (cart.map[my * 128 + mx] === 3) sparks++
  assert.equal(sparks, 6, 'six sparks on the first screen')
  // Patterns 0-3 exist; song 0 loops.
  for (let p = 0; p < 4; p++) assert.ok(cart.audio[0x80 + p * 66 + 1] > 0, `pattern ${p} has rows`)
  assert.deepEqual([...cart.audio.subarray(0xde0, 0xde3)], [0, 0, 0], 'song 0: start 0, end 0, loop 0')
  assert.deepEqual([...cart.audio.subarray(0xce0, 0xce4)], [0, 3, 255, 255], 'order row 0 plays patterns 0 and 3')
})

test('isExample picks out exactly the checked languages', () => {
  assert.ok(isExample({ type: 'code', lang: 'wick' }))
  assert.ok(isExample({ type: 'code', lang: 'cart' }))
  assert.ok(isExample({ type: 'code', lang: 'lantern' }))
  assert.ok(!isExample({ type: 'code', lang: 'text' }))
  assert.ok(!isExample({ type: 'code', lang: 'trace' }))
  assert.ok(!isExample({ type: 'para' }))
})

test('a broken example is reported, not passed', () => {
  const block = (lang, text, flags = {}) => ({ type: 'code', lang, flags, text, line: 1 })
  assert.equal(checkExample(block('wick', 'fn draw() { clear(1) }'), book.assetsText).ok, true)
  assert.match(checkExample(block('wick', 'fn draw() { clera(1) }'), book.assetsText).problems[0], /E_UNDEFINED/)
  assert.match(checkExample(block('wick', 'var a = 0\nfn init() { a = 1 / a }'), book.assetsText).problems[0], /DIV_ZERO/)
  assert.match(checkExample(block('wick', 'fn init() { }', { error: 'E_TYPE' }), book.assetsText).problems[0], /it compiles/)
  assert.match(checkExample(block('wick', 'fn init() { x = 1 }', { error: 'E_TYPE' }), book.assetsText).problems[0], /E_UNDEFINED/)
  assert.match(checkExample(block('wick', 'fn init() { }', { fault: 'BOUNDS' }), book.assetsText).problems[0], /without a fault/)
  assert.match(checkExample({ ...block('wick', 'fn init() { trace(1) }'), expect: ['2'] }, book.assetsText).problems[0], /trace log/)
  assert.equal(checkExample(block('wick', 'trace(1)\ntrace(2)', { body: true }), book.assetsText).ok, true)
  assert.equal(checkExample(block('lantern', '== flags ==\n2: 01'), book.assetsText).ok, true)
  assert.equal(checkExample(block('lantern', '== flags ==\n2: zz'), book.assetsText).ok, false)
  assert.equal(checkExample(block('cart', 'not a cart'), book.assetsText).ok, false)
})
