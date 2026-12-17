# Playtest: Lumen Racer

Tester: a playtest agent seeing the game for the first time. Cart as of commit `1495f34`.
Screenshots, filmstrips and scripts are in `out/playtest/lumen-racer/` (scratch, not
committed). Every script below runs with
`node src/cli/lantern.js run games/lumen-racer.lantern --keys "..."` unless it says
otherwise. "The notes' win script" is the `input` block in `games/notes/lumen-racer.md`;
save it to a file and pass it with `--input`.

**Verdict: ship it after the small fixes below.** It looks and moves like a real
night-drive arcade racer. The road is convincing, with curves, crests that hide the road
and a horizon strung with lanterns and tail lights. Every event gets feedback, the frame
cost is about 25% of the budget, and nothing faulted in any of my runs. The bugs I found
are cosmetic: scenery draws over the HUD on crests, and the time bonus is one second
short. The real weakness is challenge. After the first 17 seconds the clock loosens
instead of tightening. A bot that only follows the road and ignores traffic finished all
three stages on its first try.

## How I played

To steer without reading the source, I wrote a bot that looks only at the presented
screen (`machine.front`). It finds the road's edges on a row above the car, steers for
the middle, and later also steers around non-road shapes in its lane. It cannot read the
game's globals. It is `out/playtest/lumen-racer/vbot.mjs` (scratch), and it records an
ordinary input script.

| Session | Style | Length | What happened |
|---|---|---|---|
| Title only | newcomer | 600 ticks | Read the title and the how-to line, watched the attract drive |
| Gas only, no steering | newcomer | 2,400 ticks | Drifts wide on the first bends, rides the verge at about 86 km/h, OUT OF TIME at 1,250, about 20% of the first leg covered |
| Pixel bot, road-follow only (no dodging) | reckless | 11,000 ticks | **Won** (YOU MADE IT HOME, 12,828, 1,000 time bonus); one car crash at 2,200 |
| Pixel bot with dodging | good | 11,500 ticks | **Won**, 15,710, 23 s left, 93 cars passed |
| Pixel bot, gas two ticks in three, brakes on sharp turns | cautious | 12,000 ticks | OUT OF TIME before the first checkpoint, every time |
| Pixel bot with a forced crash on leg 1 | one mistake | 1,500 ticks | One hard lantern crash (206 to 25 km/h at 445) still made the first checkpoint with about 1.4 s to spare |
| Idle after pressing A | idle | 20,000 ticks | "HOLD A TO DRIVE" blinks, OUT OF TIME, the end screen waits for ever; no fault |
| Every button held from tick 200 | all buttons | 3,000 ticks | Plays exactly like A alone (A wins over B, LEFT+RIGHT cancel) |
| Hard LEFT / hard RIGHT with gas | edges | 2,000 ticks each | Off-road top speed about 88 km/h; hits lanterns and trees out there; the car is clamped, so the road never leaves the screen |
| Pixel bot plus random taps of every button, START included | button mashing | 12,000 and 20,000 ticks | Many pauses, a game over, the title, a restart, reached stage 3; no fault, frames on 99.98% of ticks |
| START at awkward moments | pausing | several | During the countdown START is ignored; on "GO!", at a checkpoint, mid-crash and at a stage clear it pauses cleanly and the clock stops |
| Delay sweep (wait N ticks after GO) | dying while winning | about 30 runs | Arriving just after the clock runs out gives OUT OF TIME with the arch in view (1,243); arriving just before it gives the checkpoint; no half-states |
| Save file | restart | 3 runs | Best 12,828 and ALL CLEAR survive a restart; a later 384 keeps BEST 12,828 |

That adds up to well over five minutes of driving and about 120,000 ticks in all.

## What playing it was like

**The first ten seconds work.** The title (`--shot 60`) has big two-tone pixel lettering
over a live road, the line "REACH EVERY CHECKPOINT IN TIME", the controls "A GAS  B
BRAKE  <> STEER", the best score and PRESS A. Pressing A gives a stage card ("STAGE 1 /
MEADOW LANE") and three red lights that turn green. If you are not holding A, a blinking
"HOLD A" appears beside the car. I knew what to do before the lights turned green.

**Driving feels good.** The car eases into a turn: one pixel on the frame you press,
then faster. Bends push you outwards in proportion to speed, so holding A through a long
right-hander puts you on the rumble strip, then the grass, then into a lantern. Hitting
a lantern or tree gives a freeze, shake, an orange flash and sparks, and leaves you at
about 25 km/h. Clipping a car gives a red flash and costs about 75 km/h. Overtakes pop
"+50", near misses pop "CLOSE +150", and checkpoints slide in a "CHECKPOINT +17 SEC"
banner. The speed bar warms from yellow to red, and under ten seconds the clock blinks
red with a tick sound. The three stages look different: green meadow, blue moonlit heath,
ash-red Cinder Pass. They also drive differently: gentle bends, then crests that hide the
road, then hairpins with chevron signs and traffic that changes lanes.

