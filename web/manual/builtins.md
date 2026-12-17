# Built-in functions, casts and constants

This file is the hand-written half of the reference. The other half (names, parameters,
defaults, results) is generated from src/spec/isa.js. Each "## name" section must have
a group, a one-line summary, a description and an example marked `try`; a unit test
fails if a built-in in the tables has no section here, or a section names nothing.

## clear
group: graphics
summary: Fill the whole screen with one colour.

Paints every pixel of the screen with colour `c`. It is almost always the first line
of `draw()`: without it, last frame's picture is still there and everything you draw
leaves a trail.

`clear` goes straight to the screen: the camera, the clip rectangle and `remap()` do
not affect it.

```wick try shot title="clear"
fn draw() {
  clear(13)                       // deep teal
  print("A CLEAN SCREEN", 54, 60, 5)
}
```

## plot
group: graphics
summary: Draw one pixel.

Sets the pixel at (`x`, `y`) to colour `c`. (0, 0) is the top-left corner of the
screen; x grows to the right up to 191 and y grows **downward** up to 127. A pixel
outside the screen is simply not drawn.

```wick try shot title="plot"
fn draw() {
  clear(0)
  // A sine wave, one pixel per column.
  for x in 0..SCREEN_W {
    plot(x, 64 + sin(fix(x) / 96) * 40, 6)
  }
}
```

## point
group: graphics
summary: Read the colour of a pixel on the screen.

Returns the colour number (0–15) of the pixel at (`x`, `y`), or 0 when that is off the
screen. Like the drawing functions it subtracts the camera first, so it reads the pixel
that `plot(x, y, c)` would write. It reads what is on the screen right now, so call it
after you have drawn.

```wick try shot title="point"
fn draw() {
  clear(0)
  disc(96, 64, 30, 9)
  // Walk a dot across the screen; it turns yellow while it is over the disc.
  let x = frame() % SCREEN_W
  let over = point(x, 64) == 9
  if over { disc(x, 64, 3, 6) } else { disc(x, 64, 3, 4) }
}
```

## line
group: graphics
summary: Draw a straight line between two points.

Draws from (`x0`, `y0`) to (`x1`, `y1`) in colour `c`. Both end points are drawn.

```wick try shot title="line"
fn draw() {
  clear(0)
  // A fan of lines from the bottom-left corner.
  for i in 0..12 {
    line(0, 127, 191, i * 11, 2 + i % 5)
  }
}
```

## rect
group: graphics
summary: Draw the outline of a rectangle.

Draws a one-pixel outline. (`x`, `y`) is the top-left corner; the rectangle is `w`
pixels wide and `h` pixels tall, so its right edge is at `x + w - 1`. Nothing is drawn
when `w` or `h` is 0 or less. For a solid rectangle use `fill()`.

```wick try shot title="rect"
fn draw() {
  clear(0)
  for i in 0..8 {
    rect(16 + i * 8, 8 + i * 6, 160 - i * 16, 112 - i * 12, 14)
  }
}
```

## fill
group: graphics
summary: Draw a solid rectangle.

Fills the rectangle whose top-left corner is (`x`, `y`), `w` pixels wide and `h` tall.
Nothing is drawn when `w` or `h` is 0 or less. Filling is cheap: a large `fill` costs
far fewer cycles than the same area drawn pixel by pixel.

```wick try shot title="fill"
fn draw() {
  clear(0)
  // The 16 colours, as a row of bars.
  for c in 0..16 {
    fill(c * 12, 24, 12, 80, c)
  }
}
```

## ring
group: graphics
summary: Draw the outline of a circle.

Draws a circle outline centred on (`x`, `y`) with radius `r`. The circle is `2r + 1`
pixels across. A radius of 0 draws one pixel; a negative radius draws nothing.

```wick try shot title="ring"
fn draw() {
  clear(0)
  // Ripples that grow and start again.
  let t = frame() % 40
  for i in 0..4 {
    ring(96, 64, t + i * 12, 15)
  }
}
```

## disc
group: graphics
summary: Draw a solid circle.

Fills a circle centred on (`x`, `y`) with radius `r`. The disc is `2r + 1` pixels
across. A radius of 0 draws one pixel; a negative radius draws nothing.

```wick try shot title="disc"
fn draw() {
  clear(1)
  disc(96, 64, 40, 7)             // a flame-coloured sun
  disc(96, 64, 30, 6)
  disc(84, 54, 6, 5)              // a highlight
}
```

## sprite
group: graphics
summary: Draw a sprite, or a block of sprites, from the sprite sheet.

Draws sprite number `n` (0–255) with its top-left corner at (`x`, `y`). A sprite is
8 × 8 pixels. Pixels in the transparent colour (colour 0 unless you change it with
`key()`) are not drawn, so the background shows through.

- `flip`: 1 mirrors the sprite left to right, 2 mirrors it top to bottom, 3 does both.
- `w` and `h`: draw a block `w` sprites wide and `h` tall from the sheet, starting at
  sprite `n`. The sheet is 16 sprites wide, so the sprite below number `n` is `n + 16`.
  A flip mirrors the whole block.

In the example cart sprite 1 is a lantern, 5 is a moth, and the tree is the 2 × 2 block
that starts at sprite 16.

