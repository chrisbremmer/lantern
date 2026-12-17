# Playtest: Paper Boat

Tester: playtest agent, fresh eyes. I played only from the title screen, screenshots,
filmstrips and screen-reading bots, then read `games/notes/paper-boat.md` and the
source at the end. Scratch scripts and pictures are in `out/playtest/paper-boat/`
(not committed). All input scripts below run from power-on with
`node src/cli/lantern.js run games/paper-boat.lantern --keys "<script>" …`.

**Verdict: ship, after small fixes.** Of the carts I have seen, this is one of the most
finished. It looks lovely, it feels good to steer, and the river keeps changing. I
found no faults and no lag in more than 100,000 ticks of play. The bugs are all minor.
The biggest design weakness is that petals are only fuel, so there is little to chase
beyond distance.

## What playing it was like

**First ten seconds (newcomer).** The title fades in on a night river. A pixel-block
"PAPER BOAT" logo bobs gently. The paper boat with its candle steers itself in a pool
of light, with the moon's reflection beside it. Under that are "STEER A:DART B:SHELTER
FLAME", the best distance and petal count, and a blinking PRESS A (shot
`title/shot-120.png`; s1 strip t=60). Pressing A makes the logo float away, the HUD
slides in, and "MILL STREAM" appears (s1 strip t=80). The HUD reads at a glance:
distance in metres, a candle icon with a meter, and a petal count.

