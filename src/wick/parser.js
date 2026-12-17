// Wick parser: tokens → syntax tree (grammar in docs/spec/04-wick.md §9).
//
// Recursive descent with error recovery: a syntax error abandons the statement or
// declaration it is in, the parser skips to a safe point and carries on, so several
// independent mistakes are reported in one run. Never throws.

import { ASSIGN_OPS } from './lexer.js'

/**
 * Every node has `kind`, `line` and `col` (1-based position of its first token).
 *
 * Declarations: Const, Var, Struct, Fn. A declaration whose name could be read but
 * whose body could not has `broken: true`; the checker still registers the name so
 * that uses of it do not produce follow-on errors.
 *
 * Statements: Let, Assign, If, While, Loop, For, Break, Continue, Return, Block, ExprStmt.
 * Expressions: Int, Fix, Str, Bool, Nil, Ident, Call, Unary, Binary, Index, Field, Error.
 * Types: Type { base: 'int'|'fix'|'bool'|'byte'|'str'|'ref'|'named', name?, size? }.
 *
 * @typedef {object} Node
 * @property {string} kind
 * @property {number} line
 * @property {number} col
 */

/** Deepest nesting of blocks and expressions the parser accepts. */
const MAX_DEPTH = 200

const CMP_OPS = new Set(['==', '!=', '<', '<=', '>', '>='])
const TYPE_KEYWORDS = new Set(['int', 'fix', 'bool', 'byte', 'str'])
const STATEMENT_START = new Set(['let', 'if', 'while', 'loop', 'for', 'break', 'continue', 'return'])

/** Internal control flow for error recovery; never escapes parse(). */
class ParseError {
  constructor(fatal = false) {
    this.fatal = fatal
  }
}

/** Describe a token for an error message. */
export function describeToken(tok) {
  switch (tok.t) {
    case 'eof':
      return 'the end of the file'
    case 'nl':
      return tok.v === ';' ? `';'` : 'the end of the line'
    case 'int':
      return tok.char ? 'a character literal' : `the number ${tok.text ?? tok.v}`
    case 'fix':
      return `the number ${tok.text ?? tok.v}`
    case 'str':
      return 'a string'
    case 'kw':
      return `the keyword '${tok.v}'`
    case 'id':
      return `the name '${tok.v}'`
    default:
      return `'${tok.v}'`
  }
}

class Parser {
  /**
   * @param {import('./lexer.js').Token[]} tokens
   * @param {Set<number>} badLines lines with lexical errors; syntax errors there are not repeated
   */
  constructor(tokens, badLines) {
    this.tokens = tokens
    this.badLines = badLines
    this.pos = 0
    this.depth = 0
    /** @type {import('./lexer.js').Diagnostic[]} */
    this.errors = []
    /** A statement that failed part-way but whose name is known (see parseLet). */
    this.partial = null
    /** The token at which a missing '}' was last reported. */
    this.unclosedAt = null
  }

  // --- token helpers -------------------------------------------------------

  peek() {
    return this.tokens[this.pos]
  }

  next() {
    const tok = this.tokens[this.pos]
    if (tok.t !== 'eof') this.pos++
    return tok
  }

  isOp(v, tok = this.peek()) {
    return tok.t === 'op' && tok.v === v
  }

  isKw(v, tok = this.peek()) {
    return tok.t === 'kw' && tok.v === v
  }

  /** True if the token at `pos` is the first one on its source line. */
  startsLine(pos) {
    return pos === 0 || this.tokens[pos - 1].line < this.tokens[pos].line
  }

  acceptOp(v) {
    if (this.isOp(v)) return this.next()
    return null
  }

  /** Record a diagnostic without abandoning the current construct. */
  report(tok, message, code = 'E_SYNTAX') {
    if (code === 'E_SYNTAX' && this.badLines.has(tok.line)) return
    this.errors.push({ code, message, line: tok.line, col: tok.col })
  }

  /** Record a diagnostic and abandon the current statement or declaration. */
  fail(tok, message) {
    this.report(tok, message)
    throw new ParseError()
  }

