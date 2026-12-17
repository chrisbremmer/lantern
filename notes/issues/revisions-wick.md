# Wick — the spec revisions after the design review

Two things changed in `docs/spec/04-wick.md` (`git diff 7d829f1 HEAD -- docs/spec/04-wick.md`):
the keyword `nil` (§1, §2, grammar) and the visibility rule at the top of §3. This file
says what was changed for them in `src/wick/`, what was assumed where the new text is
silent, which tests moved, and what is open. Earlier notes: `wick.md`, `spec-wick.md`,
`wick-reconcile.md`. Where this file contradicts them it is the current word; the
superseded statements are in section 5.

**Read section 1 first: three golden tests in `tests/conformance/revisions.test.js`
do not pass, and I believe the tests are wrong, not the compiler.**

## 1. Three golden tests contradict the spec (six missing `&`)

The tests `wick: nil is the null str and ref`, `wick: function bodies and signatures
see every top-level declaration` and `wick: structs can refer to each other through
ref` use a struct where a `ref` is expected, without `&`:

| Line of `revisions.test.js` | Text | Types |
|---:|---|---|
| 196 | `return a` | `a: P`, result `ref P` |
| 207 | `r = a` | `a: P`, `r: ref P` |
| 239 | `trace(area(box))` | `box: Box`, parameter `b: ref Box` |
| 262 | `nodes[0].next = nodes[1]` | `Node` into a `ref Node` field |
| 263 | `nodes[0].owner = list` | `List` into a `ref List` field |
| 264 | `list.head = nodes[0]` | `Node` into a `ref Node` field |

The spec, unchanged by the revision, says these are type errors:

- §2: "Structs and arrays exist only as globals … They cannot be assigned, passed or
  returned as a whole; use `ref`."
- §5: "`int` converts to `fix` implicitly … **Nothing else is implicit**" and "A type
  error is `E_TYPE`."
- §6: "`&target`: the address of a struct-typed target, of type `ref S`."

The first golden file agrees with the spec (`tests/conformance/wick.test.js` writes
`hurt(&ps[1], 15)`, `return &nodes[i]`, `nodes[0].next = &nodes[1]`), and so does the
independent test `tests/spec/wick/typing.test.js`, "structs and arrays are not values",
which requires `E_TYPE` for `takeref(gp)` and `r = gp`. That test and the three golden
tests cannot all pass.

The compiler reports each of the six with the usual message, for example
`9:14 E_TYPE 'a' is a whole P struct and cannot be used as a value; use one of its
fields, or take a ref with &a`. I did not add an implicit struct-to-ref conversion.

**Check that nothing else is wrong with them:** a copy of `revisions.test.js` with `&`
put in at exactly those six places (and nothing else changed) passes all six wick
tests. The same three programs, with `&`, are now permanent tests with the golden
expectations: `tests/spec/wick/nil.test.js` "worked example: every allowed place in
one program" (11 traces `1 1 0 0 1 1 0 1 1 1 0`), `tests/unit/wick/order.test.js`
"a function uses constants, globals and structs declared below it" (`42 49 8`, plus
one line) and "mutually referring structs run" (`20 2 1`).

To decide, one of: (a) add the six `&` to the golden tests; (b) change the spec so
that a struct-typed target converts to `ref S` where one is expected. (b) is a
language change with consequences that would need their own sentences: whether
`let r = a` then makes a ref, whether `a == b` on two structs compares addresses, and
what `&` is still for.

The other three wick golden tests pass (`nil has no type of its own`, `top level is
still ordered`, `globals keep declaration order whatever uses them first`).

## 2. `nil`

> A `str` or `ref` whose value is 0 is "null", written **`nil`**. `nil` is a keyword
> and a constant expression. It has no type of its own: it may appear only where a
> `str` or `ref S` is expected — as the value of an assignment, initialiser, argument
> or `return`, and as one side of `==` / `!=` whose other side is a `str` or `ref`.
> Anywhere else (`let x = nil`, `nil == nil`, `nil + 1`) it is `E_TYPE`.

How it is built:

