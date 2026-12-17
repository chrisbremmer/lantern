# Playtest: Starwell

Playtested 2026-12-17, headless, against `games/starwell.lantern` as it is in the repo
today. **Verdict: ship.** Starwell is a careful, good-looking lander that keeps the
promise in its pitch. The physics are smooth and readable. Ten designed wells get
harder in steps you can feel. The game shows you, without text, whether a touchdown
right now would hold. In about 70,000 ticks of play (idle, mashing, careful, reckless,
a full clear, pausing and holding every button) I found no fault, no lag and no
soft-lock. Every bug I found is minor: one wrong crash message, one star placed inside
a rock, a ship that can hide behind the HUD, and a confusing title label. The weakest
area is depth. The wells are fixed, and once you have cleared all ten, the only thing
left to chase is the score.

Tick numbers are "after N ticks" as `lantern run` counts them. My scratch output
(strips, shots, bots, recorded scripts) is in `out/playtest/starwell/`, which git
ignores. Every script below is either written out here or built from the maker's Win
script in `games/notes/starwell.md`, so all of them can be reproduced from the repo.

## How I played

1. **Newcomer, title only.** I looked at the title, pressed A, did nothing, then held
   A. After that I landed well 1 by hand in three tries.
2. **Getting good.** I wrote a "careful pilot": a bot that sees only what a player
   sees (the walls, rocks, pad and its own motion), plans a route and flies it. Its
   output is an ordinary input script. After a few rounds of tuning it cleared all ten
   wells in one run (8,100 ticks, score 10,274, every landing SOFT). I looked at
   filmstrips of every well, sampled every 50–60 ticks.
3. **Styles.** I played a cautious pilot (slow and gentle, 14,000 ticks), a reckless
   one (fast approach, 14,000 ticks), idle (20,000 ticks), random button mashing
   (20,000 ticks), holding every button, and pausing at awkward moments (one tick
   before a crash, during the crash, during the respawn fade).
4. **Breaking it.** I tried the ceiling, landing on the edge of the pad, tilted
   landings, the speed thresholds, glass cargo, hovering in the drifting pad's path,
   the star placed on a rock, and running out of fuel.
5. **Then** I read the maker's notes and the source, checked what I could not reach by
   playing, and ran every script in the notes.

In total that is more than 20 minutes of game time over about ten sessions.

## What playing it is like

The title is one of the nicest in the library. It has big lettering in a warm
gradient, a one-line goal (LAND SOFTLY ON THE LIT PAD), the controls, a small lamp-ship
idling on a pad, and BEST / DEEPEST once a save exists (shot: title at tick 100 with a
save). Within ten seconds a newcomer knows the goal and the A button. The one stumble
is "B LEVEL" (see the bugs).

Pressing A drops you into well 1 ("THE MOUTH"). The ship hangs at the top, bobbing,
until you touch a control, so nobody falls before they are ready. Doing nothing makes
the ship fall and crash ("TOO FAST", tick 300 with `0:- 120:A 122:-`). That teaches
the threat immediately. Two signals teach the limits without words: the ship's lamp
turns red when you are falling too fast to land, and the pad's lights go red or green
when you are above it. On my first manual try I came in at 0.33 px/frame, got "SOFT"
and a tally (`0:- 120:A 122:- 268:A 316:- 330:A 336:- 350:-`, landing at tick 348).
Well 1 is forgiving: random mashing landed it four times in 20,000 ticks.

The thrust feels weighty but responsive. Thrust is about 2.5 times gravity. Turning
starts as a fine nudge and speeds up over about 20 frames to a full turn rate. B snaps
the ship upright at full speed, which is a kind way to handle tilt. Feedback is
everywhere:

- exhaust particles and a thrust noise;
- walls that glow yellow as you come close (strip `w4`, tick 1662);
- a freeze frame, white flash, shake and debris on a crash (`w2b`, tick 674; glass,
  tick 5224);
- dust on landing, a grade word rising above the ship, and a tally that counts in
  line by line;
- an arrow at the bottom edge pointing toward the off-screen pad in the tall wells.

The wells escalate well:

- a ledge (2);
- a deep shaft (3);
- shelves and rocks (4);
- wind bands drawn as dust streaks (5);
- a 30 px needle (6);
- a pad floating over a pit that drifts and carries you once you land (7);
- glass cargo with a stricter landing limit (8);
- a stair of shelves with rocks and wind (9);
- all of it at once (10).

