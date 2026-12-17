// tick() never throws, whatever the program does; isomorphism; speed.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { OPCODES, FAULTS, FAULT_NAMES, CYCLES_PER_TICK, SYSCALLS } from '../../../src/spec/isa.js'
import { Machine } from '../../../src/machine/machine.js'
import { xorshift32 } from '../../../src/machine/mathlib.js'
import { bootAsm, spyGpu, spyApu, END } from './util.js'

function rng(seed) {
  let x = seed
  return (n) => {
    x = xorshift32(x)
    return x % n
  }
}

/** Run a ROM for a few ticks on a machine with stand-in hardware; assert sane results. */
function survive(code, entries, label) {
  const m = new Machine({ seed: 7 })
  m.gpu = spyGpu()
  m.apu = spyApu()
  m.load({ code, entries })
  for (let t = 0; t < 3; t++) {
    let r
    assert.doesNotThrow(() => {
      r = m.tick(t * 37, t)
    }, label)
    assert.equal(typeof r.presented, 'boolean')
  }
  assert.ok(['running', 'halted', 'fault'].includes(m.state), label)
  if (m.state === 'fault') {
    const f = m.fault
    assert.ok(f.code >= 1 && f.code <= 8, `${label}: fault code ${f.code} (${f.message})`)
    assert.equal(f.name, FAULT_NAMES[f.code])
    assert.equal(typeof f.message, 'string')
    assert.ok(Number.isInteger(f.pc) && f.pc >= 0 && f.pc <= 65536, `${label}: fault pc ${f.pc}`)
  } else {
    assert.equal(m.fault, null)
  }
  const { sp, fp, callDepth, pc } = m.cpu
  assert.ok(sp >= 0 && sp <= 4096, `${label}: sp ${sp}`)
  assert.ok(fp >= 0 && fp <= 4096, `${label}: fp ${fp}`)
  assert.ok(callDepth >= 0 && callDepth <= 256, `${label}: call depth ${callDepth}`)
  assert.ok(pc >= 0 && pc <= 65536, `${label}: pc ${pc}`)
  return m
}

test('fuzz: random bytes as code never make tick() throw', () => {
  const pick = rng(0xc0ffee)
  for (let i = 0; i < 300; i++) {
    const code = new Uint8Array(1 + pick(600))
    for (let j = 0; j < code.length; j++) code[j] = pick(256)
    const entry = () => (pick(4) === 0 ? 0xffff : pick(code.length + 3))
    survive(code, { init: entry(), update: entry(), draw: entry() }, `random ROM ${i}`)
  }
})

test('fuzz: random streams of valid instructions with wild operands never throw', () => {
  const pick = rng(0xbadc0de)
  const states = { running: 0, halted: 0, fault: 0 }
  for (let i = 0; i < 400; i++) {
    const bytes = []
    const count = 20 + pick(300)
    for (let k = 0; k < count; k++) {
      const o = OPCODES[pick(OPCODES.length)]
      if (o.name === 'HALT' && pick(4) !== 0) continue
      bytes.push(o.op)
      for (const type of o.operands) {
        const size = { i8: 1, u8: 1, i16: 2, u16: 2, i32: 4 }[type]
        if (o.name === 'SYS') bytes.push(pick(8) === 0 ? pick(256) : pick(SYSCALLS.length))
        else if ((o.name === 'JMP' || o.name === 'JZ' || o.name === 'JNZ' || o.name === 'CALL') && size === 2 && pick(3) !== 0) {
          const target = pick(count * 2)
          bytes.push(target & 0xff, target >> 8)
        } else for (let b = 0; b < size; b++) bytes.push(pick(3) === 0 ? pick(256) : pick(8))
      }
    }
    const m = survive(Uint8Array.from(bytes), { init: 0, update: pick(bytes.length), draw: 0xffff }, `instruction stream ${i}`)
    states[m.state]++
  }
  assert.ok(states.fault > 0 && states.running + states.halted > 0, `the fuzz reaches different outcomes: ${JSON.stringify(states)}`)
})

