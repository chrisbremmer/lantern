// Wick code generator: checked syntax tree → Lantern bytecode
// (docs/spec/01-machine.md §2, docs/spec/04-wick.md §7).
//
// Deliberately simple: a one-pass tree walk for a stack machine. Every expression
// leaves exactly one cell; operands are evaluated left to right; the address of an
// assignment target is computed before the value and only once.

import { OPCODES, OPERAND_SIZE, NO_ENTRY } from '../spec/isa.js'
import { MEM } from '../spec/memory.js'
import { typeName } from './types.js'

const OPCODE_BY_NAME = new Map(OPCODES.map((o) => [o.name, o]))
const MAX_CODE = 0x10000

/** Bytecode buffer with labels, call fix-ups and the line table. */
class Emitter {
  constructor() {
    /** @type {number[]} */
    this.bytes = []
    this.labels = []
    this.calls = []
    /** [pc, line, col] per statement start, ascending pc */
    this.lines = []
  }

  get pc() {
    return this.bytes.length
  }

  op(name, ...operands) {
    const def = OPCODE_BY_NAME.get(name)
    this.bytes.push(def.op)
    for (let i = 0; i < def.operands.length; i++) {
      const size = OPERAND_SIZE[def.operands[i]]
      const v = operands[i]
      for (let b = 0; b < size; b++) this.bytes.push((v >> (8 * b)) & 0xff)
    }
  }

  /** Push a 32-bit constant with the shortest instruction that holds it. */
  push(value) {
    const v = value | 0
    if (v >= -128 && v <= 127) this.op('PUSH8', v)
    else if (v >= -32768 && v <= 32767) this.op('PUSH16', v)
    else this.op('PUSH32', v)
  }

  label() {
    const label = { addr: -1, uses: [] }
    this.labels.push(label)
    return label
  }

  place(label) {
    label.addr = this.pc
  }

  /** Emit JMP, JZ or JNZ to a label that may not be placed yet. */
  jump(name, label) {
    this.op(name, 0)
    label.uses.push(this.pc - 2)
  }

  call(fn, nargs) {
    this.op('CALL', 0, nargs)
    this.calls.push({ at: this.pc - 3, fn })
  }

  /**
   * Record that the statement at line:col starts at the current pc.
   *
   * 07-interfaces.md §5: "lines: [[pc, line, col], …], // one per statement start,
   * ascending pc". Every compiled statement gets its own entry, so a statement that
   * needs no instruction of its own (a `loop` header, a bare block, an `if` whose
   * condition is a constant) shares its pc with the statement that follows it: the
   * pcs ascend but are not all different. For a pc lookup the last entry at or
   * before the pc is the innermost statement.
   */
  mark(line, col) {
    const last = this.lines[this.lines.length - 1]
    if (last && last[0] === this.pc && last[1] === line && last[2] === col) return
    this.lines.push([this.pc, line, col])
  }

  patch16(at, value) {
    this.bytes[at] = value & 0xff
    this.bytes[at + 1] = (value >> 8) & 0xff
  }

  finish() {
    for (const label of this.labels) {
      for (const at of label.uses) this.patch16(at, label.addr)
    }
    for (const { at, fn } of this.calls) this.patch16(at, fn.addr)
    return Uint8Array.from(this.bytes)
  }
}

class Codegen {
  /**
   * @param {ReturnType<import('./checker.js').check>} program
   * @param {{ boundsChecks?: boolean }} opts
   */
  constructor(program, opts) {
    this.program = program
    this.boundsChecks = opts.boundsChecks !== false
    this.out = new Emitter()
    this.stringsBase = MEM.PROGRAM + program.globalsSize
    /** innermost loop last: { breakTo, continueTo } */
    this.loops = []
    /** @type {import('./lexer.js').Diagnostic[]} */
    this.errors = []
  }

  stringAddr(id) {
    return this.stringsBase + this.program.strings.entries[id].offset
  }

  // --- functions -----------------------------------------------------------

  generate() {
    const out = this.out
    for (const fn of this.program.functions) {
      this.function(fn)
      if (out.pc > MAX_CODE && this.errors.length === 0) {
        this.errors.push({
          code: 'E_LIMIT',
          message: `the program's code is larger than ${MAX_CODE} bytes; function '${fn.name}' no longer fits in the code ROM`,
          line: fn.node.line,
          col: fn.node.col,
        })
      }
    }
    return out.finish()
  }