  expectOp(v, context) {
    const tok = this.peek()
    if (this.isOp(v, tok)) return this.next()
    let hint = ''
    if (v === '{' && tok.t === 'nl' && this.isOp('{', this.tokens[this.pos + 1])) {
      hint = `; the '{' must be on the same line, because a new line ends the statement`
    }
    return this.fail(tok, `expected '${v}' ${context}, but found ${describeToken(tok)}${hint}`)
  }

  /** Read an identifier that names something; `what` completes "expected …". */
  expectName(what) {
    const tok = this.peek()
    if (tok.t === 'id') return this.next()
    if (tok.t === 'kw') {
      return this.fail(
        tok,
        `expected ${what}, but '${tok.v}' is a keyword and cannot be used as a name; pick a different name`
      )
    }
    return this.fail(tok, `expected ${what}, but found ${describeToken(tok)}`)
  }

  enter(tok) {
    if (++this.depth > MAX_DEPTH) {
      this.report(tok, `this code is nested more than ${MAX_DEPTH} levels deep; split it into smaller pieces`, 'E_LIMIT')
      throw new ParseError(true)
    }
  }

  leave() {
    this.depth--
  }

  // --- program and declarations --------------------------------------------

  parseProgram() {
    const decls = []
    for (;;) {
      const tok = this.peek()
      if (tok.t === 'eof') break
      if (tok.t === 'nl') {
        this.next()
        continue
      }
      const start = this.pos
      try {
        this.parseTopDecl(decls)
      } catch (e) {
        if (!(e instanceof ParseError)) throw e
        if (e.fatal) break
        this.depth = 0
        if (this.pos === start) this.next()
        this.syncTop()
      }
    }
    return { kind: 'Program', decls, line: 1, col: 1 }
  }

  /** Skip to the next thing that looks like the start of a top-level declaration. */
  syncTop() {
    let depth = 0
    for (;;) {
      const tok = this.peek()
      if (tok.t === 'eof') return
      if (this.isKw('fn', tok) || this.isKw('struct', tok)) return
      if (depth === 0 && (this.isKw('const', tok) || this.isKw('var', tok))) {
        const prev = this.tokens[this.pos - 1]
        if (this.startsLine(this.pos) || prev.t === 'nl' || this.isOp('}', prev)) return
      }
      if (this.isOp('{', tok)) depth++
      else if (this.isOp('}', tok) && depth > 0) depth--
      this.next()
    }
  }

  parseTopDecl(decls) {
    const tok = this.peek()
    if (tok.t === 'kw') {
      switch (tok.v) {
        case 'const':
          this.parseConst(decls)
          this.endOfDeclaration()
          return
        case 'var':
          this.parseVar(decls)
          this.endOfDeclaration()
          return
        case 'struct':
          this.parseStruct(decls)
          return
        case 'fn':
          this.parseFn(decls)
          return
        case 'let':
          this.fail(
            tok,
            `'let' declares a local and only works inside a function; use 'var' for a global or 'const' for a constant`
          )
      }
    }
    if (this.isOp('}', tok)) {
      this.fail(tok, `this '}' does not close anything; remove it (or check for a missing '{' above)`)
    }
    this.fail(
      tok,
      `expected a declaration (const, var, struct or fn), but found ${describeToken(tok)}; statements must be inside a function`
    )
  }

  endOfDeclaration() {
    const tok = this.peek()
    if (tok.t === 'nl') {
      this.next()
      return
    }
    if (tok.t === 'eof') return
    this.fail(
      tok,
      `expected the end of the declaration, but found ${describeToken(tok)}; put each declaration on its own line (or separate them with ';')`
    )
  }

  parseConst(decls) {
    this.next() // const
    const name = this.expectName('a name for the constant after const')
    const node = { kind: 'Const', name: name.v, line: name.line, col: name.col, type: null, init: null, broken: true }
    decls.push(node)
    if (this.acceptOp(':')) node.type = this.parseType()
    const tok = this.peek()
    if (!this.isOp('=', tok)) {
      this.fail(tok, `a constant needs a value: expected '=' after 'const ${name.v}', but found ${describeToken(tok)}`)
    }
    this.next()
    node.init = this.parseExpr()
    node.broken = false
  }

