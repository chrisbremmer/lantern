# Paper Boat — notes

## The design in a paragraph

A paper boat carries a tea-light down a night river that never ends. The river scrolls
down the screen and the boat drifts up it; you steer left and right. The **light**
(0–1000, the meter in the HUD, and the size of the glow around the boat, and how bright
the whole night is) is your only life. The wax burns down slowly; rocks, drifting logs
and the spinning eye of a whirlpool each splash 250 off it, scraping a bank 100. Pink
petals float in trails that follow the one safe line through the river; each gives 60
back, and **ten caught in a row** (none let slip past) fold into a **lotus lamp** that
floats at the boat's stern and takes the next rock, log or whirlpool blow instead of the
flame (two at most). Every so often the wind rises (streaks across the water, the flame leans, a
whoosh) and then a gust blows: it pushes the boat sideways, and unless you hold **B** to
fold the paper sail over the candle, it eats your light fast. The sail costs you
steering and dims your glow. **A** darts: with a direction, a hard sideways stroke;
without one, a surge forward — the way out of a whirlpool's pull. Every 200 m you pass
under a stone bridge hung with lanterns into a new stretch of river (eight of them,
each with its own mix: the narrows are tight and rocky, the whirling pools wide, the
windy reach gusty, the long dark darker), and the current keeps getting faster. When
the light goes out the run is over; best distance and most petals are saved.

## Controls

- LEFT / RIGHT: steer (sub-pixel, with momentum)
- A: dart (sideways with a direction held, forward without one); also starts a run
- B (hold): fold the sail over the flame — safe from wind, slower to steer
- START: pause; also starts a run from the title

## Screens and flow

title (the river flows behind the logo; the boat steers itself; "keep the tea-light
burning", the controls, BEST and MOST PETALS) → A → play (the logo floats away, the HUD
slides in, "MILL STREAM" along the bottom) → light reaches 0 → dying (smoke, the
night fades, 150 frames) → game over panel (result, best, "NEW BEST!") → A, or 15 s →
title (the candle relights).

## The first thirty seconds, and other teaching

- The first stretch (MILL STREAM) is wide and slow, with no whirlpools, logs or islands.
  Rocks sit just off the safe line and petal trails run along it, so following the
  pink shows the way without a word. Trails come every 2–3 s here (later every 5–9 s),
  and a rock comes into view every 1.5 s from 2 s in.
- The HUD has two lotus slots beside the meter. The next one fills, dark pink, petal by
  petal; a petal let slip past sinks dark, a low two-note sigh plays and the slot
  blinks empty. The tenth petal in a row folds a lotus (a ring of sparks, a bell, a
  bright slot, a little lamp at the stern): a player who follows the pink has the
  first at about 10 s. When a rock then hits, the lotus bursts into petals with a
  softer bell and a lighter shake, and the meter does not move: that is the lesson.
- The first gust comes about 17 s in, with a 1.5 s warning: wind streaks, the flame
  leaning, a whoosh, and a yellow "B" bubble beside the boat until you hold B. The
  bubble shows for the first three gusts, and on any later gust that is blowing while
  the sail is open. One gust takes at most 500 light, so it never kills from full.
- A pressed when the dart is not ready (the 26-tick cooldown, or the sail folded) gives
  a dull puff and a wisp of spray instead of nothing.
- The first time a whirlpool's pull catches you, an "A" bubble shows until you dart.
- From the second run on, a dashed yellow BEST line crosses the river just past where
  your record ended (best + 1 m), so you can see it coming; it meets the boat on the
  tick that the run beats the record, and rings a fanfare. "PAST YOUR BEST!" follows
  along the bottom (after the zone name, if one is showing).
- Zone names slide in along the bottom of the screen, below the boat, so they never
  hide what is coming.
- Feedback: rocks, logs and whirlpools freeze the frame for 6 ticks, shake, flash and
  splash (a bank scrape only shakes and splashes; A pressed in the freeze still darts
  on the first live tick); the boat
  blinks while it cannot be hurt; the HUD meter keeps a pink ghost of what was just
  lost; a petal swells the glow; the whole night darkens as the light falls, and a
  heartbeat plays when it is low.

