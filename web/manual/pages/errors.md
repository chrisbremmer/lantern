# When it goes wrong

Programs go wrong in three ways, and Lantern treats each differently.

1. **The program does not compile.** Wick checks the whole program before running it.
   If something is wrong, nothing runs and you get a list of errors, each with a line
   number.
2. **The program stops with a fault.** It was running and did something the machine
   cannot do, such as dividing by zero. The machine halts and shows where.
3. **The program runs, but does the wrong thing.** Nothing tells you. You have to
   look, and Lantern gives you tools for looking.

## Compiler errors

Every error has a line and column, a code and a message. The message says what the
compiler found and what it expected, and often how to fix it. In the studio's code
editor the line is marked, and the build status under the console lists the errors;
click one to jump to its line.

Fix the **first** error first. One mistake, such as a missing brace, can confuse the
compiler about everything after it.

| Code | What it means |
|---|---|
| `E_SYNTAX` | The text is not valid Wick: a missing brace or bracket, a stray word. |
| `E_UNDEFINED` | A name that does not exist: a variable, function, type or field. |
| `E_REDEFINED` | A name declared twice, or one that a built-in function already has. |
| `E_TYPE` | Two types that do not go together. |
| `E_ARGS` | A function called with too many or too few arguments. |
| `E_CONST` | Something that must be a constant is not, or a constant is out of range. |
| `E_LVALUE` | An assignment to something that cannot be assigned, such as a constant. |
| `E_CONTROL` | `break` or `continue` outside a loop. |
| `E_ENTRY` | `init`, `update` or `draw` declared with parameters or a result. |
| `E_LIMIT` | The program is too big for the machine. |

Here is one small program for each of the common ones. None of them compiles; that is
the point.

### E_UNDEFINED: a name that does not exist

Usually a spelling mistake. Names are case-sensitive: `Score` and `score` are
different names.

```wick error=E_UNDEFINED title="E_UNDEFINED"
var score = 0

fn update() {
  scroe += 1
}
```

### E_TYPE: types that do not go together

The most common one: a `fix` where an `int` is needed. Wrap the value in `int()` to
round it down, or make the variable a `fix`.

```wick error=E_TYPE title="E_TYPE: fix into int"
var lives = 3

fn update() {
  lives = lives * 0.5
}
```

Another: a number where a `bool` is needed. Wick does not treat 0 as false; write the
comparison out.

```wick error=E_TYPE title="E_TYPE: a number is not a bool"
var lives = 3

fn update() {
  if lives { lives -= 1 }
}
```

### E_ARGS: the wrong number of arguments

Look the function up in [All built-ins](reference): parameters shown with `= value`
may be left out, the others may not.

```wick error=E_ARGS title="E_ARGS"
fn draw() {
  plot(10, 20)
}
```

### E_SYNTAX: not valid Wick

Check brackets and braces first. This one is a comparison that tries to chain:

```wick error=E_SYNTAX title="E_SYNTAX"
var x = 5

fn update() {
  if 0 < x < 10 { x += 1 }
}
```

### E_CONST: not a constant

The starting value of a global must be something the compiler can work out. Give the
variable a plain value and set the real one in `init()`.

```wick error=E_CONST title="E_CONST"
var start = rnd(100)
```

### E_LVALUE: cannot be assigned

Only variables, array elements and fields can be changed.

```wick error=E_LVALUE title="E_LVALUE"
const SPEED = 2

fn update() {
  SPEED = 3
}
```

### E_REDEFINED: a name used twice

Also what you get when you name a function of your own after a built-in one.

```wick error=E_REDEFINED title="E_REDEFINED"
fn print() {
}
```

### E_CONTROL and E_ENTRY

`break` and `continue` only mean something inside a loop, and the three special
functions take no parameters and return nothing.

```wick error=E_CONTROL title="E_CONTROL"
fn update() {
  break
}
```