  parseVar(decls) {
    this.next() // var
    const name = this.expectName('a name for the variable after var')
    const node = {
      kind: 'Var',
      name: name.v,
      line: name.line,
      col: name.col,
      type: null,
      init: null,
      arrayInit: null,
      broken: true,
    }
    decls.push(node)
    if (this.acceptOp(':')) node.type = this.parseType()
    if (this.acceptOp('=')) {
      if (this.isOp('[')) node.arrayInit = this.parseArrayInit()
      else node.init = this.parseExpr()
    } else if (!node.type) {
      this.fail(
        this.peek(),
        `'var ${name.v}' needs a type or a value: write 'var ${name.v} = 0' or 'var ${name.v}: int'`
      )
    }
    node.broken = false
  }

  parseArrayInit() {
    const open = this.next() // [
    const items = []
    while (!this.isOp(']')) {
      items.push(this.parseExpr())
      if (this.acceptOp(',')) continue
      if (!this.isOp(']')) {
        this.fail(this.peek(), `expected ',' or ']' in the list of values, but found ${describeToken(this.peek())}`)
      }
    }
    this.next() // ]
    return { kind: 'ArrayInit', items, line: open.line, col: open.col }
  }

  parseStruct(decls) {
    this.next() // struct
    const name = this.expectName('a name for the struct after struct')
    const node = { kind: 'Struct', name: name.v, line: name.line, col: name.col, fields: [], broken: true }
    decls.push(node)
    this.expectOp('{', `to start the fields of struct ${name.v}`)
    for (;;) {
      while (this.peek().t === 'nl') this.next()
      if (this.acceptOp('}')) break
      const fname = this.expectName(`a field name (or '}' to end struct ${name.v})`)
      this.expectOp(':', `after the field name '${fname.v}' (fields are written 'name: type')`)
      const type = this.parseType()
      node.fields.push({ name: fname.v, type, line: fname.line, col: fname.col })
      const tok = this.peek()
      if (this.isOp(',', tok) || tok.t === 'nl') {
        this.next()
        continue
      }
      if (this.isOp('}', tok)) continue
      this.fail(tok, `expected ',' or a new line between fields, or '}' to end the struct, but found ${describeToken(tok)}`)
    }
    node.broken = false
  }

  parseFn(decls) {
    const kw = this.next() // fn
    const name = this.expectName('a name for the function after fn')
    const node = {
      kind: 'Fn',
      name: name.v,
      line: name.line,
      col: name.col,
      fnLine: kw.line,
      fnCol: kw.col,
      params: [],
      ret: null,
      body: null,
      broken: true,
    }
    decls.push(node)
    this.expectOp('(', `after the function name '${name.v}'`)
    if (!this.isOp(')')) {
      for (;;) {
        const pname = this.expectName(`a parameter name (or ')' to end the parameter list)`)
        this.expectOp(':', `after the parameter name '${pname.v}' (parameters are written 'name: type')`)
        const type = this.parseType()
        node.params.push({ name: pname.v, type, line: pname.line, col: pname.col })
        if (this.acceptOp(',')) continue
        if (this.isOp(')')) break
        this.fail(this.peek(), `expected ',' or ')' in the parameter list, but found ${describeToken(this.peek())}`)
      }
    }
    this.next() // )
    if (this.acceptOp('->')) node.ret = this.parseType()
    else if (this.isOp(':')) {
      this.fail(this.peek(), `a function's result type is written with '->', for example 'fn ${name.v}() -> int'`)
    }
    node.body = this.parseBlock(`to start the body of function ${name.v}`)
    node.broken = false
  }

