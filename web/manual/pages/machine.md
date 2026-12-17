# How it runs

You can write games without reading this page. It is here for when you want to know
what the machine is actually doing: why a game slows down, what the debugger is
showing you, and why the same cart behaves the same everywhere.

## Ticks and frames

Sixty times a second the machine takes one step, called a **tick**. In a tick the CPU
runs your program for a while, and then the sound chip advances by one step.

What the CPU runs is decided by a fixed routine, the firmware:

1. When the cart starts, run `init()` once.
2. Then, for ever: read the buttons, run `update()`, run `draw()`, and **present**
   the frame, which means show the finished picture on the screen.

Presenting a frame ends the CPU's work for that tick. So normally one tick is one
`update()`, one `draw()` and one new picture: 60 frames a second.

A function that is missing is skipped. A program with only `init()` still presents a
frame every tick, showing whatever `init()` drew:

```wick try shot title="Only init"
fn init() {
  clear(1)
  print("DRAWN ONCE, SHOWN FOR EVER", 18, 60, 6)
}
```

The buttons are read at the start of each frame, just before `update()`. That is the
moment `pressed()` and `released()` compare against: they tell you what changed since
the previous frame.

`frame()` counts presented frames. It is 0 all through the first `update()` and
`draw()`.

## The cycle budget

Every instruction the CPU executes costs one **cycle**, and each tick has a budget of
**500,000 cycles**. If `update()` and `draw()` are done before the budget is used up,
which is the normal case, the rest of the tick is simply idle.

If the budget runs out first, the CPU stops exactly where it is and carries on from
there in the next tick with a fresh budget. No frame is presented in a tick that ends
this way. Your program does not notice anything, but the picture arrives a tick late: a
game that needs 600,000 cycles per frame runs at 30 frames a second. The music keeps
its speed, because the sound chip steps every tick whatever the CPU is doing.

A simple statement is a handful of instructions: `x += 1` on a global is four. Drawing
functions do work that is not in your program, so they are charged extra cycles in
proportion to it:

| Call | Extra cycles |
|---|---|
| `clear()` | 768 |
| `fill()`, `disc()` | 1 for every 32 pixels of the shape that are inside the clip rectangle |
| `line()`, `rect()`, `ring()` | 1 for every pixel of the shape inside the clip rectangle |
| `sprite()` | 32 for each 8 × 8 sprite of the block that is at least partly inside the clip rectangle |
| `tiles()` | 32 for each map cell asked for that is at least partly inside the clip rectangle, empty or not |
| `print()` | 16 for each character |
| `memcpy()`, `memset()` | 1 for every 32 bytes |
| `len()`, `trace()` of a string | 1 for every 32 characters |
| everything else | none |

To give a feeling for the size of the budget: clearing the screen and drawing a full
screen of tiles costs about 13,000 cycles, under 3% of it. Setting every pixel of the
screen with `plot()` in two nested loops costs about 320,000, nearly two thirds.
Prefer the big drawing calls to loops of small ones.

An instruction only starts while cycles are left, so one expensive call at the very
end of a tick can go a little over the budget. The overrun is not carried over.

## The CPU

Lantern's processor is a **stack machine**. It has no general registers; instructions
take their inputs from a stack of 32-bit values and put their results back on it.

- The **code** is up to 65,536 bytes of instructions in a ROM of its own. It is not in
  the 64 KB of memory, so a program cannot read or change its own code.
- The **data stack** holds 4,096 values. Locals, parameters and half-finished
  calculations live here.
