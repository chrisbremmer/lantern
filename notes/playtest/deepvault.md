# Playtest: Deepvault

Tester: a playtest agent seeing the game for the first time. Cart as of commit `f90080e`.
Screenshots and scripts are in `out/playtest/deepvault/` (scratch; not committed). Every
script below runs with
`node src/cli/lantern.js run games/deepvault.lantern --keys "..."` unless it says otherwise.

**Verdict: ship it, after the small fixes in "Bugs" (an hour of work).** It is one of the
more complete launch games: generated floors, a lantern that is also a resource, seven
monsters that each want a different answer, a climb back up with a change of music, and
proper death and win screens. No faults, no lag. Its weak spot is design, not code: once
the lamp oil runs out nothing much happens, so the "oil is the clock" idea has little bite.

## How I played

| Session | Style | Length | What happened |
|---|---|---|---|
| Hand play (`a`, `c`) | newcomer, then careful | about 1,760 ticks, B1 to B2 | read the title, explored B1 room by room from screenshots, killed 2 rats and an ooze, mistook the down stairs for a chest, went down, cleared a B2 side room |
| Idle on the title | idle | 600 ticks | the lantern swings, dust drifts, records show |
| Pacing | idle-ish, burns oil | 30,000 ticks (4,268 turns) | the light goes out at about tick 3,000; after that, nothing: 10/10 HP at the end |
| Random walk ×3 | button mashing (dirs, A, B) | 20,000 ticks each | stays on B1, spends a lot of time in the items menu; no fault |
| Mash ×3 | every button, short taps | 20,000 ticks each | no fault, no lag |
| All buttons ×3 | 60% of buttons held at once | 20,000 ticks each | no fault; all 7 held at once moves right, then down |
| Awkward pauses | START during the stairs fade, START in the menu, START at death | short | START during the fade and on the death screen is ignored (fine); in the menu START closes it |
| Maker's bot, cautious ×8 vaults | drinks at 4 HP, refills oil | about 10,000 ticks each | 4 escapes, 4 deaths (husk on B5 ×2, wraith on B4 with the relic, bat on B4 with the relic) |
| Maker's bot, careless ×8 vaults | never drinks | 2,400 to 7,800 ticks | dies on B2 ×1, B4 ×4, B5 ×3 |

That is about 3 minutes of my own hand play and well over five minutes of each other style.
I read the maker's notes and the source **after** the hand play and the stress runs. To
reach B3 to B5 I used the maker's bot (`games/notes/deepvault.md`) on eight vaults of my
own choosing, because exploring by hand from screenshots costs about one run per five
steps. Everything past B2 below comes from those runs and from the notes' `win.txt`.

## What playing it was like

**The first ten seconds.** The title is good: a lantern on a chain swings over block
letters, and the letters near the lantern are lit warm while the far ones stay cold
(`title/shot-1.png`, `title/shot-120.png`). "GRAB THE RELIC. GET OUT ALIVE." says what to
do; "A: STAIRS  B: ITEMS" says what the buttons are. It never says you fight by walking into
things, but a rat on B1 teaches that within a minute. Records (BEST, DEEPEST, ESCAPES) sit
underneath, and DEEPEST shows "-" until you have one. START works as well as A.

**B1.** You arrive in a pool of firelight under a shaft of daylight, with an "A" bobbing
over your head, a coin and a flask in the room (`start/shot-200.png`). Pressing A at once
gives "NOT WITHOUT THE RELIC.", which teaches the goal again. Walking is a tap per step
or a hold (one step every 7 frames), with eased movement and a camera that follows
smoothly. Picking things up gives a coloured message, a burst and a "+5". The first rat
died to one bump, with a freeze frame, a shake and a damage number (`a/strip-330-370.png`).
Holding a direction into an ooze keeps attacking: I lost 2 HP without seeing it happen,
and the HP came back on its own (1 HP every 24 turns).

**Seeing.** The lantern draws three bands of light and leaves a cool purple memory of
what it has touched. After a few rooms you have a readable map of the floor. Corridors
you have walked show as purple bands, rooms as dark speckle with purple walls.

**The stairs down** are a brown box with an orange frame pulsing around it. I took it for
a chest and walked into it to open it (`a/shot-1192.png`). Standing on it shows the "A"
prompt, so I soon worked it out, but the sprite should say "stairs".

