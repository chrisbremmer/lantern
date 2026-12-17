# Kiln Breaker — issues found in the console, compiler and tools

No bugs found. Everything the game uses (fix maths, refs into struct arrays, byte arrays
inside structs, `remap`, `clip`, `palette`, `tiles`, `point` during `init`, the bot
recorder, `verify`, `profile`, `sheet`, `sound`) behaved as `docs/spec/` and
`docs/gamedev-guide.md` describe.

Observations, not bugs:

- The `demo:` header is a single line of about 600 input tokens (5 KB), recorded by a
  bot. Nothing in `docs/spec/06-cart.md` or `07-interfaces.md` limits its length and
  every tool accepts it; noting it in case a viewer wants short demo lines.
- Map rows in the cart text cannot carry a trailing `; comment` (only whole-line
  comments), so the level layouts are written as comment blocks above their hex rows.
  This matches the spec; it is only a note for other map authors.

## After the playtest (2026-12-17)

The follow-up work (draught, minimum angles, captions, a second song) found no new bugs
in the console, compiler or tools. `lantern sound` warnings (low notes, clashing
intervals) were useful and caught two mistakes in the new music before it was heard.
