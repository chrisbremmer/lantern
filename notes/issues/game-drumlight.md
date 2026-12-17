# Drumlight — issues found while making the game

No bugs found in the console, compiler or tools that blocked the game. Two things that
cost time and might be worth a line in `docs/gamedev-guide.md` §5.6 (I did not edit it):

1. **`MUSIC_ROW` (0x7181) changes one tick before the new order row's events are
   applied.** The sequencer moves to the next order row at the end of the old row's
   last tick (03-audio.md §3, step 1), so code reading `MUSIC_ROW` in `update` first
   sees the new row on the tick whose APU step will apply that row's events. The
   channel status block also shows the new pattern number (with row 0) on that tick,
   before its note sounds. Consistent with the spec, but easy to be off by one when
   syncing a rhythm game to the music. Repro (`out/` scratch cart): one-row patterns
   0 and 1 at speed 4 in order rows 0 and 1; `music(0)` in the update of tick 10. The
   update of tick 14 reads `MUSIC_ROW = 1` and channel 0's pattern byte = 1; the second
   note's level (255) first shows in the update of tick 15, i.e. it was applied in the
   APU step of tick 14. Drumlight therefore treats "first saw row k" as "clk = start
   of row k" (see `resync()`).

2. **`lantern sound` warns on every volume-0 note** ("has volume 0, so it is silent").
   Drumlight's charts are deliberately silent patterns (the instrument names the drum
   lane), so the cart shows about 200 of these warnings. Not a bug; a way to mark a
   pattern as "data, not sound" would quieten it. `lantern check` and `verify` are clean.

## After the playtest (second maker)

No new console, compiler or tool problems were found while fixing the playtest's
bugs; all five were in the cart's own logic and are fixed there (see "Changes after
playtest" in `games/notes/drumlight.md`).
