// Differential tests: generated programs run on the machine and on RefMachine (the
// spec model in ./refmachine.js); after every tick everything observable must agree —
// state, fault, cycle count, trace log, RAM, the front buffer, and (when an entry is
// suspended or the machine has halted or faulted) the CPU registers and the data stack.
//
// The generator is seeded, so every run tests the same programs. It produces no
// graphics or sound calls and no reads of the sound registers. The corners the spec
// leaves open are compared too, under the readings settled in
// notes/issues/machine-reconcile.md: what a faulting instruction leaves behind (it is
// not counted in cycles, its operands stay on the stack, PC stays on it), ceil/round
// and lerp with sums that wrap, and CALL with more arguments than the stack holds.
//
// When a program disagrees, its assembly is written to out/spec-cpu/ (git-ignored)
// and the failure message says where.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { assemble } from '../../../src/asm/assembler.js'
import { NO_ENTRY } from '../../../src/spec/isa.js'
import { REG } from '../../../src/spec/memory.js'
import { Machine, RefMachine, prng, EDGES } from './util.js'

const OUT_DIR = fileURLToPath(new URL('../../../out/spec-cpu/', import.meta.url))

// --- where generated programs may read and write --------------------------------

const STRINGS = ['hello', '', 'Lantern', 'a', '0123456789', 'wick & flame']
const STRING_ADDRS = []
const DATA = (() => {
  const bytes = []
  for (const s of STRINGS) {
    STRING_ADDRS.push(0x8000 + bytes.length)
    for (const ch of s) bytes.push(ch.charCodeAt(0))
    bytes.push(0)
  }
  const image = new Uint8Array(0x1000) // strings, then zeros up to 0x8FFF
  image.set(bytes)
  // some non-zero bytes for programs to find at 0x8080..0x80FF
  for (let i = 0x80; i < 0x100; i++) image[i] = (i * 37 + 11) & 0xff
  return image
})()

const LOOP_COUNTERS = 0xfe00 // one 32-bit cell per generated loop; nothing else writes here

/** Sound registers: written by the APU, which the model does not have. */
const isSoundReg = (a) => a >= REG.APU_STATUS && a < REG.SAVE

// --- the generator ----------------------------------------------------------------

const BINARY = ['ADD', 'SUB', 'MUL', 'MULF', 'AND', 'OR', 'XOR', 'SHL', 'SHR', 'SAR', 'EQ', 'NE', 'LT', 'LE', 'GT', 'GE']
const DIVIDE = ['DIV', 'MOD', 'DIVF']
const UNARY = ['NEG', 'NOT', 'LNOT']

