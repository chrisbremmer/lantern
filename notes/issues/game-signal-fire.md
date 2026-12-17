# Signal Fire — issues found in the console, compiler and tools

No bugs found. Everything Signal Fire uses behaved as `docs/spec/` and
`docs/gamedev-guide.md` describe: `tiles` under `clip` and `remap` (the firelight pools
redraw the map through three clip rectangles per fire with remapped colours, and transparent
colour-0 pixels stay untouched, so pines keep their silhouettes), `point` during `init` for
the big lettering, `palette` every frame with a redefined entry (colour 13 as the sprites'
near-black outline, colour 9 as firelight's dim edge), refs into struct arrays, `recordScript`
with struct reads (`read('towers[3]')` returns an object), `profile --input`, `verify`,
`sheet`, `sound`.

Notes for other game makers (not bugs):

- `read()` in `recordScript` returns `bool` globals as `true`/`false`, not 1/0: a bot that
  tests `read('fast') === 0` never sees it. Use `!read('fast')`.
- `lantern sheet` draws the default palette, so a cart that redefines colours at run time
  (here colour 13) looks different on the sheet than in the game. Expected; worth knowing.
