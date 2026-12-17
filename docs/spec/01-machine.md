# 01 — The machine

## 1. Memory map

One flat, byte-addressed 64 KB space (`ram`, 65,536 bytes). All multi-byte values are
little-endian. Every address used by any instruction or syscall is taken modulo
65,536 (it wraps; there are no memory faults).

| Range             | Size   | Name         | Contents                                         |
|-------------------|--------|--------------|--------------------------------------------------|
| `0x0000–0x2FFF`   | 12,288 | `VRAM`       | Screen, 192 × 128 at 4 bits per pixel            |
| `0x3000–0x4FFF`   | 8,192  | `SPRITES`    | Sprite sheet, 128 × 128 at 4 bits per pixel      |
| `0x5000–0x6FFF`   | 8,192  | `MAP`        | Tile map, 128 × 64, one byte per tile            |
| `0x7000–0x70FF`   | 256    | `FLAGS`      | One flag byte per sprite                         |
| `0x7100–0x71FF`   | 256    | `REGS`       | Hardware registers (below)                       |
| `0x7200–0x7FFF`   | 3,584  | `AUDIO`      | Instruments, patterns, order list, songs         |
| `0x8000–0xFFFF`   | 32,768 | `PROGRAM`    | Program data: globals, strings, free RAM         |

Pixel packing (VRAM and sprite sheet): two pixels per byte. The pixel with the **even**
x coordinate is the **low** nibble, the odd one is the high nibble.

- Screen pixel (x, y): byte `0x0000 + y*96 + (x >> 1)`.
- Sheet pixel (sx, sy): byte `0x3000 + sy*64 + (sx >> 1)`.
- Sprite `n` occupies sheet pixels `sx = (n % 16)*8 … +7`, `sy = (n >> 4)*8 … +7`.
- Map tile (mx, my): byte `0x5000 + my*128 + mx`.

### Hardware registers

| Address  | Size | Name         | Meaning                                                    |
|----------|------|--------------|------------------------------------------------------------|
| `0x7100` | 48   | `PALETTE`    | 16 × (R, G, B), one byte each                              |
| `0x7130` | 16   | `REMAP`      | Draw-colour remap table; default identity (0, 1, … 15)     |
| `0x7140` | 1    | `KEY`        | Transparent colour for sprites/tiles; `0xFF` = none; default 0 |
| `0x7142` | 2    | `CAMERA_X`   | signed 16-bit                                              |
| `0x7144` | 2    | `CAMERA_Y`   | signed 16-bit                                              |
| `0x7146` | 1    | `CLIP_X`     | default 0                                                  |
| `0x7147` | 1    | `CLIP_Y`     | default 0                                                  |
| `0x7148` | 1    | `CLIP_W`     | default 192                                                |
| `0x7149` | 1    | `CLIP_H`     | default 128                                                |
| `0x7150` | 1    | `BTN0`       | Pad 1 buttons this frame (bit 0 LEFT, 1 RIGHT, 2 UP, 3 DOWN, 4 A, 5 B, 6 START) |
| `0x7151` | 1    | `BTN1`       | Pad 2 buttons this frame                                   |
| `0x7152` | 1    | `BTN0_PREV`  | Pad 1 buttons on the previous frame                        |
| `0x7153` | 1    | `BTN1_PREV`  | Pad 2 buttons on the previous frame                        |
| `0x7158` | 4    | `RNG`        | Random generator state (unsigned 32-bit)                   |
| `0x715C` | 4    | `FRAME`      | Number of frames presented so far (unsigned 32-bit)        |
| `0x7160` | 32   | `APU_STATUS` | 4 × 8 bytes, written by the sound chip each tick (see 03)  |
| `0x7180` | 1    | `MUSIC_SONG` | Current song, `0xFF` = none                                |
| `0x7181` | 1    | `MUSIC_ROW`  | Current order row                                          |
| `0x7190` | 64   | `SAVE`       | 16 × signed 32-bit battery-backed slots                    |

All other bytes in `0x7100–0x71FF` are reserved and read as whatever was last written.
The registers are the truth: the graphics hardware reads `REMAP`, `KEY`, `CAMERA`,
`CLIP` from RAM every time it draws, so a `poke` has the same effect as the syscall.

### Boot state

On `load`/`reset`: all RAM is zeroed; the ROM's `sprites`, `flags`, `map`, `audio`
sections are copied to their regions and its `data` image is copied to `0x8000`;
`PALETTE` is set to the default palette; `REMAP` to identity; `KEY` = 0; `CAMERA` = 0,0;
`CLIP` = 0,0,192,128; `RNG` = the host-supplied seed (default `0x6C616E74`; a seed of 0
is replaced by the default); `FRAME` = 0. On `load`, `SAVE` = the host-supplied save
bytes (default zeros); on `reset`, the `SAVE` bytes are kept exactly as they are (it is
battery-backed). The sound chip is reset (silent, no music). The CPU registers and
both stacks are cleared and the trace log is emptied.

