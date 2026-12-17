# Lamplighter: console, compiler and tool issues

No bugs in the console, the compiler or the tools blocked this game. Things that cost
time and might help the next author (none is a defect against the spec):

- `step` is a reserved keyword (docs/spec/04-wick.md, line 53), so a struct field
  or local named `step` does not compile. The error points at the right line; it is just
  an easy name to reach for in a game with walking animations.
- `lantern run --strip` wants `FROM:TO:STEP` and rejects `FROM,TO,STEP`, while `--shot`
  takes a comma list. The error message says so clearly.
