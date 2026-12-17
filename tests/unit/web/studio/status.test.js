// The preview console's words and numbers: build summaries, problems and where a click
// on one goes, memory use, fault reports, and the size of the stage.

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { buildCart } from '../../../../src/cart/build.js'
import { emptyCart } from '../../../../src/cart/text.js'
import { Machine } from '../../../../src/machine/machine.js'
import {
  summarizeBuild,
  memoryUsage,
  formatBytes,
  formatShare,
  lineOfPc,
  functionOfPc,
  describeFault,
  stateLabel,
  fitPreview,
  plural,
  CODE_LIMIT,
  RAM_LIMIT,
} from '../../../../web/views/studio/status.js'

const HELLO = fs.readFileSync(new URL('../../../../games/hello-lantern.lantern', import.meta.url), 'utf8')

function cartWithCode(code) {
  const cart = emptyCart()
  cart.meta.title = 'Test'
  cart.code = code
  return cart
}

test('before the first build there is nothing to say', () => {
  for (const nothing of [null, undefined, 'x']) {
    const summary = summarizeBuild(nothing)
    assert.equal(summary.kind, 'none')
    assert.equal(summary.text, 'Not built yet')
    assert.deepEqual(summary.problems, [])
    assert.equal(summary.codeErrors, 0)
  }
})

test('a cart that builds cleanly', () => {
  const result = buildCart(HELLO)
  assert.equal(result.ok, true)
  const summary = summarizeBuild(result)
  assert.equal(summary.kind, 'ok')
  assert.equal(summary.text, 'Built: no errors')
  assert.equal(summary.errors, 0)
  assert.deepEqual(summary.problems, [])
})

test('compile errors carry the code line and column and point at the Code tool', () => {
  const result = buildCart(cartWithCode('fn update() {\n  x = 1\n}\nfn draw() { clear(q) }'))
  assert.equal(result.ok, false)
  const summary = summarizeBuild(result)
  assert.equal(summary.kind, 'error')
  assert.equal(summary.errors, result.errors.length)
  assert.equal(summary.codeErrors, result.errors.length)
  assert.equal(summary.text, `Build failed: ${plural(result.errors.length, 'error')}`)
  const first = summary.problems[0]
  assert.equal(first.severity, 'error')
  assert.equal(first.stage, 'compile')
  assert.equal(first.line, result.errors[0].line)
  assert.equal(first.where, `${result.errors[0].line}:${result.errors[0].col}`)
  assert.equal(first.message, result.errors[0].message)
  assert.deepEqual(first.target, { tool: 'code', line: result.errors[0].line, col: result.errors[0].col, message: result.errors[0].message, code: result.errors[0].code })
  assert.equal(first.line, 2, 'the line is within the code section, not the cart file')
})

test('one error is singular; warnings are counted beside errors', () => {
  const summary = summarizeBuild({
    ok: false,
    errors: [{ stage: 'compile', code: 'E_SYNTAX', message: 'bad', line: 3, col: 1, cartLine: 9 }],
    warnings: [
      { stage: 'compile', code: 'W_UNUSED', message: 'unused a', line: 1, col: 5, cartLine: 7 },
      { stage: 'compile', code: 'W_UNUSED', message: 'unused b', line: 2, col: 5, cartLine: 8 },
    ],
  })
  assert.equal(summary.text, 'Build failed: 1 error, 2 warnings')
  assert.deepEqual(summary.problems.map((p) => p.severity), ['error', 'warning', 'warning'], 'errors come first')
  assert.equal(summary.codeErrors, 1)
})

test('a build with only warnings is a success that says so', () => {
  const summary = summarizeBuild({ ok: true, rom: {}, warnings: [{ stage: 'compile', code: 'W_X', message: 'careful', line: 4, col: 2, cartLine: 12 }] })
  assert.equal(summary.kind, 'warn')
  assert.equal(summary.text, 'Built with 1 warning')
  assert.equal(summary.problems[0].severity, 'warning')
  assert.deepEqual(summary.problems[0].target, { tool: 'code', line: 4, col: 2, message: 'careful', code: 'W_X' })
  assert.equal(summary.codeErrors, 0, 'warnings do not put a badge on the Code tab')
})

test('a failed build with no error list still counts as one error', () => {
  const summary = summarizeBuild({ ok: false })
  assert.equal(summary.kind, 'error')
  assert.equal(summary.text, 'Build failed: 1 error')
})

