# Lantern — specification overview

Lantern is an original fantasy console: an imaginary 1980s-style game machine that
exists only as this specification and the software that implements it. Everything is
built from scratch with **zero runtime dependencies**: the CPU, the graphics and sound
hardware, the programming language (**Wick**) and its compiler, the cartridge format,
the editors, and the launch library of games.

The spec is the contract. Where code and spec disagree, the spec wins until the spec
is changed on purpose.

## Vital statistics

| Thing            | Value                                                            |
|------------------|------------------------------------------------------------------|
| Display          | 192 × 128 pixels, 16 colours (4 bits per pixel), 60 Hz           |
| Palette          | 16 entries, RGB, reprogrammable; default is "Lantern-16"         |
| Sprites          | 256 sprites of 8 × 8 pixels (a 128 × 128 sheet), 1 flag byte each|
| Tile map         | 128 × 64 tiles                                                   |
| Text             | built-in font, 6 × 8 pixel cells (32 × 16 characters on screen)  |
| CPU              | 32-bit stack machine, 500,000 cycles per 1/60 s tick             |
| Memory           | 64 KB address space; 32 KB of it is free RAM for the program     |
| Code             | up to 64 KB of bytecode in a separate ROM                        |
| Numbers          | `int` (32-bit signed) and `fix` (16.16 fixed point)              |
| Sound            | 4 channels; 16 instruments, 48 patterns, 8 songs                 |
| Input            | 2 pads × 7 buttons: left, right, up, down, A, B, START           |
| Save memory      | 16 battery-backed 32-bit slots per cart                          |
| Language         | Wick — small, statically typed, compiled, no garbage collector   |

## Design principles

1. **Deterministic.** Given the same ROM, seed and per-tick button inputs, the machine
   produces the same pixels, the same memory and the same sound registers, on every
   host. No wall-clock time, no floats in machine state, no host randomness leaks in.
   This is what makes headless playtesting and replay possible.
2. **Hard limits.** The limits in the table are the identity of the machine. Do not
   add escape hatches.
3. **Everything is inspectable.** Video, sprites, map, sound data and hardware
   registers are all plain bytes in the 64 KB address space.
4. **From scratch.** No npm dependencies at runtime or in tests. Node's standard
   library (`node:test`, `node:assert`, `node:zlib`, `node:fs`, …) is allowed in
   tools and tests. Browser code uses only web platform APIs.

## Documents

| File                  | Contents                                                     |
|-----------------------|--------------------------------------------------------------|
| `01-machine.md`       | Memory map, registers, CPU, instruction set, frame loop, faults, fixed-point math |
| `02-graphics.md`      | Pixel formats and exact drawing semantics                    |
| `03-audio.md`         | Sound data formats, sequencer and synthesiser                |
| `04-wick.md`          | The Wick language                                            |
| `05-syscalls.md`      | Every built-in function a program can call                   |
| `06-cart.md`          | The text cartridge format and the binary ROM format          |
| `07-interfaces.md`    | Repository layout and the JavaScript APIs between modules    |
| `08-web.md`           | The browser app: library, player, studio, manual             |

Machine-readable tables (normative, imported by the code):

- `src/spec/isa.js` — opcodes, syscalls (with parameter kinds and defaults), faults.
- `src/spec/memory.js` — memory map constants and the default palette.

## Glossary

- **tick** — one 1/60 s step of the host: the CPU gets a cycle budget, then the sound
  chip advances one step.
- **frame** — one completed `update()` + `draw()` pair that is presented to the screen.
  Normally one frame per tick; a slow game presents fewer frames than ticks.
- **cell** — one 32-bit signed value on the CPU stack.
- **raw** — the 32-bit integer bit pattern of a value. A `fix` value `v` has raw
  `round(v × 65536)`.
- **cart** — a game: Wick source plus sprites, map and sound data, stored as one text
  file (`.lantern`).
- **ROM** — a built cart: bytecode plus data, ready for the machine.