Well 9 ("STAR STAIR") is the real wall. My planner pilot died there three times in a
row at the shelf tip. When it finally got through, it landed with 13 fuel left out of
560. The win screen ("THE STARWELL IS LIT", ten lit lamps, score, ships bonus,
NEW BEST!) is a satisfying ending.

What dulls it: every well is the same every time. After one clear there is nothing new
to see, and stars are the only optional goal. Stars refill 70 fuel and score 150 at
the tally, but nothing on screen tells you about the fuel. The fuel bar simply jumps.

## Bugs

All bugs are reproducible with the scripts given. None of them faults or hangs the
game.

### 1. The drifting pad kills a hovering upright ship and says "TOO STEEP" — minor

On well 7 (and well 10) the pad drifts sideways. If you hover beside it at deck height,
it slides into the ship. The visual overlap lasts a few frames because the hitbox is
kind, and then the ship crashes with **TOO STEEP**. The ship is upright and nearly
still (ang 0.0, svx 0.00, svy 0.01), so the message is wrong, and the player learns the
wrong lesson. Cause: `check_contact` reports any body point inside the pad as
`crash("TOO STEEP")` (line 791). That message was meant for coming down at a steep
angle onto the deck, but it also fires when the pad moves into the ship's side or when
the ship rises into the pad's underside. Strip: `out/playtest/starwell/padram/strip-4536-4560.png`,
ticks 4536–4552, crash at 4556.

Reproduce: take the maker's Win script, keep the tokens before tick 3916 (that reaches
well 7), and append a straight descent at x = 96:

```bash
awk '/^\*\*Win\*\*/{f=1} f&&/^```$/{c++;next} f&&c==1' games/notes/starwell.md \
  | tr -s ' \n' '\n' | awk -F: '$1<3916' | tr '\n' ' ' > out/padram.txt
echo "4027:A 4030:- 4033:A 4036:- 4042:A 4045:- 4048:A 4051:- 4057:A 4060:- 4063:A 4066:- 4072:A 4075:- 4081:A 4084:- 4087:A 4090:- 4096:A 4099:- 4102:A 4105:- 4111:A 4114:- 4117:A 4120:- 4126:A 4147:- 4180:A 4183:- 4189:A 4192:- 4195:A 4198:- 4204:A 4207:- 4210:A 4213:- 4219:A 4222:- 4225:A 4249:- 4288:A 4291:- 4297:A 4300:- 4303:A 4306:- 4312:A 4315:- 4318:A 4321:- 4324:A 4345:- 4348:A 4357:- 4360:A 4363:- 4366:A 4372:- 4375:A 4378:- 4384:A 4387:- 4390:A 4393:- 4396:A 4399:- 4402:A 4405:- 4411:A 4414:- 4417:A 4420:- 4426:A 4429:- 4432:A 4435:- 4441:A 4444:- 4447:A 4450:- 4456:A 4459:- 4465:A 4468:- 4471:A 4474:- 4480:A 4483:- 4486:A 4489:- 4495:A 4498:- 4501:A 4504:- 4510:A 4513:- 4516:A 4519:- 4525:A 4528:- 4531:A 4534:- 4540:A 4543:- 4549:A 4552:- 4555:A 4556:-" >> out/padram.txt
node src/cli/lantern.js run games/starwell.lantern --input out/padram.txt --ticks 4600 \
  --strip 4536:4560:4 --text 4580 --watch crash_reason,ang,svx,svy --out out/padram
