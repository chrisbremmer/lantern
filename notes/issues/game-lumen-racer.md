# Lumen Racer — issues found while making the game

No bugs found in the console, compiler or tools while making this cart.

Notes that may help other game makers (not bugs):

- A user function may not be called `load` (it is a built-in); the compiler says so
  clearly (`E_REDEFINED ... is a built-in function`).
- `lantern verify` reports the busiest tick even when it is tick 0 (`init`). A long
  `init` costs a few lag ticks at power-on, which the 99% bar allows; it might be
  worth saying in the guide that the note is harmless when the tick is 0.

## Takeover after the playtest (2026-12-17)

No bugs found in the console, compiler or tools while fixing the playtest items.

Possible `--text` quirk (tools, minor): a single character in one colour printed
between two words of another colour on the same line is dropped. Reproduce with
`node src/cli/lantern.js run games/lumen-racer.lantern --input <the win script in
games/notes/lumen-racer.md> --ticks 10226 --text 10225 --dump 10225`: the text output
reads `@(36,52) c3: TIME LEFT   SEC`, while the dump shows the colour-5 "6" between
the words. With a two-digit number ("TIME LEFT 20 SEC" at tick 3330) the number is
reported as its own item. Work-around: trust the screenshot, as the guide says.