- `lexer.js`: `nil` joins `KEYWORDS` (24 keywords). `parser.js`: a `Nil` primary.
- `types.js`: an internal type `NIL` that nothing declared can have. `checker.js`: an
  expression is checked with `value(node, allowNil)`. Only the places the spec lists
  pass `allowNil` (value of `=`, `let`/`const`/`var` initialiser, element of an array
  initialiser, argument, `return`, operand of `==`/`!=`); there `coerce` gives the
  node the expected `str` or `ref S` type. Everywhere else `value` itself reports
  `E_TYPE`. So a nil can never reach the code generator untyped, and a new kind of
  expression added later rejects nil by default.
- The value is the constant 0: `PUSH8 0` in code, zero bytes in the data image.
  `codegen.js` is unchanged.

Diagnostics say what is allowed and point at the `nil`:

- a place with another type: the context's usual message plus what nil is, for example
  `cannot assign nil to int variable 'n'; nil is only the null str or ref; for a number write 0`
  (`for a bool write false`);
- nothing to take a type from: `nil has no type of its own, so the type of 'x' cannot
  be worked out from it; give the type, like 'let x: str = nil' or 'let x: ref S = nil'`
  (also for `var g = nil`, `const N = nil`);
- `trace(nil)`, `print(nil, …)`: `… must be an int, a fix or a str, but this is nil;
  nil has no type of its own, so trace cannot tell which of them is meant`;
- `nil == nil`: `'nil == nil' compares nothing with nothing …` (at the operator, like
  the other "cannot compare" errors); `n == nil`: `nil can only be compared with a str
  or a ref, but the other side of '==' is an int; compare a number with 0`;
- anything else (`nil + 1`, `-nil`, `if nil`, `nil < s`, `a[nil]`, `int(nil)`,
  `s += nil`, a `for` bound, an array size, a step): `nil cannot be used here, because
  it has no type of its own; it can only be assigned, passed or returned where a str or
  a ref is expected, or compared with one using == or !=`;
- `nil.hp`, `nil[0]`, `&nil`: `nil points at nothing, so it has no elements, no fields
  and no address; …`.

One mistake gives one diagnostic: a `let x = nil` does not make later uses of `x`
errors, and a nil argument in a call that already has `E_ARGS` or an unknown function
is not reported as well.

### Assumed, because the text does not say

1. **`const NAME: str = nil` is accepted**, and is a constant like any other
   (`debug.consts` value 0). "Initialiser" is read to include the value of a `const`
   with a declared type. `const N = nil` is `E_TYPE` (golden test).
2. **Comparing with nil is constant when the other side is.** `NONE == nil` (with the
   constant above) is `true`, `"a" == nil` is `false`: a literal is never at address 0.
   This extends the reading of `wick-reconcile.md` §2.2 (`==` on two constant strs is a
   constant expression). Such a value can be an array size or a `step` after `int(…)`.
