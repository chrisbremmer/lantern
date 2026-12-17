// Wick semantic analysis: names, types, constant folding and data layout
// (docs/spec/04-wick.md §2–§6, docs/spec/05-syscalls.md).
//
// The checker walks the syntax tree once, reports every problem it can find and
// annotates the tree in place for the code generator:
//   every expression gets `type`; compile-time constants also get `cv`
//     (the raw 32-bit value, or { str: id } for a string literal; nil is the value 0);
//   names are resolved (`ref`/`sym` on Ident, `call`/`fn`/`sys` on Call);
//   implicit conversions become explicit Convert nodes;
//   locals get stack slots, globals get addresses, structs get field offsets.

import { MEM } from '../spec/memory.js'
import { mulf, divf } from '../machine/mathlib.js'
import {
  INT, FIX, BOOL, BYTE, STR, VOID, ERROR, NIL,
  makeStruct, refTo, arrayOf, isError, isNumeric, isScalar, isAggregate, valueType, sameType,
  typeName, describeType,
} from './types.js'
import {
  BUILTIN_FUNCTIONS, BUILTIN_CONSTANTS, HIDDEN_NAMES, INTRINSIC_NAMES,
  isBuiltinFunctionName, minArgs, signature,
} from './builtins.js'

const ENTRY_NAMES = new Set(['init', 'update', 'draw'])
const MAX_SLOTS = 255
/** Overloaded built-ins that accept a bool where they have an int variant (05-syscalls.md §1). */
const BOOL_AS_INT = new Set(['trace'])

const ARITH_OPCODES = {
  int: { '+': 'ADD', '-': 'SUB', '*': 'MUL', '/': 'DIV', '%': 'MOD' },
  fix: { '+': 'ADD', '-': 'SUB', '*': 'MULF', '/': 'DIVF', '%': 'MOD' },
}
const BIT_OPCODES = { '|': 'OR', '^': 'XOR', '&': 'AND', '<<': 'SHL', '>>': 'SAR' }
const CMP_OPCODES = { '==': 'EQ', '!=': 'NE', '<': 'LT', '<=': 'LE', '>': 'GT', '>=': 'GE' }

/**
 * Evaluate one CPU instruction on constants, exactly as the machine would.
 * Returns undefined for a division by zero (which the machine turns into a fault).
 */
export function foldOp(opcode, a, b) {
  switch (opcode) {
    case 'ADD': return (a + b) | 0
    case 'SUB': return (a - b) | 0
    case 'MUL': return Math.imul(a, b)
    case 'DIV': return b === 0 ? undefined : (a / b) | 0
    case 'MOD': return b === 0 ? undefined : (a % b) | 0
    case 'MULF': return mulf(a, b)
    case 'DIVF': return b === 0 ? undefined : divf(a, b)
    case 'AND': return a & b
    case 'OR': return a | b
    case 'XOR': return a ^ b
    case 'SHL': return a << (b & 31)
    case 'SAR': return a >> (b & 31)
    case 'EQ': return a === b ? 1 : 0
    case 'NE': return a !== b ? 1 : 0
    case 'LT': return a < b ? 1 : 0
    case 'LE': return a <= b ? 1 : 0
    case 'GT': return a > b ? 1 : 0
    case 'GE': return a >= b ? 1 : 0
  }
  return undefined
}

/** Where `nil` may stand (04-wick.md §2), for messages. */
const NIL_PLACES =
  'it can only be assigned, passed or returned where a str or a ref is expected, or compared with one using == or !='

/** How to fix a value of type `from` so it fits where `to` is wanted, as a message suffix. */
function conversionHint(from, to) {
  if (from.k === 'nil') {
    const instead = isNumeric(to) || to.k === 'byte' ? '; for a number write 0' : to.k === 'bool' ? '; for a bool write false' : ''
    return `; nil is only the null str or ref${instead}`
  }
  if (from.k === 'fix' && to.k === 'int') return '; wrap the value in int(...) to round it down'
  if (from.k === 'bool' && to.k === 'int') return '; use int(...) to turn a bool into 0 or 1'
  if (isNumeric(from) && to.k === 'bool') return `; compare it instead, for example '!= 0'`
  if (from.k === 'struct' && to.k === 'ref' && to.struct === from) return '; take its address with &'
  if (from.k === 'ref' && to.k === 'struct') return '; structs cannot be copied as a whole, copy the fields you need'
  return ''
}

/** Edit distance where swapping two neighbouring letters counts as one edit. */
function editDistance(a, b) {
  let prev2 = null
  let prev = new Array(b.length + 1)
  for (let j = 0; j <= b.length; j++) prev[j] = j
  for (let i = 1; i <= a.length; i++) {
    const row = new Array(b.length + 1)
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let d = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prev2[j - 2] + 1)
      row[j] = d
    }
    prev2 = prev
    prev = row
  }
  return prev[b.length]
}

/** The candidate closest to `name`, if one is close enough to be a likely typo. */
function closest(name, candidates) {
  const limit = name.length <= 2 ? 0 : name.length <= 4 ? 1 : 2
  let best = null
  let bestDistance = limit + 1
  const lower = name.toLowerCase()
  for (const cand of candidates) {
    if (cand === name || cand === null) continue
    const d = cand.toLowerCase() === lower ? 0 : editDistance(name, cand)
    if (d < bestDistance) {
      best = cand
      bestDistance = d
    }
  }
  return best
}