function generate(seed) {
  const rng = prng(seed)
  let labels = 0
  let loops = 0
  let size = 60 + rng.below(140) // rough cap on the number of generated nodes
  const label = (prefix) => `${prefix}_${labels++}`
  const chance = (percent) => rng.below(100) < percent

  const funcs = Array.from({ length: rng.below(5) }, (_, i) => ({
    name: `fn${i}`,
    nargs: rng.below(4),
    nlocals: rng.below(3),
  }))

  const constant = () => (chance(40) ? rng.pick(EDGES) : chance(50) ? rng.between(-200, 200) : rng.varied())
  const push = (v) => {
    if (v >= -128 && v <= 127 && chance(70)) return `PUSH8 ${v}`
    if (v >= -32768 && v <= 32767 && chance(70)) return `PUSH16 ${v}`
    return `PUSH32 ${v}`
  }
  const alias = (addr) => addr + rng.pick([0, 0, 0x10000, -0x10000, 0x20000])

  // addresses
  const programAddr = () => 0x8100 + rng.below(0xf00)
  const wrapAddr = () => 0xfff8 + rng.below(8) // 32-bit accesses spill into 0x0000..0x0002
  const vramAddr = () => rng.below(0x100)
  const writeAddr = () => (chance(70) ? programAddr() : chance(50) ? wrapAddr() : vramAddr())
  const readAddr = () => (chance(15) ? 0x8000 + rng.below(0x100) : writeAddr())
  /** a register that is safe to read as 32 bits */
  const reg32 = () => rng.pick([REG.BTN0, REG.RNG, REG.FRAME, REG.SAVE + 4 * rng.below(16), REG.CLIP_X])
  const reg8 = () => rng.pick([REG.BTN0, REG.BTN1, REG.BTN0_PREV, REG.BTN1_PREV, REG.KEY, REG.PALETTE + rng.below(48), REG.REMAP + rng.below(16)])
  const stringAddr = () => (chance(15) ? 0 : chance(70) ? rng.pick(STRING_ADDRS) + rng.below(3) : programAddr())

  function leaf(ctx) {
    const kind = rng.below(10)
    if (kind < 5) return push(constant())
    if (kind < 7 && ctx.slots > 0) return `LOAD ${rng.below(ctx.slots)}`
    if (kind < 9) return chance(50) ? `LDG32 ${readAddr()}` : `LDG8 ${readAddr()}`
    return chance(50) ? `LDG32 ${reg32()}` : `LDG8 ${reg8()}`
  }

  function expr(ctx, depth) {
    size -= 1
    if (depth <= 0 || size <= 0 || chance(22)) return leaf(ctx)
    const e = () => expr(ctx, depth - 1)
    const kind = rng.below(100)
    if (kind < 30) return `${e()}\n${e()}\n${rng.pick(BINARY)}`
    if (kind < 36) return `${e()}\n${e()}\nPUSH8 1\nOR\n${rng.pick(DIVIDE)}` // divisor forced odd
    if (kind < 42) return `${e()}\n${rng.pick(UNARY)}`
    if (kind < 46) return rng.pick([`${e()}\nDUP\nMUL`, `${e()}\n${e()}\nSWAP\nSUB`, `${e()}\n${e()}\nOVER\nADD\nADD`, `${e()}\n${e()}\nDROP`, `${e()}\nNOP`])
    if (kind < 50) return `${e()}\n${rng.pick(['sin', 'cos', 'sqrt', 'abs', 'sgn', 'floor', 'rnd'].map((n) => `SYS ${n}`))}`
    // ceil and round over the whole range: raw + 65535 and raw + 32768 wrap to 32 bits
    if (kind < 52) return `${e()}\nSYS ${rng.pick(['ceil', 'round'])}`
    if (kind < 56) return `${e()}\n${e()}\nSYS ${rng.pick(['atan2', 'min', 'max'])}`
    if (kind < 58) return `${e()}\n${e()}\n${e()}\nSYS clamp`
    // lerp over the whole range: b - a wraps like SUB and the final sum like ADD
    if (kind < 60) return `${e()}\n${e()}\n${e()}\nSYS lerp`
    if (kind < 62) return 'SYS rndf'
    if (kind < 64) return 'SYS frame'
    if (kind < 68) return `${push(rng.between(-1, 7))}\n${push(rng.between(-1, 2))}\nSYS ${rng.pick(['held', 'pressed', 'released'])}`
    if (kind < 70) return `${push(rng.between(-1, 16))}\nSYS load`
    if (kind < 74) {
      const wide = chance(50)
      const addr = chance(20) ? (wide ? reg32() : reg8()) : readAddr()
      return rng.pick([`PUSH32 ${alias(addr)}\n${wide ? 'LD32' : 'LD8'}`, `PUSH32 ${alias(addr)}\nSYS ${wide ? 'peek32' : 'peek'}`])
    }
    if (kind < 76) return `PUSH32 ${stringAddr()}\nSYS len`
    if (kind < 78) return `PUSH32 ${stringAddr()}\n${push(rng.between(-1, 8))}\nSYS char_at`
    if (kind < 82) return `${e()}\nPUSH16 255\nAND\nBOUND 256`
    if (kind < 90) {
      const no = label('else')
      const end = label('end')
      return `${e()}\n${rng.pick(['JZ', 'JNZ'])} ${no}\n${e()}\nJMP ${end}\n${no}:\n${e()}\n${end}:`
    }
    // a call to a later function (so there is no recursion)
    const callable = funcs.filter((_, i) => i > ctx.fn)
    if (callable.length === 0) return leaf(ctx)
    const f = rng.pick(callable)
    const args = Array.from({ length: f.nargs }, () => e())
    return [...args, `CALL ${f.name} ${f.nargs}`].join('\n')
  }

  function hazard() {
    const skip = label('safe')
    const what = rng.pick([
      'PUSH8 1\nPUSH8 0\nDIV\nDROP',
      'PUSH8 1\nPUSH8 0\nMOD\nDROP',
      'PUSH32 65536\nPUSH8 0\nDIVF\nDROP',
      'PUSH8 5\nBOUND 5\nDROP',
      'PUSH8 -1\nBOUND 100\nDROP',
      '.byte 0x77',
      '.byte 0xFF',
      'SYS 200',
      'SYS 58',
      'JMP 0xFFF7',
      'HALT',
      `${label('deep')}:\nPUSH8 1\nJMP ${`deep_${labels - 1}`}`, // stack overflow
      `CALL endless 0\nDROP`, // call overflow
      `CALL endless 9\nDROP`, // more arguments than an entry ever has on its stack: underflow
      'DROP\nDROP\nDROP\nDROP', // an entry has at most 3 locals: underflow
    ])
    // only on one particular frame, so the fault can land in init, update or draw
    return `SYS frame\n${push(rng.below(3))}\nEQ\nJZ ${skip}\n${what}\n${skip}:`
  }

  function statement(ctx, depth) {
    size -= 1
    const e = () => expr(ctx, 3)
    const kind = rng.below(100)
    if (kind < 18) return `${e()}\n${chance(50) ? 'STG32' : 'STG8'} ${writeAddr()}`
    if (kind < 26) return `PUSH32 ${alias(writeAddr())}\n${e()}\n${chance(50) ? 'ST32' : 'ST8'}`
    if (kind < 34 && ctx.slots > 0) return `${e()}\nSTORE ${rng.below(ctx.slots)}`
    if (kind < 46) return `${e()}\nSYS ${chance(60) ? 'trace_int' : 'trace_fix'}\nDROP`
    if (kind < 49) return `PUSH32 ${chance(80) ? rng.pick(STRING_ADDRS) + rng.pick([0, 0, 1, 0x10000]) : 0}\nSYS trace_str\nDROP`
    if (kind < 54) return `PUSH32 ${alias(writeAddr())}\n${e()}\nSYS ${chance(50) ? 'poke' : 'poke32'}\nDROP`
    if (kind < 58) {
      const src = chance(20) ? wrapAddr() : 0x8000 + rng.below(0xf80)
      return `PUSH32 ${alias(0x8100 + rng.below(0xe00))}\nPUSH32 ${alias(src)}\n${push(rng.between(-1, 40))}\nSYS memcpy\nDROP`
    }
    if (kind < 61) return `PUSH32 ${alias(0x8100 + rng.below(0xe00))}\n${e()}\n${push(rng.between(-1, 40))}\nSYS memset\nDROP`
    if (kind < 64) return `${push(rng.between(-1, 16))}\n${e()}\nSYS save\nDROP`
    if (kind < 66) return `${e()}\nSYS srand\nDROP`
    if (kind < 69) return `${e()}\n${chance(50) ? `STG32 ${rng.pick([REG.RNG, REG.FRAME])}` : `STG8 ${reg8()}`}`
    if (kind < 72) return `${e()}\nDROP`
    if (depth > 0 && kind < 84) {
      const no = label('skip')
      const end = label('done')
      const body = block(ctx, depth - 1, 1 + rng.below(3))
      if (chance(50)) return `${e()}\n${rng.pick(['JZ', 'JNZ'])} ${no}\n${body}\n${no}:`
      return `${e()}\nJZ ${no}\n${body}\nJMP ${end}\n${no}:\n${block(ctx, depth - 1, 1 + rng.below(2))}\n${end}:`
    }
    if (depth > 0 && kind < 92 && loops < 40) {
      const counter = LOOP_COUNTERS + 4 * loops++
      const top = label('loop')
      const body = block(ctx, depth - 1, 1 + rng.below(3))
      return `${push(1 + rng.below(5))}\nSTG32 ${counter}\n${top}:\n${body}\nLDG32 ${counter}\nPUSH8 1\nSUB\nDUP\nSTG32 ${counter}\nJNZ ${top}`
    }
    return 'NOP'
  }

  function block(ctx, depth, count) {
    const out = []
    for (let i = 0; i < count; i++) out.push(statement(ctx, depth))
    return out.join('\n')
  }

  const parts = []
  const entries = {}
  const wantHazard = chance(25)
  const hazardIn = rng.pick(['init', 'update', 'draw'])
  const slow = chance(8)
  for (const name of ['init', 'update', 'draw']) {
    if (!chance(name === 'init' ? 80 : 70)) continue
    entries[name] = name
    const nlocals = rng.below(4)
    const ctx = { slots: nlocals, fn: -1 }
    const body = [`${name}:`, `ENTER ${nlocals}`, block(ctx, 2, 2 + rng.below(5))]
    if (slow && name !== 'init') {
      // enough work to run out of budget, so the entry is suspended across ticks
      const l = label('spin')
      body.push(`PUSH32 ${130000 + rng.below(100000)}\n${l}:\nPUSH8 1\nSUB\nDUP\nJNZ ${l}\nDROP`)
    }
    if (wantHazard && hazardIn === name) body.push(hazard())
    body.push(block(ctx, 1, rng.below(3)), 'PUSH8 0', 'RET')
    parts.push(body.join('\n'))
  }
  funcs.forEach((f, i) => {
    const ctx = { slots: f.nargs + f.nlocals, fn: i }
    parts.push([`${f.name}:`, `ENTER ${f.nlocals}`, block(ctx, 1, rng.below(4)), expr(ctx, 3), 'RET'].join('\n'))
  })
  parts.push('endless:\nCALL endless 0\nRET')

  const ticks = slow ? 8 : 4
  return {
    seed,
    text: parts.join('\n'),
    entries,
    ticks,
    machineSeed: chance(20) ? 0 : rng.u32(),
    save: chance(50) ? Uint8Array.from({ length: 64 }, () => rng.below(256)) : undefined,
    buttons: Array.from({ length: ticks }, () => [rng.below(128), rng.below(128)]),
  }
}