  function(fn) {
    const out = this.out
    const node = fn.node
    const body = node.body
    fn.addr = out.pc
    out.mark(node.fnLine, node.fnCol)
    out.op('ENTER', fn.slots - fn.params.length)
    for (const local of body.scopeLocals) local.start = out.pc
    this.statements(body.stmts)
    const last = body.stmts[body.stmts.length - 1]
    if (!last || last.kind !== 'Return') {
      // falling off the end returns the zero value
      out.mark(body.endLine, body.endCol)
      out.op('PUSH8', 0)
      out.op('RET')
    }
    fn.end = out.pc
    this.closeScope(body)
  }

  closeScope(node) {
    for (const local of node.scopeLocals) local.end = this.out.pc
  }

  // --- statements ----------------------------------------------------------

  statements(stmts) {
    for (const s of stmts) this.statement(s)
  }

  block(node) {
    this.statements(node.stmts)
    this.closeScope(node)
  }

  statement(node) {
    const out = this.out
    out.mark(node.line, node.col)
    switch (node.kind) {
      case 'Let':
        if (node.init) this.expr(node.init)
        else out.op('PUSH8', 0)
        out.op('STORE', node.local.slot)
        node.local.start = out.pc
        return
      case 'Assign':
        return this.assign(node)
      case 'If':
        return this.ifStatement(node)
      case 'While':
        return this.whileStatement(node)
      case 'Loop': {
        const top = out.label()
        const exit = out.label()
        out.place(top)
        this.loops.push({ breakTo: exit, continueTo: top })
        this.block(node.body)
        this.loops.pop()
        out.jump('JMP', top)
        out.place(exit)
        return
      }
      case 'For':
        return this.forStatement(node)
      case 'Break':
        out.jump('JMP', this.loops[this.loops.length - 1].breakTo)
        return
      case 'Continue':
        out.jump('JMP', this.loops[this.loops.length - 1].continueTo)
        return
      case 'Return':
        if (node.value) this.expr(node.value)
        else out.op('PUSH8', 0)
        out.op('RET')
        return
      case 'Block':
        return this.block(node)
      case 'ExprStmt':
        this.expr(node.expr)
        out.op('DROP')
        return
    }
  }

  ifStatement(node) {
    const out = this.out
    const cond = node.cond
    if (typeof cond.cv === 'number') {
      // the condition is known: only the branch that runs is compiled
      const taken = cond.cv !== 0 ? node.then : node.else
      if (taken) {
        if (taken.kind === 'If') this.statement(taken)
        else this.block(taken)
      }
      return
    }
    // `if c { break }` and `if c { continue }` are not folded into one conditional
    // jump: the inner statement keeps a JMP of its own, so it has an address that is
    // reached only when it really runs (07-interfaces.md §5: debug.lines has "one per
    // statement start", and a breakpoint there must mean what it says).
    const otherwise = out.label()
    this.branch(cond, otherwise, false)
    this.block(node.then)
    if (!node.else) {
      out.place(otherwise)
      return
    }
    const end = out.label()
    if (!endsInJump(node.then)) out.jump('JMP', end)
    out.place(otherwise)
    if (node.else.kind === 'If') this.statement(node.else)
    else this.block(node.else)
    out.place(end)
  }

  whileStatement(node) {
    const out = this.out
    const top = out.label()
    const test = out.label()
    const exit = out.label()
    // The test sits after the body, so each iteration takes one jump instead of two.
    const always = node.cond.cv === 1
    if (!always) out.jump('JMP', test)
    out.place(top)
    this.loops.push({ breakTo: exit, continueTo: always ? top : test })
    this.block(node.body)
    this.loops.pop()
    if (always) out.jump('JMP', top)
    else {
      out.place(test)
      out.mark(node.line, node.col)
      this.branch(node.cond, top, true)
    }
    out.place(exit)
  }

