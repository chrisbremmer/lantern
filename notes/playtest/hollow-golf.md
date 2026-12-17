# Playtest: Hollow Golf

Tester: a playtest agent seeing the game for the first time. Cart as of commit `e9464ce`.
Screenshots, filmstrips and scripts are in `out/playtest/hollow-golf/` (scratch; not committed).
Every script below runs with
`node src/cli/lantern.js run games/hollow-golf.lantern --keys "..."` unless it says otherwise.
"Start" in a script means `0:- 60:A 62:-` (title, then hole 1).

**Verdict: ship it, after two small fixes (pausing mid-swing fires the shot, and a whiffed tap
costs a stroke).** It is a tidy, finished mini golf game. The ball physics are good: banks off
45-degree stone, bumpers, a sliding gate, a turning bar, sand, slopes, water and a cup that
lips out fast balls. The presentation is clean, nothing faulted and nothing lagged. Its
weaknesses are design ones. Three of the nine holes give you an ace with the default aim and
the right power. Sand is close to a dead stop. The aim guide ignores bumpers and the bar.

## How I played

| Session | Style | Length | What happened |
|---|---|---|---|
| Hand play, round 1 (`round1.keys`) | newcomer, then careful | 8,100 ticks, all 9 holes | 22 strokes (-4): 1, 2, 4, 3, 4, 1, 2, 3, 2. Two aces (holes 1 and 6), eagle on 9, bogeys on 3 (sand) and 5 (slope). |
| Bad round (`bad-round.keys`) | button tapping | 4,600 ticks | 3-tick taps on every hole: picked up after 8 shots each time, 81 (+55). Best round 22 kept. |
| Random fuzz ×3 (`fuzz.mjs <seed> 20000 random`) | random aim, random power, random START | 20,000 ticks each | about one round per run, 11-12 holes sunk, no fault, no lag, the ball never left the course, longest roll 173 ticks |
| Reckless ×2 | full power every shot | 20,000 ticks each | no fault, no escapes, longest roll 145 ticks |
| Mash ×2 | random buttons every tick | 20,000 ticks each | ends up on the title (QUIT ROUND from the pause menu) or still on hole 1; no fault |
| Hold everything ×3 | all 7 buttons held | 20,000 ticks | holding on the title does nothing (needs a press). Held in play, START pauses and it stays paused. |
| Idle | nothing pressed | 20,000 ticks in play, 20,000 on the title | the "A" hint bubble blinks over the ball; title animation loops; fine |
| Awkward moments | START mid-charge, while rolling, on the tick the ball drops, on banners and cards; sink on the 8th stroke | short runs | one bug (pausing mid-charge, below); everything else behaves |

That is about 2¼ minutes of my own hand play and well over five minutes of each other style.
Reading the screen gave me the aim and power. I read the `aim`, `power` and `ball_x/y` globals
only to repeat a putt exactly, because each look costs one run. I read the maker's notes and
the source after all of the above.

## What playing it was like

**The first ten seconds.** The title is good (`title/strip-0-300.png`). "HOLLOW" is cold
white block lettering and "GOLF" is warm orange, with a crescent moon. "AIM < >   HOLD A TO
PUTT" says everything a newcomer needs, and "PRESS A" works, as does START. Under the text a
little putting green runs a loop: a ball rolls into a cup and a spark goes up. It shows the
goal without a word. With a fresh save the line under the controls says "NINE HOLES . PAR 26".
After a round it says "BEST ROUND 22 -4" (`restart/shot-120.png`).

**Hole 1** has a hole card that slides in and out ("HOLE 1 / FIRST LIGHT / PAR 2",
`h1/strip-60-180.png`). The aim already points at the cup. My first putt, held for 30 ticks,
was a hole in one (`n1/strip-196-420.png`). The ball drops with a white flash, the lantern on
the flag lights with a ring, sparks fly, and a "HOLE IN ONE!" banner falls from the top. Then
comes a scorecard with this hole's name, the card so far, "AFTER 1 OF 9: -1" and
"A: HOLE 2" (`n2/shot-600.png`). It is rewarding at once.

**Controls.** LEFT/RIGHT turn the aim. A tap is a fine 0.7°, and holding waits 10 ticks and
then speeds up to about 3° a tick. That is very good: fast sweeps and fine taps from one
button. While you hold A the power bar at the top right fills in 46 ticks. It turns orange
near full and then comes back down. The dotted guide lengthens and changes colour as it
charges, and it shows one bounce off a wall, which really helps for banks
(`h2s3/strip-1036-1200.png`, t=1036). B cancels a charge. That works but is told nowhere on
screen.