## How the river works

- The river is rows of 2 px in a 128-row ring (`bl`, `br` bank edges, `il`, `ir`
  island edges, `pth` the safe path), generated 24 rows ahead of the top of the
  screen by `gen_one()`. Row `ri` is drawn at screen y `126 - 2*ri + cam_px`.
- Centre `g_c` and half-width `g_w` walk toward random targets at ≤0.5 px a row,
  inside each section's narrowest/widest half-width (`sec_minh`, `sec_maxh`).
- The safe path `g_p` walks inside the water (≥11 px from any shore) at ≤0.75 px a
  row. Rocks are only placed ≥19 px from it (two thirds of them just 19–36 px off it,
  so the river reads as a slalom), whirlpools ≥40 px; petal trails sit on it. So the
  river is always passable by a boat that keeps to the path. Logs (from 600 m) drift
  across and ignore the path: they are the hazard you must actually read.
- Islands are announced 50 rows early so the path moves to one side first, and
  grow and shrink with a sin² profile; the river widens around them so each channel
  stays ≥32 px wide.
- Bridges sit on world row `mile_px` (every 200 m); the 20 rows on either side are kept
  free of hazards (`near_mile()`) so nothing hides under one.
- Everything that floats lives in pools in screen coordinates and moves down by the
  whole pixels scrolled each frame (`scroll()`).

## Sections (every 200 m; the last one repeats, and its rocks keep getting closer)

| # | name | rocks every (rows) | half-width | whirlpools | gusts every | islands | logs |
|---|------|------|------|------|------|------|------|
| 0 | MILL STREAM    | 38 | 40–64 | – | 1300 f | – | – |
| 1 | WILLOW BEND    | 34 | 36–74 | 240 rows | 1000 f | yes | – |
| 2 | STONE NARROWS  | 21 | 25–46 | – | 1000 f | – | – |
| 3 | WHIRLING POOLS | 30 | 38–86 | 80 rows | 900 f | yes | 170 rows |
| 4 | WINDY REACH    | 26 | 32–74 | 200 rows | 420 f | yes | 130 rows |
| 5 | THE LONG DARK  | 22 | 28–62 | 140 rows | 700 f | yes | 120 rows |
| 6 | MOON WATER     | 20 | 40–90 | 100 rows | 640 f | many | 100 rows |
| 7 | NIGHT RIVER    | 17→12 | 26–72 | 90 rows | 520 f | yes | 80 rows |

Speed is `1.0 + 0.0016 × metres` px a frame, up to 2.9 (at about 1190 m). The burn is
`(30 + 10 × section) / 100` light a frame (18 a second at first, 60 at the end). A gust
blowing on an open sail drains `7 + section / 2` a frame, at most `GUST_MAX` (500) per
gust. Petal trails (3–5 petals, 9 rows apart) start every 90–150 rows in MILL STREAM
and every 140–270 rows after it.

## Important globals

