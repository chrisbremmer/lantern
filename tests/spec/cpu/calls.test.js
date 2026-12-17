// Black-box tests: the calling convention (docs/spec/01-machine.md §2, "Calls").
//
//   CALL addr, nargs: push (next PC, FP) on the call stack; FP = SP - nargs; PC = addr
//   ENTER n:          push n zeros
//   RET:              pop v; SP = FP; pop (PC, FP); push v
//   RET with an empty call stack ends the entry: SP = 0, back to the firmware
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { boot, run, noFault, traceOf, stackAfter, INT_MIN, END } from './util.js'

const T = 'SYS trace_int\nDROP\n'
const frames = (m) => m.callStack().map(({ pc, fp }) => ({ pc, fp }))
const stackOf = (m) => Array.from(m.cpu.stack.subarray(0, m.cpu.sp))

describe('CALL', () => {
  test('sets FP = SP - nargs and records (return PC, caller FP)', () => {
    const { m, labels } = boot(`
        PUSH8 10
        PUSH8 20
        PUSH8 30
        CALL f 2
      after:
        HALT
      f:
        HALT`)
    m.tick(0, 0)
    noFault(m)
    assert.equal(m.state, 'halted')
    assert.equal(m.cpu.fp, 1)
    assert.equal(m.cpu.sp, 3)
    assert.equal(m.cpu.callDepth, 1)
    assert.deepEqual(frames(m), [{ pc: labels.after, fp: 0 }])
    assert.deepEqual(stackOf(m), [10, 20, 30])
  })

  test('nested calls stack their frames, innermost last', () => {
    const { m, labels } = boot(`
        PUSH8 10
        PUSH8 20
        PUSH8 30
        CALL f 2
      r1:
        HALT
      f:
        ENTER 2
        PUSH8 40
        CALL g 1
      r2:
        RET
      g:
        HALT`)
    m.tick(0, 0)
    noFault(m)
    assert.equal(m.cpu.fp, 5)
    assert.equal(m.cpu.sp, 6)
    assert.equal(m.cpu.callDepth, 2)
    assert.deepEqual(frames(m), [
      { pc: labels.r1, fp: 0 },
      { pc: labels.r2, fp: 1 },
    ])
    assert.deepEqual(stackOf(m), [10, 20, 30, 0, 0, 40])
  })

  test('with no arguments the callee frame starts at the top of the stack', () => {
    assert.deepEqual(
      stackAfter(`
        PUSH8 1
        PUSH8 2
        CALL f 0
        JMP done
      f:
        ENTER 1
        PUSH8 9
        STORE 0
        LOAD 0
        RET
      done:`),
      [1, 2, 9]
    )
  })

  test('arguments are locals 0..nargs-1, left to right', () => {
    assert.deepEqual(
      traceOf(`
        PUSH8 1
        PUSH8 2
        PUSH8 3
        CALL f 3
        ${T}
        JMP done
      f:
        LOAD 0
        PUSH8 100
        MUL
        LOAD 1
        PUSH8 10
        MUL
        ADD
        LOAD 2
        ADD
        RET
      done:`),
      ['123']
    )
  })

  test('ENTER locals follow the arguments and start at zero', () => {
    assert.deepEqual(
      traceOf(`
        PUSH32 0x77777777
        PUSH32 0x77777777
        PUSH32 0x77777777
        PUSH32 0x77777777
        DROP
        DROP
        DROP
        DROP
        PUSH8 5
        PUSH8 6
        CALL f 2
        ${T}
        JMP done
      f:
        ENTER 3
        LOAD 2
        ${T}
        LOAD 3
        ${T}
        LOAD 4
        ${T}
        PUSH8 9
        STORE 4
        LOAD 0
        LOAD 1
        ADD
        LOAD 4
        ADD
        RET
      done:`),
      ['0', '0', '0', '20']
    )
  })

  test('a callee may overwrite its arguments; they are just locals', () => {
    assert.deepEqual(
      traceOf(`
        PUSH8 5
        CALL f 1
        ${T}
        JMP done
      f:
        LOAD 0
        PUSH8 1
        ADD
        STORE 0
        LOAD 0
        LOAD 0
        MUL
        RET
      done:`),
      ['36']
    )
  })
})