**The first leg is the hardest part of the game.** You start from a standstill with 17
seconds. At full throttle, staying on the road, you arrive with about 4 seconds left. If
you lift a third of the time you never get there. My cautious bot failed it every time,
and so would a newcomer who brakes before every bend. After that, each checkpoint gives
roughly what the leg needs and spare time carries over. My good run went 17, then about
22 at stage 2's start, about 30 mid-stage 2, and finished with 23 seconds in hand. The
maker's own bot finished with 17 seconds spare. The hairpins of Cinder Pass are harder to
drive, but they cost seconds you already have in the bank. By stage 3 the clock had
stopped mattering.

**Traffic barely matters.** My first winning bot never looked at traffic. It clipped one
car in the whole run and lost about a second. Traffic is a score source (+50 and +150),
not a threat. The whole game is about 2 minutes 45 seconds for a good run, on three fixed
tracks. Once you have won, only the score chase is left, and nothing on screen invites
you to beat your own times.

## Bugs

1. **Scenery and the road draw over the HUD on crests (minor, looks bad, happens often
   in stage 2).** `draw_hud()` prints straight onto the world with no backing strip. On
   a crest the horizon drops and lanterns, pines and the far road show through and
   behind the big TIME digits and the stage progress bar. Reproduce with the notes' win
   script, `--shot 3880,5200`: at 5,200 pine trees and two lantern posts stand among
   the "32" and over the progress bar. It also shows in my run at 5,770–5,800, where
   lanterns cross "22".
