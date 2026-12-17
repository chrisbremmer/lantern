# Playtest: Lamplighter (`games/lamplighter.lantern`)

Playtester's report. I did not make the game. I played it before reading the maker's notes or
the source. Tick numbers are `lantern run` ticks ("after N ticks"). I ran every script quoted
here and saw the result described. Scratch files (bots, scripts, strips) are in
`out/playtest/lamplighter/`, which git ignores, so this report repeats each script that a
finding depends on.

**Verdict: needs work. The fixes are small.** Lamplighter is one of the stronger carts. The
title is handsome. The core loop of sneaking, lighting lamps and hiding is clear and readable,
and there is a lot of feedback: suspicion "?", alert "!", noise rings, eyes in a doorway, heart
bubbles, freeze-frame and shake on a spot, fades. No run faulted or lagged. One real bug stops
me saying "ship". A chasing guard can get wedged on a lamp post (or any solid see-through
tile) and then stands next to you shouting "!" forever. You become uncatchable. The chase
music, the shake and the freeze frames repeat until the clock runs out. A careful bot ran into
this on its first visit to the Old Quarter, so normal play reaches it. The rest is polish, and
one design point: the clock is too generous to create the "before night falls" tension the
pitch promises.

## How I played

- **Newcomer (by eye, filmstrips only).** I pressed A on the title, read the intro card, walked
  to the lamp beside the start, pressed A, opened the map with START, walked up the west street
  and lit the top-left lamp. Then I wandered into a patrol on the top street and was caught
  (`s1.txt`, `s2.txt`: caught at about 820, respawned at 900).
- **Getting good.** I wrote a bot (`out/playtest/lamplighter/bot.mjs`) that plays with real
  inputs. It reads where it is, where the dark lamps are and where the guards face, the same
  things a player reads off the screen and the pause map. Three styles:
  - **cautious**: walks and routes around vision cones.
  - **runner**: the same routing, but always holds B.
  - **reckless**: walks straight at lamps and ignores guards.
- **Breaking it.**
  - Idled for 20,000 ticks.
  - Mashed buttons for two runs of 20,000 ticks: random sets of all seven buttons, and one run
    without START.
  - Held every button at once from tick 10, and held all of them except START in play.
  - Paused at awkward moments: during lighting, during the catch, on the intro card, and
    START+A on the title.
  - Pushed into the district walls and corners.
  - Lit the last lamp as the clock ran out.
  - Got caught mid-lighting.
  - Checked that the best score survives a restart with `--save`.
- **Total game time.** Well over five minutes across sessions. The cautious win alone is 9,600
  ticks (2:40), plus a 16,000-tick session for each style, and 20,000 ticks each for the idle
  run and both mash runs.
- **Profile.** `lantern profile` over the whole 9,800-tick winning run.

## What playing it was like

**The first ten seconds work.**

- The title (tick 60) has a big two-tone pixel logo, a crescent moon, a row of houses, and a
  little lamplighter who walks the street lighting lamps.
- It also shows the line "LIGHT EVERY LAMP. STAY UNSEEN.", the best score with districts
  reached ("BEST 11200 LIT 4/4" after a win), and a blinking PRESS A.
- After A, a card slides in (ticks 140-290): "DISTRICT 1 OF 4 / MARKET ROW", a row of lamp
  icons, and "A LIGHT  B RUN  START MAP".
- The first lamp stands two steps from the start. Walk to it and an "A" prompt pops up over
  it. Press A and you get a short pole animation, a warm flash, a pool of light and "+100".
- I knew what to do without being told.
- What a newcomer does *not* learn from the first thirty seconds:
  - doorways hide you;
  - lit lamps calm passing guards;
  - B makes noise.
  You discover these by accident, or (for B) by reading the card.

**The middle is pleasant sneaking.**

- Guards carry a dotted lantern cone. If you stand in it, a "?" grows over the guard, he stops
  and turns, and he walks over to look.
- If he gets a clear look: "!", the cone turns red, the chase music starts, a short
  freeze-frame and shake play, and he runs at you.
