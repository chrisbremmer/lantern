# Making games for Lantern

This is the one document to read before making a Lantern game. It assumes you can
program but have never seen this console. It covers how Wick behaves in practice, the
frame loop and the cycle budget, a technique for each common need (with the example
cart that shows it working), the cart text format, how to judge art and sound without
a monitor or speakers, how to test, and a checklist for the launch library.

The contract is `docs/spec/` and wins whenever this guide disagrees with it. The bar
for launch games is `docs/games/brief.md`.

Every `wick` snippet in this guide is compiled by `tests/integration/guide.test.js`,
and every snippet marked as an error is checked to fail with the error named.

Contents

1. [Ten minutes with the tools](#1-ten-minutes-with-the-tools)
2. [The machine on one page](#2-the-machine-on-one-page)
3. [Wick in practice, and its gotchas](#3-wick-in-practice-and-its-gotchas)
4. [The frame loop and the cycle budget](#4-the-frame-loop-and-the-cycle-budget)
5. [Techniques](#5-techniques), each with an example cart in `examples/`
6. [The cart text format](#6-the-cart-text-format)
7. [Judging art and sound without eyes or ears](#7-judging-art-and-sound-without-eyes-or-ears)
8. [Testing: input scripts, bots, verify](#8-testing-input-scripts-bots-verify)
9. [The `lantern` command](#9-the-lantern-command)
10. [Checklist for a launch game](#10-checklist-for-a-launch-game)

---

## 1. Ten minutes with the tools

Everything runs headless with Node; there is nothing to install. The command is
`node src/cli/lantern.js` (written `lantern` below).

```bash
lantern new glow-worm                          # writes glow-worm.lantern, a starter cart
lantern check games/glow-worm.lantern          # build it: errors and warnings with line numbers
lantern run games/glow-worm.lantern --ticks 300 --keys "0:- 30:A 32:- 60:RIGHT" \
        --shot 31,120,300 --out out/glow       # screenshots after 31, 120, 300 ticks
lantern run games/glow-worm.lantern --demo --strip 0:600:30 --out out/glow
                                               # one contact sheet of 21 frames
lantern run games/glow-worm.lantern --demo --ticks 900 --watch score,player.x --watch-every 60
lantern run games/glow-worm.lantern --demo --text 300   # the text on screen, as text
lantern profile games/glow-worm.lantern --demo --ticks 1200   # where the cycles go
lantern sheet games/glow-worm.lantern -o out/glow/sheet.png   # the sprite sheet and map
lantern sound games/glow-worm.lantern          # instruments, patterns and songs as text
lantern verify games/glow-worm.lantern         # the library bar, as tests/games checks it
```

Look at every PNG you write with your image-reading tool. A screenshot you have not
looked at tells you nothing.

Two things that catch people out:

- Screenshots are written **3 times enlarged** by default. Add `--scale 1` when you
  want one image pixel per screen pixel, for example to read coordinates off a crop.
- Quote anything with brackets for the shell: in zsh, `--watch best[0]` is a glob
  pattern and fails before `lantern` sees it. Write `--watch 'best[0],player.x'`.

The examples in `examples/` are small, complete and commented. Run any of them with
`--demo`, read the code, and copy what you need:

| Cart | Shows |
|------|-------|
| `examples/motion.lantern` | sub-pixel movement with `fix`, acceleration, friction, a trail |
| `examples/tilemap.lantern` | a tile map room, flag-based collision, a scrolling camera, pick-ups |
| `examples/pool.lantern` | entity pools with an alive flag, spawning and removal, particles, screen shake, hit flash |
| `examples/states.lantern` | title / play / pause / game over, a saved best score, `srand` at the title |
| `examples/text.lantern` | text layout, right-aligned and padded numbers, times, shadows, outlines, big lettering |
| `examples/sound.lantern` | instruments, five sound effects, a four-row song, reading the sound chip's status |
| `examples/palette.lantern` | day and night, fades, flashes, palette entries as switches |
| `examples/timers.lantern` | countdowns, six easing curves, a freeze frame |
| `examples/random.lantern` | `rnd`, `srand` from the title screen, weighted choice, random walks |
| `examples/sprites.lantern` | sprites that read at 8×8 and 16×16: outline, shading, testing on grounds |
| `examples/hello.lantern` | the smallest complete cart |

## 2. The machine on one page

- **Screen** 192 × 128 pixels, 16 colours from a palette of 16 RGB entries.
  60 frames a second. The default palette, "Lantern-16":

  | # | name | # | name | # | name | # | name |
  |---|------|---|------|---|------|---|------|
  | 0 | night `#0d0b1a` | 4 | mist `#c9c3d9` | 8 | ember `#e8553a` | 12 | moss `#3fa66b` |
  | 1 | plum `#2b2140` | 5 | paper `#fff8e7` | 9 | wine `#9c2f4a` | 13 | deep teal `#1f5c5a` |
  | 2 | dusk `#4a3a6b` | 6 | lantern `#ffd866` | 10 | bark `#5a3a2e` | 14 | sky `#3b8fd9` |
  | 3 | lavender `#7b6aa0` | 7 | flame `#ff9e3d` | 11 | clay `#a8704a` | 15 | ice `#8fe0e8` |

  Ramps that shade well: purple 0-1-2-3-4-5, warm 9-8-7-6-5, wood 10-11, green 13-12,
  blue 13-14-15.
- **Sprites**: a 128 × 128 sheet of 256 sprites of 8 × 8. Colour 0 is transparent by
  default (`key()` changes that). `sprite(n, x, y, flip, w, h)` draws a block of w × h
  sprites; flip bit 0 mirrors, bit 1 flips vertically.
- **Tile map**: 128 × 64 cells, one byte (a sprite number) each; tile 0 is empty.
  Each sprite has a **flag byte** that your code gives meaning (solid, water, …).
- **Text**: a built-in 6 × 8 font for ASCII 32–126. Letters are upper and lower case.
- **Sound**: four channels; 16 instruments (wave + envelope + vibrato + sweep);
  48 patterns of up to 32 rows; an order list of 64 rows; 8 songs.
- **Input**: two pads, each with LEFT RIGHT UP DOWN A B START.
- **Save**: 16 battery-backed `int` slots, `save(slot, v)` and `load(slot)`.
- **CPU**: 500,000 cycles per tick (one instruction is one cycle; drawing calls cost
  extra for the pixels they touch). See §4.
- **Memory**: your globals start at `0x8000` and may use up to 32 KB, together with
  the string literals. Hardware lives below: screen `0x0000`, sprite sheet `0x3000`,
  map `0x5000`, flags `0x7000`, registers `0x7100`, sound data `0x7200`. You rarely
  need addresses, but `peek` and `poke` reach all of it (§5.6 reads the sound chip
  this way, §5.10 the sprite sheet).

## 3. Wick in practice, and its gotchas

Wick is small and typed: `int`, `fix` (16.16 fixed point), `bool`, `str`, `ref S`,
structs and fixed-size arrays. There is no heap: all data is globals or locals.
The whole language is in `docs/spec/04-wick.md` (one read, 350 lines).

A program is constants, globals, structs and functions. The entries `init()`,
`update()` and `draw()` are optional:

```wick
const SPEED = 1.5                 // type inferred: fix (it has a dot)
const LIVES = 3                   // int

struct Player { x: fix, y: fix, lives: int, alive: bool }

var player: Player                // globals are zeroed at power-on
var names: str[3] = ["ASH", "BO", "CY"]
var hiscore = 0

fn init() {
  player.x = 96.0
  player.y = 64.0
  player.lives = LIVES
  player.alive = true
}

fn update() {
  if held(BTN_LEFT) { player.x -= SPEED }
  if held(BTN_RIGHT) { player.x += SPEED }
}

fn draw() {
  clear(0)
  disc(player.x, player.y, 4, 6)          // coordinates accept fix and floor them
  print(names[0], 2, 2, 5)
}
```

Statements end at a newline or `;`. Two statements on one line need a `;`:
`if dead { lives -= 1; reset() }`.

### Numbers: `int` and `fix`

- `fix` is 16.16 fixed point: range −32768 … 32767.99998, steps of 1/65536. Use it for
  positions, velocities, angles (in **turns**: 1.0 is a full circle) and anything
  that moves smoothly. Use `int` for counts, indices, scores, tiles and timers.
- A literal with a dot is a `fix` (`1.0`, `0.25`); without, an `int`. `var speed = 1`
  makes an `int` variable, and assigning `1.5` to it later is an error:

  ```wick fails E_TYPE
  var speed = 1
  fn update() { speed = 1.5 }
  ```

  Write `var speed = 1.0`, or `var speed: fix = 1`.
- `int` converts to `fix` automatically; the other way needs `int(x)`, which **floors**
  (`int(-0.5)` is −1). `round(x)`, `floor(x)`, `ceil(x)` also give an `int`.
  Coordinates passed to drawing calls may be `fix`; they are floored for you.
- `int` division truncates toward zero: `-7 / 2` is −3. To divide a possibly negative
  pixel position by 8 to get a tile, use `x >> 3`, which floors (−7 >> 3 is −1).
  `%` takes the sign of the left side: `-1 % 8` is −1. For a wrapped index, use
  `(i % n + n) % n`.
- **Fix overflow wraps silently.** `200.0 * 200.0` is not 40000 (too big for a fix);
  it comes out as −25536. Squared distances overflow past about 181 pixels. Compare
  `abs(dx)` and `abs(dy)` first, or scale down before squaring:

  ```wick
  // Is (x, y) within r pixels of (cx, cy)? Safe for any on-screen distance.
  fn near(x: fix, y: fix, cx: fix, cy: fix, r: fix) -> bool {
    let dx = abs(x - cx)
    let dy = abs(y - cy)
    if dx > r || dy > r { return false }      // also keeps the squares small
    return dx * dx + dy * dy <= r * r
  }
  ```

- `fix * fix` floors: `-1 * 0.00001` is a tiny negative number, not 0. A velocity
  multiplied by a friction factor never quite reaches 0; snap it (`if abs(v) < 0.03 { v = 0.0 }`).
- `print` and `trace` of a `fix` show 2 and 4 decimals, rounded down.

### Operator precedence

Comparisons bind **looser** than the bitwise operators (unlike C), so this does
what it looks like:

```wick
fn solid(flags: int) -> bool {
  return flags & 1 != 0           // (flags & 1) != 0
}
```

But conditions must be `bool`; an `int` is not a condition:

```wick fails E_TYPE
fn solid(flags: int) -> bool {
  if flags & 1 { return true }
  return false
}
```

Shifts bind looser than `+`: `1 << n + 1` is `1 << (n + 1)`. Use brackets when in doubt.
Comparisons do not chain: write `0 <= x && x < 10`.

### No heap: globals, locals, refs and `nil`

- Structs and arrays exist only as globals (or inside globals). Locals and parameters
  are scalars: `int`, `fix`, `bool`, `str`, `ref S`. `byte` is for storage only
  (globals, fields, array elements), never a local:

  ```wick fails E_TYPE
  fn f() { let b: byte = 3 }
  ```

- To work on one element, take a reference: `let e = &enemies[i]` and then `e.x += 1`.
  A `ref` can be stored, passed, returned and compared.
- `nil` is the null `ref` or `str`. It is allowed only where a `ref` or `str` is
  expected, so a pool's "give me a free slot" function can return `nil` when full:

  ```wick
  struct Spark { x: fix, y: fix, life: int }
  const MAX_SPARKS = 32
  var sparks: Spark[MAX_SPARKS]

  fn new_spark() -> ref Spark {
    for i in 0..MAX_SPARKS {
      if sparks[i].life <= 0 { return &sparks[i] }
    }
    return nil
  }

  fn burst(x: fix, y: fix) {
    for k in 0..8 {
      let s = new_spark()
      if s == nil { return }          // pool full: fewer sparks, not a crash
      s.x = x
      s.y = y
      s.life = 20 + rnd(10)
    }
  }
  ```

  `let x = nil` is an error (no type to infer). Reading through a `nil` ref is not
  checked: it reads screen memory and writing through it scribbles on the screen. Check
  for `nil` before use.
- Recursion works, but the call stack holds 256 calls and the data stack 4,096 cells.
  Flood fills and searches should use an explicit queue in a global array.

### Arrays and bounds

Every `a[i]` is checked; an index outside the array stops the game with a `BOUNDS`
fault, and `lantern run` prints the source line. Guard indices that come from
positions (`if mx >= 0 && mx < MAP_W { … }`), and use `clamp`. The built-in `tile()`
returns 0 outside the map, so map reads need no guard.

### Strings

A `str` is the address of fixed text. There is no concatenation, formatting or string
building. Print in pieces instead: `print` returns the pen's x after the text, so the
next piece continues where the last one ended:

```wick
fn draw_score(score: int, lives: int) {
  let x = print("SCORE ", 4, 4, 5)
  x = print(score, x, 4, 6)
  x = print("  LIVES ", x, 4, 5)
  print(lives, x, 4, 6)
}
```

Tables of text are `str` arrays (`var names: str[3] = ["A", "B", "C"]`). `len(s)` and
`char_at(s, i)` read a string. `==` on strings compares addresses, not text
(equal literals happen to share an address; strings from different arrays may not):
compare ids, not names.

### Names and keywords

Reserved everywhere: `const var struct fn let if else while loop for in step break
continue return true false nil int fix bool byte str ref`. `step` is the one that
bites (`let step = 2` is an error, and so is a struct field called `step`); call it
`stride` or `gap`. Functions and values live in separate namespaces, so
`let tile = tile(x, y)` is fine, but a function may not reuse a built-in's name
(`fn print_score` is fine; `fn print`, `fn load`, `fn save`, `fn tile` and `fn music`
are `E_REDEFINED`). Every built-in is listed in `docs/spec/05-syscalls.md`.

```wick fails E_REDEFINED
fn load() -> int { return 1 }
```

Functions, globals and structs can be used before they are declared, inside function
bodies. At top level (constant values, array sizes) a constant must be declared first.

### Loops

`for i in a..b` runs `a … b−1`. `for i in 0..10 step 2`; `for i in 9..-1 step -1`
counts down to 0. `loop { … break }` and `while cond { … }` also exist. Range bounds
are evaluated once. A `step` must be a constant (a literal or a `const`); for a stride
known only at run time, write a `while` loop:

```wick fails E_CONST
fn dither(gap: int) {
  for x in 0..192 step gap * 2 { plot(x, 0, 1) }
}
```

```wick
fn dither(gap: int) {
  let x = 0
  while x < 192 {
    plot(x, 0, 1)
    x += gap * 2
  }
}
```

### The address of a global array

`memcpy`, `memset`, `peek` and `poke` take addresses, and Wick has no way to write
"the address of this array" (`&` makes a `ref` to a struct, nothing else). What the
language does promise (`docs/spec/04-wick.md` §3) is the layout: globals are placed in
declaration order from `0x8000`, packed. So declare the arrays you copy around
**first**, name their addresses as constants, and check once at power-on that they
are where you think:

```wick
var map_backup: byte[8192]          // must stay the first global
var marks: byte[256]                // the second: 0x8000 + 8192
const MAP_BACKUP = 0x8000
const MARKS = MAP_BACKUP + 8192

fn init() {
  marks[5] = 77
  if peek(MARKS + 5) != 77 { trace("layout changed: MARKS is wrong") }
  memcpy(MAP_BACKUP, 0x5000, 8192)  // keep a copy of the whole tile map
}
```

`lantern disasm cart.lantern` ends with a table of every global's address, size and
type (`; globals`), so you can check the constants there too. Adding a global above
these arrays moves them; that is what the power-on check is for.

### Warnings

`lantern check` prints warnings with codes. `W_UNUSED` (an unused variable) is
harmless. Treat the others as bugs: `W_TRUNCATED` (a value that does not fit a
`byte`), `W_DIV_ZERO`, `W_OVERFLOW`, `W_BOUNDS` (a constant index out of range),
`W_UNREACHABLE`, and `W_CART` (something in the cart text replaced something else).

## 4. The frame loop and the cycle budget

Each tick (1/60 s) the machine grants 500,000 cycles and runs, in order,
`update()` then `draw()`, then presents the frame (copies the screen and palette out).
`init()` runs once before the first frame. Input is latched once, at the start of each
frame, so `pressed(BTN_A)` is true in exactly one `update`.

If `update` + `draw` need more than 500,000 cycles, the frame is not finished: it
continues in the next tick, and that tick presents **no new frame** (a lag frame). The
game slows down and `frame()`, which counts presented frames, falls behind the tick
count. The launch bar is a frame on at least 99% of ticks; aim to use well under half
the budget so that busy moments still fit.

### What things cost

Every instruction is one cycle. Drawing calls add cycles for their pixels
(`docs/spec/01-machine.md` §2): `clear` 768; `fill` and `disc` one per 32 pixels;
`line`, `rect` and `ring` one per pixel; `sprite` 32 per 8×8 cell; `tiles` 32 per map
cell in view, drawn or not; `print` 16 per character; `memcpy`/`memset` one per 32
bytes. Measured costs of common operations, including the instructions that pass the
arguments (cycles, rounded):

| Operation | Cycles |
|-----------|-------:|
| one turn of an empty `for` loop | 8 |
| `g += i` on a global int | 4 |
| `x = x * 0.9 + 1` on a local fix | 6 |
| calling an empty function | 5 |
| calling a function with 3 arguments and a result | 12 |
| `a[i] += 1` (bounds-checked) | 11 |
| `let e = &ents[i]; e.x += e.vx` | 16 |
| `sin`, `rnd`, `tile`+`flag`, `pressed` | 3–7 |
| `plot` | 5 |
| `sprite` 8×8 | 40 |
| `sprite` 16×16 (w=2, h=2) | 136 |
| `fill` 8×8 | 9 |
| `fill` of the whole screen, or `clear` | 775 |
| `rect` 8×8 outline | 35 |
| `line` 50 pixels | 57 |
| `disc` radius 8 | 13 |
| `print` of a 10-character string | 166 |
| `print` of the number 12345 | 86 |
| `tiles` of a full screen (24 × 16 cells in view) | 12,300 |

So 500,000 cycles are, roughly: 10,000 sprites, or 40 screens of tiles, or 3,000
lines of text, or 60,000 loop turns. Typical costs in practice: the examples use
0.5–3.5% of the budget. Things that do get expensive: drawing the tile map more than
once a frame, `print` of long text every frame, nested loops over every map cell
(128 × 64 = 8,192 cells × a few cycles × a few loops), and per-pixel effects
(`plot` on all 24,576 pixels, with the loop around it, is over 300,000 cycles).

### Measuring

- `lantern run … --demo` ends with a JSON summary whose `cpu` gives the average and
  peak share of the budget.
- `lantern profile <cart> --demo --ticks 1200` runs the same game instruction by
  instruction and prints: the average and peak cycles per tick (and which tick), every
  tick that lagged, a bar of the load per second, a table of functions (calls per frame,
  self and total cycles), a table of built-in calls (how often and what they cost),
  and the busiest source lines with their text. Start with the busiest function and
  line.
- `lantern verify` notes when the busiest tick uses more than 80% of the budget. When
  that tick is 0, it is `init` (and the note says so): a long `init` costs a few lag
  ticks at power-on, which the 99% bar allows.

When one frame is legitimately expensive (generating a level), spread the work over
several frames with a state that does a slice per frame, or do it in `init`
(a long `init` only delays the first frame).

A program cannot read its own cycle count: the CPU's counter is not in memory. So
work that is spread over frames (a search, a generator) cannot stop "when 40% of the
frame is used". Count work units instead (nodes visited, cells scanned), pick the
number per frame, and calibrate it with `lantern profile` on the busiest case, leaving
room for `update` and `draw`.

## 5. Techniques

Each technique has a short snippet here and a complete, running cart in `examples/`.

### 5.1 Smooth movement with `fix`, acceleration and friction — `examples/motion.lantern`

Keep position and velocity in `fix`. Pressing a direction adds acceleration; letting
go multiplies the velocity by a friction factor; a small threshold stops endless
creeping; a clamp limits the top speed.

```wick
const ACCEL = 0.14
const FRICTION = 0.86
const MAX_SPEED = 2.25
const STOP = 0.03

var px = 92.0
var vx = 0.0

fn axis(v: fix, minus: int, plus: int) -> fix {
  let push = 0.0
  if held(minus) { push -= ACCEL }
  if held(plus) { push += ACCEL }
  if push == 0.0 {
    v = v * FRICTION
    if abs(v) < STOP { v = 0.0 }
  } else {
    v += push
  }
  return clamp(v, -MAX_SPEED, MAX_SPEED)
}

fn update() {
  vx = axis(vx, BTN_LEFT, BTN_RIGHT)
  px += vx
}
```

Tune the feel with three numbers: acceleration (how fast it responds), friction (how
far it glides: 0.8 stops in a few frames, 0.95 skates), top speed. For a platformer,
gravity is the same idea on y: add `0.25` a frame, cap the fall speed, and set
`vy = -jump_speed` on a jump; release the button early to cut `vy` in half for a
variable-height jump.

### 5.2 A tile map room, collision and a camera — `examples/tilemap.lantern`

Draw the room in the cart's `map` section (§6.3), give each tile sprite a flag byte
(bit 0 solid, bit 1 water, …), and ask the flags what a tile is. Test the corners of
a hitbox slightly smaller than the sprite, and move one axis at a time so the player
slides along walls:

```wick
const SOLID = 1

var px = 16.0
var py = 16.0

fn flags_at(x: int, y: int) -> int {
  return flag(tile(x >> 3, y >> 3))       // >> 3 floors, also for negative x
}

fn box_hits(x: fix, y: fix, mask: int) -> bool {
  let l = int(x) + 1                      // a box of x+1 .. x+6, y+2 .. y+7:
  let r = int(x) + 6                      // kinder than the 8 x 8 sprite
  let t = int(y) + 2
  let b = int(y) + 7
  let f = flags_at(l, t) | flags_at(r, t) | flags_at(l, b) | flags_at(r, b)
  return f & mask != 0
}

fn update() {
  let dx = 0.0
  let dy = 0.0
  if held(BTN_LEFT) { dx = -1.0 }
  if held(BTN_RIGHT) { dx = 1.0 }
  if held(BTN_UP) { dy = -1.0 }
  if held(BTN_DOWN) { dy = 1.0 }
  if !box_hits(px + dx, py, SOLID) { px += dx }
  if !box_hits(px, py + dy, SOLID) { py += dy }
}
```

The camera follows with a lerp and stays inside the map. Draw only the cells in view
(a full-screen `tiles` call is about 12,000 cycles; drawing the whole 128 × 64 map
would be 260,000):

```wick
const MAP_W = 40
const MAP_H = 24
var px = 16.0
var py = 16.0
var cam_x = 0.0
var cam_y = 0.0

fn update() {
  cam_x = lerp(cam_x, px + 4 - SCREEN_W / 2, 0.12)
  cam_y = lerp(cam_y, py + 4 - SCREEN_H / 2, 0.12)
  cam_x = clamp(cam_x, 0, MAP_W * 8 - SCREEN_W)
  cam_y = clamp(cam_y, 0, MAP_H * 8 - SCREEN_H)
}

fn draw() {
  clear(0)
  let cx = int(cam_x)
  let cy = int(cam_y)
  camera(cx, cy)                                         // world space from here
  tiles(cx >> 3, cy >> 3, (cx >> 3) * 8, (cy >> 3) * 8, 25, 17)
  sprite(16, px, py)
  camera()                                               // screen space for the HUD
  print("HUD", 2, 2, 5)
}
```

Pick-ups and doors: `tile_set(mx, my, 0)` removes a tile for good. Large worlds: the
map holds 128 × 64 cells, so several rooms or levels fit side by side; a level is just
an offset into the map.

### 5.3 Entity pools, particles and screen shake — `examples/pool.lantern`

No heap means no `new`: keep a fixed array of structs with an `alive` flag (or a
`life` counter), spawn into the first free slot, and "remove" by clearing the flag.
Loops visit every slot and skip the dead ones. Size each pool for the worst moment
and let spawning fail quietly when full (see `new_spark` in §3).

```wick
struct Shot { x: fix, y: fix, alive: bool }
const MAX_SHOTS = 12
var shots: Shot[MAX_SHOTS]

fn fire(x: fix, y: fix) {
  for i in 0..MAX_SHOTS {
    let s = &shots[i]
    if !s.alive {
      s.x = x
      s.y = y
      s.alive = true
      return
    }
  }
}

fn update_shots() {
  for i in 0..MAX_SHOTS {
    let s = &shots[i]
    if s.alive {
      s.y -= 3
      if s.y < -8 { s.alive = false }        // removal: just clear the flag
    }
  }
}
```

Particles are a pool too, with velocity, a life in frames and a colour that changes as
they age. A burst gives each particle a random angle and speed:
`let a = rndf(); let v = 0.5 + rndf() * 1.5; p.vx = cos(a) * v; p.vy = sin(a) * v`.

**Screen shake**: set a shake counter on impact, and while it runs offset the camera
by a small random amount before drawing the world, then reset it for the HUD:

```wick
var shake = 0

fn draw() {
  clear(0)
  if shake > 0 {
    shake -= 1
    let a = shake / 3 + 1                    // stronger at the start
    camera(rnd(a * 2 + 1) - a, rnd(a * 2 + 1) - a)
  }
  fill(80, 50, 30, 30, 8)                    // the world
  camera()
  print("HUD", 2, 2, 5)                      // the HUD does not shake
}
```

**Hit flash**: draw the hit thing with every colour remapped to white for a frame or
two: `for c in 1..16 { remap(c, 5) }`, draw it, then `remap()`.

### 5.4 Game states and a saved best score — `examples/states.lantern`

One `int` holds the state; `update` and `draw` switch on it; a `go()` function changes
state and resets a timer, which makes transitions and "ignore input for half a second"
easy. Load the best score in `init`, save it when it is beaten.

```wick
const TITLE = 0
const PLAY = 1
const OVER = 2
const SLOT_BEST = 0

var state = TITLE
var state_t = 0              // frames since the state began
var score = 0
var best = 0

fn init() { best = load(SLOT_BEST) }

fn go(s: int) {
  state = s
  state_t = 0
}

fn update() {
  state_t += 1
  if state == TITLE {
    if pressed(BTN_A) || pressed(BTN_START) {
      srand(frame())          // variety from how long the title was shown
      score = 0
      go(PLAY)
    }
  } else if state == PLAY {
    score += 1
    if score > 300 {
      if score > best {
        best = score
        save(SLOT_BEST, best)
      }
      go(OVER)
    }
  } else if state == OVER {
    if state_t > 30 && pressed(BTN_A) { go(TITLE) }   // a moment before input counts
  }
}
```

Pause: in action games START toggles a `paused` flag; `update` returns early while
paused (but still checks START), and `draw` shows "PAUSED" over the frozen scene.

### 5.5 Text, numbers and big lettering — `examples/text.lantern`

Each character is 6 × 8 pixels and advances 6, so a string of n characters is `6 * n`
wide. Centre with `(SCREEN_W - 6 * len(s)) / 2`. `print` returns the pen x, which
makes right-aligning and padding numbers easy:

```wick
// The number of digits of n (n >= 0).
fn digits(n: int) -> int {
  let d = 1
  while n >= 10 {
    n = n / 10
    d += 1
  }
  return d
}

// Right-align n so that its last digit ends at x_right.
fn print_right(n: int, x_right: int, y: int, c: int) {
  print(n, x_right - 6 * digits(n), y, c)
}

// Zero-pad to a width: 00420.
fn print_padded(n: int, width: int, x: int, y: int, c: int) {
  for k in 0..width - digits(n) { x = print("0", x, y, c) }
  print(n, x, y, c)
}

// Frames as a time: 1:05.
fn print_time(frames: int, x: int, y: int, c: int) {
  let s = frames / 60
  x = print(s / 60, x, y, c)
  x = print(":", x, y, c)
  if s % 60 < 10 { x = print("0", x, y, c) }
  print(s % 60, x, y, c)
}
```

Readability: a drop shadow (print in a dark colour one pixel down and right, then the
text) or an outline (eight offset copies in a dark colour) makes text read over busy
backgrounds.

**Big lettering for titles.** The brief asks for a drawn title, not a bare `print`.
Print the word once in `init`, read its pixels back with `point()`, keep the lit ones
in a list, clear the screen, and draw each lit pixel as a 3 × 3 (or 4 × 4) block,
with a shadow, a colour ramp from top to bottom and, if you like, a wave. This costs
one `fill` per lit pixel, about 2,000–12,000 cycles for a title; see the cart for a
full version. The core:

```wick
const MAX_LIT = 240
var lit_x: byte[MAX_LIT]
var lit_y: byte[MAX_LIT]
var lit_n = 0

fn capture(word: str) {
  clear(0)
  print(word, 0, 0, 1)
  for y in 0..8 {
    for x in 0..6 * len(word) {
      if point(x, y) != 0 && lit_n < MAX_LIT {
        lit_x[lit_n] = x
        lit_y[lit_n] = y
        lit_n += 1
      }
    }
  }
  clear(0)
}

fn draw_big(x0: int, y0: int, size: int) {
  for i in 0..lit_n {
    let x = x0 + lit_x[i] * size
    let y = y0 + lit_y[i] * size
    fill(x + 1, y + 1, size, size, 1)          // shadow
  }
  for i in 0..lit_n {
    fill(x0 + lit_x[i] * size, y0 + lit_y[i] * size, size, size, 6 + lit_y[i] / 3)
  }
}

fn init() { capture("GLOW") }
fn draw() {
  clear(0)
  draw_big(48, 30, 4)
}
```

Sprites make good logos too: draw the title as a 4 × 2 or 6 × 2 sprite block.

### 5.6 Sound: instruments, effects and a song — `examples/sound.lantern`

Sound is data in the cart text (§6.4); code only starts it: `play(pattern)` for a
sound effect, `music(song)` to start a song, `music()` to stop it.

- An **instrument** is a wave (0 thin pulse, 1 pulse, 2 square, 3 triangle, 4 saw,
  5 noise) and an envelope: `attack` ticks up to full, `decay` ticks down to the
  `sustain` level (0–15), held while the note lasts, then `release` ticks to silence.
  `vibrato`/`vibspeed` wobble the pitch; `sweep` slides it (in 1/16 semitone per tick;
  negative falls).
- A **pattern** is up to 32 rows at a `speed` (ticks per row); each row is a note with
  instrument and volume, `...` (hold), or `off`.
- A **song** plays order rows: each row names a pattern for each of the four channels.
  A row lasts as long as the pattern on its lowest channel; patterns of one row should
  last the same time.
- `play()` puts an effect on the first free channel of 3, 2, 1, 0, and an effect
  overrides the music on its channel while it plays. **Leave channel 3 out of your
  song**, so effects never cut a melody.

Sound-effect recipes that work on this chip (instrument line, then pattern):

| Effect | Instrument | Pattern |
|--------|------------|---------|
| coin / pick-up | `wave=2 decay=6 release=2` | speed 3: `B-5`, `E-6` |
| jump | `wave=0 decay=10 release=2 sweep=20` | speed 10: `C-4` |
| hurt | `wave=4 decay=12 release=3 sweep=-10` | speed 5: `G-3`, `D#3` |
| explosion | `wave=5 decay=40 release=10 sweep=-6` | speed 30: `C-4` |
| power-up | `wave=3 decay=4 sustain=8 release=4 vibrato=8 vibspeed=8` | speed 3: C E G C E G rising |
| menu blip | `wave=1 decay=3 release=1` | speed 2: `A-5` |
| kick drum | `wave=5 decay=5 release=1 sweep=-48` | `C-3` |
| snare | `wave=5 decay=9 release=2` | `C-6` |
| hi-hat | `wave=5 decay=2 release=1` | `C-7` low volume |

Every sound-effect instrument needs `release` of at least 1: the note-off arrives on
the pattern's last tick, and with `release=0` the last row is cut short.

**Composing for this chip** (the example song is A minor, four order rows):

- Three voices make a full sound: melody (pulse or square, octaves 4–5), bass
  (triangle, octaves 2–3), drums (noise). The fourth channel is for effects.
- Pick a key and a chord per half-row (Am F C G is a safe loop). Melody notes on chord
  tones sound settled; others are passing notes. Two notes a semitone apart at once
  sound harsh, and so do two a **major seventh** apart (a semitone short of an octave)
  on these bright waves: `lantern sound` warns about both. A song built on maj7 chords
  is flagged on every chord; voice the seventh elsewhere (an octave up or down still
  clashes; leave it out, or put it in the melody between chord changes).
- `lantern sound` also warns about notes of volume 0, which make no sound. A pattern
  that is all volume 0 on purpose (a chart that code reads, not music) gets one line
  saying so; nothing needs changing.
- Speed 6–10 ticks a row gives 6–10 rows a second; 16 rows at speed 8 is about 2 s.
  Four order rows of 16 rows each is a loop of about 8 s: long enough not to grate.
- Give the bass short decays so repeated notes stay distinct; give the lead a sustain
  so long notes hold; vary the volume (the hex digit) on drums for an accent.

Reading the chip from code: each channel's status is at `0x7160 + 8 * channel` (wave,
level, frequency, pattern, row, instrument, flags), updated every tick. A rhythm game
can read the music row to know where the beat is:

```wick
const STATUS = 0x7160

fn channel_level(ch: int) -> int { return peek(STATUS + ch * 8 + 1) }   // 0-255
fn channel_row(ch: int) -> int { return peek(STATUS + ch * 8 + 5) }
fn on_beat() -> bool { return channel_row(0) % 4 == 0 }
```

**Timing, to the tick**, for code that syncs to the music (a rhythm game): each tick
runs `update` and `draw` first and the sound chip after them, so what your code reads
is the chip's state at the end of the previous tick. The song moves to its next order
row at the end of the old row's last tick (`docs/spec/03-audio.md` §3), *before* the
new row's notes are played. So on the tick where `update` first sees a new
`MUSIC_ROW` (`0x7181`), and a channel's pattern byte (`+4`) shows the new pattern with
row 0, that row's first notes have **not** sounded yet: they are applied in the chip's
step at the end of this same tick, and their level shows from the next `update`.
Treat "first saw order row k" as "row k starts on this tick". Byte `+5` is the row
whose notes were last applied, so it changes one tick after they were.

`MUSIC_ROW` is the order row (which line of the `order` section), not the row inside a
pattern; within a pattern, count ticks from the order row's start (`speed` ticks per
row).

### 5.7 Palette tricks: fades, flashes, day and night — `examples/palette.lantern`

`palette(i, r, g, b)` changes what colour number `i` looks like on the whole frame,
at the moment the frame is presented. Changing all 16 entries costs a few hundred
cycles, so it can be done every frame. Read the default palette once (it is in RAM at
`0x7100`, three bytes per entry) and derive each frame's palette from it:

```wick
const PALETTE_REGS = 0x7100
var base: byte[48]
var fade = 1.0               // 1 = normal, 0 = black

fn init() {
  for i in 0..48 { base[i] = peek(PALETTE_REGS + i) }
}

fn apply_fade() {
  for i in 0..16 {
    palette(i, int(fix(base[i * 3]) * fade), int(fix(base[i * 3 + 1]) * fade),
            int(fix(base[i * 3 + 2]) * fade))
  }
}

fn draw() {
  apply_fade()
  clear(1)
  disc(96, 64, 20, 6)
}
```

- **Flash**: lerp every entry toward white for a few frames (`lerp(r, 255.0, t)`).
- **Night**: scale red and green down more than blue. Leave the colours of lights
  (lanterns, windows) out of the tint, and they glow.
- **Switches**: use a colour number for one purpose only (stars, windows), then
  "turn it on" by changing its palette entry: stars in a colour that equals the sky by
  day appear at night without drawing anything differently.
- `palette()` with no arguments restores the default.

### 5.8 Timers, easing and a freeze frame — `examples/timers.lantern`

Count time in frames with `int`s: set a counter, count it down in `update`, act at 0.
Progress from 0 to 1 is `fix(t) / duration`, and an easing function bends it:

```wick
fn ease_in(t: fix) -> fix { return t * t }                          // slow start
fn ease_out(t: fix) -> fix { return 1.0 - (1.0 - t) * (1.0 - t) }  // slow stop
fn smooth(t: fix) -> fix { return t * t * (3.0 - 2.0 * t) }        // both

var timer = 0
const SLIDE = 40

fn update() {
  if timer < SLIDE { timer += 1 }
}

fn draw() {
  clear(0)
  let x = lerp(-40.0, 76.0, ease_out(fix(timer) / SLIDE))   // slides in and settles
  fill(x, 56, 40, 16, 6)
}
```

The cart also has "back" (overshoot) and "bounce" curves.

**Freeze frame (hit-stop)**: on a big impact, stop the game for 4–10 frames. `update`
returns at once while a counter runs down; `draw` keeps drawing the same state (add
shake and a flash, and it hits hard):

```wick
var freeze = 0

fn update() {
  if freeze > 0 {
    freeze -= 1
    return
  }
  // ... the game ...
}
```

### 5.9 Random generation — `examples/random.lantern`

`rnd(n)` gives 0 … n−1; `rndf()` a fix 0 … <1. The generator starts from the same seed
at every power-on, so seed it from the player: `srand(frame())` when A is pressed on
the title. The same seed always gives the same sequence, so a level can be rebuilt
from its seed (store the seed, not the level).

```wick
var height: byte[48]

fn generate(seed: int) {
  srand(seed)
  let h = 20 + rnd(20)
  for i in 0..48 {
    h = clamp(h + rnd(7) - 3, 8, 56)        // a random walk: hills, not noise
    height[i] = h
  }
}

fn pick_weather() -> int {
  let r = rnd(100)                          // weighted: 60% / 30% / 10%
  if r < 60 { return 0 }
  if r < 90 { return 1 }
  return 2
}
```

Shuffle a deck with Fisher–Yates (`for i in 0..n { let j = i + rnd(n - i)` then swap).
Generate in `init` or behind a "generating" state; a dungeon of 128 × 64 cells is
fine in one frame if each cell costs under 50 cycles.

### 5.10 Sprites that read — `examples/sprites.lantern`

The cart shows five sprites flat and finished, on dark, middle and light ground, and
enlarged. The recipe:

1. **Silhouette first.** At 1× it must read as one solid shape. Big head, clear
   limbs, no single-pixel details that carry meaning.
2. **Outline** in colour 1 (plum), not 0: 0 is transparent in sprites. An outline
   keeps the sprite readable on any background.
3. **Light from the top-left**: one lighter shade on top and left edges, one darker on
   the bottom and right, from one ramp per material (§2).
4. **One or two bright pixels** where the eye should go: an eye, a glint, a flame.
5. **Animate what moves**: two frames of walk are enough (swap every 8 frames);
   mirror with the flip argument instead of drawing left-facing frames.
6. **Check**: `lantern sheet cart.lantern -o sheet.png` and look at it; then
   screenshots in the game on every background the sprite meets.

```lantern
== sprites ==
; a slime, finished: outline 1, moss 12 with deep teal 13 shadow and an ice 15 sheen
# 1
...11...
..1fc1..
.1fccc1.
1f1cc1c1
1fccccd1
1cccccd1
.1cddd1.
..1111..
```

## 6. The cart text format

A cart is one text file (`docs/spec/06-cart.md`). The header, then sections:

```lantern
lantern cart v1
title: Glow Worm
author: Lantern Launch Team
desc: One sentence that makes someone want to play.
genre: Arcade
poster: 240
demo: 0:- 20:A 40:RIGHT 90:UP 140:LEFT 700:-

== code ==
fn draw() { clear(1); sprite(1, 92, 60) }
== sprites ==
# 1
..6666..
.666666.
66066066
66666666
66666666
66600666
.666666.
..6666..
```

In every section but `code`, lines starting with `;` are comments: use them. A
comment is a **whole line**: `0101 ; wall` or `1: 01 ; solid` is an error (the check
says so). Put the comment on the line above, as the level layouts in the examples do.
The header has no comments at all.

The `demo:` value is one line, as long as it needs to be: a bot-recorded demo of a
few thousand ticks is several kilobytes, and every tool accepts it.

### 6.1 Sprites

`# N` then 8 rows of 8 characters; `# N WxH` for a block W sprites wide and H tall
(8·H rows of 8·W characters), whose top-left sprite is N. Each character is a hex
colour, `.` for 0. Sprite N sits at column N % 16, row N / 16 of the sheet, so a
2 × 2 block at 16 uses 16, 17, 32 and 33. Plan the sheet: small sprites in one row,
big blocks in rows of their own; `lantern sheet` shows the numbers.

```lantern
== sprites ==
; a 16 x 16 chest at sprite 8 (uses 8, 9, 24, 25)
# 8 2x2
................
...1111111111...
..1666666666b1..
.16bbbbbbbbbbb1.
.16bbbbbbbbbba1.
.15666666666671.
.16bbbb66bbbba1.
.16bbbb616bbba1.
.16bbbb66bbbba1.
.16bbbbbbbbbba1.
.16bbbbbbbbbba1.
.15666666666671.
.1bbbbbbbbbbba1.
..1baaaaaaaaa1..
...1111111111...
................
```

### 6.2 Flags

`N: HH`: the flag byte of sprite N in hex. Bits mean what your code says:

```lantern
== flags ==
; bit 0 solid, bit 1 water, bit 2 pick-up
1: 01
2: 01
4: 02
5: 04
```

### 6.3 Map

`@ x y` moves a cursor; each following line is a row of two-digit hex cells (`..` for
empty) from the cursor, one map row per line. Write rooms in readable blocks:

```lantern
== map ==
@ 0 0
0101010101010101
01..........0501
01....0404....01
01..........0201
0101010101010101
```

Drawing a map by hand is error-prone beyond a single room. Draw it as ASCII art in a
scratch file (`#` wall, `.` floor, `g` gem) and convert it with a small script
(Python or Node) that writes the hex rows; that is how `examples/tilemap.lantern` was
made, including choosing a wall-top or wall-face tile from the cell below.

### 6.4 Sound

```lantern
== instruments ==
; N: wave attack decay sustain release vibrato vibspeed sweep (omitted keys are 0)
0: wave=1 attack=1 decay=8 sustain=9 release=6 vibrato=3 vibspeed=4
1: wave=3 decay=10 sustain=6 release=4
2: wave=5 decay=5 release=1 sweep=-48
== patterns ==
; # N speed=S, then rows: NOTE INSTRUMENT VOLUME (hex), ... to hold, off to stop
# 0 speed=8
A-4 0 c
...
C-5 0 c
E-5 0 c
# 1 speed=8
A-2 1 d
...
E-3 1 a
...
# 2 speed=8
C-3 2 f
...
C-3 2 a
...
== order ==
; one row per line: the pattern of channels 0-3, -- for none
00 01 02 --
== songs ==
0: start=0 end=0 loop=0
```

Notes are `C-4`, `F#3`, … (A-4 is 440 Hz). The three patterns of the order row last
4 × 8 = 32 ticks each, as they should. Comment the song's chords above the patterns.

Numbers are written differently in different places: instruments are numbered in
**decimal** in their own section (`12: wave=3 …`) but in a pattern row the instrument
is **one hex digit**, like the volume: instrument 12 is `c` (`C-4 c f`), and `C-4 12 f`
is an error. Order rows name patterns in decimal, conventionally two digits
(`00 01 12 --`).

## 7. Judging art and sound without eyes or ears

You cannot see a monitor or hear a speaker, but you can read pictures and numbers.

- **Screenshots** (`--shot`): look at each one. Is the player obvious within a second?
  Does anything important share a colour with what is behind it? Is text aligned on a
  grid? Is anything cut off at the edges?
- **Filmstrips** (`--strip FROM:TO:STEP`, with colons): motion over time on one
  image, written as `DIR/strip-FROM-TO.png` with the FROM and TO you asked for. Use
  STEP 1–2 to check an animation or a hit (freeze frame, shake, flash), STEP 30–60 to
  see a whole level's progress. Frames that presented nothing new are labelled; a run
  of them is lag.
- **Text on screen** (`--text TICK`): every string the font drew, with position and
  colour, e.g. `@(60,40) c6: GAME OVER`. Quick checks of scores, menus and alignment
  (two lines with the same x are left-aligned). It reads pixels, not your `print`
  calls, so it has two limits. A character is missed when something else of the
  text's colour lies inside its 6 × 8 cell (an outline or sprite behind the text);
  a letter touched only from the left still reads inside a line of text. And a shape
  can look like punctuation: `'''` in a title made of blocks is the gaps between
  them. When the text output and a screenshot disagree, the screenshot is right.
- **Screen dumps** (`--dump TICK`): the screen as hex digits, the most common colour
  as `.`. Good for checking exact pixel positions and overlaps.
- **The sprite sheet** (`lantern sheet`): every sprite enlarged with its number, the
  map drawn with them, the palette. Check silhouettes, outlines, consistent light.
  The sheet uses the **default** palette: a cart that changes colours with `palette()`
  at run time looks different in the game, so check those sprites in screenshots.
- **Watching state** (`--watch player.x,enemies[3].hp --watch-every 30`): numbers
  over time, to check that something moves, a timer runs, a score adds up.
- **Sound** (`lantern sound`): every instrument's envelope as numbers and a graph of
  the level over its first ticks and its release, every pattern's notes with note
  names and frequencies, every song's order rows with their lengths, and warnings
  (rows of unequal length, effects with `release=0`, harsh intervals, notes too high
  or low, silent instruments). Read the envelope: a pick-up should peak at once and
  be gone in 6–10 ticks; a pad should rise over several ticks and hold; drums should
  fall to nothing within a few ticks. `--wav FILE` records the sound for anyone who
  can listen.
- **Rules of thumb for art**: four to seven colours per scene; a dark background with
  bright actors (or the reverse) and nothing important in the middle values; the
  player the brightest thing; enemies in warm colours, pick-ups in a colour used for
  nothing else; HUD on a solid strip.

## 8. Testing: input scripts, bots, verify

**Input scripts** are text: `tick:BUTTONS` tokens, each holding from its tick (0-based)
until the next. `-` is nothing; join buttons with `+`; `2.LEFT` is pad 2. A press is a
hold of a tick or two, then a release:

```input
# title: press A, walk right, jump over the first gap, pause and resume
0:- 30:A 32:- 60:RIGHT 100:RIGHT+A 104:RIGHT 160:- 200:START 202:- 240:START 242:-
```

Write them in files (`--input level1.txt`) with comments. Keep one per situation:
reaching each screen, dying, winning, the pause menu. They are deterministic: the same
cart and script always give the same frames, so a script is a reproducible bug report.

**Bots** for scripts too long to write by hand (a demo that plays well, reaching
level 5): `recordScript` in `src/host/bot.js` runs the game and asks your function
which buttons to hold each tick, with the game's globals readable by name. It returns
an ordinary input script, which can become the `demo:` line:

```js
// out/my-bot.mjs — run with: node out/my-bot.mjs
import { readFileSync } from 'node:fs'
import { recordScript } from '../src/host/bot.js'
const cart = readFileSync('games/glow-worm.lantern', 'utf8')
const { script } = recordScript(cart, ({ tick, read }) => {
  if (tick < 40) return '-'
  if (read('state') === 0) return tick % 20 < 2 ? 'A' : '-'    // press A on the title
  return read('player.x') < read('target.x') ? 'RIGHT' : 'LEFT'
}, { ticks: 3600 })
console.log(script)
```

Tick 0 is seen before `init` has run, so globals read their power-on values there.

`read()` returns each type as JavaScript does best: `int` and `byte` as numbers, `fix`
as its value (`1.5`, not the raw bits), `bool` as `true`/`false` (not 1/0: test
`!read('fast')`, never `read('fast') === 0`), a `str` as its text, a `ref` as an
address, a struct as an object of its fields, an array as an array of its first 64
elements (read a later one by index: `read('grid[700]')`).

A recorded script replays the same game only while the game makes the same decisions
from the same input. Changes to drawing keep old scripts and the demo valid; a change
to `update` logic, timing or how often `rnd()` is called makes them play a different
game. Re-record the demo and the scripts in your notes after such changes, and run
`lantern verify` again.

**Save memory in scripts**: `lantern run --save FILE` reads the save slots from FILE
and writes them back **when the run ends**. A script that needs a particular starting
save (challenges unlocked, a best score) should copy a prepared file to FILE before
each run, or the previous run's saves carry over.

**`lantern verify`** checks a cart against the brief: clean build, full header, a
3,600-tick demo run with no fault and frames on 99% of ticks, a poster frame that is
not blank, and two identical runs. `tests/games/library.test.js` runs the same checks
on every `games/*.lantern`; `npm test` must stay green.

**Debugging**: `trace(v)` writes to the run's log (`--trace-ticks` adds the tick).
A fault (`BOUNDS`, `DIV_ZERO`, stack overflow) stops the game; `lantern run` prints
its name, the source line and the call stack. `lantern disasm` shows the bytecode
beside the source when you need to know what a line costs.

## 9. The `lantern` command

| Command | What it does |
|---------|--------------|
| `check <cart>` | build; print errors and warnings with cart line numbers |
| `run <cart> [options]` | run headless; options below; ends with a JSON summary |
| `profile <cart> [--demo] [--ticks N]` | cycles per tick, lag, per function, per built-in, per line |
| `sound <cart> [--song N] [--pattern N]` | the sound data as text, with warnings |
| `verify <cart>` | the library bar (`docs/games/brief.md`) |
| `sheet <cart> -o file.png` | the sprite sheet, map and palette as a picture |
| `disasm <cart>` | bytecode beside source |
| `build <cart> -o file.rom` | a binary ROM |
| `new <name>` | a starter cart |

`run` options: `--ticks N`, `--keys "SCRIPT"`, `--input FILE`, `--demo` (the cart's
`demo:` header), `--seed N`, `--shot A,B`, `--shot-every N`, `--out DIR`, `--scale N`
(screenshots are 3× by default), `--strip FROM:TO:STEP` (colons, unlike the comma
lists of `--shot`), `--strip-scale N`, `--text A,B`, `--dump A,B`,
`--watch 'a,b.c,d[2]'` (quoted for the shell), `--watch-every N`, `--wav FILE`,
`--save FILE` (save slots read before the run and written back after it),
`--trace-ticks`, `--quiet`. `lantern help <command>` has the details.

A shot, strip frame, text or dump "at tick N" is the screen after N ticks have run;
an input token at tick N applies to the tick numbered N, counting from 0.

## 10. Checklist for a launch game

This mirrors `docs/games/brief.md`; tick every line.

**The game**
- [ ] Title screen: a drawn title (big lettering or a sprite logo), a one-line
      how-to-play, the best score loaded with `load()`, "PRESS A" (START works too).
- [ ] Clear goal, rising challenge, feedback (sound, flash, particles) for every action.
- [ ] An ending: game over and/or win, the result, `save()` of a new best, back to title.
- [ ] Own sprites (outlined, lit from one side, animated where they move) and a tile
      map where the genre suits. Four to seven colours that belong together.
- [ ] At least four sound effects, one looping song of at least four patterns (or a
      reason for none), channel 3 left free for effects.
- [ ] Feel: `fix` movement, easing, shake, particles, palette flashes or fades, a
      freeze frame on impact, transitions between screens.
- [ ] Fair: input acts on the frame it is pressed, hitboxes kinder than sprites, the
      first thirty seconds teach without text.
- [ ] Only the d-pad, A, B, START; A is the main action; START pauses action games.
- [ ] `srand(frame())` when leaving the title; no other source of variety.
- [ ] Original names, characters, art and music.

**The cart**
- [ ] Header: `title`, `author`, `desc`, `genre`, `poster` (a tick of good-looking
      gameplay), `demo` (gets into the game and plays plausibly for 10+ seconds).
- [ ] `lantern check` clean (no warnings but `W_UNUSED`).
- [ ] `lantern verify` passes: 3,600 ticks of demo, no fault, frames on ≥ 99% of
      ticks, poster not blank, deterministic.
- [ ] `lantern profile --demo` peak well under the budget, no lag in busy moments.
- [ ] Screenshots of the title, gameplay at several moments and the ending looked at
      and good; the sprite sheet looked at.
- [ ] Win and/or game over reached by real input scripts.
- [ ] `games/notes/<slug>.md`: design, controls, important globals, and input scripts
      that reach each screen and situation.
