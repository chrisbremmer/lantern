# Memory functions

Lantern has 65,536 bytes of memory, and everything is in it: the screen, the sprite
sheet, the tile map, the flags, the sound data, the hardware registers and your
program's variables. These functions read and write it directly. You rarely need them,
and they are how every trick is done. The [memory map](memory) says what is where.

Addresses are whole numbers from 0 to 65,535 (`0x0000` to `0xFFFF`); only the low 16
bits of an address count, so a larger number wraps around. Nothing is protected: a
`poke()` to the wrong place changes whatever lives there.

{{builtin-table memory}}

## The functions

{{builtins memory}}