```wick try shot title="sprite"
fn draw() {
  clear(1)
  sprite(1, 40, 60)               // the lantern
  sprite(5, 80, 60)               // the moth
  sprite(5, 100, 60, 2)           // upside down
  sprite(16, 130, 52, 0, 2, 2)    // the tree: 2 sprites wide, 2 tall
  sprite(16, 150, 52, 1, 2, 2)    // mirrored
}
```

## tiles
group: graphics
summary: Draw a rectangle of the tile map.

The tile map is a grid of 128 × 64 cells; each cell holds a sprite number. `tiles`
draws the block of cells that starts at cell (`mx`, `my`) and is `w` cells wide and `h`
cells tall, putting its top-left pixel at (`x`, `y`). Each cell is drawn as an 8 × 8
sprite. Cells that hold 0 are empty and are skipped.

One screen is 24 × 16 cells, so `tiles(0, 0, 0, 0, 24, 16)` draws the first screen of
the map.

With a `mask`, only cells whose sprite has at least one of those flag bits set are
drawn. That lets you draw the map in layers: for example everything first, then the
player, then only the tiles flagged "in front".

```wick try shot title="tiles"
fn draw() {
  clear(1)
  tiles(0, 0, 0, 0, 24, 16)       // the whole room
  sprite(1, 92, 104)
}
```

In the example cart the bricks have flag bit 0 set, so a mask of 1 draws only them:

```wick try shot title="tiles with a mask"
fn draw() {
  clear(1)
  tiles(0, 0, 0, 0, 24, 16, 1)    // only the bricks
}
```

## tile
group: graphics
summary: Read one cell of the tile map.

Returns the sprite number stored in map cell (`mx`, `my`), or 0 outside the map. The
cell under a pixel position is `tile(x / 8, y / 8)` when `x` and `y` are `int`s.

```wick try title="tile"
// Count the sparks (sprite 3) in the first screen of the map.
fn init() {
  let sparks = 0
  for my in 0..16 {
    for mx in 0..24 {
      if tile(mx, my) == 3 { sparks += 1 }
    }
  }
  trace(sparks)
}
```

```trace
6
```

## tile_set
group: graphics
summary: Change one cell of the tile map.

Stores sprite number `t` in map cell (`mx`, `my`). Nothing happens outside the map.
Use it to open doors, collect things that are part of the map, or build a level in
code. The change lasts until the cart is reset.

```wick try shot title="tile_set" ticks=120
fn update() {
  // Lay a brick on the floor row every 10 frames.
  if frame() % 10 == 0 {
    tile_set(2 + frame() / 10, 12, 2)
  }
}

fn draw() {
  clear(1)
  tiles(0, 0, 0, 0, 24, 16)
}
```

## flag
group: graphics
summary: Read the flag byte of a sprite.

Every sprite has one byte of flags: eight yes/no switches that mean whatever you
decide, set in the sprite editor. `flag(n)` returns the byte for sprite `n`. Test one
bit with `&`: bit 0 is 1, bit 1 is 2, bit 2 is 4, and so on.

The usual use is to ask about the map: "is the tile here solid?" In the example cart
bit 0 means solid (the bricks) and bit 1 means "can be picked up" (the sparks).

```wick try shot title="flag"
const SOLID = 1

fn solid(x: int, y: int) -> bool {
  return flag(tile(x / 8, y / 8)) & SOLID != 0
}

fn draw() {
  clear(1)
  tiles(0, 0, 0, 0, 24, 16)
  // A dot sweeps across; it is red wherever the tile under it is solid.
  let x = frame() * 2 % SCREEN_W
  if solid(x, 84) { disc(x, 84, 2, 8) } else { disc(x, 84, 2, 5) }
}
```

## flag_set
group: graphics
summary: Change the flag byte of a sprite.

Stores `v` (0–255) as the flag byte of sprite `n`. Every tile that uses that sprite
changes at once, because the flags belong to the sprite, not to the map cell.

```wick try shot title="flag_set"
fn init() {
  flag_set(4, 1)                  // grass now counts as flag bit 0, like the bricks
}

fn draw() {
  clear(1)
  tiles(0, 0, 0, 0, 24, 16, 1)    // so the mask draws bricks and grass
}
```

## print
group: graphics
summary: Draw text or a number.

Draws `v` with the top-left corner of the first character at (`x`, `y`), in colour
`c`. `v` may be a string, an `int` or a `fix`; a `fix` is shown with two decimals.

The built-in font has a 6 × 8 pixel cell for each character, so the screen holds 32
characters across and 16 lines down. Only the letter itself is drawn; the background
is left alone. In a string, `\n` starts a new line under the first character.

`print` returns the x position just after the last character. Use it to continue on
the same line, as the example does to put a number after a label.

```wick try shot title="print"
var score = 1250
var speed = 2.5

fn draw() {
  clear(1)
  let x = print("SCORE ", 8, 8, 4)
  print(score, x, 8, 6)
  x = print("SPEED ", 8, 20, 4)
  print(speed, x, 20, 6)
  print("TWO\nLINES", 8, 40, 5)
  // Centre a line: each character is 6 pixels wide.
  print("CENTRED", (SCREEN_W - 7 * 6) / 2, 100, 15)
}
```

