# The Wick language

Wick is the language Lantern games are written in. It is small on purpose: you can
hold all of it in your head. It is also strict: every value has a type, and the
compiler checks your whole program before a single instruction runs, so many mistakes
are caught while you type instead of in the middle of a game.

This guide goes through the language from the beginning. Every example is a complete
program you can open in the studio. Many of them use `trace()`, which writes a value
to the **trace log** on the studio's Debug tab; the box under such an example shows
what it logs.

## The shape of a program

A program is a list of declarations: constants, variables, structs and functions.
Three function names are special. If your program has them, Lantern calls them:

- `init()` once, when the cart starts;
- `update()` 60 times a second, to change the game;
- `draw()` right after each `update()`, to paint the screen.

All three are optional, take no parameters and return nothing.

```wick try shot title="The shape of a program"
const SPEED = 2                   // a constant: a name for a value

var x = 0                         // a global variable: it lives as long as the game

fn init() {                       // once, at the start
  x = 40
}

fn update() {                     // 60 times a second
  x = (x + SPEED) % SCREEN_W
}

fn draw() {                       // right after each update
  clear(1)
  disc(x, 64, 5, 6)
}
```

## Comments

Text after `//` up to the end of the line is a comment: a note for people, ignored by
the compiler. `/* … */` is a comment that can span lines.

```wick try title="Comments"
// This whole line is a comment.
var lives = 3                     // so is this part of the line

/* A block comment
   can run over several lines. */
fn init() {
  trace(lives)
}
```

```trace
3
```

## Numbers: int and fix

Wick has two kinds of number.

- An **`int`** is a whole number: `0`, `42`, `-7`. It can also be written in
  hexadecimal (`0xFF`) or binary (`0b1010`), and long numbers may use underscores
  (`1_000_000`). Its range is −2,147,483,648 to 2,147,483,647.
- A **`fix`** is a number with a fraction: `1.5`, `0.25`, `-3.0`. Write it with a
  decimal point. Its range is −32768 to just under 32768, in steps of 1/65536 (about
  0.000015).

Use `int` for things you count (lives, score, tiles) and `fix` for things that move
smoothly (positions, speeds, angles).

When an operation has an `int` on both sides, the result is an `int`. If either side
is a `fix`, the other is converted and the result is a `fix`. This matters most for
division: an `int` divided by an `int` throws the fraction away.

```wick try title="int and fix"
fn init() {
  trace(7 / 2)                    // int / int: the fraction is dropped
  trace(7.0 / 2)                  // one side is a fix, so the result is a fix
  trace(-7 / 2)                   // rounds toward zero
  trace(7 % 3)                    // % is the remainder of a division
  trace(0.1 + 0.2)
}
```

```trace
3
3.5000
-3
1
0.3000
```

An `int` becomes a `fix` by itself wherever a `fix` is needed. The other direction is
never automatic, because it loses the fraction: you must ask for it with `int()`, which
rounds down.

```wick try title="From fix to int"
var lives = 3
var energy = 2.75

fn init() {
  energy = lives                  // fine: 3 becomes 3.0
  lives = int(2.75)               // int() rounds down: 2
  trace(energy)
  trace(lives)
}
```

```trace
3.0000
2
```

Without the `int()`, the compiler stops you:

```wick error=E_TYPE title="A fix does not fit in an int"
var lives = 3

fn init() {
  lives = 2.75
}
```

:::warn
A `fix` cannot hold a number of 32768 or more. Multiplying two large `fix` values
goes over the top and wraps around to a wrong, often negative, result, without any
warning. `200.0 * 200.0` is not 40000:

```wick try title="A fix that overflows"
fn init() {
  trace(200.0 * 200.0)            // too big for a fix
  trace(200 * 200)                // fine as ints
}
```

```trace
-25536.0000
40000
```

Keep big numbers in `int`s.
:::

## Truth values and text

- A **`bool`** is `true` or `false`. Comparisons produce one, and `if` and `while`
  need one.
- A **`str`** is a piece of text in double quotes: `"GAME OVER"`. A string may contain
  the characters you can type on a plain keyboard, plus the escapes `\n` (new line),
  `\t` (tab), `\"`, `\'` and `\\`.

```wick try shot title="bool and str"
var alive = true
var title = "MOTH HUNT"

fn draw() {
  clear(1)
  if alive { print(title, 69, 60, 6) }
}
```

Strings in Wick are fixed pieces of text. You can print them, measure them with
`len()` and read their characters with `char_at()`, but you cannot join or change
them. To show "SCORE 120", print the word and then the number (see `print()`).

A single character in single quotes, `'A'`, is not a string: it is the `int` code of
that character (65).

## Variables

