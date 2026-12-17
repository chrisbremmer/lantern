# Cheat sheet

The whole console on one page. Every name links to its full entry.

## A program

```wick try shot title="Cheat sheet skeleton"
const SPEED = 1.5                 // constant
var x = 92.0                      // global variable

fn init() {                       // once, at the start
  music(0)
}

fn update() {                     // 60 times a second: change the game
  if held(BTN_LEFT) { x -= SPEED }
  if held(BTN_RIGHT) { x += SPEED }
  if pressed(BTN_A) { play(1) }
}

fn draw() {                       // then paint it
  clear(1)
  tiles(0, 0, 0, 0, 24, 16)
  sprite(1, x, 104)
}
```

## Types

| Type | Holds | Written |
|---|---|---|
| `int` | whole numbers, −2,147,483,648 to 2,147,483,647 | `42` `-7` `0xFF` `0b1010` `'A'` |
| `fix` | fractions, −32768 to 32767.99998, in steps of 1/65536 | `1.5` `0.25` |
| `bool` | true or false | `true` `false` |
| `str` | fixed text | `"HELLO"` |
| `byte` | 0–255, in globals, fields and arrays only | |
| `ref S` | a handle on a struct `S`, or `nil` | `&enemies[i]` |
| `struct` | named fields | `struct P { x: fix, y: fix }` |
| `T[N]` | `N` values of type `T`, numbered from 0 | `var a: int[8]` |

`int` becomes `fix` by itself. `fix` becomes `int` only with `int(x)` (rounds down),
`floor()`, `ceil()` or `round()`.

## Syntax

```wick title="Every statement"
const MAX = 8                             // constants and globals: top of the program
var score = 0
var speed: fix = 2                        // type written out
var table: int[4] = [10, 20, 30, 40]
struct Spark { x: fix, y: fix, alive: bool }
var sparks: Spark[MAX]

fn nearest(x: fix) -> ref Spark {         // parameters and a result
  let best = &sparks[0]                   // a local; & makes a reference
  for i in 1..MAX {                       // i = 1, 2, … MAX - 1
    if abs(sparks[i].x - x) < abs(best.x - x) { best = &sparks[i] }
  }
  return best
}

fn init() {
  let n = 0
  while n < 3 { n += 1 }                  // while
  loop {                                  // for ever, until break
    n -= 1
    if n == 0 { break }
  }
  for i in 6..0 step -2 {                 // 6, 4, 2
    if i == 4 { continue }
    score += table[i / 2]
  }
  if score > 50 && !sparks[0].alive {     // && and, || or, ! not
    nearest(10).alive = true
  } else if score == 0 {
    score = 1
  } else {
    score = int(speed * 2)                // fix to int needs int()
  }
}
```

## Operators

Done first at the top. All are left to right; comparisons do not chain.

| Operators | |
|---|---|
| `f(x)` `a[i]` `s.f` | call, index, field |
| `-x` `!x` `~x` `&x` | negate, not, flip bits, reference |
| `*` `/` `%` | `int / int` drops the fraction; `%` takes the sign of the left side |
| `+` `-` | |
| `<<` `>>` | shifts |
| `&` then `^` then `\|` | bit and, exclusive or, or |
| `==` `!=` `<` `<=` `>` `>=` | give a `bool` |
| `&&` then `\|\|` | and, or |
| `=` `+=` `-=` `*=` `/=` `%=` `&=` `\|=` `^=` `<<=` `>>=` | assignment (a statement, not an expression) |

## Built-in functions

{{builtin-table}}

## Buttons

| Button | Constant | Keyboard |
|---|---|---|
| Left | `BTN_LEFT` (0) | Left arrow, A |
| Right | `BTN_RIGHT` (1) | Right arrow, D |
| Up | `BTN_UP` (2) | Up arrow, W |
| Down | `BTN_DOWN` (3) | Down arrow, S |
| A | `BTN_A` (4) | Z, K, space |
| B | `BTN_B` (5) | X, L |
| START | `BTN_START` (6) | Enter |

## Colours

{{palette}}

## Numbers to remember

| | |
|---|---|
| Screen | 192 × 128 pixels; (0, 0) is top-left; y grows downward |
| Tiles on a screen | 24 × 16 |
| Text | 6 × 8 pixels per character; 32 × 16 characters on a screen |
| Sprite | 8 × 8 pixels; 256 of them, 16 per row of the sheet |
| Map | 128 × 64 cells; cell 0 is empty |
| A second | 60 frames |
| A full circle | 1.0 turns; 0.25 points down |
| Budget | 500,000 cycles per tick |
| Sound | 4 channels, 16 instruments, 48 patterns of up to 32 rows, 8 songs |
| Save slots | 16 `int`s, slots 0–15 |

## Memory

{{memory-map}}

## The cart file

| Section | Holds |
|---|---|
| header | `lantern cart v1`, then `title:` `author:` `desc:` |
| `== code ==` | the Wick program |
| `== sprites ==` | `# N` and 8 rows of 8 hex digits (`.` is 0) |
| `== flags ==` | `N: HH` |
| `== map ==` | `@ mx my`, then rows of two-digit hex cells (`..` is empty) |
| `== instruments ==` | `N: wave=… attack=… decay=… sustain=… release=… vibrato=… vibspeed=… sweep=…` |
| `== patterns ==` | `# N speed=S`, then rows: `C-4 0 f`, `off` or `...` |
| `== order ==` | four pattern numbers per row, `--` for none |
| `== songs ==` | `N: start=A end=B loop=C` |