- Getting caught plays a full-screen red flash, "CAUGHT BY THE WATCH!", a fade, and a respawn
  at the district start. You keep the lamps you have lit.
- Hiding in a doorway shows only your eyes in the dark arch (tick 860 of `hide.txt`). The
  guard walks straight past. This is the best moment in the game.
- Running shows white noise rings, and a nearby guard investigates them (`b_runner.txt`,
  ticks 280-376).
- Off-screen lamps get a yellow edge arrow, and the HUD keeps the count.
- The dusk-to-night palette shift is good: early frames are warm and pinkish, then the town
  turns blue and windows light up (`idle.txt` strip, ticks 300-5700).

**It is not hard, and it does not get much harder.**

- The cautious bot cleared all four districts:
  - Market Row in 15 s of 90,
  - Canal Ward in 31 s of 120,
  - Old Quarter in 26 s of 140,
  - Castle Hill in 77 s of 160.
- It was caught once, in Castle Hill. It won with 11,200 points and two spare lives.
- A human will be slower, but on three of the four districts the clock never really threatens.
  So most players will never see the deep-night palette, which is the game's best visual idea.
- Districts grow (7, 10, 12, 12 lamps; 2, 5, 5, 7 guards). The new things are a canal with
  bridges (Canal Ward) and hedged courtyards (Castle Hill), but they play much alike.
- The patrols are fixed and `rnd()` only steers search glances and fireworks. Every run of a
  district plays out the same way, frame for frame, if you move the same way.

**Running is a trap, and that is fine.** The runner bot (always B) was caught twice in Market
Row and lost its last life early in Canal Ward, on every retry. The noise rings warn you clearly,
so this is fair. The reckless bot never got past Market Row (caught three times). Care is
rewarded.

## Bugs

### 1. A chasing guard wedges on a lamp post and cannot catch you, so the "!" alarm loops forever

**Severity: important.** Reached in normal careful play.

**What I saw** (`shot-6000.png`, and any tick from 4400 to 9000):

- In the Old Quarter the player lights the lamp beside the start and steps to its lower-left.
- Guard 3 spots him and chases (st 3, "!" bubble, red cone, chase music).
- The guard stops at (51.7, 206.6), 23 px from the player, on the far side of the lamp post.
- He never moves again. Every few hundred ticks he flips between chase (3) and search (4) and
  re-spots the player.
- Each re-spot fires `start_chase`: an 8-tick freeze, a shake and `SFX_SPOT`. The screen
  stutters and the clock keeps pausing. It ran at about 0.83x for the 4,600 ticks I watched.
- The player, standing in plain view, is never caught. It is a free safe spot next to an
  alarmed guard.

**Cause** (confirmed in the source afterwards):

- In chase, `guard_go` steers in a straight line to the player.
- `move_box` only slips round a corner when one axis of motion is zero. Moving diagonally into
  the lamp post (on the left) and the house wall (below), both axes are blocked.
- After `stuck > 30` the guard searches for 150 ticks, standing still.
- `can_see` only tests `OPAQUE`, and the lamp post is `SOLID` but not `OPAQUE`. So he sees the
  player again through the post, and the cycle restarts.
- The same applies to every solid see-through tile: lamp posts, the fountain (22, 23, 38, 39),
  hedges (20), crates (21) and canal water (17, 18 are `SOLID|WATER`). Standing across the canal
  or behind a hedge from a guard should give the same loop. I reached the lamp-post case by
  playing; the others I infer from the flags.

**Reproduce** (cautious-bot run to the Old Quarter, then no input from 4350):

```
node src/cli/lantern.js run games/lamplighter.lantern --input bug-stuck-guard.txt --ticks 9000 \
  --watch 'chasing,px,py,guards[3].x,guards[3].y,guards[3].st' --watch-every 500 --shot 6000
```

`bug-stuck-guard.txt`:

