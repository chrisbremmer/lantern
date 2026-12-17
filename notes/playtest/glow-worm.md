# Playtest: Glow Worm (`games/glow-worm.lantern`)

Playtester's report, written by someone who did not make the game. All tick numbers are
`lantern run` ticks; every script below was run and gave the result described.

**Verdict: ship.** No faults, no lag and nothing that breaks the game. The issues
below are polish, plus one real design weakness: a player who already knows the caves
will find it too easy and too short.

## How I tested

- **As a newcomer**, with nothing but the title screen to go on: I pressed A and then did
  nothing, tried a couple of turns blind, and looked at the strips (`n1`, `n2`, `n3`).
- **To get good**, I first worked out the cave layouts by playing (later I also read
  the ASCII art in the map comments). Then I used bots built on `recordScript`, so that
  every run is a replayable input script:
  - *greedy*: breadth-first search to the nearest firefly, then to the exit. It knows
    the whole map, so it plays like an expert.
  - *blind*: knows only the cells its light has touched in this life, treats unknown
    cells as open, and changes its decision at most every 12 ticks. This is my stand-in
    for a decent human playing in the dark.
  - *glutton*: never takes the exit, and eats until the worm reaches its 64-segment cap.
  - *circler*: loops a 3×3 square and never eats, so the light runs out.
  - *mash*: a random button combination every tick, including all seven held at once.
  - *pause*: presses START during the intro, the exit slide, the tally, death and the end
    screens.
- Game time played is well over five minutes: several full 11,000–20,000-tick runs
  across five title seeds, plus the sessions above.
- **Breaking it**: 20,000-tick runs of the idle title, the greedy bot, and all seven
  buttons held from tick 70. I also ran the profile with and without flares, a save file
  across restarts, and every script in the maker's notes.
- I read `games/notes/glow-worm.md` and the source **after** playing. Before that I used
  only the global *names* from the ROM's debug table, so the bots could read
  `wx[0]`/`flies[i]`.

## What playing it was like

The title sells the game straight away. The lettering is big and warm, and a worm hunts
fireflies in its own little cave behind it. The two lines of text alternate:
"EAT FIREFLIES, FIND THE EXIT" and "A: FLARE, ONE IN EACH CAVE". Press A and an iris
opens on a tiny worm in black. "CAVE 1 · 4 · THE HOLLOW" slides in, and about a second
later the worm sets off by itself. A firefly is waiting right in its path (tick 180),
so the first thing you do is eat: there's a pop, "+25", the worm grows two beads, and
the light widens. Within ten seconds I knew to steer toward the blue things and that
the light was precious.

Then, as a newcomer who did nothing, I died. The worm runs straight along row 7 into the
closed exit, which is a cracked rock tile and only readable up close ("BONK!", tick
~345). Do nothing again and you die the same way twice more, and it's game over at tick
1231. It teaches "steer or die" quickly, but the first death feels a little like a trick,
because the thing that killed you turns out to be the exit.

