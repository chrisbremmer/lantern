// Black-box tests: the SYS instruction itself, save/load, and held/pressed/released
// (docs/spec/01-machine.md §2 "System calls", docs/spec/05-syscalls.md).
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { SYSCALLS, SYS, BUILTIN_CONSTS } from '../../../src/spec/isa.js'
import { REG, SAVE_SLOTS, BUTTON } from '../../../src/spec/memory.js'
import { boot, run, noFault, evalAll, stackAfter, rd32, prng, INT_MIN, INT_MAX, END } from './util.js'

const call = (name, ...args) => args.map((a) => `PUSH32 ${a}`).join('\n') + `\nSYS ${name}`

describe('SYS: every system call pops its arguments and pushes exactly one cell', () => {
  const SENTINEL = 0x5a5a5a5a
  // 01-machine.md §2, extra cycles of each call with every argument 0: clear is 768;
  // line(0, 0, 0, 0) and ring(0, 0, 0) are one pixel, at the screen's top-left; disc of
  // radius 0 is one pixel too, ⌊1 / 32⌋ = 0; print of 0 is the text "0" (int) or "0.00"
  // (fix, two digits) at 16 a character; a null string has no characters; every size
  // is 0, so fill, rect, sprite, tiles, memcpy and memset cost nothing.
  const EXTRA = { clear: 768, line: 1, ring: 1, print_int: 16, print_fix: 64 }

  for (const sys of SYSCALLS) {
    const n = sys.params.length
    test(`${sys.name} (id ${sys.id}): ${n} in, 1 out${sys.returns === 'void' ? ', and that cell is 0' : ''}`, () => {
      // all-zero arguments are harmless for every call (null strings, empty sizes, colour 0)
      const m = run(`PUSH32 ${SENTINEL}\n${'PUSH8 0\n'.repeat(n)}SYS ${sys.id}\nHALT`)
      noFault(m)
      assert.equal(m.state, 'halted')
      assert.equal(m.cpu.sp, 2)
      assert.equal(m.cpu.stack[0], SENTINEL)
      if (sys.returns === 'void') assert.equal(m.cpu.stack[1], 0)
      if (sys.returns === 'bool') assert.ok(m.cpu.stack[1] === 0 || m.cpu.stack[1] === 1)
      assert.equal(m.cpu.cycles, n + 3 + (EXTRA[sys.name] ?? 0))
    })
  }

  test('void calls push 0 whatever their arguments were', () => {
    const { data, hello } = (() => {
      const d = new Uint8Array(0x1010)
      d.set([104, 105, 0], 0x1000)
      return { data: d, hello: 0x9000 }
    })()
    const calls = [
      call('srand', 12345),
      call('poke', 0x9100, 77),
      call('poke32', 0x9104, -5),
      call('memcpy', 0x9110, 0x9000, 3),
      call('memset', 0x9120, 99, 4),
      call('trace_int', 42),
      call('trace_fix', 98304),
      call('trace_str', hello),
      call('save', 2, 777),
      call('save', 99, 777),
    ]
    assert.deepEqual(
      evalAll(calls, { data }),
      calls.map(() => 0)
    )
  })

  test('the last argument is on top of the stack', () => {
    // each of these gives a different answer if its arguments are taken in the wrong order
    assert.deepEqual(
      evalAll([
        call('poke', 0x9000, 7) + `\nDROP\nLDG8 0x9000`,
        call('clamp', 50, 0, 10),
        call('clamp', 0, 10, 50),
        call('char_at', 0x9000, 0),
        call('save', 5, 1234) + `\nDROP\n` + call('load', 5),
        call('memset', 0x9010, 0x21, 2) + `\nDROP\nLDG32 0x9010`,
        call('lerp', 0, 65536 * 10, 16384),
      ]),
      [7, 10, 10, 7, 1234, 0x2121, 163840]
    )
  })

  test('the syscall table has the documented ids for the calls tested here', () => {
    const ids = {
      held: 22, pressed: 23, released: 24, sin: 28, cos: 29, atan2: 30, sqrt: 31, abs: 32, min: 33, max: 34,
      clamp: 35, sgn: 36, floor: 37, ceil: 38, round: 39, rnd: 40, rndf: 41, srand: 42, lerp: 43, peek: 44,
      poke: 45, peek32: 46, poke32: 47, memcpy: 48, memset: 49, frame: 50, trace_int: 51, trace_fix: 52,
      trace_str: 53, len: 54, char_at: 55, save: 56, load: 57,
    }
    for (const [name, id] of Object.entries(ids)) assert.equal(SYS[name], id, name)
  })
})