**Holes 2-9.** The Elbow banks off a 45° corner. Double Back is a U-turn round a long wall,
with two sand boxes guarding the cup. Toadstools is a field of bumpers. Hillside is a
downhill band you have to cross with exactly the right pace. Moon Pond is a one-tile
bridge. Night Gate has a gate that slides open for about one second in every 3.3. Whirligig
has a turning bar that sends the ball anywhere. Hollow Heart is an island cup in a little
bowl, behind a sliding gate and two bumpers that block every straight line from the tee.
The ideas do escalate, and the last hole needs a real plan: I went under both bumpers,
along the bottom wall, off the corner and up through the gate (`h9s1`, `end1`). Hitting the
spinning bar at a random moment (hole 8) sent my ball into five different places in ten
tries. That is fun once and luck after that.

**The end.** "UNDER PAR!" (or "ROUND DONE") over the full card, total, "NEW BEST ROUND!",
rounds played and aces (`end1/strip-7600-8100.png`, `notes/bad/shot-4600.png`). PRESS A goes
back to the title, which shows the best. The best round, per-hole bests, rounds and aces
survive a restart (`--save`, checked with `run1.sav`: `[22,1,2,4,3,4,1,2,3,2,1,2,...]`). A
worse round later leaves the best at 22.

**Wanting one more go:** yes, to beat 22. But a round is short (about 2 minutes), the holes
never change, and once you know the right power, holes 1, 6 and 7 are free aces. The maker's
own round is 16 (-10) with five aces.

## Bugs

All of these I reproduced. Severity: **minor** means wrong but rarely hurts. **Cosmetic**
means it looks wrong.

1. **Minor: pausing mid-charge fires the shot on resume.** Hold A, press START, let go of A
   (as anyone does when a menu opens), then resume: the putt goes off at once with the power
   frozen at the pause. You meant to stop, and you lose a stroke you did not choose to take.
   `update_charge()` sees A released and calls `shoot()` (cart line ~521). Fix: cancel the
   charge (back to `PH_AIM`) when pausing during `PH_CHARGE`, or ignore the release until A
   is pressed again.
   Script: `0:- 60:A 62:- 200:A 220:A+START 222:A 240:- 300:START 302:-`. Watch
   `strokes,power,paused` every 4 ticks: paused at 222 with power 0.418, strokes 0 until 300,
   and then strokes 1 at 304 with the ball rolling. Resuming with A (`... 280:A 282:-`)
   does the same.

2. **Minor (fairness): a whiffed tap of A costs a full stroke and moves the ball half a pixel.**
   `SPEED_MIN` is 0.15 and rolling drag takes 0.021 a tick, so a 1-3 tick press barely moves
   the ball. Mashing, or a twitchy thumb, can burn the whole 8-shot allowance.
   Script: `0:- 60:A 62:- 200:A 201:- 300:A 301:- 400:A 401:-`. Result: `strokes` 3, `ball_x`
   52 → 53.27. In `taps/strip-200-2000.png` the "PICKED UP / SCORE 9" banner comes at
   t=560 with the ball still on the tee. Fix: treat a release under about 0.08 power as a
   cancel (no stroke), or make the shortest putt roll at least a ball's width.

3. **Cosmetic: the HUD total lags a hole during the result banner.** After the ace on hole 1
   the HUD still reads "TOTAL E" (t=324-430 in `n1/strip-196-420-2.png`). During the
   eagle on hole 9 it reads "-2" while the card says -4 (`end1`, t=7720-7840). It is right
   again on the next hole. Fold the current hole into the HUD total once the ball drops.

4. **Cosmetic: the scorecard screen shows slivers of the course between and below its two
   panels.** Green and brick strips show at y≈66-72 and y≈98-102 (`n2/shot-600.png`, all
   of `h3/strip-1240-1560.png` t=1280-1380). They read as leftovers rather than a
   backdrop. Either dim the course fully or draw the panels over a solid band.

5. **Cosmetic: on Toadstools the flag is half hidden behind a bumper.** The cup sits between
   two bumpers and the lantern flag overlaps the upper one (`poster/shot-1440.png`, which is
   the library poster too). Move the flag to the cup's left on this hole, or nudge the
   bumpers.

No faults in about 250,000 ticks of fuzzed, idle and held-button play. No lag. The ball never left
the course, there were no stuck balls, and no out-of-range values showed up on the card.
Sinking on the 8th stroke counts as 8, not a pick-up (`last8-sink.keys`). Pausing on the tick
the ball drops is handled. Pausing on the result banner and the cards is ignored, as it
should be. QUIT ROUND returns to the title without counting a round.