test('cart problems go to the tool that edits that part of the cart', () => {
  const summary = summarizeBuild({
    ok: false,
    errors: [
      { stage: 'cart', code: 'E_CART', section: 'map', message: 'row too long', line: 30, col: 1, cartLine: 30 },
      { stage: 'cart', code: 'E_CART', section: 'patterns', message: 'bad note', line: 44, col: 1, cartLine: 44 },
      { stage: 'cart', code: 'E_CART', section: 'flags', message: 'bad flag', line: 0, col: 1, cartLine: 0 },
      { stage: 'cart', code: 'E_CART', section: 'header', message: 'bad key', line: 2, col: 1, cartLine: 2 },
      { stage: 'cart', code: 'E_CART', section: 'who-knows', message: 'odd', line: 0, col: 1, cartLine: 0 },
    ],
    warnings: [],
  })
  const [map, patterns, flags, header, unknown] = summary.problems
  assert.equal(map.where, 'cart line 30')
  assert.equal(map.target.tool, 'map')
  assert.equal(patterns.target.tool, 'sound')
  assert.equal(flags.target.tool, 'sprites')
  assert.equal(flags.where, 'flags', 'without a line the section names the place')
  assert.equal(header.target.tool, null, 'a header problem opens the cart details')
  assert.equal(unknown.target, null, 'nowhere to go: the row is not a button')
  assert.equal(summary.codeErrors, 0)
})

test('a section-like line in the code is a cart error that still leads to its code line', () => {
  const result = buildCart(cartWithCode('fn init() { }\n== map =='))
  assert.equal(result.ok, false)
  const summary = summarizeBuild(result)
  const problem = summary.problems[0]
  assert.equal(problem.stage, 'cart')
  assert.equal(problem.target.tool, 'code')
  assert.equal(problem.target.line, 2, 'the line was taken from the message (notes/issues/web-workspace.md §2)')
  assert.equal(problem.where, '2:1')
  assert.equal(summary.codeErrors, 1)
})

test('memory use comes from the built ROM', () => {
  const result = buildCart(HELLO)
  const memory = memoryUsage(result)
  assert.equal(memory.code, result.rom.code.length)
  assert.equal(memory.codeLimit, CODE_LIMIT)
  assert.equal(memory.ramLimit, RAM_LIMIT)
  const globalsEnd = Math.max(...result.rom.debug.globals.map((g) => g.addr - 0x8000 + g.size))
  assert.equal(memory.ram, Math.max(result.rom.data.length, globalsEnd))
  assert.ok(memory.ram > 0 && memory.ram < RAM_LIMIT)
})

test('memory use: no figures for a failed build; globals beyond the data image count', () => {
  assert.equal(memoryUsage(null), null)
  assert.equal(memoryUsage({ ok: false, errors: [] }), null)
  const memory = memoryUsage({ ok: true, rom: { code: new Uint8Array(10), data: new Uint8Array(4), debug: { globals: [{ addr: 0x8000, size: 4 }, { addr: 0x8100, size: 16 }] } } })
  assert.deepEqual(memory, { code: 10, codeLimit: 65536, ram: 0x110, ramLimit: 32768 })
  assert.equal(memoryUsage({ ok: true, rom: { code: new Uint8Array(1) } }).ram, 0)
})

test('formatBytes and formatShare', () => {
  assert.equal(formatBytes(0), '0 B')
  assert.equal(formatBytes(225), '225 B')
  assert.equal(formatBytes(999), '999 B')
  assert.equal(formatBytes(1024), '1.0 KB')
  assert.equal(formatBytes(1434), '1.4 KB')
  assert.equal(formatBytes(12 * 1024), '12 KB')
  assert.equal(formatBytes(65536), '64 KB')
  assert.equal(formatBytes(-1), '0 B')
  assert.equal(formatBytes(NaN), '0 B')
  for (const bytes of [0, 7, 225, 999, 1000, 1023, 1024, 10188, 10189, 32768, 65536]) {
    assert.ok(formatBytes(bytes, { compact: true }).length <= 5, `${bytes} bytes fits a meter read-out: "${formatBytes(bytes, { compact: true })}"`)
  }
  assert.equal(formatBytes(1434, { compact: true }), '1.4 K')
  assert.equal(formatShare(0, 500000), '0%')
  assert.equal(formatShare(100, 500000), '<1%')
  assert.equal(formatShare(210000, 500000), '42%')
  assert.equal(formatShare(500000, 500000), '100%')
  assert.equal(formatShare(900000, 500000), '100%')
  assert.equal(formatShare(5, 0), '0%')
})

