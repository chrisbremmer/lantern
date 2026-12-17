// Hand-written notes for the tables the manual generates from src/spec/. No DOM.
//
// The addresses, sizes, codes and mnemonics come from src/spec/memory.js and
// src/spec/isa.js; only the words are here, keyed by the name in the table. A unit
// test fails when a name in the tables has no note, or a note names nothing.
// Notes use the manual's inline markup (`code`, **strong**).

/** One note per region of MEM (src/spec/memory.js). */
export const REGION_NOTES = Object.freeze({
  VRAM: 'The screen: 192 × 128 pixels, 4 bits each, two pixels per byte.',
  SPRITES: 'The sprite sheet: 128 × 128 pixels, 4 bits each. 256 sprites of 8 × 8.',
  MAP: 'The tile map: 128 × 64 cells, one byte (a sprite number) per cell.',
  FLAGS: 'One flag byte for each of the 256 sprites.',
  REGS: 'The hardware registers: palette, camera, clip, buttons, random state, save slots.',
  AUDIO: 'Sound data: 16 instruments, 48 patterns, the order list and 8 songs.',
  PROGRAM: 'Your program: globals first, then string literals, then free RAM.',
})

/** One note per register of REG (src/spec/memory.js): its size in bytes and what it holds. */
export const REGISTER_NOTES = Object.freeze({
  PALETTE: { size: 48, text: 'The 16 screen colours, three bytes each: red, green, blue. Set with `palette()`.' },
  REMAP: { size: 16, text: 'The draw-colour table: drawing with colour `c` writes `REMAP[c]`. Starts as 0, 1, … 15. Set with `remap()`.' },
  KEY: { size: 1, text: 'The transparent colour of sprites and tiles; `0xFF` means none. Starts at 0. Set with `key()`.' },
  CAMERA_X: { size: 2, text: 'Signed 16-bit. Subtracted from every x you draw at. Set with `camera()`.' },
  CAMERA_Y: { size: 2, text: 'Signed 16-bit. Subtracted from every y you draw at.' },
  CLIP_X: { size: 1, text: 'Left edge of the clip rectangle. Starts at 0. Set with `clip()`.' },
  CLIP_Y: { size: 1, text: 'Top edge of the clip rectangle. Starts at 0.' },
  CLIP_W: { size: 1, text: 'Width of the clip rectangle. Starts at 192.' },
  CLIP_H: { size: 1, text: 'Height of the clip rectangle. Starts at 128.' },
  BTN0: { size: 1, text: 'Pad 1 this frame: bit 0 LEFT, 1 RIGHT, 2 UP, 3 DOWN, 4 A, 5 B, 6 START.' },
  BTN1: { size: 1, text: 'Pad 2 this frame, the same bits.' },
  BTN0_PREV: { size: 1, text: 'Pad 1 on the previous frame. `pressed()` and `released()` compare the two.' },
  BTN1_PREV: { size: 1, text: 'Pad 2 on the previous frame.' },
  RNG: { size: 4, text: 'The state of the random generator, unsigned 32-bit. Set with `srand()`.' },
  FRAME: { size: 4, text: 'Frames presented so far, unsigned 32-bit. Read with `frame()`.' },
  APU_STATUS: { size: 32, text: 'Eight bytes per sound channel, written by the sound chip every tick: what each channel is playing.' },
  MUSIC_SONG: { size: 1, text: 'The song that is playing, or `0xFF` for none.' },
  MUSIC_ROW: { size: 1, text: 'The order row the song is on.' },
  SAVE: { size: 64, text: 'The 16 save slots, four bytes each. They survive a reset. Use `save()` and `load()`.' },
})

/** One note per fault of FAULTS (src/spec/isa.js): what a Wick programmer did to get it. */
export const FAULT_NOTES = Object.freeze({
  BAD_OPCODE: 'The CPU met a byte that is not an instruction. Compiled Wick never does this; a stray `poke` cannot cause it either, because code is not in RAM.',
  STACK_OVERFLOW: 'More than 4,096 values on the data stack. Usually a function that calls itself and never stops.',
  STACK_UNDERFLOW: 'A value was taken from an empty stack. Compiled Wick never does this.',
  CALL_OVERFLOW: 'More than 256 calls deep. A function that calls itself needs a way out.',
  DIV_ZERO: 'A `/` or `%` whose right-hand side was 0. Test the divisor first.',
  BOUNDS: 'An array index was below 0 or past the end. The fault screen shows the line.',
  BAD_PC: 'The CPU ran outside the code. Compiled Wick never does this.',
  BAD_SYSCALL: 'A system call number that does not exist. Compiled Wick never does this.',
})

