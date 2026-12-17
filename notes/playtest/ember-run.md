# Playtest: Ember Run (`games/ember-run.lantern`)

Playtester's report. I played blind first, using the title screen, the library header and
the tools. I read `games/notes/ember-run.md` and the source only after the playing was
done (section 7). Every script below is an input script for
`node src/cli/lantern.js run games/ember-run.lantern --keys "…"`. Tick numbers are
"after N ticks", the same as `--shot N`. Scratch output from the sessions is in
`out/playtest/ember-run/`, which git ignores, so any picture named here can be made
again from its script.

**Verdict: ship.** This is a small, polished, finished platformer. It clears every item of
the bar. In over 60,000 ticks of play and abuse I found no faults, no lag and no
softlocks. Its weak spot is depth: three short caverns, and a clean run takes about 45
seconds of play. The bugs I found are minor feel and clarity problems, not breakage.

## 1. What playing it was like

**First ten seconds (newcomer).** The title (shot 120) has a large two-colour pixel logo,
"RUN, JUMP, KEEP THE EMBER LIT", BEST and PRESS A. Pressing A gives a "CAVERN 1 / THE
MOUTH" banner. Under it a small keeper stands beside a lit brazier, with a warm glow
around him and a meter at top left that starts draining at once. I knew at once to go
right, and that the meter was a clock. A is the only plausible jump button. Within ten
seconds I had jumped the first step and picked up a floating cinder. The cinder visibly
added to the meter and gave +10, so I learned without text that cinders are fuel.

**Learning it.** The first pool killed me: I walked into it while holding RIGHT (ticks
266-356, script `c1` below up to 290). The death reads very well. There is a white
flash, steam, the light fades out, and you respawn at the brazier with one of the three
orange diamonds gone. Next, a bat hovering over a two-tile pool hit me (red full-screen
flash, knockback, flicker; ticks 664-712) and the knockback dropped me in the pool. A
fair trap, and a lesson learned. Then comes a chimney at the end of cavern 1. Carved
up-arrows on the wall and a zig-zag of cinders show the way. My first wall-jump attempt
(jump, then LEFT+A, then RIGHT+A) worked, and it felt good. Cavern 1 took me about four
tries; a clean run is 14 s.

**Cavern 2** adds crumbling blocks over a long pool (easy to hop), thin ledges to climb
onto a high block, a swooping bat over a well, and a second chimney. Then it fizzles: the
last third is a drop and a flat run to the arch (ticks 1790-1870 of the route script).
**Cavern 3** is the real test. A crumbling causeway leads to a wall-jump onto a block.
Then comes a jump across a deep gap with a swooping bat hanging above it, a tower with a
brazier, a crumbling bridge that needs small precise hops (two of the three hop
lengths I tried drowned), and a final chimney whose top-out has a narrow window. That is
a proper finale. With retries I finished the game by hand with all three sparks: score
1492, time 0:44, which beats the built-in demo's 1342.

**Other styles.**
- *Idle*: the ember burns out in 21 s. The screen dims and desaturates as it does, which
  is lovely. Four burn-outs give "THE EMBER IS OUT" at about tick 5400.
- *Reckless mashing*: a random 20,000-tick script (seed 7: RIGHT, A, LEFT, B, DOWN,
  UP+A in 2-14 tick bursts) cycled through several game overs and restarts. It never
  left cavern 1, and the best it saved was 140.
- *Cautious*: waiting for bats before jumping works for the patrol bats, but not for the
  cavern 3 swooper (bug 3).
- *Pausing*: START pauses and resumes, and the ember is frozen while paused. START
  during the death animation is ignored, which is fine. START on the clear panel and on
  the end screens works like A.

## 2. Bugs

No faults anywhere: idle on the title for 20,000 ticks, idle on the win screen for
70,000 ticks, paused for 20,000 ticks, button-mashing for 20,000 ticks, every button
held from power-on, and every button held in play. Every run presented a frame on every
tick.

### Bug 1: a jump tap gives three different heights depending on its timing (minor, feel)

The same 2-tick tap of A gives a 2.6 px, 8.6 px or 16 px hop depending on when it falls
relative to landing. The buffered tap jumps highest of all, higher than a deliberate
grounded tap. Run each with `--ticks 190 --watch py --watch-every 1`. The keeper lands
from the first jump at tick 141 (py 120):