```wick error=E_ENTRY title="E_ENTRY"
fn update(speed: fix) {
}
```

## Faults

A fault stops the machine. The player shows a fault screen with the fault's name, a
message and the line of your program it happened on. Reset the cart to run it again.

{{faults}}

Three of these are ones you will really meet.

**`DIV_ZERO`**: test the divisor before dividing.

```wick fault=DIV_ZERO title="DIV_ZERO"
var caught = 0
var tries = 0

fn draw() {
  clear(1)
  print(caught * 100 / tries, 8, 8, 6)    // tries is 0
}
```

**`BOUNDS`**: an array index that is negative or too large. The classic causes are a
loop that runs one round too many (`0..COUNT` is right; counting up to and including
`COUNT` is not) and an index worked out from a position that has left the screen.

```wick fault=BOUNDS title="BOUNDS"
var row: int[24]

fn update() {
  let x = 200                     // off the right edge of the screen
  row[x / 8] = 1                  // cell 25 of a 24-cell row
}
```

**`CALL_OVERFLOW`**: a function that calls itself without a way out.

```wick fault=CALL_OVERFLOW title="CALL_OVERFLOW"
fn count(n: int) -> int {
  return count(n + 1)             // never stops
}

fn init() {
  trace(count(0))
}
```

## Slow and frozen games

The machine runs 500,000 instructions every sixtieth of a second, and then stops to
let the sound chip and the screen have their turn. If one `update()` and `draw()` need
more than that, they carry on in the next sixtieth, and the picture is shown later: the
game runs at 30 frames a second instead of 60, or slower. Nothing is lost and nothing
breaks; it just slows down. The Debug tab has a meter that shows how much of the
budget each frame uses.

A loop that never ends is the extreme case: `draw()` never finishes, so no new frame
is ever shown. The cart looks frozen but the machine is busy. Stop it and look for a
`while` whose condition never becomes false.

The usual ways to save time:

- Draw less. A `fill()` or `clear()` is far cheaper than many `plot()`s.
- Do not draw what is off the screen. With a scrolling map, pass `tiles()` only the
  24 × 16 cells that are visible.
- Check fewer pairs. Testing every enemy against every bullet grows fast.

## Finding a bug

**Look at values with `trace()`.** Put a `trace` where you think things go wrong and
read the log on the Debug tab. Trace a string first to label what follows.

```wick try title="Tracing"
var x = 3

fn half(n: int) -> int {
  trace("half was given")
  trace(n)
  return n / 2
}

fn init() {
  x = half(x) + half(x + 1)
  trace("x is now")
  trace(x)
}
```

```trace
half was given
3
half was given
4
x is now
3
```

The log keeps the first 10,000 lines, so a `trace` inside `update()` fills it in under
three minutes. Trace when something changes rather than on every frame.

**Stop the machine and look around.** On the Debug tab you can pause the cart, run it
one frame or one instruction at a time, and set a breakpoint on a line so that it
stops there. While it is stopped you can read every global variable, the stack and the
whole of memory.

## Things that surprise everyone once

- **`7 / 2` is 3.** Two `int`s divide to an `int`. Write `7.0 / 2` or `fix(7) / 2`.
- **A `fix` has a ceiling.** Past 32767 it wraps around. Multiplying two positions
  together is the usual way to get there.
- **y grows downward.** (0, 0) is the top-left corner. Moving up is subtracting.
- **Angles are in turns**, not degrees: a full circle is 1.0.
- **Everything leaves a trail.** You forgot `clear()` at the top of `draw()`.
- **The thing is there but hidden.** Later drawing covers earlier drawing; check the
  order in `draw()`.
- **It fires 60 times a second.** You used `held()` where you meant `pressed()`.
- **Sprite pixels are missing.** Colour 0 is transparent in sprites; see `key()`.
- **The map tile will not go away.** Tile 0 means "empty", so sprite 0 is never drawn
  by `tiles()`.
