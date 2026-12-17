# 07 — Repository layout and module interfaces

All code is plain JavaScript ES modules (`"type": "module"`), no build step, no
dependencies. Modules under `src/spec`, `src/asm`, `src/machine`, `src/wick` and
`src/cart` are **isomorphic**: they must run unchanged in Node and in a browser, so
they may not import `node:*` modules or touch `process`, `Buffer`, `window` or
`document`. `src/host` and `src/cli` are Node-only. `web/` is browser-only.

```
docs/spec/            this specification
src/spec/isa.js       opcode, syscall and fault tables            (normative data)
src/spec/memory.js    memory map constants, default palette       (normative data)
src/asm/assembler.js  assemble() / disassemble()
src/machine/          machine.js  gpu.js  apu.js  font.js  mathlib.js
src/wick/             compile.js (+ lexer.js, parser.js, checker.js, codegen.js …)
src/cart/             text.js (parse/serialise)  rom.js (binary)  build.js
src/host/             headless.js  png.js  wav.js  input.js       (Node)
src/cli/lantern.js    command-line tool                           (Node)
web/                  the console in the browser: player, editors, library
games/                the launch library, one .lantern file per game
examples/             small example carts used by docs and tests
tests/conformance/    golden tests written with the spec — do not edit
tests/spec/<area>/    black-box tests derived independently from the spec
tests/unit/<module>/  each module's own tests
```

## 1. `src/machine/machine.js`

```js
export class Machine {
  constructor(opts = {})      // opts.seed?: number, opts.save?: Uint8Array(64)
  ram                         // Uint8Array(65536)
  load(rom)                   // install a ROM object (06-cart.md §3) and boot it
  reset()                     // reboot the installed ROM (keeps SAVE bytes)
  tick(buttons0 = 0, buttons1 = 0)   // one 1/60 s step → { presented: boolean }
  front                       // Uint8Array(192*128): last presented frame, colour index per pixel
  frontPalette                // Uint8Array(48): PALETTE bytes at the last present
  pixel(x, y)                 // colour index currently in VRAM at (x, y); 0 if off screen
  state                       // 'running' | 'halted' | 'fault'
  fault                       // null | { code, name, pc, message }
  traceLog                    // string[] appended by trace()
  onTrace                     // optional (text) => void, called for each trace
  cpu                         // { pc, sp, fp, cycles, stack: Int32Array(4096), callDepth } — live view
  apu                         // the Apu instance
  gpu                         // the Gpu instance
  rom                         // the installed ROM object
  step()                      // execute exactly one instruction (debugger); returns false if not running
  breakpoints                 // Set<number> of code addresses; tick() stops before executing one
  paused                      // true after tick() hit a breakpoint; cleared by resume()
  resume()
  callStack()                 // [{ pc, fp }] return addresses, innermost last (debugger)
}
```

- `tick` never throws for anything a program does; problems become faults.
- `load` throws a plain `Error` only for a malformed ROM object (for example code
  longer than 65,536 bytes).
- The machine persists nothing itself: the host reads `ram` `0x7190–0x71CF` to save.
- `front` and `frontPalette` are **new arrays at every present** (and on load/reset), so
  a frame a host keeps is a stable snapshot. Read `machine.front` again after each tick
  that reports `presented`; do not cache it.
- `onTrace` is still called after `traceLog` has reached its 10,000-entry limit. An
  exception it throws is ignored. It must not call `load`, `reset`, `tick` or `step`.
- Debugging: a tick that reaches a breakpoint sets `paused` and returns
  `{ presented: false }`; while `paused`, `tick` does nothing (no sound step either).
  `resume()` does not stop again on the instruction it continues from. `step()` ignores
  breakpoints and `paused`, does the firmware work around the instruction (latch,
  present) and never steps the sound chip.
- If the implementation itself throws, `tick` still does not: the machine stops with
  `fault = { code: 0, name: 'INTERNAL', … }`.
- Performance matters: `tick` must comfortably run a full budget in well under
  16 ms (aim for < 5 ms), **whatever the program does**. The extra cycles of
  01-machine.md §2 exist for this: every syscall must do host work in proportion to
  the cycles it is charged, plus a small constant. A call that draws nothing (a huge
  shape wholly outside the clip rectangle, a `sprite` or `tiles` request with enormous
  sizes) must return at once. Use typed arrays and a single `switch` loop; no allocation
  per instruction.

## 2. `src/machine/gpu.js`

```js
export class Gpu {
  constructor(ram)            // draws into ram, reads registers from ram
  reset()                     // palette, remap, key, camera, clip defaults
  // one method per graphics syscall, taking already-converted integer arguments:
  clear(c)  plot(x, y, c)  point(x, y)  line(x0, y0, x1, y1, c)
  rect(x, y, w, h, c)  fill(x, y, w, h, c)  ring(x, y, r, c)  disc(x, y, r, c)
  sprite(n, x, y, flip, w, h)  tiles(mx, my, x, y, w, h, mask)
  tile(mx, my)  tileSet(mx, my, t)  flag(n)  flagSet(n, v)
  print(text, x, y, c)        // text is a JS string; returns pen x
  camera(x, y)  clip(x, y, w, h)  remap(from, to)  key(c)  palette(i, r, g, b)
  cost                        // extra cycles of the most recent clear / line / rect / fill /
                              // ring / disc / sprite / tiles / print call (01-machine.md §2)
}
```

`src/machine/font.js` exports `FONT`: a `Uint8Array(95 * 8)`; glyph `g = code − 32`
occupies bytes `g*8 … g*8+7`, one byte per row from the top; bit 5 (value 32) is the
leftmost of the 6 columns, bit 0 the rightmost.

