// Black-box tests: the memory system calls (docs/spec/05-syscalls.md "Memory").
//
//   peek / poke / peek32 / poke32: addresses wrap to 16 bits
//   memcpy(dst, src, n): overlap-safe (as if via a temporary buffer); n <= 0 does
//                        nothing; n is capped at 65,536
//   memset(dst, v, n):   low byte of v; same limits
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { REG } from '../../../src/spec/memory.js'
import { boot, run, noFault, evalAll, stackAfter, rd32, prng, INT_MIN, INT_MAX } from './util.js'

/** Sound-chip registers are rewritten by the APU every tick; leave them out of comparisons. */
const isSoundReg = (a) => a >= REG.APU_STATUS && a < REG.SAVE

function randomBytes(n, seed) {
  const rng = prng(seed)
  const out = new Uint8Array(n)
  for (let i = 0; i < n; i++) out[i] = rng.below(256)
  return out
}

/** memcpy as the spec words it: through a temporary buffer, addresses modulo 65,536. */
function modelMemcpy(ram, dst, src, n) {
  if (n <= 0) return
  n = Math.min(n, 65536)
  const temp = new Uint8Array(n)
  for (let i = 0; i < n; i++) temp[i] = ram[(src + i) & 0xffff]
  for (let i = 0; i < n; i++) ram[(dst + i) & 0xffff] = temp[i]
}

function modelMemset(ram, dst, v, n) {
  if (n <= 0) return
  n = Math.min(n, 65536)
  for (let i = 0; i < n; i++) ram[(dst + i) & 0xffff] = v & 0xff
}

function assertSameRam(actual, expected, skip = () => false) {
  const bad = []
  for (let a = 0; a < 65536 && bad.length < 10; a++) {
    if (skip(a)) continue
    if (actual[a] !== expected[a]) {
      bad.push(`  0x${a.toString(16).padStart(4, '0')}: expected ${expected[a]}, found ${actual[a]}`)
    }
  }
  if (bad.length) assert.fail(`RAM differs from the model:\n${bad.join('\n')}`)
}

const call = (name, ...args) => args.map((a) => `PUSH32 ${a}`).join('\n') + `\nSYS ${name}`