/**
 * One note per instruction of OPCODES (src/spec/isa.js): [stack effect, meaning].
 * The stack effect reads ( before -- after ), top of the stack on the right.
 */
export const OPCODE_NOTES = Object.freeze({
  HALT: ['', 'Stop the machine.'],
  NOP: ['', 'Do nothing.'],
  PUSH8: ['( -- v )', 'Push the operand, sign-extended from 8 bits.'],
  PUSH16: ['( -- v )', 'Push the operand, sign-extended from 16 bits.'],
  PUSH32: ['( -- v )', 'Push the operand.'],
  DUP: ['( a -- a a )', 'Copy the top value.'],
  DROP: ['( a -- )', 'Throw the top value away.'],
  SWAP: ['( a b -- b a )', 'Exchange the top two values.'],
  OVER: ['( a b -- a b a )', 'Copy the second value to the top.'],
  LOAD: ['( -- v )', 'Push local number n of the current function.'],
  STORE: ['( v -- )', 'Pop into local number n.'],
  LDG8: ['( -- v )', 'Push the byte at the address (0–255).'],
  LDG32: ['( -- v )', 'Push the 32-bit value at the address.'],
  STG8: ['( v -- )', 'Pop and store its low byte at the address.'],
  STG32: ['( v -- )', 'Pop and store 32 bits at the address.'],
  LD8: ['( addr -- v )', 'Push the byte at a computed address.'],
  LD32: ['( addr -- v )', 'Push the 32-bit value at a computed address.'],
  ST8: ['( addr v -- )', 'Store the low byte of v at a computed address.'],
  ST32: ['( addr v -- )', 'Store v at a computed address.'],
  ADD: ['( a b -- a+b )', 'Add; wraps to 32 bits.'],
  SUB: ['( a b -- a-b )', 'Subtract.'],
  MUL: ['( a b -- a*b )', 'Multiply integers; the low 32 bits.'],
  DIV: ['( a b -- a/b )', 'Divide integers, rounding toward zero. Faults when b is 0.'],
  MOD: ['( a b -- a%b )', 'Remainder, with the sign of a. Faults when b is 0.'],
  NEG: ['( a -- -a )', 'Negate.'],
  MULF: ['( a b -- r )', 'Multiply two fix values.'],
  DIVF: ['( a b -- r )', 'Divide two fix values. Faults when b is 0.'],
  AND: ['( a b -- a&b )', 'Bitwise and.'],
  OR: ['( a b -- a|b )', 'Bitwise or.'],
  XOR: ['( a b -- a^b )', 'Bitwise exclusive or.'],
  NOT: ['( a -- ~a )', 'Flip every bit.'],
  SHL: ['( a n -- r )', 'Shift a left by n bits (n is taken modulo 32).'],
  SHR: ['( a n -- r )', 'Shift right, filling with zeros.'],
  SAR: ['( a n -- r )', 'Shift right, keeping the sign. This is what `>>` compiles to.'],
  EQ: ['( a b -- f )', '1 if a equals b, else 0.'],
  NE: ['( a b -- f )', '1 if a differs from b, else 0.'],
  LT: ['( a b -- f )', '1 if a is less than b (signed), else 0.'],
  LE: ['( a b -- f )', '1 if a is less than or equal to b, else 0.'],
  GT: ['( a b -- f )', '1 if a is greater than b, else 0.'],
  GE: ['( a b -- f )', '1 if a is greater than or equal to b, else 0.'],
  LNOT: ['( a -- f )', '1 if a is 0, else 0. This is what `!` compiles to.'],
  JMP: ['', 'Continue at the address.'],
  JZ: ['( c -- )', 'Jump to the address if c is 0.'],
  JNZ: ['( c -- )', 'Jump to the address if c is not 0.'],
  CALL: ['', 'Call the function at the address; the top nargs values become its first locals.'],
  ENTER: ['', 'Reserve n more locals, all zero. The first instruction of every function.'],
  RET: ['( v -- )', 'Return v to the caller. With no caller, the entry (`init`, `update` or `draw`) is over.'],
  SYS: ['', 'Call built-in function number id: pops its arguments, pushes one result.'],
  BOUND: ['( i -- i )', 'Fault with BOUNDS unless 0 ≤ i < n. Guards every array index.'],
})

/** Instrument waveforms by number (docs/spec/03-audio.md §1). */
export const WAVE_NAMES = Object.freeze(['pulse 12.5%', 'pulse 25%', 'square', 'triangle', 'saw', 'noise'])
