# Memory map

Lantern has one block of 65,536 bytes of memory, addressed from `0x0000` to `0xFFFF`.
Everything the machine works with is somewhere in it, as plain bytes that a program
can read with `peek()` and change with `poke()`. Nothing is hidden: the screen you see
is the first 12,288 bytes.

{{memory-map}}

Numbers that take more than one byte are stored lowest byte first. An address is
always taken modulo 65,536, so counting past `0xFFFF` continues at `0x0000`.

The program's **code** is not in this memory. It lives in a separate ROM of up to
64 KB that only the CPU can see.

## Pixels in memory

The screen and the sprite sheet store 4 bits per pixel, so one byte holds two pixels
side by side. The pixel with the **even** x position is the low half of the byte; the
odd one is the high half. The byte `0x6E` is a pixel of colour 14 followed by a pixel
of colour 6.

| What | Where its byte is |
|---|---|
| Screen pixel (x, y) | `0x0000 + y * 96 + x / 2` |
| Sheet pixel (sx, sy) | `0x3000 + sy * 64 + sx / 2` |
| Top-left pixel of sprite n | sheet pixel (`n % 16 * 8`, `n / 16 * 8`) |
| Map cell (mx, my) | `0x5000 + my * 128 + mx` |
| Flags of sprite n | `0x7000 + n` |

Because the screen is ordinary memory, anything that writes bytes can draw. This
copies the top-left 64 × 64 pixels of the sprite sheet onto the screen, one row of 32
bytes at a time:

```wick try shot title="The sprite sheet, copied to the screen"
fn draw() {
  clear(1)
  for row in 0..64 {
    memcpy(row * 96 + 8, 0x3000 + row * 64, 32)
  }
  print("THE SPRITE SHEET", 4, 80, 4)
}
```

## The hardware registers

The 256 bytes from `0x7100` hold the machine's settings and status. The built-in
functions that change a setting simply write these bytes, and the hardware reads them
every time it draws, so a `poke()` to a register has the same effect as the function.

{{registers}}

The bytes of this region that are not in the table are reserved. They can be read and
written, and mean nothing.

Reading the registers is a way to find out things no function tells you. For example,
which row of its song the music has reached:

```wick try shot=50 ticks=60 title="Reading the music row"
fn init() {
  music(0)
}

fn draw() {
  clear(1)
  let x = print("SONG ", 60, 52, 4)
  print(peek(0x7180), x, 52, 6)             // MUSIC_SONG
  x = print("ROW  ", 60, 64, 4)
  print(peek(0x7181), x, 64, 6)             // MUSIC_ROW
}
```

## Your program's memory

The upper half of memory, from `0x8000`, belongs to the program. The compiler lays it
out like this:

1. Your global variables, in the order they are declared, packed with no gaps.
2. The text of your string literals, each ending with a zero byte.
3. Everything after that is free. Nothing uses it unless you do, with `peek()`,
   `poke()`, `memcpy()` and `memset()`.

Each type takes a fixed number of bytes:

| Type | Bytes | Stored as |
|---|---|---|
| `int` | 4 | a signed 32-bit number |
| `fix` | 4 | its raw value: the number times 65536 |
| `bool` | 1 | 1 or 0 |
| `byte` | 1 | 0–255 |
| `str` | 4 | the address of its first character |
| `ref` | 4 | the address of the struct it refers to; 0 is `nil` |
| a struct | the sum of its fields | the fields in order |
| an array | count × element size | the elements in order |

So with the declarations below, `lives` is at `0x8000`, `shield` at `0x8004` and
`speed` at `0x8005`:

```wick try title="Where globals live"
var lives = 3                     // int: 4 bytes at 0x8000
var shield = true                 // bool: 1 byte at 0x8004
var speed = 1.5                   // fix: 4 bytes at 0x8005

fn init() {
  trace(peek32(0x8000))
  trace(peek(0x8004))
  trace(peek32(0x8005))           // the raw value of 1.5
}
```

```trace
3
1
98304
```

Locals and parameters are not in memory at all: they live on the CPU's data stack.
The studio's Debug tab lists every global with its address and current value.

## The save slots

The 64 bytes at `0x7190` are the cart's 16 save slots, 4 bytes each. They are the only
part of memory that survives a reset, and the console keeps them between sessions.
`save()` and `load()` are the tidy way to use them; `peek32(0x7190 + slot * 4)` reads
the same thing.