const didYouMean = (name, candidates) => {
  const guess = closest(name, candidates)
  return guess ? `; did you mean '${guess}'?` : ''
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

/** Interned, NUL-terminated string literals; laid out after the globals. */
class StringTable {
  constructor() {
    this.ids = new Map()
    /** @type {{ text: string, offset: number, line: number, col: number }[]} */
    this.entries = []
    this.size = 0
  }

  intern(text, node) {
    let id = this.ids.get(text)
    if (id === undefined) {
      id = this.entries.length
      this.ids.set(text, id)
      this.entries.push({ text, offset: this.size, line: node.line, col: node.col })
      this.size += text.length + 1
    }
    return id
  }
}

class Checker {
  constructor() {
    /** @type {import('./lexer.js').Diagnostic[]} */
    this.errors = []
    /** @type {import('./lexer.js').Diagnostic[]} */
    this.warnings = []
    /** struct name → struct type (or ERROR for a struct that failed to parse) */
    this.types = new Map()
    /** global value namespace: constants and global variables */
    this.values = new Map()
    /** function namespace: user functions (built-ins live in builtins.js) */
    this.funcs = new Map()
    /** every top-level value/struct declaration by name, to explain "used before declared" */
    this.valueDecls = new Map()
    this.structDecls = new Map()

    this.strings = new StringTable()
    this.globals = []
    this.consts = []
    this.structs = []
    this.functions = []
    /** initial values of globals: { addr, size, value } with value a number or { str } */
    this.dataInit = []
    this.globalsSize = 0
    this.dataLimitReported = false

    /** the function whose body is being checked, or null at top level */
    this.fn = null
    this.scopes = []
    this.nextSlot = 0
    this.loopDepth = 0
    /** > 0 while checking an expression that must be a compile-time constant */
    this.constDepth = 0
    /** > 0 while checking code that can never run (the right side of `false && …`) */
    this.skippedDepth = 0
    /** the top-level declaration being processed; null once the functions are checked */
    this.current = null
    /** the struct type whose fields are being laid out, to catch a struct inside itself */
    this.declaring = null

    for (const [name, value] of BUILTIN_CONSTANTS) {
      this.values.set(name, { kind: 'const', name, type: INT, value, builtin: true })
    }
  }

  // --- diagnostics ---------------------------------------------------------

  error(code, at, message) {
    this.errors.push({ code, message, line: at.line, col: at.col })
  }

  warn(code, at, message) {
    this.warnings.push({ code, message, line: at.line, col: at.col })
  }

  // --- program -------------------------------------------------------------

  checkProgram(ast) {
    const decls = ast.decls
    // Every struct name exists from the start: `ref S` may name any struct of the
    // program, wherever it is declared. Its fields are laid out when its turn comes.
    for (const d of decls) {
      if (d.kind === 'Const' || d.kind === 'Var') {
        if (!this.valueDecls.has(d.name)) this.valueDecls.set(d.name, d)
      } else if (d.kind === 'Struct' && !this.structDecls.has(d.name)) {
        this.structDecls.set(d.name, d)
        if (d.broken) this.types.set(d.name, ERROR)
        else {
          d.struct = makeStruct(d.name)
          d.struct.line = d.line
          this.types.set(d.name, d.struct)
        }
      }
    }

    // Functions may be used before they are declared: register all of them first.
    decls.forEach((d, order) => {
      if (d.kind !== 'Fn') return
      if (d.broken) {
        if (!this.funcs.has(d.name) && !isBuiltinFunctionName(d.name)) {
          this.funcs.set(d.name, { name: d.name, broken: true, node: d, order })
        }
        return
      }
      const rec = { name: d.name, node: d, order, params: null, ret: VOID, line: d.line, locals: [], slots: 0 }
      d.rec = rec
      this.functions.push(rec)
      if (isBuiltinFunctionName(d.name)) {
        this.error('E_REDEFINED', d, `'${d.name}' is a built-in function; choose another name for your function`)
        return
      }
      const earlier = this.funcs.get(d.name)
      if (earlier && !earlier.broken) {
        this.error('E_REDEFINED', d, `function '${d.name}' is already declared on line ${earlier.node.line}; rename one of them`)
        return
      }
      this.funcs.set(d.name, rec)
    })

    // Constants, structs and globals in file order. Order matters here (04-wick.md §3):
    // a constant, or a struct used by value, must already be declared, simply because
    // nothing later has a value or a size yet. It is also the order of the globals in RAM.
    for (const d of decls) {
      this.current = d
      switch (d.kind) {
        case 'Const':
          this.declareConst(d)
          break
        case 'Var':
          this.declareGlobal(d)
          break
        case 'Struct':
          this.declareStruct(d)
          break
      }
    }
    this.current = null

    // Signatures and bodies come last, so they see all of the above.
    for (const d of decls) {
      if (d.kind === 'Fn' && !d.broken) this.declareSignature(d)
    }
    for (const rec of this.functions) this.checkFunction(rec)

    this.checkDataSize()
  }

  checkDataSize() {
    if (this.dataLimitReported) return
    const total = this.globalsSize + this.strings.size
    if (total <= MEM.PROGRAM_SIZE) return
    const room = MEM.PROGRAM_SIZE - this.globalsSize
    const culprit = this.strings.entries.find((s) => s.offset + s.text.length + 1 > room) ?? { line: 1, col: 1 }
    this.error(
      'E_LIMIT',
      culprit,
      `the program's data (globals plus string literals) is ${total} bytes, but only ${MEM.PROGRAM_SIZE} bytes of RAM are available; use fewer or shorter strings, or smaller globals`
    )
  }

  // --- declarations --------------------------------------------------------

  /** Report a clash in the global value namespace. Returns true if `name` is free. */
  valueNameFree(node, what) {
    const existing = this.values.get(node.name)
    if (!existing) return true
    if (existing.builtin) {
      this.error('E_REDEFINED', node, `'${node.name}' is a built-in constant and cannot be redeclared; pick another name`)
    } else {
      const kind = existing.kind === 'const' ? 'constant' : existing.kind === 'global' ? 'global variable' : 'name'
      this.error(
        'E_REDEFINED',
        node,
        `${what} '${node.name}' clashes with the ${kind} '${node.name}' declared on line ${existing.line}; rename one of them`
      )
    }
    return false
  }

  declareConst(node) {
    const free = this.valueNameFree(node, 'constant')
    const poison = { kind: 'poison', name: node.name, type: ERROR, line: node.line }
    if (node.broken) {
      if (free) this.values.set(node.name, poison)
      return
    }
    let type = null
    if (node.type) {
      type = this.resolveType(node.type)
      if (!isError(type) && !(isNumeric(type) || type.k === 'bool' || type.k === 'str')) {
        this.error('E_TYPE', node.type, `a constant must be an int, fix, bool or str, not ${describeType(type)}`)
        type = ERROR
      }
    }
    let value = this.constExpr(node.init, true)
    if (type) {
      value = this.coerce(value, type, (from) => `constant '${node.name}' is declared as ${typeName(type)}, but its value is ${describeType(from)}`)
    } else {
      if (value.type.k === 'nil') this.untypedNil(value, `constant '${node.name}'`, `const ${node.name}: str = nil`)
      type = value.type
    }
    if (!free) return
    if (isError(type) || isError(value.type) || value.cv === undefined) {
      this.values.set(node.name, poison)
      return
    }
    const sym = { kind: 'const', name: node.name, type, value: value.cv, line: node.line }
    this.values.set(node.name, sym)
    this.consts.push(sym)
  }

  declareGlobal(node) {
    const free = this.valueNameFree(node, 'global variable')
    const poison = { kind: 'poison', name: node.name, type: ERROR, line: node.line }
    if (node.broken) {
      if (free) this.values.set(node.name, poison)
      return
    }
    let type = node.type ? this.resolveType(node.type) : null
    /** values to write into the data image: [offset within the variable, storage type, cv] */
    const inits = []

    if (node.arrayInit) {
      const list = node.arrayInit
      const items = list.items.map((item) => this.constExpr(item, true))
      if (!type) {
        this.error('E_TYPE', list, `a list of values needs an array type; write 'var ${node.name}: int[${Math.max(items.length, 1)}] = [...]'`)
        type = ERROR
      } else if (!isError(type)) {
        if (type.k !== 'array') {
          this.error('E_TYPE', list, `'${node.name}' is ${describeType(type)}, not an array, so it cannot be initialised with a list of values`)
        } else if (isAggregate(type.elem) || type.elem.k === 'ref') {
          const refs = type.elem.k === 'ref' ? ' (an array of refs starts out all nil)' : ''
          this.error('E_TYPE', list, `only arrays of int, fix, bool, byte or str can have a list of initial values; fill '${node.name}' in init() instead${refs}`)
        } else {
          const elem = type.elem
          if (items.length > type.n) {
            this.error('E_TYPE', items[type.n], `too many values: '${node.name}' has room for ${type.n}, but ${items.length} are listed`)
          }
          items.slice(0, type.n).forEach((item, i) => {
            const v = this.coerce(item, valueType(elem), (from) => `element ${i} of '${node.name}' must be ${describeType(valueType(elem))}, but this is ${describeType(from)}`)
            if (v.cv !== undefined && sameType(v.type, valueType(elem))) {
              this.checkByteRange(elem, v)
              inits.push([i * elem.size, elem, v.cv])
            }
          })
        }
      }
    } else if (node.init) {
      let value = this.constExpr(node.init, true)
      if (!type) {
        if (value.type.k === 'nil') this.untypedNil(value, `'${node.name}'`, `var ${node.name}: str = nil' or 'var ${node.name}: ref S = nil`)
        type = value.type
        if (!isError(type) && !(isNumeric(type) || type.k === 'bool' || type.k === 'str')) type = ERROR
      } else if (!isError(type)) {
        if (type.k === 'array') {
          this.error('E_TYPE', node.init, `'${node.name}' is an array; give its initial values as a list, like [1, 2, 3]`)
        } else if (type.k === 'struct') {
          this.error('E_TYPE', node.init, `a struct variable cannot have an initial value; set the fields of '${node.name}' in init()`)
        } else {
          const want = valueType(type)
          value = this.coerce(value, want, (from) => `cannot initialise ${typeName(type)} variable '${node.name}' with ${describeType(from)}`)
          if (value.cv !== undefined && sameType(value.type, want)) {
            this.checkByteRange(type, value)
            inits.push([0, type, value.cv])
          }
        }
      }
      if (!node.type && value.cv !== undefined && !isError(type)) inits.push([0, type, value.cv])
    }

    if (!free) return
    if (!type || isError(type)) {
      this.values.set(node.name, poison)
      return
    }
    const addr = MEM.PROGRAM + this.globalsSize
    this.globalsSize += type.size
    if (this.globalsSize > MEM.PROGRAM_SIZE) {
      if (!this.dataLimitReported) {
        this.dataLimitReported = true
        this.error(
          'E_LIMIT',
          node,
          `global '${node.name}' does not fit: the globals now need ${this.globalsSize} bytes, but only ${MEM.PROGRAM_SIZE} bytes of RAM are available`
        )
      }
      this.values.set(node.name, poison)
      return
    }
    const sym = { kind: 'global', name: node.name, type, addr, line: node.line }
    this.values.set(node.name, sym)
    this.globals.push(sym)
    for (const [offset, stype, value] of inits) {
      this.dataInit.push({ addr: addr + offset, size: stype.size, value })
    }
  }

  checkByteRange(stype, value) {
    if (stype.k === 'byte' && typeof value.cv === 'number' && (value.cv < 0 || value.cv > 255)) {
      this.warn('W_TRUNCATED', value, `${value.cv} does not fit in a byte (0 to 255); it will be stored as ${value.cv & 0xff}`)
    }
  }

  declareStruct(node) {
    const first = this.structDecls.get(node.name)
    if (first !== node && !first.broken) {
      this.error('E_REDEFINED', node, `struct '${node.name}' is already declared on line ${first.line}; rename one of them`)
    }
    if (node.broken) return
    // the name belongs to its first declaration; a second one is still checked, on its own
    const struct = node.struct ?? makeStruct(node.name)
    this.declaring = struct
    const seen = new Map()
    let offset = 0
    for (const f of node.fields) {
      const type = this.resolveType(f.type)
      if (seen.has(f.name)) {
        this.error('E_REDEFINED', f, `struct '${node.name}' already has a field named '${f.name}' (line ${seen.get(f.name).line}); rename one of them`)
        continue
      }
      seen.set(f.name, f)
      struct.fields.push({ name: f.name, type, offset })
      offset += type.size
    }
    struct.size = offset
    struct.complete = true
    this.declaring = null
    if (node.struct) this.structs.push(struct)
  }

  declareSignature(node) {
    const rec = node.rec
    rec.params = node.params.map((p) => {
      let type = this.resolveType(p.type)
      if (!isError(type) && !isScalar(type)) {
        this.error('E_TYPE', p.type, `parameter '${p.name}' cannot be ${describeType(type)}; ${this.scalarAdvice(type)}`)
        type = ERROR
      }
      return { name: p.name, type, line: p.line, col: p.col }
    })
    if (node.ret) {
      let type = this.resolveType(node.ret)
      if (!isError(type) && !isScalar(type)) {
        this.error('E_TYPE', node.ret, `a function cannot return ${describeType(type)}; ${this.scalarAdvice(type)}`)
        type = ERROR
      }
      rec.ret = type
    }
    if (rec.params.length > MAX_SLOTS) {
      this.error('E_LIMIT', node, `function '${node.name}' has ${rec.params.length} parameters; the limit is ${MAX_SLOTS}`)
    }
    if (ENTRY_NAMES.has(node.name) && (node.params.length > 0 || node.ret)) {
      const what = node.params.length > 0 ? 'parameters' : 'a result'
      this.error(
        'E_ENTRY',
        node,
        `'${node.name}' is called by the console itself and cannot have ${what}; declare it as 'fn ${node.name}()'`
      )
    }
  }

  /** What to use instead of a non-scalar local, parameter or result. */
  scalarAdvice(type) {
    if (type.k === 'byte') return 'use int (byte is only for globals, struct fields and array elements)'
    if (type.k === 'struct') return `use 'ref ${type.name}' instead`
    if (type.k === 'array' && type.elem.k === 'struct') return `arrays must be globals; pass a 'ref ${type.elem.name}' to one element instead`
    return 'arrays must be globals'
  }

  /** Turn a Type syntax node into a type (ERROR, already reported, if it is not valid). */
  resolveType(node) {
    let base
    switch (node.base) {
      case 'int': base = INT; break
      case 'fix': base = FIX; break
      case 'bool': base = BOOL; break
      case 'byte': base = BYTE; break
      case 'str': base = STR; break
      default: {
        const struct = this.lookupStruct(node)
        if (isError(struct)) base = ERROR
        else if (node.base === 'ref') base = refTo(struct) // 4 bytes whatever the struct holds
        else if (struct === this.declaring) {
          this.error('E_TYPE', node, `struct '${struct.name}' cannot contain itself; use 'ref ${struct.name}' to point at another ${struct.name}`)
          base = ERROR
        } else if (!struct.complete) {
          // Only at top level: by the time functions are checked every struct is laid out.
          // A struct can therefore never contain itself through another one either.
          this.error(
            'E_UNDEFINED',
            node,
            `struct '${struct.name}' is used here before it is declared (line ${struct.line}); move the struct above this line, or use 'ref ${struct.name}' to point at one`
          )
          base = ERROR
        } else base = struct
      }
    }
    if (!node.size) return base
    const size = this.constExpr(node.size)
    if (isError(size.type)) return ERROR
    if (size.type.k !== 'int' || size.cv === undefined) {
      this.error('E_CONST', node.size, `an array size must be a constant int, but this is ${describeType(size.type)}`)
      return ERROR
    }
    if (size.cv < 1) {
      this.error('E_CONST', node.size, `an array size must be at least 1, but this is ${size.cv}`)
      return ERROR
    }
    if (size.cv > MEM.PROGRAM_SIZE) {
      this.error('E_LIMIT', node.size, `an array of ${size.cv} elements cannot fit in the ${MEM.PROGRAM_SIZE} bytes of program RAM`)
      return ERROR
    }
    if (isError(base)) return ERROR
    return arrayOf(base, size.cv)
  }

  /** The struct called `node.name`, wherever in the program it is declared. */
  lookupStruct(node) {
    const struct = this.types.get(node.name)
    if (struct) return struct
    this.error('E_UNDEFINED', node, `unknown type '${node.name}'${didYouMean(node.name, [...this.types.keys(), 'int', 'fix', 'bool', 'byte', 'str'])}`)
    return ERROR
  }

  // --- functions and statements --------------------------------------------

  checkFunction(rec) {
    const node = rec.node
    this.fn = rec
    this.scopes = [{ names: new Map(), locals: [] }]
    this.nextSlot = 0
    this.maxSlot = 0
    this.loopDepth = 0
    // too many parameters is reported with the signature; do not report the slots as well
    this.slotLimitReported = (rec.params?.length ?? 0) > MAX_SLOTS
    for (const p of rec.params ?? []) {
      this.declareLocal(p.name, p.type, p, true)
    }
    node.body.scopeLocals = this.scopes[0].locals
    this.statements(node.body.stmts)
    this.warnUnused(this.scopes[0])
    rec.slots = this.maxSlot
    this.fn = null
    this.scopes = []
  }

  declareLocal(name, type, at, isParam = false) {
    const scope = this.scopes[this.scopes.length - 1]
    const existing = scope.names.get(name)
    if (existing) {
      const what = existing.isParam ? 'a parameter of this function' : `already declared in this block (line ${existing.line})`
      this.error('E_REDEFINED', at, `'${name}' is ${what}; pick another name`)
    }
    const slot = this.nextSlot++
    if (this.nextSlot > this.maxSlot) this.maxSlot = this.nextSlot
    if (this.nextSlot > MAX_SLOTS && !this.slotLimitReported) {
      this.slotLimitReported = true
      this.error(
        'E_LIMIT',
        at,
        `function '${this.fn.name}' needs more than ${MAX_SLOTS} local slots (parameters, lets and loop variables); split it into smaller functions`
      )
    }
    const local = { kind: 'local', name, type, slot, line: at.line, col: at.col, isParam, quiet: isParam, used: false, start: -1, end: -1 }
    if (!existing) scope.names.set(name, local)
    if (name !== null) {
      scope.locals.push(local)
      this.fn.locals.push(local)
    }
    return local
  }

  /** Reserve an unnamed slot in the current scope (for a loop bound). */
  tempSlot(at) {
    const scope = this.scopes[this.scopes.length - 1]
    const before = scope.names
    scope.names = new Map() // a temp never clashes with a name
    const local = this.declareLocal(null, INT, at)
    scope.names = before
    return local.slot
  }

  pushScope() {
    const scope = { names: new Map(), locals: [], savedSlot: this.nextSlot }
    this.scopes.push(scope)
    return scope
  }

  popScope() {
    const scope = this.scopes.pop()
    this.nextSlot = scope.savedSlot
    this.warnUnused(scope)
  }

  warnUnused(scope) {
    for (const local of scope.locals) {
      if (local.used || local.quiet || local.name.startsWith('_') || isError(local.type)) continue
      this.warn('W_UNUSED', local, `local '${local.name}' is never used; remove it, or start its name with _ to keep it`)
    }
  }

  block(node) {
    const scope = this.pushScope()
    node.scopeLocals = scope.locals
    this.statements(node.stmts)
    this.popScope()
  }

  statements(stmts) {
    let dead = false
    let warned = false
    for (const s of stmts) {
      if (dead && !warned) {
        warned = true
        this.warn('W_UNREACHABLE', s, 'this code can never run: it comes after a return, break or continue')
      }
      this.statement(s)
      if (s.kind === 'Return' || s.kind === 'Break' || s.kind === 'Continue') dead = true
    }
  }

  statement(node) {
    switch (node.kind) {
      case 'Let':
        return this.letStatement(node)
      case 'Assign':
        return this.assignStatement(node)
      case 'If':
        node.cond = this.condition(node.cond, 'an if')
        this.block(node.then)
        if (node.else) {
          if (node.else.kind === 'If') this.statement(node.else)
          else this.block(node.else)
        }
        return
      case 'While':
        node.cond = this.condition(node.cond, 'a while loop')
        this.loopDepth++
        this.block(node.body)
        this.loopDepth--
        return
      case 'Loop':
        this.loopDepth++
        this.block(node.body)
        this.loopDepth--
        return
      case 'For':
        return this.forStatement(node)
      case 'Break':
      case 'Continue':
        if (this.loopDepth === 0) {
          const word = node.kind.toLowerCase()
          this.error('E_CONTROL', node, `'${word}' can only be used inside a loop (while, loop or for)`)
        }
        return
      case 'Return':
        return this.returnStatement(node)
      case 'Block':
        return this.block(node)
      case 'ExprStmt':
        node.expr = this.expr(node.expr)
        return
    }
  }

  condition(node, where) {
    const cond = this.value(node)
    if (!isError(cond.type) && cond.type.k !== 'bool') {
      this.error(
        'E_TYPE',
        cond,
        `the condition of ${where} must be a bool, but this is ${describeType(cond.type)}${conversionHint(cond.type, BOOL)}`
      )
    }
    return cond
  }

  letStatement(node) {
    let type = null
    if (node.type) {
      type = this.resolveType(node.type)
      if (!isError(type) && !isScalar(type)) {
        this.error('E_TYPE', node.type, `local '${node.name}' cannot be ${describeType(type)}; ${this.scalarAdvice(type)}`)
        type = ERROR
      }
    }
    if (node.init) {
      node.init = this.value(node.init, true)
      if (type) {
        const declared = type
        node.init = this.coerce(node.init, declared, (from) => `cannot assign ${typeName(from)} to ${typeName(declared)} variable '${node.name}'`)
      } else {
        if (node.init.type.k === 'nil') this.untypedNil(node.init, `'${node.name}'`, `let ${node.name}: str = nil' or 'let ${node.name}: ref S = nil`)
        type = node.init.type
      }
    }
    // declared after its initialiser, so `let x = x + 1` reads the outer x
    node.local = this.declareLocal(node.name, type, { line: node.nameLine ?? node.line, col: node.nameCol ?? node.col })
  }

  returnStatement(node) {
    const ret = this.fn.ret
    if (!node.value) {
      if (ret.k !== 'void' && !isError(ret)) {
        this.error('E_TYPE', node, `function '${this.fn.name}' returns ${describeType(ret)}, so this return needs a value`)
      }
      return
    }
    node.value = this.value(node.value, true)
    if (ret.k === 'void') {
      this.error(
        'E_TYPE',
        node.value,
        `function '${this.fn.name}' has no result, so it cannot return a value; remove the value or declare the function with '-> ${isScalar(node.value.type) ? typeName(node.value.type) : 'type'}'`
      )
      return
    }
    node.value = this.coerce(node.value, ret, (from) => `function '${this.fn.name}' returns ${describeType(ret)}, but this value is ${describeType(from)}`)
  }

  forStatement(node) {
    const bound = (expr, which) => {
      const v = this.value(expr)
      if (!isError(v.type) && v.type.k !== 'int') {
        this.error('E_TYPE', v, `the ${which} of a for range must be an int, but this is ${describeType(v.type)}${conversionHint(v.type, INT)}`)
      }
      return v
    }
    node.from = bound(node.from, 'start')
    node.to = bound(node.to, 'end')
    node.stepValue = 1
    if (node.step) {
      const step = this.constExpr(node.step)
      if (!isError(step.type)) {
        if (step.type.k !== 'int' || step.cv === undefined) {
          this.error('E_CONST', step, `the step of a for loop must be a constant int, but this is ${describeType(step.type)}`)
        } else if (step.cv === 0) {
          this.error('E_CONST', step, 'the step of a for loop cannot be 0 (the loop would never end)')
        } else node.stepValue = step.cv
      }
    }
    const scope = this.pushScope()
    node.scopeLocals = scope.locals
    node.local = this.declareLocal(node.name, INT, { line: node.nameLine, col: node.nameCol })
    node.local.quiet = true // a loop that only counts need not read its variable
    node.endSlot = node.to.cv === undefined ? this.tempSlot(node) : -1
    this.loopDepth++
    this.block(node.body)
    this.loopDepth--
    this.popScope()
  }

  assignStatement(node) {
    const target = this.target(node.target)
    node.target = target
    // `a = b` with whole structs or arrays is one mistake, already reported at the
    // target; the right side is still checked, but not flagged for being whole too.
    let value = target.whole ? this.expr(node.value) : this.value(node.value, node.op === '=')
    const stored = target.stype ?? target.type
    const want = valueType(stored)
    if (isError(want) || isAggregate(want)) {
      node.value = value
      return
    }
    if (node.op === '=') {
      node.value = this.coerce(value, want, (from) => `cannot assign ${typeName(from)} to ${describeTarget(target, stored)}`)
      return
    }
    const op = node.op.slice(0, -1)
    const at = { line: node.opLine, col: node.opCol }
    if (isError(value.type)) {
      node.value = value
      return
    }
    if (ARITH_OPCODES.int[op]) {
      if (!isNumeric(want)) {
        this.error('E_TYPE', at, `'${node.op}' needs a number on the left, but ${describeTarget(target, stored)} is not one`)
      } else if (!isNumeric(value.type)) {
        this.error('E_TYPE', value, `'${node.op}' needs a number on the right, but this is ${describeType(value.type)}${conversionHint(value.type, want)}`)
      } else if (want.k === 'int' && value.type.k === 'fix') {
        this.error(
          'E_TYPE',
          value,
          `'${node.op}' with a fix value would give a fix, which cannot be stored in ${describeTarget(target, stored)}; wrap the right side in int(...) to round it down`
        )
      } else {
        if (want.k === 'fix' && value.type.k === 'int') value = this.convert(value, 'tofix')
        node.opcode = ARITH_OPCODES[want.k][op]
        if ((op === '/' || op === '%') && value.cv === 0) {
          this.warn('W_DIV_ZERO', value, 'this divides by zero and will stop the program with a DIV_ZERO fault')
        }
      }
    } else {
      if (want.k !== 'int') {
        this.error('E_TYPE', at, `'${node.op}' works on ints only, but ${describeTarget(target, stored)} is not an int`)
      } else if (value.type.k !== 'int') {
        this.error('E_TYPE', value, `'${node.op}' works on ints only, but the right side is ${describeType(value.type)}${conversionHint(value.type, INT)}`)
      } else node.opcode = BIT_OPCODES[op]
    }
    node.value = value
  }

  /** Check the left side of an assignment. */
  target(node) {
    if (node.paren) {
      this.error('E_LVALUE', node, 'the left side of an assignment cannot be in parentheses; remove them')
    }
    switch (node.kind) {
      case 'Ident': {
        const sym = this.lookupValue(node)
        if (sym && sym.kind === 'const') {
          this.error(
            'E_LVALUE',
            node,
            sym.builtin
              ? `'${node.name}' is a built-in constant and cannot be assigned`
              : `'${node.name}' is a constant and cannot be assigned; declare it with 'var' if it needs to change`
          )
          node.type = ERROR
          return node
        }
        this.identFromSymbol(node, sym)
        break
      }
      case 'Index':
      case 'Field':
        this.expr(node)
        break
      default:
        this.expr(node)
        this.error(
          'E_LVALUE',
          node,
          `cannot assign to ${describeExprKind(node)}; the left side of '=' must be a variable, an array element or a field`
        )
        node.type = ERROR
        return node
    }
    const stored = node.stype ?? node.type
    if (isAggregate(stored)) {
      this.error(
        'E_LVALUE',
        node,
        stored.k === 'array'
          ? `cannot assign to a whole array; assign to one element, like ${plainText(node)}[0] = …`
          : `cannot assign to a whole struct; assign to its fields one at a time, like ${plainText(node)}.${stored.fields[0]?.name ?? 'field'} = …`
      )
      node.type = ERROR
      node.stype = ERROR
      node.whole = true
    }
    return node
  }

  // --- expressions ---------------------------------------------------------

  /**
   * Check an expression that must be a compile-time constant; reports E_CONST if not.
   * `allowNil` as for value().
   */
  constExpr(node, allowNil = false) {
    this.constDepth++
    const v = this.value(node, allowNil)
    this.constDepth--
    if (!isError(v.type) && v.cv === undefined) {
      this.error('E_CONST', v, 'this must be a constant expression (literals, constants and operators only), because its value is needed when the program is compiled')
      v.type = ERROR
    }
    return v
  }

  /**
   * Check an expression that is used for its value: it must be a scalar.
   *
   * `nil` has no type of its own (04-wick.md §2). Only a caller that knows which type is
   * expected passes `allowNil`; it then gets the node back still typed NIL and must give
   * it that type with coerce(), or report why it cannot.
   */
  value(node, allowNil = false) {
    const n = this.expr(node)
    const t = n.type
    if (t.k === 'nil') {
      if (allowNil) return n
      this.error('E_TYPE', n, `nil cannot be used here, because it has no type of its own; ${NIL_PLACES}`)
      n.type = ERROR
      delete n.cv
    } else if (t.k === 'void') {
      this.error('E_TYPE', n, `function '${n.name}' does not return a value, so there is nothing to use here`)
      n.type = ERROR
    } else if (t.k === 'array') {
      this.error('E_TYPE', n, `${exprText(n)} is a whole array (${typeName(t)}) and cannot be used as a value; pick one element, like ${plainText(n)}[0]`)
      n.type = ERROR
    } else if (t.k === 'struct') {
      this.error('E_TYPE', n, `${exprText(n)} is a whole ${t.name} struct and cannot be used as a value; use one of its fields, or take a ref with &${plainText(n)}`)
      n.type = ERROR
    }
    return n
  }

  /** Check the thing an index, a field or `&` is applied to: anything but a bare nil. */
  place(node) {
    const n = this.expr(node)
    if (n.type.k === 'nil') {
      this.error('E_TYPE', n, `nil points at nothing, so it has no elements, no fields and no address; ${NIL_PLACES}`)
      n.type = ERROR
      delete n.cv
    }
    return n
  }

  /** Report a nil that stands where a type would have to be inferred from it. */
  untypedNil(node, what, example) {
    this.error('E_TYPE', node, `nil has no type of its own, so the type of ${what} cannot be worked out from it; give the type, like '${example}'`)
    node.type = ERROR
    delete node.cv
  }

  /** Check any expression; returns the annotated (possibly replaced) node. */
  expr(node) {
    switch (node.kind) {
      case 'Int':
        node.type = INT
        node.cv = node.value
        return node
      case 'Fix':
        node.type = FIX
        node.cv = node.value
        return node
      case 'Bool':
        node.type = BOOL
        node.cv = node.value ? 1 : 0
        return node
      case 'Str':
        node.type = STR
        node.cv = { str: this.strings.intern(node.value, node) }
        return node
      case 'Nil':
        node.type = NIL
        node.cv = 0
        return node
      case 'Ident':
        return this.identFromSymbol(node, this.lookupValue(node))
      case 'Call':
        return this.call(node)
      case 'Unary':
        return this.unary(node)
      case 'Binary':
        return this.binary(node)
      case 'Index':
        return this.index(node)
      case 'Field':
        return this.field(node)
      default:
        node.type = ERROR
        return node
    }
  }

  /** Find a name in the value namespace; reports E_UNDEFINED and returns null if absent. */
  lookupValue(node) {
    const name = node.name
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      const local = this.scopes[i].names.get(name)
      if (local) {
        local.used = true
        return local
      }
    }
    // Top-level declarations are entered in file order and functions are checked after
    // all of them, so this finds every declaration from inside a function, but only the
    // earlier ones from a top-level constant expression.
    const sym = this.values.get(name)
    if (sym) return sym
    const later = this.valueDecls.get(name)
    if (later === this.current) {
      const what = later.kind === 'Const' ? `constant '${name}' cannot be used in its own value` : `global '${name}' cannot be used in its own initial value`
      this.error('E_UNDEFINED', node, `${what}; it does not exist yet`)
    } else if (later && later.kind === 'Const') {
      this.error(
        'E_UNDEFINED',
        node,
        `constant '${name}' is used here before it is declared (line ${later.line}); outside functions a constant must be declared above the line that uses it, so move its declaration up`
      )
    } else if (later) {
      this.error(
        'E_UNDEFINED',
        node,
        `global '${name}' is used here before it is declared (line ${later.line}), and a variable could not be part of a constant expression anyway; use a constant or a literal here`
      )
    } else if (this.funcs.has(name) || isBuiltinFunctionName(name)) {
      this.error('E_UNDEFINED', node, `'${name}' is a function, not a variable; to call it write ${name}(...)`)
    } else {
      const known = [...this.values.keys()]
      for (const scope of this.scopes) known.push(...scope.names.keys())
      this.error('E_UNDEFINED', node, `unknown variable '${name}'${didYouMean(name, known)}`)
    }
    return null
  }

  identFromSymbol(node, sym) {
    if (!sym || sym.kind === 'poison') {
      node.type = ERROR
      return node
    }
    node.sym = sym
    node.ref = sym.kind
    if (sym.kind === 'const') {
      node.type = sym.type
      node.cv = sym.value
      return node
    }
    if (this.constDepth > 0) {
      this.error(
        'E_CONST',
        node,
        `'${node.name}' is a variable, so its value is not known when the program is compiled; use a constant or a literal here`
      )
      node.type = ERROR
      return node
    }
    if (sym.kind === 'local') {
      node.type = sym.type
      return node
    }
    node.stype = sym.type
    node.type = valueType(sym.type)
    return node
  }

  index(node) {
    node.base = this.place(node.base)
    node.index = this.value(node.index)
    const baseType = node.base.stype ?? node.base.type
    if (!isError(node.index.type) && node.index.type.k !== 'int') {
      this.error('E_TYPE', node.index, `an array index must be an int, but this is ${describeType(node.index.type)}${conversionHint(node.index.type, INT)}`)
    }
    if (isError(baseType)) {
      node.type = node.stype = ERROR
      return node
    }
    if (baseType.k !== 'array') {
      this.error('E_TYPE', { line: node.opLine, col: node.opCol }, `${exprText(node.base)} is ${describeType(baseType)}, not an array, so it cannot be indexed`)
      node.type = node.stype = ERROR
      return node
    }
    node.count = baseType.n
    node.elemSize = baseType.elem.size
    node.stype = baseType.elem
    node.type = valueType(baseType.elem)
    const i = node.index.cv
    if (typeof i === 'number' && (i < 0 || i >= baseType.n)) {
      this.warn('W_BOUNDS', node.index, `index ${i} is outside ${exprText(node.base)}, which has elements 0 to ${baseType.n - 1}; this will stop the program with a BOUNDS fault`)
    }
    return node
  }

  field(node) {
    node.base = this.place(node.base)
    const baseType = node.base.stype ?? node.base.type
    const at = { line: node.nameLine, col: node.nameCol }
    if (isError(baseType)) {
      node.type = node.stype = ERROR
      return node
    }
    let struct
    if (baseType.k === 'struct') {
      struct = baseType
      node.viaRef = false
    } else if (baseType.k === 'ref') {
      struct = baseType.struct
      node.viaRef = true
    } else {
      const why = baseType.k === 'array' ? `; index it first, like ${plainText(node.base)}[0].${node.name}` : ''
      this.error('E_TYPE', at, `${exprText(node.base)} is ${describeType(baseType)} and has no fields${why}`)
      node.type = node.stype = ERROR
      return node
    }
    const f = struct.fields.find((x) => x.name === node.name)
    if (!f) {
      const names = struct.fields.map((x) => x.name)
      const list = names.length > 0 ? `its fields are ${names.join(', ')}` : 'it has no fields'
      this.error('E_UNDEFINED', at, `struct '${struct.name}' has no field '${node.name}'${didYouMean(node.name, names) || `; ${list}`}`)
      node.type = node.stype = ERROR
      return node
    }
    node.offset = f.offset
    node.stype = f.type
    node.type = valueType(f.type)
    return node
  }

  unary(node) {
    if (node.op === '&') return this.addressOf(node)
    node.expr = this.value(node.expr)
    const t = node.expr.type
    if (isError(t)) {
      node.type = ERROR
      return node
    }
    const cv = node.expr.cv
    switch (node.op) {
      case '-':
        if (!isNumeric(t)) {
          this.error('E_TYPE', node.expr, `'-' needs a number, but this is ${describeType(t)}`)
          node.type = ERROR
          return node
        }
        node.type = t
        if (typeof cv === 'number') node.cv = -cv | 0
        return node
      case '!':
        if (t.k !== 'bool') {
          const hint = isNumeric(t) ? `; to test a number against zero write '== 0', and use ~ to flip bits` : ''
          this.error('E_TYPE', node.expr, `'!' needs a bool, but this is ${describeType(t)}${hint}`)
          node.type = ERROR
          return node
        }
        node.type = BOOL
        if (typeof cv === 'number') node.cv = cv === 0 ? 1 : 0
        return node
      default: // '~'
        if (t.k !== 'int') {
          const hint = t.k === 'bool' ? `; use ! to negate a bool` : conversionHint(t, INT)
          this.error('E_TYPE', node.expr, `'~' needs an int, but this is ${describeType(t)}${hint}`)
          node.type = ERROR
          return node
        }
        node.type = INT
        if (typeof cv === 'number') node.cv = ~cv
        return node
    }
  }

  addressOf(node) {
    node.kind = 'AddrOf'
    node.expr = this.place(node.expr)
    const inner = node.expr
    const t = inner.stype ?? inner.type
    if (isError(t)) {
      node.type = ERROR
      return node
    }
    if (t.k === 'struct') {
      if (this.constDepth > 0) {
        this.error('E_CONST', node, `'&' cannot be used in a constant expression`)
        node.type = ERROR
        return node
      }
      node.type = refTo(t)
      return node
    }
    let hint
    if (t.k === 'ref') hint = `${exprText(inner)} is already a ref; remove the '&'`
    else if (t.k === 'array') hint = `${exprText(inner)} is a whole array; take the address of one element, like &${plainText(inner)}[0]`
    else hint = `${exprText(inner)} is ${describeType(t)}; '&' only takes the address of a struct (a struct variable, array element or field)`
    this.error('E_TYPE', node, hint)
    node.type = ERROR
    return node
  }

  binary(node) {
    const equality = node.op === '==' || node.op === '!='
    node.left = this.value(node.left, equality)
    // The right side of `false && …` / `true || …` never runs, so a division by zero
    // in it is neither a constant-expression error nor worth a warning.
    const decided =
      (node.op === '&&' && node.left.cv === 0) || (node.op === '||' && node.left.cv === 1)
    if (decided) this.skippedDepth++
    node.right = this.value(node.right, equality)
    if (decided) this.skippedDepth--
    const lt = node.left.type
    const rt = node.right.type
    const op = node.op
    const at = { line: node.opLine, col: node.opCol }
    if (isError(lt) || isError(rt)) {
      node.type = ERROR
      return node
    }
    const fail = (side, message) => {
      this.error('E_TYPE', side, message)
      node.type = ERROR
      return node
    }

    if (lt.k === 'nil' || rt.k === 'nil') {
      // only `==` and `!=` let a nil through; it takes the type of the other side
      const nil = lt.k === 'nil' ? node.left : node.right
      const other = lt.k === 'nil' ? node.right : node.left
      if (other.type.k === 'nil') {
        return fail(at, `'nil ${op} nil' compares nothing with nothing: nil has no type of its own; compare a str or a ref with nil instead`)
      }
      if (other.type.k !== 'str' && other.type.k !== 'ref') {
        const hint = isNumeric(other.type)
          ? '; compare a number with 0'
          : other.type.k === 'bool' ? '; a bool is already true or false, so test it directly' : ''
        return fail(nil, `nil can only be compared with a str or a ref, but the other side of '${op}' is ${describeType(other.type)}${hint}`)
      }
      nil.type = other.type
      node.type = BOOL
      node.opcode = CMP_OPCODES[op]
      return this.fold(node)
    }

    if (op === '&&' || op === '||') {
      for (const side of [node.left, node.right]) {
        if (side.type.k !== 'bool') {
          const hint = side.type.k === 'int' ? `; for bitwise ${op === '&&' ? 'and' : 'or'} use '${op[0]}'${conversionHint(side.type, BOOL).replace(';', ', or')}` : conversionHint(side.type, BOOL)
          return fail(side, `'${op}' needs a bool on both sides, but this is ${describeType(side.type)}${hint}`)
        }
      }
      node.type = BOOL
      const a = node.left.cv
      const b = node.right.cv
      if (decided) node.cv = a
      else if (typeof a === 'number' && typeof b === 'number') node.cv = b
      return node
    }

    if (BIT_OPCODES[op]) {
      for (const side of [node.left, node.right]) {
        if (side.type.k !== 'int') {
          const hint = side.type.k === 'bool' && (op === '&' || op === '|') ? `; for bools use '${op}${op}'` : conversionHint(side.type, INT)
          return fail(side, `'${op}' works on ints only, but this is ${describeType(side.type)}${hint}`)
        }
      }
      node.type = INT
      node.opcode = BIT_OPCODES[op]
      return this.fold(node)
    }

    if (ARITH_OPCODES.int[op]) {
      for (const side of [node.left, node.right]) {
        if (!isNumeric(side.type)) {
          return fail(side, `'${op}' needs numbers (int or fix), but this is ${describeType(side.type)}${conversionHint(side.type, INT)}`)
        }
      }
      const kind = this.unifyNumeric(node)
      node.type = kind === 'int' ? INT : FIX
      node.opcode = ARITH_OPCODES[kind][op]
      if ((op === '/' || op === '%') && node.right.cv === 0) {
        if (this.skippedDepth > 0) return node
        if (this.constDepth > 0) {
          this.error('E_CONST', node.right, 'division by zero in a constant expression')
          node.type = ERROR
        } else {
          this.warn('W_DIV_ZERO', node.right, 'this divides by zero and will stop the program with a DIV_ZERO fault')
        }
        return node
      }
      return this.fold(node)
    }

    // comparisons
    const ordering = op !== '==' && op !== '!='
    if (isNumeric(lt) && isNumeric(rt)) {
      this.unifyNumeric(node)
    } else if (ordering) {
      const side = isNumeric(lt) ? node.right : node.left
      return fail(side, `'${op}' compares numbers (int or fix), but this is ${describeType(side.type)}`)
    } else if (!sameType(lt, rt) || !isScalar(lt)) {
      let hint = ''
      if (lt.k === 'bool' && isNumeric(rt)) hint = `; a bool is already true or false, so test it directly (or use int(...) to get 0 or 1)`
      else if (isNumeric(lt) && rt.k === 'bool') hint = `; a bool is already true or false, so test it directly (or use int(...) to get 0 or 1)`
      else if (lt.k === 'ref' && rt.k === 'ref') hint = '; refs can only be compared when they point at the same struct type'
      return fail(at, `cannot compare ${describeType(lt)} with ${describeType(rt)}${hint}`)
    }
    node.type = BOOL
    node.opcode = CMP_OPCODES[op]
    return this.fold(node)
  }

  /** Give both operands of a numeric operator the same type; returns 'int' or 'fix'. */
  unifyNumeric(node) {
    const lk = node.left.type.k
    const rk = node.right.type.k
    if (lk === 'int' && rk === 'int') return 'int'
    if (lk === 'int') node.left = this.convert(node.left, 'tofix')
    if (rk === 'int') node.right = this.convert(node.right, 'tofix')
    return 'fix'
  }

  fold(node) {
    const a = node.left.cv
    const b = node.right.cv
    if (a === undefined || b === undefined) return node
    if (typeof a === 'number' && typeof b === 'number') {
      const v = foldOp(node.opcode, a, b)
      if (v !== undefined) node.cv = v
    } else if (node.opcode === 'EQ' || node.opcode === 'NE') {
      // 04-wick.md §3: "A string literal is a constant expression of type `str`", and §5:
      // `==` on two strs "compares addresses". Equal literals share one address, so the
      // comparison of two constant strings is known here. A literal is never at address
      // 0, so it never equals nil (the number 0 on the other side).
      const same = typeof a === 'object' && typeof b === 'object' && a.str === b.str
      node.cv = (node.opcode === 'EQ') === same ? 1 : 0
    }
    return node
  }

  /** Wrap a node in an explicit conversion: 'tofix' (int → fix) or 'floor' (fix → int). */
  convert(node, op) {
    const out = { kind: 'Convert', op, expr: node, type: op === 'tofix' ? FIX : INT, line: node.line, col: node.col }
    if (typeof node.cv === 'number') {
      if (op === 'tofix') {
        if (node.cv < -32768 || node.cv > 32767) {
          this.warn('W_OVERFLOW', node, `${node.cv} does not fit in a fix (-32768 to 32767) and will wrap around`)
        }
        out.cv = node.cv << 16
      } else out.cv = node.cv >> 16
    }
    return out
  }

  /**
   * Make `node` fit a place that wants type `to`: an int becomes a fix implicitly, nil
   * becomes the null value of a str or ref type, anything else must match.
   * `message(from)` words the E_TYPE error.
   */
  coerce(node, to, message) {
    const from = node.type
    if (isError(from) || isError(to) || sameType(from, to)) return node
    if (from.k === 'int' && to.k === 'fix') return this.convert(node, 'tofix')
    if (from.k === 'nil' && (to.k === 'str' || to.k === 'ref')) {
      node.type = to
      return node
    }
    this.error('E_TYPE', node, message(from) + conversionHint(from, to))
    return node
  }

  // --- calls ---------------------------------------------------------------

  call(node) {
    const name = node.name
    if (INTRINSIC_NAMES.has(name)) return this.intrinsic(node)
    const builtin = BUILTIN_FUNCTIONS.get(name)
    const fn = builtin ? null : this.funcs.get(name)
    if (this.constDepth > 0 && (builtin || fn)) {
      // still look inside the arguments for unrelated mistakes, but quietly
      this.error(
        'E_CONST',
        node,
        `a call to '${name}' cannot be part of a constant expression, because functions only run when the program runs`
      )
      node.type = ERROR
      return node
    }
    if (builtin) return this.sysCall(node, builtin)
    node.args = node.args.map((a) => this.value(a, true))
    if (!fn) {
      let hint
      if (HIDDEN_NAMES.has(name)) hint = `; call ${HIDDEN_NAMES.get(name)}(...) instead, it picks the right variant from the type of its first argument`
      else if (this.lookupQuiet(name)) hint = `; '${name}' is a variable, not a function`
      else hint = didYouMean(name, [...this.funcs.keys(), ...BUILTIN_FUNCTIONS.keys(), ...INTRINSIC_NAMES])
      this.error('E_UNDEFINED', node, `unknown function '${name}'${hint}`)
      node.type = ERROR
      return node
    }
    if (fn.broken || !fn.params) {
      node.type = ERROR
      return node
    }
    node.call = 'user'
    node.fn = fn
    node.type = fn.ret
    const want = fn.params.length
    if (node.args.length !== want) {
      const sig = `${name}(${fn.params.map((p) => `${p.name}: ${typeName(p.type)}`).join(', ')})`
      this.error('E_ARGS', node, `${name} takes ${plural(want, 'argument')}, but ${node.args.length === 0 ? 'none were' : node.args.length === 1 ? '1 was' : `${node.args.length} were`} given; it is declared as ${sig}`)
      return node
    }
    node.args = node.args.map((arg, i) => {
      const p = fn.params[i]
      return this.coerce(arg, p.type, (from) => `argument ${i + 1} of ${name} ('${p.name}') must be ${describeType(p.type)}, but this is ${describeType(from)}`)
    })
    return node
  }

  lookupQuiet(name) {
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      if (this.scopes[i].names.has(name)) return true
    }
    return this.values.has(name)
  }

  sysCall(node, builtin) {
    const name = builtin.name
    const args = node.args.map((a) => this.value(a, true))
    node.args = args
    let sys = builtin.variants[0]
    const resultOf = (s, allInt) =>
      s.returns === 'void' ? VOID : s.returns === 'int' ? INT : s.returns === 'fix' ? FIX : s.returns === 'bool' ? BOOL : allInt ? INT : FIX
    node.type = resultOf(sys, true)

    if (builtin.overloaded && args.length > 0) {
      const first = args[0].type
      if (isError(first)) return node
      const k = first.k === 'bool' && BOOL_AS_INT.has(name) ? 'int' : first.k
      const match = builtin.variants.find((v) => v.overload === k)
      if (!match) {
        const kinds = builtin.variants.map((v) => v.overload)
        const list = `${kinds.slice(0, -1).map((x) => (x === 'int' ? 'an int' : `a ${x}`)).join(', ')} or ${kinds[kinds.length - 1] === 'int' ? 'an int' : `a ${kinds[kinds.length - 1]}`}`
        const hint =
          first.k === 'bool' ? '; use int(...) to turn a bool into 0 or 1'
          : first.k === 'ref' ? '; pass one of its fields instead'
          : first.k === 'nil' ? `; nil has no type of its own, so ${name} cannot tell which of them is meant` : ''
        this.error('E_TYPE', args[0], `the first argument of ${name} must be ${list}, but this is ${describeType(first)}${hint}`)
        return node
      }
      sys = match
      node.type = resultOf(sys, true)
    }

    const min = minArgs(sys)
    const max = sys.params.length
    if (args.length < min || args.length > max) {
      const takes = min === max ? plural(max, 'argument') : `${min} to ${max} arguments`
      const given = args.length === 0 ? 'none were' : args.length === 1 ? '1 was' : `${args.length} were`
      this.error('E_ARGS', node, `${name} takes ${takes}, but ${given} given; the call is ${signature(name, sys)}`)
      return node
    }

    const sameArgs = []
    const out = args.map((arg, i) => {
      const p = sys.params[i]
      const t = arg.type
      if (isError(t)) return arg
      if (builtin.overloaded && i === 0) return arg
      const where = `argument ${i + 1} of ${name} ('${p.name}')`
      switch (p.kind) {
        case 'int':
          return this.coerce(arg, INT, (from) => `${where} must be an int, but this is ${describeType(from)}`)
        case 'bool':
          return this.coerce(arg, BOOL, (from) => `${where} must be a bool, but this is ${describeType(from)}`)
        case 'str':
          return this.coerce(arg, STR, (from) => `${where} must be a str, but this is ${describeType(from)}`)
        case 'fix':
        case 'num':
          if (t.k === 'int') return this.convert(arg, 'tofix')
          if (t.k === 'fix') return arg
          break
        case 'coord':
          if (t.k === 'int') return arg
          if (t.k === 'fix') return this.convert(arg, 'floor')
          break
        case 'same':
          if (isNumeric(t)) {
            sameArgs.push(i)
            return arg
          }
          break
      }
      this.error('E_TYPE', arg, `${where} must be a number (int or fix), but this is ${describeType(t)}${conversionHint(t, INT)}`)
      return arg
    })
    const allInt = sameArgs.every((i) => out[i].type.k === 'int')
    if (!allInt) {
      for (const i of sameArgs) {
        if (out[i].type.k === 'int') out[i] = this.convert(out[i], 'tofix')
      }
    }
    for (let i = out.length; i < max; i++) {
      const p = sys.params[i]
      const raw = p.kind === 'fix' || p.kind === 'num' ? p.default << 16 : p.default | 0
      out.push({ kind: 'Int', value: raw, type: INT, cv: raw, line: node.line, col: node.col })
    }
    node.args = out
    node.call = 'sys'
    node.sys = sys
    node.type = resultOf(sys, allInt)
    return node
  }

  intrinsic(node) {
    const name = node.name
    node.args = node.args.map((a) => this.value(a))
    if (node.args.length !== 1) {
      this.error('E_ARGS', node, `${name}(...) converts exactly one value, but ${node.args.length === 0 ? 'none were' : `${node.args.length} were`} given`)
      node.type = ERROR
      return node
    }
    const arg = node.args[0]
    const t = arg.type
    if (isError(t)) {
      node.type = ERROR
      return node
    }
    /** A conversion that changes only the type, not the bits. */
    const cast = (expr, type, keepConst) => {
      const out = { kind: 'Cast', expr, type, line: node.line, col: node.col }
      if (keepConst && typeof expr.cv === 'number') out.cv = expr.cv
      return out
    }
    const bad = (accepts) => {
      this.error('E_TYPE', arg, `${name}(...) converts ${accepts}, but this is ${describeType(t)}`)
      node.type = ERROR
      return node
    }
    switch (name) {
      case 'int':
        if (t.k === 'fix') return cast(this.convert(arg, 'floor'), INT, true)
        if (t.k === 'int' || t.k === 'bool') return cast(arg, INT, true)
        return bad('a fix or a bool to an int')
      case 'fix':
        if (t.k === 'int') return cast(this.convert(arg, 'tofix'), FIX, true)
        if (t.k === 'fix') return cast(arg, FIX, true)
        return bad('an int to a fix')
      default: {
        if (this.constDepth > 0) {
          this.error('E_CONST', node, `${name}(...) cannot be used in a constant expression; only the casts int(...) and fix(...) can`)
          node.type = ERROR
          return node
        }
        if (name === 'bits') {
          if (t.k === 'int') return cast(this.convert(arg, 'tofix'), INT, false)
          if (t.k === 'fix') return cast(arg, INT, false)
          return bad('a fix to its raw bits')
        }
        if (name === 'from_bits') {
          if (t.k === 'int') return cast(arg, FIX, false)
          return bad('an int holding raw bits to a fix')
        }
        // an intrinsic added to the table that this compiler does not know yet
        this.error('E_UNDEFINED', node, `the built-in '${name}' is not supported by this compiler`)
        node.type = ERROR
        return node
      }
    }
  }
}

