# Screen and colours

The screen is 192 pixels wide and 128 pixels tall and is redrawn 60 times a second.
Each pixel holds a colour number from 0 to 15. Position (0, 0) is the top-left pixel,
(191, 127) the bottom-right; x grows to the right and y grows downward.

The built-in functions that draw are described one by one under
[Graphics functions](ref-graphics). This page is about how the pieces fit together.

## The palette

A colour number picks one of 16 colours from the palette. When a cart starts, the
palette is **Lantern-16**:

{{palette}}

The palette is not fixed. `palette()` changes what a colour number looks like, and
because the screen stores numbers, not colours, everything already drawn in that
number changes with it. The new palette takes effect when the frame is presented.
`palette()` with no arguments restores Lantern-16.

## How a pixel gets drawn

Everything that draws (except `clear()`) sends each of its pixels through the same
three steps:

1. **Camera.** The camera position is subtracted: a pixel drawn at (x, y) lands on the
   screen at (x − camera x, y − camera y). Set it with `camera()`.
2. **Clip.** If that screen position is outside the clip rectangle, or off the screen,
   the pixel is dropped. Set the rectangle with `clip()`; it starts as the whole
   screen.
3. **Remap.** The colour is looked up in the remap table and the result is written.
   The table starts as 0 → 0, 1 → 1 and so on; `remap()` changes entries.

All three settings stay as they are until you change them. They are not reset at the
start of a frame, so a `camera()` left on in one frame is still on in the next.

`clear()` skips all three steps: it always fills the whole screen with the colour you
give. `point()` uses the camera but ignores the clip rectangle and the remap table.

Positions may be far outside the screen (anything from −32768 to 32767), and drawing a
huge shape that is mostly off the screen is not slow: only the part inside the clip
rectangle is worked on.

## Shapes

- `line()` draws both end points and a one-pixel-wide path between them.
- `rect()` and `fill()` take a top-left corner and a size. A width or height of 0 or
  less draws nothing.
- `disc()` and `ring()` take a centre and a radius and are `2r + 1` pixels across. A
  pixel `dx` across and `dy` down from the centre belongs to the disc when
  `dx*dx + dy*dy <= r*r + r`. The ring is the outer edge of that disc.

## Sprites

The sprite sheet is a 128 × 128 pixel picture cut into 256 sprites of 8 × 8. Sprites
are numbered along the rows: 0 to 15 across the top row, 16 to 31 on the next, and so
on, so the sprite under number `n` is `n + 16`.

`sprite()` copies one sprite, or a block of them, to the screen. Pixels in the
**key** colour are left out, which is how a sprite gets its outline. The key starts as
colour 0; `key()` changes it.

Colour 0 is therefore special in sprite art: it means "see-through". If you need a
black-looking pixel in a sprite, change the key, or redefine another colour with
`palette()`.

A block that starts near the right or bottom edge of the sheet does not wrap round;
the part that would be off the sheet is not drawn.

## Flags

Each sprite has a byte of **flags**: eight switches, bits 0 to 7, that you set in the
sprite editor. Lantern gives them no meaning; your game does. Typical meanings are
"solid", "deadly", "ladder" and "collectable". `flag()` reads the byte, and the
`mask` argument of `tiles()` draws only tiles that have certain bits set.

## The tile map

The map is a grid 128 cells wide and 64 tall. Each cell holds one byte: the number of
the sprite to draw there, with 0 meaning "nothing". A cell is 8 × 8 pixels, so the
screen shows 24 × 16 cells, and the whole map is a little over five screens wide and
exactly four screens tall.

`tiles()` draws any rectangle of the map anywhere on the screen. `tile()` reads a
cell and `tile_set()` changes one. To scroll a level, set the `camera()` and draw
the map at (0, 0):

```wick try shot=100 ticks=200 title="A scrolling map"
var scroll = 0.0

fn init() {
  // The example cart's map has one screen. Copy it beside itself to have
  // something to scroll over: cells (0-23, 0-15) to (24-47, 0-15).
  for my in 0..16 {
    for mx in 0..24 { tile_set(24 + mx, my, tile(mx, my)) }
  }
}

fn update() {
  scroll = (scroll + 0.5) % 192
}

fn draw() {
  clear(1)
  camera(scroll, 0)
  // Draw only the cells that can be seen: 25 columns starting at the left edge.
  let first = int(scroll) / 8
  tiles(first, 0, first * 8, 0, 25, 16)
  camera()
  print("SCROLLING", 4, 4, 6)
}
```

## Text

The font is part of the machine. It has a picture for each of the 95 characters with
codes 32 to 126 (space to `~`): capitals, lower case, digits and punctuation.

{{font}}

Each character occupies a cell 6 pixels wide and 8 tall, so a line of text is 6 pixels
per character and the screen fits 32 × 16 characters. `print()` draws only the pixels
of the letters; what is behind them stays. A `\n` in a string moves to the start of
the next line, 8 pixels down. Any other character the font does not have is drawn as
a space.

To centre a string, start it at `(192 - len(s) * 6) / 2`.

## Presenting

Drawing changes the screen memory at once, but the player does not see it yet. When
`draw()` returns, the machine **presents** the frame: it hands a copy of the screen
and of the palette to the display. That is why a half-drawn picture is never visible,
and why a palette change appears to recolour the whole frame at the same instant.
