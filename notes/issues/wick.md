# Wick compiler — spec questions and what was assumed

> **Read `wick-reconcile.md` with this file.** These are the author's notes from before the two
> sides were reconciled. Where `wick-reconcile.md` says something different, it is
> the current word. The open questions from every area are collected in
> `notes/core-report.md`.

Owner: the Wick compiler (`src/wick/`). Each item says where the spec (`docs/spec/04-wick.md`
unless noted) is silent or ambiguous, and the reading the compiler implements. None of
these blocked anything; they are listed so the spec can be tightened on purpose.

## Lexical

1. **A block comment that spans lines** (§1). The spec does not say whether the newline
   inside `/* … */` counts. Assumed: such a comment separates statements like a newline
   (`a /* x \n y */ b` is two statements); a one-line block comment is plain whitespace.
   Inside `( )` / `[ ]` it is ignored like any newline.
2. **Fix literals just below 32768** (§1), e.g. `32767.99999999`: the value is below 32768 so
   it is not `E_CONST`, but `round(value × 65536)` is 2^31, which does not fit. Assumed: it
   clamps to the largest fix (raw `0x7FFFFFFF`) instead of wrapping negative.
3. **"Source is ASCII"** (§1). Characters outside ASCII are accepted inside comments and
   rejected everywhere else (`E_SYNTAX`). Rejecting them in comments would only annoy.
4. **Underscores in numbers** are accepted between digits of fix literals too (`1_000.5`).
   `0X…` / `0B…` (upper-case prefix) are not numbers (`E_SYNTAX`); the spec only shows
   lower case.
5. **Malformed numbers** such as `12abc`, `0x`, `1_` are one `E_SYNTAX`, not a number
   followed by a name.

## Grammar

6. **`const` / `var` need a terminator at top level.** The grammar (§9) writes
   `program = { NL | topdecl }` with no separator, but "statements end at a newline or `;`"
   and the test "two statements on one line" suggest the same rule everywhere. Assumed:
   `const A = 1 const B = 2` is `E_SYNTAX`; `struct … { }` and `fn … { }` need nothing
   after their `}`. (The independent tests in `tests/spec/wick/` read it the same way.)
7. **Struct fields**: the grammar does not allow a newline before the closing `}`, but the
   golden test `refs stored in structs` uses one. Assumed: any number of NL (newline or
   `;`) may appear between fields and before `}`.
8. **`{` on its own line.** By the newline rule a newline before `{` ends the statement,
   so `if x` ⏎ `{` and `fn f()` ⏎ `{` are `E_SYNTAX`. Implemented as written; the message
   says the brace must be on the same line.
9. **No trailing comma** in call arguments or parameter lists (the grammar allows one
   only in an array initialiser). Implemented as written, with a message that says so.
10. **Parenthesised targets**: `(x) = 1` is `E_LVALUE` — §4 defines a target as a variable
    followed by index/field steps, or a `ref` expression followed by a field.
    `(p).hp = 1` is fine.
11. **There is no way to write a null `ref`/`str`.** §2 defines null but there is no
    literal; programs must use a zero-initialised variable (`let none: ref P`). Not a
    compiler problem, but worth a `null`/`nil` keyword in a later spec revision.

## Names and declarations

12. **"Declared before use" is textual, also inside function bodies** (§3). A function body
    may only use constants, globals and structs declared *above the function*; functions
    themselves may be called from anywhere. `fn init() { g = 1 }` ⏎ `var g = 0` is
    `E_UNDEFINED` with a message that names the line of the later declaration.
13. **String constants.** §3 lists "int, fix or bool" for an inferred `const` but also says
    a string literal is a constant expression of type `str`. Assumed: `const T = "…"` and
    `const T: str = "…"` are both legal; `debug.consts` reports the string's address.
    A `const` of type `byte` or `ref` is `E_TYPE`.
14. **Identical string literals share one address**, so `"a" == "a"` is true. The spec only
    says `==` compares addresses.