## Unclear, unfair, dull or ugly

- **The aim guide ignores bumpers, the turning bar and the ball's radius** (unclear/unfair).
  It is traced from the ball's centre and only checks walls (`draw_aim`, `solid_point`). On
  hole 9 the guide ran clean past the first bumper. The ball, 2.5 px wide, clipped it and
  came back to the tee (`h9s1/strip-7270-7400.png`: guide at t=7270-7275, bumper lit at
  t=7290). Stop the guide at a bumper, gate or bar, the same way it stops at a wall.
- **The guide's length grows with power but has nothing to do with distance** (unclear). At
  full charge it is 88 px long. The ball then rolls about 240 px (`h3s1`, t=1655: the guide
  ends mid-lane and the ball goes round the U). A newcomer reads it as "the ball goes this
  far". Either keep it a fixed length and let the colour show power, or scale it to the real
  roll on flat grass.
- **Sand is nearly a dead stop** (unfair). `SAND_DRAG` 0.90 a tick: a 0.37-power putt moved
  the ball 4 px out of the trap on hole 3, and it took 0.77 to get out
  (`h3s3/strip-2160-2400.png`, t=2172-2340). On Double Back the sand sits on the line from
  where the bank shot naturally ends to the cup (`h3s1`, t=1880), so a good first shot is
  punished as hard as a bad one. Try 0.95 drag, or move the second sand box off that line.
- **Hillside's pace window is tiny** (unfair for a hole 5). From the lower left after one
  miss, 28 ticks of charge rolled back to the bottom, 30 stopped on the green and 32 rolled
  past the cup, off the top wall and back down (`h5s1/strip-3630-3860.png`,
  `h5s2/strip-3930-4150.png`). Two ticks is 0.044 of the meter. The flat top is only 3 tiles
  deep. One more tile of flat green above the slope would make it fair without making it
  easy.
- **Slope chevrons read as waves** (unclear). The "v" chevrons are dark on dark green, small,
  and toggle between two frames, so they look like a wavy band rather than "downhill this
  way" (`h5zoom/shot-3570.png`). Use a lighter colour and let them march downhill.
- **Water has no message** (unclear). The splash rings are nice (`water/strip-4985-5250.png`,
  t=5005-5045), but the ball silently reappears and SHOTS goes up by two. A small "+1" or
  "SPLASH" over the ball would explain it.
