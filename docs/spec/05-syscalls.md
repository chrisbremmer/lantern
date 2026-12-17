# 05 — Built-in functions

The normative table — ids, names, parameter kinds, defaults and result types — is
`SYSCALLS` in `src/spec/isa.js`. This document explains how to read it and what each
function does.

## 1. Parameter kinds

| Kind    | Accepts        | Passed to the machine as                                  |
|---------|----------------|-----------------------------------------------------------|
| `int`   | `int`          | the integer                                               |
| `fix`   | `int` or `fix` | raw fix (an `int` is converted)                           |
| `num`   | `int` or `fix` | raw fix (an `int` is converted) — same as `fix`           |
| `coord` | `int` or `fix` | an integer; a `fix` is floored                            |
| `bool`  | `bool`         | 1 or 0                                                    |
| `str`   | `str`          | address                                                   |
| `same`  | `int` or `fix` | if every `same` argument of the call is `int`, integers; otherwise all are converted to raw fix |

Result kinds: `void`, `int`, `fix`, `bool`, and `same` (`int` if all `same` arguments
were `int`, otherwise `fix`).

Parameters with a default may be omitted from the right. The compiler always pushes
every argument.

**Overloads.** Some surface names map to several syscalls chosen by the static type of
the first argument: `print` → `print_str` / `print_int` / `print_fix`, and `trace` →
`trace_str` / `trace_int` / `trace_fix` (`trace` of a `bool` uses `trace_int`). In the
table these entries carry `surface` and `overload` fields. Programs call the surface
name; the underscore names are not callable.

**Intrinsics** (`int`, `fix`, `bits`, `from_bits`) are listed in `INTRINSICS`; they are
compiled inline and have no syscall id.

## 2. Reference

### Graphics — see `02-graphics.md` for exact semantics

| Call                                             | Result | Summary                               |
|--------------------------------------------------|--------|---------------------------------------|
| `clear(c = 0)`                                   |        | Fill the screen                       |
| `plot(x, y, c)`                                  |        | One pixel                             |
| `point(x, y)`                                    | int    | Colour of a screen pixel              |
| `line(x0, y0, x1, y1, c)`                        |        | Line                                  |
| `rect(x, y, w, h, c)`                            |        | Rectangle outline                     |
| `fill(x, y, w, h, c)`                            |        | Filled rectangle                      |
| `ring(x, y, r, c)`                               |        | Circle outline                        |
| `disc(x, y, r, c)`                               |        | Filled circle                         |
| `sprite(n, x, y, flip = 0, w = 1, h = 1)`        |        | Draw sprite(s)                        |
| `tiles(mx, my, x, y, w, h, mask = 0)`            |        | Draw part of the tile map             |
| `tile(mx, my)`                                   | int    | Read a map cell                       |
| `tile_set(mx, my, t)`                            |        | Write a map cell                      |
| `flag(n)`                                        | int    | Read a sprite's flag byte             |
| `flag_set(n, v)`                                 |        | Write a sprite's flag byte            |
| `print(v, x, y, c)`                              | int    | Draw text or a number; returns pen x  |
| `camera(x = 0, y = 0)`                           |        | Scroll offset                         |
| `clip(x = 0, y = 0, w = 192, h = 128)`           |        | Clip rectangle                        |
| `remap(from = -1, to = 0)`                       |        | Swap a draw colour (no args: reset)   |
| `key(c = 0)`                                     |        | Transparent colour (−1: none)         |
| `palette(i = -1, r = 0, g = 0, b = 0)`           |        | Set a screen colour (no args: reset)  |

### Input

Buttons: `BTN_LEFT`, `BTN_RIGHT`, `BTN_UP`, `BTN_DOWN`, `BTN_A`, `BTN_B`, `BTN_START`.
`p` is the pad, 0 or 1.

| Call                   | Result | Summary                                             |
|------------------------|--------|-----------------------------------------------------|
| `held(b, p = 0)`       | bool   | Button is down this frame                           |
| `pressed(b, p = 0)`    | bool   | Down this frame, up on the previous frame           |
| `released(b, p = 0)`   | bool   | Up this frame, down on the previous frame           |

A button outside 0–6 or a pad outside 0–1 gives `false`.

### Sound — see `03-audio.md`

| Call                          | Summary                                         |
|-------------------------------|-------------------------------------------------|
| `play(pattern, channel = -1)` | Play a pattern once as a sound effect           |
| `music(song = -1)`            | Start a song (no args: stop the music)          |
| `silence(channel = -1)`       | Stop sound effects                              |

### Math — see `01-machine.md` §4–5 for exact definitions

| Call                    | Result | Summary                                          |
|-------------------------|--------|--------------------------------------------------|
| `sin(t)`, `cos(t)`      | fix    | `t` in turns (1.0 = full circle)                 |
| `atan2(dy, dx)`         | fix    | Angle in turns, 0 ≤ result < 1                   |
| `sqrt(x)`               | fix    | Square root (0 for negative input)               |
| `abs(x)`                | same   |                                                  |
| `min(a, b)`, `max(a, b)`| same   |                                                  |
| `clamp(x, lo, hi)`      | same   |                                                  |
| `sgn(x)`                | int    | −1, 0 or 1                                       |
| `floor(x)`, `ceil(x)`, `round(x)` | int |                                           |
| `lerp(a, b, t)`         | fix    | `a + (b − a) × t`                                |
| `rnd(n)`                | int    | Random integer, 0 ≤ result < n                   |
| `rndf()`                | fix    | Random fix, 0 ≤ result < 1                       |
| `srand(seed)`           |        | Seed the generator                               |

### Memory

Addresses wrap to 16 bits.

| Call                    | Result | Summary                                          |
|-------------------------|--------|--------------------------------------------------|
| `peek(addr)`            | int    | Byte at `addr` (0–255)                           |
| `poke(addr, v)`         |        | Store the low byte of `v`                        |
| `peek32(addr)`          | int    | 32-bit little-endian value                       |
| `poke32(addr, v)`       |        |                                                  |
| `memcpy(dst, src, n)`   |        | Copy `n` bytes; overlapping ranges copy correctly (as if via a temporary buffer); `n <= 0` does nothing; `n` is capped at 65,536 |
| `memset(dst, v, n)`     |        | Fill `n` bytes with the low byte of `v`; same limits |

### System

| Call                    | Result | Summary                                          |
|-------------------------|--------|--------------------------------------------------|
| `frame()`               | int    | Frames presented so far (the `FRAME` register)   |
| `trace(v)`              |        | Append `v` (str, int, fix or bool) to the host's trace log — the debugging tool. `fix` uses 4 digits. Never visible to players. |
| `len(s)`                | int    | Length of a string (0 for null)                  |
| `char_at(s, i)`         | int    | Byte `i` of a string (0 for null; not bounds-checked) |
| `save(slot, v)`         |        | Store an `int` in battery-backed slot 0–15 (other slots: nothing) |
| `load(slot)`            | int    | Read a slot (other slots: 0)                     |

The trace log keeps at most 10,000 entries; further traces are discarded.