2. **The time bonus is one second short of the "TIME LEFT" shown (minor).** The HUD and
   the FINISH panel show `(time_left + 59) / 60` (rounded up), but `finish_run()` pays
   `time_left / 60 * 100` (rounded down). With the notes' win script, `--text
   10100,10250` gives "TIME LEFT 17 SEC" and then "TIME BONUS 1600". In my first winning
   run it was 11 seconds and 1,000. Fix: compute the bonus from the same rounded
   seconds.
3. **START does nothing during the countdown (trivial).** Pausing is only allowed in
   PLAY. The brief says START pauses action games. `0:- 60:A 62:- 150:START 152:-
   --shot 170`: the lights keep counting. Harmless, but players will press it there.
4. **The game-over curtain slices the moon (cosmetic).** The OUT OF TIME panel opens
   over a frozen sky, leaving a flat half-moon and a strip of stars above it. `0:- 70:A
   72:- 100:A --shot 1300`. The win screen does the same, but its fireworks hide it.

I found no faults, no out-of-bounds, no lag after the first four boot ticks, and no
desync. `lantern verify` passes, and two identical runs match.

## Unclear, unfair, dull or ugly

- **Unfair to newcomers: the first leg (ticks 222–1,242).** It is the tightest part of
  the game, and it comes first, when the player knows least. "OUT OF TIME" with the
  first arch still out of sight teaches "go faster" but not "brake less". See the
  gas-only run (`0:- 60:A 62:- 120:A`, strip 300–1,300): the car rides the verge at 86
  km/h for seven seconds with no hint that the verge is slow.
- **The checkpoint banner covers the road ahead.** For about 100 frames, the "CHECKPOINT
  +15 SEC" box at y 33–50 sits right where the next cars appear. At 5,200 (notes' win
  script) it hides the far road on a crest while a van sits in your lane.
- **Pop-ups stack.** "CLOSE +150" sits half under the checkpoint banner (my run
  5,770–5,800; notes' script 4,550). "+50" pops keep floating into the game-over curtain
  (1,243 in my delay-92 run).
- **Dull: the clock eases off as the game goes on.** See "What playing it was like".
  The `pace` rises from 29 to 33 segments per second per stage, but the carried-over
  time more than covers it.
- **Dull: one 15-second music loop for the title and all three stages.** It plays about
  eleven times in a winning run.
- **Unclear: what "+50" is for.** Overtaking, which you work out after a few. The small
  progress bar under STAGE, with its tick marks for checkpoints, is easy to miss.
- **Small ugliness on the title:** attract-mode traffic and lanterns pass behind the
  "RACER" letters (title strip, t=210 and t=300). It is busy, but you can still read
  it.

## The brief's bar

| Item | Met? | Evidence |
|---|---|---|
| Title: drawn logo, how-to line, best from save, PRESS A (START works) | Yes | Title at tick 60. START at tick 60 starts the game. After a win it shows "BEST 12828" and "ALL CLEAR" |
| Clear goal, rising challenge, feedback | Partly | Goal and feedback are excellent. The tracks rise in difficulty, but the time pressure falls after leg 1, and a traffic-blind bot wins |
| Ending, result, `save()` of best, back to title | Yes | OUT OF TIME and YOU MADE IT HOME panels show score, best, NEW BEST; A returns to the title; slots 0 and 1 survive a restart (`--save`) |
| Own art, deliberate palette, contrast, animation | Yes | Original car, traffic, lanterns, pines, cottages, rocks, chevrons, arches, a different ground colour per stage, a pseudo-3D road with crest occlusion. The only blemish is bug 1 |
| At least 4 SFX and a looping song of at least 4 patterns | Yes | 12 effects (pass, bump, crash, check, beep, go, tick, start, over, win, skid, close), engine bands on channel 3, an 8-row song over 15 patterns, `lantern sound` has no warnings |
| Feel: fix motion, easing, shake, particles, flashes, freeze, transitions | Yes | Every item seen in filmstrips (crash 2,196–2,201, lantern crash 455–475 of the notes' crash script) |
| Fair: same-frame input, kind hitboxes, first 30 s teaches without text | Mostly | Steering shows on the frame pressed. Car hitbox is 0.3 half-road-widths against roughly 0.37 of sprite overlap; roadside hits test the car's centre, which is very kind. The "HOLD A" hints teach. The tight first leg is the exception |
| D-pad, A, B, START; START pauses | Yes | Except during the countdown (bug 3) |
| 60 fps within budget | Yes | Profile of a full winning run: 24.9% average, no lag ticks; only tick 0 (init) hits 100% |
| No faults | Yes | Idle 20k, mash 20k, all buttons, edges, pauses: none |
| `srand(frame())` on leaving the title | Yes | Pressing A at 60, 97 or 143 gives different traffic |
| Original | Yes | Nothing recognisable from an existing racer beyond genre conventions |

## The maker's notes, checked

- Title (`0:-`), countdown (`0:- 70:A 72:-`), lantern crash at about 465 (`... 230:A+LEFT
  290:A`) and pause (`... 400:A+START ...`, shot at 450) all reproduce exactly.
- Game over (`0:- 70:A 72:- 100:A`): the clock ends at 1,243 and the "OUT OF TIME" text
  is readable from 1,268 as the curtain opens. "At tick 1260" is close enough.
- The win script reproduces: score 13,710, stage clears at 3,340 and 6,710, countdowns
  at 3,490 and 6,870, FINISH at 10,060, win screen from 10,210. One error: **the first
  checkpoint is at about 1,040, not "about 1900"** (1,900 would be past the 17-second
  deadline).
- The globals table and the state machine match the code. "Hitting a lantern stops
  you dead" is really 15% of your speed (206 to 25 km/h), which is fine.

## Scores

| | Score | Why |
|---|---|---|
| Clarity | 4 | Within ten seconds you know: hold A, steer, beat the clock. "+50" and the small progress bar take a while to read |
| Feel | 4 | Eased steering, outward push on bends, freeze, shake, flashes, sparks, a real sense of speed. The verge is a little too forgiving (86 km/h) |
| Fairness | 4 | Kind hitboxes, same-frame input, one mistake survivable. But the hardest moment is the first 17 seconds, and the banner covers the road |
| Looks | 4 | Easily among the best-looking carts: lantern-lit horizon, crests, three stage palettes. Marked down for scenery over the HUD on crests and the clipped moon |
| Sound | 4 | 12 fitting effects, engine pitch bands, countdown beeps and low-time ticks, all well shaped on paper. Only one short loop for the whole game |
| Depth | 2 | Three fixed tracks, under three minutes, the clock gets looser, traffic is no threat. Beaten by a road-following bot on its first try. Close passes are the only reason to replay |

## Changes that would most improve it, in order

1. **Turn the time curve the other way.** Give leg 1 two or three more seconds and cap
   or shrink the carry-over (for example, carry over at most 10 s into a stage, or
   shorten later `cp_time`s by a step per stage). The game should get tense in Cinder
   Pass, not in Meadow Lane.
2. **Make traffic matter more in later stages.** Slower cars bunched across lanes on
   hairpins, lane changes that close a gap, a bigger cost for a bump (or a spin). A bot
   that ignores cars should not win.
3. **Put the HUD on a solid strip** (or clip the world to start below y 24) so crests
   cannot draw over the TIME digits and the progress bar (bug 1).
4. **Pay the bonus on the seconds shown** (bug 2) and move the checkpoint banner off the
   road ahead (higher, or into the HUD strip), stacking "CLOSE" pop-ups below it.
5. **Give a reason to replay:** per-stage best times on the title or end screen, and
   say "+50 PASS" the first few times so the score system explains itself.
6. **A second song (or a variation per stage)** so the 15-second loop does not run
   eleven times in a row. Also let START pause the countdown, and close the end-screen
   curtain over a full sky.
7. Fix "about 1900" for the first checkpoint in the notes.
