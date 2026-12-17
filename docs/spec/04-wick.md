# 04 — The Wick language

Wick is the language Lantern games are written in. It is small, statically typed and
compiled straight to Lantern bytecode. There is no heap and no garbage collector: all
data is either a global (fixed address in RAM) or a local (a cell on the CPU stack).

```wick
const MAX = 16

struct Spark { x: fix, y: fix, vy: fix, alive: bool }

var sparks: Spark[MAX]
var score = 0

fn spawn(x: fix, y: fix) {
  for i in 0..MAX {
    let s = &sparks[i]
    if !s.alive {
      s.x = x
      s.y = y
      s.vy = -1.5
      s.alive = true
      return
    }
  }
}

fn update() {
  if pressed(BTN_A) { spawn(96, 120) }
  for i in 0..MAX {
    let s = &sparks[i]
    if s.alive {
      s.y += s.vy
      if s.y < 0 { s.alive = false; score += 1 }
    }
  }
}

fn draw() {
  clear(0)
  for i in 0..MAX {
    if sparks[i].alive { plot(sparks[i].x, sparks[i].y, 6) }
  }
  print(score, 2, 2, 5)
}
```

## 1. Lexical structure

- Source is ASCII. Whitespace is spaces, tabs, carriage returns and newlines.
- Comments: `// to end of line` and `/* block */` (block comments do not nest).
- Identifiers: `[A-Za-z_][A-Za-z0-9_]*`, case-sensitive.
- Keywords (reserved everywhere): `const var struct fn let if else while loop for in
  step break continue return true false nil int fix bool byte str ref`.
- Integer literals: decimal `123`, hex `0xFF`, binary `0b1010`. Underscores are allowed
  between digits (`1_000`). Values up to `0xFFFFFFFF` are accepted and wrap to a signed
  32-bit value; larger is an `E_CONST` error.
- Fix literals: digits, a dot, digits (`1.5`, `0.25`). Raw value is
  `round(value × 65536)`. A value of 32768 or more is an `E_CONST` error.
- Character literals: `'A'` is the `int` 65. Escapes as in strings.
- String literals: `"..."`, characters with codes 32–126, plus the escapes `\n`, `\t`,
  `\\`, `\"`, `\'`. Strings cannot span lines.
- Operators and punctuation:
  `+ - * / % & | ^ ~ << >> == != < <= > >= && || ! = += -= *= /= %= &= |= ^= <<= >>=
  ( ) [ ] { } , : ; . .. -> &`

### Newlines

Statements end at a newline or a `;`. A newline is **ignored** (it does not end a
statement) when:

- it is inside `( … )` or `[ … ]`; or
- the previous token is a binary or assignment operator, `,`, `(`, `[`, `{`, `:`, `->`,
  `..`, or one of the keywords `else in step`; or
- the next token (after any further newlines and comments) is `else`.

So an `else` may start a new line after the closing `}` of the `if` block. A statement
that ends with a block (`if`, `while`, `loop`, `for`, a bare block) needs no terminator,
and the last statement before a `}` needs none either.

## 2. Types

| Type      | Size in RAM | Values                                                      |
|-----------|-------------|-------------------------------------------------------------|
| `int`     | 4           | 32-bit signed integer                                       |
| `fix`     | 4           | 16.16 fixed point                                           |
| `bool`    | 1           | `true` (1) or `false` (0)                                   |
| `byte`    | 1           | 0–255; **storage only** (see below)                         |
| `str`     | 4           | address of a NUL-terminated ASCII string                    |
| `ref S`   | 4           | address of a value of struct type `S`                       |
| `S`       | sum of fields | a struct declared with `struct S { … }`                   |
| `T[N]`    | N × size(T) | fixed-size array; `T` is any type above except an array     |

- **Scalar types** are `int`, `fix`, `bool`, `str` and `ref S`. Locals, parameters and
  return values must be scalar. On the CPU stack every scalar is one cell.
- `byte` may be used for globals, struct fields and array elements. Reading a `byte`
  gives an `int`; writing one stores the low 8 bits of an `int`.
- Structs and arrays exist only as globals (or inside other globals). They cannot be
  assigned, passed or returned as a whole; use `ref`.
