// Black-box tests: the extra cycles of syscalls and the budget rule
// (docs/spec/01-machine.md §2 table of extra cycles, §3 tick step 2).
//
// Every number below is worked out by hand from the table. The shapes are kept simple
// here; tests/spec/gfx and tests/unit/gpu/cost.test.js count the pixels of every shape
// by brute force.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { CYCLES_PER_TICK } from '../../../src/spec/isa.js'
import { MEM } from '../../../src/spec/memory.js'
import { boot, run, noFault, expectFault, spin, spinCycles, END } from './util.js'

const call = (name, ...args) => args.map((a) => `PUSH32 ${a}`).join('\n') + `\nSYS ${name}`

/** Cycles of `body` + HALT, run as init. */
function cyclesOf(body, opts = {}) {
  const m = run(`${body}\nHALT`, opts)
  noFault(m)
  assert.equal(m.state, 'halted')
  return m.cpu.cycles
}

/** Extra cycles of one call: its cycles less one per instruction (the pushes, SYS, HALT). */
function extraOf(name, args, opts = {}) {
  return cyclesOf(call(name, ...args), opts) - (args.length + 2)
}

/** Program data with NUL-terminated strings of the given lengths, one after another. */
function strings(lengths) {
  const data = new Uint8Array(lengths.reduce((n, l) => n + l + 1, 0))
  const addrs = []
  let at = 0
  for (const len of lengths) {
    addrs.push(MEM.PROGRAM + at)
    data.fill(0x41, at, at + len) // 'A'
    at += len + 1
  }
  return { data, addrs }
}

describe('extra cycles of the memory and string calls: ⌊n / 32⌋', () => {
  test('memcpy and memset', () => {
    for (const name of ['memcpy', 'memset']) {
      const second = name === 'memcpy' ? 0x9800 : 7
      for (const [n, extra] of [
        [-5, 0],
        [0, 0],
        [1, 0],
        [31, 0],
        [32, 1],
        [63, 1],
        [64, 2],
        [1000, 31],
        [65536, 2048],
        [65537, 2048], // "n is capped at 65,536"
        [2147483647, 2048],
      ]) {
        assert.equal(extraOf(name, [0x9000, second, n]), extra, `${name} of ${n} bytes`)
      }
    }
  })

  test('len and trace_str: ⌊length / 32⌋; a null string is free', () => {
    const lengths = [0, 1, 31, 32, 63, 64, 100, 1000]
    const { data, addrs } = strings(lengths)
    lengths.forEach((len, i) => {
      assert.equal(extraOf('len', [addrs[i]], { data }), Math.floor(len / 32), `len of ${len} characters`)
      assert.equal(extraOf('trace_str', [addrs[i]], { data }), Math.floor(len / 32), `trace_str of ${len} characters`)
    })
    assert.equal(extraOf('len', [0]), 0)
    assert.equal(extraOf('trace_str', [0]), 0)
  })

  test('char_at, peek, poke, peek32 and poke32 are free', () => {
    const { data, addrs } = strings([500])
    assert.equal(extraOf('char_at', [addrs[0], 400], { data }), 0)
    assert.equal(extraOf('peek', [0x9000]), 0)
    assert.equal(extraOf('poke', [0x9000, 1]), 0)
    assert.equal(extraOf('peek32', [0x9000]), 0)
    assert.equal(extraOf('poke32', [0x9000, 1]), 0)
  })
})

describe('extra cycles of the text calls: 16 per character', () => {
  test('print_str counts every character, spaces and newlines included', () => {
    const text = 'A B\n  C\n'
    const data = new Uint8Array([...text].map((c) => c.charCodeAt(0)).concat([0]))
    assert.equal(extraOf('print_str', [MEM.PROGRAM, 0, 0, 7], { data }), 16 * text.length)
    assert.equal(extraOf('print_str', [0, 0, 0, 7]), 0, 'null string: no characters')
  })

  test('print_int and print_fix count the characters of the formatted number', () => {
    for (const [v, text] of [
      [0, '0'],
      [7, '7'],
      [-12345, '-12345'],
      [2147483647, '2147483647'],
      [-2147483648, '-2147483648'],
    ]) {
      assert.equal(extraOf('print_int', [v, 0, 0, 7]), 16 * text.length, `print_int ${text}`)
    }
    // fix with two digits (02-graphics.md §5, 01-machine.md §5)
    for (const [v, text] of [
      [0, '0.00'],
      [98304, '1.50'],
      [-98304, '-1.50'],
      [-1, '-0.00'],
      [2147483647, '32767.99'],
      [-2147483648, '-32768.00'],
    ]) {
      assert.equal(extraOf('print_fix', [v, 0, 0, 7]), 16 * text.length, `print_fix ${text}`)
    }
  })

  test('text off the screen or clipped away costs the same', () => {
    assert.equal(extraOf('print_int', [123, 5000, -5000, 7]), 48)
    assert.equal(cyclesOf(`${call('clip', 0, 0, 0, 0)}\nDROP\n${call('print_int', 123, 0, 0, 7)}`), 5 + 1 + 5 + 1 + 48)
  })
})