**Floors.** Each floor has its own stone tint (clay, brick, bone, moss, gold) and a name
banner ("FLOOR B2 / THE CISTERNS"). The fade between floors is clean
(`a/strip-1340-1420.png`). By the time I had cleared one side room on B2 I held 4 potions
and 4 flasks at full health (`c/shot-1760.png`). Supplies are generous.

**Deeper (bot runs).** B3 to B5 add eyes, which glow, draw a dotted line of fire and fire
the next turn (a fair, readable telegraph), shades (only their eyes show at a distance,
and they drink 60 oil), husks that follow you anywhere, and erratic bats. B5 has two husks
guarding the relic. Taking the relic gives a white flash, a big shake, "THE VAULT STIRS.
RUN!" and faster music, and wraiths drift through the walls after you on every floor of
the climb. The climb is the real game: two of the four cautious deaths came on the way up
with the relic (`wraithdeath/strip-9700-9860.png`: 2 HP, no oil, radius-2 light, a wraith
on your back). The escape screen is a dawn scene with the hero holding the relic up,
a white flash in, the sun rising and the stats (`notes-win/shot-11440.png`).

**Wanting one more go:** yes. Each vault is different (eight title ticks, eight layouts),
a run takes 10 to 15 minutes, and the climb gives a good second act.

## Bugs

All reproduced. Severity: **minor** = wrong but harmless, **cosmetic** = looks wrong.

1. **Minor: a potion is used up at full health.** With HP full, B then A drinks a potion,
   shows "+0" and "YOU FEEL WHOLE AGAIN.", and the potion is gone. The menu does not
   gray it out or warn you. A newcomer who opens the menu to look at it can lose a potion.
   `--keys "0:- 60:A 61:- 130:B 131:- 140:A 141:-" --ticks 150 --watch hp,potions`
   gives `hp 10, potions 0` (it was 1 at tick 135).
2. **Minor: lamp oil is used up when the lantern is almost full.** At 395/400 oil, using
   a flask (worth 160) gives 4 and uses the flask.
   `--keys "0:- 60:A 61:- 128:RIGHT 129:- 136:RIGHT 137:- 144:RIGHT 145:- 152:RIGHT 153:- 160:DOWN 161:- 200:B 201:- 210:DOWN 211:- 220:A 221:-" --ticks 230 --watch oil,flasks`
   gives `oil 399, flasks 0` (at tick 199: `oil 395, flasks 1`).
3. **Cosmetic: "+1 HEART" runs into the floor number.** "THE DEEP HARDENS YOU. +1 HEART"
   is 30 characters (180 px, from x = 2). It runs under the "B3" at x = 178, so the line
   reads "+1 HEARB3" (`winshots/shot-3800.png`; `--text` sees "+1 HEAR").
   Reproduce with the maker's escape script:
   `--input win.txt --ticks 3800 --shot 3800 --text 3800` (`win.txt` is the script in
   `games/notes/deepvault.md`). The same happens on reaching B5.
4. **Cosmetic: the last message follows you to the next floor.** The message line is not
   cleared on the stairs, so B2 opens with "A FLASK OF LAMP OIL." in full colour under the
   new floor's banner (`a/strip-1340-1420.png`, ticks 1348 to 1400). B4 opens with "THE
   WRAITH CHILLS YOU." from B5 (`wraithdeath/strip-9700-9860.png`, tick 9780). The
   script is below; `--ticks 1360 --text 1360` shows `c7: A FLASK OF LAMP OIL.` on B2.
   <details><summary>to B2 (my hand play)</summary>

   ```input
   0:- 60:A 61:- 128:RIGHT 129:- 136:RIGHT 137:- 144:RIGHT 145:- 152:RIGHT 153:- 160:DOWN 161:- 168:LEFT 169:- 176:LEFT 177:- 184:LEFT 185:- 192:LEFT 193:- 200:LEFT 201:- 208:LEFT 209:- 216:UP 217:- 224:UP 225:- 232:UP 233:- 240:DOWN 310:- 314:LEFT 315:- 322:LEFT 323:- 330:LEFT 331:- 338:LEFT 339:- 346:UP 347:- 354:LEFT 394:- 398:LEFT 399:- 406:LEFT 407:- 414:DOWN 415:- 422:DOWN 423:- 430:LEFT 450:- 454:UP 484:- 488:DOWN 489:- 496:DOWN 497:- 504:RIGHT 548:- 552:RIGHT 553:- 560:RIGHT 561:- 568:RIGHT 569:- 576:UP 636:- 640:RIGHT 641:- 648:RIGHT 649:- 656:UP 716:- 720:DOWN 721:- 728:LEFT 808:- 812:LEFT 912:- 916:UP 917:- 924:UP 925:- 932:UP 933:- 940:LEFT 941:- 948:UP 949:- 956:LEFT 996:- 1000:RIGHT 1001:- 1008:RIGHT 1009:- 1016:RIGHT 1017:- 1024:UP 1084:- 1088:LEFT 1168:- 1172:LEFT 1173:- 1210:LEFT 1211:- 1248:RIGHT 1249:- 1256:RIGHT 1257:- 1264:RIGHT 1265:- 1272:UP 1273:- 1280:UP 1281:- 1288:DOWN 1289:- 1296:DOWN 1297:- 1304:LEFT 1305:- 1312:LEFT 1313:- 1320:LEFT 1321:- 1328:A 1329:-
   ```
   </details>