```input
# grounded tap after landing: peak py 111.4 (8.6 px)
0:- 60:A 62:- 80:RIGHT 100:- 110:A 125:- 141:A 143:-
# buffered tap released before landing: peak py 104.0 (16 px)
0:- 60:A 62:- 80:RIGHT 100:- 110:A 125:- 135:A 137:-
# tap released on the landing tick: peak py 117.4 (2.6 px)
0:- 60:A 62:- 80:RIGHT 100:- 110:A 125:- 139:A 141:-
```

Cause (from the source, line 577-578): the jump cut is applied only on the
`released(BTN_A)` tick. A buffered jump whose button was already released never gets
cut, and it also never gets the held-button gravity. Fix: when a buffered jump fires and
A is not held, apply `vy = -JUMP_CUT` at once. In the bridge section of cavern 3 this
makes small hops hard to judge.

### Bug 2 (nit, clarity, not a defect): you start beside a lit brazier but out of its reach

At the start of each cavern the keeper stands 2-3 cells left of a lit brazier. On screen
he is right next to the fire, yet the ember drains. After a death you respawn *on* the
brazier, and standing still there refills it. An idle newcomer sees "the fire does
nothing" in the first ten seconds. A player who walks right passes through it and gets
the refill (ember 1231 → 1259 at tick ~100), so it only matters to someone who waits.

```input
0:- 60:A 62:-
```

`--watch ember --watch-every 30`: 1260 at tick 70, falling one per tick, and the
character never moves. Strips `idle/strip-60-900`, ticks 90-900. Cavern 1 has the start
marker at x 24 and the brazier at x 48; cavern 2 has them at x 16 and x 32. Putting the
start marker on the brazier cell would make the first ten seconds teach "fire refills".

### Bug 3: the swooping bat over cavern 3's gap can only be woken mid-jump (balance/fairness, minor-moderate)

The bat hangs above the gap between the two big blocks (x 480). It wakes only when the
keeper's centre is within 44 px. From the ledge the closest you can stand is a centre of
434, so it cannot be baited from safety. It wakes during the jump, swoops 14 ticks later,
and hits the keeper at the top of the arc. The knockback (10 ticks without control) then
throws him back into the gap. A skilled player can still wall-jump out, but most will
drown. Whether it hits depends on a few ticks of jump timing.

```input
# hit at tick ~2400 over the gap, drowned by ~2600 (strip 2364:2424:4)
0:- 60:A 62:- 80:RIGHT 150:RIGHT+A 165:RIGHT 172:RIGHT+A 190:RIGHT 258:RIGHT+A 275:RIGHT 355:RIGHT+A 372:RIGHT 517:RIGHT+A 532:RIGHT 700:RIGHT+A 716:RIGHT 722:LEFT+A 736:LEFT 742:RIGHT+A 756:RIGHT 900:- 950:A 952:- 1000:RIGHT 1074:RIGHT+A 1082:RIGHT 1100:RIGHT+A 1108:RIGHT 1126:RIGHT+A 1134:RIGHT 1174:A 1190:- 1210:RIGHT 1222:RIGHT+A 1238:RIGHT 1250:RIGHT+A 1266:RIGHT 1460:RIGHT+A 1476:RIGHT 1480:LEFT+A 1494:LEFT 1498:RIGHT+A 1512:RIGHT 1516:LEFT+A 1530:LEFT 1534:RIGHT+A 1548:RIGHT 1636:RIGHT+A 1650:RIGHT 1670:RIGHT+A 1684:RIGHT 1900:- 1960:A 1962:- 2010:RIGHT 2075:RIGHT+A 2090:RIGHT 2120:RIGHT+A 2132:RIGHT 2150:RIGHT+A 2162:RIGHT 2180:RIGHT+A 2192:RIGHT 2248:RIGHT+A 2264:RIGHT 2270:LEFT+A 2284:LEFT 2288:RIGHT+A 2302:RIGHT 2374:RIGHT+A 2390:RIGHT
```

Replace the last two tokens with `2372:- 2440:RIGHT+A 2456:RIGHT`. Waiting 70 ticks at
the edge changes nothing: the bat stays asleep, the jump happens to get through, and the
bat then hits the keeper at ~2610 against the tower. Suggested fix: widen the wake range
so the bat drops while you stand on the ledge (that teaches "wait for it"), or move it
off the gap.