- A struct may contain arrays and other structs, but not itself (directly or
  indirectly).
- A `str` or `ref` whose value is 0 is "null", written **`nil`**. `nil` is a keyword
  and a constant expression. It has no type of its own: it may appear only where a
  `str` or `ref S` is expected — as the value of an assignment, initialiser, argument
  or `return`, and as one side of `==` / `!=` whose other side is a `str` or `ref`.
  Anywhere else (`let x = nil`, `nil == nil`, `nil + 1`) it is `E_TYPE`. The string
  syscalls treat a null `str` as the empty string. Reading or writing through a null
  `ref` is not checked.

## 3. Declarations

A program is a sequence of top-level declarations. Order matters only at top level:

- **Inside function bodies and function signatures** every top-level declaration of
  the program is visible, wherever it is in the file: functions, constants, globals
  and structs may be used before they are declared.
- **At top level** — constant expressions (the values of `const` and `var`, array
  sizes) and the types of globals and struct fields — a constant or struct must be
  declared earlier in the file (`E_UNDEFINED` otherwise). The one exception is
  `ref S`, which may name any struct of the program, so that structs can refer to
  each other.

```
const NAME = constexpr              // type inferred: int, fix or bool
const NAME: type = constexpr
var name: type                      // zero-initialised
var name: type = constexpr          // scalar or byte
var name = constexpr                // type inferred (int, fix, bool or str)
var name: T[N] = [c0, c1, …]        // array of int/fix/bool/byte/str; missing elements are zero
struct Name { field: type, field: type, … }   // fields separated by commas and/or newlines
fn name(p1: type, p2: type) -> type { … }     // "-> type" omitted: no result
```

- Array sizes `N` are constant `int` expressions, at least 1.
- **Constant expressions** may use literals, earlier constants, the built-in constants,
  the operators of §5, and the casts `int(…)`, `fix(…)`. They are evaluated at compile
  time with exactly the run-time semantics. A string literal is a constant expression
  of type `str`. Errors (division by zero, …) are `E_CONST`.
- **Layout**: globals are placed in declaration order starting at address `0x8000`,
  packed with no padding. String literal bytes are placed after the last global.
  Struct fields are packed in declaration order.

Three functions are special — the **entries**: `init()`, `update()`, `draw()`. Each is
optional, must take no parameters and return nothing (`E_ENTRY` otherwise).

### Names

There are three separate namespaces:

- **functions**: user functions and built-in functions (`05-syscalls.md`). A user
  function may not reuse a built-in function's name (`E_REDEFINED`).
- **values**: constants, globals, parameters and locals. Built-in constants cannot be
  redeclared at top level. A parameter or local may shadow any global or constant, and a
  local in an inner block may shadow one from an outer block. Declaring the same name
  twice in the same scope is `E_REDEFINED` (parameters share the function body's
  outermost scope).
- **types**: struct names.

Because the namespaces are separate, `let tile = tile(x, y)` is legal.

Built-in constants: `BTN_LEFT = 0`, `BTN_RIGHT = 1`, `BTN_UP = 2`, `BTN_DOWN = 3`,
`BTN_A = 4`, `BTN_B = 5`, `BTN_START = 6`, `SCREEN_W = 192`, `SCREEN_H = 128`.

## 4. Statements

```
let x = expr                 // new local; type inferred from expr
let x: type = expr           // with conversion as for assignment
let x: type                  // zero-initialised
target = expr
target op= expr              // op is one of + - * / % & | ^ << >>
if cond { … } else if cond { … } else { … }
while cond { … }
loop { … }                   // forever, until break/return
for i in a..b { … }          // i = a, a+1, … while i < b
for i in a..b step k { … }   // k is a non-zero constant int; for k < 0 runs while i > b
break
continue
return                       // in a function with no result
return expr
name(args)                   // a call used as a statement
{ … }                        // a nested block (new scope)
```

- Conditions must be `bool`.
- A **target** is a local, parameter or global variable, optionally followed by any
  number of `[index]` and `.field` steps, and must end at a scalar or `byte`.
  A target may also start from any expression of type `ref S` (for example a function
  call) followed by at least one `.field` step: `pick(2).hp = 30`.
  Anything else — a constant, a literal, a call result — is not a target (`E_LVALUE`).