  parseType() {
    const tok = this.peek()
    let node
    if (tok.t === 'kw' && TYPE_KEYWORDS.has(tok.v)) {
      this.next()
      node = { kind: 'Type', base: tok.v, name: null, size: null, line: tok.line, col: tok.col }
    } else if (this.isKw('ref', tok)) {
      this.next()
      const target = this.expectName('a struct name after ref')
      node = { kind: 'Type', base: 'ref', name: target.v, size: null, line: tok.line, col: tok.col }
    } else if (tok.t === 'id') {
      this.next()
      node = { kind: 'Type', base: 'named', name: tok.v, size: null, line: tok.line, col: tok.col }
    } else {
      this.fail(
        tok,
        `expected a type (int, fix, bool, byte, str, ref Name or a struct name), but found ${describeToken(tok)}`
      )
    }
    if (this.isOp('[')) {
      this.next()
      if (this.isOp(']')) {
        this.fail(this.peek(), `an array type needs its size between the brackets, for example ${typeText(node)}[8]`)
      }
      node.size = this.parseExpr()
      this.expectOp(']', 'after the array size')
      if (this.isOp('[')) {
        this.fail(this.peek(), 'arrays of arrays are not supported; put the inner array in a struct')
      }
    }
    return node
  }

  // --- statements ----------------------------------------------------------

  /** Parse `{ … }`. `context` completes "expected '{' …". */
  parseBlock(context) {
    const open = this.expectOp('{', context)
    this.enter(open)
    const depth = this.depth
    const stmts = []
    let close = null
    for (;;) {
      const tok = this.peek()
      if (tok.t === 'nl') {
        this.next()
        continue
      }
      if (this.isOp('}', tok)) {
        close = this.next()
        break
      }
      if (tok.t === 'eof' || this.isKw('fn', tok) || this.isKw('struct', tok)) {
        // one report is enough when several nested blocks are all left open
        if (this.unclosedAt !== tok) {
          this.unclosedAt = tok
          this.report(
            tok,
            `missing '}' to close the block that starts on line ${open.line}, before ${describeToken(tok)}`
          )
        }
        close = tok
        break
      }
      const start = this.pos
      try {
        this.partial = null
        const stmt = this.parseStatement()
        this.partial = null
        stmts.push(stmt)
        if (!endsWithBlock(stmt)) this.endOfStatement()
      } catch (e) {
        if (!(e instanceof ParseError) || e.fatal) throw e
        this.depth = depth
        if (this.partial) stmts.push(this.partial)
        this.partial = null
        // If the statement broke off right where a new one clearly begins, keep that one.
        const at = this.peek()
        const resumable =
          this.pos > start && at.t === 'kw' && STATEMENT_START.has(at.v) && this.startsLine(this.pos)
        if (!resumable) this.syncStatement()
      }
    }
    this.leave()
    return { kind: 'Block', stmts, line: open.line, col: open.col, endLine: close.line, endCol: close.col }
  }

  endOfStatement() {
    const tok = this.peek()
    if (tok.t === 'nl') {
      this.next()
      return
    }
    if (tok.t === 'eof' || this.isOp('}', tok)) return
    this.report(
      tok,
      `expected the end of the statement, but found ${describeToken(tok)}; put a new line or ';' between statements`
    )
    if (tok.t === 'kw' && STATEMENT_START.has(tok.v)) return
    this.syncStatement()
  }

  /** Skip the rest of a broken statement: to the next line, or to the `}` of its block. */
  syncStatement() {
    let depth = 0
    for (;;) {
      const tok = this.peek()
      if (tok.t === 'eof' || this.isKw('fn', tok) || this.isKw('struct', tok)) return
      if (depth === 0) {
        if (this.isOp('}', tok)) return
        if (tok.t === 'nl') {
          this.next()
          return
        }
      }
      if (this.isOp('{', tok)) depth++
      else if (this.isOp('}', tok)) depth--
      this.next()
    }
  }