describe('peek and poke', () => {
  const data = Uint8Array.from([0x00, 0x7f, 0x80, 0xff, 0x12])

  test('peek returns the byte, 0..255', () => {
    assert.deepEqual(
      evalAll(
        [0x9000, 0x9001, 0x9002, 0x9003, 0x9004, 0x9005].map((a) => call('peek', a)),
        { data: pad(0x1000, data) }
      ),
      [0x00, 0x7f, 0x80, 0xff, 0x12, 0x00]
    )
  })

  test('peek addresses wrap to 16 bits', () => {
    const image = new Uint8Array(0x8000)
    image[0x1000] = 0xab // 0x9000
    image[0x7fff] = 0xcd // 0xFFFF
    const got = evalAll(
      [0x19000, -0x7000, 0x7fff9000, INT_MIN + 0x9000, -1, 0xffff, 0x1ffff, 0x10000, INT_MIN, INT_MAX].map((a) =>
        call('peek', a)
      ),
      { data: image, before: 'PUSH8 0x5E\nSTG8 0x0000' }
    )
    //               0x9000 ×4            0xFFFF ×3          0x0000 ×2    0xFFFF
    assert.deepEqual(got, [0xab, 0xab, 0xab, 0xab, 0xcd, 0xcd, 0xcd, 0x5e, 0x5e, 0xcd])
  })

  test('poke stores the low byte of v and nothing else', () => {
    const m = run(
      [call('poke', 0x9001, 0x1234), 'DROP', call('poke', 0x9003, -1), 'DROP', call('poke', 0x9005, 256), 'DROP', 'HALT'].join('\n'),
      { data: new Uint8Array(0x1010).fill(0x55) }
    )
    noFault(m)
    assert.deepEqual([...m.ram.subarray(0x9000, 0x9007)], [0x55, 0x34, 0x55, 0xff, 0x55, 0x00, 0x55])
  })

  test('poke addresses wrap to 16 bits', () => {
    const m = run(
      [
        call('poke', 0x19000, 1),
        'DROP',
        call('poke', -1, 2),
        'DROP',
        call('poke', 0x10000, 3),
        'DROP',
        call('poke', INT_MIN + 0x9001, 4),
        'DROP',
        call('poke', -0x6ffe, 5),
        'DROP',
        'HALT',
      ].join('\n')
    )
    noFault(m)
    assert.equal(m.ram[0x9000], 1)
    assert.equal(m.ram[0xffff], 2)
    assert.equal(m.ram[0x0000], 3)
    assert.equal(m.ram[0x9001], 4)
    assert.equal(m.ram[0x9002], 5)
  })

  test('poke returns 0; peek and poke consume their arguments', () => {
    assert.deepEqual(stackAfter(`PUSH8 9\n${call('poke', 0x9000, 77)}`), [9, 0])
    assert.deepEqual(stackAfter(`PUSH8 9\n${call('poke', 0x9000, 77)}\nDROP\n${call('peek', 0x9000)}`), [9, 77])
  })

  test('peek and poke see the same memory as the load and store instructions', () => {
    const m = run(`
      PUSH8 0x4D
      STG8 0x9000
      ${call('peek', 0x9000)}
      ${call('poke', 0x9001, 0x4E)}
      DROP
      LDG8 0x9001
      PUSH32 0x9001
      LD8
      HALT`)
    noFault(m)
    assert.deepEqual([...m.cpu.stack.subarray(0, m.cpu.sp)], [0x4d, 0x4e, 0x4e])
  })
})

/** A data image of `offset` zero bytes followed by `bytes`. */
function pad(offset, bytes) {
  const out = new Uint8Array(offset + bytes.length)
  out.set(bytes, offset)
  return out
}

