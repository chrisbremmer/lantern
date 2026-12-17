// Black-box tests: the trace log, number formatting and the string system calls
// (docs/spec/01-machine.md §5 "Number formatting", docs/spec/05-syscalls.md "System",
// docs/spec/04-wick.md: a str is the address of a NUL-terminated ASCII string, 0 = null).
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { TRACE_LIMIT } from '../../../src/spec/isa.js'
import {
  boot,
  run,
  noFault,
  traceOf,
  evalAll,
  stackAfter,
  refFormatFix,
  EDGES,
  prng,
  INT_MIN,
  INT_MAX,
  END,
} from './util.js'

const ONE = 65536

const traceInt = (v) => `PUSH32 ${v}\nSYS trace_int\nDROP`
const traceFix = (v) => `PUSH32 ${v}\nSYS trace_fix\nDROP`
const traceStr = (addr) => `PUSH32 ${addr}\nSYS trace_str\nDROP`

/**
 * Lay NUL-terminated strings out in a data image. They start at 0x9000, clear of the
 * result cells that evalAll() writes from 0x8000 up. Returns the image and the addresses.
 */
function strings(list) {
  const BASE = 0x9000
  const bytes = []
  const addrs = []
  for (const s of list) {
    addrs.push(BASE + bytes.length)
    for (const ch of s) bytes.push(ch.charCodeAt(0))
    bytes.push(0)
  }
  const data = new Uint8Array(BASE - 0x8000 + bytes.length)
  data.set(bytes, BASE - 0x8000)
  return { data, addrs }
}

describe('trace_int', () => {
  test('decimal, with a leading minus sign for negatives', () => {
    assert.deepEqual(
      traceOf([0, 1, -1, 42, -42, 1000000, INT_MAX, INT_MIN, 65536, -65536].map(traceInt).join('\n')),
      ['0', '1', '-1', '42', '-42', '1000000', '2147483647', '-2147483648', '65536', '-65536']
    )
  })

  test('edge values and 2,000 pseudo-random values', () => {
    const rng = prng(0x7ace)
    const values = [...EDGES]
    for (let i = 0; i < 2000; i++) values.push(i % 2 ? rng.i32() : rng.varied())
    const log = traceOf(values.map(traceInt).join('\n'))
    assert.deepEqual(
      log,
      values.map((v) => BigInt(v).toString(10))
    )
  })

  test('entries are strings, and the syscall leaves 0 on the stack', () => {
    const m = run('PUSH8 7\nSYS trace_int\nHALT')
    assert.equal(typeof m.traceLog[0], 'string')
    assert.deepEqual([...m.cpu.stack.subarray(0, m.cpu.sp)], [0])
  })
})