// --- running and comparing ----------------------------------------------------------

function observe(m, presented) {
  // registers are only meaningful while an entry is in progress; halted and faulted
  // machines are frozen inside one
  const midEntry = m.state !== 'running' || !presented
  return {
    presented,
    state: m.state,
    fault: m.fault && { name: m.fault.name, code: m.fault.code, pc: m.fault.pc },
    // settled: a faulting instruction is not counted (HALT is)
    cycles: m.cpu.cycles,
    traces: m.traceLog.length,
    lastTraces: m.traceLog.slice(-5),
    cpu: midEntry
      ? { pc: m.state === 'halted' ? 'n/a' : m.cpu.pc, sp: m.cpu.sp, fp: m.cpu.fp, depth: m.cpu.callDepth }
      : null,
    stack: midEntry ? Array.from(m.cpu.stack.subarray(0, m.cpu.sp)) : null,
  }
}

function firstRamDifference(a, b) {
  for (let addr = 0; addr < 65536; addr++) {
    if (!isSoundReg(addr) && a[addr] !== b[addr]) {
      return `ram[0x${addr.toString(16).padStart(4, '0')}]: machine ${a[addr]}, model ${b[addr]}`
    }
  }
  return null
}

function runBoth(program, opts = {}) {
  const { code, labels } = assemble(program.text)
  const addr = (name) => (program.entries[name] ? labels[name] : NO_ENTRY)
  const rom = { code, entries: { init: addr('init'), update: addr('update'), draw: addr('draw') }, data: DATA }
  const real = new Machine({ seed: program.machineSeed, save: program.save })
  const model = new RefMachine({ seed: program.machineSeed, save: program.save })
  real.load(rom)
  model.load(rom)
  // 07-interfaces.md §1: "breakpoints — Set<number> of code addresses; tick() stops
  // before executing one". One that is never reached must change nothing at all.
  if (opts.unreachedBreakpoint !== undefined) real.breakpoints.add(opts.unreachedBreakpoint)

  const fail = (tick, what) => {
    mkdirSync(OUT_DIR, { recursive: true })
    const file = `${OUT_DIR}fuzz-${program.seed}.asm`
    writeFileSync(
      file,
      `; generated program ${program.seed}: disagreement at tick ${tick}\n` +
        `; entries ${JSON.stringify(program.entries)}  seed ${program.machineSeed}\n` +
        `; buttons ${JSON.stringify(program.buttons)}\n${program.text}\n`
    )
    assert.fail(`program ${program.seed}, tick ${tick}: ${what}\n(assembly written to ${file})`)
  }

  for (let tick = 0; tick < program.ticks; tick++) {
    const [b0, b1] = program.buttons[tick]
    const r = real.tick(b0, b1).presented
    const e = model.tick(b0, b1).presented
    const got = observe(real, r)
    const want = observe(model, e)
    try {
      assert.deepEqual(got, want)
    } catch (err) {
      fail(tick, `machine and model disagree\n${err.message}`)
    }
    for (let i = 0; i < model.traceLog.length; i++) {
      if (real.traceLog[i] !== model.traceLog[i]) {
        fail(tick, `trace ${i}: machine '${real.traceLog[i]}', model '${model.traceLog[i]}'`)
      }
    }
    const ram = firstRamDifference(real.ram, model.ram)
    if (ram) fail(tick, ram)
    if (r) {
      for (let i = 0; i < model.front.length; i++) {
        if (real.front[i] !== model.front[i]) fail(tick, `front[${i}]: machine ${real.front[i]}, model ${model.front[i]}`)
      }
      for (let i = 0; i < 48; i++) {
        if (real.frontPalette[i] !== model.frontPalette[i]) fail(tick, `frontPalette[${i}] differs`)
      }
    }
    if (model.state !== 'running') break
  }
  return { real, model }
}

