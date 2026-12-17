// Tests added when the machine was reconciled with the independent black-box suite
// (notes/issues/machine-reconcile.md): the step() corrections, and gaps found by
// reading machine.js against the spec once more.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SYSCALLS, NO_ENTRY } from '../../../src/spec/isa.js'
import { REG } from '../../../src/spec/memory.js'
import { Machine } from '../../../src/machine/machine.js'
import { fsin, formatFix } from '../../../src/machine/mathlib.js'
import { assemble } from '../../../src/asm/assembler.js'
import { bootAsm, sysCall, peek32, cstr, END, T } from './util.js'

// ---------------------------------------------------------------------------
// step() — 07-interfaces.md §1: "execute exactly one instruction (debugger)"

test('step: with no draw entry the frame is presented by the step that ends update', () => {
  // 01-machine.md §3: "Absent entries are skipped" — so update's RET is the frame's
  // last instruction, and a debugger should see the frame at once, as it does for draw.
  const { m } = bootAsm(`update:\nPUSH8 0x55\nSTG8 0x0000\n${END}`)
  m.step()
  m.step()
  m.step()
  assert.equal(peek32(m, REG.FRAME), 0)
  assert.equal(m.front[0], 0)
  assert.equal(m.step(), true) // RET
  assert.equal(peek32(m, REG.FRAME), 1, 'presented without waiting for another step')
  assert.deepEqual([m.front[0], m.front[1]], [5, 5])
  // a tick now runs one whole new frame rather than just delivering a late present
  assert.deepEqual(m.tick(0, 0), { presented: true })
  assert.equal(m.cpu.cycles, 8)
  assert.equal(peek32(m, REG.FRAME), 2)
})

test('step: update followed by a draw entry does not present early', () => {
  const { m, labels } = bootAsm(`update:\n${END}draw:\nNOP\n${END}`)
  m.step()
  m.step() // RET of update: draw is still to come and has not been started
  assert.equal(peek32(m, REG.FRAME), 0)
  m.step()
  assert.equal(m.cpu.pc, labels.draw + 1)
  m.step()
  m.step()
  assert.equal(peek32(m, REG.FRAME), 1)
})

test('step: on a ROM with nothing to run each step is one frame with one input latch', () => {
  // 01-machine.md §3: "Latch input (start of every frame, before update):
  // BTNn_PREV = BTNn, then BTNn = the buttons". One latch per presented frame: the
  // step must not run the firmware on into the next frame.
  const m = new Machine()
  m.load({ code: new Uint8Array(0), entries: { init: NO_ENTRY, update: NO_ENTRY, draw: NO_ENTRY } })
  m.tick(3, 0)
  assert.deepEqual([m.ram[REG.BTN0], m.ram[REG.BTN0_PREV]], [3, 0])
  m.ram[REG.BTN0] = 0x40
  assert.equal(m.step(), true)
  assert.equal(peek32(m, REG.FRAME), 2)
  assert.deepEqual([m.ram[REG.BTN0], m.ram[REG.BTN0_PREV]], [3, 0x40], 'latched exactly once')
  // and the next tick is an ordinary frame with its own buttons
  assert.deepEqual(m.tick(5, 0), { presented: true })
  assert.deepEqual([m.ram[REG.BTN0], m.ram[REG.BTN0_PREV]], [5, 3])
  assert.equal(peek32(m, REG.FRAME), 3)
})

test('step: init-only ROM, stepping and ticking interleave frame by frame', () => {
  const { m } = bootAsm(`init:\n${END}`)
  m.step()
  m.step()
  assert.equal(peek32(m, REG.FRAME), 0)
  m.step()
  assert.deepEqual(m.tick(0, 0), { presented: true })
  m.step()
  assert.equal(peek32(m, REG.FRAME), 3)
  assert.equal(m.cpu.cycles, 2)
})