test('fuzz: every syscall survives extreme arguments', () => {
  const extremes = [0, 1, -1, 0x7fffffff, -0x80000000, 0xffff, 0x10000, 0x7fff, -0x8000, 65536 * 200, 255, 256]
  const pick = rng(99)
  for (const s of SYSCALLS) {
    for (let round = 0; round < 12; round++) {
      const pushes = s.params.map(() => `PUSH32 ${extremes[pick(extremes.length)]}`).join('\n')
      const { m } = bootAsm(`${pushes}\nSYS ${s.id}\nDROP\n${END}`, { spy: true })
      m.ram.fill(pick(256), 0x8000) // give string syscalls something unterminated to chew on
      assert.doesNotThrow(() => m.tick(0, 0), s.name)
      assert.equal(m.fault, null, `${s.name}: ${JSON.stringify(m.fault)}`)
      assert.equal(m.cpu.sp, 0)
    }
  }
})

test('a host exception inside a syscall becomes an INTERNAL fault instead of escaping', () => {
  const { m } = bootAsm(`NOP\nPUSH8 3\nSYS clear\nDROP\n${END}`, { spy: true })
  m.gpu.clear = () => {
    throw new Error('boom')
  }
  let r
  assert.doesNotThrow(() => {
    r = m.tick(0, 0)
  })
  assert.deepEqual(r, { presented: false })
  assert.equal(m.state, 'fault')
  assert.equal(m.fault.code, 0, 'not one of the eight program faults')
  assert.equal(m.fault.name, 'INTERNAL')
  assert.equal(m.fault.pc, 3, 'the pc of the SYS instruction')
  assert.match(m.fault.message, /boom/)
  assert.equal(m.fault.error.message, 'boom')
  assert.equal(Object.values(FAULTS).includes(m.fault.code), false)
  assert.equal(m.cpu.cycles, 2, 'the failed syscall did not execute')
  assert.equal(m.cpu.sp, 1, 'its argument is still on the stack')
  assert.doesNotThrow(() => m.tick(0, 0))
  m.gpu = spyGpu()
  m.reset()
  assert.equal(m.tick(0, 0).presented, true, 'reset recovers')
})

test('a host exception in the sound chip step does not escape either', () => {
  const { m } = bootAsm(END, { spy: true })
  m.apu.tick = () => {
    throw new TypeError('apu bug')
  }
  assert.doesNotThrow(() => m.tick(0, 0))
  assert.equal(m.fault?.name, 'INTERNAL')
  assert.match(m.fault.message, /apu bug/)
})

test('the machine sources stay isomorphic: no Node or browser globals', () => {
  for (const file of ['machine.js', 'mathlib.js']) {
    const text = readFileSync(new URL(`../../../src/machine/${file}`, import.meta.url), 'utf8')
    const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    for (const banned of ['node:', 'process.', 'Buffer', 'window', 'document', 'Date.now', 'Math.random', 'require(', 'performance.']) {
      assert.equal(code.includes(banned), false, `${file} must not use ${banned}`)
    }
  }
})

test('a full-budget tick is far inside the 16 ms frame', () => {
  const { m } = bootAsm(`
    ENTER 2
  loop:
    LOAD 1
    LOAD 0
    ADD
    STORE 1
    LOAD 0
    PUSH8 1
    ADD
    STORE 0
    JMP loop`)
  for (let i = 0; i < 100; i++) m.tick(0, 0) // let the JIT settle
  const before = m.cpu.cycles
  const ticks = 60
  const cpuBefore = process.cpuUsage()
  for (let i = 0; i < ticks; i++) m.tick(0, 0)
  const cpu = process.cpuUsage(cpuBefore)
  assert.equal(m.cpu.cycles - before, ticks * CYCLES_PER_TICK)
  // 07-interfaces.md §1: "tick must comfortably run 500,000 instructions in well under
  // 16 ms (aim for < 5 ms)". That is a statement about what a tick costs, so this
  // measures the processor time the ticks used, not the time on the wall clock: the
  // wall clock also counts waiting for a processor, and with the whole suite running in
  // parallel on a busy computer its median went past 16 ms (21 ms was seen) while the
  // tick itself still cost about 2 ms of processor time.
  // `node scripts/bench.js` prints both clocks for a range of programs.
  const msPerTick = (cpu.user + cpu.system) / 1000 / ticks
  assert.ok(msPerTick < 16, `a full-budget tick used ${msPerTick.toFixed(2)} ms of processor time`)
})
