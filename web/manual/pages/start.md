# Quick start

Lantern is a fantasy console: a small game machine that never existed as hardware. It
has a 192 × 128 pixel screen with 16 colours, four sound channels and two game pads,
and it runs games written in its own little language, **Wick**. Everything a game is
made of (code, sprites, a tile map, sounds) lives in one text file called a **cart**.

This page gets a program of your own on the screen in a few minutes. You do not need
to have programmed before.

## The four rooms

- The [Library](#library) is the shelf of games. Pick one and play it.
- The **Player** runs a game full size.
- The [Studio](#studio) is where games are made: a code editor, a sprite editor, a map
  editor, a sound editor and a debugger, next to a console that runs your cart.
- The **Manual** is what you are reading.

Any game in the library can be opened in the studio. Reading and changing other
people's carts is the fastest way to learn.

## Your first program

Here is a complete Lantern program. Press **Try it**: the studio opens with this
program in its code editor, ready to run.

```wick try shot title="Hello, Lantern"
fn draw() {
  clear(1)
  print("HELLO, LANTERN", 54, 60, 6)
}
```

What it says:

- `fn draw() { … }` defines a function named `draw`. Lantern calls `draw` by itself,
  60 times a second, to paint the screen.
- `clear(1)` fills the screen with colour 1. The 16 colours are numbered 0 to 15;
  colour 1 is a dark purple called plum.
- `print("HELLO, LANTERN", 54, 60, 6)` writes the text with its top-left corner 54
  pixels from the left edge and 60 pixels from the top, in colour 6, lantern yellow.

Change the text, the numbers and the colours, and run it again with [[mod+enter]].
Position (0, 0) is the top-left corner of the screen; x grows to the right and y grows
**downward**.

## Make it move

A game keeps its state in variables, changes them a little in a function called
`update`, and paints the result in `draw`. Lantern calls `update` and then `draw`
60 times a second.

```wick try shot=40 ticks=80 title="A moving ball"
var x = 0

fn update() {
  x = x + 2
  if x > 192 { x = 0 }
}

fn draw() {
  clear(1)
  disc(x, 64, 6, 7)
}
```

`var x = 0` creates a variable that lives as long as the game runs. Each `update`
moves it 2 pixels to the right and sends it back to 0 when it has left the screen.
`disc(x, 64, 6, 7)` draws a filled circle of radius 6 at (`x`, 64) in colour 7.

## Make it listen

`held(BTN_LEFT)` is true while the left button is down. On a keyboard the direction
buttons are the arrow keys.

```wick try shot title="Steer the lantern" keys="0:- 5:RIGHT+DOWN"
var x = 92.0
var y = 60.0

fn update() {
  if held(BTN_LEFT) { x -= 1.5 }
  if held(BTN_RIGHT) { x += 1.5 }
  if held(BTN_UP) { y -= 1.5 }
  if held(BTN_DOWN) { y += 1.5 }
}

fn draw() {
  clear(1)
  sprite(1, x, y)
  print("ARROW KEYS MOVE", 51, 112, 3)
}
```

`sprite(1, x, y)` draws sprite number 1 from the cart's sprite sheet. The examples in
this manual all run in the same small cart, in which sprite 1 is a lantern. Open the
**Sprites** tab in the studio to see it, and to change it.

## The controls

A Lantern pad has a direction pad and three buttons.

| Pad | Keyboard | In a program |
|---|---|---|
| Left, right, up, down | Arrow keys, or A D W S | `BTN_LEFT` `BTN_RIGHT` `BTN_UP` `BTN_DOWN` |
| A | Z, K or the space bar | `BTN_A` |
| B | X or L | `BTN_B` |
| START | Enter | `BTN_START` |

A game controller works too, and on a phone a pad appears under the screen.

## The studio in a minute

- **Code** is the Wick program. Mistakes are marked on their line as you type.
- **Sprites** is the sheet of 256 little 8 × 8 pictures your game draws with.
- **Map** is a big grid of those pictures, for levels and backgrounds.
- **Sound** is where instruments, sound effects and music are made.
- **Debug** shows what the machine is doing: the trace log, variables, memory.

[[mod+enter]] runs the cart. [[mod+s]] keeps a draft in this browser.
**Export** gives you the whole cart as text, to save or share; **Import** takes one
back.

## The machine at a glance

| | |
|---|---|
| Screen | 192 × 128 pixels, 16 colours, 60 frames a second |
| Sprites | 256 sprites of 8 × 8 pixels, each with a byte of flags |
| Tile map | 128 × 64 tiles (a screen is 24 × 16 tiles) |
| Text | built-in font, 32 characters across and 16 lines down |
| Sound | 4 channels; 16 instruments, 48 patterns, 8 songs |
| Input | 2 pads with left, right, up, down, A, B and START |
| Numbers | `int` (whole numbers) and `fix` (numbers with a fraction) |
| Memory | 64 KB, of which 32 KB is free for your program's data |
| Speed | 500,000 instructions every sixtieth of a second |
| Saving | 16 numbers per cart that survive switching off |

## Where to go next

- The [tutorial](tutorial) builds a small complete game, one step at a time.
- The [language guide](wick) explains Wick properly.
- [All built-ins](reference) lists every function you can call, each with an example
  you can run.
- The [cheat sheet](cheatsheet) is the whole console on one page.
