# Hollow Golf: issues

No bugs were found in the compiler, machine or tools while making this game.

Notes for other people:

- `lantern run --shot` writes screenshots at `--scale 3` by default. Pass `--scale 1` when
  you want pixel coordinates for a crop. This is documented, but it is easy to miss.
- Wick: `step` is a reserved word, so it cannot be used as a variable name. Comparisons bind
  more loosely than `&` and `|`, as the spec says. Neither is a bug; both are noted because
  they cost time.

## After the playtest (takeover)

No bugs in the compiler, machine or tools turned up while fixing the playtest items either.
One thing to know when you drive the machine from a script by restoring RAM snapshots, as
`out/games/hollow-golf/shot.mjs` does: a snapshot taken on a tick when A was down makes the
next A press not count as `pressed()`, because the previous tick's buttons come with it. Run a
few ticks with no buttons before you take the snapshot. This is expected behaviour, not a bug.