- `x op= e` means `x = x op e` except that the target's address is computed once.
- In `for`, `a` and then `b` are evaluated once before the loop. `i` is a new `int`
  local scoped to the loop; `continue` goes to the increment.
- An expression statement must be a function call (`E_SYNTAX` otherwise).
- Falling off the end of a function that has a result returns the zero value.
- `return expr` in a function with no result, and a bare `return` in a function that
  has one, are `E_TYPE`.
- `break`/`continue` outside a loop: `E_CONTROL`.
- A `step` that is not a constant `int`, or is zero, is `E_CONST`. An array size that
  is not a constant `int` of at least 1 is `E_CONST`.
- A local, parameter or result declared with a non-scalar type (including `byte`) is
  `E_TYPE`.

## 5. Expressions

Precedence, lowest first; all binary operators are left-associative, except that
comparison operators do not chain (`a < b < c` is `E_SYNTAX`):

| Level | Operators                  | Operands → result                               |
|-------|----------------------------|-------------------------------------------------|
| 1     | `\|\|`                     | bool, bool → bool (short-circuit)               |
| 2     | `&&`                       | bool, bool → bool (short-circuit)               |
| 3     | `== != < <= > >=`          | see below → bool                                |
| 4     | `\|`                       | int, int → int                                  |
| 5     | `^`                        | int, int → int                                  |
| 6     | `&`                        | int, int → int                                  |
| 7     | `<< >>`                    | int, int → int (`>>` is arithmetic)             |
| 8     | `+ -`                      | numeric                                         |
| 9     | `* / %`                    | numeric                                         |
| 10    | unary `- ! ~ &`            | `-` numeric; `!` bool; `~` int; `&` see §6      |
| 11    | postfix `f(…)` `a[i]` `s.f`|                                                 |

Note that comparisons bind *looser* than the bitwise operators, so
`flags & 4 == 0` means `(flags & 4) == 0`.

**Numeric rules.** `int` and `fix` are the numeric types. For `+ - * / %` and the
ordering comparisons: if both operands are `int` the operation is the integer one and
the result is `int` (`/` truncates toward zero, `%` takes the sign of the left operand);
otherwise any `int` operand is converted to `fix` and the result is `fix` (`*` is
`MULF`, `/` is `DIVF`, `%` is `MOD` on raw values).

`==` and `!=` accept two numeric operands (with the same conversion), two `bool`s, two
`str`s (compares addresses) or two `ref`s to the same struct type.

**Conversions.** `int` converts to `fix` implicitly wherever a `fix` is expected
(assignment, arguments, `return`, mixed arithmetic). Nothing else is implicit:

- `int(e)`: `fix` → floor; `bool` → 0 or 1; `int` → unchanged.
- `fix(e)`: `int` → fix; `fix` → unchanged.
- `bits(e)`: the raw 32-bit pattern of a `fix`, as an `int`. `from_bits(e)`: the reverse.
- Built-in functions have their own argument rules (`05-syscalls.md`): for example
  coordinate arguments accept `int` or `fix` and floor a `fix` automatically.

A type error is `E_TYPE`. Calling a function with the wrong number of arguments is
`E_ARGS`. Using the result of a function that has none is `E_TYPE`.

**Evaluation order** is left to right: left operand before right operand, arguments in
order, a target's address before the assigned value.

## 6. Arrays, structs and refs

- `a[i]`: `i` must be `int`. Every index is bounds-checked at run time (a `BOUNDS`
  fault) unless the compiler is asked to omit checks.
- `s.f`: field access on a struct value or on a `ref` (automatically dereferenced).
- `&target`: the address of a struct-typed target, of type `ref S`. Example:
  `let e = &enemies[i]`, then `e.hp -= 1`.
- Refs can be stored in variables (including globals and struct fields), passed,
  returned and compared with `==`/`!=`. There is no pointer arithmetic.

## 7. Compilation model

What the compiler must guarantee (how it does so is its own business):

- Every function begins by reserving its locals (`ENTER`) and ends with a `RET`; a
  function with no result returns 0, and call statements `DROP` the returned cell.
- Parameters are local slots `0 … n−1`. At most 255 local slots per function, counting
  parameters, `let`s and compiler temporaries (`E_LIMIT`).