```
0:- 120:A 122:- 160:A 161:RIGHT 165:A 166:- 184:LEFT+UP 189:UP 314:- 316:A 317:- 335:RIGHT+DOWN 340:RIGHT 341:RIGHT+DOWN 345:DOWN 365:RIGHT+DOWN 370:RIGHT 469:A 470:- 488:RIGHT 534:RIGHT+UP 538:UP 539:RIGHT+UP 544:RIGHT 546:RIGHT+UP 550:UP 561:- 563:A 564:- 582:LEFT+DOWN 587:LEFT 614:LEFT+DOWN 618:DOWN 637:LEFT+UP 641:LEFT 653:LEFT+DOWN 657:DOWN 671:LEFT 677:LEFT+DOWN 681:DOWN 690:LEFT+UP 693:LEFT 697:LEFT+DOWN 701:DOWN 711:LEFT+UP 716:LEFT 727:LEFT+DOWN 732:DOWN 734:RIGHT+DOWN 736:RIGHT 783:RIGHT+DOWN 788:DOWN 825:A 826:- 844:UP 862:RIGHT+UP 866:RIGHT 931:RIGHT+UP 936:UP 973:- 975:A 976:- 994:RIGHT+DOWN 999:RIGHT 1036:RIGHT+UP 1041:UP 1042:RIGHT+UP 1046:RIGHT 1065:A 1066:- 1120:A 1122:- 1160:A 1162:- 1200:A 1201:- 1202:RIGHT 1207:RIGHT+UP 1211:UP 1239:- 1240:A 1241:- 1259:DOWN 1286:RIGHT+DOWN 1290:RIGHT 1306:LEFT 1320:LEFT+UP 1324:UP 1406:RIGHT+UP 1410:RIGHT 1428:A 1429:- 1447:RIGHT 1448:RIGHT+UP 1452:UP 1455:RIGHT+UP 1459:RIGHT 1489:RIGHT+UP 1493:UP 1523:LEFT+UP 1527:LEFT 1537:- 1539:A 1540:- 1558:LEFT 1559:LEFT+UP 1563:UP 1566:LEFT+UP 1570:LEFT 1609:LEFT+UP 1613:UP 1650:A 1651:- 1669:DOWN 1695:RIGHT+DOWN 1700:RIGHT 1764:RIGHT+DOWN 1768:DOWN 1806:LEFT+DOWN 1811:LEFT 1813:RIGHT 1815:RIGHT+UP 1820:UP 1839:RIGHT+UP 1843:RIGHT 1872:RIGHT+UP 1877:UP 1879:RIGHT+UP 1884:RIGHT 1965:- 1967:A 1968:- 1986:LEFT 2101:LEFT+DOWN 2106:DOWN 2178:RIGHT+DOWN 2182:RIGHT 2192:RIGHT+DOWN 2197:DOWN 2199:RIGHT+DOWN 2204:RIGHT 2233:RIGHT+DOWN 2238:DOWN 2240:RIGHT+DOWN 2245:RIGHT 2282:RIGHT+DOWN 2287:DOWN 2305:A 2306:- 2324:RIGHT+UP 2328:RIGHT 2361:DOWN 2362:- 2440:A 2442:- 2480:A 2482:- 2520:A 2522:- 2533:RIGHT 2716:RIGHT+DOWN 2718:RIGHT+UP 2719:RIGHT 2725:RIGHT+DOWN 2730:DOWN 2731:RIGHT+DOWN 2735:RIGHT 2862:RIGHT+UP 2867:UP 2903:RIGHT+UP 2908:RIGHT 2918:- 2920:A 2921:- 2939:RIGHT 2940:RIGHT+UP 2944:UP 2956:RIGHT+UP 2960:RIGHT 2963:RIGHT+UP 2967:UP 3031:A 3032:- 3050:DOWN 3059:LEFT+DOWN 3063:LEFT 3080:RIGHT 3095:RIGHT+UP 3099:UP 3128:LEFT+UP 3133:LEFT 3155:UP 3157:RIGHT+DOWN 3158:RIGHT 3206:RIGHT+UP 3210:UP 3247:LEFT+UP 3251:LEFT 3262:LEFT+UP 3266:UP 3269:LEFT+UP 3273:LEFT 3284:- 3286:A 3287:- 3690:RIGHT 3717:RIGHT+DOWN 3721:DOWN 3734:- 3740:DOWN 3764:LEFT+DOWN 3768:LEFT 3788:LEFT+DOWN 3793:DOWN 3831:LEFT+DOWN 3835:LEFT 3909:LEFT+DOWN 3913:DOWN 3915:A 3916:- 3960:A 3962:- 4000:A 4002:- 4040:A 4042:- 4080:A 4081:- 4103:RIGHT 4110:- 4125:LEFT 4128:LEFT+UP 4133:UP 4141:RIGHT+DOWN 4144:RIGHT 4155:RIGHT+UP 4159:- 4160:A 4161:- 4179:LEFT+DOWN 4183:LEFT 4184:LEFT+UP 4188:- 4350:-
```

