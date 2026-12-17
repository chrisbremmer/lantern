# Deepvault — issues found while making the game

No defects found in the console, compiler or tools so far. Notes that may help others:

- `memset`/`memcpy` take addresses, and Wick has no way to take the address of a global
  array. Deepvault relies on the layout rule of `docs/spec/04-wick.md` §3 (globals packed
  in declaration order from 0x8000) and declares its big byte arrays first, with their
  addresses as constants (checked at power-on during development with `peek` after an
  array write). It works, but a `addr(array)` intrinsic or a documented idiom would make
  this less fragile. Not a bug; a suggestion.