describe('trace_fix: 4 digits, fraction floored', () => {
  test('the reference formatter matches the spec example and hand-worked cases', () => {
    assert.equal(refFormatFix(-32768, 4), '-0.5000') // "trace(-0.5) logs -0.5000"
    assert.equal(refFormatFix(205887, 4), '3.1415')
    assert.equal(refFormatFix(205887, 2), '3.14')
    assert.equal(refFormatFix(INT_MIN, 4), '-32768.0000')
  })

  test('by hand', () => {
    const cases = [
      [0, '0.0000'],
      [ONE, '1.0000'],
      [-ONE, '-1.0000'],
      [32768, '0.5000'],
      [-32768, '-0.5000'],
      [98304, '1.5000'],
      [-98304, '-1.5000'],
      [1, '0.0000'], // 1/65536 = 0.0000152…: floor, not round
      [-1, '-0.0000'], // the sign comes from the raw value, not from the digits
      [6, '0.0000'], // 6 × 10000 / 65536 = 0.92
      [7, '0.0001'], // 7 × 10000 / 65536 = 1.07
      [655, '0.0099'], // zero padded to 4 digits
      [656, '0.0100'],
      [6553, '0.0999'],
      [6554, '0.1000'],
      [65535, '0.9999'], // never rounds up into the integer part
      [-65535, '-0.9999'],
      [205887, '3.1415'], // π: fraction 9279 × 10000 / 65536 = 1415.86
      [16384, '0.2500'],
      [21845, '0.3333'],
      [43690, '0.6666'], // 2/3 floors, it does not round to 0.6667
      [1000 * ONE + 32768, '1000.5000'],
      [INT_MAX, '32767.9999'],
      [-INT_MAX, '-32767.9999'],
      [INT_MIN, '-32768.0000'],
      [INT_MIN + 1, '-32767.9999'],
    ]
    assert.deepEqual(
      traceOf(cases.map(([v]) => traceFix(v)).join('\n')),
      cases.map(([, text]) => text)
    )
  })

  test('edge values and 3,000 pseudo-random values', () => {
    const rng = prng(0xf1c5)
    const values = [...EDGES]
    for (let i = 0; i < 3000; i++) {
      values.push(i % 3 === 0 ? rng.i32() : i % 3 === 1 ? rng.varied() : rng.between(-ONE, ONE))
    }
    const log = traceOf(values.map(traceFix).join('\n'))
    const expected = values.map((v) => refFormatFix(v, 4))
    for (let i = 0; i < values.length; i++) {
      assert.equal(log[i], expected[i], `trace_fix(${values[i]})`)
    }
    assert.equal(log.length, values.length)
  })

  test('fractions across the whole range (every 11th of the 65,536) are floored to 4 digits', () => {
    const values = []
    for (let f = 0; f < ONE; f += 11) values.push(f)
    values.push(ONE - 1)
    const log = traceOf(values.map(traceFix).join('\n'))
    values.forEach((f, i) => {
      const digits = Math.floor((f * 10000) / ONE)
      assert.equal(log[i], '0.' + String(digits).padStart(4, '0'), `fraction ${f}`)
    })
  })
})