describe('generated programs: machine versus spec model', () => {
  const BATCHES = 12
  const PER_BATCH = 50
  const outcomes = { running: 0, halted: 0, fault: 0 }
  const faultsSeen = new Set()
  let instructions = 0

  for (let batch = 0; batch < BATCHES; batch++) {
    const first = 1000 + batch * PER_BATCH
    test(`programs ${first}..${first + PER_BATCH - 1}`, () => {
      for (let seed = first; seed < first + PER_BATCH; seed++) {
        const { model } = runBoth(generate(seed))
        outcomes[model.state] += 1
        if (model.fault) faultsSeen.add(model.fault.name)
        instructions += model.cpu.cycles
      }
    })
  }

  test('programs 1000..1099 again with a breakpoint armed at an address they never execute', () => {
    for (let seed = 1000; seed < 1100; seed++) {
      const program = generate(seed)
      // 0xFFF8 is past the end of every generated ROM; the JMP 0xFFF7 hazard lands one
      // byte before it and faults there
      const { real } = runBoth(program, { unreachedBreakpoint: 0xfff8 })
      assert.equal(real.paused, false, `program ${seed} must never pause`)
    }
  })

  test('the generated programs were worth running', () => {
    // a guard against a generator that quietly produces trivial programs
    const total = BATCHES * PER_BATCH
    assert.equal(outcomes.running + outcomes.halted + outcomes.fault, total)
    assert.ok(outcomes.running > total / 2, `only ${outcomes.running} of ${total} programs ran to the end`)
    assert.ok(outcomes.fault >= 20, `only ${outcomes.fault} programs faulted`)
    assert.ok(outcomes.halted >= 1, 'no program halted')
    for (const name of ['DIV_ZERO', 'BOUNDS', 'BAD_OPCODE', 'BAD_SYSCALL', 'BAD_PC', 'STACK_OVERFLOW', 'STACK_UNDERFLOW', 'CALL_OVERFLOW']) {
      assert.ok(faultsSeen.has(name), `no generated program produced ${name}`)
    }
    assert.ok(instructions > 1_000_000, `only ${instructions} instructions were executed`)
  })
})