## 2. CPU

A stack machine with 32-bit signed cells.

- **Code ROM**: up to 65,536 bytes of bytecode, separate from RAM, read-only.
- **Data stack**: 4,096 cells. `SP` = number of cells in use.
- **Call stack**: 256 entries of (return PC, saved FP).
- **Registers**: `PC` (index into code), `SP`, `FP` (index of the current function's
  first local in the data stack), `cycles` (instructions executed since boot).

Every instruction costs **1 cycle**. A syscall whose work depends on its arguments
costs **extra cycles** in proportion to that work, so that the cycle budget also bounds
how long a tick can take on the host:

| Syscall                          | Extra cycles                                                        |
|----------------------------------|---------------------------------------------------------------------|
| `clear`                          | 768                                                                 |
| `fill`, `disc`                   | ⌊p / 32⌋, `p` = pixels of the shape inside the clip rectangle       |
| `line`, `rect`, `ring`           | `p`, the pixels of the shape inside the clip rectangle              |
| `sprite`                         | 32 for each sprite cell of the block that is on the sheet and at least partly inside the clip rectangle |
| `tiles`                          | 32 for each map cell of the request that is on the map and at least partly inside the clip rectangle, whether or not it is drawn |
| `print_str`, `print_int`, `print_fix` | 16 for each character of the text (spaces and newlines included) |
| `memcpy`, `memset`               | ⌊n / 32⌋, `n` = bytes copied or filled (0 … 65,536)                 |
| `len`, `trace_str`               | ⌊length of the string / 32⌋                                         |
| every other syscall              | 0                                                                   |

"Pixels of the shape" are the distinct pixels the shape consists of after the camera
offset, counted whether or not they change (a `rect` corner counts once). "Inside the
clip rectangle" uses the `CLIP` registers at the time of the call. The extra cycles are
added to `cycles` when the `SYS` instruction completes. A syscall that faults costs
nothing.

### Instruction encoding

One opcode byte followed by its operands, little-endian. Operand types: `i8`, `u8`,
`i16`, `u16`, `i32`. Stack effects are written `( before -- after )`, top of stack on
the right.

| Op     | Mnemonic | Operands   | Effect                                                         |
|--------|----------|------------|----------------------------------------------------------------|
| `0x00` | `HALT`   |            | Stop the machine (state becomes `halted`)                      |
| `0x01` | `NOP`    |            |                                                                |
| `0x02` | `PUSH8`  | `i8`       | `( -- v )` sign-extended                                       |
| `0x03` | `PUSH16` | `i16`      | `( -- v )` sign-extended                                       |
| `0x04` | `PUSH32` | `i32`      | `( -- v )`                                                     |
| `0x05` | `DUP`    |            | `( a -- a a )`                                                 |
| `0x06` | `DROP`   |            | `( a -- )`                                                     |
| `0x07` | `SWAP`   |            | `( a b -- b a )`                                               |
| `0x08` | `OVER`   |            | `( a b -- a b a )`                                             |
| `0x09` | `LOAD`   | `u8 n`     | `( -- v )` push `stack[FP + n]`                                |
| `0x0A` | `STORE`  | `u8 n`     | `( v -- )` `stack[FP + n] = v`                                 |
| `0x0B` | `LDG8`   | `u16 addr` | `( -- v )` zero-extended byte at `addr`                        |
| `0x0C` | `LDG32`  | `u16 addr` | `( -- v )` 32-bit value at `addr`                              |
| `0x0D` | `STG8`   | `u16 addr` | `( v -- )` store low byte of `v`                               |
| `0x0E` | `STG32`  | `u16 addr` | `( v -- )`                                                     |
| `0x0F` | `LD8`    |            | `( addr -- v )` zero-extended byte                             |
| `0x10` | `LD32`   |            | `( addr -- v )`                                                |
| `0x11` | `ST8`    |            | `( addr v -- )` store low byte of `v`                          |
| `0x12` | `ST32`   |            | `( addr v -- )`                                                |
| `0x13` | `ADD`    |            | `( a b -- a+b )` wraps to 32 bits                              |
| `0x14` | `SUB`    |            | `( a b -- a-b )`                                               |
| `0x15` | `MUL`    |            | `( a b -- a*b )` low 32 bits of the product                    |
| `0x16` | `DIV`    |            | `( a b -- a/b )` truncates toward zero; `b = 0` faults         |
| `0x17` | `MOD`    |            | `( a b -- a%b )` sign follows `a`; `b = 0` faults              |
| `0x18` | `NEG`    |            | `( a -- -a )`                                                  |
| `0x19` | `MULF`   |            | `( a b -- r )` 16.16 multiply (see §5)                         |
| `0x1A` | `DIVF`   |            | `( a b -- r )` 16.16 divide (see §5); `b = 0` faults           |
| `0x1B` | `AND`    |            | bitwise                                                        |
| `0x1C` | `OR`     |            | bitwise                                                        |
| `0x1D` | `XOR`    |            | bitwise                                                        |
| `0x1E` | `NOT`    |            | `( a -- ~a )` bitwise                                          |
| `0x1F` | `SHL`    |            | `( a n -- a << (n & 31) )`                                     |
| `0x20` | `SHR`    |            | `( a n -- a >>> (n & 31) )` logical                            |
| `0x21` | `SAR`    |            | `( a n -- a >> (n & 31) )` arithmetic                          |
| `0x22` | `EQ`     |            | `( a b -- a==b )` result is 1 or 0                             |
| `0x23` | `NE`     |            |                                                                |
| `0x24` | `LT`     |            | signed                                                         |
| `0x25` | `LE`     |            |                                                                |
| `0x26` | `GT`     |            |                                                                |
| `0x27` | `GE`     |            |                                                                |
| `0x28` | `LNOT`   |            | `( a -- (a==0 ? 1 : 0) )`                                      |
| `0x29` | `JMP`    | `u16 addr` | `PC = addr`                                                    |
| `0x2A` | `JZ`     | `u16 addr` | `( c -- )` jump if `c == 0`                                    |
| `0x2B` | `JNZ`    | `u16 addr` | `( c -- )` jump if `c != 0`                                    |
| `0x2C` | `CALL`   | `u16 addr`, `u8 nargs` | call (see below)                                   |
| `0x2D` | `ENTER`  | `u8 n`     | push `n` zero cells (reserve locals)                           |
| `0x2E` | `RET`    |            | `( v -- )` return `v` (see below)                              |
| `0x2F` | `SYS`    | `u8 id`    | system call (see below)                                        |
| `0x30` | `BOUND`  | `u16 n`    | `( i -- i )` fault unless `0 <= i < n`                         |