describe('extra cycles of the drawing calls follow the camera and clip the program set', () => {
  test('clear is 768 wherever the camera and clip are', () => {
    assert.equal(extraOf('clear', [3]), 768)
    assert.equal(cyclesOf(`${call('clip', 5, 5, 1, 1)}\nDROP\n${call('camera', 900, 900)}\nDROP\n${call('clear', 3)}`), 5 + 1 + 3 + 1 + 2 + 768 + 1)
  })

  test('fill: ⌊pixels inside the clip rectangle / 32⌋', () => {
    assert.equal(extraOf('fill', [0, 0, 192, 128, 1]), 768)
    assert.equal(extraOf('fill', [-100, -100, 1000, 1000, 1]), 768)
    assert.equal(extraOf('fill', [0, 0, 10, 10, 1]), 3)
    assert.equal(extraOf('fill', [187, 0, 10, 10, 1]), 1, '5 × 10 = 50 pixels on screen')
    // clip(0, 0, 10, 10) first: 100 pixels of the full-screen fill are inside it
    const clipped = cyclesOf(`${call('clip', 0, 0, 10, 10)}\nDROP\n${call('fill', 0, 0, 192, 128, 1)}`)
    assert.equal(clipped, 5 + 1 + 6 + 3 + 1)
    // camera(1000, 0): the same fill is now wholly off the screen
    const moved = cyclesOf(`${call('camera', 1000, 0)}\nDROP\n${call('fill', 0, 0, 192, 128, 1)}`)
    assert.equal(moved, 3 + 1 + 6 + 0 + 1)
  })

  test('line, rect, ring: one per pixel inside the clip rectangle; disc ⌊p / 32⌋', () => {
    assert.equal(extraOf('line', [0, 0, 9, 0, 1]), 10)
    assert.equal(extraOf('line', [-50, 5, 300, 5, 1]), 192)
    assert.equal(extraOf('rect', [10, 10, 4, 4, 1]), 12, 'corners count once')
    assert.equal(extraOf('rect', [-1, -1, 194, 130, 1]), 0, 'the outline is just off the screen')
    assert.equal(extraOf('ring', [50, 50, 1, 1]), 8)
    assert.equal(extraOf('disc', [50, 50, 3, 1]), 1, '37 pixels')
    assert.equal(extraOf('disc', [96, 64, 30000, 1]), 768, 'the whole screen')
    assert.equal(extraOf('disc', [30000, 30000, 100, 1]), 0)
  })

  test('sprite and tiles: 32 per cell that shows', () => {
    assert.equal(extraOf('sprite', [0, 0, 0, 0, 1, 1]), 32)
    assert.equal(extraOf('sprite', [0, 0, 0, 0, 2, 3]), 32 * 6)
    assert.equal(extraOf('sprite', [15, 0, 0, 0, 4, 1]), 32, 'only one cell of the block is on the sheet')
    assert.equal(extraOf('sprite', [0, -4, 0, 0, 1, 1]), 32, 'partly inside')
    // the sheet is 16 × 16 cells, all of which fit on the 24 × 16-cell screen
    assert.equal(extraOf('sprite', [0, 0, 0, 0, 2147483647, 2147483647]), 32 * 16 * 16)
    assert.equal(extraOf('tiles', [0, 0, 0, 0, 24, 16, 0]), 32 * 24 * 16, 'an empty map costs the same')
    assert.equal(extraOf('tiles', [0, 0, -4, -4, 2147483647, 2147483647, 0]), 32 * 25 * 17)
    assert.equal(extraOf('tiles', [126, 0, 0, 0, 10, 1, 0]), 64, 'two of the cells are on the map')
  })

  test('the free graphics calls', () => {
    for (const [name, args] of [
      ['plot', [5, 5, 1]],
      ['point', [5, 5]],
      ['tile', [0, 0]],
      ['tile_set', [0, 0, 3]],
      ['flag', [3]],
      ['flag_set', [3, 1]],
      ['camera', [4, 4]],
      ['clip', [0, 0, 5, 5]],
      ['remap', [1, 2]],
      ['key', [3]],
      ['palette', [1, 2, 3, 4]],
    ]) {
      assert.equal(extraOf(name, args), 0, name)
    }
  })
})

