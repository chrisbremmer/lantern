# 02 — Graphics

The graphics hardware is a set of syscalls that write pixels into VRAM. There is no
separate "GPU state": all state lives in the registers of `01-machine.md` §1.

## 1. The pixel pipeline

Every drawing syscall except `clear` puts pixels through the same pipeline. To draw a
pixel at logical position (x, y) with colour `c`:

1. **Camera**: `sx = x − CAMERA_X`, `sy = y − CAMERA_Y`.
2. **Clip**: if `sx < CLIP_X` or `sx >= CLIP_X + CLIP_W` or `sy < CLIP_Y` or
   `sy >= CLIP_Y + CLIP_H`, or the point is off the 192 × 128 screen, nothing happens.
3. **Remap**: the colour written is `REMAP[c & 15] & 15`.

Coordinate arguments are clamped to the range −32768 … 32767 before use.

Shapes take a single colour `c`. Sprites, tiles and text are described below.

## 2. Primitives

- **`clear(c)`** fills all of VRAM with `c & 15`. It ignores camera, clip and remap.
- **`plot(x, y, c)`** draws one pixel.
- **`point(x, y)`** returns the colour at screen position `(x − CAMERA_X, y − CAMERA_Y)`,
  or 0 if that is off screen. It ignores clip and remap.
- **`line(x0, y0, x1, y1, c)`** draws both end points and the pixels between them using
  exactly this algorithm:

  ```
  dx = |x1 − x0|;  sx = x0 < x1 ? 1 : −1
  dy = −|y1 − y0|; sy = y0 < y1 ? 1 : −1
  err = dx + dy
  loop:
    draw (x0, y0)
    if x0 == x1 and y0 == y1: stop
    e2 = 2 × err
    if e2 >= dy: err += dy; x0 += sx
    if e2 <= dx: err += dx; y0 += sy
  ```

- **`fill(x, y, w, h, c)`** fills the rectangle of pixels `x … x+w−1`, `y … y+h−1`.
  Nothing is drawn if `w <= 0` or `h <= 0`.
- **`rect(x, y, w, h, c)`** draws the one-pixel outline of that same rectangle.
- **`disc(x, y, r, c)`** fills every pixel `(x+dx, y+dy)` with
  `dx² + dy² <= r² + r`. `r < 0` draws nothing; `r = 0` draws one pixel.
- **`ring(x, y, r, c)`** draws the pixels of that disc that have at least one of their
  four orthogonal neighbours outside the disc.

Implementations must not loop over huge off-screen areas: intersect with the clip
rectangle first (a `fill` of 30,000 × 30,000 must be fast).

## 3. Sprites

**`sprite(n, x, y, flip = 0, w = 1, h = 1)`** draws a block of `w × h` sprites from the
sheet, starting at sprite `n & 255`, with its top-left corner at (x, y).

- Source rectangle on the sheet: left `(n % 16) × 8`, top `(n >> 4) × 8`, size
  `8w × 8h` pixels. Source pixels that fall outside the 128 × 128 sheet are not drawn.
  `w <= 0` or `h <= 0` draws nothing.
- For each source pixel with colour `s`: if `s == KEY` the pixel is skipped
  (transparent); otherwise it goes through the pipeline with colour `s` (so `REMAP`
  applies after the transparency test).
- `flip` bit 0 mirrors the whole block horizontally, bit 1 vertically.

## 4. Tile map

- **`tile(mx, my)`** returns the tile at map cell (mx, my), or 0 outside the 128 × 64 map.
- **`tile_set(mx, my, t)`** stores `t & 255`; does nothing outside the map.
- **`flag(n)`** returns `FLAGS[n & 255]`; **`flag_set(n, v)`** stores `v & 255`.
- **`tiles(mx, my, x, y, w, h, mask = 0)`** draws a `w × h` cell region of the map whose
  top-left cell is (mx, my), with the region's top-left pixel at (x, y). For each cell:
  cells outside the map are skipped; tile 0 is skipped (empty); if `mask != 0` and
  `(FLAGS[t] & mask) == 0` the cell is skipped; otherwise sprite `t` is drawn at
  `(x + 8·col, y + 8·row)` exactly as `sprite(t, …)` would.

Implementations should skip cells that are entirely outside the clip rectangle.

## 5. Text

The built-in font has a glyph for each ASCII code 32–126. Each glyph is a 6 × 8 pixel
cell (the artwork leaves at least the rightmost column and bottom row blank so adjacent
characters do not touch). The font lives in the firmware (`src/machine/font.js`), not
in RAM.

**`print(v, x, y, c)`** draws `v` — a `str`, an `int`, or a `fix` (formatted as in
`01-machine.md` §5 with 2 digits) — with the top-left of the first cell at (x, y).

- Only the glyph's "on" pixels are drawn (through the pipeline, colour `c`); the
  background is untouched.
- Each character advances the pen 6 pixels. A newline (code 10) moves the pen back to
  the starting x and down 8 pixels. Any other code outside 32–126 is drawn as a space.
- The result is the pen's x position after the last character (in the same coordinate
  space as the `x` argument). `print("AB", 10, 20, 7)` returns 22.

## 6. State syscalls

- **`camera(x = 0, y = 0)`** sets `CAMERA_X/Y` (clamped to −32768 … 32767).
- **`clip(x = 0, y = 0, w = 192, h = 128)`** sets the clip rectangle to the intersection
  of the given rectangle and the screen: `x0 = clamp(x, 0, 192)`, `y0 = clamp(y, 0, 128)`,
  `x1 = clamp(x + w, x0, 192)`, `y1 = clamp(y + h, y0, 128)`; stores `x0, y0, x1 − x0,
  y1 − y0`. The clip rectangle is in screen space (the camera does not move it).
- **`remap(from = -1, to = 0)`**: `from < 0` resets `REMAP` to identity; otherwise
  `REMAP[from & 15] = to & 15`.
- **`key(c = 0)`**: `c < 0` sets `KEY = 0xFF` (no transparency); otherwise `KEY = c & 15`.
- **`palette(i = -1, r = 0, g = 0, b = 0)`**: `i < 0` restores the default palette;
  otherwise entry `i & 15` becomes `(r & 255, g & 255, b & 255)`. The palette takes
  effect when a frame is presented (it recolours the whole screen — use it for fades
  and flashes).

## 7. The default palette — "Lantern-16"

| # | Hex       | Name          | # | Hex       | Name         |
|---|-----------|---------------|---|-----------|--------------|
| 0 | `#0d0b1a` | night         | 8 | `#e8553a` | ember        |
| 1 | `#2b2140` | plum          | 9 | `#9c2f4a` | wine         |
| 2 | `#4a3a6b` | dusk          | 10| `#5a3a2e` | bark         |
| 3 | `#7b6aa0` | lavender      | 11| `#a8704a` | clay         |
| 4 | `#c9c3d9` | mist          | 12| `#3fa66b` | moss         |
| 5 | `#fff8e7` | paper         | 13| `#1f5c5a` | deep teal    |
| 6 | `#ffd866` | lantern       | 14| `#3b8fd9` | sky          |
| 7 | `#ff9e3d` | flame         | 15| `#8fe0e8` | ice          |

## 8. Presenting

When a frame is presented (see `01-machine.md` §3) the host receives:

- `front` — 192 × 128 bytes, one colour index (0–15) per pixel, row by row;
- `frontPalette` — a copy of the 48 `PALETTE` bytes at that moment.

The host turns these into RGBA and scales them with nearest-neighbour sampling at an
integer factor.