## camera
group: graphics
summary: Scroll everything that is drawn afterwards.

Sets the camera position. From then on (`x`, `y`) is subtracted from the position of
everything you draw, so the point (`x`, `y`) of your game world lands in the top-left
corner of the screen. Call `camera()` with no arguments to go back to (0, 0), for
example before drawing the score so that it stays put.

```wick try shot title="camera" ticks=100
fn draw() {
  clear(1)
  // The world slides left and right; the room is drawn at world position (0, 0).
  camera(sin(fix(frame()) / 200) * 40, 0)
  tiles(0, 0, 0, 0, 24, 16)
  // The label is drawn with the camera back at (0, 0), so it does not move.
  camera()
  print("CAMERA", 4, 4, 6)
}
```

## clip
group: graphics
summary: Limit drawing to a rectangle of the screen.

After `clip(x, y, w, h)` nothing is drawn outside that rectangle (except by
`clear()`). The rectangle is in screen pixels: the camera does not move it. Call
`clip()` with no arguments to allow the whole screen again.

Use it for windows, split screens and wipes.

```wick try shot title="clip"
fn draw() {
  clear(0)
  // Only a window in the middle shows the room.
  clip(48, 32, 96, 64)
  fill(0, 0, 192, 128, 1)
  tiles(0, 0, 0, 0, 24, 16)
  clip()
  rect(47, 31, 98, 66, 6)
}
```

## remap
group: graphics
summary: Draw one colour as another.

After `remap(from, to)`, anything that would be drawn in colour `from` is drawn in
colour `to` instead. It affects shapes, text, sprites and tiles drawn afterwards, not
what is already on the screen. Call `remap()` with no arguments to put all 16 colours
back.

Use it to recolour a sprite: one drawing, several teams.

```wick try shot title="remap"
fn draw() {
  clear(1)
  sprite(1, 60, 60)               // as drawn
  remap(6, 15)                    // lantern yellow becomes ice
  remap(7, 14)                    // flame becomes sky
  sprite(1, 92, 60)
  remap()                         // back to normal
  sprite(1, 124, 60)
}
```

## key
group: graphics
summary: Choose the transparent colour of sprites and tiles.

Pixels of a sprite that have the key colour are not drawn. The key starts as colour 0.
`key(c)` makes another colour transparent; `key(-1)` turns transparency off, so sprites
are drawn as solid 8 × 8 squares.

```wick try shot title="key"
fn draw() {
  clear(2)
  sprite(1, 60, 60)               // colour 0 is see-through
  key(-1)                         // nothing is see-through
  sprite(1, 92, 60)
  key(6)                          // lantern yellow is see-through
  sprite(1, 124, 60)
  key()                           // back to colour 0
}
```

## palette
group: graphics
summary: Change one of the 16 screen colours.

Sets screen colour `i` to the red, green and blue values `r`, `g`, `b` (each 0–255).
Everything already drawn in that colour changes too, because the screen stores colour
numbers and the palette is applied when the frame is shown. That makes it the tool
for fades, flashes and day-to-night changes. Call `palette()` with no arguments to
restore all 16 default colours.

```wick try shot=45 title="palette" ticks=90
fn draw() {
  // Colour 1, the background, pulses between plum and a brighter purple.
  let glow = int(sin(fix(frame()) / 90) * 40) + 40
  palette(1, 43 + glow, 33 + glow, 64 + glow)
  clear(1)
  tiles(0, 0, 0, 0, 24, 16)
}
```

## held
group: input
summary: Is a button down right now?

Returns `true` on every frame the button `b` is down. Use it for things that continue
while the button is down, such as walking. `b` is one of the button constants
(`BTN_LEFT`, `BTN_RIGHT`, `BTN_UP`, `BTN_DOWN`, `BTN_A`, `BTN_B`, `BTN_START`); `p` is the pad, 0 for the
first player and 1 for the second. A button or pad that does not exist gives `false`.

```wick try shot title="held" keys="0:- 5:RIGHT 20:RIGHT+DOWN"
var x = 92.0
var y = 60.0

fn update() {
  if held(BTN_LEFT) { x -= 1 }
  if held(BTN_RIGHT) { x += 1 }
  if held(BTN_UP) { y -= 1 }
  if held(BTN_DOWN) { y += 1 }
}

fn draw() {
  clear(1)
  sprite(1, x, y)
  print("ARROWS MOVE", 63, 4, 3)
}
```

## pressed
group: input
summary: Did a button go down on this frame?

Returns `true` only on the first frame of a press: the button is down now and was up
on the previous frame. Use it for things that should happen once per press, such as
jumping, firing or moving a menu cursor.

```wick try shot title="pressed" keys="0:- 5:A 8:- 12:A 15:- 20:A"
var count = 0

fn update() {
  if pressed(BTN_A) { count += 1 }
}

fn draw() {
  clear(1)
  let x = print("A PRESSED ", 48, 56, 4)
  x = print(count, x, 56, 6)
  print(" TIMES", x, 56, 4)
}
```

## released
group: input
summary: Did a button come up on this frame?