describe('RET', () => {
  test('replaces the whole callee frame (arguments, locals, temporaries) with one value', () => {
    const m = run(`
        PUSH8 100
        PUSH8 1
        PUSH8 2
        CALL f 2
        HALT
      f:
        ENTER 3
        PUSH8 9
        PUSH8 9
        LOAD 0
        LOAD 1
        ADD
        RET`)
    noFault(m)
    assert.deepEqual(stackOf(m), [100, 3])
    assert.equal(m.cpu.fp, 0)
    assert.equal(m.cpu.callDepth, 0)
    assert.deepEqual(frames(m), [])
  })

  test('restores the caller FP, so the caller still sees its own locals', () => {
    assert.deepEqual(
      traceOf(`
        PUSH8 7
        CALL outer 1
        ${T}
        JMP done
      outer:
        ENTER 1
        PUSH8 50
        STORE 1
        LOAD 0
        CALL inner 1
        LOAD 1
        ADD
        LOAD 0
        ADD
        RET
      inner:
        ENTER 4
        PUSH8 -1
        STORE 1
        PUSH8 -1
        STORE 4
        LOAD 0
        PUSH8 2
        MUL
        RET
      done:`),
      ['71']
    )
  })

  test('continues at the instruction after the CALL', () => {
    assert.deepEqual(
      traceOf(`
        CALL f 0
        ${T}
        CALL f 0
        ${T}
        PUSH8 3
        ${T}
        JMP done
      f:
        PUSH8 1
        ${T}
        PUSH8 2
        RET
      done:`),
      ['1', '2', '1', '2', '3']
    )
  })

  test('returns any 32-bit value unchanged', () => {
    for (const v of [INT_MIN, -1, 0, 1, 0x7fffffff, 0x12345678]) {
      assert.deepEqual(stackAfter(`CALL f 0\nJMP done\nf:\nPUSH32 ${v}\nRET\ndone:`), [v])
    }
  })

  test('with an empty call stack it ends the entry: SP = 0 and nothing is returned', () => {
    const { m } = boot('PUSH8 1\nPUSH8 2\nPUSH8 3\nPUSH8 4\nPUSH8 99\nRET')
    const r = m.tick(0, 0)
    noFault(m)
    assert.equal(r.presented, true)
    assert.equal(m.state, 'running')
    assert.equal(m.cpu.sp, 0)
    assert.equal(m.cpu.fp, 0)
    assert.equal(m.cpu.callDepth, 0)
    assert.equal(m.cpu.cycles, 6)
  })

  test('the next entry starts with an empty stack whatever the last one left', () => {
    const m = run(
      `
      update:
        PUSH8 11
        PUSH8 22
        PUSH8 33
        RET
      draw:
        PUSH8 7
        LOAD 0
        ${T}
        ${END}`,
      { entries: { update: 'update', draw: 'draw' }, ticks: 2 }
    )
    noFault(m)
    // LOAD 0 reads the 7 that draw itself just pushed: its stack began empty, FP = 0
    assert.deepEqual(m.traceLog, ['7', '7'])
    assert.equal(m.cpu.sp, 0)
  })

  test('a RET inside a function is not the end of the entry', () => {
    const m = run(`
        CALL f 0
        DROP
        PUSH8 5
        ${T}
        ${END}
      f:
        PUSH8 0
        RET`)
    noFault(m)
    assert.deepEqual(m.traceLog, ['5'])
  })
})