**Watch output.** Player at (28.7, 216.9) and guard 3 at (51.7, 206.6) from 4500 to 9000. st
alternates 3/4 (3 at 4500-6500, 4 at 6750, 3 at 7000, 4 at 7500, …). `chasing` is 1 most of
the time. `lives` stays 3.

**Fix ideas:**

- Let the chase fall back to the breadcrumb/route walker, or try the two single-axis moves,
  when a diagonal step is blocked.
- Or end the chase (search, then return) after N stuck searches, and do not let a guard
  re-spot the player at once from a position where he is stuck.
- In any case, do not re-trigger the freeze and shake on a re-spot of the same target within
  a few seconds.

### 2. Pressing A on the district-clear panel loads the next district behind the panel during the fade-out

**Severity: minor, cosmetic.** Lasts about 10 frames on every district change.

- At the tally ("THE DISTRICT IS LIT"), pressing A calls `load_district(dist + 1)` before
  `go(ST_INTRO)`.
- For the roughly 10 ticks of fade-out, the panel's LAMPS line is recomputed from the *new*
  district's `lamp_n`: Market Row's "700" becomes "1000".
- The HUD jumps to "0/10 2:00", and the world behind the panel switches to Canal Ward.

Filmstrip `out/playtest/lamplighter/clear/strip-1196-1240.png`: tick 1200 shows "7/7 1:15 …
LAMPS 700"; tick 1202 shows "0/10 2:00 … LAMPS 1000", with the next district's guard visible
behind the panel.

