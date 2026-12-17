# Cart format

A cart is one plain text file with the extension `.lantern`. It holds the whole game:
the program, the sprites, the map and the sound. Because it is text you can read it,
keep it in version control, paste it into a message, and edit it with any editor. The
studio's **Export** gives you this text and **Import** takes it back.

Here is a complete small cart. Try it, then look at each part below.

```cart try shot title="A whole cart"
lantern cart v1
title: Night Light
author: The Lantern manual
desc: A lantern that sways. Press A for a chime.

== code ==
fn update() {
  if pressed(BTN_A) { play(0) }
}

fn draw() {
  clear(1)
  tiles(0, 0, 0, 0, 24, 16)
  sprite(1, 92 + sin(fix(frame()) / 120) * 16, 96)
}
== sprites ==
; the lantern
# 1
...44...
..4..4..
.aaaaaa.
.a6776a.
.a6556a.
.a6776a.
.aaaaaa.
..a..a..
; a floor tile
# 2
cccccccc
dcdcdcdc
dddddddd
dddddddd
dddddddd
dddddddd
dddddddd
dddddddd
== flags ==
2: 01
== map ==
@ 0 13
020202020202020202020202020202020202020202020202
== instruments ==
0: wave=2 attack=0 decay=6 sustain=0 release=4 sweep=-8
== patterns ==
# 0 speed=3
C-5 0 f
E-5 0 f
G-5 0 f
C-6 0 c
```

## The first line and the header

The first line is always exactly `lantern cart v1`. After it come `key: value` lines.
`title`, `author` and `desc` are the standard ones; a cart may have others (the
library uses `genre`, `poster` and `demo`), and they are kept.

## Sections

The rest of the file is sections. A section starts with a line such as `== code ==`.
There are eight, all optional, each at most once, in any order: `code`, `sprites`,
`flags`, `map`, `instruments`, `patterns`, `order` and `songs`.

Outside the code section, blank lines are ignored and a line starting with `;` is a
comment.

### code

The Wick program, exactly as written, up to the next section line. Line numbers in
compiler errors count from the first line of this section.

### sprites

A block starts with `# N`, the number of the sprite, followed by 8 rows of 8
characters. Each character is one pixel: a hexadecimal digit `0`–`f` for colours 0 to
15, or `.` for colour 0. Only sprites that are not empty need to be written.

```lantern
== sprites ==
# 3
........
...6....
...6....
.66566..
...6....
...6....
........
........
```

`# N WxH` starts a block of several sprites at once, `W` sprites wide and `H` tall
with sprite `N` in its top-left corner; it is followed by `8 × H` rows of `8 × W`
characters. This is a 16 × 8 pixel picture in sprites 4 and 5:

```lantern
== sprites ==
# 4 2x1
..3333....3333..
.33..33..33..33.
33....3333....33
3..............3
33............33
.33..........33.
..33........33..
...3333333333...
```

### flags

One line per sprite that has flags: the sprite number, a colon and the flag byte as
two hexadecimal digits. `2: 01` sets bit 0 of sprite 2; `7: 82` would set bits 1 and 7
of sprite 7.

```lantern
== flags ==
2: 01
7: 82
```

### map

Rows of map cells. Each cell is two hexadecimal digits (the sprite number) or `..`
for an empty cell. A line `@ mx my` says where the next row starts; each row after it
goes one cell further down, starting in the same column.

```lantern
== map ==
; three rows starting at cell (4, 10)
@ 4 10
0202..0202
02......02
0202020202
```

### instruments

One line per instrument: its number, a colon, and `setting=value` pairs. The settings
are the ones described under [Sound chip](sound-instruments); any you leave out are 0.

```lantern
== instruments ==
0: wave=3 attack=2 decay=10 sustain=8 release=12
1: wave=5 decay=8 release=2
```

### patterns

A block starts with `# N` and optionally `speed=S` (6 if left out), followed by 1 to
32 rows; the number of rows is the pattern's length. A row is:

- `C-4 0 a`: a note, the instrument as one hexadecimal digit, the volume as one
  hexadecimal digit (`f` is loudest). Sharps are written `C#4`.
- `off`: release the note.
- `...`: nothing happens on this row.

```lantern
== patterns ==
# 2 speed=8
C-3 0 a
...
E-3 0 a
G#3 0 c
off
```

### order and songs

Each line of `order` is one row of the order list, starting with row 0: four pattern
numbers, one per channel, with `--` for a channel that plays nothing. Each line of
`songs` gives a song its start row, end row and the row to loop to (`loop=none`, or
leaving it out, makes the song stop at the end).

```lantern
== patterns ==
# 0 speed=12
C-3 0 a
G-3 0 a
# 1 speed=12
C-2 0 8
...
== order ==
00 01 -- --
00 -- -- --
== songs ==
0: start=0 end=1 loop=0
```

## How the studio writes a cart

When the studio exports a cart it writes it in one fixed, tidy form: the three
standard header lines, then the sections in the order above, leaving out sections
that are empty, sprites with no pixels, and so on. Comments and your own layout in the
data sections are not kept. The code section is kept exactly.

## Built carts

To run, a cart is **built**: the program is compiled, and the result is packed
together with the sprites, flags, map and sound data into a ROM. That happens in the
studio and the player every time you run, in a fraction of a second. The command-line
tool can also write a ROM to a `.rom` file; it is a compact binary form of the same
game and is not meant to be edited.