There are three ways to name a value.

| | Where | Lives | Can change |
|---|---|---|---|
| `const NAME = …` | top of the program | forever | no |
| `var name = …` | top of the program | as long as the game runs | yes |
| `let name = …` | inside a function | until the end of its block | yes |

The type is taken from the starting value. You can also write the type out. A `var`
or `let` with a written type may leave the starting value off, and then starts at zero
(`0`, `0.0`, `false`):

```wick try title="Declaring variables"
const MAX_SPEED = 3.5             // a fix constant
const LIVES: int = 5              // the type written out

var score = 0                     // an int, because 0 is an int
var x: fix = 96                   // a fix, although 96 is written as an int
var done: bool                    // false

fn init() {
  let half = MAX_SPEED / 2        // a local: gone when init() ends
  let count: int                  // 0
  trace(half)
  trace(x)
  trace(count)
}
```

```trace
1.7500
96.0000
0
```

A variable keeps its type for ever. `score` above is an `int`; giving it `1.5` is an
error.

The values of constants, and the starting values of `var`s, must be **constant
expressions**: things the compiler can work out by itself, built from literals,
earlier constants and operators. `var x = rnd(100)` is not allowed; set such a value
in `init()` instead.

## Arithmetic

| Operator | Meaning |
|---|---|
| `+` `-` `*` `/` | add, subtract, multiply, divide |
| `%` | remainder; the result has the sign of the left side |
| `-x` | negate |
| `x += 1` | short for `x = x + 1`; also `-=` `*=` `/=` `%=` |

`*`, `/` and `%` are done before `+` and `-`; use parentheses for anything else.
Dividing an `int` or a `fix` by zero stops the machine with a `DIV_ZERO` fault.

```wick try title="Arithmetic"
fn init() {
  let x = 10
  x += 5                          // 15
  x *= 2                          // 30
  trace(x)
  trace(2 + 3 * 4)                // 14, not 20
  trace((2 + 3) * 4)
  trace(-7 % 3)                   // the sign of the left side
}
```

```trace
30
14
20
-1
```

## Comparing and deciding

`==` (equal), `!=` (not equal), `<`, `<=`, `>` and `>=` compare two values and give a
`bool`. `&&` is "and", `||` is "or", `!` is "not". `&&` and `||` stop as soon as the
answer is known: in `a && b`, `b` is not even looked at when `a` is false.

`if` runs a block when its condition is true. The condition must be a `bool` (a number
will not do: write `if lives > 0`, not `if lives`), and the braces are required.

```wick try title="if and else"
fn grade(score: int) -> str {
  if score >= 100 {
    return "GOLD"
  } else if score >= 50 {
    return "SILVER"
  } else {
    return "TRY AGAIN"
  }
}

fn init() {
  trace(grade(120))
  trace(grade(60))
  trace(grade(3))
  let x = 5
  trace(x > 0 && x < 10)          // true is logged as 1
  trace(!(x == 5) || x > 100)     // false is logged as 0
}
```

```trace
GOLD
SILVER
TRY AGAIN
1
0
```

Comparisons do not chain: `0 < x < 10` is an error. Write `0 < x && x < 10`.

## Loops

`for i in a..b` runs its block with `i` set to `a`, then `a + 1`, and so on, stopping
**before** `b`. So `0..5` is five rounds: 0, 1, 2, 3, 4. With `step` the counter moves
by another amount, which may be negative.

`while` repeats as long as its condition is true. `loop` repeats for ever, until a
`break` or a `return`. Inside any loop, `break` leaves it and `continue` skips to the
next round.

```wick try title="Loops"
fn init() {
  for i in 0..3 { trace(i) }

  for i in 10..0 step -5 { trace(i) }   // counting down: stops before 0

  let n = 100
  while n > 10 { n /= 2 }
  trace(n)

  for i in 0..10 {
    if i % 2 == 0 { continue }          // skip the even numbers
    if i > 5 { break }                  // and stop after 5
    trace(i)
  }
}
```

```trace
0
1
2
10
5
6
1
3
5
```

The counter of a `for` is a new `int` that exists only inside the loop. The two ends of
the range are worked out once, before the first round.

:::note
A loop that never ends does not crash the machine, but it does freeze your game: the
picture stops changing because `draw()` never finishes. See
[How it runs](machine-the-cycle-budget).
:::

## Functions

A function is a named piece of program. It may take **parameters** and may give back
a **result**.

```wick try title="Functions"
// Two parameters, an int result.
fn area(w: int, h: int) -> int {
  return w * h
}

// No result: it does something instead of answering something.
fn report(label: str, value: int) {
  trace(label)
  trace(value)
}

fn init() {
  report("area", area(3, 4))
  trace(double(1.25))             // a function may be used before it is declared
}

fn double(x: fix) -> fix {
  return x * 2
}
```