### Bug 4: the win screen adds 250 per spare spark without saying so (minor, clarity)

The last clear panel says SCORE 592 (demo, tick 3000). The win screen a second later says
SCORE 1342 (tick 3030). A player cannot tell where the 750 came from. Add a line to the
panel such as "SPARKS 3 × 250" that counts up, as the ember bonus does.

```input
# the cart's own demo: --demo --ticks 3300 --text 3000,3100
```

### Bug 5: cosmetic

- **The HUD lives are the same orange diamond as the cinder pick-ups** (any play shot,
  e.g. idle tick 120). I first read "◆◆◆" as cinders collected. Nothing on screen says
  they are spare lives. When one vanished on my first death I worked it out, but a
  heart-like or keeper-shaped icon, or a "×3", would be clearer.
- **The cavern banner covers the top fifth of the playfield for about 2 s** while the
  ember drains and bats already move (demo ticks 1980-2060: a patrol bat flies under the
  banner in cavern 3). Start the ember clock and the bats after the banner, or draw the
  banner thinner.
- The clear panel and the banner open as empty bordered boxes for a few frames before
  the text appears (`s1/strip-860-1100` tick 884; banner closing at tick 160). That
  part is intended, but the empty box reads like a glitch at that size.

## 3. Unclear, unfair, dull or ugly (with ticks)

| Where | What | Ticks / picture |
|---|---|---|
| Cavern 1, chimney | The only lesson in wall-jumping is the carved arrows and the cinder zig-zag. The arrows are small grey chevrons that read like rock texture. A newcomer who never tries jumping off a wall is stuck until the ember dies. (The maker notes this too.) | route `c1`, strip 690:770:5 |
| Cavern 2, last third | After the second chimney you drop and walk to the arch. The bat, one-way ledges and cinders there never threaten a player heading right. | route ticks 1790-1870 |
| Cavern 3, gap | Bug 3. | 2364-2424 |
| Cavern 3, bridge | Fair but precise: crumbles fall 26 ticks after you touch them. Hops of 6 or 8 held ticks drowned; 4-tick taps crossed. Bug 1 makes it harder to judge. | bridge from ~2610 |
| Unlit braziers | A small grey pedestal of nearly the rock's lavender. In cavern 3 I took one for a decoration until I lit it by accident. | demo 2340 (top of the right block) |
| Water | Instant death, and in the cavern 3 gap you cannot see the water from the ledge (the pit runs below the screen). The steam effect is great once you are in. | 2364 |
| Game length | A clean run is about 45 s of play. Replay rests only on score and time. | whole game |
| End screens | Both are plain centred text over the cave background. The win screen has a nice hearth sprite; the game-over "ash" sprite is tiny. | over 5410-5590, win 3060-3300 |

What is *not* a problem: the ember timer is generous (21 s, and cinders and braziers top
it up), so it adds tension without making you rush. Checkpoints are frequent. Coyote
time (I measured 5-6 ticks) and the jump buffer (6-7 ticks) both work.

## 4. Looks, sound, performance

- **Looks:** the palette is cohesive and deliberate: four purples for the rock, an
  orange-yellow fire ramp, teal water, red bats. The glow disc around the keeper and the
  whole-screen dimming as the ember dies are the best visual ideas in the game. The
  keeper is small and lavender-grey, so without the glow he blends into the rock. Low
  ember makes him hard to find, but that is the intended tension. Bats are tiny but red
  against dark. Parallax stalactites, steam, dust, drips with a swelling warning drop,
  crumbling tiles that shake: everything that moves is animated.
- **Sound** (judged from `lantern sound`, a WAV of the demo and the source): 15
  instruments with sensible envelopes, 16 sound effects (jump, wall-jump, land, cinder,
  hurt, hiss, snuff, crumble, stomp, light, low-ember tick every 40 frames, clear, win…)
  and no analyser warnings. The cave song is 6 order rows × 3 channels (12.8 s loop), so
  channel 4 is free for effects. The title song is 4 rows built from only 2 distinct
  lead patterns (8.5 s). Loudness is steady through play (RMS ~5-7k, peak 23,940, no
  clipping). Both end screens go silent once the jingle ends (WAV silent from about
  tick 3080). A short loop on the end screens would help.
- **Performance:** `lantern profile --demo --ticks 3600` gives an average of 5.1 % of the
  budget, a peak of 15.4 % (tick 60) and no lag at all. `lantern verify`: meets the
  library bar.