describe('peek32 and poke32', () => {
  test('little-endian, signed', () => {
    const m = run(
      [
        call('poke32', 0x9000, 0x12345678),
        'DROP',
        call('poke32', 0x9004, -2),
        'DROP',
        call('poke32', 0x9008, INT_MIN),
        'DROP',
        call('peek32', 0x9000),
        call('peek32', 0x9004),
        call('peek32', 0x9008),
        call('peek32', 0x9002),
        'HALT',
      ].join('\n')
    )
    noFault(m)
    assert.deepEqual([...m.ram.subarray(0x9000, 0x900c)], [0x78, 0x56, 0x34, 0x12, 0xfe, 0xff, 0xff, 0xff, 0, 0, 0, 0x80])
    // peek32(0x9002) reads 34 12 FE FF
    assert.deepEqual([...m.cpu.stack.subarray(0, m.cpu.sp)], [0x12345678, -2, INT_MIN, (0xfffe1234 | 0)])
  })

  for (const top of [0xfffd, 0xfffe, 0xffff]) {
    test(`poke32 and peek32 at 0x${top.toString(16)} wrap around to 0x0000`, () => {
      const m = run([call('poke32', top, 0x0a0b0c0d), 'DROP', call('peek32', top), call('peek32', top + 0x10000), call('peek32', top - 0x10000), 'HALT'].join('\n'))
      noFault(m)
      const bytes = [0x0d, 0x0c, 0x0b, 0x0a]
      bytes.forEach((b, i) => assert.equal(m.ram[(top + i) & 0xffff], b, `byte ${i}`))
      assert.equal(m.ram[0xfffc], 0)
      assert.equal(m.ram[(top + 4) & 0xffff], 0)
      assert.deepEqual([...m.cpu.stack.subarray(0, m.cpu.sp)], [0x0a0b0c0d, 0x0a0b0c0d, 0x0a0b0c0d])
    })
  }

  test('peek32 that starts below the wrap reads bytes from both ends of memory', () => {
    const image = new Uint8Array(0x8000)
    image.set([0x11, 0x22, 0x33], 0x7ffd) // 0xFFFD..0xFFFF
    const got = evalAll([call('peek32', 0xfffd), call('peek32', 0xfffe), call('peek32', 0xffff), call('peek32', -3)], {
      data: image,
      before: 'PUSH32 0x77665544\nSTG32 0x0000',
    })
    assert.deepEqual(got, [0x44332211, 0x55443322, 0x66554433, 0x44332211])
  })

  test('addresses wrap to 16 bits', () => {
    const m = run(
      [call('poke32', 0x29000, 111111), 'DROP', call('poke32', -0x6ffc, 222222), 'DROP', call('peek32', 0x9000), call('peek32', 0x7fff9004), 'HALT'].join('\n')
    )
    noFault(m)
    assert.deepEqual([...m.cpu.stack.subarray(0, m.cpu.sp)], [111111, 222222])
  })

  test('poke32 returns 0 and agrees with LDG32 / STG32', () => {
    const m = run(`
      PUSH8 9
      ${call('poke32', 0x9000, -123456)}
      LDG32 0x9000
      PUSH32 987654321
      STG32 0x9010
      ${call('peek32', 0x9010)}
      HALT`)
    noFault(m)
    assert.deepEqual([...m.cpu.stack.subarray(0, m.cpu.sp)], [9, 0, -123456, 987654321])
  })

  test('2,000 pseudo-random pokes and peeks agree with a model of memory', () => {
    const rng = prng(0x9e3c)
    const model = new Uint8Array(65536)
    const lines = []
    const reads = []
    const somewhere = () => (rng.below(6) === 0 ? 0xfff8 + rng.below(8) : 0xa000 + rng.below(0x200))
    for (let i = 0; i < 2000; i++) {
      const addr = somewhere()
      const alias = addr + rng.pick([0, 0x10000, -0x10000, 0x7ffe0000, -0x80000000])
      const v = rng.i32()
      const kind = rng.below(4)
      if (kind === 0) {
        lines.push(call('poke', alias, v), 'DROP')
        model[addr] = v & 0xff
      } else if (kind === 1) {
        lines.push(call('poke32', alias, v), 'DROP')
        for (let k = 0; k < 4; k++) model[(addr + k) & 0xffff] = (v >>> (8 * k)) & 0xff
      } else {
        const wide = kind === 3
        reads.push(wide ? rd32(model, addr) : model[addr])
        lines.push(call(wide ? 'peek32' : 'peek', alias), `STG32 ${0x8000 + 4 * (reads.length - 1)}`)
      }
    }
    const m = run(lines.join('\n') + '\nHALT')
    noFault(m)
    assert.equal(m.state, 'halted')
    reads.forEach((expected, i) => assert.equal(rd32(m.ram, 0x8000 + 4 * i), expected, `read ${i}`))
    for (let a = 0xa000; a < 0xa204; a++) assert.equal(m.ram[a], model[a])
    for (let a = 0xfff8; a < 0x10004; a++) assert.equal(m.ram[a & 0xffff], model[a & 0xffff])
  })
})