```trace
area
12
2.5000
```

- Every parameter is written `name: type`. The result type comes after `->`; leave it
  out when there is no result.
- `return value` ends the function and gives the value back. A bare `return` ends a
  function that has no result.
- Parameters and results can be `int`, `fix`, `bool`, `str` or a `ref` (see below).
  Whole structs and arrays cannot be passed; pass a `ref` to them.
- Parameters are copies: changing one inside the function does not change the
  caller's variable.
- A function may call itself. The machine allows calls 256 deep.

```wick try title="A function that calls itself"
fn factorial(n: int) -> int {
  if n <= 1 { return 1 }
  return n * factorial(n - 1)
}

fn init() {
  trace(factorial(5))
}
```

```trace
120
```

## Structs

A `struct` groups several values under one name, so that everything about a thing
travels together.

```wick try shot title="A struct"
struct Ball {
  x: fix
  y: fix
  vx: fix
  vy: fix
  colour: int
}

var ball: Ball                    // every field starts at zero

fn init() {
  ball.x = 96
  ball.y = 64
  ball.vx = 1.5
  ball.vy = 1
  ball.colour = 7
}

fn update() {
  ball.x += ball.vx
  ball.y += ball.vy
  if ball.x < 4 || ball.x > 187 { ball.vx = -ball.vx }
  if ball.y < 4 || ball.y > 123 { ball.vy = -ball.vy }
}

fn draw() {
  clear(1)
  disc(ball.x, ball.y, 4, ball.colour)
}
```

Fields are separated by new lines or commas, and reached with a dot. A struct may
contain other structs and arrays. Struct variables exist only at the top of the
program (as a `var`), never as a `let` or a parameter, and one struct cannot be
assigned to another as a whole: copy the fields you need.

## Arrays

An array is a fixed row of values of one type, numbered from 0. Its size is part of
its type and never changes.

```wick try title="Arrays"
const COUNT = 5

var primes: int[COUNT] = [2, 3, 5, 7, 11]
var names: str[3] = ["RED", "GREEN", "BLUE"]
var visited: bool[8]              // all false

fn init() {
  let sum = 0
  for i in 0..COUNT { sum += primes[i] }
  trace(sum)
  trace(names[1])
  visited[3] = true
  primes[0] = 100
  trace(primes[0])
}
```

```trace
28
GREEN
100
```

Like structs, arrays exist only at the top of the program. A list in square brackets
gives the starting values of an array of numbers, bools or strings; elements you leave
off are zero.

Every time you use an index, the machine checks it. An index below 0 or past the end
stops the game with a `BOUNDS` fault and shows you the line, instead of quietly
damaging some other variable.

```wick fault=BOUNDS title="An index past the end"
var cells: int[4]                 // cells[0] … cells[3]

fn init() {
  let i = 4
  cells[i] = 1                    // there is no cells[4]
}
```

Arrays of structs are how a game keeps many things of one kind:

```wick try shot title="An array of structs"
const STARS = 40

struct Star { x: fix, y: fix, speed: fix }

var stars: Star[STARS]

fn init() {
  for i in 0..STARS {
    stars[i].x = rnd(SCREEN_W)
    stars[i].y = rnd(SCREEN_H)
    stars[i].speed = 0.25 + rndf()
  }
}

fn update() {
  for i in 0..STARS {
    stars[i].x -= stars[i].speed
    if stars[i].x < 0 { stars[i].x += SCREEN_W }
  }
}

fn draw() {
  clear(0)
  for i in 0..STARS {
    // Faster stars are nearer, so they are brighter.
    let colour = 2
    if stars[i].speed > 0.75 { colour = 4 }
    plot(stars[i].x, stars[i].y, colour)
  }
}
```

## References

Writing `stars[i].` over and over is tiring, and a function cannot take a whole
struct. A **reference** solves both. `&stars[i]` is a handle on that star: not a copy
of it, but a way to reach the real one. Its type is written `ref Star`.

```wick try title="References"
struct Enemy { hp: int, x: fix }

var enemies: Enemy[4]
var target: ref Enemy             // starts as nil: it refers to nothing

fn hurt(e: ref Enemy, amount: int) {
  e.hp -= amount                  // changes the real enemy
}

fn weakest() -> ref Enemy {
  let best = &enemies[0]
  for i in 1..4 {
    if enemies[i].hp < best.hp { best = &enemies[i] }
  }
  return best
}

fn init() {
  for i in 0..4 { enemies[i].hp = 10 + i }
  hurt(&enemies[2], 5)            // enemy 2 now has 7
  trace(enemies[2].hp)

  if target == nil { trace("no target yet") }
  target = weakest()
  trace(target.hp)
  trace(target == &enemies[2])    // two refs are equal when they refer to the same thing
}
```