`DIV` of `-2147483648` by `-1` gives `-2147483648`; `MOD` gives `0`.

### Calls

Arguments are pushed left to right, so they already sit where the callee's locals go.

- `CALL addr, nargs`: push `(PC of next instruction, FP)` on the call stack; set
  `FP = SP - nargs`; `PC = addr`. Arguments are locals `0 … nargs-1`.
- `ENTER n`: push `n` zeros — locals `nargs … nargs+n-1`.
- `RET`: pop return value `v`; set `SP = FP`; pop `(PC, FP)` from the call stack;
  push `v`. Every function returns exactly one cell (functions with no result
  return 0 and the caller drops it).
- If `RET` executes with an **empty** call stack, the current *entry* (see §3) has
  finished: `SP` is reset to 0 and control returns to the firmware. This is the normal
  way `init`, `update` and `draw` end.

### System calls

`SYS id` pops the syscall's arguments (the last argument is on top), performs it, and
pushes **exactly one** result cell (0 for syscalls with no result). The table of ids,
argument counts and meanings is `src/spec/isa.js` + `05-syscalls.md`. The bytecode
always passes every argument; default arguments are filled in by the compiler.

### Faults

A fault stops the machine (`state` becomes `fault`). The PC reported is the address of
the faulting instruction.

| Code | Name              | Cause                                                        |
|------|-------------------|--------------------------------------------------------------|
| 1    | `BAD_OPCODE`      | Opcode byte is not in the table                              |
| 2    | `STACK_OVERFLOW`  | Data stack would exceed 4,096 cells (also `LOAD`/`STORE` beyond it) |
| 3    | `STACK_UNDERFLOW` | Pop with `SP = 0`                                            |
| 4    | `CALL_OVERFLOW`   | Call stack would exceed 256 entries                          |
| 5    | `DIV_ZERO`        | `DIV`, `MOD` or `DIVF` with a zero divisor                   |
| 6    | `BOUNDS`          | `BOUND` check failed                                         |
| 7    | `BAD_PC`          | PC is outside the code ROM (including running off the end)   |
| 8    | `BAD_SYSCALL`     | `SYS` id is not in the table                                 |

## 3. The frame loop (firmware)

A ROM names up to three *entries* — code addresses for `init`, `update` and `draw`
(`0xFFFF` = absent). The firmware is not bytecode; it is this algorithm.

**Boot**: reset state (§1), mark `init` as pending.

**tick(buttons0, buttons1)** — called by the host 60 times per second:

1. If the state is `halted` or `fault`: skip to step 4.
2. Grant a budget of **500,000 cycles**. An instruction starts only while fewer than
   500,000 cycles have been used this tick, so a costly syscall can overrun the budget
   by its extra cycles; the overrun is not carried into the next tick.
