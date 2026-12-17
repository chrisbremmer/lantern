# Issues found while making Wick & Wax

None in the console, compiler or tools. Everything used (sprites with flips, clip,
remap, palette, char_at on string tables, save/load, the bot recorder, verify,
profile) behaved as documented.

Notes for anyone else:

- `--watch state,best[0]` must be quoted in zsh (`'best[0]'`), or the shell expands
  the brackets as a glob. Not a tool bug; worth a line in the guide's examples.
