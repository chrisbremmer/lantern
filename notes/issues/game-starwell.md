# Starwell — issues found in the console, compiler and tools

No bugs found. Everything Starwell uses behaved as `docs/spec/` and
`docs/gamedev-guide.md` describe: fix maths and `sin`/`cos` in turns, byte arrays of
512 entries, refs into struct arrays (including a function returning `ref Part`),
`remap`, `palette` fades and flashes, `camera` shake, `point()` during `init` for the
big title, `play(pattern, channel)` with the sound status mirror at `0x7160` (read to
know when the held thrust rumble has ended), `silence`, the bot recorder, `verify`,
`profile`, `sound` and `sheet`.

Observations, not bugs:

- `lantern sound` reports every major seventh between two channels as a clash. That is
  right for most chip music, but a song built on maj7 chords (as this one first was)
  gets a warning for each chord tone. I rewrote the voicings to avoid them rather than
  ignore the warnings; a note in the guide that maj7 chords will be flagged might help
  other composers.
- The `demo:` header is one line of about 1,200 input tokens (9 KB), recorded by an
  autopilot. Nothing in the spec limits its length and every tool accepts it.

After the playtest (takeover, 2026-12-17): no new console, compiler or tool bugs. The
fixes used `continue` in a `for` loop, `~` and shifts on ints, and a third save slot;
all behaved as documented.