Once you're steering, it feels good. Turns are buffered and the head turns on the frame
you press. A turn pressed just late still takes the corner (`late_turn`), and running
into rock gives a 10–14-frame stall in which any free turn saves you. I tested that: a
turn pressed up to tick 344 of a stall that began at 331 saves the worm, and at 345 it
dies. Opening the exit is a highlight: a white light in the wall and a ring of light
expanding through the dark (tick ~441, the poster at 415). The worm slides in, and the
"CAVE CLEAR!" tally counts up. The light meter adds steady pressure: the bar turns red
and a heartbeat plays below a quarter, and "YOUR LIGHT WENT OUT" ends a slow player (tick
1071 in the notes' starve script, 1100 in my circler). The flare (A or B) floods the
cave for two seconds and leaves the rock faintly remembered. That memory is the cleverest
part of the design: you learn a cave by glimpses.

The weak spot is depth. With a known map the game is easy and short. The greedy bot
cleared all ten caves with **no deaths on all five title seeds I tried**, in about three
minutes (win screen at tick 11024, score 21,685). The blind bot, which is closer to a human
in the dark, reached cave 7, 7 and 9 on three seeds before its third death. So there is a
real curve for a first-time player. Speed only goes from 10 to 7 frames a cell, though,
and the light *grows* as you eat (radius 33 in cave 1 against up to 50 in caves 8–10). By
the time a player knows the caves, the challenge is gone. After the dawn screen there is
nothing more except the score.

## Bugs

There are no faults: the runs above are fault-free, including 20,000 ticks with every
button held. All of these are minor.

1. **Minor: START is ignored during the cave intro.** For the first 60 ticks of every
   cave and every life (the iris and banner), START does nothing, even though turns are
   already being read and the worm is about to move. Pause works only once the worm runs
   (`update_play`: `phase == P_RUN && pressed(BTN_START)`).
   `lantern run games/glow-worm.lantern --keys "0:- 60:A 62:- 90:START 92:-" --ticks 140 --watch 'phase,paused' --watch-every 10`
   shows `paused=false` throughout, and the worm sets off at 121.
   START is also ignored during the exit slide, the tally and the death animation. That
   is defensible, but a player mashing START to pause in a panic will get nothing.
2. **Minor (cosmetic): the HUD quota keeps counting past the target.** It shows "7/6",
   "10/9", and "31/4" for the glutton. Reproduce with
   `lantern run games/glow-worm.lantern --demo --ticks 2850 --text 2850`, which prints
   `c15: 7` and `c14: 6`.
3. **Minor: the pause box covers the worm.** It is a fixed box at screen centre, and in
   cave 1 the worm starts on that row. You can't see the head or what is ahead while
   deciding how to resume. Reproduce with `--keys "0:- 60:A 62:- 200:START 202:-" --shot 230`.
4. **Cosmetic: the attract worm crawls under the title text.** "BEST 21685 DEEPEST 10"
   and "PRESS A" are outlined and stay legible, but the worm's beads show through them,
   and `--text 300` reads "DEEP ST" and "DEE EST". Reproduce on the title at tick 300 with
   a save file that has a best score (`--save` after any game).
5. **Cosmetic: low contrast on the game-over screen.** The cave name is drawn in colour 2
   (dark plum) on black, as is "BEST" when you did not beat it. See the idle game over,
   `--keys "0:- 60:A 62:-" --strip 1260:1500:60`.

I checked the following and they are **not** bugs. There's no out-of-bounds at 64
segments, because `shift_body` caps at `MAX_LEN`. B does fire the flare: an early test of
mine pressed B after the flare was used, and the notes are right. No firefly ever spawned
on rock, a spike, the exit, the worm, or within 5 cells of the head (370 spawns over five
seeds). The game-over and win screens ignore A for 60 ticks, so mashing through a death
does not skip them; game over lasts until 1293 with A pressed every other tick. Both end
screens return to the title after 1200 ticks on their own. If the light reaches 0 on the
tick the head would enter the exit, you die (`run_tick` checks the glow before
`try_step`). That is consistent with the meter reading empty, so I consider it fine.

## Unclear, unfair, dull or ugly (with screenshots)

- **Unclear: the closed exit is a rock in the starting line.** In cave 1 the worm starts
  facing it, and it is a cracked rock tile whose crack is a few pixels of colour 5.
  Strips: `0:- 60:A 62:-` from 328 to 350, step 2, and the idle strip from 600 to 1500.
  A newcomer's first death is to the exit they're trying to find.
- **Unclear: the HUD icons are tiny.** "♥-like firefly 1/4", the bar, a sun (the flare)
  and three orbs (lives) sit in an 8-pixel strip. I misread the sun-and-orbs as flares
  until I died and an orb went out (tick 480 in `n1`). The orbs blinking during death is
  a good touch, though.
- **Unfair (mild): the cave banner hides part of the cave.** It is an opaque black band
  22 rows tall across the bottom (or top) of the cave, shown for 60 intro ticks plus the
  first 50 ticks of movement. It picks the side away from the head, but in cave 1 it
  hides the bottom-left firefly and floor while the worm is already moving (`n1` ticks
  90–150; `overview` tick 2100).
- **Dull: late caves are not much harder than early ones.** Speed goes 10, 10, 9, 9, 9,
  8, 8, 8, 7, 7, and the quota goes 4 to 9. Skittish fireflies (from cave 5) are the
  main new idea, and with a known map they barely slow you down: per-cave minimum glow
  for the greedy bot never dropped below 461 of 720. The overview strip (1300 to 10900,
  step 800) shows how similar the play looks from cave 2 to cave 10.
- **Dull: one 14.4-second song** loops about twelve times in a full run, and the end
  screens are silent after their jingle. In an idle run the sound level is 0 from 21 s,
  the game-over screen, onward.
- **Ugly**: little. The cave transition is a hard cut from the tally to the next cave's
  black. The black rows at t=2900 and t=6100 in the overview strip are the wipe bands,
  which is fine. Every frame I looked at was readable, and the dawn win screen
  (11070–11790) is lovely.

## The bar (docs/games/brief.md)

| Item | Met? | Evidence |
|------|------|----------|
| Title: drawn name, how-to-play, best from save, PRESS A / START | Yes | Sprite-built lettering; two alternating hint lines; "BEST n DEEPEST n" after `--save` restarts (75/1, then 21685/10); START at tick 60 starts the game. |
| Clear goal, rising challenge, feedback | Mostly | Goal and feedback are excellent (pop, +score, flash, shake, beads popping on death). The rise is gentle; see "Dull". |
| Ending: game over and win, result, save, back to title | Yes | "THE LIGHT GOES OUT" / "YOU REACHED THE SURFACE", NEW BEST, save slots 0 and 1 written (`--save` shows `[21685,10,…]`), title on A after 60 ticks or by itself after 1200. |
| Art: own sprites, tile map, deliberate palette, contrast, animation | Yes | 42 sprites, autotiled rock, 11 caves in the map, a warm worm on cool plum rock, blinking head, light pulse down the body, drifting fireflies with halos. |
| Sound: at least 4 effects, a song of at least 4 patterns | Yes | 17 effects (eat in five rising pitches, bump, die, pop, open, exit, flare, start, tick, over, win, heartbeat, blip); song 0 has 6 rows of melody, bass and percussion on channels 0–2, with channel 3 free. `lantern sound` gives no warnings. |
| Feel: fix motion, easing, shake, particles, flashes, freeze, transitions | Yes | Smooth movement between cells, eased iris and flare, `camera` shake, bursts, palette flashes, a 10-frame freeze on death, wipes. |
| Fairness: same-frame response, kind hitboxes, first 30 s teach | Yes, with notes | Same-frame head turn, late-turn forgiveness, stall grace, a firefly that is still leaving its cell can still be eaten, first firefly placed in the path. But the first lesson is the closed exit. |
| Controls: d-pad, A main, START pauses | Yes | Pause except during the intro (bug 1). |
| 60 fps within budget | Yes | Profile of the full win: average 14.3%, peak 27.3% (tick 0), no lag. With a flare in every cave: average 17.5%, peak 36.3%. |
| No faults | Yes | Every run above, including the 20,000-tick ones. |
| Deterministic, `srand(frame())` on start | Yes | `verify`: two identical runs. |
| Original | Yes | Nothing recognisable from another game. |
| Pitch: darkness, buffered turns, at least 8 caves | Yes | 10 caves plus the title cave; the darkness costs about 66% of a frame at most and still fits easily. |

`lantern verify games/glow-worm.lantern`: "meets the library bar" (the demo presents 3600 of 3600 frames).

## Maker's notes: do the scripts work?

All of them do, exactly as described:

- The bump script dies at 325, 715 and 1105, with game over at 1211.
- Pause runs 151 to 261.
- The flare at 160 has `flare_t` live at 200.
- Starve dies of darkness (`death_kind=1`) at 1071.
- The win script loses one life (cave 9, tick 9346) and reaches the win screen at
  11890 with 24,140.

The claims I could check also hold: late turn, a turn held for one cell, the first
firefly 2–5 cells ahead, skittish fireflies from cave 5, the speed, grace and glow
tables, and 20 s auto-return. One addition: the notes say the bot "says nothing about
difficulty". I agree, and the blind bot above is a better guide.

## Scores

| | Score | Why |
|--|---|--|
| Clarity | 4 | The goal is obvious in ten seconds and the exit opening is unmistakable. The closed exit in the starting line and the tiny HUD icons cost a point. |
| Feel | 5 | Buffered turns, late-turn and stall forgiveness, smooth movement, shake, freeze and flashes. It feels kind and responsive. |
| Fairness | 4 | Generous hitboxes and grace. The first death is to the exit, and the banner briefly hides part of the cave. |
| Looks | 4 | The lighting is the star; the logo and dawn screen are excellent. Small overlaps and low-contrast text. |
| Sound | 3 | Plenty of fitting effects with rising eat pitches and a heartbeat. The single short song loops a lot, and the end screens are silent. |
| Depth | 3 | Ten real caves and a score chase (speed and flare bonuses). Once the caves are known, the difficulty barely rises and it's over in about three minutes. |

## Changes that would most improve it (most valuable first)

1. **Make knowing the caves not enough.**
   - Make later caves darker rather than brighter: cap or shrink the base light radius
     from cave 6 on, instead of `24 + 3 * eaten`.
   - Tighten the speed ramp toward 5–6 frames a cell.
   - Offer a second lap after the surface ("deeper", with faster worms and skittish
     fireflies everywhere).
   - Give later caves a reason to use the flare beyond the 150 bonus.
2. **Do not start the worm facing the closed exit in cave 1**, or let light leak through
   the crack (a pulsing pixel or two). Then the first death is to rock, and the exit reads
   as a goal from the start.
3. **Allow START in the intro**, and put the pause box on the side away from the head
   (as the cave banner already does), or dim the screen instead of covering its centre.
4. **Music**: a second pattern set for caves 6–10 or a faster variation, and a quiet loop
   on the end screens so they are not silent for 20 seconds.
5. **Shorten the banner's time over live play.** Hide it when the worm starts, or draw
   it dithered, so it never hides rock the worm is moving toward.
6. **Clamp the quota display** at the need, or swap it for a lit exit icon once the exit
   is open.
7. **Keep the attract worm out of the text rows** on the title (or band the text), and
   lift the game-over cave name to colour 3 or 4.

## Files

- Scratch (not committed; `/out/` is ignored): `out/playtest/glow-worm/`. It holds the
  bot (`bot.mjs`, styles `greedy`, `blind`, `glutton`, `flare`, `lastgasp`; env `MASH=1`,
  `PP=13,14,30` and `START_T=n` for the title seed), `circle.mjs`, the recorded scripts
  (`win.txt`, `bot20k.txt`, `blind-*.txt`, `glutton.txt`, `mash.txt`), and every
  strip and shot named above.