describe('save and load', () => {
  test('save(slot, v) writes slot × 4 bytes into the SAVE block, little-endian', () => {
    const m = run([call('save', 0, 0x12345678), 'DROP', call('save', 3, -2), 'DROP', call('save', 15, INT_MIN), 'DROP', 'HALT'].join('\n'))
    noFault(m)
    assert.equal(REG.SAVE, 0x7190)
    assert.deepEqual([...m.ram.subarray(0x7190, 0x7194)], [0x78, 0x56, 0x34, 0x12])
    assert.deepEqual([...m.ram.subarray(0x7190 + 12, 0x7190 + 16)], [0xfe, 0xff, 0xff, 0xff])
    assert.deepEqual([...m.ram.subarray(0x7190 + 60, 0x7190 + 64)], [0, 0, 0, 0x80])
    assert.ok(m.ram.subarray(0x7194, 0x719c).every((b) => b === 0))
  })

  test('all 16 slots hold independent signed 32-bit values', () => {
    const rng = prng(0x5a7e)
    const values = Array.from({ length: SAVE_SLOTS }, (_, i) => (i === 0 ? INT_MIN : i === 1 ? INT_MAX : i === 2 ? -1 : rng.i32()))
    const saves = values.map((v, slot) => call('save', slot, v) + '\nDROP').join('\n')
    const got = evalAll(
      values.map((_, slot) => call('load', slot)),
      { before: saves }
    )
    assert.deepEqual(got, values)
    assert.equal(SAVE_SLOTS, 16)
  })

  const OUTSIDE = [16, 17, 31, 32, 255, 256, 65536, 65536 + 3, INT_MAX, -1, -16, -65536, INT_MIN]

  test('save to a slot outside 0..15 does nothing at all', () => {
    const { m } = boot(OUTSIDE.map((slot) => call('save', slot, 0x7f7f7f7f) + '\nDROP').join('\n') + '\nHALT', {
      save: new Uint8Array(64).fill(0x11),
    })
    const before = Uint8Array.from(m.ram)
    m.tick(0, 0)
    noFault(m)
    assert.equal(m.state, 'halted')
    // nothing in the register page changed: not the SAVE block, not its neighbours
    assert.deepEqual(m.ram.slice(0x7100, 0x7160), before.slice(0x7100, 0x7160))
    assert.deepEqual(m.ram.slice(0x7182, 0x7200), before.slice(0x7182, 0x7200))
    assert.ok(m.ram.subarray(REG.SAVE, REG.SAVE + 64).every((b) => b === 0x11))
    assert.ok(m.ram.subarray(0x8000).every((b) => b === 0))
    assert.ok(m.ram.subarray(0, 0x7100).every((b) => b === 0))
  })

  test('load from a slot outside 0..15 gives 0', () => {
    const got = evalAll(
      OUTSIDE.map((slot) => call('load', slot)),
      { save: new Uint8Array(64).fill(0x11), before: 'PUSH8 -1\nSTG32 0x718C\nPUSH8 -1\nSTG32 0x71D0' }
    )
    assert.deepEqual(
      got,
      OUTSIDE.map(() => 0)
    )
  })

  test('load reads the bytes the host supplied', () => {
    const save = new Uint8Array(64)
    save.set([0x2a, 0, 0, 0], 4) // slot 1 = 42
    save.set([0xff, 0xff, 0xff, 0xff], 8) // slot 2 = -1
    save.set([0x00, 0x00, 0x00, 0x80], 60) // slot 15 = INT_MIN
    assert.deepEqual(
      evalAll([call('load', 0), call('load', 1), call('load', 2), call('load', 15)], { save }),
      [0, 42, -1, INT_MIN]
    )
  })

  test('the SAVE block is plain memory: load sees pokes, and peeks see saves', () => {
    const m = run(`
      PUSH32 0x0BADBEEF
      STG32 ${REG.SAVE + 4 * 7}
      ${call('load', 7)}
      ${call('save', 8, 0x01020304)}
      DROP
      LDG32 ${REG.SAVE + 4 * 8}
      LDG8 ${REG.SAVE + 4 * 8}
      HALT`)
    noFault(m)
    assert.deepEqual([...m.cpu.stack.subarray(0, m.cpu.sp)], [0x0badbeef, 0x01020304, 4])
  })

  test('saved values survive reset() and can be read back by the rebooted program', () => {
    // each boot: trace load(0), then save(0, load(0) + 1)
    const { m } = boot(`${call('load', 0)}\nDUP\nSYS trace_int\nDROP\nPUSH8 1\nADD\nPUSH8 0\nSWAP\nSYS save\nDROP\n${END}`)
    m.tick(0, 0)
    noFault(m)
    assert.deepEqual(m.traceLog, ['0'])
    m.reset()
    m.tick(0, 0)
    assert.deepEqual(m.traceLog, ['1'])
    m.reset()
    m.tick(0, 0)
    assert.deepEqual(m.traceLog, ['2'])
    assert.equal(rd32(m.ram, REG.SAVE), 3)
  })
})