describe('nesting and recursion', () => {
  test('three levels with different argument counts', () => {
    // a(x) = b(x, x+1) + 1 ; b(p, q) = c(p, q, 3) * 2 ; c(i, j, k) = i*j - k
    assert.deepEqual(
      traceOf(`
        PUSH8 6
        CALL a 1
        ${T}
        JMP done
      a:
        LOAD 0
        LOAD 0
        PUSH8 1
        ADD
        CALL b 2
        PUSH8 1
        ADD
        RET
      b:
        LOAD 0
        LOAD 1
        PUSH8 3
        CALL c 3
        PUSH8 2
        MUL
        RET
      c:
        LOAD 0
        LOAD 1
        MUL
        LOAD 2
        SUB
        RET
      done:`),
      [String((6 * 7 - 3) * 2 + 1)]
    )
  })

  const SUM = `
      sum:
        LOAD 0
        JNZ more
        PUSH8 0
        RET
      more:
        LOAD 0
        LOAD 0
        PUSH8 1
        SUB
      again:
        CALL sum 1
      back:
        ADD
        RET`

  test('256 nested calls are allowed', () => {
    // sum(255) → sum(254) → … → sum(0): 256 frames on the call stack at the deepest point
    assert.deepEqual(traceOf(`PUSH16 255\nCALL sum 1\n${T}JMP done\n${SUM}\ndone:`), ['32640'])
  })

  test('at the deepest point callDepth is 256 and every frame is on the call stack', () => {
    const { m, labels } = boot(`
        PUSH16 255
        CALL sum 1
      first:
        HALT
      sum:
        LOAD 0
        JNZ more
        HALT
      more:
        LOAD 0
        LOAD 0
        PUSH8 1
        SUB
        CALL sum 1
      back:
        ADD
        RET`)
    m.tick(0, 0)
    noFault(m)
    assert.equal(m.state, 'halted')
    assert.equal(m.cpu.callDepth, 256)
    const stack = frames(m)
    assert.equal(stack.length, 256)
    // the entry called sum(255) with FP 0; each sum(n) has its argument at FP and calls
    // sum(n-1) with two more cells in between, so the saved FPs go 0, 0, 2, 4, …
    assert.deepEqual(stack[0], { pc: labels.first, fp: 0 })
    for (let i = 1; i < 256; i++) {
      assert.deepEqual(stack[i], { pc: labels.back, fp: 2 * (i - 1) }, `frame ${i}`)
    }
    assert.equal(m.cpu.fp, 510)
    assert.equal(m.cpu.sp, 511)
    assert.equal(m.cpu.stack[510], 0)
    assert.equal(m.cpu.stack[0], 255)
  })

  test('each recursive frame has its own locals', () => {
    // tri(n): keep n in a fresh local, recurse, then add the saved copy
    assert.deepEqual(
      traceOf(`
        PUSH8 100
        CALL tri 1
        ${T}
        JMP done
      tri:
        ENTER 1
        LOAD 0
        STORE 1
        LOAD 0
        JNZ go
        PUSH8 0
        RET
      go:
        LOAD 0
        PUSH8 1
        SUB
        CALL tri 1
        LOAD 1
        ADD
        RET
      done:`),
      ['5050']
    )
  })

  test('mutual recursion', () => {
    const program = (n) => `
        PUSH16 ${n}
        CALL even 1
        ${T}
        JMP done
      even:
        LOAD 0
        JNZ e1
        PUSH8 1
        RET
      e1:
        LOAD 0
        PUSH8 1
        SUB
        CALL odd 1
        RET
      odd:
        LOAD 0
        JNZ o1
        PUSH8 0
        RET
      o1:
        LOAD 0
        PUSH8 1
        SUB
        CALL even 1
        RET
      done:`
    assert.deepEqual(traceOf(program(200)), ['1'])
    assert.deepEqual(traceOf(program(201)), ['0'])
    assert.deepEqual(traceOf(program(0)), ['1'])
    assert.deepEqual(traceOf(program(255)), ['0'])
  })

  test('doubly recursive fib(18) = 2584 leaves a clean stack', () => {
    const m = run(`
        PUSH8 111
        PUSH8 18
        CALL fib 1
        HALT
      fib:
        LOAD 0
        PUSH8 2
        LT
        JZ rec
        LOAD 0
        RET
      rec:
        LOAD 0
        PUSH8 1
        SUB
        CALL fib 1
        LOAD 0
        PUSH8 2
        SUB
        CALL fib 1
        ADD
        RET`)
    noFault(m)
    assert.equal(m.state, 'halted')
    assert.deepEqual(stackOf(m), [111, 2584])
    assert.equal(m.cpu.callDepth, 0)
    // fib(n) makes c(n) = 1 + c(n-1) + c(n-2) calls with c(0) = c(1) = 1; a leaf call
    // executes 6 instructions (LOAD PUSH8 LT JZ LOAD RET), an inner one 14, plus the
    // CALL that started it is counted in its parent, and 3 + 1 instructions at top level
    const leaf = [1, 1]
    const inner = [0, 0]
    for (let n = 2; n <= 18; n++) {
      leaf.push(leaf[n - 1] + leaf[n - 2])
      inner.push(1 + inner[n - 1] + inner[n - 2])
    }
    assert.equal(m.cpu.cycles, 3 + leaf[18] * 6 + inner[18] * 14 + 1)
  })

  test('a call made from a function leaves the outer frames untouched', () => {
    const m = run(`
        PUSH8 1
        PUSH8 2
        CALL f 1
        HALT
      f:
        ENTER 2
        PUSH8 30
        STORE 1
        PUSH8 40
        STORE 2
        PUSH8 5
        PUSH8 6
        CALL g 2
        LOAD 1
        ADD
        LOAD 2
        ADD
        RET
      g:
        ENTER 2
        PUSH8 -9
        STORE 2
        PUSH8 -9
        STORE 3
        LOAD 0
        LOAD 1
        ADD
        RET`)
    noFault(m)
    assert.deepEqual(stackOf(m), [1, 11 + 30 + 40])
  })
})