No faults in about 470,000 ticks of play (nine 20,000-tick random runs, one 30,000-tick
pacing run, 16 bot runs, the notes' scripts). No tick lagged. No out-of-bounds index
showed up, and I found none in the source.

## Unclear, unfair, dull or ugly

- **Unclear: the down stairs look like a crate** (`a/shot-1192.png`, `a/shot-1230.png`).
  The up stair is a striped stepped cone and the daylight stair has a light shaft, but the
  way down is a closed brown box. Draw steps going down into a dark hole.
- **Ugly: the bat is hard to see.** It is dark purple (colours 2 and 3) and only shows in
  the light, so at the edge of the pool it almost vanishes
  (`bat/strip-6200-6296.png`, ticks 6232 to 6264). The shade being hard to see is the
  point; the bat being hard to see is not.
- **Dull and unfair the easy way: darkness has no teeth.** `light_radius()` drops to 2 at
  0 oil and nothing else changes: you keep regenerating, monsters do not get stronger,
  and waiting is free. Pacing back and forth on B1 for 30,000 ticks put the light out
  around tick 3,000 (turn about 420), and the run ended at turn 4,268 with 10/10 HP. Make
  that run with `node -e 'let o=["0:-","60:A","61:-"];for(let t=130;t<30000;t+=120){o.push(t+":LEFT",(t+60)+":RIGHT")}console.log(o.join(" "))' > pace.txt`
  and then `--input pace.txt --ticks 30000 --watch oil,hp,turns` (`pace/strip-0-30000.png`).
  Two of the bot's four escapes finished with 0 oil. The pitch says "before the dark
  drinks your light", but the dark never drinks anything.
- **Dull: supplies pile up.** I had 4 potions and 4 flasks on B2. The bot's escape held 6
  potions on reaching B5. With 1 HP back every 24 turns and holding A to wait, a careful
  player can heal to full before every fight. Choices like "drink now or later" only
  start to matter on B5.
- **A little busy:** damage numbers, "+gold", "!" and the eye's line can stack in one
  tile's space (`winshots/shot-6550.png`: "4", "3", "+17", two "!" at once). It reads,
  but only just.
- **The win sun** is two discs, and the inner one is the same cream as the sky band
  behind it, so it reads as a ring rather than a sun (`notes-win/shot-11440.png`).
- **Low-HP warning** blinks every heart to empty, not just the remaining ones
  (`wraithdeath/strip-9700-9860.png`). It works as an alarm, but for half the time the
  HUD says you have nothing left.

## The brief's bar

| Item | Met? | Evidence |
|---|---|---|
| Title: drawn name, how to play, saved records, PRESS A / START | yes | block lettering lit by the lantern; START at tick 60 starts the game (`probe-start/shot-130.png`) |
| Clear goal, rising challenge, feedback | yes | monsters per floor 4/6/8/9/10, new kinds from B2 and B3, relic guards, wraiths on the climb; messages, numbers, bursts and sounds on every action |
| Ending: result, `save()`, back to title | yes | death panel names the killer, floor, gold, turns, score and NEW BEST; win screen likewise; A returns to the title after 1.5 s |
| Best score survives a restart | yes | after `win.txt` with `--save`, a fresh run's title shows BEST 2109, DEEPEST B5, ESCAPES 1 (save `[2109,5,1,…]`); after `death.txt`: 119, B1, 0 |
| Art: own sprites, tile map, deliberate palette, contrast, animation | mostly | 41 sprites, lit/dim/memory variants made at power-on, a floor tint per depth, 2-frame animation on every actor; the bat is low-contrast and the down stairs read as a crate |
| Sound: ≥4 effects, looping song of ≥4 patterns | yes | 21 effects (patterns 24-44); songs 0 (title, 10.7 s), 1 (vault, 12.8 s) and 2 (escape, 6.4 s), all in D minor, channel 3 left free; `lantern sound` has no warnings |
| Feel: fix motion, easing, shake, particles, palette, freeze, transitions | yes | eased actors and camera, shake on hits, freeze of 4 frames on a kill, 8 on the relic and 20 on death, red hurt flash, white flare flash, fades between floors, a red fade on death |
| Fairness: same-frame input, kind hitboxes, first 30 s teach | yes | input is buffered during the step animation; it is a grid game, so hitboxes do not apply; the first room teaches pick-ups, and "A RED POTION. B TO USE." teaches the menu |
| d-pad/A/B/START; START pauses | yes | the pause shows the controls |
| 60 fps within budget | yes | profile of the 11,500-tick escape: average 8.7%, peak 37.4% on tick 8129, no lag |
| No faults | yes | none in about 470,000 ticks |
| `srand(frame())` at the title, deterministic | yes | verify: "two runs identical" |
| `lantern verify` | yes | "meets the library bar" |

## The maker's notes, checked

- `death.txt`: dies at tick 1208 on B1, killed by an ooze; the panel says "SLAIN BY OOZE
  ON B1", score 119 (`notes-death/shot-1390.png`). **Works.**
- `win.txt`: escapes at tick 11298. B2/B3/B4/B5 are reached when the notes say, and the
  "PRESS A" on the win screen blinks from tick 11390 on (`notes-win2/strip-11300-11800.png`).
  **Works.**
- The bot, saved as `out/playtest/deepvault/bot.mjs` with its import path changed, runs as
  described. `--careless --stop dead` and `--stop win` behave as documented.
- The globals table matches the source. One thing is missing: the notes never mention
  that HP regenerates (`regen_t`, 1 HP every 24 turns). That matters for balance and for
  anyone reading a `--watch hp` trace.

## Scores

| | Score | Why |
|---|---|---|
| Clarity | 4 | the goal and buttons are on the title; messages explain pick-ups and the eye; the down stairs look like a crate, and bump-to-attack is never said |
| Feel | 4 | the hold-to-walk rhythm, easing, freeze frames and shake all work; it is turn-based, so "feel" is about pacing, and that is good |
| Fairness | 4 | sleeping monsters, the eye's telegraph, potions you are told about; the wasted-potion trap hurts newcomers, and wraiths in radius-2 darkness are harsh but fair |
| Looks | 4 | lantern bands and the memory map look good, the floor tints and the title and win scenes are lovely; the bat's contrast, the stair sprite and the overlapping message cost a point |
| Sound | 4 | 21 effects that fit their events (short pick-ups, falling death motif), three songs in one key, and an urgent escape theme; the escape loop is only 6.4 s with two alternating rows, and it plays through a long climb |
| Depth | 3 | seven monsters that want different answers, an oil economy and a climb back up; but darkness has no cost, regeneration plus waiting makes healing free, and supplies pile up |

## Changes that would most improve it, in order

1. **Give darkness teeth.** For example: no HP regeneration while the oil is at 0; or
   sleeping monsters wake when you are in the dark nearby; or the dark itself costs 1 HP
   every N turns. Then oil really is the clock the pitch promises, and flasks become a
   real choice.
2. **Do not use up items that do nothing.** Refuse a potion at full HP ("YOU ARE WHOLE.")
   and a flask when the lantern is nearly full, or gray them out in the menu.
3. **Fit the "+1 HEART" message** in 29 characters ("YOU FEEL HARDIER. +1 HEART"), or
   stop drawing the floor number while a long message shows.
4. **Clear the message line** on the stairs, so each floor opens with its name and not
   the last floor's news.
5. **Redraw the down stairs** as steps into a dark hole, in the same family as the up stair.
6. **Lighten the bat** by one or two steps of the ramp (or give it a light outline) so it
   reads at the edge of the light.
7. **Tighten supplies**: one potion fewer per floor, or a cap of three, so drinking is a
   decision before B5.
8. **Lengthen the escape song** to four different rows, since it plays for the whole
   30 to 60 s climb.
9. **Say "BUMP TO FIGHT"** somewhere on the title or the pause screen.
10. Small things: make the win sun a solid disc; blink only the hearts that are left at
    low HP; mention HP regeneration in the notes.
