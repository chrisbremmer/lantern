# Paper Boat — notes

## The design in a paragraph

A paper boat carries a tea-light down a night river that never ends. The river scrolls
down the screen and the boat drifts up it; you steer left and right. The **light**
(0–1000, the meter in the HUD, and the size of the glow around the boat, and how bright
the whole night is) is your only life. The wax burns down slowly; rocks, drifting logs
and the spinning eye of a whirlpool each splash 250 off it, scraping a bank 100. Pink
petals float in trails that follow the one safe line through the river; each gives 60
back. Every so often the wind rises (streaks across the water, the flame leans, a
whoosh) and then a gust blows: it pushes the boat sideways, and unless you hold **B** to
fold the paper sail over the candle, it eats your light fast. The sail costs you
steering and dims your glow. **A** darts: with a direction, a hard sideways stroke;
without one, a surge forward — the way out of a whirlpool's pull. Every 200 m you pass
under a stone bridge hung with lanterns into a new stretch of river (eight of them,
each with its own mix: the narrows are tight and rocky, the whirling pools wide, the
windy reach gusty, the long dark darker), and the current keeps getting faster. When
the light goes out the run is over; best distance and best petals are saved.

## Controls

- LEFT / RIGHT: steer (sub-pixel, with momentum)
- A: dart (sideways with a direction held, forward without one); also starts a run
- B (hold): fold the sail over the flame — safe from wind, slower to steer
- START: pause; also starts a run from the title

## Screens and flow

title (the river flows behind the logo; the boat steers itself) → A → play (the logo
floats away, the HUD slides in, "MILL STREAM") → light reaches 0 → dying (smoke, the
night fades, 150 frames) → game over panel (result, best, "NEW BEST!") → A, or 15 s →
title (the candle relights).

## The first thirty seconds, and other teaching

- The first stretch (MILL STREAM) is wide and slow, with no whirlpools, logs or islands.
  Rocks sit just off the safe line and petal trails run along it, so following the
  pink shows the way without a word.
- The first gust comes about 17 s in, with a 1.5 s warning: wind streaks, the flame
  leaning, a whoosh, and a yellow "B" bubble beside the boat until you hold B.
- The first time a whirlpool's pull catches you, an "A" bubble shows until you dart.
- From the second run on, a dashed yellow BEST line crosses the river where your
  record ended, so you can see it coming; passing it rings a fanfare.
- Feedback: hits freeze the frame for 6 ticks, shake, flash and splash; the boat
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
| 0 | MILL STREAM    | 44 | 40–64 | – | 1300 f | – | – |
| 1 | WILLOW BEND    | 34 | 36–74 | 240 rows | 1000 f | yes | – |
| 2 | STONE NARROWS  | 21 | 25–46 | – | 1000 f | – | – |
| 3 | WHIRLING POOLS | 30 | 38–86 | 80 rows | 900 f | yes | 170 rows |
| 4 | WINDY REACH    | 26 | 32–74 | 200 rows | 420 f | yes | 130 rows |
| 5 | THE LONG DARK  | 22 | 28–62 | 140 rows | 700 f | yes | 120 rows |
| 6 | MOON WATER     | 20 | 40–90 | 100 rows | 640 f | many | 100 rows |
| 7 | NIGHT RIVER    | 17→12 | 26–72 | 90 rows | 520 f | yes | 80 rows |

Speed is `1.0 + 0.0016 × metres` px a frame, up to 2.9 (at about 1190 m). The burn is
`(30 + 10 × section) / 100` light a frame (18 a second at first, 60 at the end).

## Important globals