  parseStatement() {
    const tok = this.peek()
    if (tok.t === 'kw') {
      switch (tok.v) {
        case 'let':
          return this.parseLet()
        case 'if':
          return this.parseIf()
        case 'while': {
          this.next()
          const cond = this.parseExpr()
          const body = this.parseBlock(`to start the body of the while loop`)
          return { kind: 'While', cond, body, line: tok.line, col: tok.col }
        }
        case 'loop': {
          this.next()
          const body = this.parseBlock(`after loop`)
          return { kind: 'Loop', body, line: tok.line, col: tok.col }
        }
        case 'for':
          return this.parseFor()
        case 'break':
          this.next()
          return { kind: 'Break', line: tok.line, col: tok.col }
        case 'continue':
          this.next()
          return { kind: 'Continue', line: tok.line, col: tok.col }
        case 'return': {
          this.next()
          const after = this.peek()
          let value = null
          if (after.t !== 'nl' && after.t !== 'eof' && !this.isOp('}', after)) value = this.parseExpr()
          return { kind: 'Return', value, line: tok.line, col: tok.col }
        }
        case 'var':
          return this.fail(tok, `'var' declares a global and must be outside functions; use 'let' for a local variable`)
        case 'const':
          return this.fail(tok, `'const' must be declared outside functions; move it to the top of the program`)
        case 'else':
          return this.fail(tok, `this 'else' has no matching 'if'; an else must directly follow the '}' of an if block`)
      }
    }
    if (this.isOp('{', tok)) return this.parseBlock('')
    return this.parseSimpleStatement()
  }

  parseLet() {
    const kw = this.next() // let
    const name = this.expectName('a name for the variable after let')
    const node = { kind: 'Let', name: name.v, line: kw.line, col: kw.col, nameLine: name.line, nameCol: name.col, type: null, init: null }
    // If the rest fails to parse, keep the declaration so later uses of the name are not flagged.
    this.partial = { ...node, init: { kind: 'Error', line: name.line, col: name.col } }
    if (this.acceptOp(':')) node.type = this.parseType()
    if (this.acceptOp('=')) node.init = this.parseExpr()
    else if (!node.type) {
      this.fail(name, `'let ${name.v}' needs a type or a value: write 'let ${name.v} = 0' or 'let ${name.v}: int'`)
    }
    return node
  }

  parseIf() {
    const first = this.parseIfArm()
    let last = first
    while (this.isKw('else')) {
      this.next()
      if (this.isKw('if')) {
        const arm = this.parseIfArm()
        last.else = arm
        last = arm
      } else if (this.isOp('{')) {
        last.else = this.parseBlock('after else')
        break
      } else {
        this.fail(this.peek(), `expected '{' or 'if' after else, but found ${describeToken(this.peek())}`)
      }
    }
    return first
  }

  parseIfArm() {
    const kw = this.next() // if
    const cond = this.parseExpr()
    const then = this.parseBlock(`to start the block of the if`)
    return { kind: 'If', cond, then, else: null, line: kw.line, col: kw.col }
  }

  parseFor() {
    const kw = this.next() // for
    const name = this.expectName('a loop variable name after for')
    if (!this.isKw('in')) {
      this.fail(this.peek(), `expected 'in' after 'for ${name.v}' (a for loop is written 'for ${name.v} in 0..10 { … }'), but found ${describeToken(this.peek())}`)
    }
    this.next()
    const from = this.parseExpr()
    if (!this.isOp('..')) {
      this.fail(this.peek(), `expected '..' between the start and end of the range (for example 0..10), but found ${describeToken(this.peek())}`)
    }
    this.next()
    const to = this.parseExpr()
    let step = null
    if (this.isKw('step')) {
      this.next()
      step = this.parseExpr()
    }
    const body = this.parseBlock(`to start the body of the for loop`)
    return { kind: 'For', name: name.v, nameLine: name.line, nameCol: name.col, from, to, step, body, line: kw.line, col: kw.col }
  }

