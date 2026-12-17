# Bit Garden — issues and assumptions

No bugs found in the compiler, machine or tools while making this game, or while
reworking it after the playtest.

Assumptions and notes:

- The cart draws its garden by copying `grid` (the first global, at 0x8000) straight
  into VRAM with `memcpy`, two pixel rows per cell row. This relies on globals being
  laid out from 0x8000 in declaration order (docs/spec/04-wick.md) and on the VRAM
  nibble order (low nibble = left pixel). Both behaved as specified.
- The scan reads four cells at once with `peek32` and tests four water cells against
  the mask 0xEEEEEEEE, written as the signed literal -286331154 because Wick `int` is
  32-bit signed. This relies on `peek32` reading four bytes little-endian at any
  address. docs/spec/05-syscalls.md says little-endian and gives no alignment rule; I
  assumed none, and unaligned reads behaved that way.
- `--save FILE` writes the save back when the run ends. Test scripts that need
  unlocked challenges have to recreate the save file before each run; the notes say so.