3. **`var r: ref P = nil` is accepted** ("`var name: type = constexpr // scalar or
   byte`"; a `ref` is a scalar and nil is a constant expression). Before nil no
   constant of a ref type existed, so this line could not be written.
4. **No constants of a ref type and no initialiser list for an array of refs.**
   `const R: ref P = nil` stays `E_TYPE` ("a constant must be an int, fix, bool or
   str"), and `var rs: ref P[2] = [nil, nil]` stays `E_TYPE`, because §3 still lists
   "array of int/fix/bool/byte/str". The message adds "(an array of refs starts out all
   nil)". If the architect wants the list form for refs, it is a three-line change in
   `declareGlobal`. Tested in `tests/unit/wick/nil.test.js` only, not in the spec
   tests, since it is a reading.
5. **`nil = 1` is `E_LVALUE`**, like any literal on the left (§4: "a constant, a
   literal, a call result — is not a target (`E_LVALUE`)"), not the `E_TYPE` of §2's
   "anywhere else". The spec test accepts either.
6. **`var a: int[nil]` and `step nil` are `E_TYPE`** (§2 "anywhere else"), not the
   `E_CONST` of §4 for a size or step "that is not a constant `int`". The spec test
   accepts either.
7. **`fn f() { return nil }` is the ordinary `E_TYPE`** for a value returned from a
   function with no result.
8. **A whole struct compared with nil (`p == nil`) is `E_TYPE`** with the ordinary
   "whole P struct … take a ref with &p" message: a struct is not a ref (see section 1).
9. An overloaded first parameter (`trace`, `print`) does not "expect a `str`", so nil is
   `E_TYPE` there (golden test for `trace`); a `str` variable that holds nil is fine and
   prints as the empty string.

## 3. Visibility (§3)

> - Inside function bodies and function signatures every top-level declaration of the
>   program is visible, wherever it is in the file …
> - At top level — constant expressions (the values of `const` and `var`, array sizes)
>   and the types of globals and struct fields — a constant or struct must be declared
>   earlier in the file (`E_UNDEFINED` otherwise). The one exception is `ref S`, which
>   may name any struct of the program …

How it is built (`checkProgram` in `checker.js`), four passes instead of three:

1. Names: every struct gets its (still empty) type object, every function is
   registered. This is what lets `ref S` name any struct.
2. Constants, globals and structs **in file order**. A name is entered when its
   declaration is done, so a top-level constant expression finds only what is above
   it; a struct used by value must be laid out already (`complete`), which only an
   earlier struct is. Globals get their addresses here, so the **layout is declaration
   order** and does not depend on which function touches what first. String literals
   are still interned in this pass first and in function bodies after, so the data
   image of an existing program is byte for byte what it was.
3. Function signatures. 4. Function bodies. Both see everything from pass 2.

There is no "order index" comparison any more: at top level, order is enforced by
what exists yet; in functions nothing is hidden.

Struct sizes: a `ref S` field is 4 bytes and needs only the identity of `S`, so
mutually referring structs lay out in one pass. A struct that names itself by value is
`E_TYPE` (`struct 'A' cannot contain itself; use 'ref A' …`, as before). Containing
itself *through* another struct cannot be written without one of them being used by
value before its declaration, which is `E_UNDEFINED`; no cycle check is needed and no
size is ever computed from an incomplete struct.

Diagnostics keep saying where the later declaration is:

- `constant 'B' is used here before it is declared (line 2); outside functions a
  constant must be declared above the line that uses it, so move its declaration up`
- `struct 'P' is used here before it is declared (line 2); move the struct above this
  line, or use 'ref P' to point at one`
- new: `constant 'A' cannot be used in its own value; it does not exist yet` (and
  `global 'a' cannot be used in its own declaration …`), instead of "before it is
  declared (line <its own line>)".

`debug` (07 §5) has the same shape; `consts`, `globals` and `structs` stay in
declaration order.

### Assumed, because the text does not say

1. **A global used in a top-level constant expression above its declaration is
   `E_UNDEFINED`** (as before), with a message that says both things: `global 'y' is
   used here before it is declared (line 2), and a variable could not be part of a
   constant expression anyway; use a constant or a literal here`. Below its
   declaration it is `E_CONST`, as before. The spec sentence speaks only of "a constant
   or struct"; the spec test accepts either code.
2. **A `step` and an array size inside a function or signature are "inside function
   bodies and signatures"**, so a constant declared below may be used there
   (`for i in 0..N step S`, with `S` below).
3. **A parameter or result that is a struct by value is still `E_TYPE`** wherever the
   struct is declared (§4), with the `use 'ref P' instead` advice.
4. Shadowing is untouched: a local or parameter shadows a constant or global declared
   below exactly as one declared above, and before its own `let` a name means the
   global (`let x = x + 1` reads the global `x` declared further down).
5. Of two declarations with one name the first is the one everything sees, also from a
   function above both; the second is `E_REDEFINED` once.

## 4. Tests

`node --test "tests/unit/wick/*.test.js" "tests/spec/wick/*.test.js"`: 1,128 tests,
all pass (1,038 before; the two that failed against the new text were rewritten).

New files:

- `tests/spec/wick/nil.test.js` (20) and `tests/spec/wick/order.test.js` (25):
  black-box, from the spec text only. Among them: nil in every storage place checked
  in RAM, in array initialisers, as argument of every kind of function, compared on
  both sides of both operators for nine kinds of operand, in constant expressions, the
  56-line list of places where it is `E_TYPE`; forward use of constants (in an array
  index, a `step`), of a global struct array, of a struct in a `let` with a ref type
  and in signatures; shadowing; the top-level order errors with positions; mutual and
  self refs with addresses and sizes; by-value cycles; and a property test: 40 random
  placements of five functions among eight ordered declarations give the same trace
  and the same 256 bytes of data.
- `tests/unit/wick/nil.test.js` (11) and `tests/unit/wick/order.test.js` (15): tokens
  and syntax nodes, exact instructions and data bytes, exact positions and wording of
  every message above, one diagnostic per mistake, no follow-on errors from a failed
  declaration below a function.

Models and matrices of the independent tests updated to the new text:

- `typing.test.js`: nil added to the operator table (every operator × every operand
  type × both sides, run-time, literal and constant: 18 new tests), to the unary
  table, to "what may be stored where" (8 contexts and `return`) and to the initialiser
  matrix. `fits(target, nil)` is "target is a `str` or a `ref`".
- `builtins.test.js`: for every parameter of every built-in, nil is accepted exactly
  when the parameter kind is `str` and it is not an overloaded first parameter.
- `fuzz.test.js`: the generated programs no longer put all declarations first. Three
  in four shuffle their functions and drop them anywhere among the constants and
  globals (which keep their order); the expected values are unchanged. Run at two
  seeds.
- `lexer.test.js`, `diagnostics.test.js`: `nil` in the keyword list and the token soup.
- `constants.test.js`: one title now says "at top level".

Rewritten because the old expectation contradicts the new text:
`tests/unit/wick/checker.test.js` "functions may be used before their declaration;
values and structs may not" required `E_UNDEFINED` for a function body that uses a
global, constant or struct declared below it, and for `struct A { b: ref B }` with `B`
below. Its valid half stays; the order rules are in `order.test.js`. The unit lexer
test counted 23 keywords.

No test of the independent suite had to be deleted: none of them had pinned "declared
before use" inside a function body.

### The compiler before the revision against the compiler after it

To see that nothing else moved, every `compile()` call made by the wick, conformance,
integration, cart and host tests (2,165 tests, 23,683 calls) was also given to the
compiler of commit `8a017d8`, through a module hook kept outside the repository:

| Result | Calls |
|---|---:|
| compiled before and now, **identical** code, data, entries, debug info and warnings | 7,918 |
| compiled before and now, anything different | 0 |
| rejected before and now, identical diagnostics | 14,089 |
| rejected before and now, same codes and positions, new wording | 65 |
| rejected before and now, other diagnostics | 1,271 |
| rejected before, compiles now | 322 |
| compiled before, rejected now | 18 |

The 18 are the ten programs that use `nil` as a name (`let nil = 1`, `fn nil()`, …).
Of the 1,271, 1,226 contain `nil` (an unknown variable before); the other 45 lose
"used here before it is declared" errors inside functions and signatures, a few of
them now showing the error that was behind it (`fn f(p: Mob)` with `Mob` below is the
`E_TYPE` for a struct parameter; `step stride` with the variable below is `E_CONST`). The 65 are the reworded top-level order messages.

## 5. Superseded statements in earlier notes

- `wick-reconcile.md` §4, second item ("Declared before use is textual, also for uses
  inside function bodies; two structs cannot refer to each other through `ref`") and
  `core-report.md` §6 D.2 and D.3: answered by the revision; no longer true.
- `wick.md` / `spec-wick.md` wherever they say a null `str` or `ref` can only be made
  with a zero-initialised variable.

## 6. Other areas

Nothing in another area's files blocked this work. `nil` is a new reserved word:
no cart in `games/` or `examples/` and no Wick source in the tests used it as a name
(checked with grep). A syntax highlighter or manual page under `web/` that lists the
keywords should add `nil`; `KEYWORDS` is exported from `src/wick/lexer.js`.