- **Save:** best and furthest cave survive a restart. Win with `--save f`, then
  restart: the title shows BEST 1342 CAVE 3. A later game over with a lower score leaves
  the best untouched.

## 5. The bar (docs/games/brief.md)

| Item | Met? | Notes |
|---|---|---|
| 1. Title screen | Yes | Big gradient pixel logo, one-line how-to, BEST and furthest CAVE from save, PRESS A, and START also starts. Holding A from power-on does not start the game (needs a fresh press): good. |
| 2. Game itself | Yes | Clear goal (the arch), rising challenge over three caverns, feedback for every event. The goal of reaching the arch is shown only at the arch itself; going right is obvious. |
| 3. Ending | Yes | Game over and win both show the result, save the best and return to the title. Spark bonus unexplained (bug 4). |
| 4. Art | Yes | Own sprites and tile map, deliberate palette, everything animated. Unlit braziers low-contrast. |
| 5. Sound | Yes | 16 effects, a looping 6-row song (plus a title song). Silent end screens. |
| 6. Feel | Yes | Sub-pixel `fix` motion, acceleration and friction, coyote, buffer, wall slide and jump, variable jump, shake, freeze frames on hits and stomps, palette flashes, fades, eased banners. Bug 1 is the only blemish. |
| 7. Fairness | Mostly | Jump on the pressed frame; kind hitboxes (player x+1..x+6, water checked at the centre, bats within 6 px); the first 30 s teach jump, cinders, pool, drip and bat without text. Weak: the wall-jump lesson (subtle) and bug 3. |
| 60 fps, budget | Yes | 5 % average, 15 % peak. |
| No faults | Yes | None in any run. |
| Deterministic, `srand(frame())` | Yes | Seeded on the title press; verify's two runs were identical. |
| Original | Yes | Nothing recognisable from an existing game. |

## 6. Scores

| | Score | Why |
|---|---|---|
| Clarity | 4 | Title, meter, dimming light and death effects all read at once. Lives icon, spark bonus and the subtle wall-jump hint cost a point. |
| Feel | 4 | Tight and responsive, with all the forgiveness tricks. The inconsistent tap height (bug 1) and a narrow top-out on the last chimney keep it from a 5. |
| Fairness | 4 | Generous timer, frequent checkpoints, kind hitboxes. One cheap bat over a pit. |
| Looks | 4 | Strong logo, cohesive palette and a lovely light mechanic. Small low-contrast hero, plain end screens. |
| Sound | 4 | Full effect set, sensible envelopes, real music. Short loops, silent end screens. |
| Depth | 2 | Three caverns, ~45 s for a good run, a weak last third in cavern 2. B and DOWN+A add nothing. |

## 7. After reading the maker's notes and the source

- **The notes' scripts all work as described.** The title, the banner/pause/resume (the
  ember freezes at 1211 while paused), the drip (ember 1100 → 770 at tick 433), drowning
  (respawn at px 48 with lives 2), dropping through the thin ledge (py 96 → 120 after
  tick 470), game over at about tick 5400, and the demo winning with 3 sparks.