## 3. `src/machine/apu.js`

```js
export class Apu {
  constructor(ram)
  reset()
  tick()                      // one sequencer step (03-audio.md §3)
  play(pattern, channel)  music(song)  silence(channel)
  render(out, sampleRate)     // fill Float32Array with the next samples
  voices                      // [4] of { active, note, instrument, volume, age, released, level, freq }
}
```

## 4. `src/machine/mathlib.js`

Pure functions used by the CPU and reusable by the compiler's constant folder, so the
two can never disagree: `mulf(a, b)`, `divf(a, b)`, `fsin(raw)`, `fcos(raw)`,
`fatan2(dy, dx)`, `fsqrt(raw)`, `formatFix(raw, digits)`, `xorshift32(x)`.

## 5. `src/wick/compile.js`

```js
export function compile(source, opts = {})   // opts.boundsChecks = true
// success:
//   { ok: true, code: Uint8Array, data: Uint8Array,
//     entries: { init, update, draw },          // 0xFFFF when absent
//     debug, warnings: Diagnostic[] }
// failure:
//   { ok: false, errors: Diagnostic[] }
// Diagnostic = { code: 'E_…', message, line, col }   (warnings use codes starting 'W_')
```

`debug`:

```js
{
  lines:     [[pc, line, col], …],          // statement starts, ascending pc; a pc may repeat.
                                            // To find the line of a pc take the LAST entry at or before it.
  functions: [{ name, addr, end, line,       // code range [addr, end)
                params: n,
                locals: [{ name, slot, type, line }] }],
  globals:   [{ name, addr, size, type }],   // type is the source spelling, e.g. "Spark[16]"
  structs:   [{ name, size, fields: [{ name, offset, size, type }] }],
  consts:    [{ name, type, value }],        // value is the raw integer
}
```

## 6. `src/asm/assembler.js`

```js
export function assemble(text)        // → { code: Uint8Array, labels: { name: addr } }; throws Error with line info
export function disassemble(code, opts = {})   // → [{ pc, size, name, operands: number[], text }]
```

Assembly syntax: one instruction per line; `label:` on its own line or before an
instruction; `;` starts a comment; operands are decimal, `0x` hex, negative numbers,
or label names; `SYS` takes a syscall name (table name, e.g. `trace_int`) or number;
`.byte a b c` emits raw bytes.

## 7. `src/cart/`

```js
// text.js
export function emptyCart()                    // → cart object (06-cart.md §2)
export function parseCart(text)                // → { ok: true, cart, codeStartLine } | { ok: false, errors: [{ line, section, message }] }
export function serializeCart(cart)            // → string (canonical)
// rom.js
export function encodeRom(rom)                 // → Uint8Array (.rom file)
export function decodeRom(bytes)               // → rom object; throws Error on a bad file
// build.js
export function buildCart(textOrCart, opts)    // → { ok: true, rom, cart, warnings } | { ok: false, errors }
//   errors are compiler Diagnostics (with stage: 'compile') or cart errors (stage: 'cart')
//   rom.meta is { title, author, desc }; rom.source is the cart text; rom.debug the compiler's debug info
```

## 8. `src/host/` (Node)

```js
// input.js
export function parseInputScript(text)   // → (tick) => [buttons0, buttons1]
// headless.js
export function runCart(source, opts)    // source: cart text | cart object | rom object
//   opts: { ticks = 60, input?: string | fn, seed?, save?, shots?: number[], onTick?(machine, tick) }
//   → { machine, presentedFrames, shots: Map<tick, { front, palette }>, fault, traces }
export function toRGBA(front, palette)   // → Uint8Array(192*128*4)
// png.js
export function encodePNG(rgba, width, height, scale = 1)   // → Uint8Array (uses node:zlib)
// wav.js
export function encodeWAV(samples, sampleRate)              // → Uint8Array (16-bit mono PCM)
```

**Input script** — text, whitespace-separated tokens `tick:BUTTONS`. `BUTTONS` is `-`
(nothing held) or names joined with `+` from `LEFT RIGHT UP DOWN A B START`; prefix a
name with `2.` for pad 2 (`2.LEFT`). A token sets what is held from that tick (0-based)
until the next token. Example: `0:- 30:RIGHT 90:RIGHT+A 96:RIGHT 200:-`. Lines
starting with `#` are comments.

## 9. `src/cli/lantern.js`

```
lantern check <cart>                    build; print diagnostics as file:line:col: CODE message; exit 1 on errors
lantern build <cart> -o <file.rom>
lantern run   <cart|rom> [--ticks N] [--keys "0:- 30:A"] [--input file] [--seed N]
                         [--shot 10,60,120] [--shot-every N] [--out dir] [--scale 3]
                         [--wav file] [--quiet]
      runs headless; prints the trace log, a fault report if any (with source line),
      and a one-line JSON summary; writes PNG screenshots as <out>/shot-<tick>.png
lantern disasm <cart|rom>
lantern sheet <cart> -o <file.png>      render the sprite sheet (and map) for inspection
lantern new <name>                      write a starter cart
```

Run as `node src/cli/lantern.js …`.

## 10. Tests

`node --test` with `node:assert/strict`. Test files end in `.test.js`.
`tests/helpers.js` provides small helpers (`traces`, `run`, `runAsm`, …).

- Run everything: `npm test`. One area: `node --test "tests/conformance/*.test.js"` (a bare directory does not work; always pass a quoted glob or file paths).
- Conformance tests are the architect's golden tests. Do not edit them. If you believe
  one contradicts the spec, say so in `notes/issues/<your-area>.md` and keep going.