// ---------------------------------------------------------------------------
// Coordinates — 02-graphics.md §1: "Coordinate arguments are clamped to the range
// −32768 … 32767 before use." The `coord` kind in SYSCALLS says which arguments those are.

const GPU_METHOD = { tile_set: 'tileSet', flag_set: 'flagSet', print_str: 'print', print_int: 'print', print_fix: 'print' }
const GRAPHICS = SYSCALLS.filter((s) => s.id <= 21)

function gpuCall(sys, args) {
  const { m } = bootAsm(`${sysCall(sys.name, ...args)}\nDROP\n${END}`, { spy: true, rom: { data: Uint8Array.from(cstr('ok')) } })
  m.gpu.calls.length = 0
  m.tick(0, 0)
  assert.equal(m.fault, null, `${sys.name}: ${JSON.stringify(m.fault)}`)
  assert.equal(m.gpu.calls.length, 1, `${sys.name} makes one GPU call`)
  return m.gpu.calls[0]
}

test('the graphics block of the syscall table is ids 0 to 21', () => {
  assert.deepEqual(GRAPHICS.map((s) => s.name), [
    'clear', 'plot', 'point', 'line', 'rect', 'fill', 'ring', 'disc', 'sprite', 'tiles', 'tile', 'tile_set',
    'flag', 'flag_set', 'print_str', 'print_int', 'print_fix', 'camera', 'clip', 'remap', 'key', 'palette',
  ])
  assert.ok(GRAPHICS.some((s) => s.params.some((p) => p.kind === 'coord')))
})

for (const sys of GRAPHICS) {
  test(`${sys.name}: every coord argument is clamped to 16 bits, every other argument passes through`, () => {
    for (const sign of [1, -1]) {
      for (const big of [32768, 100000, 0x7fffffff]) {
        const args = []
        const expected = [GPU_METHOD[sys.name] ?? sys.name]
        sys.params.forEach((p, i) => {
          if (p.kind === 'coord') {
            const v = (i % 2 === 0 ? sign : -sign) * big
            args.push(v)
            expected.push(v > 0 ? 32767 : -32768)
          } else if (p.kind === 'str') {
            args.push(0x8000)
            expected.push('ok')
          } else {
            const v = sign * (123456789 + i) // far outside 16 bits, and different per argument
            args.push(v)
            if (sys.name === 'print_int' && i === 0) expected.push(String(v))
            else if (sys.name === 'print_fix' && i === 0) expected.push(formatFix(v, 2))
            else expected.push(v)
          }
        })
        assert.deepEqual(gpuCall(sys, args), expected, `${sys.name}(${args.join(', ')})`)
      }
    }
  })

  if (sys.params.some((p) => p.kind === 'coord')) {
    test(`${sys.name}: coordinates exactly at the limits are not changed`, () => {
      for (const edge of [32767, -32768, 0, -1]) {
        const args = sys.params.map((p) => (p.kind === 'coord' ? edge : p.kind === 'str' ? 0 : 1))
        const call = gpuCall(sys, args)
        sys.params.forEach((p, i) => {
          if (p.kind === 'coord') assert.equal(call[i + 1], edge, `${sys.name} argument ${p.name}`)
        })
      }
    })
  }
}

// ---------------------------------------------------------------------------
// Determinism of the sine table across JavaScript engines

test('fsin: no table entry is near a rounding boundary, so the table is the same on every host', () => {
  // 01-machine.md §5: "result raw = round(sin(2π × i / 4096) × 65536)". CLAUDE.md rule 5:
  // "Same ROM + seed + inputs must give the same pixels everywhere." Math.sin may differ
  // by an ulp between engines; that can only change a rounded entry if sin × 65536 lies
  // within about 1e-11 of a half. The closest any entry comes is far outside that.
  let closest = 1
  for (let i = 0; i < 4096; i++) {
    const v = Math.sin((2 * Math.PI * i) / 4096) * 65536
    assert.equal(fsin(i << 4), Math.round(v) | 0, `table entry ${i}`)
    const distance = Math.abs(Math.abs(v - Math.floor(v)) - 0.5)
    if (distance < closest) closest = distance
  }
  assert.ok(closest > 1e-6, `closest distance to a rounding boundary is ${closest}`)
})