test('lineOfPc takes the last entry at or before the address', () => {
  const debug = { lines: [[0, 1, 1], [4, 2, 3], [4, 3, 3], [10, 7, 5]], functions: [{ name: 'init', addr: 0, end: 10 }, { name: 'draw', addr: 10, end: 20 }] }
  assert.equal(lineOfPc(debug, -1), null)
  assert.deepEqual(lineOfPc(debug, 0), { line: 1, col: 1 })
  assert.deepEqual(lineOfPc(debug, 3), { line: 1, col: 1 })
  assert.deepEqual(lineOfPc(debug, 4), { line: 3, col: 3 }, 'a repeated pc: the last entry wins')
  assert.deepEqual(lineOfPc(debug, 9), { line: 3, col: 3 })
  assert.deepEqual(lineOfPc(debug, 500), { line: 7, col: 5 })
  assert.equal(lineOfPc(null, 4), null)
  assert.equal(lineOfPc({ lines: [] }, 4), null)
  assert.equal(functionOfPc(debug, 9), 'init')
  assert.equal(functionOfPc(debug, 10), 'draw')
  assert.equal(functionOfPc(debug, 20), null)
  assert.equal(functionOfPc(null, 1), null)
})

test('a real fault is described with its source line', () => {
  const code = 'var zero = 0\nfn update() {\n  let x = 10 / zero\n}\nfn draw() { clear(1) }'
  const result = buildCart(cartWithCode(code))
  assert.equal(result.ok, true, JSON.stringify(result.errors))
  const machine = new Machine()
  machine.load(result.rom)
  for (let i = 0; i < 5 && machine.state === 'running'; i++) machine.tick()
  assert.equal(machine.state, 'fault')
  const report = describeFault(machine.fault, result.rom.debug)
  assert.equal(report.title, machine.fault.name)
  assert.equal(report.message, machine.fault.message)
  assert.equal(report.where, 'line 3 in update()')
  assert.equal(report.target.tool, 'code')
  assert.equal(report.target.line, 3)
})

test('a fault without debug info gives the address; no fault gives nothing', () => {
  assert.equal(describeFault(null, null), null)
  const report = describeFault({ code: 3, name: 'DIV_ZERO', pc: 0x2a, message: 'division by zero' }, null)
  assert.equal(report.where, 'at address 002A')
  assert.equal(report.target, null)
  assert.equal(describeFault({}, null).title, 'FAULT')
})

test('state labels', () => {
  assert.equal(stateLabel('off'), 'Off')
  assert.equal(stateLabel('running'), 'Running')
  assert.equal(stateLabel('paused', 'user'), 'Paused')
  assert.equal(stateLabel('paused', 'breakpoint'), 'At a breakpoint')
  assert.equal(stateLabel('fault'), 'Fault')
  assert.equal(stateLabel('halted'), 'Halted')
  assert.equal(stateLabel('something-new'), 'Off')
})

test('the preview stage holds the largest whole-number scale that fits', () => {
  const o = { padX: 24, padY: 24, reserve: 300, max: 6 }
  assert.deepEqual(fitPreview(432, 752, o), { scale: 2, width: 432, height: 304 })
  assert.equal(fitPreview(431, 752, o).scale, 1, 'one pixel too narrow for 2×')
  assert.equal(fitPreview(624, 952, o).scale, 3)
  assert.equal(fitPreview(864, 952, o).scale, 4)
  assert.equal(fitPreview(2000, 600, o).scale, 1, 'a low window limits the scale by height')
  assert.equal(fitPreview(4000, 4000, o).scale, 6, 'never past max')
  assert.equal(fitPreview(100, 100, o).scale, 1, 'never below 1')
  for (const width of [288, 300, 432, 500, 624, 700, 864]) {
    const fit = fitPreview(width, 900, o)
    assert.ok(Number.isInteger(fit.scale))
    assert.equal(fit.height, fit.scale * 128 + 48)
    assert.ok(fit.scale === 1 || fit.width <= width)
  }
})