describe('when the extra cycles are charged', () => {
  test('they are added when SYS completes: the same instruction count, more cycles', () => {
    const m = run(`${call('clear', 0)}\nHALT`)
    noFault(m)
    assert.equal(m.cpu.cycles, 3 + 768)
  })

  test('a syscall that faults costs nothing, not even its own cycle', () => {
    // STACK_UNDERFLOW: memcpy needs three arguments
    const m1 = run(`PUSH32 0x9000\nPUSH32 4096\nSYS memcpy\nHALT`)
    expectFault(m1, 'STACK_UNDERFLOW', 10)
    assert.equal(m1.cpu.cycles, 2)
    // clear with nothing on the stack
    const m2 = run('NOP\nSYS clear\nHALT')
    expectFault(m2, 'STACK_UNDERFLOW', 1)
    assert.equal(m2.cpu.cycles, 1)
  })
})

describe('the budget rule: an instruction starts only while fewer than 500,000 cycles are used', () => {
  // spin(n) costs 4n + 2 cycles (see util.js).
  const before = spinCycles(124999) // 499,998

  test('a syscall that starts on the last cycle runs, and the overrun is kept in cycles', () => {
    // 499,998 + PUSH8 = 499,999 used: clear may start, and ends at 500,768.
    const { m } = boot(`${spin(124999, 'l')}PUSH8 5\nSYS clear\nDROP\nforever:\nJMP forever`)
    assert.equal(before + 1, CYCLES_PER_TICK - 1)
    assert.equal(m.tick(0, 0).presented, false)
    noFault(m)
    assert.equal(m.cpu.cycles, CYCLES_PER_TICK + 768)
    assert.equal(m.pixel(0, 0), 5, 'the clear happened in this tick')
    // The next tick has the full budget again: the overrun is not carried.
    m.tick(0, 0)
    assert.equal(m.cpu.cycles, 2 * CYCLES_PER_TICK + 768)
    m.tick(0, 0)
    assert.equal(m.cpu.cycles, 3 * CYCLES_PER_TICK + 768)
  })

  test('a syscall due when 500,000 cycles are used waits for the next tick', () => {
    // 499,998 + PUSH8 + NOP = 500,000 used: clear does not start.
    const { m } = boot(`${spin(124999, 'l')}PUSH8 5\nNOP\nSYS clear\nDROP\n${END}`)
    m.tick(0, 0)
    noFault(m)
    assert.equal(m.cpu.cycles, CYCLES_PER_TICK)
    assert.equal(m.pixel(0, 0), 0, 'not cleared yet')
    assert.equal(m.tick(0, 0).presented, true)
    assert.equal(m.cpu.cycles, CYCLES_PER_TICK + 769 + 3)
    assert.equal(m.pixel(0, 0), 5)
  })

  /**
   * The rule written out: the cycles a machine running `costs` (the cycles of each
   * instruction of an endless loop, in order) has used after each of `ticks` ticks.
   */
  function expectedCycles(costs, ticks) {
    const out = []
    let total = 0
    let k = 0
    for (let tick = 0; tick < ticks; tick++) {
      let used = 0
      while (used < CYCLES_PER_TICK) {
        used += costs[k]
        k = (k + 1) % costs.length
      }
      total += used
      out.push(total)
    }
    return out
  }

  function cyclesPerTick(text, ticks) {
    const { m } = boot(text)
    const out = []
    for (let i = 0; i < ticks; i++) {
      m.tick(0, 0)
      noFault(m)
      out.push(m.cpu.cycles)
    }
    return out
  }

  test('a loop of costly calls: every tick stops at the first instruction that reaches the budget', () => {
    // PUSH8, SYS clear (1 + 768), DROP, JMP
    assert.deepEqual(cyclesPerTick('l:\nPUSH8 1\nSYS clear\nDROP\nJMP l', 6), expectedCycles([1, 769, 1, 1], 6))
  })

  test('a call far bigger than the budget still runs whole, once it has started', () => {
    // 3 × PUSH32, SYS memcpy of 65,536 bytes (1 + 2048), DROP, JMP
    const got = cyclesPerTick(`l:\n${call('memcpy', 0x9000, 0xa000, 65536)}\nDROP\nJMP l`, 6)
    assert.deepEqual(got, expectedCycles([1, 1, 1, 2049, 1, 1], 6))
    // by hand for the first tick: 243 turns of 2,054 end at 499,122; the 244th turn's
    // SYS starts at 499,125 and ends the tick at 501,174
    assert.equal(got[0], 501174)
  })
})
