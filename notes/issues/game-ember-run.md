# Issues found while making Ember Run

## `lantern run --strip`: the file name uses the last frame drawn, not TO

`lantern help run` says the filmstrip is "written as DIR/strip-FROM-TO.png". When TO is
not FROM plus a whole number of STEPs, the name uses the last tick actually drawn.

```bash
node src/cli/lantern.js run examples/hello.lantern --ticks 60 --strip 10:45:3 --out /tmp/s
ls /tmp/s        # strip-10-43.png, not strip-10-45.png (10 + 3k never reaches 45)
```

Harmless, but a script that builds the expected path from its own arguments finds
nothing. Either the help could say "TO rounded down to the last frame drawn", or the
file could keep the TO that was asked for. Worked around by listing the folder.

Severity: low (tooling convenience). Nothing in the cart depends on it.

## Not a bug, noted for other game makers

Ember Run restores each cavern from a copy of the map kept in its first global
(`var map_backup: byte[8192]`, which `04-wick.md` §3 places at `0x8000`), using
`memcpy(0x5000 + row * 128, 0x8000 + row * 128, n)`. This relies on the documented
global layout, which is fine, but there is no way to take the address of a global array
in Wick (`&` only works on struct targets), so the address has to be a constant that
stays true only while the array stays first. A `addr(x)` intrinsic, or `&` on arrays,
would make this less fragile. Not filed as a defect: the spec is clear and it works.