Returns `true` only on the frame a button is let go: it is up now and was down on the
previous frame. Use it with `held()` for "charge and release" actions.

```wick try shot title="released" keys="0:- 3:A 25:-"
var power = 0
var shot = 0

fn update() {
  if held(BTN_A) { power = min(power + 2, 60) }
  if released(BTN_A) {
    shot = power                  // let go: fire with the power built up
    power = 0
  }
}

fn draw() {
  clear(1)
  print("HOLD A, THEN LET GO", 39, 20, 4)
  fill(66, 60, power, 6, 7)
  rect(65, 59, 62, 8, 3)
  let x = print("LAST SHOT ", 54, 90, 3)
  print(shot, x, 90, 6)
}
```

## play
group: sound
summary: Play a pattern once, as a sound effect.

Starts pattern number `pattern` (0–47) from its first row. A sound effect plays on top
of the music: while it lasts, the music on that channel is silent, and afterwards the
music carries on from where it would have been.

With no `channel`, the machine picks one: the first of channels 3, 2, 1, 0 that is
not already playing an effect (or channel 3 if all four are busy). Pass 0–3 to choose
the channel yourself; starting an effect on a channel replaces the effect that was
there. A pattern number that does not exist does nothing.

In the example cart pattern 1 is a chime and pattern 2 is a thud.

```wick try shot title="play" keys="0:- 10:A 14:- 30:B"
fn update() {
  if pressed(BTN_A) { play(1) }   // chime
  if pressed(BTN_B) { play(2) }   // thud
}

fn draw() {
  clear(1)
  print("A: CHIME   B: THUD", 42, 60, 5)
}
```

## music
group: sound
summary: Start a song, or stop the music.

`music(n)` starts song `n` (0–7) from its beginning; it replaces any song that was
playing. `music()` with no argument stops the music. A song is a run of rows in the
order list, each naming a pattern for each of the four channels; it may loop for ever.
See [the sound chip](sound).

```wick try shot title="music" keys="0:- 40:A"
var on = true

fn init() {
  music(0)
}

fn update() {
  if pressed(BTN_A) {
    on = !on
    if on { music(0) } else { music() }
  }
}

fn draw() {
  clear(1)
  if on { print("MUSIC ON  (A STOPS IT)", 30, 60, 6) }
  else { print("MUSIC OFF (A STARTS IT)", 27, 60, 3) }
}
```

## silence
group: sound
summary: Stop sound effects.

Stops the sound effect on `channel` (0–3), or on all four channels when called with no
argument. The music is not stopped: use `music()` for that. If a song is playing, its
next note on that channel is heard again.

```wick try shot title="silence" keys="0:- 10:A 40:B"
fn update() {
  if pressed(BTN_A) { play(0, 3) }      // a long effect: the tune, on channel 3
  if pressed(BTN_B) { silence(3) }      // cut it short
}

fn draw() {
  clear(1)
  print("A: PLAY   B: SILENCE", 36, 60, 5)
}
```

## sin
group: math
summary: The sine of an angle given in turns.

Angles in Lantern are measured in **turns**: 1.0 is a full circle, 0.5 is half of one,
0.25 is a right angle. `sin(t)` returns a `fix` between −1 and 1. Because y grows
downward on the screen, a positive sine moves things down.

`sin` and `cos` are what you use for anything that swings, bobs, circles or pulses.

```wick try title="sin"
fn init() {
  trace(sin(0))
  trace(sin(0.25))
  trace(sin(0.5))
  trace(sin(0.75))
}
```

```trace
0.0000
1.0000
0.0000
-1.0000
```

## cos
group: math
summary: The cosine of an angle given in turns.

`cos(t)` is `sin(t + 0.25)`: a `fix` between −1 and 1. A point at angle `t` on a
circle of radius `r` around (`cx`, `cy`) is at `(cx + cos(t) * r, cy + sin(t) * r)`.

```wick try shot title="cos"
fn draw() {
  clear(0)
  ring(96, 64, 40, 2)
  // One trip round the circle every two seconds.
  let t = fix(frame()) / 120
  disc(96 + cos(t) * 40, 64 + sin(t) * 40, 4, 6)
}
```

## atan2
group: math
summary: The angle of a direction, in turns.

Gives the angle of the arrow that goes `dx` to the right and `dy` down, as a `fix`
from 0 up to (not including) 1. Note the order: **dy first**. Right is 0, down is
0.25, left is 0.5, up is 0.75. `atan2(0, 0)` is 0.

Use it to aim: the angle from an enemy to the player is
`atan2(player_y - enemy_y, player_x - enemy_x)`, and the enemy then moves by
`cos(angle)` and `sin(angle)`.

```wick try title="atan2"
fn init() {
  trace(atan2(0, 1))              // right
  trace(atan2(1, 0))              // down
  trace(atan2(0, -1))             // left
  trace(atan2(-1, 0))             // up
}
```

```trace
0.0000
0.2500
0.5000
0.7500
```

## sqrt
group: math
summary: Square root.

Returns the square root of `x` as a `fix`. Zero and negative numbers give 0.

The distance between two points is `sqrt(dx * dx + dy * dy)`. Mind the size of the
numbers: a `fix` cannot hold more than 32767, so that formula only works while the
squares add up to less than that (distances under about 180 pixels). To compare
distances, compare the squares and skip the root.

