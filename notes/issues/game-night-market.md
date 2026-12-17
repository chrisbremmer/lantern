# Night Market — issues found while making it

No bugs found in the console, the compiler or the tools while making this game.
Everything used (pools of structs with refs, `remap` inside sprite draws, `clip` with
`camera`, `palette` every frame, `recordScript`, `lantern verify/profile/sound/sheet`)
behaved as documented.

Notes for other game makers (not bugs):

- In the `patterns` section the instrument column is one hex digit (`a`–`f` for
  instruments 10–15); writing `10` gives `E_CART the instrument must be one hex digit`.
  The cart spec says so; it is easy to miss when the instruments section uses decimal.
- A bot-recorded input script stays valid only while the code consumes `rnd()` the same
  way; changes that only touch drawing keep old scripts (and the demo) replaying the
  same game, but any change to update logic or `rnd` use needs the scripts re-recorded.

## After the playtest (second maker)

No new bugs in the console, the compiler or the tools. The four playtest bugs were in
the cart and are fixed there (see "Changes after playtest" in
`games/notes/night-market.md`). One note for other makers:

- `circ()` does not exist; the outline circle is `ring(x, y, r, c)` (the build says
  `E_UNDEFINED unknown function 'circ'`, which is clear enough).