  /** An assignment or a call used as a statement. */
  parseSimpleStatement() {
    const start = this.peek()
    const expr = this.parseExpr()
    const tok = this.peek()
    if (tok.t === 'op' && ASSIGN_OPS.has(tok.v)) {
      this.next()
      const value = this.parseExpr()
      return { kind: 'Assign', target: expr, op: tok.v, value, line: start.line, col: start.col, opLine: tok.line, opCol: tok.col }
    }
    if (expr.kind !== 'Call') {
      let hint = 'only a function call or an assignment can stand alone as a statement'
      if (expr.kind === 'Binary' && expr.op === '==') hint += ` (to assign, use '=' instead of '==')`
      else if (expr.kind === 'Ident' && this.peek().t === 'id') hint += ` (to declare a variable, start with 'let')`
      this.fail(start, `this expression does nothing; ${hint}`)
    }
    return { kind: 'ExprStmt', expr, line: start.line, col: start.col }
  }

  // --- expressions ---------------------------------------------------------

  parseExpr() {
    return this.parseOr()
  }

  /** Parse a left-associative chain of binary operators from `ops`. */
  binaryLevel(ops, operand) {
    let left = operand.call(this)
    for (;;) {
      const tok = this.peek()
      if (tok.t !== 'op' || !ops.has(tok.v)) return left
      this.next()
      const right = operand.call(this)
      left = { kind: 'Binary', op: tok.v, left, right, line: left.line, col: left.col, opLine: tok.line, opCol: tok.col }
    }
  }

  parseOr() {
    return this.binaryLevel(OR_OPS, this.parseAnd)
  }

  parseAnd() {
    return this.binaryLevel(AND_OPS, this.parseCmp)
  }

  parseCmp() {
    const left = this.parseBitOr()
    const tok = this.peek()
    if (tok.t !== 'op' || !CMP_OPS.has(tok.v)) return left
    this.next()
    const right = this.parseBitOr()
    const again = this.peek()
    if (again.t === 'op' && CMP_OPS.has(again.v)) {
      this.fail(
        again,
        `comparisons cannot be chained; join two comparisons with && (for example 'a < b && b < c'), or add parentheses`
      )
    }
    return { kind: 'Binary', op: tok.v, left, right, line: left.line, col: left.col, opLine: tok.line, opCol: tok.col }
  }

  parseBitOr() {
    return this.binaryLevel(BOR_OPS, this.parseBitXor)
  }

  parseBitXor() {
    return this.binaryLevel(BXOR_OPS, this.parseBitAnd)
  }

  parseBitAnd() {
    return this.binaryLevel(BAND_OPS, this.parseShift)
  }

  parseShift() {
    return this.binaryLevel(SHIFT_OPS, this.parseAdd)
  }

  parseAdd() {
    return this.binaryLevel(ADD_OPS, this.parseMul)
  }

  parseMul() {
    return this.binaryLevel(MUL_OPS, this.parseUnary)
  }

  parseUnary() {
    const tok = this.peek()
    if (tok.t === 'op' && (tok.v === '-' || tok.v === '!' || tok.v === '~' || tok.v === '&')) {
      this.next()
      this.enter(tok)
      const expr = this.parseUnary()
      this.leave()
      return { kind: 'Unary', op: tok.v, expr, line: tok.line, col: tok.col }
    }
    return this.parsePostfix()
  }

  parsePostfix() {
    let node = this.parsePrimary()
    for (;;) {
      const tok = this.peek()
      if (this.isOp('[', tok)) {
        this.next()
        this.enter(tok)
        const index = this.parseExpr()
        this.leave()
        this.expectOp(']', 'to close the index')
        node = { kind: 'Index', base: node, index, line: node.line, col: node.col, opLine: tok.line, opCol: tok.col }
      } else if (this.isOp('.', tok)) {
        this.next()
        const name = this.expectName(`a field name after '.'`)
        node = { kind: 'Field', base: node, name: name.v, line: node.line, col: node.col, nameLine: name.line, nameCol: name.col }
      } else return node
    }
  }

