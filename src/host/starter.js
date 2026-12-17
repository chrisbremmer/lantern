// The cart that `lantern new` writes: small, complete and working, so that a new game
// starts from something that already runs.

/**
 * Turn a file name into a title: "glow-worm" → "Glow Worm".
 * @param {string} name
 * @returns {string}
 */
export function titleFromName(name) {
  const words = name
    .replace(/\.lantern$/i, '')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
  if (words.length === 0) return 'Untitled'
  return words.map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')
}

/**
 * The text of a starter cart: a lantern you can walk around a small room, a looping
 * tune and a chime on A. It uses a sprite, the tile map, flags, input, music and a
 * sound effect, each in the simplest way that works.
 *
 * @param {{ title?: string, author?: string }} [opts]
 * @returns {string} cart text (06-cart.md §1)
 */
export function starterCart(opts = {}) {
  const clean = (s) => String(s).replace(/[\r\n]+/g, ' ').trim()
  const title = clean(opts.title ?? 'Untitled') || 'Untitled'
  const author = clean(opts.author ?? '')
  // Only printable ASCII can go in a Wick string literal and be drawn by the font.
  const shown = title.toUpperCase().replace(/[^ -~]/g, '?').replace(/["\\]/g, "'").slice(0, 30)
  const titleX = Math.max(0, Math.floor((192 - shown.length * 6) / 2))
  return `lantern cart v1
title: ${title}
author: ${author}
desc: Walk the lantern around with the arrows. Press A to chime.

== code ==
// ${title}
//
// update() runs 60 times a second and changes the game's state;
// draw() then paints the screen from that state.

const SPEED = 1.0
const SOLID = 1          // flag bit 0 marks tiles that block the player

var px = 92.0            // the player's position, in pixels (fix)
var py = 60.0
var steps = 0

fn init() {
  music(0)
}

// Is the map tile under pixel (x, y) solid?
fn solid(x: fix, y: fix) -> bool {
  return (flag(tile(int(x) / 8, int(y) / 8)) & SOLID) != 0
}

// Can the player's 8 × 8 box stand with its top-left corner at (x, y)?
fn free(x: fix, y: fix) -> bool {
  return !solid(x, y) && !solid(x + 7, y) && !solid(x, y + 7) && !solid(x + 7, y + 7)
}

fn update() {
  let dx = 0.0
  let dy = 0.0
  if held(BTN_LEFT) { dx -= SPEED }
  if held(BTN_RIGHT) { dx += SPEED }
  if held(BTN_UP) { dy -= SPEED }
  if held(BTN_DOWN) { dy += SPEED }

  // Move one axis at a time so the player slides along walls.
  if dx != 0.0 && free(px + dx, py) {
    px += dx
    steps += 1
  }
  if dy != 0.0 && free(px, py + dy) {
    py += dy
    steps += 1
  }

  if pressed(BTN_A) { play(1) }
}

fn draw() {
  clear(1)
  tiles(0, 0, 0, 0, 24, 16)
  // A gentle bob: sin() takes turns, so this repeats once a second.
  let bob = sin(fix(frame()) / 60) * 1.5
  sprite(1, px, py + bob)
  print("${shown}", ${titleX}, 12, 6)
  print("ARROWS MOVE   A CHIMES", 30, 108, 3)
}
== sprites ==
; 1: the lantern
# 1
..6666..
.6....6.
.677776.
67755776
67755776
.677776.
.6....6.
..6666..
; 2: a wall brick
# 2
22222223
2aaa2aa3
2aaa2aa3
22222223
2a2aaa23
2a2aaa23
22222223
33333333
== flags ==
2: 01
== map ==
; a 24 × 16 room: walls (tile 02) around an empty floor
@ 0 0
020202020202020202020202020202020202020202020202
02............................................02
02............................................02
02............................................02
02............................................02
02........0202........................02......02
02....................................02......02
02....................................02......02
02............................................02
02............................................02
02..............020202........................02
02............................................02
02............................................02
02............................................02
02............................................02
020202020202020202020202020202020202020202020202
== instruments ==
0: wave=3 attack=2 decay=10 sustain=8 release=12
1: wave=2 attack=0 decay=6 sustain=0 release=4 sweep=-8
== patterns ==
; 0: a slow tune that loops
# 0 speed=12
C-3 0 a
...
G-3 0 a
...
E-3 0 a
...
G-3 0 a
off
; 1: the chime
# 1 speed=3
C-5 1 f
E-5 1 f
G-5 1 f
C-6 1 c
== order ==
00 -- -- --
== songs ==
0: start=0 end=0 loop=0
`
}