  forStatement(node) {
    const out = this.out
    const slot = node.local.slot
    const top = out.label()
    const next = out.label()
    const test = out.label()
    const exit = out.label()
    this.expr(node.from)
    out.op('STORE', slot)
    if (node.endSlot >= 0) {
      this.expr(node.to)
      out.op('STORE', node.endSlot)
    }
    node.local.start = out.pc
    out.jump('JMP', test)
    out.place(top)
    this.loops.push({ breakTo: exit, continueTo: next })
    this.block(node.body)
    this.loops.pop()
    out.place(next)
    out.mark(node.line, node.col)
    out.op('LOAD', slot)
    out.push(node.stepValue)
    out.op('ADD')
    out.op('STORE', slot)
    out.place(test)
    out.op('LOAD', slot)
    if (node.endSlot >= 0) out.op('LOAD', node.endSlot)
    else out.push(node.to.cv)
    out.op(node.stepValue > 0 ? 'LT' : 'GT')
    out.jump('JNZ', top)
    out.place(exit)
    this.closeScope(node)
  }

  assign(node) {
    const out = this.out
    const target = node.target
    const compound = node.op !== '='

    if (target.ref === 'local') {
      const slot = target.sym.slot
      if (compound) out.op('LOAD', slot)
      this.expr(node.value)
      if (compound) out.op(node.opcode)
      out.op('STORE', slot)
      return
    }

    const narrow = target.stype.size === 1
    const addr = this.address(target)
    if (!addr.dynamic) {
      if (compound) out.op(narrow ? 'LDG8' : 'LDG32', addr.offset)
      this.expr(node.value)
      if (compound) out.op(node.opcode)
      out.op(narrow ? 'STG8' : 'STG32', addr.offset)
      return
    }
    this.finishAddress(addr)
    if (compound) {
      out.op('DUP')
      out.op(narrow ? 'LD8' : 'LD32')
    }
    this.expr(node.value)
    if (compound) out.op(node.opcode)
    out.op(narrow ? 'ST8' : 'ST32')
  }

  // --- places --------------------------------------------------------------

  /**
   * Work out the address of a place (global, array element or field). Any part that
   * is only known at run time is emitted and left on the stack; the constant part is
   * returned as `offset`, to be added by finishAddress() or folded into LDG/STG.
   * @returns {{ dynamic: boolean, offset: number }}
   */
  address(node) {
    const out = this.out
    switch (node.kind) {
      case 'Ident':
        return { dynamic: false, offset: node.sym.addr }
      case 'Field': {
        if (node.viaRef) {
          this.expr(node.base)
          return { dynamic: true, offset: node.offset }
        }
        const addr = this.address(node.base)
        addr.offset += node.offset
        return addr
      }
      case 'Index': {
        const addr = this.address(node.base)
        const i = node.index.cv
        if (typeof i === 'number' && i >= 0 && i < node.count) {
          addr.offset += i * node.elemSize
          return addr
        }
        this.expr(node.index)
        if (this.boundsChecks) out.op('BOUND', node.count)
        if (node.elemSize !== 1) {
          out.push(node.elemSize)
          out.op('MUL')
        }
        if (addr.dynamic) out.op('ADD')
        addr.dynamic = true
        return addr
      }
    }
    throw new Error(`wick codegen: ${node.kind} is not a place`)
  }

  /** Leave the complete address on the stack. */
  finishAddress(addr) {
    if (!addr.dynamic) this.out.push(addr.offset)
    else if (addr.offset !== 0) {
      this.out.push(addr.offset)
      this.out.op('ADD')
    }
  }

  load(node) {
    const narrow = node.stype.size === 1
    const addr = this.address(node)
    if (!addr.dynamic) this.out.op(narrow ? 'LDG8' : 'LDG32', addr.offset)
    else {
      this.finishAddress(addr)
      this.out.op(narrow ? 'LD8' : 'LD32')
    }
  }

  // --- expressions ---------------------------------------------------------

  /** Emit code that leaves the value of `node` on the stack. */
  expr(node) {
    const out = this.out
    const cv = node.cv
    if (typeof cv === 'number') return out.push(cv)
    if (cv !== undefined) return out.push(this.stringAddr(cv.str))
    switch (node.kind) {
      case 'Ident':
        if (node.ref === 'local') out.op('LOAD', node.sym.slot)
        else this.load(node)
        return
      case 'Index':
      case 'Field':
        return this.load(node)
      case 'Cast':
        return this.expr(node.expr)
      case 'Convert':
        this.expr(node.expr)
        out.op('PUSH8', 16)
        out.op(node.op === 'tofix' ? 'SHL' : 'SAR')
        return
      case 'Unary':
        this.expr(node.expr)
        out.op(node.op === '-' ? 'NEG' : node.op === '!' ? 'LNOT' : 'NOT')
        return
      case 'AddrOf':
        return this.finishAddress(this.address(node.expr))
      case 'Call':
        for (const arg of node.args) this.expr(arg)
        if (node.call === 'sys') out.op('SYS', node.sys.id)
        else out.call(node.fn, node.args.length)
        return
      case 'Binary': {
        if (node.op === '&&' || node.op === '||') {
          // short circuit: keep the left value as the result unless the right side decides
          const end = out.label()
          this.expr(node.left)
          out.op('DUP')
          out.jump(node.op === '&&' ? 'JZ' : 'JNZ', end)
          out.op('DROP')
          this.expr(node.right)
          out.place(end)
          return
        }
        this.expr(node.left)
        this.expr(node.right)
        out.op(node.opcode)
        return
      }
    }
    throw new Error(`wick codegen: cannot compile ${node.kind}`)
  }