```wick try title="sqrt"
fn init() {
  trace(sqrt(16))
  trace(sqrt(2))                  // 1.41421…: trace cuts off after four decimals
  trace(sqrt(-4))
}
```

```trace
4.0000
1.4141
0.0000
```

## abs
group: math
summary: The value without its sign.

Returns `x` if it is positive and `-x` if it is negative. The result has the type of
the argument: `int` in, `int` out; `fix` in, `fix` out.

```wick try title="abs"
fn init() {
  trace(abs(-3))
  trace(abs(-2.5))
  // Two things are close when both distances are small.
  let near = abs(10 - 14) < 6 && abs(50 - 47) < 6
  trace(near)
}
```

```trace
3
2.5000
1
```

## min
group: math
summary: The smaller of two values.

If both arguments are `int` the result is an `int`; if either is a `fix`, the result
is a `fix`.

```wick try title="min"
fn init() {
  trace(min(3, 7))
  trace(min(2.5, 2))
}
```

```trace
3
2.0000
```

## max
group: math
summary: The larger of two values.

If both arguments are `int` the result is an `int`; if either is a `fix`, the result
is a `fix`.

```wick try title="max"
fn init() {
  trace(max(3, 7))
  trace(max(2, 4.5))
}
```

```trace
7
4.5000
```

## clamp
group: math
summary: Keep a value between a low and a high limit.

Returns `lo` if `x` is below it, `hi` if `x` is above it, and `x` otherwise. If all
three arguments are `int` the result is an `int`; otherwise it is a `fix`.

The everyday use is keeping something on the screen.

```wick try shot title="clamp" keys="0:RIGHT"
var x = 150.0

fn update() {
  if held(BTN_LEFT) { x -= 3 }
  if held(BTN_RIGHT) { x += 3 }
  x = clamp(x, 0, SCREEN_W - 8)   // the sprite is 8 wide
}

fn draw() {
  clear(1)
  sprite(1, x, 60)
  print("IT STOPS AT THE EDGES", 33, 100, 3)
}
```

## sgn
group: math
summary: The sign of a value: -1, 0 or 1.

Returns the `int` −1 for a negative number, 0 for zero and 1 for a positive number,
whether the argument is an `int` or a `fix`.

```wick try title="sgn"
fn init() {
  trace(sgn(-4.2))
  trace(sgn(0))
  trace(sgn(17))
}
```

```trace
-1
0
1
```

## floor
group: math
summary: Round down to a whole number.

Returns the largest `int` that is not above `x`. Negative numbers go further from
zero: `floor(-2.5)` is −3. This is the same as the cast `int(x)`.

```wick try title="floor"
fn init() {
  trace(floor(2.7))
  trace(floor(-2.5))
}
```

```trace
2
-3
```

## ceil
group: math
summary: Round up to a whole number.

Returns the smallest `int` that is not below `x`. Negative numbers go toward zero:
`ceil(-2.5)` is −2. It answers questions such as "how many rows of 8 do I need for 20
things?": `ceil(fix(20) / 8)` is 3.

```wick try title="ceil"
fn init() {
  trace(ceil(2.1))
  trace(ceil(-2.5))
}
```

```trace
3
-2
```

## round
group: math
summary: Round to the nearest whole number.

Returns the nearest `int`. A value exactly half way between two whole numbers goes
up: `round(2.5)` is 3 and `round(-2.5)` is −2.

```wick try title="round"
fn init() {
  trace(round(2.4))
  trace(round(2.5))
  trace(round(-2.5))
}
```

```trace
2
3
-2
```

## rnd
group: math
summary: A random whole number.

Returns a random `int` from 0 up to `n - 1`. `rnd(6)` is one of 0, 1, 2, 3, 4, 5; add 1
for a dice roll. If `n` is 0 or negative the result is 0.

The numbers come from a generator inside the machine. Started from the same seed it
always gives the same sequence (see `srand()`), which is what makes a recorded game
replay exactly.

```wick try shot title="rnd"
fn draw() {
  // Thirty new random discs every frame.
  for i in 0..30 {
    disc(rnd(SCREEN_W), rnd(SCREEN_H), 1 + rnd(4), 1 + rnd(15))
  }
}
```

## rndf
group: math
summary: A random fraction.

Returns a random `fix` from 0 up to (not including) 1. Multiply it for another range:
`rndf() * 4 - 2` is somewhere from −2 up to 2.

```wick try shot title="rndf" ticks=60
var x = 96.0
var y = 64.0

fn update() {
  // A drunkard's walk: a small random step each frame.
  x = clamp(x + rndf() * 4 - 2, 0, 191)
  y = clamp(y + rndf() * 4 - 2, 0, 127)
}

fn draw() {
  plot(x, y, 6)
}
```

## srand
group: math
summary: Seed the random generator.

Sets the state of the generator. After `srand(s)` with the same `s`, `rnd()` and
`rndf()` give the same sequence every time. A seed of 0 is replaced by the machine's
default seed.

Two uses: a level that is "random" but the same on every visit, and, as below,
re-seeding at the top of `draw()` so that randomly placed things stay where they are
from frame to frame.