| Global | Meaning |
|--------|---------|
| `state`, `state_t` | 0 title, 1 play, 2 dying, 3 game over; frames in this state |
| `paused` | START in play |
| `light` | 0–1000, the life |
| `dist_m`, `petals` | this run's distance (m) and petals |
| `best`, `best_petals` | saved in slots 0 and 1 (`new_best`, `new_petals` on the panel) |
| `lotus`, `lot_x[]`, `lot_y[]` | lotus lamps afloat (0–2) and where they float |
| `streak`, `streak_lost` | petals in a row toward the next lotus; frames the HUD blinks after a miss |
| `section`, `mile` | current section 0–7, 200 m milestones passed |
| `bx`, `by`, `vx`, `vy` | boat centre (screen, fix) and velocity; `by` rests at 100 |
| `shelter`, `shelter_t` | B held; sail animation 0–6 |
| `dart_cd`, `dart_t`, `invuln` | dart cooldown, frames of over-speed, frames of blinking after a hit |
| `gust_state`, `gust_t`, `gust_dir`, `gust_count`, `gust_drain` | 0 calm, 1 warning, 2 blowing; frames left; −1/1; gusts this run; light this gust took |
| `cam_px`, `speed`, `start_px` | pixels scrolled since power-on, px a frame, `cam_px` at the run's start |
| `gen_row`, `g_c`, `g_w`, `g_p` | next river row to generate, its centre, half-width, safe path x |
| `bl[]`, `br[]`, `il[]`, `ir[]`, `pth[]` | the river ring (index `row & 127`) |
| `rocks[]`, `whirls[]`, `logs[]`, `petal_pool[]`, `reeds[]`, `decos[]` | pools (screen coordinates) |
| `bridge_on`, `bridge_y`, `mile_px` | the bridge on screen, its y, world row of the next one |
| `bright`, `fade`, `flash` | palette: night brightness (follows `light`), screen fade, hit flash |
| `banner_t`, `banner_kind`, `best_queued` | the bottom banner (0 zone, 1 past your best); the second waiting for the first |
| `a_latch` | A pressed during a hit freeze, applied on the first live tick |
| `sfx_pri`, `sfx_left` | the effect on channel 3: its priority and ticks left |

## Set pieces

- Stone bridges hung with paper lanterns every 200 m (with stone lanterns on both
  banks), each followed by the new stretch's name.
- Islands that split the river (a petal trail shows which side is safe).
- The moon's reflection, which stays put on the screen while the river flows under
  it, on the title and from MOON WATER (1200 m) on.
- The lotus lamps: pink paper lotuses with a tiny light each, bobbing at the stern and
  swinging after the boat as it steers.

## Why there is no tile map

The river is generated as it scrolls and never repeats, so it is drawn from the row
ring with `fill` (two-pixel rows: dark bank, bank, grass lip, shadow line) plus sprite
scenery from a pool. A tile map would only hold a fixed river.

## Palette

The cart sets its own 16 colours with `palette()` every frame (`base_pal`): 0 deep water
(the background, and transparent in sprites), 1 ink (outlines, HUD strip), 2–3 lighter
water (glow, ripples), 4 foam / paper shade, 5 paper, 6 candle, 7 flame, 8–9 petal,
10–12 banks (dark, mid, grass), 13–14 stone, 15 mist (text). Petals and lotuses use 8–9
(with 5–7 for their light); a missed petal is drawn with 8 and 5 remapped to 9. The night dims with the
light, red and green faster than blue; 5–8 and 15 (paper, candle, flame, petals, text)
dim much less, so the boat, the petals and the words always read.

## Sound

Song 0: a slow waltz in D major on channels 0–2 (lead, triangle bass, triangle harp
arpeggios), 8 order rows of 24 rows at speed 7, 22 s a loop; channel 3 is left free.
Effects (patterns 24–46): dart splash, four rising petal chimes for a chain, rock
thump, bank scrape, wind rising, gust, whirlpool spin, light out, milestone bell,
start, sail fold, pause, reeds, relight, low-light heartbeat, past-your-best fanfare,
dart-not-ready puff, lotus folds, lotus takes the blow, petal slipped past.

Effects go through `sfx(pattern, priority, ticks)`: channel 3, unless a more important
effect is still playing there, in which case channel 2 (the harp). The wind warning and
the gust always play on channel 2. So the lead and bass (channels 0 and 1) are never
cut; in a 9,000-tick bot run, 209 effects started on channel 3, 33 on channel 2 and
none on 0 or 1.

## Input scripts

All from power-on (the run is deterministic). `lantern run games/paper-boat.lantern
--keys "<script>" --ticks N --shot …` (or `--input FILE` with the block below in a file).
The ticks were checked against the cart after the playtest changes.