3. Run until the budget is used up or a frame is presented:
   - If no entry is in progress, start the next one in the sequence
     `init` (once, at boot) → [ *latch input* → `update` → `draw` → *present* ] → repeat.
     Absent entries are skipped. Starting an entry sets `SP = 0`, `FP = 0`, empties the
     call stack and sets `PC` to the entry address.
   - *Latch input* (start of every frame, before `update`): `BTNn_PREV = BTNn`, then
     `BTNn = ` the `buttons` values passed to **this** tick (low 7 bits).
   - *Present*: copy the screen out of VRAM into the front buffer, snapshot `PALETTE`,
     increment `FRAME`. The tick's CPU work then ends (at most one present per tick),
     and `tick` reports `presented = true`.
   - If the budget runs out mid-entry, execution is suspended exactly where it is and
     resumes on the next tick with a fresh budget. No frame is presented this tick.
4. The sound chip advances one step (`apu.tick()`), every tick, whatever the CPU did.

Consequences worth knowing:

- During the very first `update`, `FRAME` is 0.
- If `init` is short, the first frame is presented during the first tick.
- A ROM with no `update` and no `draw` presents a frame every tick (showing whatever
  `init` drew).
- `pressed(b)` is "down this frame and not down on the previous frame".

## 4. Random numbers

xorshift32 on the `RNG` register (as an unsigned 32-bit value `x`):

```
x ^= x << 13;  x ^= x >>> 17;  x ^= x << 5;      (all truncated to 32 bits)
```

- `rnd(n)`: advance; result is `n <= 0 ? 0 : (x mod n)` with `x` taken as unsigned.
- `rndf()`: advance; result is the `fix` with raw `x >>> 16` (so 0 ≤ result < 1).
- `srand(s)`: `x = s` (as unsigned); if that is 0, `x = 0x6C616E74`.

From seed 1 the first two states are 270369 and 67634689.

## 5. Fixed-point math

A `fix` is a 32-bit signed integer `raw` representing `raw / 65536`. Range:
−32768.0 … +32767.99998.

- Add, subtract, negate, compare, `MOD`: identical to the integer instructions.
- `MULF(a, b)` = `floor(a × b / 65536)` computed exactly (as if with 64-bit
  integers), then truncated to the low 32 bits. Note: floor, so `MULF(-1, 1) = -1`.
- `DIVF(a, b)` = `trunc(a × 65536 / b)` computed exactly (toward zero), then truncated
  to the low 32 bits.
- int → fix: `raw = i << 16`. fix → int (the `int()` cast and `coord` arguments):
  `raw >> 16` (arithmetic shift, i.e. floor).

Implementation hint (JavaScript has no 64-bit ints without BigInt, which is too slow
for the CPU loop): for `MULF`, split `a` into `ah = a >> 16` and `al = a & 0xFFFF`; then
`(ah * b + Math.floor(al * b / 65536)) | 0` is exact because both products are below
2^53. For `DIVF`, `Math.trunc(a * 65536 / b) | 0` is exact for all 32-bit inputs.

### Math functions (exact definitions)

- `sin(t)`: `t` is in **turns** (1.0 = full circle). `i = (raw_t >> 4) & 0xFFF`;
  result raw = `round(sin(2π × i / 4096) × 65536)`. `sin(0.25) = 1.0`.
  Mathematical orientation: on screen, where y grows downward, positive sine moves down.
- `cos(t)` = `sin(t + 0.25)` (add raw 16384 before indexing).
- `atan2(dy, dx)`: result raw = `round(atan2(dy, dx) / 2π × 65536) & 0xFFFF`, a turn
  in [0, 1). `atan2(0, 0) = 0`.
- `sqrt(x)`: `x <= 0` gives 0; otherwise raw = `floor(sqrt(raw_x × 65536))`.
- `floor(x)` = `raw >> 16`; `ceil(x)` = `(raw + 65535) >> 16`;
  `round(x)` = `(raw + 32768) >> 16`. All return `int`.
- `lerp(a, b, t)` = `a + MULF(b - a, t)`.
- `abs`, `min`, `max`, `clamp(x, lo, hi) = max(lo, min(x, hi))` operate on raw values
  and so work unchanged for `int` and `fix`. `sgn(x)` returns the `int` −1, 0 or 1.

### Number formatting (used by `print` and `trace`)

- `int`: decimal, with a leading `-` if negative.
- `fix` with `d` digits: let `neg = raw < 0`, `a = |raw|` (as unsigned),
  `ip = a >>> 16`, `fp = floor((a & 0xFFFF) × 10^d / 65536)`; the text is
  `("-" if neg) + ip + "." + fp zero-padded to d digits`.
  `print` uses `d = 2`; `trace` uses `d = 4`. So `trace(-0.5)` logs `-0.5000`.