15. **Table names of overloaded built-ins** (`print_int`, `trace_str`, …) are not callable
    (`E_UNDEFINED`, pointing at the surface name) and are therefore free for user
    functions.
16. **A struct with no fields** is accepted (size 0), as the grammar allows it.
17. **For-loop variable.** It is an ordinary `int` local: the body may assign it, and the
    body block is an inner scope, so `for i … { let i = … }` shadows rather than clashes.

## Types and constants

18. **Too many values in an array initialiser** is `E_TYPE` (the spec does not name a code).
19. **Assigning to a whole array or struct** (`a = 1`) is `E_LVALUE`; *using* one as a value
    (`let x = a`) is `E_TYPE` (the latter is in the golden tests).
20. **`bits()` / `from_bits()` in constant expressions** are `E_CONST`: §3 allows only the
    casts `int(…)` and `fix(…)`. `bits(1)` (an `int` argument) converts the int to fix
    first, as for any fix parameter.
21. **Constant `&&` / `||` short-circuit**: `const A = false && 1 / 0 == 0` is `false`, not
    `E_CONST`, because "exactly the run-time semantics" never evaluates the right side.
    (The right side must still be made of constants.)
22. **Division by a constant zero outside a constant expression** (`trace(1 / 0)`) is not a
    compile error: it compiles, faults with `DIV_ZERO` at run time as §5 requires, and
    produces a warning.
23. **`print` with a `bool`** is `E_TYPE`: 05-syscalls.md §1 gives the bool → `trace_int`
    rule for `trace` only.
24. **An array longer than 32,768 elements** is `E_LIMIT` (it could only "fit" with
    zero-size elements, and `BOUND` has a 16-bit operand).

## Compilation model (§7) and the result (07-interfaces.md §5)

25. **Constant in-range indices carry no `BOUND`.** `a[2]` on `int[4]` compiles to a direct
    `LDG32`/`STG32`; the check could never fail, so behaviour is unchanged. Every index
    that is not a compile-time constant (and every constant that is out of range) gets a
    `BOUND`, unless `opts.boundsChecks === false`.
26. **Addresses are pushed as positive numbers** (`PUSH32 0x8000 + …`), so a `ref` or `str`
    cell always holds the real address and a debugger can show it.
27. **`ENTER` is always emitted**, even `ENTER 0`, because §7 says every function begins
    with it. The last instruction of every function is a `RET`.
28. **Loops are compiled with the test at the bottom** (one conditional jump per
    iteration); `if c { break }` / `if c { continue }` are a single conditional jump; an
    `if` whose condition is a compile-time constant compiles only the branch that runs.
    No loop or call is ever removed.
29. **Local slots are reused** by blocks that have ended (so the 255-slot limit is about
    nesting, not function length). Because of that each entry of `debug.functions[].locals`
    has two extra fields, `start` and `end`: the code range in which the slot holds that
    variable. Parameters come first in `locals`; compiler temporaries are not listed.
30. **`debug.lines` has a few entries beyond "one per statement"**: the function header
    (at its `ENTER`), the closing `}` (at the implicit return), and the loop test /
    increment of `while` and `for` (attributed to the loop's own line). This makes every
    pc map to a sensible line.
31. **Warnings** use codes starting with `W_` (07-interfaces.md only describes `E_…`):
    `W_UNREACHABLE`, `W_UNUSED` (a local never read; prefix its name with `_` to silence),
    `W_DIV_ZERO`, `W_BOUNDS` (constant index out of range), `W_OVERFLOW` (an int constant
    that does not fit in a fix), `W_TRUNCATED` (a byte initialiser outside 0–255).
32. **Other limits**, all `E_LIMIT`: blocks/expressions nested more than 200 deep; more
    than 255 parameters; an expression so long that the compiler itself runs out of stack.
    If the compiler ever fails internally, `compile` still does not throw: it returns one
    diagnostic with the code `E_INTERNAL` (not a spec code; it should never be seen).
33. **At most 100 diagnostics** are returned per compile.