# text @4580: TOO STEEP, while ang=0.9967 (upright), svx=-0.003, svy=0.010
```

Fix: give pad contact with the body its own message (for example "HIT THE PAD"), and
consider either letting the drifting pad push the ship or excluding side contact while
the ship is nearly still.

### 2. The well 9 star is drawn inside a rock — minor (level design)

The star at (40,112) sits 4 px from the centre of a rock (36,112, r 6), so it is drawn
on the rock (shot: Win script, tick 5760, lower left). A player reads it as
unreachable, or flies into the rock trying. By the code it can be collected without a
crash, but only by hovering with the ship's centre within about a 1 px band
(sx 47–48, sy near 112). Pickup needs |dx| < 8, and the ship's lower-left body point
must stay more than 6 px from the rock's centre. My planner pilot collected it once at
(46.8,104.2) while descending, and its foot hit the top of the rock two ticks later
("NOT ON THE PAD"). Reproduce the picture:

```bash
# the Win script from games/notes/starwell.md, saved as win.txt
node src/cli/lantern.js run games/starwell.lantern --input win.txt --ticks 5800 --shot 5760
```

No other star in the ten wells is closer than 5 px to a rock or 6 px to a wall (I
checked them all).

Fix: move it to (48,104) or (44,98).

### 3. The ship can disappear behind the HUD at the ceiling — minor

Thrusting straight up pins the ship at sy = −6 (an invisible ceiling that also zeroes
the upward speed). With the camera at its top (−10), the sprite is drawn at screen
y ≈ 4, under the 10 px HUD. Only the flame shows. Fuel keeps burning while the ship is
pinned. Shot at tick 300:

```
0:- 60:A 62:- 130:A
```

(`--ticks 320 --shot 300`.) Holding A pins the ship out of sight until the fuel runs out
(about tick 455). Then it falls, catches the star, and on well 1 even lands. Fix: clamp
so that the sprite stays below the HUD (sy ≥ 6 or so), or draw a marker at the top edge
the way the pad arrow works at the bottom.

### 4. "B LEVEL" reads as "B: choose a level" — minor (clarity)

The title and the pause card both say `B LEVEL`. On a console title screen that reads as
a level-select button. I pressed B on the title expecting a menu, and nothing happened
(`0:- 60:B 62:- 80:B 82:-`, text at 90). In the game, B straightens the ship. Fix:
"B UPRIGHT" or "B STRAIGHTEN".

### 5. Feet touching a wall or rock far from the pad say "NOT ON THE PAD" — nit

Any foot contact that is not the pad is reported as NOT ON THE PAD. That is right when
you land beside the pad. It is odd when you clip a wall outcrop halfway up the well
(well 7, my scratch run: crash at (160,69), 130 px from the pad, strip
`padsweep/shot-4412.png`), or when you settle onto the top of a rock. "HIT THE WALL" /
"HIT A ROCK" would teach better when the pad is not below you (for example, when
`over_pad` is false).

### 6. Cosmetic overlaps — nit

- Well 1: the star at (96,54) is drawn on top of the "WELL 1" banner for its whole
  2.5 s. `0:- 120:A 122:-`, any shot from 130 to 270.
- Title: the shooting star crosses the control line ("<>~TURN") and a background star
  sits just after "PAD", where it reads as a full stop. Shot at tick 100 with a saved
  best.
- When no save exists, the title shows no BEST line at all. The brief asks for the best
  score from save memory. "BEST 000000" would make the save visible from the first
  boot.

## Checks that passed

- **Faults and lag**: none in any run. These included 20,000 idle ticks, 20,000
  ticks of random mashing (`out/playtest/starwell/mash.txt`, LCG seed 12345), every
  button held from power-on and from mid-flight, and the full clear.
  `lantern profile` over the full clear: average 7.7% of the budget, peak 24.4% (the
  tick that builds well 10), 100% of frames presented.
- **verify / check**: "meets the library bar". Check is clean (code 13,691 bytes).
- **Determinism**: verify's two runs are identical. Every recorded script replayed
  exactly.
- **Save**: a full clear saved `[10274, 11]`. A restart showed "BEST 010274 DEEPEST
  ALL". A game over at well 2 from an empty save wrote 573 / 2, and the title showed
  it. A worse game over (573) against a saved 10,274 left the best alone.
- **Pause**: START freezes play, shows a card with the controls, silences the thrust,
  and resumes cleanly. START during a crash or a tally is ignored. Pausing one tick
  before a crash and resuming gives the same crash. Holding every button from power-on
  does not start the game (it needs a fresh press). Holding everything in flight just
  pauses once.
- **Landing rules** (measured on well 1, matching the notes): PERFECT at 0.19 (with
  +500 and a ship, up to 5), SOFT up to 0.42, FIRM at 0.58, crash at 0.69. A tilt of
  0.04 turn lands; 0.06 is "TOO TILTED". Landing 12 px off-centre on the 36 px pad
  holds; 13 px puts a foot on the slope ("NOT ON THE PAD"). Glass cargo shatters at
  0.46 (the SOFT limit). The pad turns red just before that (tick 5216), which is fair.
  The drifting pad carries a landed ship.
- **Notes scripts**: all of them work exactly as described. The hand landing gives
  FIRM 0.44 at tick 281; PERFECT at 286; game over gives crashes at 210, 513 and 816
  and the over screen at 940. The Win script lands all ten wells on the ticks listed
  and gives WIN at 8116 with 11,914.
- **Responsiveness**: input acts on the frame it is pressed. The first turn frame
  already moves the angle by 0.0087.

## The brief's bar

| Item | Met? | Notes |
|---|---|---|
| Title: logo, how-to line, best from save, PRESS A | **Yes** | Handsome lettering. BEST/DEEPEST appear only after a save exists. "B LEVEL" is ambiguous (bug 4). |
| Clear goal, rising challenge, feedback | **Yes** | Ten designed wells with a new idea each. Feedback for thrust, proximity, safety, stars, landing and crash. |
| Ending: game over / win, saves best, back to title | **Yes** | Both screens show the result and NEW BEST!, save, and return by A or after 20 s. |
| Art: own sprites, palette discipline, contrast, animation | **Yes** | Ship drawn at 32 angles, rocks, pad, stars, wind streaks. Violet rock / near-black sky / warm lamp / cyan stars. The ship is the brightest thing. A few overlaps (bug 6). |
| Sound: ≥4 SFX, ≥4-pattern looping music | **Yes** | 12 effects (thrust, star, crash, land, perfect, blips, low-fuel beep, sputter, over, win, start). The song has 8 rows, loops after 34 s on 3 channels with channel 3 kept for thrust. `lantern sound`: no warnings. A WAV of 1,000 ticks has continuous music, no clipping (peak 58%). |
| Feel: fix physics, easing, shake, particles, flashes, freeze, transitions | **Yes** | All present and used with restraint. |
| Fairness: same-frame controls, kind hitboxes, first 30 s teach | **Mostly** | The hitbox is 7 points inside the sprite. Well 1 teaches by itself. Bugs 1, 2 and 3 are small unfair spots. |
| 60 fps within budget | **Yes** | Peak 24% of the budget. |
| No faults | **Yes** | None in about 70,000 ticks. |
| Deterministic, `srand(frame())` | **Yes** | Wells are fixed. Randomness only affects particles and the shooting star. |
| Original | **Yes** | Genre conventions only. Names and look are its own. |

## Scores

| | Score | Why |
|---|---|---|
| Clarity | 4 | The goal and A are obvious in seconds. The pad and lamp colours teach the limits. Crash messages name the broken rule. Lost a point for "B LEVEL", "TOO STEEP" in the wrong place, and stars refilling fuel with no visible explanation. |
| Feel | 4 | Weighty, smooth fixed-point flight, a well-judged turn ramp, B to upright, hit-stop and shake. The ceiling pin is the one clumsy spot. |
| Fairness | 4 | Kind hitboxes, generous well 1, clear thresholds that match the signals, retry from the same well with fuel restored. Minus the pad ram, the rock star and the hidden ceiling. |
| Looks | 4 | A cohesive palette, a good logo, readable rock that lights up near the ship, a neat HUD and tally. Small overlaps (banner and star, title streak). |
| Sound | 4 | Judged from data: a full SFX set with sensible envelopes (pickups peak at once and are gone in 6–10 ticks, crash noise sweeps down over 1 s), a thrust channel that is kept separate, and a calm 8-row song. Not heard. |
| Depth | 3 | Ten good wells with escalating ideas, plus score-chasing (PERFECT bonus ships, stars, fuel). But layouts never change and nothing opens up after the win. |

## Ranked changes that would most improve it

1. **Fix the pad contact message** (bug 1): "HIT THE PAD" for body contact, and decide
   whether the drifting pad should push a hovering ship instead of killing it.
2. **Rename "B LEVEL"** to "B UPRIGHT" on the title and the pause card (bug 4). It is a
   one-line change, and it is the first thing a newcomer misreads.
3. **Move the well 9 star off the rock** (bug 2).
4. **Keep the ship visible at the ceiling** (bug 3): clamp below the HUD or show a
   marker.
5. **Teach the star refill**: a small "+FUEL" rising from the star, or a brief flash of
   the fuel bar, when a star is collected.
6. **Give the game a reason to come back after the win**: per-well best grades or
   PERFECT marks on a well list, or a "deep" loop (wells again with less fuel, or
   stronger wind) after the first clear.
7. **Cosmetics** (bug 6): keep the well 1 star clear of the banner, keep the shooting
   star out of the text rows, and show "BEST 000000" on first boot.
8. **Crash wording for feet far from the pad** (bug 5): HIT THE WALL / HIT A ROCK
   unless the pad is below the ship.