Within about 10 s it was clear that rocks are bad and petals are good. It was also
clear that the meter goes down on its own (s1 strip t=300–700) and jumps when I touch
a petal. The title line lists the controls but never states the goal ("keep the light
alive, go far"). The pitch and the HUD make it obvious quickly anyway. With no input
the run ends at 41–68 m, about 11–17 s in, depending on the title wait.

**Getting good.** I played across several sessions, more than five minutes of game
time in each style (tick counts are runs from power-on):

| style | how | result |
|---|---|---|
| idle | press A, nothing else | dies at 41 m (A at 60) or 68 m (A at 30) |
| hug the bank | hold LEFT all game | six scrapes, dead at 34 m in about 9 s |
| hold everything | LEFT+RIGHT+UP+DOWN+A+B+START held | 68 m; held START does not flicker pause, held A does not restart |
| button masher | cycles A, B, LEFT, RIGHT, A+B, LEFT+A, - | 15 deaths in 18,000 ticks; best 65 m |
| reckless | screen-reading bot that chases petals and mostly ignores rocks | 5 deaths in 18,000 ticks; best 343 m |
| careful | screen-reading bot that dodges whatever it sees, takes petals and holds B at the "B" bubble | 754 m, then 1,086 m (20,000 ticks, 2 lives) |
| human-ish | the careful bot with a 12-tick (200 ms) reaction delay | 694 m and 733 m (18,000 ticks) |
| expert | a bot that reads the safe path `pth[]` (written after I read the source) | 1,494 m and 1,845 m (30,000 ticks); reached MOON WATER and NIGHT RIVER |

The river has a real arc. MILL STREAM is wide and calm. WILLOW BEND brings islands and
the first whirlpools, STONE NARROWS is a tight slalom, WHIRLING POOLS adds drifting
logs, WINDY REACH has gusts every few seconds, and THE LONG DARK is darker. Each
200 m starts under a stone bridge hung with lanterns (poster, tick 2762; bridge strip
`bridge/strip-4930-5070.png`). Speed rises from about 4.5 m/s to about 9 m/s by
1,000 m (careful run: 265 m at tick 3600, 647 m at 7200, 736 → 1,003 m between 16,100
and 17,900).

Wind is the best idea in the game. The streaks start, the flame leans, a yellow "B"
bubble pops up beside the boat, and then the gust shoves you sideways. Folding the
sail costs about 45% of your steering: RIGHT moved the boat 53 px in 30 ticks, B+LEFT
only 30 px (`boatx.mjs` measurements). Being caught by a whirlpool shows an "A"
bubble. Dying is a gentle 150-frame drift as the night fades to dark, followed by
"YOUR LIGHT WENT OUT ~ WHIRLING POOLS ~" with distance, petals, best and a blinking
NEW BEST!.

The careful bot never felt cheated. Every death I traced was one of three things:
the wax burning out after two rock hits with no petals nearby, a whirlpool, or a log.

**Dull spots.** The first 15 s of MILL STREAM are very sparse: the first rock arrives
at about 4 s, then about one every 3 s. After the first few runs the best part (wind,
whirlpools, logs) is 1–2 minutes away every time, with no way to start further on.

## Bugs

No faults in any run: 20,000-tick careful, masher and reckless runs, 30,000-tick
expert run, all with 100% of frames presented. `lantern verify` passes.

1. **Minor (looks): pausing while the boat blinks after a hit can hide the boat for
   the whole pause.** `draw_boat` skips the boat when `(invuln >> 1) & 3 == 0`, and
   `invuln` does not count down while paused. If you pause on one of those frames,
   the screen shows only the empty halo for as long as you stay paused.
   Repro: `0:- 30:START 32:- 200:RIGHT 300:START 301:-`, shot 400
   (`bug-pause/shot-400.png`). The boat scrapes the right bank at about tick 272 and
   is paused at `invuln` = 56. My earlier session showed it hidden from 301 to 713
   (`pause/strip-292-310.png`). Fix: draw the boat whenever `paused`.

2. **Minor (fairness): A pressed during the 6-tick hit freeze is dropped.**
   `update_play` returns during `freeze` before `update_boat` reads `pressed(BTN_A)`.
   Darting away the instant you hit a rock does nothing, with no sound.
   Repro: `0:- 60:A 62:- 297:LEFT+A 298:LEFT 330:-`. The rock hits at tick 295 and no
   dart sound follows. With the press at 302 (`302:LEFT+A 303:LEFT`) the dart fires.
   Fix: latch A during the freeze and apply it on the first live tick.

3. **Minor (looks): the zone banner is replaced by "PAST YOUR BEST!" when your best is
   just past a milestone.** With best = 401 m, "STONE NARROWS 400 m" shows for about
   20 ticks before "PAST YOUR BEST!" overwrites it. You never see the new zone's name.
   The best banner also starts at `banner_t = 150`, so it pops in without the slide
   the section banners have.
   Repro: write a save file whose slot 0 is 401, then run with `--save` and the
   expert script (`out/playtest/paper-boat/path30k.txt`), strip 5008:5040:4
   (`banner/strip-5008-5040.png`; replaced at tick 5032). Fix: queue the second
   banner, or show it on its own line.

4. **Minor (clarity): the BEST line passes under the boat one metre before the
   fanfare.** The dashed line meets the boat at exactly `best` metres. The fanfare
   needs `dist_m > best`, which is 16 px and several ticks later
   (`banner/strip-5008-5040.png`: line below the boat at 5020–5028, fanfare at 5032).
   If you die right after the line passes you, it says no NEW BEST. That happened to
   me: with best 41, the idle run died on the line at 41 m, and the panel at 940 shows
   no NEW BEST (`tie/strip-600-740.png`).
   Repro: run `0:- 60:A 62:-` twice with the same `--save` file. Fix: draw the line
   at `best + 1` m.

5. **Nit (notes): the notes' "dart left" script drives the boat into the left bank.**
   `0:- 30:A 31:- 120:LEFT+A 122:LEFT 130:-` scrapes the bank at tick 130 (sound 30,
   -100 light). The notes' idle script ends at tick 1083, not the 1090 they say; the
   68 m is right. The pause, return-to-title and wind scripts all match.

## Unclear, unfair, dull or ugly (with ticks)

- **The banner hides incoming hazards.** Zone names sit at y = 20–38, right where new
  rocks enter, for 170 frames, and they always appear just as difficulty rises. Rocks
  draw under the text: careful run 4930–5070 ("400 m" over a rock at 5050–5060), and
  the 20k run at 16,700 ("WINDY REACH 800 m" over a rock). MILL STREAM over a rock in
  `s2` at 214–222. A dark backing strip, or a banner lower down, would fix it.
- **Full-screen grey flash on every scrape.** Every rock, log, whirlpool and bank hit
  turns colour 0 to about (158,154,156) for 3 frames (`flash/`, `edge/`; events at
  64, 124, 188… while hugging the bank). It works as feedback for rocks, but it is a
  lot for a 100-light bank scrape. In a gentle game I would flash only the boat or the
  HUD for bank scrapes.
- **The dart cooldown and "A does nothing while sheltering" are invisible.** A presses
  in the 26-tick cooldown, or with B held, are silent (`dart/`: presses at 110, 120,
  140, 150 ignored). When a gust and a whirlpool overlap, the player presses A and
  nothing happens. A dull click, or a dimmed A icon, would explain it.
- **Late-game gusts are one-shot kills.** From the source: an unsheltered gust drains
  `7 + section/2` light per frame for `sec_glen` frames. That is 392 of 1,000 in MILL
  STREAM, 810 in WINDY REACH and 1,000 in NIGHT RIVER. The warning is fair (90 frames
  of streaks, a leaning flame and a whoosh), but the "B" bubble only shows on the
  first gust of a run.
- **Title "PETALS" is the best petal count of any run**, not the petals of the best
  run. The game-over panel never says when you set a new petal record.
- **Sound effects take music channels.** Channel 3 is free, but `play()` falls back to
  2, 1 and 0 when it is busy. Petal chains, the heartbeat and hits often land on ch2
  and ch1 (`sfxlog.mjs`: ticks 1069, 1101, 1150, 4160, 4289, 7924), punching holes in
  the harp and bass lines.
- The bridge passes over the boat for about 6 frames (`bridge/` 4990–5000). Hazards
  are kept clear of it, as the notes promise, so it is only a look issue.

## The brief's bar

| item | met? | evidence |
|---|---|---|
| Title: drawn name, how-to-play line, best from save, PRESS A (START too) | yes | pixel-block logo, controls line, BEST/PETALS loaded; START starts too (pause test) |
| Clear goal, rising challenge, feedback for everything | yes | 8 zones, speed 1.0→2.9 px/frame, sound and particles on every event; the goal is implied, not written |
| Ending: result, saves best, back to title | yes | panel with distance/petals/best/NEW BEST; `--save` round trip gives `[754,93,…]`, reloaded on the title; A or 15 s returns |
| Art: own sprites, palette discipline, contrast, animation | yes | own palette (`base_pal`), boat/petals/flame always readable even as the night dims; no tile map, which the notes justify |
| Sound: ≥4 effects, looping music ≥4 patterns | yes | 19 effects (24–42), a waltz of 8 order rows × 3 channels, 22.4 s; `lantern sound`: no warnings |
| Feel: fix motion, easing, shake, particles, palette flash/fade, freeze, transitions | yes | all present; the flash is overused (above) |
| Fairness: same-frame response, kind hitboxes, teach without text | mostly | the hitbox is a ~11×6 ellipse against 16 px sprites; the B/A bubbles teach; the 30 s opening teaches; but bug 2 drops A for 6 ticks |
| 60 fps within budget | yes | profile over 20,000 and 30,000 ticks: average 7.9–8.5%, peak 21.4% (tick 0), no lag |
| No faults | yes | none in over 100,000 ticks across styles |
| Deterministic, `srand` at title | yes | A at tick 60, 61 and 300 gives three different rivers; repeat runs are identical |
| `verify` | yes | "meets the library bar"; the poster (2762) is the boat under the first bridge and looks great |

## Ranked improvements

1. **Give petals a second purpose.** For example, a score multiplier for unbroken
   petal chains (the rising chime chain already exists), or a lantern every N petals
   that gives one free hit. Right now distance is the only goal, and the petal count
   only keeps you alive.
2. **Keep the zone banner off the hazards.** Give it a backing strip or put it lower,
   or shorten it to about 100 frames.
3. **Fix the paused invisible boat and the dropped A during the freeze** (bugs 1 and 2;
   both are one-liners).
4. **Show when dart is unavailable**, during the cooldown or while sheltering.
5. **Tone the full-screen flash down for bank scrapes**, and keep it for rocks, logs
   and whirlpools.
6. **Queue "PAST YOUR BEST!" instead of overwriting the zone name, and draw the BEST
   line at best + 1** (bugs 3 and 4).
7. **Shorten the empty first stretch.** Bring the first petal trail and rock pair a
   little earlier, or let a run start at the last bridge you reached (only after you
   have reached it once).
8. **Play sound effects on channel 3 only**, or give the music a quieter second song
   while you play, so chains and hits do not chop the waltz.

## Scores (1–5)

- Clarity 4: the screen explains itself in about 10 s; the goal line is missing and
  the dart cooldown is invisible.
- Feel 4: momentum steering, dart, shelter trade-off, freeze, shake and particles are
  all good; docked for the overused flash and the dropped input.
- Fairness 4: a guaranteed safe path, kind hitboxes and telegraphed wind; the banner
  hides hazards and late gusts are lethal.
- Looks 5: the most atmospheric cart I have tested. The night dims with the flame,
  and the bridges, moon and islands look great.
- Sound 4: a full set of fitting effects (rising petal chain, heartbeat, fanfare) and
  a gentle waltz; only one song, and effects interrupt it.
- Depth 4: eight distinct stretches, islands, wind and whirlpools working together,
  and a speed curve, but the scoring is one-dimensional.
