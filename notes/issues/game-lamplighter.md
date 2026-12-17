# Lamplighter: console, compiler and tool issues

No bugs in the console, the compiler or the tools blocked this game. Things that cost
time and might help the next author (none is a defect against the spec):

- `step` is a reserved keyword (docs/spec/04-wick.md, line 53), so a struct field
  or local named `step` does not compile. The error points at the right line; it is just
  an easy name to reach for in a game with walking animations.
- `lantern run --strip` wants `FROM:TO:STEP` and rejects `FROM,TO,STEP`, while `--shot`
  takes a comma list. The error message says so clearly.

After the playtest (second pass on the game): again nothing in the console, compiler or
tools got in the way. The guard path search (`nav_step`, a breadth-first search over at
most 640 cells, one per frame) costs at most about 80,000 cycles; `lantern profile` over
the 9,300-tick win script shows a peak of 28% of the budget and no lag.