describe('strings: trace_str, len, char_at', () => {
  const ASCII = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('')
  const S = strings(['hello', '', 'a', 'Lantern!', ASCII, 'tail'])

  test('trace_str logs the NUL-terminated text', () => {
    assert.deepEqual(traceOf(S.addrs.map(traceStr).join('\n'), { data: S.data }), [
      'hello',
      '',
      'a',
      'Lantern!',
      ASCII,
      'tail',
    ])
  })

  test('trace_str from the middle of a string logs the rest of it', () => {
    assert.deepEqual(traceOf(traceStr(S.addrs[0] + 2) + '\n' + traceStr(S.addrs[3] + 7), { data: S.data }), [
      'llo',
      '!',
    ])
  })

  test('len counts bytes up to the NUL', () => {
    const got = evalAll(
      S.addrs.map((a) => `PUSH32 ${a}\nSYS len`),
      { data: S.data }
    )
    assert.deepEqual(got, [5, 0, 1, 8, 95, 4])
  })

  test('char_at reads byte i', () => {
    const hello = S.addrs[0]
    const got = evalAll(
      [0, 1, 2, 3, 4].map((i) => `PUSH32 ${hello}\nPUSH8 ${i}\nSYS char_at`),
      { data: S.data }
    )
    assert.deepEqual(got, [104, 101, 108, 108, 111])
  })

  test('char_at is not bounds-checked: it reads whatever byte is there', () => {
    const [hello, empty, a] = S.addrs
    const got = evalAll(
      [
        [hello, 5], // the terminator
        [hello, 6], // the empty string's terminator
        [hello, 7], // 'a'
        [a, -1], // one byte before 'a': the empty string's terminator
        [a, -2], // hello's terminator
        [a, -3], // 'o'
        [empty, 0],
        [S.addrs[5], 3], // 'l' of tail
        [S.addrs[5], 100], // well past the data image: zero
      ].map(([s, i]) => `PUSH32 ${s}\nPUSH32 ${i}\nSYS char_at`),
      { data: S.data }
    )
    assert.deepEqual(got, [0, 0, 97, 0, 0, 111, 0, 108, 0])
  })

  test('every printable ASCII character comes back from char_at and trace_str', () => {
    const base = S.addrs[4]
    const got = evalAll(
      Array.from({ length: 95 }, (_, i) => `PUSH32 ${base}\nPUSH8 ${i}\nSYS char_at`),
      { data: S.data }
    )
    assert.deepEqual(
      got,
      Array.from({ length: 95 }, (_, i) => 32 + i)
    )
  })

  test('a null str (0) is the empty string, even when address 0 holds text', () => {
    // put "AB" at address 0 (VRAM) first: null must not be read as a pointer
    const m = run(`
      PUSH8 65
      STG8 0x0000
      PUSH8 66
      STG8 0x0001
      PUSH8 0
      SYS len
      STG32 0x9000
      PUSH8 0
      PUSH8 0
      SYS char_at
      STG32 0x9004
      PUSH8 0
      PUSH8 1
      SYS char_at
      STG32 0x9008
      PUSH8 0
      SYS trace_str
      DROP
      ${END}`)
    noFault(m)
    assert.equal(m.ram[0], 65)
    assert.deepEqual([m.ram[0x9000], m.ram[0x9004], m.ram[0x9008]], [0, 0, 0])
    assert.deepEqual(m.traceLog, [''])
  })

  test('string addresses wrap at the top of memory', () => {
    // "AB" in the last two bytes of RAM, continued by "C" and a NUL at 0x0000
    const data = new Uint8Array(0x8000)
    data[0x7ffe] = 65
    data[0x7fff] = 66
    const body = `
      PUSH8 67
      STG8 0x0000
      ${traceStr(0xfffe)}
      ${traceStr(0xffff)}`
    assert.deepEqual(traceOf(body, { data }), ['ABC', 'BC'])
    const got = evalAll(
      [
        `PUSH32 0xFFFE\nSYS len`,
        `PUSH32 0xFFFF\nSYS len`,
        `PUSH32 0xFFFE\nPUSH8 2\nSYS char_at`,
        `PUSH32 0xFFFF\nPUSH8 1\nSYS char_at`,
        `PUSH32 0xFFFE\nPUSH8 3\nSYS char_at`,
        `PUSH32 0x8000\nPUSH8 -1\nSYS char_at`,
        `PUSH32 0x8000\nPUSH32 0x7FFF\nSYS char_at`,
      ],
      { data, before: 'PUSH8 67\nSTG8 0x0000' }
    )
    // the batch helper stores its results at 0x8000.., which char_at(0x8000, -1) and
    // (0x8000, 0x7FFF) do not touch: 0x7FFF is the last AUDIO byte (0), 0xFFFF is 'B'
    assert.deepEqual(got, [3, 2, 67, 67, 0, 0, 66])
  })

  test('string addresses are taken modulo 65,536', () => {
    const { data, addrs } = strings(['wrap'])
    assert.deepEqual(
      traceOf(traceStr(addrs[0] + 0x10000) + '\n' + traceStr(addrs[0] - 0x10000) + '\n' + traceStr(addrs[0] + 0x7fff0000), { data }),
      ['wrap', 'wrap', 'wrap']
    )
    assert.deepEqual(
      evalAll([`PUSH32 ${addrs[0] + 0x30000}\nSYS len`, `PUSH32 ${addrs[0] - 0x20000}\nPUSH8 1\nSYS char_at`], { data }),
      [4, 114]
    )
  })

  test('null is the value 0 only: 0x10000 wraps to address 0 and is read as a string there', () => {
    const body = `
      PUSH8 90
      STG8 0x0000
      ${traceStr(0x10000)}
      PUSH32 0x10000
      SYS len
      SYS trace_int
      DROP
      PUSH32 0x10000
      PUSH8 0
      SYS char_at
      SYS trace_int
      DROP`
    assert.deepEqual(traceOf(body), ['Z', '1', '90'])
  })

  test('the string calls pop their arguments and push one result', () => {
    assert.deepEqual(stackAfter(`PUSH8 9\nPUSH32 ${S.addrs[0]}\nSYS len`, { data: S.data }), [9, 5])
    assert.deepEqual(stackAfter(`PUSH8 9\nPUSH32 ${S.addrs[0]}\nPUSH8 1\nSYS char_at`, { data: S.data }), [9, 101])
    assert.deepEqual(stackAfter(`PUSH8 9\nPUSH32 ${S.addrs[0]}\nSYS trace_str`, { data: S.data }), [9, 0])
  })
})