describe('held, pressed, released', () => {
  test('button numbers and bit positions', () => {
    assert.deepEqual(BUTTON, { LEFT: 0, RIGHT: 1, UP: 2, DOWN: 3, A: 4, B: 5, START: 6 })
    assert.equal(BUILTIN_CONSTS.BTN_START, 6)
  })

  // The model: plain bit tests on the latched registers.
  const inRange = (b, p) => b >= 0 && b <= 6 && p >= 0 && p <= 1
  const model = {
    held: (cur, prev, b, p) => (inRange(b, p) && (cur[p] >> b) & 1 ? 1 : 0),
    pressed: (cur, prev, b, p) => (inRange(b, p) && (cur[p] >> b) & 1 && !((prev[p] >> b) & 1) ? 1 : 0),
    released: (cur, prev, b, p) => (inRange(b, p) && !((cur[p] >> b) & 1) && (prev[p] >> b) & 1 ? 1 : 0),
  }

  // every (call, button, pad) with buttons -2..8 and pads -1..2, results stored as bytes
  const probes = []
  for (const name of ['held', 'pressed', 'released']) {
    for (let b = -2; b <= 8; b++) for (let p = -1; p <= 2; p++) probes.push({ name, b, p })
  }
  const PROBE_ROM =
    'update:\n' +
    probes.map(({ name, b, p }, i) => `PUSH8 ${b}\nPUSH8 ${p}\nSYS ${name}\nSTG8 ${0x9000 + i}`).join('\n') +
    `\n${END}`

  test('every button on both pads, frame by frame, with out-of-range buttons and pads', () => {
    const rng = prng(0xb077)
    const inputs = [
      [0, 0],
      [0x7f, 0],
      [0x7f, 0x7f],
      [0, 0x7f],
      [0, 0],
      [0x55, 0x2a],
      [0x2a, 0x55],
      [0x10, 0x10],
      [0x10, 0x10],
      [0x00, 0x10],
    ]
    for (let i = 0; i < 40; i++) inputs.push([rng.below(128), rng.below(128)])
    const { m } = boot(PROBE_ROM, { entries: { update: 'update' } })
    let prev = [0, 0]
    inputs.forEach((cur, frame) => {
      assert.equal(m.tick(cur[0], cur[1]).presented, true)
      probes.forEach(({ name, b, p }, i) => {
        assert.equal(
          m.ram[0x9000 + i],
          model[name](cur, prev, b, p),
          `frame ${frame}: ${name}(${b}, ${p}) with pads ${cur} after ${prev}`
        )
      })
      prev = cur
    })
    noFault(m)
  })

  test('results are exactly 1 or 0', () => {
    const { m } = boot(`update:\n${call('held', 4, 0)}\n${call('pressed', 6, 1)}\n${call('released', 4, 0)}\nHALT`, {
      entries: { update: 'update' },
    })
    m.tick(0x10, 0x40)
    assert.deepEqual([...m.cpu.stack.subarray(0, m.cpu.sp)], [1, 1, 0])
  })

  test('a tap: pressed on the first frame only, released on the frame after letting go', () => {
    const { m } = boot(
      `update:\n${call('held', 4, 0)}\nSTG8 0x9000\n${call('pressed', 4, 0)}\nSTG8 0x9001\n${call('released', 4, 0)}\nSTG8 0x9002\n${END}`,
      { entries: { update: 'update' } }
    )
    const A = 1 << BUTTON.A
    const seen = [0, A, A, A, 0, 0, A, 0].map((b) => {
      m.tick(b, 0)
      return [...m.ram.subarray(0x9000, 0x9003)].join('')
    })
    //                held pressed released
    assert.deepEqual(seen, ['000', '110', '100', '100', '001', '000', '110', '001'])
  })

  test('pad 2 is independent of pad 1', () => {
    const { m } = boot(
      `update:\n${call('held', 0, 1)}\nSTG8 0x9000\n${call('held', 0, 0)}\nSTG8 0x9001\n${call('pressed', 0, 1)}\nSTG8 0x9002\n${END}`,
      { entries: { update: 'update' } }
    )
    m.tick(0, 1)
    assert.deepEqual([...m.ram.subarray(0x9000, 0x9003)], [1, 0, 1])
    m.tick(1, 1)
    assert.deepEqual([...m.ram.subarray(0x9000, 0x9003)], [1, 1, 0])
    m.tick(1, 0)
    assert.deepEqual([...m.ram.subarray(0x9000, 0x9003)], [0, 1, 0])
  })

  test('the calls read the BTN registers: a program that writes them changes the answers', () => {
    const m = run(`
      PUSH8 0x20
      STG8 ${REG.BTN0}
      PUSH8 0x01
      STG8 ${REG.BTN0_PREV}
      PUSH8 0x40
      STG8 ${REG.BTN1_PREV}
      ${call('held', 5, 0)}
      ${call('pressed', 5, 0)}
      ${call('released', 0, 0)}
      ${call('released', 6, 1)}
      ${call('held', 0, 0)}
      HALT`)
    noFault(m)
    assert.deepEqual([...m.cpu.stack.subarray(0, m.cpu.sp)], [1, 1, 1, 1, 0])
  })

  test('bit 7 of a register is not a button: held(7) is false even if the bit is set', () => {
    const m = run(`
      PUSH16 0xFF
      STG8 ${REG.BTN0}
      PUSH16 0xFF
      STG8 ${REG.BTN1}
      ${call('held', 7, 0)}
      ${call('held', 7, 1)}
      ${call('pressed', 7, 0)}
      ${call('held', 8, 0)}
      ${call('held', 6, 0)}
      ${call('held', 0, 2)}
      ${call('held', 0, -1)}
      ${call('held', -1, 0)}
      ${call('held', 32, 0)}
      ${call('held', 0, 256)}
      ${call('held', 0x10000, 0)}
      ${call('held', INT_MIN, 0)}
      ${call('held', 0, INT_MIN)}
      HALT`)
    noFault(m)
    assert.deepEqual([...m.cpu.stack.subarray(0, m.cpu.sp)], [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0])
  })

  test('during init nothing is held', () => {
    const { m } = boot(`${call('held', 4, 0)}\n${call('pressed', 4, 0)}\n${call('released', 4, 0)}\nHALT`)
    m.tick(0x7f, 0x7f)
    assert.deepEqual([...m.cpu.stack.subarray(0, m.cpu.sp)], [0, 0, 0])
  })
})

describe('frame()', () => {
  test('returns the FRAME register and takes no arguments', () => {
    assert.deepEqual(stackAfter(`PUSH8 9\nPUSH32 123456\nSTG32 ${REG.FRAME}\nSYS frame`), [9, 123456])
  })

  test('counts frames as update sees them', () => {
    const { m } = boot(`update:\nSYS frame\nSYS trace_int\nDROP\n${END}`, { entries: { update: 'update' } })
    for (let i = 0; i < 6; i++) m.tick(0, 0)
    assert.deepEqual(m.traceLog, ['0', '1', '2', '3', '4', '5'])
  })
})
