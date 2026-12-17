# Black-box Wick tests (`tests/spec/wick/`) — spec notes

> **Read `wick-reconcile.md` with this file.** These are the author's notes from before the two
> sides were reconciled. Where `wick-reconcile.md` says something different, it is
> the current word. The open questions from every area are collected in
> `notes/core-report.md`.

Written from `docs/spec/` alone, without reading anything under `src/wick/`. Each item
says where the spec is silent or can be read two ways and what the tests assume.

## Open disagreement between the tests and the compiler

1. **`debug.lines` has no entry for statements that emit no instruction of their own**
   (07 §5: "one per statement start"). `continue` inside `if n == 1 { continue }` and a
   `loop {` header get no `[pc, line, col]` entry, so a debugger cannot stop on them.
   The spec text is read literally: every statement start has an entry (several entries
   may share a pc). Test: `debug.test.js`, "debug.lines has an entry for statements that
   are only a jump, too" — currently failing. Either the compiler should add the
   entries or 07 §5 should say "one per statement that emits code".
   Reproduce: compile `fn update() {\n  for n in 0..3 {\n    if n == 1 { continue }\n  }\n  loop {\n    break\n  }\n}`
   and look for `[_, 3, 17]` and `[_, 5, 3]` in `debug.lines`.

## Assumptions the tests depend on (all currently agree with the compiler)

Lexer
2. An unterminated `/* …` is `E_SYNTAX`. A raw tab or a non-ASCII character inside a
   string literal is `E_SYNTAX` (04 §1 allows codes 32–126 only).
3. Hex digits may be lower case (`0xff`); the prefix is lower case only (`0X1` is not
   used anywhere, the spec shows only `0x`/`0b`).
4. Top-level declarations need a separator: `const A = 1 const B = 2` is `E_SYNTAX`.

Types and constants
5. `for` bounds must be `int`; a `fix` or `bool` bound is `E_TYPE` (04 §4 does not say).
6. A `step` or array size of type `fix`/`bool` is `E_CONST` (04 §4: "not a constant
   int"), not `E_TYPE`. A type error inside a constant expression is `E_TYPE`.
7. `const A = A + 1` and any use of a later constant/global/struct is `E_UNDEFINED`.
8. `print(bool)` and `trace(ref)` are `E_TYPE` (05 lists the overloads; `trace` takes a
   bool, `print` does not).
9. Constant `&&`/`||` short-circuit like their run-time counterparts, so
   `const A = false && 1 / 0 == 0` is `false`, not `E_CONST` (04 §3: "exactly the
   run-time semantics"). An earlier build of the compiler reported `E_CONST` here.
10. Whole-struct/array assignment (`p = ps[0]`) may be `E_LVALUE` or `E_TYPE`; `&` on a
    non-struct target may be `E_TYPE` or `E_LVALUE`. Both are accepted.
11. `int()`/`fix()` with the wrong number of arguments may be `E_SYNTAX` (they are
    grammar productions) or `E_ARGS`. Both are accepted.

Statements
12. A `for` loop behaves as `i = a; while i < b { body; i += k }` (`>` for a negative
    step): assigning to the loop variable in the body changes the iteration, and
    `continue` jumps to the increment. 04 §4 gives the bounds-evaluated-once rule only.
13. `let z: T` zeroes the variable every time the statement executes (also in a loop).
14. A use of `x` before `let x` in the same block refers to the outer `x` if there is
    one, otherwise it is `E_UNDEFINED`.

Diagnostics (04 §8: "pointing at the offending token")
15. Exact position is required only where one token is clearly at fault: an unknown
    name (the name; for a field, the field name), a second declaration (the second
    name), a stray token, `break`/`continue`, an out-of-range literal, the second
    operator of a chained comparison. For type, argument-count, constant, lvalue, entry
    and limit errors the tests accept any column inside the offending construct. An
    unknown struct in `ref Missing` may be reported at `ref` or at the name.
16. "As many independent errors as it reasonably can" is tested as: one error per
    faulty declaration or statement, all reported, in source order, with no cascade
    from a variable whose initialiser was wrong; a syntax error in one function does
    not hide one in a later function.
17. `E_LIMIT` for data is reported at the global that no longer fits. Array sizes whose
    byte count overflows 32 bits (`int[1073741824]`) are `E_LIMIT`; sizes below 1 are
    `E_CONST`.

Debug info
18. `debug.functions[].locals` lists every `let` and `for` variable with the line of its
    declaration; parameters may or may not be listed (if they are, slot = position).
    `debug.consts` contains at least the user constants, in declaration order.
19. A function's `end` is the address after its final `RET`, and `ENTER` appears only as
    its first instruction.

## Deliberately not tested (the spec does not decide)

`const S = "text"` beyond its type; a constant index that is out of range; `1 / 0`
written with literals inside a function; `bits()` of an int; a `byte` initialiser above
255; structs that reference each other through `ref` before both are declared;
`-32768.0`; a fix literal whose raw value rounds up to 2^31; whether two equal string
literals share an address; `let x = x + 1`; a newline before `{`; whether sibling
scopes reuse local slots (so the 255-slot tests use one scope); `abs(INT_MIN)`;
`ceil`/`round` of values within 1.0 of the top of the fix range.

## How the tests were checked

- Expected values come from the spec and from the reference arithmetic in
  `tests/spec/wick/_util.js` (BigInt for `MULF`/`DIVF`), never from compiler output.
- `fuzz.test.js` (seeded; `WICK_FUZZ_SEED`, `WICK_FUZZ_SCALE`) was run with three other
  seeds at 8× scale with no divergence, and six deliberately wrong copies of its
  reference (truncating `MULF`, logical `>>`, unmasked shift counts, saturating
  int→fix, two swapped precedence levels) were each rejected.