describe('the trace log', () => {
  test('keeps trace order across kinds', () => {
    const { data, addrs } = strings(['x=', 'done'])
    assert.deepEqual(
      traceOf([traceStr(addrs[0]), traceInt(5), traceFix(98304), traceStr(addrs[1]), traceInt(1)].join('\n'), { data }),
      ['x=', '5', '1.5000', 'done', '1']
    )
  })

  test('a bool is traced with trace_int: 1 or 0', () => {
    assert.deepEqual(traceOf('PUSH8 3\nPUSH8 3\nEQ\nSYS trace_int\nDROP\nPUSH8 3\nPUSH8 4\nEQ\nSYS trace_int\nDROP'), ['1', '0'])
  })

  /** Trace the numbers 0 .. n-1 from a loop. */
  const countTo = (n) => `
      PUSH8 0
    more:
      LOAD 0
      SYS trace_int
      DROP
      PUSH8 1
      ADD
      DUP
      PUSH32 ${n}
      LT
      JNZ more
      DROP`

  test('holds exactly 10,000 entries', () => {
    assert.equal(TRACE_LIMIT, 10000)
    const log = traceOf(countTo(10000))
    assert.equal(log.length, 10000)
    assert.equal(log[0], '0')
    assert.equal(log[5000], '5000')
    assert.equal(log[9999], '9999')
  })

  test('further traces are discarded, of every kind, and the program carries on', () => {
    const { data, addrs } = strings(['late'])
    const m = run(
      `${countTo(10050)}
      ${traceStr(addrs[0])}
      ${traceFix(ONE)}
      PUSH8 123
      STG8 0x9000
      ${END}`,
      { data }
    )
    noFault(m)
    assert.equal(m.state, 'running')
    assert.equal(m.traceLog.length, 10000)
    assert.equal(m.traceLog[9999], '9999')
    assert.ok(!m.traceLog.includes('10000'))
    assert.ok(!m.traceLog.includes('late'))
    assert.equal(m.ram[0x9000], 123, 'code after the discarded traces still ran')
    m.tick(0, 0)
    assert.equal(m.traceLog.length, 10000)
  })

  test('the limit counts entries across ticks', () => {
    // 3,000 traces per frame: full in the fourth frame
    const { m } = boot(`update:\n${countTo(3000)}\n${END}`, { entries: { update: 'update' } })
    const lengths = []
    for (let i = 0; i < 5; i++) {
      m.tick(0, 0)
      lengths.push(m.traceLog.length)
    }
    assert.deepEqual(lengths, [3000, 6000, 9000, 10000, 10000])
    assert.equal(m.traceLog[9999], '999')
    noFault(m)
  })

  test('reset empties the log and the limit starts again', () => {
    const m = run(countTo(10050) + '\n' + END)
    assert.equal(m.traceLog.length, 10000)
    m.reset()
    assert.equal(m.traceLog.length, 0)
    m.tick(0, 0)
    assert.equal(m.traceLog.length, 10000)
    assert.equal(m.traceLog[0], '0')
  })

  test('onTrace is called with the text of each trace, in order', () => {
    const { data, addrs } = strings(['hi'])
    const { m } = boot([traceInt(-7), traceFix(-32768), traceStr(addrs[0]), traceStr(0)].join('\n') + '\n' + END, {
      data,
    })
    const heard = []
    m.onTrace = (text) => heard.push(text)
    m.tick(0, 0)
    noFault(m)
    assert.deepEqual(heard, ['-7', '-0.5000', 'hi', ''])
    assert.deepEqual(m.traceLog, heard)
  })

  test('tracing costs one cycle like any other system call', () => {
    const m = run('PUSH8 1\nSYS trace_int\nDROP\nPUSH32 0\nSYS trace_str\nDROP\nPUSH8 1\nSYS trace_fix\nDROP\nHALT')
    assert.equal(m.cpu.cycles, 10)
  })
})