- Code larger than 65,536 bytes or data larger than 32,768 bytes is `E_LIMIT`.
- Built-in calls compile to `SYS id` with every argument pushed in order (defaults
  filled in), except the intrinsics `int`, `fix`, `bits`, `from_bits`, which compile to
  inline instructions.
- The compiler may optimise (constant folding, etc.) as long as observable behaviour is
  unchanged. It must not remove loops or calls whose only effect is to consume cycles.

## 8. Diagnostics

Every diagnostic has a `code`, a human-readable `message`, and a 1-based `line` and
`col` pointing at the offending token. Messages should say what was expected and what
was found, in plain words, and suggest the fix when it is obvious (for example: *"cannot
assign fix to int variable 'lives'; wrap the value in int(...) to round it down"*).

| Code          | Meaning                                                             |
|---------------|---------------------------------------------------------------------|
| `E_SYNTAX`    | The source does not match the grammar                               |
| `E_UNDEFINED` | Unknown variable, function, type or field                           |
| `E_REDEFINED` | Name declared twice (or clashes with a built-in)                    |
| `E_TYPE`      | Type mismatch                                                       |
| `E_ARGS`      | Wrong number of arguments                                           |
| `E_CONST`     | Not a constant expression, or a constant is out of range / invalid  |
| `E_LVALUE`    | Assignment to something that cannot be assigned                     |
| `E_CONTROL`   | `break`/`continue` outside a loop                                   |
| `E_ENTRY`     | `init`/`update`/`draw` declared with parameters or a result         |
| `E_LIMIT`     | A machine limit was exceeded                                        |

The compiler reports as many independent errors as it reasonably can, in source order,
and never throws on bad input.

## 9. Grammar

`NL` is a significant newline or `;`. `{ x }` is repetition, `[ x ]` is optional.

```
program     = { NL | topdecl }
topdecl     = constdecl | vardecl | structdecl | fndecl
constdecl   = "const" IDENT [ ":" type ] "=" expr
vardecl     = "var" IDENT [ ":" type ] [ "=" ( expr | arrayinit ) ]
arrayinit   = "[" [ expr { "," expr } [ "," ] ] "]"
structdecl  = "struct" IDENT "{" [ field { ( "," | NL ) field } ] [ "," ] "}"
field       = IDENT ":" type
type        = basetype [ "[" expr "]" ]
basetype    = "int" | "fix" | "bool" | "byte" | "str" | "ref" IDENT | IDENT
fndecl      = "fn" IDENT "(" [ param { "," param } ] ")" [ "->" type ] block
param       = IDENT ":" type
block       = "{" { NL | stmt } "}"
stmt        = "let" IDENT [ ":" type ] [ "=" expr ]
            | "if" expr block { "else" "if" expr block } [ "else" block ]
            | "while" expr block
            | "loop" block
            | "for" IDENT "in" expr ".." expr [ "step" expr ] block
            | "break" | "continue" | "return" [ expr ]
            | block
            | expr [ assignop expr ]
assignop    = "=" | "+=" | "-=" | "*=" | "/=" | "%=" | "&=" | "|=" | "^=" | "<<=" | ">>="
expr        = or
or          = and { "||" and }
and         = cmp { "&&" cmp }
cmp         = bor [ ( "==" | "!=" | "<" | "<=" | ">" | ">=" ) bor ]
bor         = bxor { "|" bxor }
bxor        = band { "^" band }
band        = shift { "&" shift }
shift       = add { ( "<<" | ">>" ) add }
add         = mul { ( "+" | "-" ) mul }
mul         = unary { ( "*" | "/" | "%" ) unary }
unary       = ( "-" | "!" | "~" | "&" ) unary | postfix
postfix     = primary { "[" expr "]" | "." IDENT }
primary     = INT | FIX | CHAR | STRING | "true" | "false" | "nil"
            | IDENT [ "(" [ expr { "," expr } ] ")" ]
            | ( "int" | "fix" ) "(" expr ")"
            | "(" expr ")"
```

In a `let` with neither a type nor an initialiser the statement is an `E_SYNTAX` error.
Where a block follows an expression (`if`, `while`, `for`), the `{` always starts the
block.