```wick try shot title="srand"
fn draw() {
  clear(0)
  srand(7)                        // the same 60 stars every frame
  for i in 0..60 {
    plot(rnd(SCREEN_W), rnd(SCREEN_H), 2 + rnd(4))
  }
}
```

After `srand(1)` the first two results of `rnd(100)` are always these:

```wick title="srand is repeatable"
fn init() {
  srand(1)
  trace(rnd(100))
  trace(rnd(100))
}
```

```trace
69
89
```

## lerp
group: math
summary: A value part of the way from a to b.

`lerp(a, b, t)` is `a + (b - a) * t`: `a` when `t` is 0, `b` when `t` is 1, half way
between at 0.5. The result is a `fix`. `t` is not limited to 0–1; outside it the
result goes beyond `a` or `b`.

Calling it every frame with a small `t` makes one value glide toward another, fast at
first and then gently: the standard smooth camera.

```wick try shot title="lerp" keys="0:- 10:RIGHT 14:-" ticks=40
var target = 20.0
var x = 20.0

fn update() {
  if pressed(BTN_RIGHT) { target = 160 }
  if pressed(BTN_LEFT) { target = 20 }
  x = lerp(x, target, 0.1)        // go a tenth of the remaining way each frame
}

fn draw() {
  clear(1)
  ring(target + 4, 64, 6, 2)
  sprite(1, x, 60)
  print("LEFT / RIGHT", 60, 100, 3)
}
```

## peek
group: memory
summary: Read one byte of memory.

Returns the byte (0–255) at address `addr`. Everything the machine has is in its 64 KB
of memory: the screen, the sprites, the map, the sound data and the hardware
registers. See the [memory map](memory). Addresses wrap around: only the low 16 bits
count.

```wick try shot title="peek" keys="0:- 5:LEFT+A"
fn draw() {
  clear(1)
  // 0x7150 is the BTN0 register: one bit per button of pad 1.
  let buttons = peek(0x7150)
  for bit in 0..7 {
    let lit = buttons >> bit & 1 == 1
    if lit { fill(40 + bit * 16, 56, 12, 12, 6) } else { rect(40 + bit * 16, 56, 12, 12, 3) }
  }
  print("PRESS SOME BUTTONS", 42, 84, 3)
}
```

## poke
group: memory
summary: Write one byte of memory.

Stores the low 8 bits of `v` at address `addr`. Writing to the screen, the sprite
sheet, the map or a register has the same effect as the function that normally does
it: the hardware reads memory every time it draws.

```wick try shot title="poke"
fn draw() {
  clear(0)
  // The screen starts at address 0. A row is 96 bytes; each byte is two pixels.
  for i in 0..96 {
    poke(60 * 96 + i, 0x6e)       // row 60: sky and lantern pixels in turn
  }
  // Sprite 1 starts at 0x3004 on the sprite sheet: recolour the first two
  // pixels of its top row.
  poke(0x3004, 0xff)
  sprite(1, 92, 70)
}
```

## peek32
group: memory
summary: Read a 32-bit number from memory.

Reads four bytes starting at `addr` as one signed 32-bit `int` (lowest byte first).
This is how the machine stores `int` and `fix` globals, the frame counter and the save
slots.

```wick try shot title="peek32"
fn draw() {
  clear(1)
  // 0x715C is the FRAME register: the same number frame() returns.
  let x = print("FRAME REGISTER ", 30, 60, 4)
  print(peek32(0x715C), x, 60, 6)
}
```

## poke32
group: memory
summary: Write a 32-bit number to memory.

Stores `v` as four bytes starting at `addr` (lowest byte first): the counterpart of
`peek32()`. To store a `fix` this way, pass its raw value, `bits(x)`.

```wick try title="poke32"
var a = 1
var b = 2

fn init() {
  // Globals start at 0x8000 in the order they are declared; an int takes 4 bytes.
  poke32(0x8004, 500)             // so this changes b
  trace(a)
  trace(b)
}
```

```trace
1
500
```

## memcpy
group: memory
summary: Copy a block of memory.

Copies `n` bytes from address `src` to address `dst`. The two ranges may overlap; the
copy is still right. Nothing happens when `n` is 0 or less.

```wick try shot title="memcpy"
fn draw() {
  clear(1)
  tiles(0, 0, 0, 0, 24, 8)
  print("TOP HALF", 72, 28, 6)
  // The screen is 128 rows of 96 bytes from address 0.
  // Copy rows 0-63 over rows 64-127.
  memcpy(64 * 96, 0, 64 * 96)
}
```

## memset
group: memory
summary: Fill a block of memory with one byte.

Stores the low 8 bits of `v` in each of the `n` bytes starting at `dst`. Nothing
happens when `n` is 0 or less.

```wick try shot title="memset"
fn draw() {
  clear(0)
  // A screen byte holds two pixels, so 0x22 is two pixels of colour 2.
  memset(32 * 96, 0x22, 16 * 96)  // rows 32-47
  memset(80 * 96, 0x6e, 16 * 96)  // rows 80-95: sky and lantern stripes
}
```

## frame
group: system
summary: How many frames have been shown so far.

