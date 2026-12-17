# Bit Garden — issues and assumptions

No bugs found in the compiler, machine or tools while making this game.

Assumptions and notes:

- The cart draws its garden by copying `grid` (the first global, at 0x8000) straight
  into VRAM with `memcpy`, two pixel rows per cell row. This relies on globals being
  laid out from 0x8000 in declaration order (docs/spec/04-wick.md) and on the VRAM
  nibble order (low nibble = left pixel). Both behaved as specified.
- `--save FILE` writes the save back when the run ends. Test scripts that need
  unlocked challenges have to recreate the save file before each run; the notes say so.