  /** Emit code that jumps to `label` when the bool `node` is true (or false). */
  branch(node, label, whenTrue) {
    const out = this.out
    if (typeof node.cv === 'number') {
      if ((node.cv !== 0) === whenTrue) out.jump('JMP', label)
      return
    }
    if (node.kind === 'Unary' && node.op === '!') return this.branch(node.expr, label, !whenTrue)
    if (node.kind === 'Binary' && (node.op === '&&' || node.op === '||')) {
      // `a && b` jumping when false, and `a || b` jumping when true, test each side in turn
      if ((node.op === '&&') !== whenTrue) {
        this.branch(node.left, label, whenTrue)
        this.branch(node.right, label, whenTrue)
      } else {
        const skip = out.label()
        this.branch(node.left, skip, !whenTrue)
        this.branch(node.right, label, whenTrue)
        out.place(skip)
      }
      return
    }
    this.expr(node)
    out.jump(whenTrue ? 'JNZ' : 'JZ', label)
  }
}

/** True if control never falls out of the end of this block. */
function endsInJump(block) {
  const last = block.stmts[block.stmts.length - 1]
  return !!last && (last.kind === 'Return' || last.kind === 'Break' || last.kind === 'Continue')
}

/**
 * Generate bytecode, the data image and debug info for a checked program.
 * @param {ReturnType<import('./checker.js').check>} program
 * @param {{ boundsChecks?: boolean }} [opts]
 * @returns {{ code: Uint8Array, data: Uint8Array, entries: { init: number, update: number, draw: number },
 *   debug: object, errors: import('./lexer.js').Diagnostic[] }}
 */
export function generate(program, opts = {}) {
  const gen = new Codegen(program, opts)
  const code = gen.generate()

  // data image: globals (with their initial values), then the string literals
  const data = new Uint8Array(program.globalsSize + program.strings.size)
  for (const init of program.dataInit) {
    const at = init.addr - MEM.PROGRAM
    const v = typeof init.value === 'number' ? init.value : gen.stringAddr(init.value.str)
    for (let b = 0; b < init.size; b++) data[at + b] = (v >> (8 * b)) & 0xff
  }
  for (const s of program.strings.entries) {
    const at = program.globalsSize + s.offset
    for (let i = 0; i < s.text.length; i++) data[at + i] = s.text.charCodeAt(i)
  }

  const entry = (name) => {
    const fn = program.funcs.get(name)
    return fn && !fn.broken ? fn.addr : NO_ENTRY
  }
  const debug = {
    lines: gen.out.lines,
    functions: program.functions.map((fn) => ({
      name: fn.name,
      addr: fn.addr,
      end: fn.end,
      line: fn.line,
      params: fn.params.length,
      locals: fn.locals.map((l) => ({
        name: l.name,
        slot: l.slot,
        type: typeName(l.type),
        line: l.line,
        start: l.start,
        end: l.end,
      })),
    })),
    globals: program.globals.map((g) => ({ name: g.name, addr: g.addr, size: g.type.size, type: typeName(g.type) })),
    structs: program.structs.map((s) => ({
      name: s.name,
      size: s.size,
      fields: s.fields.map((f) => ({ name: f.name, offset: f.offset, size: f.type.size, type: typeName(f.type) })),
    })),
    consts: program.consts.map((c) => ({
      name: c.name,
      type: typeName(c.type),
      value: typeof c.value === 'number' ? c.value : gen.stringAddr(c.value.str),
    })),
  }
  return {
    code,
    data,
    entries: { init: entry('init'), update: entry('update'), draw: entry('draw') },
    debug,
    errors: gen.errors,
  }
}