```trace
7
no target yet
7
1
```

- `&` works on a struct: a struct variable, an element of an array of structs, or a
  struct inside another struct.
- Fields are reached through a reference with a plain dot.
- A reference can be kept in a `let`, a `var` or a struct field, passed to a function,
  returned and compared with `==` and `!=`.
- **`nil`** is the reference that refers to nothing. A `ref` variable is `nil` until
  you give it something. Using the fields of a `nil` reference is not checked and
  reads or writes the wrong memory, so test for `nil` first when it is possible.

## Bytes

`byte` is a type for storage only: a whole number from 0 to 255 that takes one byte of
memory instead of four. Use it for big arrays, such as a grid. Reading a `byte` gives
an `int`; storing a number into one keeps only its low 8 bits. Locals and parameters
cannot be `byte`s.

```wick try title="Bytes"
var grid: byte[1024]              // 1,024 bytes instead of 4,096

fn init() {
  grid[10] = 200
  grid[11] = 300                  // too big: only the low 8 bits fit
  trace(grid[10])
  trace(grid[11])
}
```

```trace
200
44
```

## Working with bits

For flags and other packed values, Wick has the bit operators: `&` (and), `|` (or),
`^` (exclusive or), `~` (flip every bit), `<<` (shift left) and `>>` (shift right,
keeping the sign). They work on `int`s.

```wick try title="Bits"
const SOLID = 1                   // bit 0
const DEADLY = 2                  // bit 1
const WATER = 4                   // bit 2

fn init() {
  let flags = SOLID | WATER       // 5: bits 0 and 2
  trace(flags & DEADLY != 0)      // is the deadly bit set?
  trace(flags & WATER != 0)
  trace(1 << 4)
  trace(0xF0 >> 4)
}
```

```trace
0
1
16
15
```

Note that `flags & DEADLY != 0` means `(flags & DEADLY) != 0`: in Wick the bit
operators are done before comparisons.

## The order of operators

From first done to last done. Operators on one row are done left to right.

| Operators | Meaning |
|---|---|
| `f(x)` `a[i]` `s.field` | call, index, field |
| `-x` `!x` `~x` `&x` | negate, not, flip bits, reference |
| `*` `/` `%` | multiply, divide, remainder |
| `+` `-` | add, subtract |
| `<<` `>>` | shifts |
| `&` | bit and |
| `^` | bit exclusive or |
| `\|` | bit or |
| `==` `!=` `<` `<=` `>` `>=` | comparisons (they do not chain) |
| `&&` | and |
| `\|\|` | or |

## Names and blocks

A name declared with `let` exists from its line to the end of the block (the `{ … }`)
it is in. An inner block may declare a name again; inside, the new one hides the old.
A local may also hide a global.

```wick try title="Blocks and names"
var speed = 10                    // a global

fn init() {
  let speed = 1                   // a local that hides the global here
  if speed == 1 {
    let speed = 99                // and one that hides the local in this block
    trace(speed)
  }
  trace(speed)
  show()
}

fn show() {
  trace(speed)                    // the global: init's locals are not visible here
}
```

```trace
99
1
10
```

Functions, values and struct types are named separately, so a variable may have the
same name as a function: `let tile = tile(3, 4)` is fine. You cannot name a function
of your own after a built-in function.

Inside functions the order of declarations does not matter: a function may use
constants, variables, structs and other functions declared further down. At the top
of the program it does: a constant used in another constant or in an array size must
be declared above the line that uses it.

## Lines and semicolons

A statement ends at the end of its line. To put two on one line, separate them with
`;`. A line that ends with an operator, a comma or an opening bracket continues on the
next line, so long expressions can be broken after an operator.

```wick try title="Lines"
fn init() {
  let a = 1; let b = 2            // two statements on one line
  let total = a +
              b +                 // continues after an operator
              3
  trace(total)
}
```

```trace
6
```

## What Wick does not have

Knowing the edges saves time looking for things that are not there.

- **No memory to ask for.** There is no `new` and nothing is ever freed. All data is a
  global of fixed size, or a local. When you need "a list of enemies", declare an
  array big enough and a flag or a counter for which entries are in use.
- **No text building.** Strings cannot be joined, cut or changed.
- **No floating-point numbers.** `fix` covers games well; mind its range.
- **No functions as values**, no classes, no modules: a cart is one program.
- **Limits.** A function may have about 255 parameters and locals together. Calls may
  go 256 deep.
  The compiled program may be 64 KB, and globals and strings together 32 KB.