Returns the number of frames presented since the cart started: 0 during the first
`update()` and `draw()`, then 1, 2, 3 … It goes up by 60 every second while the game
keeps up. It is the simplest clock there is: use it to blink, to animate and to time
things.

```wick try shot title="frame" ticks=50
fn draw() {
  clear(1)
  let x = print("FRAME ", 66, 40, 4)
  print(frame(), x, 40, 6)
  // On for 30 frames, off for 30: a half-second blink.
  if frame() / 30 % 2 == 0 { print("BLINK", 81, 60, 5) }
  // A four-step animation, one step every 8 frames.
  let pose = frame() / 8 % 4
  fill(72 + pose * 12, 84, 10, 10, 7)
}
```

## trace
group: system
summary: Write a value to the trace log, for debugging.

Appends `v` (a string, an `int`, a `fix` or a `bool`) to the trace log. A `fix` is
written with four decimals and a `bool` as 1 or 0. The log is not part of the game:
players never see it. In the studio it is on the Debug tab.

It is the quickest way to find out what your program is really doing: trace a value
and look.

```wick try title="trace"
fn init() {
  trace("hello")
  trace(6 * 7)
  trace(1.5)
  trace(3 > 2)
}
```

```trace
hello
42
1.5000
1
```

## len
group: system
summary: The length of a string.

Returns the number of characters in `s`. A `nil` string has length 0.

```wick try shot title="len"
var message = "RIGHT IN THE MIDDLE"

fn draw() {
  clear(1)
  // Centre any string: each character is 6 pixels wide.
  print(message, (SCREEN_W - len(message) * 6) / 2, 60, 6)
}
```

## char_at
group: system
summary: The character code at a position in a string.

Returns the code of character number `i` of `s`, counting from 0. Compare it with a
character literal such as `'#'`. A `nil` string gives 0. The index is not checked:
keep `i` below `len(s)`.

Strings make handy little maps and tables: one character per thing.

```wick try shot title="char_at"
var row = "#..##.#...##..#."

fn draw() {
  clear(1)
  // Draw a brick for every '#'.
  for i in 0..len(row) {
    if char_at(row, i) == '#' { sprite(2, 32 + i * 8, 60) }
  }
}
```

## save
group: system
summary: Store a number that survives switching off.

A cart has 16 save slots, numbered 0–15. `save(slot, v)` stores the `int` `v` in a
slot; it is still there after a reset and the next time the cart is played. A slot
number outside 0–15 does nothing.

Slots hold `int`s. To keep a `fix`, store `bits(x)` and read it back with
`from_bits(load(slot))`.

```wick try shot title="save"
var runs = 0

fn init() {
  runs = load(0) + 1              // slot 0: how many times this cart has started
  save(0, runs)
}

fn draw() {
  clear(1)
  let x = print("STARTED ", 48, 60, 4)
  x = print(runs, x, 60, 6)
  print(" TIMES", x, 60, 4)
  print("RESET TO COUNT AGAIN", 36, 80, 3)
}
```

## load
group: system
summary: Read a save slot.

Returns the `int` stored in save slot `slot` (0–15). A slot that has never been saved
holds 0; a slot number outside 0–15 gives 0.

```wick try shot title="load" keys="0:- 5:A 8:- 12:A 15:- 20:A"
var best = 0
var score = 0

fn init() {
  best = load(1)                  // slot 1: the best score so far
}

fn update() {
  if pressed(BTN_A) { score += 10 }
  if score > best {
    best = score
    save(1, best)
  }
}

fn draw() {
  clear(1)
  let x = print("SCORE ", 60, 50, 4)
  print(score, x, 50, 5)
  x = print("BEST  ", 60, 62, 4)
  print(best, x, 62, 6)
  print("A ADDS 10", 69, 90, 3)
}
```

## int
group: casts
summary: Convert to an int.

`int(x)` turns a `fix` into an `int` by rounding **down** (so `int(-0.5)` is −1), turns
a `bool` into 1 or 0, and leaves an `int` as it is. Wick never turns a `fix` into an
`int` by itself; this is how you ask for it.

```wick try title="int"
fn init() {
  trace(int(3.7))
  trace(int(-0.5))
  trace(int(true))
  let lives: int = int(2.9)
  trace(lives)
}
```

```trace
3
-1
1
2
```

## fix
group: casts
summary: Convert to a fix.

`fix(x)` turns an `int` into a `fix` (and leaves a `fix` as it is). You need it when
you want a division of two `int`s to keep its fraction: `7 / 2` is 3, but
`fix(7) / 2` is 3.5.

```wick try title="fix"
fn init() {
  trace(7 / 2)
  trace(fix(7) / 2)
  trace(fix(frame()) / 60)        // seconds, with a fraction
}
```

```trace
3
3.5000
0.0000
```

## bits
group: casts
summary: The raw 32-bit pattern of a fix, as an int.

A `fix` is stored as a whole number of 65536ths. `bits(x)` gives that whole number:
`bits(1.0)` is 65536 and `bits(0.5)` is 32768. Use it to put a `fix` where only an
`int` fits, such as a save slot.

```wick try title="bits"
fn init() {
  trace(bits(1.0))
  trace(bits(0.5))
  trace(bits(-1.0))
}
```