// ---------------------------------------------------------------------------
// load() — 07-interfaces.md §1: "load throws a plain Error only for a malformed ROM object"

test('load: a rejected ROM leaves the running machine exactly as it was', () => {
  const { m } = bootAsm(`
    update:
      LDG32 0x8000
      PUSH8 1
      ADD
      DUP
      STG32 0x8000
      ${T}
      ${END}`)
  m.tick(0, 0)
  m.tick(0, 0)
  const rom = m.rom
  const ram = m.ram.slice()
  const cycles = m.cpu.cycles
  const front = m.front
  const good = assemble(END).code
  const bad = [
    null,
    { code: new Uint8Array(65537), entries: { init: 0 } },
    { code: good, entries: { init: 0, update: 70000 } },
    { code: good, entries: { init: 0 }, data: new Uint8Array(32769) },
    { code: good, entries: { init: 0 }, audio: new Uint8Array(3585) },
    { code: good },
  ]
  for (const candidate of bad) assert.throws(() => m.load(candidate), Error)
  assert.equal(m.rom, rom)
  assert.equal(m.state, 'running')
  assert.equal(m.fault, null)
  assert.equal(m.cpu.cycles, cycles)
  assert.equal(m.front, front)
  assert.deepEqual(m.ram, ram)
  assert.deepEqual(m.traceLog, ['1', '2'])
  assert.deepEqual(m.tick(0, 0), { presented: true })
  assert.deepEqual(m.traceLog, ['1', '2', '3'], 'the old program carries on')
})

// ---------------------------------------------------------------------------
// Long strings — 04-wick.md: a str is the "address of a NUL-terminated ASCII string";
// 01-machine.md §1: "Every address used by any instruction or syscall is taken modulo 65,536"

test('trace_str: a 9,000-byte string arrives whole', () => {
  const text = Array.from({ length: 9000 }, (_, i) => String.fromCharCode(33 + (i % 90))).join('')
  const { m } = bootAsm(`PUSH32 0x8000\nSYS trace_str\nDROP\nPUSH32 0x8000\nSYS len\n${T}${END}`, {
    rom: { data: Uint8Array.from(cstr(text)) },
  })
  m.tick(0, 0)
  assert.equal(m.fault, null)
  assert.equal(m.traceLog[0].length, 9000)
  assert.equal(m.traceLog[0], text)
  assert.equal(m.traceLog[1], '9000')
})

test('trace_str and print: a long string that runs through the top of memory continues at address 0', () => {
  const head = 'x'.repeat(100) // 0xFF9C … 0xFFFF
  const tail = 'y'.repeat(150) // 0x0000 … 0x0095 (in VRAM), then the NUL that is already there
  const data = new Uint8Array(0x8000)
  data.set(cstr(head).slice(0, 100), 0x8000 - 100)
  const { m } = bootAsm(
    `PUSH32 0
     PUSH32 0x79
     PUSH32 150
     SYS memset
     DROP
     PUSH32 0xFF9C
     SYS trace_str
     DROP
     PUSH32 0xFF9C
     PUSH8 0
     PUSH8 0
     PUSH8 7
     SYS print_str
     DROP
     PUSH32 0xFF9C
     SYS len
     ${T}${END}`,
    { spy: true, rom: { data } }
  )
  m.tick(0, 0)
  assert.equal(m.fault, null)
  assert.equal(m.traceLog[0], head + tail)
  assert.equal(m.traceLog[1], '250')
  const print = m.gpu.calls.find((c) => c[0] === 'print')
  assert.deepEqual(print, ['print', head + tail, 0, 0, 7])
})