  parsePrimary() {
    const tok = this.peek()
    const at = { line: tok.line, col: tok.col }
    switch (tok.t) {
      case 'int':
        this.next()
        return { kind: 'Int', value: tok.v, ...at }
      case 'fix':
        this.next()
        return { kind: 'Fix', value: tok.v, ...at }
      case 'str':
        this.next()
        return { kind: 'Str', value: tok.v, ...at }
      case 'id':
        this.next()
        if (this.isOp('(')) return this.parseCall(tok)
        return { kind: 'Ident', name: tok.v, ...at }
      case 'kw':
        if (tok.v === 'true' || tok.v === 'false') {
          this.next()
          return { kind: 'Bool', value: tok.v === 'true', ...at }
        }
        if (tok.v === 'nil') {
          this.next()
          return { kind: 'Nil', ...at }
        }
        if (tok.v === 'int' || tok.v === 'fix') {
          this.next()
          if (!this.isOp('(')) {
            this.fail(tok, `'${tok.v}' is a type; to convert a value write ${tok.v}(...)`)
          }
          return this.parseCall(tok)
        }
        if (tok.v === 'bool' || tok.v === 'byte' || tok.v === 'str' || tok.v === 'ref') {
          return this.fail(tok, `'${tok.v}' is a type and cannot be used as a value`)
        }
        if (STATEMENT_START.has(tok.v)) {
          return this.fail(tok, `expected a value, but found the keyword '${tok.v}'; the expression before it is not finished`)
        }
        return this.fail(tok, `expected a value, but found the keyword '${tok.v}' (keywords cannot be used as names)`)
      case 'op':
        if (tok.v === '(') {
          this.next()
          this.enter(tok)
          const inner = this.parseExpr()
          this.leave()
          if (!this.isOp(')')) {
            this.fail(this.peek(), `expected ')' to close the '(' at line ${tok.line}, column ${tok.col}, but found ${describeToken(this.peek())}`)
          }
          this.next()
          return { ...inner, paren: true }
        }
        break
    }
    return this.fail(tok, `expected a value, but found ${describeToken(tok)}`)
  }

  parseCall(nameTok) {
    const open = this.next() // (
    this.enter(open)
    const args = []
    if (!this.isOp(')')) {
      for (;;) {
        if (this.isOp(')')) {
          this.fail(this.peek(), `expected another argument after ',', but found ')'; remove the trailing comma`)
        }
        args.push(this.parseExpr())
        if (this.acceptOp(',')) continue
        if (this.isOp(')')) break
        this.fail(
          this.peek(),
          `expected ',' or ')' in the call to ${nameTok.v}, but found ${describeToken(this.peek())} (is a ')' missing?)`
        )
      }
    }
    this.next() // )
    this.leave()
    return { kind: 'Call', name: nameTok.v, args, line: nameTok.line, col: nameTok.col }
  }
}

const OR_OPS = new Set(['||'])
const AND_OPS = new Set(['&&'])
const BOR_OPS = new Set(['|'])
const BXOR_OPS = new Set(['^'])
const BAND_OPS = new Set(['&'])
const SHIFT_OPS = new Set(['<<', '>>'])
const ADD_OPS = new Set(['+', '-'])
const MUL_OPS = new Set(['*', '/', '%'])

function endsWithBlock(stmt) {
  return (
    stmt.kind === 'If' ||
    stmt.kind === 'While' ||
    stmt.kind === 'Loop' ||
    stmt.kind === 'For' ||
    stmt.kind === 'Block'
  )
}

function typeText(node) {
  if (node.base === 'ref') return `ref ${node.name}`
  if (node.base === 'named') return node.name
  return node.base
}

/**
 * Parse a token list (from lex()) into a syntax tree.
 * @param {import('./lexer.js').Token[]} tokens
 * @param {Set<number>} [badLines] lines that already have a lexical error
 * @returns {{ ast: Node & { decls: Node[] }, errors: import('./lexer.js').Diagnostic[] }}
 */
export function parse(tokens, badLines = new Set()) {
  const parser = new Parser(tokens, badLines)
  const ast = parser.parseProgram()
  return { ast, errors: parser.errors }
}