```trace
65536
32768
-65536
```

## from_bits
group: casts
summary: Make a fix from its raw 32-bit pattern.

The reverse of `bits()`: `from_bits(n)` is the `fix` whose value is `n / 65536`.

```wick try title="from_bits"
fn init() {
  trace(from_bits(32768))
  // Keep a fix in a save slot.
  save(2, bits(12.25))
  trace(from_bits(load(2)))
}
```

```trace
0.5000
12.2500
```

## BTN_LEFT
group: constants
summary: The left direction button.

The number of the left button on the direction pad, for `held()`, `pressed()` and
`released()`. On a keyboard it is the left arrow key or A.

```wick try shot title="BTN_LEFT" keys="0:LEFT"
var x = 150.0

fn update() {
  if held(BTN_LEFT) { x -= 2 }
  if x < -8 { x = 192 }
}

fn draw() {
  clear(1)
  sprite(1, x, 60)
  print("HOLD LEFT", 69, 100, 3)
}
```

## BTN_RIGHT
group: constants
summary: The right direction button.

The number of the right button on the direction pad. On a keyboard it is the right
arrow key or D.

```wick try shot title="BTN_RIGHT" keys="0:RIGHT"
var x = 20.0

fn update() {
  if held(BTN_RIGHT) { x += 2 }
  if x > 192 { x = -8 }
}

fn draw() {
  clear(1)
  sprite(1, x, 60)
  print("HOLD RIGHT", 66, 100, 3)
}
```

## BTN_UP
group: constants
summary: The up direction button.

The number of the up button on the direction pad. On a keyboard it is the up arrow key
or W. Up means a smaller y.

```wick try shot title="BTN_UP" keys="0:UP"
var y = 100.0

fn update() {
  if held(BTN_UP) { y -= 2 }
  if y < -8 { y = 128 }
}

fn draw() {
  clear(1)
  sprite(1, 92, y)
  print("HOLD UP", 75, 116, 3)
}
```

## BTN_DOWN
group: constants
summary: The down direction button.

The number of the down button on the direction pad. On a keyboard it is the down arrow
key or S. Down means a larger y.

```wick try shot title="BTN_DOWN" keys="0:DOWN"
var y = 10.0

fn update() {
  if held(BTN_DOWN) { y += 2 }
  if y > 128 { y = -8 }
}

fn draw() {
  clear(1)
  sprite(1, 92, y)
  print("HOLD DOWN", 69, 4, 3)
}
```

## BTN_A
group: constants
summary: The A button, the main action.

The number of the A button. On a keyboard it is Z, K or the space bar. By convention A
is the main action: jump, fire, confirm.

```wick try shot title="BTN_A" keys="0:- 8:A"
var y = 96.0
var vy = 0.0

fn update() {
  if pressed(BTN_A) && y >= 96 { vy = -4 }   // jump, but only from the ground
  vy += 0.25                                 // gravity
  y = min(y + vy, 96)
}

fn draw() {
  clear(1)
  fill(0, 104, 192, 24, 2)
  sprite(1, 92, y)
  print("A JUMPS", 75, 20, 3)
}
```

## BTN_B
group: constants
summary: The B button, the second action.

The number of the B button. On a keyboard it is X or L. By convention B is the second
action: run, cancel, use an item.

```wick try shot title="BTN_B" keys="0:RIGHT 10:RIGHT+B"
var x = 0.0

fn update() {
  // Hold B to run.
  let speed = 1
  if held(BTN_B) { speed = 3 }
  if held(BTN_RIGHT) { x += speed }
  if held(BTN_LEFT) { x -= speed }
}

fn draw() {
  clear(1)
  sprite(1, x, 60)
  print("HOLD B TO RUN", 57, 100, 3)
}
```

## BTN_START
group: constants
summary: The START button.

The number of the START button. On a keyboard it is Enter. By convention START begins
the game and pauses it.

```wick try shot title="BTN_START" keys="0:- 10:START"
var paused = false
var x = 0

fn update() {
  if pressed(BTN_START) { paused = !paused }
  if !paused { x = (x + 2) % 192 }
}

fn draw() {
  clear(1)
  sprite(1, x, 60)
  if paused { print("PAUSED", 78, 40, 6) }
  print("START PAUSES", 60, 100, 3)
}
```

## SCREEN_W
group: constants
summary: The width of the screen in pixels: 192.

The screen is 192 pixels wide; x runs from 0 at the left edge to 191 at the right. Use
the constant instead of the number so that the code says what it means.

```wick try shot title="SCREEN_W"
fn draw() {
  clear(1)
  line(0, 64, SCREEN_W - 1, 64, 2)          // edge to edge
  disc(SCREEN_W / 2, 64, 6, 6)              // the middle
}
```

## SCREEN_H
group: constants
summary: The height of the screen in pixels: 128.

The screen is 128 pixels tall; y runs from 0 at the top edge to 127 at the bottom.

```wick try shot title="SCREEN_H"
fn draw() {
  clear(1)
  line(96, 0, 96, SCREEN_H - 1, 2)          // top to bottom
  fill(0, SCREEN_H - 8, SCREEN_W, 8, 12)    // a strip of ground along the bottom
}
```