- The notes' stated timings match what I measured: coyote 6, buffer 7, wall grace 6.
- Things I could not have known from playing: bats can be stomped for 25 points (it
  happened once by accident, the unexplained +25 at cavern 1's bat pool), and DOWN+A
  drops through thin ledges. Nothing needs it, and nothing teaches it.
- Confirmed in the source: bug 1 (`update_player` lines 577-578), bug 2 (the start
  marker sits 2-3 cells from the brazier, outside `update_braziers`' 8 px reach), bug 3 (`update_bats`, wake range `< 44`; `hurt` sets
  `lock = 10`), and bug 4 (`update_clear` adds `lives * 250` without drawing it).
- Not bugs: stomped bats and taken cinders stay gone after a death. Crumbled blocks come
  back on respawn and after 200 ticks. Burning out on the same tick as touching the arch
  counts as a death, not a clear (consistent: tested at ember 1, which clears, and
  ember 0, which dies).

## 8. Changes ranked by value

1. **More game.** Add a fourth cavern, or rework the last third of cavern 2 into a real
   section (the swooping bat and one-way ledges are already there; give them a gap to
   guard). A post-win "ember run" mode with no checkpoints, or a time-attack using the
   time already on the win screen, would give replay value cheaply.
2. **Fix the cavern 3 swooping bat** (bug 3): let it wake while you stand on the ledge.
3. **Teach the wall jump better.** Use brighter arrows (fire-coloured, or pulsing), and
   put a one-tile-wide practice chimney with a cinder at the top earlier in cavern 1,
   where failing costs nothing.
4. **Fix the buffered-tap jump height** (bug 1).
5. **Show the spark bonus** on the last panel (bug 4), and use a distinct lives icon
   (bug 5).
6. **Make unlit braziers readable.** Use a faint ember-orange glint or a slow smoke curl
   so they read as "touch me".
7. **Start the clock after the banner**, and put the start marker on the brazier
   (bug 2).
8. **Music on the end screens**, and a third distinct title pattern.

## 9. Scripts I used

- Cavern 1 route (clears at ~878, score 302 after the bonus):
  `0:- 60:A 62:- 80:RIGHT 150:RIGHT+A 165:RIGHT 172:RIGHT+A 190:RIGHT 258:RIGHT+A 275:RIGHT 355:RIGHT+A 372:RIGHT 517:RIGHT+A 532:RIGHT 700:RIGHT+A 716:RIGHT 722:LEFT+A 736:LEFT 742:RIGHT+A 756:RIGHT`
- Whole game won by hand, all three sparks kept, score 1492, time 0:44 (win screen from
  ~3100):

```input
0:- 60:A 62:- 80:RIGHT 150:RIGHT+A 165:RIGHT 172:RIGHT+A 190:RIGHT 258:RIGHT+A 275:RIGHT 355:RIGHT+A 372:RIGHT 517:RIGHT+A 532:RIGHT 700:RIGHT+A 716:RIGHT 722:LEFT+A 736:LEFT 742:RIGHT+A 756:RIGHT 900:- 950:A 952:- 1000:RIGHT 1074:RIGHT+A 1082:RIGHT 1100:RIGHT+A 1108:RIGHT 1126:RIGHT+A 1134:RIGHT 1174:A 1190:- 1210:RIGHT 1222:RIGHT+A 1238:RIGHT 1250:RIGHT+A 1266:RIGHT 1460:RIGHT+A 1476:RIGHT 1480:LEFT+A 1494:LEFT 1498:RIGHT+A 1512:RIGHT 1516:LEFT+A 1530:LEFT 1534:RIGHT+A 1548:RIGHT 1636:RIGHT+A 1650:RIGHT 1670:RIGHT+A 1684:RIGHT 1900:- 1960:A 1962:- 2010:RIGHT 2075:RIGHT+A 2090:RIGHT 2120:RIGHT+A 2132:RIGHT 2150:RIGHT+A 2162:RIGHT 2180:RIGHT+A 2192:RIGHT 2248:RIGHT+A 2264:RIGHT 2270:LEFT+A 2284:LEFT 2288:RIGHT+A 2302:RIGHT 2372:- 2440:RIGHT+A 2456:RIGHT 2490:RIGHT+A 2506:RIGHT 2510:LEFT+A 2520:LEFT 2524:RIGHT+A 2540:RIGHT 2611:RIGHT+A 2616:RIGHT 2631:RIGHT+A 2636:RIGHT 2651:RIGHT+A 2656:RIGHT 2671:RIGHT+A 2676:RIGHT 2691:RIGHT+A 2696:RIGHT 2711:RIGHT+A 2716:RIGHT 2731:RIGHT+A 2736:RIGHT 2745:RIGHT 2770:RIGHT+A 2786:RIGHT 2792:LEFT+A 2806:LEFT 2810:RIGHT+A 2828:RIGHT 3000:- 3080:A 3082:-
```

  The final chimney's top-out is narrow. With `2812:RIGHT+A 2830:RIGHT` in place of
  `2810:RIGHT+A 2828:RIGHT` the keeper slides back down (retrying is possible; it costs
  ember).
- Every button from power-on: `0:LEFT+RIGHT+UP+DOWN+A+B+START`, 3000 ticks, stays on
  the title.
- 20,000 ticks paused: `0:- 60:A 62:- 70:START 72:-`.
- Same-tick ember-out at the arch: the cavern 1 route plus `800:- 1866:RIGHT` dies at
  1939; with `800:- 1865:RIGHT` it clears with ember 1.