describe('memcpy', () => {
  const DIGITS = Uint8Array.from('0123456789ABCDEF', (c) => c.charCodeAt(0))
  const text = (m, addr, n) => String.fromCharCode(...m.ram.subarray(addr, addr + n))
  const withDigits = (body) => {
    const m = run(body + '\nHALT', { data: pad(0x1000, DIGITS) })
    noFault(m)
    assert.equal(m.state, 'halted')
    return m
  }

  test('copies n bytes and leaves the source and the surroundings alone', () => {
    const m = withDigits(call('memcpy', 0x9101, 0x9004, 5))
    assert.equal(text(m, 0x9000, 16), '0123456789ABCDEF')
    assert.deepEqual([...m.ram.subarray(0x9100, 0x9107)], [0, 0x34, 0x35, 0x36, 0x37, 0x38, 0])
  })

  test('overlapping, destination above source', () => {
    // a naive forward byte loop would smear "01" over everything
    const m = withDigits(call('memcpy', 0x9002, 0x9000, 8))
    assert.equal(text(m, 0x9000, 16), '0101234567ABCDEF')
  })

  test('overlapping, destination below source', () => {
    // a naive backward byte loop would smear the tail instead
    const m = withDigits(call('memcpy', 0x9000, 0x9002, 8))
    assert.equal(text(m, 0x9000, 16), '2345678989ABCDEF')
  })

  test('overlapping by a single byte, both ways', () => {
    assert.equal(text(withDigits(call('memcpy', 0x9001, 0x9000, 15)), 0x9000, 16), '00123456789ABCDE')
    assert.equal(text(withDigits(call('memcpy', 0x9000, 0x9001, 15)), 0x9000, 16), '123456789ABCDEFF')
  })

  test('source and destination the same', () => {
    assert.equal(text(withDigits(call('memcpy', 0x9000, 0x9000, 16)), 0x9000, 16), '0123456789ABCDEF')
  })

  test('n <= 0 does nothing', () => {
    for (const n of [0, -1, -16, INT_MIN]) {
      const m = withDigits(call('memcpy', 0x9100, 0x9000, n))
      assert.ok(m.ram.subarray(0x9100, 0x9200).every((b) => b === 0), `n = ${n}`)
      assert.equal(text(m, 0x9000, 16), '0123456789ABCDEF')
    }
  })

  test('n = 1 copies one byte', () => {
    const m = withDigits(call('memcpy', 0x9100, 0x900a, 1))
    assert.deepEqual([...m.ram.subarray(0x90ff, 0x9102)], [0, 0x41, 0])
  })

  test('returns 0 and consumes its three arguments', () => {
    assert.deepEqual(stackAfter(`PUSH8 9\n${call('memcpy', 0x9100, 0x9000, 4)}`), [9, 0])
  })

  test('the destination wraps past 0xFFFF', () => {
    const m = withDigits(call('memcpy', 0xfffa, 0x9000, 10))
    assert.equal(text(m, 0xfffa, 6), '012345')
    assert.equal(text(m, 0x0000, 4), '6789')
    assert.equal(m.ram[0x0004], 0)
    assert.equal(m.ram[0xfff9], 0)
  })

  test('the source wraps past 0xFFFF', () => {
    const image = new Uint8Array(0x8000)
    image.set([1, 2, 3], 0x7ffd)
    const m = run(`PUSH32 0x07060504\nSTG32 0x0000\n${call('memcpy', 0x9000, 0xfffd, 7)}\nHALT`, { data: image })
    noFault(m)
    assert.deepEqual([...m.ram.subarray(0x9000, 0x9008)], [1, 2, 3, 4, 5, 6, 7, 0])
  })

  test('addresses are taken modulo 65,536', () => {
    const m = withDigits(call('memcpy', 0x9100 + 0x30000, 0x9000 - 0x10000, 16))
    assert.equal(text(m, 0x9100, 16), '0123456789ABCDEF')
  })

  test('an overlapping copy across the wrap is still correct', () => {
    // bytes at FFFC..FFFF and 0000..0003 shift up by 2, wrapping
    const image = new Uint8Array(0x8000)
    image.set([10, 11, 12, 13], 0x7ffc)
    const m = run(`PUSH32 0x11100F0E\nSTG32 0x0000\n${call('memcpy', 0xfffe, 0xfffc, 8)}\nHALT`, { data: image })
    noFault(m)
    assert.deepEqual([m.ram[0xfffc], m.ram[0xfffd], m.ram[0xfffe], m.ram[0xffff]], [10, 11, 10, 11])
    assert.deepEqual([...m.ram.subarray(0, 6)], [12, 13, 14, 15, 16, 17])
    assert.equal(m.ram[6], 0)
  })

  test('copies between regions: sprite sheet to screen', () => {
    const sprites = randomBytes(8192, 77)
    const m = run(`${call('memcpy', 0x0000, 0x3000, 0x2000)}\nHALT`, { sprites })
    noFault(m)
    assert.deepEqual(m.ram.slice(0, 0x2000), sprites)
    assert.deepEqual(m.ram.slice(0x3000, 0x5000), sprites)
    assert.ok(m.ram.subarray(0x2000, 0x3000).every((b) => b === 0))
  })

  /** A machine whose RAM is mostly noise, and a copy of that RAM for the model. */
  function noisy(body) {
    const { m } = boot(body + '\nHALT', {
      data: randomBytes(0x8000, 11),
      sprites: randomBytes(0x2000, 12),
      map: randomBytes(0x2000, 13),
    })
    return { m, model: Uint8Array.from(m.ram) }
  }

  test('300 pseudo-random copies, half of them overlapping, agree with the model', () => {
    const rng = prng(0x3e3c)
    const ops = []
    for (let i = 0; i < 300; i++) {
      const n = rng.pick([0, 1, 2, 3, 7, 16, 33, 100, 257, 1000]) + rng.below(4)
      const src = 0x8800 + rng.below(0x6800)
      const overlap = i % 2 === 0
      let dst = overlap ? src + rng.between(-n, n) : 0x8800 + rng.below(0x6800)
      if (i % 10 === 9) dst = 0xfff0 + rng.below(32) // spill over the top into VRAM
      ops.push([dst + rng.pick([0, 0x10000, -0x10000]), src, n])
    }
    const { m, model } = noisy(ops.map((op) => call('memcpy', ...op) + '\nDROP').join('\n'))
    m.tick(0, 0)
    noFault(m)
    assert.equal(m.state, 'halted')
    for (const [dst, src, n] of ops) modelMemcpy(model, dst, src, n)
    assertSameRam(m.ram, model, isSoundReg)
  })

  test('n = 65,536 with dst = src + 1 rotates the whole of memory by one byte', () => {
    const { m, model } = noisy(call('memcpy', 0x0001, 0x0000, 65536))
    m.tick(0, 0)
    noFault(m)
    assert.equal(m.state, 'halted')
    const expected = new Uint8Array(65536)
    for (let a = 0; a < 65536; a++) expected[(a + 1) & 0xffff] = model[a]
    assertSameRam(m.ram, expected, isSoundReg)
    // 01-machine.md §2: memcpy costs ⌊n / 32⌋ extra cycles: 3 PUSH32 + SYS + HALT + 2048
    assert.equal(m.cpu.cycles, 5 + 2048, 'one cycle for SYS and ⌊65,536 / 32⌋ extra')
  })

  test('n is capped at 65,536: a larger n behaves exactly like 65,536', () => {
    for (const n of [65537, 100000, INT_MAX]) {
      const { m, model } = noisy(call('memcpy', 0x8000, 0x0123, n))
      m.tick(0, 0)
      noFault(m)
      modelMemcpy(model, 0x8000, 0x0123, 65536)
      assertSameRam(m.ram, model, isSoundReg)
    }
  })
})