**Reproduce** with the maker's own Win script (in the notes): `--input <win script>
--text 1061,1066`.

- At 1061: `@(24,2) 7`, `@(76,2) 1:15`, `@(134,46) 700`.
- At 1066: `@(24,2) 10`, `@(76,2) 2:00`, `@(128,46) 1000`.

**Fix:** call `load_district` inside `go_now(ST_INTRO)` instead (keep the target district in a
variable).

### 3. The notes say crates block sight. They do not.

**Severity: nit (documentation and design).** The notes say "vision cones that walls, roofs and
crates block". Crate tile 21 has flags `1` (SOLID only). Cones are drawn through crates and
guards see through them, so a player who hides behind a crate (a reasonable reading of the art)
gets spotted. Either make crates `OPAQUE` or fix the notes.

No faults, no lag and no lockups in any other run:

- 20,000-tick idle, both 20,000-tick mash runs, hold-all;
- pausing during lighting (lighting freezes at 11 and resumes), during the catch (START is
  ignored in state 3), on the intro card (START skips it);
- START+A on the same tick at the title;
- pushing into every wall and corner (`edges.txt`);
- the timer hitting 0:00 mid-lighting (game over, "NIGHT HAS FALLEN", 6/7 lamps);
- getting caught mid-lighting (the lamp stays dark).

## Unclear, unfair, dull or ugly

- **Unclear: doorways and lamp-calming are never taught.** The intro card lists A, B and
  START. Hiding, the game's best mechanic, is never hinted. The first district's start has a
  door right next to it: a guard on the bottom street passing a doorway early on would teach it
  without text.
- **Unclear: unlit lamps on the pause map blink between colour 5 and colour 3.** Colour 3 is
  also used for the hedges, fountains and courtyard walls drawn on the map. In the "off" phase
  of the blink the lamps you still need are indistinguishable from scenery (`--dump 7030` of
  `map4.txt`: unlit lamps and courtyard outlines are both `3`). Lit lamps (colour 6, the
  brightest yellow) are the loudest thing on the map, so it emphasises what is done rather than
  what is left. Blink unlit lamps between 5 and a colour nothing else on the map uses.
- **Unfair (mild): the catch flash is a full-screen saturated red** (`b_runner.txt`, tick 376:
  the whole screen, HUD included, goes solid red). It is short, but it is harsh, and for
  photosensitive players a red full-screen flash is the wrong choice. A red vignette or a tint
  at about 50% would read as well.
- **Dull: the clock rarely matters, so the dusk-to-night shift is mostly unseen.** See the
  bot's times above. Even at half the bot's speed, a player finishes Market Row before 1:00 is
  gone, and the palette is still at dusk. Shorter clocks (60/80/95/110 s), or making night
  fall faster as more guards are alerted, would put the best visual idea on screen and give
  the timer teeth.
- **Dull: every run is identical.** The guards' routes, timings and starting phases are fixed.
  Once a route is learned it works every time. A small random phase offset per guard at
  district start (seeded from the title frames, as the brief suggests) would keep replays
  fresh without changing the levels.
- **Dull: districts look alike.**
  - They share the same houses, cobbles and roofs.
  - The canal in Canal Ward is a dark teal band with a plank bridge (tick 1600 of
    `b_cautious.txt`, the strip in `tour/`). It barely reads as water: no ripple, no
    highlight, nearly the same value as the street at night.
  - Castle Hill's hedged courtyards are the only strong landmark.
- **Ugly (minor): light pools are blocky tile rectangles that paint over roofs and facades**
  (tick 7900 of `b_cautious.txt`: an orange stepped patch over the edge of a green roof, top
  centre). Clip pools to ground tiles.
- **Ugly (minor): unlit lamp posts at night are dim blue on dark blue** (`idle.txt`, tick 5500).
  They are hard to spot exactly when the clock is low. A faint glint on dark lamps, or a
  brighter cap, would help.
- **Sound gap:** the music stops for about 2.5 s on every intro card. The WAV measured RMS 0
  from tick 150 to 280 of `pause1.txt` (the card) and from 1040 to 1070 (the respawn fade). A
  short sting would fill it.

## The brief's bar

| Item | Met? | Evidence |
| --- | --- | --- |
| Title: logo drawn with care, one-line how-to, best/progress from save, PRESS A (START works) | **Yes** | Tick 60; "BEST 11200 LIT 4/4" after a win and after a restart with `--save` (slot 0 = 11200, slot 1 = 4); START at 100 starts the game |
| Clear goal, rising challenge, feedback for everything | **Mostly** | Goal clear; 7→12 lamps and 2→7 guards. Difficulty rises gently; the clock is slack (see above) |
| Ending: game over and win, result shown, best saved, back to title | **Yes** | "THE WATCH HAS YOU" (notes death script, 4708), "NIGHT HAS FALLEN" (idle, about 5700), "THE TOWN IS LIT" with fireworks, spare-life bonus and "BEST NEW!" (9700); A returns to the title |
| Art: own sprites, tile map, deliberate palette, contrast, animation | **Yes, with nits** | Readable player, guards, eyes and bubbles; walk animations; the night palette. Districts look alike; the canal is weak |
| Sound: at least 4 effects, looping music of at least 4 patterns | **Yes** | 15 effects (patterns 16-30); sneak theme 4 patterns (8.5 s loop), chase theme 4 patterns (5.3 s), title variant. `lantern sound`: no warnings. Loops are short for 90-160 s districts |
| Feel: fix motion, easing, shake, particles, flashes and fades, freeze frames, transitions | **Yes** | All present: freeze 8 and shake 6 on a spot, freeze 14 / shake 16 / red flash on a catch, sparks, fade between every screen |
| Fairness: same-frame controls, kind hitboxes, first 30 s teach without text | **Partly** | Movement responds on the press tick (`--keys "0:- 120:A 122:- 400:RIGHT"`: `px` is 20.0 after 400 ticks and 20.9 after 401). Catch box is 6×5 px. Hiding and calming are not taught. Bug 1 breaks the chase rules |
| 60 fps within budget | **Yes** | Profile over the 9,800-tick win: average 12.8%, peak 22.9% (tick 4840), no lag, 100% frames |
| No faults | **Yes** | None in any run (more than 150,000 ticks in total) |
| Deterministic, `srand(frame())` on A | **Yes** | `verify`: two identical runs; `srand(frame())` at line 568 (only cosmetic and search randomness depends on it) |
| `verify` | **Passes** | "meets the library bar"; poster (tick 550) is a good gameplay frame |

## The maker's notes and scripts

I read `games/notes/lamplighter.md` and the source only after playing. Every script in the
notes works as described:

- **First district.** Hidden at 185, running with noise ring at 232, paused with the map at
  320.
- **Death.** Caught at 631, Market Row cleared at 1127, caught at 1907, game over by the watch
  at 4708 with best 6350. A at 4900 returns to the title.
- **Night falls.** Clock out at about 5480.
- **Win.** Clears at 979, 2659 and 4385, caught at 6880, town lit at 8941 with 11300.

The globals table matched what I had worked out by watching. The one inaccuracy is the crate
claim (bug 3). The source review confirmed the cause of bug 1 and bug 2. It also explains why
the clock runs slow during chases: freeze frames skip the timer (`update()` returns early while
`freeze > 0`). That is fine in general, but bug 1 makes it permanent.

What I could not reach by playing, and checked in the source:

- The win screen's score includes 1000 per spare life.
- The unseen bonus (500) is lost on any chase, not only on capture (`spotted = true` in
  `start_chase`).
- Being caught zeroes `lighting`, so a half-lit lamp is lost (consistent with what I saw).

## Scores (1-5)

- **Clarity 4.** Title line, intro card with controls, an A prompt over lamps, edge arrows and
  a pause map. Hiding and calming are untaught, and unlit lamps on the map blink into the
  scenery colour.
- **Feel 4.** Snappy movement, good alert escalation, and juice on every event. The red catch
  flash is too much, and bug 1 makes the shake and freeze stutter.
- **Fairness 3.** The suspicion meter and kind catch box are fair, and noise is signposted. But
  bug 1 creates alarmed-but-harmless guards and free safe spots.
- **Looks 4.** A lovely title and a lovely dusk-to-night shift, with readable actors. The
  districts are samey, the canal is weak, and light pools are blocky.
- **Sound 4.** 15 fitting effects, sneak/chase/title themes, and the music follows the chase.
  The loops are short, and the intro card is silent.
- **Depth 3.** Hide, noise and calm make a real stealth toolkit across four districts. A slack
  clock and identical runs cap replay value.

## Changes that would most improve it (most valuable first)

1. **Fix the wedged chase (bug 1).**
   - When a chase step is blocked on both axes, route round the obstacle: single-axis moves,
     or the breadcrumb walker.
   - Give up after a few stuck searches, and do not re-fire freeze, shake and `SFX_SPOT` on an
     immediate re-spot.
   - Test with the player across the canal and behind the fountain and hedges, too.
2. **Tighten the clocks** (or make alerts eat time) so that night actually falls during play.
   This is the pitch's central tension and the game's best visual.
3. **Teach hiding early.** Put a guard's route past a doorway near the Market Row start, or
   flash the doorway with the A-style prompt the first time a guard approaches.
4. **Make the pause map show what is left.** Unlit lamps should be the brightest blinking
   colour, unique on the map.
5. **Load the next district after the fade (bug 2).**
6. **Soften the catch flash** to a red tint or vignette instead of solid red.
7. **Give each district a stronger identity.**
   - Water that reads as water: highlight lines, a slow shimmer.
   - A different house palette or roof style per quarter.
   - Lamp posts that catch a glint at night.
8. **Add a little variety between runs.** Seed each guard's starting waypoint and phase.
9. **Make crates block sight or update the notes (bug 3), and clip light pools to the ground.**
10. **Add a short sting on the intro card,** and longer music loops or a second sneak theme for
    the later districts.