/** A short source-like rendering of a place expression for messages. */
function exprText(node) {
  switch (node.kind) {
    case 'Ident':
      return `'${node.name}'`
    case 'Field':
      return `'${plainText(node)}'`
    case 'Index':
      return `'${plainText(node)}'`
    case 'Call':
      return `the result of ${node.name}(...)`
    default:
      return 'this value'
  }
}

function plainText(node) {
  switch (node.kind) {
    case 'Ident':
      return node.name
    case 'Field':
      return `${plainText(node.base)}.${node.name}`
    case 'Index':
      return `${plainText(node.base)}[…]`
    case 'Call':
      return `${node.name}(…)`
    default:
      return '…'
  }
}

function describeExprKind(node) {
  switch (node.kind) {
    case 'Int':
    case 'Fix':
      return 'a number'
    case 'Str':
      return 'a string'
    case 'Bool':
      return node.value ? 'true' : 'false'
    case 'Nil':
      return 'nil'
    case 'Call':
    case 'Cast':
    case 'Convert':
      return `the result of a call`
    default:
      return 'the result of an expression'
  }
}

function describeTarget(target, stored) {
  const t = typeName(stored)
  switch (target.kind) {
    case 'Ident':
      return `${t} variable '${target.name}'`
    case 'Field':
      return `${t} field '${target.name}'`
    case 'Index':
      return `${t} element of ${exprText(target.base)}`
    default:
      return `${t} target`
  }
}

/**
 * Check a parsed program.
 * @param {{ decls: object[] }} ast from parse(); annotated in place
 * @returns {{
 *   errors: import('./lexer.js').Diagnostic[], warnings: import('./lexer.js').Diagnostic[],
 *   functions: object[], globals: object[], consts: object[], structs: object[],
 *   dataInit: object[], strings: StringTable, globalsSize: number, funcs: Map<string, object>,
 * }}
 */
export function check(ast) {
  const c = new Checker()
  c.checkProgram(ast)
  return {
    errors: c.errors,
    warnings: c.warnings,
    functions: c.functions,
    funcs: c.funcs,
    globals: c.globals,
    consts: c.consts,
    structs: c.structs,
    dataInit: c.dataInit,
    strings: c.strings,
    globalsSize: c.globalsSize,
  }
}