| Global | Meaning |
|--------|---------|
| `state`, `state_t` | 0 title, 1 play, 2 dying, 3 game over; frames in this state |
| `paused` | START in play |
| `light` | 0–1000, the life |
| `dist_m`, `petals` | this run's distance (m) and petals |
| `best`, `best_petals` | saved in slots 0 and 1 |
| `section`, `mile` | current section 0–7, 200 m milestones passed |
| `bx`, `by`, `vx`, `vy` | boat centre (screen, fix) and velocity; `by` rests at 100 |
| `shelter`, `shelter_t` | B held; sail animation 0–6 |
| `dart_cd`, `dart_t`, `invuln` | dart cooldown, frames of over-speed, frames of blinking after a hit |
| `gust_state`, `gust_t`, `gust_dir`, `gust_count` | 0 calm, 1 warning, 2 blowing; frames left; −1/1; gusts this run |
| `cam_px`, `speed`, `start_px` | pixels scrolled since power-on, px a frame, `cam_px` at the run's start |
| `gen_row`, `g_c`, `g_w`, `g_p` | next river row to generate, its centre, half-width, safe path x |
| `bl[]`, `br[]`, `il[]`, `ir[]`, `pth[]` | the river ring (index `row & 127`) |
| `rocks[]`, `whirls[]`, `logs[]`, `petal_pool[]`, `reeds[]`, `decos[]` | pools (screen coordinates) |
| `bridge_on`, `bridge_y`, `mile_px` | the bridge on screen, its y, world row of the next one |
| `bright`, `fade`, `flash` | palette: night brightness (follows `light`), screen fade, hit flash |

## Set pieces

- Stone bridges hung with paper lanterns every 200 m (with stone lanterns on both
  banks), each followed by the new stretch's name.
- Islands that split the river (a petal trail shows which side is safe).
- The moon's reflection, which stays put on the screen while the river flows under
  it, on the title and from MOON WATER (1200 m) on.

## Why there is no tile map

The river is generated as it scrolls and never repeats, so it is drawn from the row
ring with `fill` (two-pixel rows: dark bank, bank, grass lip, shadow line) plus sprite
scenery from a pool. A tile map would only hold a fixed river.

## Palette

The cart sets its own 16 colours with `palette()` every frame (`base_pal`): 0 deep water
(the background, and transparent in sprites), 1 ink (outlines, HUD strip), 2–3 lighter
water (glow, ripples), 4 foam / paper shade, 5 paper, 6 candle, 7 flame, 8–9 petal,
10–12 banks (dark, mid, grass), 13–14 stone, 15 mist (text). The night dims with the
light, red and green faster than blue; 5–8 and 15 (paper, candle, flame, petals, text)
dim much less, so the boat, the petals and the words always read.

## Sound

Song 0: a slow waltz in D major on channels 0–2 (lead, triangle bass, triangle harp
arpeggios), 8 order rows of 24 rows at speed 7, 22 s a loop; channel 3 is left free.
Effects (patterns 24–42): dart splash, four rising petal chimes for a chain, rock
thump, bank scrape, wind rising, gust, whirlpool spin, light out, milestone bell,
start, sail fold, pause, reeds, relight, low-light heartbeat, past-your-best fanfare.

## Input scripts

All from power-on (the run is deterministic). `lantern run games/paper-boat.lantern
--keys "<script>" --ticks N --shot …`.

```input
# title screen (logo, how to play, best, PRESS A blinking)
0:-
# shot at 60

# start a run and do nothing: the boat drifts into rocks, the light goes out at tick
# 1090 (68 m), dying until 1240, the game-over panel until 2140, then back to the title
0:- 30:A 31:-

# the same, but return to the title with A at tick 1400
0:- 30:A 31:- 1400:A 1401:-

# pause and resume (PAUSED at tick 230)
0:- 30:A 31:- 200:START 201:- 260:START 261:-

# dart left, then a forward surge
0:- 30:A 31:- 120:LEFT+A 122:LEFT 130:- 200:A 201:-

```

Wind: with `--demo`, the first gust's warning starts at tick ~1050 (the flame leans,
streaks, the "B" bubble), it blows from ~1140 to ~1195 and the bot holds B through it
(the sail folded, glowing); the second gust blows at ~2745–2800, under the first
bridge. A filmstrip: `--demo --strip 1040:1220:15`.

The cart's `demo:` line is a run recorded by a bot (`out/games/paper-boat/bot.mjs`,
scratch, not committed): it steers toward the safe path `pth[]` a little ahead with
some hysteresis, goes for petals near the path, darts away from a rock close ahead,
holds B in gusts and darts out of whirlpools. It passes under the first bridge
(WILLOW BEND) at tick ~2800. The poster (tick 2762) is the boat with its sail folded
in that gust, just below the bridge. Longer bot runs: this bot reaches about
1300 m; a bot that swerves off the path every ten seconds dies at 60–270 m; doing
nothing at all ends the run at 68 m.

## Cost

About 8% of the budget on average, 21% at the peak (tick 0, the logo capture in
`init`); in play 6–10%. The halo (dithered disc) and the bank rows are the biggest
draw costs.