describe('generated programs, single-stepped in lockstep', () => {
  test('pc, sp, fp, call depth, cycles and the top of the stack agree after every instruction of init', () => {
    let compared = 0
    for (let seed = 5000; seed < 5120; seed++) {
      const program = generate(seed)
      if (!program.entries.init) continue
      const { code, labels } = assemble(program.text)
      const rom = { code, entries: { init: labels.init, update: NO_ENTRY, draw: NO_ENTRY }, data: DATA }
      const real = new Machine({ seed: program.machineSeed })
      const model = new RefMachine({ seed: program.machineSeed })
      real.load(rom)
      model.load(rom)
      for (let step = 0; step < 3000; step++) {
        model.step()
        real.step()
        const where = `program ${seed}, after step ${step + 1}`
        assert.equal(real.state, model.state, where)
        const view = (m) => ({
          cycles: m.cpu.cycles,
          depth: m.cpu.callDepth,
          sp: m.cpu.sp,
          fp: m.cpu.fp,
          top: m.cpu.sp > 0 ? m.cpu.stack[m.cpu.sp - 1] : null,
        })
        if (model.state === 'fault') {
          // settled: the faulting instruction is not counted, pops nothing and keeps PC
          assert.deepEqual(
            { name: real.fault?.name, pc: real.fault?.pc, ...view(real), at: real.cpu.pc },
            { name: model.fault.name, pc: model.fault.pc, ...view(model), at: model.fault.pc },
            where
          )
          break
        }
        // once init has returned (or halted) the pc no longer means anything
        const entryOver = model.state === 'halted' || model._inEntry === false
        const got = view(real)
        const want = view(model)
        if (!entryOver) {
          got.pc = real.cpu.pc
          want.pc = model.cpu.pc
        }
        assert.deepEqual(got, want, where)
        compared += 1
        if (entryOver) break
      }
      assert.equal(firstRamDifference(real.ram, model.ram), null, `program ${seed}: RAM after stepping init`)
    }
    assert.ok(compared > 3000, `only ${compared} steps were compared`)
  })
})
