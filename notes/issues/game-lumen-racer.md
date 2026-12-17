# Lumen Racer — issues found while making the game

No bugs found in the console, compiler or tools while making this cart.

Notes that may help other game makers (not bugs):

- A user function may not be called `load` (it is a built-in); the compiler says so
  clearly (`E_REDEFINED ... is a built-in function`).
- `lantern verify` reports the busiest tick even when it is tick 0 (`init`). A long
  `init` costs a few lag ticks at power-on, which the 99% bar allows; it might be
  worth saying in the guide that the note is harmless when the tick is 0.