- The **call stack** holds 256 return addresses: calls can nest that deep.
- Four registers: `PC` (which instruction is next), `SP` (how many values are on the
  data stack), `FP` (where the current function's locals start) and `cycles`
  (instructions executed since the cart started).

The Wick compiler turns your program into these instructions. The statement
`x = x + 2`, with `x` the first global, becomes four of them:

```text
LDG32 0x8000      push the 32-bit value at address 0x8000 (that is x)
PUSH8 2           push the number 2
ADD               take both off, push their sum
STG32 0x8000      take the sum off and store it at 0x8000
```

This is what the studio's Debug tab shows in its disassembly, with your source lines
next to it.

### Calling a function

Arguments are pushed in order, left to right. `CALL` records where to come back to and
makes the arguments the first locals of the function. The function's first instruction,
`ENTER`, makes room for the rest of its locals. `RET` hands back exactly one value;
a function with no result returns 0 and the caller throws it away.

Built-in functions are one instruction, `SYS`, with the number of the function. It
takes the arguments off the stack and puts one result on it.

## The instruction set

One byte says which instruction; some are followed by an operand. Operand types:
`i8` and `u8` are one byte (signed and unsigned), `i16` and `u16` two bytes, `i32`
four, lowest byte first. The stack column reads `( before -- after )` with the top of
the stack on the right.

{{opcodes}}

Comparisons and `LNOT` produce 1 for true and 0 for false. Dividing −2,147,483,648 by
−1 gives −2,147,483,648, and its remainder is 0.

## Faults

When the CPU cannot go on, the machine stops with a fault. These are all of them;
[When it goes wrong](errors-faults) shows how a Wick program runs into the ones that
matter.

{{faults}}

## Fixed-point numbers, exactly

A `fix` is a 32-bit whole number, called its **raw** value, that stands for
raw ÷ 65536. So 1.0 is stored as 65536, 0.5 as 32768 and −1.0 as −65536.

- Adding, subtracting, negating and comparing work on the raw values as if they were
  `int`s.
- Multiplying computes `a × b ÷ 65536` exactly and rounds **down**; then only the low
  32 bits are kept, which is where the wrap-around past 32767 comes from.
- Dividing computes `a × 65536 ÷ b` exactly and rounds **toward zero**.
- An `int` becomes a `fix` by multiplying by 65536. A `fix` becomes an `int` (with
  `int()`, `floor()`, or as a position passed to a drawing function) by rounding down.
- A literal such as `0.1` is rounded to the nearest raw value, so it is not exactly
  one tenth: it is 6554 ÷ 65536.

`sin()` and `cos()` use a table of 4,096 steps per turn. `print()` shows a `fix`
with two decimals and `trace()` with four; in both cases the extra digits are cut off,
not rounded.

```wick try title="Raw values"
fn init() {
  trace(bits(1.0))
  trace(bits(0.1))
  trace(bits(0.1 * 10))           // ten of them are 4 more than 1.0
  trace(-0.5)
  trace(int(-0.5))                // rounds down, to -1
}
```

```trace
65536
6554
65540
-0.5000
-1
```

## Random numbers

`rnd()` and `rndf()` step a generator called xorshift32. Its state is one unsigned
32-bit number `x`, kept in the `RNG` register:

```text
x = x xor (x shifted left by 13)
x = x xor (x shifted right by 17)
x = x xor (x shifted left by 5)        each step keeps the low 32 bits
```

`rnd(n)` steps the generator and returns `x` modulo `n` (or 0 when `n` is 0 or less).
`rndf()` steps it and returns the top 16 bits of `x` as the fraction of a `fix`.
`srand(s)` sets `x` to `s`; a seed of 0 is replaced by the default seed, `0x6C616E74`.

## The same everywhere

Lantern is deterministic. Give the machine the same cart, the same random seed and
the same buttons on the same ticks, and it produces exactly the same picture, the same
memory and the same sound registers, on every computer. Nothing from the outside
world leaks in: there is no clock to read and no true randomness.

That is why a game can be tested by replaying recorded button presses, and why a bug
you can reproduce once you can reproduce always.

## Starting up

When a cart is loaded or reset:

- All 64 KB of memory is set to zero.
- The cart's sprites, flags, map and sound data are copied to their places, and the
  starting values of your globals and your string literals are copied to `0x8000`.
- The palette, the remap table, the transparent colour, the camera and the clip
  rectangle are set to their defaults. The frame counter is 0 and the sound chip is
  silent.
- The random generator is given its seed.
- The save slots keep their contents: that is what they are for.

Then the firmware runs `init()`.
