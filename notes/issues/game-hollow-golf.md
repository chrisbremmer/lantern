# Hollow Golf: issues

No bugs were found in the compiler, machine or tools while making this game.

Notes for other people:

- `lantern run --shot` writes screenshots at `--scale 3` by default. Pass `--scale 1` when
  you want pixel coordinates for a crop. This is documented, but it is easy to miss.
- Wick: `step` is a reserved word, so it cannot be used as a variable name. Comparisons bind
  more loosely than `&` and `|`, as the spec says. Neither is a bug; both are noted because
  they cost time.