describe('memset', () => {
  const filled = (body) => {
    const m = run(body + '\nHALT', { data: new Uint8Array(0x2000).fill(0x11) })
    noFault(m)
    assert.equal(m.state, 'halted')
    return m
  }

  test('fills n bytes with the low byte of v', () => {
    const m = filled(call('memset', 0x9001, 0x2a, 4))
    assert.deepEqual([...m.ram.subarray(0x9000, 0x9006)], [0x11, 0x2a, 0x2a, 0x2a, 0x2a, 0x11])
    assert.deepEqual([...filled(call('memset', 0x9000, 0x1ff, 2)).ram.subarray(0x9000, 0x9003)], [0xff, 0xff, 0x11])
    assert.deepEqual([...filled(call('memset', 0x9000, -256, 2)).ram.subarray(0x9000, 0x9003)], [0, 0, 0x11])
    assert.deepEqual([...filled(call('memset', 0x9000, INT_MIN + 7, 1)).ram.subarray(0x9000, 0x9002)], [7, 0x11])
  })

  test('n <= 0 does nothing', () => {
    for (const n of [0, -1, INT_MIN]) {
      const m = filled(call('memset', 0x9000, 0x77, n))
      assert.ok(m.ram.subarray(0x8000, 0xa000).every((b) => b === 0x11), `n = ${n}`)
    }
  })

  test('returns 0 and consumes its three arguments', () => {
    assert.deepEqual(stackAfter(`PUSH8 9\n${call('memset', 0x9000, 5, 4)}`), [9, 0])
  })

  test('wraps past 0xFFFF and takes addresses modulo 65,536', () => {
    const m = filled(call('memset', 0xfff0, 0xab, 32))
    assert.ok(m.ram.subarray(0xfff0).every((b) => b === 0xab))
    assert.ok(m.ram.subarray(0, 16).every((b) => b === 0xab))
    assert.equal(m.ram[16], 0)
    assert.equal(m.ram[0xffef], 0)
    const w = filled(call('memset', 0x9000 + 0x50000, 0xcd, 3) + '\nDROP\n' + call('memset', 0x9010 - 0x10000, 0xef, 3))
    assert.deepEqual([...w.ram.subarray(0x9000, 0x9004)], [0xcd, 0xcd, 0xcd, 0x11])
    assert.deepEqual([...w.ram.subarray(0x9010, 0x9014)], [0xef, 0xef, 0xef, 0x11])
  })

  test('can clear the screen: 12,288 bytes from 0x0000', () => {
    const m = run(`${call('memset', 0, 0x33, 0x3000)}\nHALT`)
    noFault(m)
    assert.ok(m.ram.subarray(0, 0x3000).every((b) => b === 0x33))
    assert.equal(m.ram[0x3000], 0)
    assert.equal(m.pixel(0, 0), 3)
    assert.equal(m.pixel(191, 127), 3)
    assert.equal(m.cpu.cycles, 5 + 0x3000 / 32, '⌊12,288 / 32⌋ = 384 extra cycles, the cost of clear() less one half')
  })

  test('n = 65,536 fills all of memory, and a larger n does the same', () => {
    for (const n of [65536, 65537, 1 << 20, INT_MAX]) {
      const m = run(`${call('memset', 0x1234, 0x5a, n)}\nHALT`)
      noFault(m)
      assert.equal(m.state, 'halted')
      for (let a = 0; a < 65536; a++) {
        if (!isSoundReg(a) && m.ram[a] !== 0x5a) assert.fail(`n = ${n}: byte 0x${a.toString(16)} is ${m.ram[a]}`)
      }
    }
  })

  test('200 pseudo-random fills and copies interleaved agree with the model', () => {
    const rng = prng(0x5e7)
    const ops = []
    for (let i = 0; i < 200; i++) {
      const n = rng.pick([0, 1, 5, 64, 300, 2000]) + rng.below(3)
      const a = 0x8000 + rng.below(0x7800)
      const b = i % 7 === 0 ? 0xffe0 + rng.below(64) : 0x8000 + rng.below(0x7800) // some spill into VRAM
      ops.push(i % 3 === 0 ? ['memcpy', b, a, n] : ['memset', b, rng.i32(), n])
    }
    const { m } = boot(ops.map((op) => call(...op) + '\nDROP').join('\n') + '\nHALT', {
      data: randomBytes(0x8000, 21),
    })
    const model = Uint8Array.from(m.ram)
    for (const [name, x, y, n] of ops) (name === 'memcpy' ? modelMemcpy : modelMemset)(model, x, y, n)
    m.tick(0, 0)
    noFault(m)
    assert.equal(m.state, 'halted')
    assertSameRam(m.ram, model, isSoundReg)
  })
})
