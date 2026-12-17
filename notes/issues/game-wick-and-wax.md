# Issues found while making Wick & Wax

None in the console, compiler or tools. Everything used (sprites with flips, clip,
remap, palette, char_at on string tables, save/load, the bot recorder, verify,
profile) behaved as documented.

Notes for anyone else:

- `--watch state,best[0]` must be quoted in zsh (`'best[0]'`), or the shell expands
  the brackets as a glob. Not a tool bug; worth a line in the guide's examples.

## After the playtest (second maker)

No console, compiler or tool problems found while fixing the playtest items.
`--watch`, `--strip`, `--save`, `profile` and the bot recorder (`recordScript` with
`read()`, also used for a restart fuzzer) all behaved as documented.

For whoever works on this cart next: it was assembled from scratch sources in
`out/games/wick-and-wax/` (`code.wick`, `levels.txt`, `sprites.txt`, `sound.txt`,
`header.txt`, `build.mjs`, which also runs the par solver). `out/` is in `.gitignore`,
so those files are not in the repository; the committed cart is the only lasting
copy. Edit the cart directly if the scratch folder is gone.