- **Three holes play themselves** (dull). On holes 1, 6 and 7 the default aim points straight
  at the cup, with nothing in the way except Night Gate's timing. Moon Pond is "par 3" but a
  straight 36-tick putt down the bridge drops every time (`h6s1/strip-4960-5200.png`).
  Start the aim somewhere neutral (straight up, or the last hole's aim), or put the tee off
  the bridge's line.
- **Whirligig is mostly luck.** Ten release times 10 ticks apart gave eight different
  landing spots and two aces. That is fine for one hole, but the bar's period is not
  readable from the screen. A faint arc showing where the bar sweeps would help.
- **B (cancel) and the 8-shot pick-up are never explained.** The pick-up banner does say
  "(MAX 8 SHOTS)", but only when it happens. SHOTS turns red at 7, which is a good warning.
- **Per-hole bests are saved but never shown.** Slots 1-9 hold them. A "BEST" row on the
  scorecard would give a reason to replay single holes.
- Small: the HUD is flush with the top edge (y=0) with no margin, and fireflies drift over
  the title text ("+PAR" at t=60 on the title). Both are harmless.

## Performance and sound

- `lantern profile` over my whole round (8,200 ticks): average 4.6% of the cycle budget,
  peak 30.3% on tick 0 only, **no lagged ticks**. `draw_course` (`tiles()`) is half of
  each frame. There is plenty of headroom.
- `lantern verify`: meets the bar. 3,600 demo ticks, 100% frames, two identical runs.
- Sound (from `lantern sound` and the source): 18 effects tied to events: putt, soft and hard
  wall, cup, bumper, splash, aim tick, sand, lip-out, good, par, bad, ace, menu, full meter,
  start, gate, back. Envelopes are short and fit their events: the putt is a 6-tick triangle
  blip, the splash a 48-tick falling noise, the ace a 50-tick rising arpeggio. Play music
  (song 0) is 8 patterns, 17 s, a D-minor melody over a triangle bass and light noise
  percussion. The title has its own 4-pattern song (song 1). The tool warns of two
  major-seventh clashes (song 0 rows 5 and 6), which are brief passing notes.

## The bar (docs/games/brief.md)

| Item | Met? | Notes |
|---|---|---|
| Title: name drawn with care | yes | big two-tone block lettering, moon, animated mini green |
| Title: one-line how to play | yes | "AIM < >   HOLD A TO PUTT" (B cancel not mentioned) |
| Title: best from save | yes | "BEST ROUND 22 -4" after a round; "NINE HOLES . PAR 26" before any |
| Title: PRESS A, START works | yes | both start the round |
| Clear goal | yes | cup, flag lantern, par on the hole card |
| Rising challenge | mostly | new idea every hole. Difficulty is uneven: 5 is hard, 6 and 7 are free aces |
| Feedback for everything | mostly | sparks, flashes, banners, sounds for every contact. Water penalty and whiffs are silent. |
| Ending: result, save best, back to title | yes | final card, NEW BEST ROUND, rounds, aces; A to title |
| Art: own sprites and tile map, deliberate palette | yes | stone, grass checker, sand, water, toadstools, lantern flag; purple/green/amber palette |
| Things that matter contrast | mostly | ball, cup and flag are clear; slope chevrons are dim |
| Animate what moves | yes | gate, bar, bumper flash, lantern ring, water, fireflies |
| Sound: ≥4 effects, ≥4-pattern loop | yes | 18 effects; 8-pattern play song, 4-pattern title song |
| Feel: fix motion, easing, shake, particles, flashes, freeze, transitions | yes | sub-stepped fix physics, eased banners and gates, flash on sink, sparks, fades between screens |
| Fairness: responds on the frame | yes | aim and charge respond on the press tick |
| Fairness: kind hitboxes | partly | the ball is honest (2.5 px), but the guide traces a point, which makes bumpers feel unkind |
| Fairness: first 30 s teach without text | yes | hole 1 is a straight putt with the aim set; the idle "A" bubble shows what to press |
| 60 fps within budget | yes | 4.6% average, no lag |
| No faults | yes | none in about 250,000 fuzzed, idle and held-button ticks |
| Deterministic, `srand` from title time | yes | two runs identical; `srand(frame())` on start, `rnd()` only for sparks, shake and fireflies |
| Original | yes | nothing recognisable from an existing game |

## The maker's notes and scripts

All the scripts in `games/notes/hollow-golf.md` work as described (`out/playtest/hollow-golf/notes/`):
the title, the hole 1 ace (phase 5 at 255, banner at 300, card at 390), the pause menu
(RESUME/QUIT ROUND moving at 110/130, resumed at 150), the pick-up (`hole_score` 9), the demo
(hole 8 at 3,700), the splash on Moon Pond (phase 4 at 2240, back at the tee with `strokes`
2 at 2280) and the winning round (16, save slot 0 = 16, title shows "BEST ROUND 16 -10").
The globals table is accurate. Hole 9 leaves the hole 7 gate's values in `gate_x[0]` and
`gate_y[0]`, but gates are keyed by `gate_hole`, so this is harmless.

## Changes that would most improve it, ranked

1. Cancel the charge when pausing (bug 1). It is a one-line fix.
2. Do not charge a stroke for a whiff under about 0.08 power (bug 2).
3. Make the aim guide stop at bumpers, gates and the bar, and trace the ball's edge rather
   than its centre. Make its length either fixed or honest about distance.
4. Start each hole's aim somewhere other than straight at the cup, or move the tees on holes
   6 and 7, so the first putt needs a decision.
5. Soften sand (about 0.95 drag), and move Double Back's second sand box off the natural
   return line.
6. Give Hillside one more tile of flat green above the slope, and make the chevrons lighter
   and moving downhill.
7. Show "+1" on a splash and add "B: CANCEL" somewhere (title or pause menu).
8. Show per-hole bests on the scorecard; update the HUD total when the ball drops.
9. Tidy the scorecard backdrop and the flag behind the bumper on hole 4.

## Scores (1-5)

| | Score | Why |
|---|---|---|
| Clarity | 4 | a newcomer knows what to do in seconds. The guide's length, slope direction, water penalty and B are unclear. |
| Feel | 4 | the accelerating aim, ping-pong meter, eased banners and the sink flash all feel good. A whiff that barely moves the ball feels bad. |
| Fairness | 3 | the pause/charge bug, stroke-costing whiffs, a guide that ignores bumpers, near-dead sand, Hillside's 2-tick window |
| Looks | 4 | coherent moonlit palette, readable courses, a fine title; dim chevrons and the scorecard slivers let it down |
| Sound | 4 | 18 fitting effects and two songs. I could not hear them, so I judged from the data. |
| Depth | 3 | nine varied holes and real bank-shot skill, but a 2-minute round, three free aces and no variation between rounds |
