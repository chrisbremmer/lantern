// Syscall cycle costs as the machine charges them (01-machine.md §2 and §3,
// 07-interfaces.md §1–2). The black-box tests are in tests/spec/cpu/costs.test.js; these
// look at the pieces the machine uses to get there.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Machine, traceFix } from '../../../src/machine/machine.js'
import { Gpu } from '../../../src/machine/gpu.js'
import { formatFix } from '../../../src/machine/mathlib.js'
import { CYCLES_PER_TICK } from '../../../src/spec/isa.js'
import { bootAsm, runAsm, sysCall as sys } from './util.js'

test('traceFix is formatFix(raw, 4), digit for digit', () => {
  const check = (raw) => assert.equal(traceFix(raw), formatFix(raw, 4), `raw ${raw}`)
  for (const ip of [0, 1, -1, 7, -7, 32767, -32768, 12345, -12345]) {
    for (let f = 0; f < 65536; f += 1 + (f % 97)) check(((ip << 16) | f) | 0)
    for (const f of [0, 1, 6, 7, 65, 66, 655, 656, 6553, 6554, 32768, 65535]) check(((ip << 16) | f) | 0)
  }
  for (const raw of [0, -1, 1, 2147483647, -2147483648, -2147483647, 65536, -65536, 98304, -98304]) check(raw)
  let x = 0x2545f491
  for (let i = 0; i < 20000; i++) {
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    check(x | 0)
  }
})

test('the machine exposes its Gpu, and every drawing call leaves its cost there', () => {
  const m = new Machine()
  assert.ok(m.gpu instanceof Gpu, '07-interfaces.md §1: machine.gpu is the Gpu instance')
  const r = runAsm(`${sys('fill', 0, 0, 10, 10, 1)}\nDROP\nHALT`)
  assert.equal(r.gpu.cost, 3)
  assert.equal(r.cpu.cycles, 5 + 1 + 1 + 1 + 3)
})

test('a free syscall after a costly one costs nothing extra', () => {
  const m = runAsm(`${sys('clear', 1)}\nDROP\n${sys('plot', 1, 1, 2)}\nDROP\n${sys('abs', -4)}\nDROP\nHALT`)
  assert.equal(m.fault, null)
  // clear: PUSH32, SYS (+768), DROP; plot: 3 PUSH32, SYS, DROP; abs: PUSH32, SYS, DROP; HALT
  assert.equal(m.cpu.cycles, 3 + 768 + 5 + 3 + 1)
})

test('a syscall that faults charges nothing, even when the Gpu has a cost left over', () => {
  // the fill sets gpu.cost = 3; the clear then faults for want of an argument
  const m = runAsm(`${sys('fill', 0, 0, 10, 10, 1)}\nDROP\nSYS clear\nHALT`)
  assert.equal(m.fault?.name, 'STACK_UNDERFLOW')
  assert.equal(m.cpu.cycles, 5 + 1 + 3 + 1)
})

test('the overrun of one tick is not taken from the next', () => {
  // each turn: PUSH32 ×3, SYS memset of 65,536 bytes (1 + 2048), DROP, JMP: 2,054 cycles
  const { m } = bootAsm(`l:\n${sys('memset', 0x9000, 7, 65536)}\nDROP\nJMP l`)
  let total = 0
  let used = 0
  const costs = [1, 1, 1, 2049, 1, 1]
  let k = 0
  for (let tick = 0; tick < 4; tick++) {
    for (used = 0; used < CYCLES_PER_TICK; k = (k + 1) % costs.length) used += costs[k]
    total += used
    m.tick(0, 0)
    assert.equal(m.fault, null)
    assert.equal(m.cpu.cycles, total, `after tick ${tick + 1}`)
  }
  assert.ok(used > CYCLES_PER_TICK, 'the ticks do overrun')
})

test('step() charges a syscall the same as tick() does', () => {
  const source = `${sys('clear', 1)}\nDROP\n${sys('memcpy', 0x9000, 0x9100, 100)}\nDROP\nHALT`
  const stepped = bootAsm(source).m
  for (let i = 0; i < 20 && stepped.state === 'running'; i++) stepped.step()
  assert.equal(stepped.state, 'halted')
  const ticked = runAsm(source)
  assert.equal(stepped.cpu.cycles, ticked.cpu.cycles)
  assert.equal(ticked.cpu.cycles, 2 + 768 + 1 + 4 + 3 + 1 + 1)
})