```input
# title screen (logo, "keep the tea-light burning", controls, BEST, MOST PETALS, PRESS A)
0:-
# shot at 100

# start a run and do nothing: rocks hit at 318, 506, 706 and 860, petals slip past
# (the sigh at 478, 755, 1151), the light goes out at tick 1168 (73 m), dying until
# 1318, the game-over panel until 2219, then back to the title
0:- 30:A 31:-

# the same, but return to the title with A at tick 1400 (the relight chime)
0:- 30:A 31:- 1400:A 1401:-

# pause and resume (PAUSED from tick 200 to 260; shot 230)
0:- 30:A 31:- 200:START 201:- 260:START 261:-

# dart left (a tap: no bank scrape), dart right, then a forward surge; darts at 120,
# 160 and 200
0:- 30:A 31:- 120:LEFT+A 121:- 160:RIGHT+A 161:- 200:A 201:-

# A when the dart is not ready: a dart at 100, the dull puff at 110 (cooldown) and at
# 205 (sail folded)
0:- 30:A 31:- 100:A 101:- 110:A 111:- 200:B 205:B+A 206:B 220:-

# a lotus takes a blow: the demo's first 640 ticks fold the first lotus at 609; then
# hands off: the lotus bursts on a rock at 811 (light unchanged), the next rock at 984
# hits the flame
0:- 45:A 46:- 82:RIGHT 92:- 125:RIGHT 135:- 158:RIGHT 168:- 176:LEFT 187:- 254:LEFT 267:- 401:LEFT 409:- 436:LEFT 445:- 501:RIGHT 512:- 519:LEFT 535:- 568:RIGHT 579:- 590:LEFT 600:- 610:RIGHT 623:- 640:-

# A during the hit freeze is kept: a rock hits at 318, A at 320 (in the freeze), the
# dart fires at 325, the first live tick
0:- 30:A 31:- 320:A 321:-

# pause on a frame of the hit blink: the boat stays visible (paused at 302, shot 400)
0:- 30:START 32:- 200:RIGHT 302:START 303:-
```

Wind: with `--demo`, the first gust's warning starts at tick 1045 (the flame leans,
streaks, the "B" bubble), the bot folds the sail at 1125, it blows from 1135 to 1191;
the second gust warns at 2706 and blows from 2796, under the first bridge. A filmstrip:
`--demo --strip 1040:1220:30`.

Best line and NEW BEST: run `0:- 30:A 31:-` twice with the same `--save FILE` (start
from no file). The first run ends at 73 m with NEW BEST; the second dies at 73 m with
the dashed line still just ahead of the boat, and no NEW BEST (a tie).

The cart's `demo:` line is a run recorded by a bot (`out/games/paper-boat/bot.mjs`,
scratch, not committed; `node out/games/paper-boat/bot.mjs 3700 1 1`): it steers
toward the safe path `pth[]` a little ahead with some hysteresis, goes for petals near
the path, darts away from a rock close ahead, holds B in gusts and darts out of
whirlpools. It folds its first lotus at 609 and its second at 1085, and passes under
the first bridge (WILLOW BEND) at tick 2824. The poster (tick 2782) is the boat with
both lotuses just below that bridge and its lanterns, the "B" bubble up for the gust.

Longer bot runs (30,000 ticks, five title waits, deaths in metres): the path bot dies
at 982–1587 m (about 1,170 on average; on the playtested cart, before lotuses, 649–1284,
about 910). The same bot drifting off the path every 900 ticks dies at 645, 252 and
602 m; never folding the sail, at 487, 669 and 487 m. Doing nothing ends the run at
73 m.

## Cost

About 9% of the budget on average, 21.4% at the peak (tick 0, the logo capture in
`init`); in play 7–11%, no lag (`lantern profile --demo --ticks 3700`). The halo
(dithered disc) and the bank rows are the biggest draw costs; the two lotus lamps'
small halos add about 0.5%.

## Changes after playtest

The playtest (`notes/playtest/paper-boat.md`) found no faults and four minor bugs plus
a notes slip. Each bug was reproduced with the playtester's script on the playtested
cart, then fixed and checked with the same script on a build with only the fixes
(the river was still the same). The later changes to the first stretch give a different
river, so the scripts below are the current cart's equivalents, checked again:

1. **A dropped during the 6-tick hit freeze** (bug 2, fairness): fixed. A pressed in
   the freeze is latched and darts on the first live tick. Playtested cart,
   `0:- 60:A 62:- 297:LEFT+A 298:LEFT 330:-`: no dart after the hit at 295; with the
   fix, the dart at 302. Current cart: `0:- 30:A 31:- 320:A 321:-`, rock at 318, dart
   at 325.
2. **The BEST line passed under the boat a metre before the fanfare** (bug 4): fixed.
   The line is drawn at best + 1 m, so it meets the boat on the tick that NEW BEST
   becomes true. Playtested cart, best 41 (`0:- 60:A 62:-` twice with one save file):
   the second run dies at 41 m with the line under the boat (tick 714); with the fix,
   the line is still ahead. Current cart: `0:- 30:A 31:-` twice, 73 m both times, the
   line just ahead of the boat at 1167 and no NEW BEST.
3. **"PAST YOUR BEST!" overwrote the zone name** (bug 3): fixed. It waits for the zone
   banner to finish, and slides in like the others; the fanfare still rings as the
   line is crossed. Playtested cart, best 401 and the playtester's expert script:
   "STONE NARROWS 400 m" from 5010, overwritten at 5030; with the fix, the best banner
   from 5179. Current cart: a save with slot 0 = 401 and the demo bot run for 6,000
   ticks (`node out/games/paper-boat/bot.mjs 6000 1 1`): zone banner at 4995, fanfare
   at 5015, "PAST YOUR BEST!" at 5144.
4. **Pausing during the hit blink could hide the boat** (bug 1): fixed. The blink is
   skipped while paused. Playtested cart, `0:- 30:START 32:- 200:RIGHT 300:START
   301:-`, shot 400: only the halo; with the fix, the boat. Current cart: the pause
   script in the block above (paused at `invuln` 57, a hidden frame before the fix).
5. **The notes' dart script scraped the bank** (bug 5): fixed; the script above taps
   LEFT and does not scrape, and every script here was rerun on the current cart.

Ranked improvements, in the order done:

- **Petals have a second purpose** (#1): ten in a row fold a lotus lamp that takes a
  blow; two at most; letting one slip past breaks the streak. Tuned with bots: at six
  petals and three lotuses the path bot never died in 12,000 ticks, so it is ten and
  two, worth about +28% distance to a bot that never misses and less to a person.
- **The first stretch is busier** (#7, first half): MILL STREAM rocks every 38–57 rows
  (was 44–66), the first rock sooner, petal trails every 2–3 s there (was every 5–9 s).
- **The zone banner is off the hazards** (#2): it runs along the bottom, below the
  boat, for 150 frames (was 170, at y 20–38).
- **Dart unavailable is shown** (#4): a dull puff and spray.
- **Late gusts are no longer one-shot kills** (from the playtest's notes): one gust
  takes at most 500 light, and the "B" bubble shows for the first three gusts and on
  any gust blowing on an open sail.
- **No full-screen flash for bank scrapes** (#5): rocks, logs and whirlpools still
  flash. Hugging the left bank for 600 ticks: 8 flashes before, 0 after.
- **Effects stay off the melody and bass** (#8): see Sound.
- The title states the goal ("keep the tea-light burning"); its petal record is now
  "MOST PETALS", and the game-over panel blinks NEW beside a petal record.

Left as they are:

- **Starting a run at the last bridge reached** (#7, second half): not done. It would
  need a choice on the title and would make distances from different starts hard to
  compare; the busier opening, the early lotus and the first gust at 17 s fill the
  first minute instead. The wind, whirlpools and logs are still 1–2 minutes in.
- **The bridge passes over the boat for a few frames**: only a look issue; hazards are
  kept clear of bridges.
