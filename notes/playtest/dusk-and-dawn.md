# Playtest: Dusk & Dawn (`games/dusk-and-dawn.lantern`)

Playtest report by someone who did not make the game. All tick numbers are
`lantern run` ticks (a shot "at N" is the screen after N ticks). Every script in this
report was run, and it gave the result described. I read the maker's notes and the
source only after I had finished playing (see the last section).

**Verdict: ship.** It is the most finished launch cart I have tested. The rules are
right (I checked 120+ computer replies against my own rules engine), it never faulted
or lagged in about 200,000 ticks, and it gives feedback for everything you do. The
three opponents form a real difficulty ladder. None of the problems below breaks a
game. The biggest weakness is replay value at the top: BLAZE has no randomness, so
once you beat it you can win the same way every time.

## How I tested

- **As a newcomer**: I watched the idle title for 20 seconds, pressed A, and looked at
  frame-by-frame strips of the first move, the first computer reply, an illegal press
  and the pause menu.
- **To get good**: I wrote a bot (`out/playtest/dusk-and-dawn/bot.mjs`, scratch) that
  plays from the **screen only**. It reads the 8 × 8 board and the cursor bracket from
  the presented frame, and the panel text with `screenText`. It never reads the game's
  globals. It steers the cursor one press at a time (closed loop) and records an
  ordinary input script. It can play in several styles:
  - *search*: alpha-beta at depth 2, 3 or 4 with the textbook square weights and
    mobility. This is the cautious, good player.
  - *greedy*: takes the most discs now. This is the reckless beginner.
  - *worst*: takes the fewest discs now.
  - *random*.
  - *scripted*: plays a fixed list of moves, used in friend mode to force a pass and
    a wipeout.
- **Games played to the end** (each about 4,500–6,000 ticks): 21 full games. They
  cover all three opponents, both sides, friend mode, a pass, a 13–0 wipeout, a win and
  a loss against each strength, and a replay of a won BLAZE game with different timing.
  That is well over an hour of game time.
- **Rules check**: in four more games (GLIMMER with search, EMBER with random play,
  BLAZE with greedy play and with search) the bot checked each computer reply. The board
  after the reply must be reachable from the board after my move through one or more
  legal computer moves. Result: 0 violations in 121 replies. (A first version raised
  false alarms because it read the board during the cursor slide. See bug 1.)
- **Breaking it**: all seven buttons held from power-on and from the first move
  (3,000 ticks); a 20,000-tick random mash of all buttons; 20,000 idle ticks on the
  title, in a game against GLIMMER, and as Dawn against BLAZE; the cursor pushed
  against every edge, with presses and with held directions; A+B and A+START on the
  same tick; B during the flip animation, during computer thinking, after a pass, past
  the start of the game and during counting; START during thinking, during animations,
  on the pass banner, during counting and on the results screen; QUIT from the pause
  menu; and save files filled with 0xFF, with 0x7FFFFFFF and with −5.
- **Profile**: `lantern profile` over a whole BLAZE game (6,200 ticks).
- **Sound**: `lantern sound`, a log of every `sfx`/`music` call per event (I wrapped
  `apu.play`), and the loudness per second of recorded WAVs.

## What playing it was like

The title is lovely. Big two-tone lettering for DUSK and DAWN sits over a sky that
drifts from day to night and back on a ~16 s cycle, with the sun and moon crossing it
(strip `0:1200:60`; shots at ticks 30 and 200). "TRAP THEIR DISCS TO TURN THEM", the
opponent row, the side row, the record and a blinking PRESS A are all readable. Within
ten seconds I knew what to do. If you already know the disc-flipping genre, the
one-liner is all you need. If you don't, the first board teaches it without words:

- The cursor starts on a legal square.
- Every legal square carries a small dot in your colour.
- The square under the cursor shows a see-through disc.
- The discs that would turn get a dark centre mark.
- An illegal square turns the bracket red. Pressing A there shakes the bracket and
  buzzes (illegal script below, ticks 156–164).

That covers the "first thirty seconds teach without text" bar.

Placing a disc feels good. The disc drops in with a thump and dust. The captured
discs flip edge-on in a ripple, with tick sounds that climb in pitch, and the panel
shows `TURNED +n` while the counter pops (strip `150:330:6` of the second script below,
ticks 156–180). A capture of five or more adds a white palette flash and a shake
(tick 1342 of my GLIMMER game). A corner gets its own arpeggio. While the computer
thinks, THINKING bobs letter by letter in the panel and a see-through gold disc wanders
over the squares it is weighing. BLAZE also shows `AHEAD: n` as it deepens from 1 to 4
in the opening. That is a great touch: you can watch it think.

Turns flow well. GLIMMER and EMBER answer in about 0.6–1 s; BLAZE takes 1–2.3 s
(timeline of the BLAZE game: thinking from tick 128 to 186, 286–328, 408–546, 640–778).
With animations, a full game took my bot 80–100 s; a human will take a few minutes. At
the end the board is counted row by row while the panel numbers climb. Then the
winner's sky floods the window and the result appears in big letters: YOU WIN, YOU
LOSE, or DUSK WINS / DAWN WINS in friend mode, with the score, the wins against that
opponent and a blinking NEW BEST +m. Fireworks play in the winner's colours.

As a player I was most impressed by the difficulty ladder. My results:

| my player → | GLIMMER | EMBER | BLAZE |
|---|---|---|---|
| random | lost 30–34 | — | — |
| greedy (most discs now) | lost 30–34 | lost 17–47 | lost 16–48 |
| fewest discs now | **won 39–25** | — | lost 8–56 |
| 2-ply positional | **won 44–20** | **won 45–19** | lost 10–54 |
| 3-ply, playing Dawn | — | **won 47–17** | — |
| 4-ply positional + mobility | **won 45–19** | **won 40–23** | **won 36–28** |

GLIMMER beats random play narrowly and loses to anything with a plan, which is right
for a beginner. EMBER punishes greed hard. BLAZE crushes a 2-ply player and loses
narrowly to my 4-ply one, so it is a real final boss for a human. The gap between EMBER
and BLAZE is large. Some players will stall on EMBER and then be flattened by BLAZE.

## Bugs

No faults, no lag and no rule errors anywhere. Everything below is cosmetic or a
design gap.

### 1. Low (cosmetic): the cursor's see-through disc is drawn over occupied squares while the cursor slides

At the start of each of your turns the cursor jumps to a suggested legal square, and it
slides there over about 6 frames. The see-through disc and the white "legal" bracket are
drawn at the sliding position. For two or three frames they sit on top of real discs.
In the script below the ghost covers your own disc on c4 at tick 255. At tick 256 it
covers the computer's just-placed gold disc on c3. Hatched like that, the new gold disc
looks like the computer's "thinking" preview, so for a moment it seems the computer has
not really moved. The same happens whenever you slide the cursor across discs toward a
legal square.

```
0:- 60:A 62:- 150:A 152:-
```
`lantern run games/dusk-and-dawn.lantern --keys "<above>" --strip 252:263:1` (ticks 255–257).

Cause (found later in the source): `draw_cursor` checks legality at the target square
`legal[sq_of(cur_r, cur_c)]` but draws at the eased `cur_x/cur_y`. Drawing the ghost
only once the slide has nearly settled, or always at the target cell, would fix it.

### 2. Low: save data is trusted without checks

The opponent slot is clamped (an unknown value selects BLAZE), but wins, games played
and best margin are printed as loaded.

- A 64-byte save of `0xFF` shows "WON -1 OF -1" on the title.
- A save of all `0x7FFFFFFF` prints a record line that runs off both edges of the
  screen (`483647 OF 2147483647 BEST + 214…`).

To reproduce, write the file
`python3 -c "open('/tmp/ff.save','wb').write(b'\xff'*64)"`, then run
`lantern run games/dusk-and-dawn.lantern --save /tmp/ff.save --ticks 60 --text 30`.
This cannot happen through play, but one bad battery file makes the title look broken.
Clamp the values to 0–999 when loading them.

### 3. Low (design): the record can be kept clean

- **QUIT GAME** from the pause menu plays the loss sound but records nothing: it adds
  no game played and no loss. Script: `0:- 60:A 61:- 120:START 121:- 130:DOWN 131:- 136:DOWN 137:- 142:A 143:-`
  with `--save`; afterwards the save is still `0,0,0…` and the title still says
  "WON 0 OF 0".
- **Undo** against the computer is unlimited. A win reached by undoing every mistake
  counts the same as a clean one.

Both are reasonable for a casual game, but together they make "WON w OF p" less
honest than it looks. One option is to count a quit as a game played. Another is to mark
games that used undo.

### 4. Medium (depth): BLAZE plays the same game every time

BLAZE has no noise (`cpu_noise = 0`), and its time-sliced search is counted in work
units, not wall time. So the same moves from you always get the same replies, whatever
your timing. I replayed my 36–28 win with the title press moved from tick 60 to 400 and
slower cursor movement (5 → 9 ticks between presses). The game was identical move for
move, and I won 36–28 again. Once you have one winning line against BLAZE, you can
repeat it forever and farm the "best margin" record. GLIMMER and EMBER do vary, because
their noise is seeded by `srand(frame())`.

### 5. Nit (found by reading the source, not by play): a draw plays the win jingle

`finish_game` plays `sfx(29)` (the win jingle) for a draw against the computer, because
of the `else` branch on line 934. I could not reach a draw by play in the time I had.

## Unclear, unfair, dull or ugly

- **Which opponent is easy?** The title says GLIMMER, EMBER and BLAZE with no strength
  shown (shot at tick 100 of `0:- 40:RIGHT 41:- 50:RIGHT 51:- 60:DOWN 61:- 70:RIGHT 71:-`).
  The fire-intensity names hint at the order, but a newcomer can easily start on BLAZE
  by accident. If the save is ever invalid, BLAZE is also the fallback default. Pips or
  a word ("GENTLE / STEADY / FIERCE") would fix it.
- **Dusk discs are low in contrast.** The disc body (palette 1) against the board
  (13) is 1.96:1, and its lavender rim (3) is only 1.61:1. Gold discs are 5.6:1. The
  moon glyph (8.8:1 against the body) is what makes Dusk discs readable. On a busy
  midgame board (2× shot at tick 3300 of my BLAZE game) they read, but the gold side
  jumps out and the player's default side recedes. This is a deliberate night/day look,
  but a slightly lighter rim would help.
- **The music loops a lot.** There is one tune, "Two Skies" in D minor. The game song is
  the title song with a 9.6 s intro of bass and arpeggio, so the melody returns every
  19.2 s across a game that lasts minutes. The results screen is silent after the
  jingle until you leave (17 s of silence at ticks 4972–6010 of my GLIMMER win). It is
  a good tune and the patterns raise no warnings, but it will wear thin over a session.
- **B does nothing while the computer thinks.** You have to wait for the computer to
  finish before you can take back a move you regret at once. The game ignores it
  quietly, which is safe, but some players will press B twice and undo two turns.
- **The pass banner covers rows 4–5 of the board** for 1.7 s (pass script, ticks
  596–692). A skips it after 20 frames, so this is fine.
- Nothing struck me as ugly. The title's "&" glyph is the weakest piece of lettering
  (it reads as a lumpy 8 at a glance), and the title moon drifts across the DUSK
  lettering around ticks 540–720.

## The brief's bar, item by item

| Item | Met? | Evidence |
|---|---|---|
| Title: name in big lettering | yes | Two-colour block lettering over an animated sky (ticks 30, 200) |
| Title: one-line how to play | yes | "TRAP THEIR DISCS TO TURN THEM" |
| Title: best/progress from save | yes | "WON 1 OF 1  BEST +26" per opponent; survives a restart with `--save` (checked) |
| Title: PRESS A, START works | yes | Both start the game (`0:- 60:START` works) |
| Clear goal | yes | Discs and counts always visible; hint dots |
| Rising challenge | yes | Three designed strengths with real gaps (table above) |
| Feedback for everything | yes | Cursor tick, illegal buzz and shake, drop, flip ripple, big-capture flash, corner arpeggio, pass chime, undo sound |
| Ending, result, save(), back to title | yes | Results screen; wins, played and best margin saved; A or START returns to the title |
| Own sprites, deliberate palette, animation | yes | 45 sprites: four-stage flips for each side, ghosts, sun and moon; a disciplined palette. No tile map, which suits a board game |
| Contrast of what matters | mostly | Dusk discs only 1.96:1 against the board (see above) |
| ≥4 sound effects, looping music ≥4 patterns | yes | 14 effects (patterns 20–33); song 1 has 8 rows over 12 patterns |
| Feel: easing, shake, particles, flashes, transitions | yes | Eased cursor, drop shake, palette flash, dust and fireworks, fades between screens |
| Controls respond on the press frame | yes | Cursor starts moving on the frame after the press (strip `99:110:1` of `0:- 60:A 61:- 100:DOWN 101:-`) |
| First 30 s teach without text | yes | Hints, ghost, would-flip marks, red cursor |
| START pauses | yes | RESUME / HINTS / QUIT GAME; pausing freezes the computer's search |
| 60 fps within budget | yes | No lag in any run; in-game peak 192,584 cycles (38.5%) at tick 4,558 of a BLAZE game; 42.1% only on tick 0 |
| No faults | yes | None in about 200,000 ticks, including mash, hold-all and 20,000-tick idles |
| Deterministic, `srand(frame())` | yes | `verify` reports two identical runs; `srand(frame())` on start |
| Original | yes | Classic public-domain rules as the roster asks; own name, theme, art and music |
| `verify` | yes | "meets the library bar", 100% frames, poster (tick 2790) is a good mid-game frame |

## The maker's notes and scripts

I read `games/notes/dusk-and-dawn.md` and the source only after playing. Every script
in the notes works exactly as described:

- The title and menu script ends on BLAZE / Dawn, then goes back to GLIMMER.
- The illegal, undo, pause and hints script gives a red cursor at 212, is back at the
  start at 245, paused at 275 and has hints off at 310.
- The BLAZE win as Dawn gives the results screen at 5719, 30–34.
- The GLIMMER win gives a pass at 4215 (DAWN PASSES) and results at 4445, 39–25.
- The BLAZE loss gives a pass at 4800 (DUSK PASSES) and results at 5056, 2–61.
- Two players gives results at 3869, 25–39.

The notes are honest. "BLAZE is strong for a casual player but not for an expert" is
what I found. Their sound map, their save-slot table and the behaviour of A on the pass
banner all match what I observed.

Things I could not reach by playing, and checked in the source instead:

- The draw ("A DRAW" exists, but the win jingle plays; bug 5).
- History capacity: 64 entries, which is enough for 60 moves.
- The undo walks back to your last human turn even when you had to pass. I tested undo
  after a pass in friend mode, and it steps back one ply each time, correctly (ticks
  720–840 of the pass script with `720:B 721:- 780:B 781:- 840:B 841:-` added).

Two scripts I made that are worth keeping:

```
# friend mode: forced pass, "DUSK HAS NO MOVE / DAWN PLAYS AGAIN" at ticks 590-692
0:- 40:LEFT 41:- 70:A 71:- 84:UP 85:- 90:RIGHT 91:- 100:A 101:- 142:A 143:- 184:A 185:- 226:A 227:- 268:DOWN 269:- 278:DOWN 279:- 284:DOWN 285:- 290:DOWN 291:- 308:RIGHT 309:- 314:RIGHT 315:- 320:RIGHT 321:- 338:RIGHT 339:- 344:A 345:- 398:UP 399:- 404:LEFT 405:- 410:LEFT 411:- 420:LEFT 421:- 426:LEFT 427:- 432:LEFT 433:- 438:A 439:- 476:UP 477:- 482:A 483:- 548:RIGHT 549:- 554:A 555:-
```

```
# friend mode: 9-move wipeout, counting then "DUSK WINS 13 - 0" at tick 760
0:- 40:LEFT 41:- 70:A 71:- 84:UP 85:- 90:RIGHT 91:- 100:A 101:- 142:A 143:- 184:A 185:- 226:RIGHT 227:- 248:RIGHT 249:- 254:A 255:- 308:RIGHT 309:- 314:A 315:- 356:DOWN 357:- 366:DOWN 367:- 372:DOWN 373:- 378:DOWN 379:- 396:DOWN 397:- 402:A 403:- 456:DOWN 457:- 462:RIGHT 463:- 468:A 469:- 522:UP 523:- 528:UP 529:- 534:UP 535:- 540:UP 541:- 546:RIGHT 547:- 552:RIGHT 553:- 558:A 559:- 608:DOWN 609:- 614:A 615:-
```

## Scores

| | Score | Why |
|---|---|---|
| Clarity | 4 | Excellent teaching on the board; opponent strength not shown on the title |
| Feel | 5 | Eased cursor, drop, flip ripple, flashes, shake, counting; instant response |
| Fairness | 5 | Legal-move hints, flip preview, undo, rules verified, no hidden information |
| Looks | 4 | Cohesive and charming; Dusk discs low in contrast; brief ghost-over-disc glitch |
| Sound | 4 | 14 well-matched effects, good tune; one tune for everything, silent results screen |
| Depth | 4 | Three well-spaced AIs plus a friend mode; BLAZE is deterministic, so wins can be replayed |

## Changes that would most improve it, ranked

1. **Give BLAZE some variety.** Break ties at random among root moves within a few
   points of the best (seeded by `srand(frame())`), or pick a random first reply in the
   opening. Then a known winning line cannot be replayed and the best-margin record
   cannot be farmed.
2. **Show each opponent's strength on the title**, for example 1–3 flame pips or a word
   next to GLIMMER, EMBER and BLAZE. Consider an in-between step, or a hint that BLAZE
   is a big jump from EMBER.
3. **Fix the cursor ghost**: draw the see-through disc and the white bracket only once
   the slide is within a pixel or two of the target square.
4. **Lift the Dusk discs' contrast** against the teal board: a lighter rim, or a
   slightly lighter body.
5. **More music**: a second in-game tune or a night/day variation that follows the
   lead (the sky already does), and a quiet loop on the results screen.
6. **Clamp saved wins, played and best to 0–999 on load.**
7. **Make the record honest**: count QUIT GAME against the computer as a game played,
   and optionally mark games won with undo.
8. Smaller things: a distinct draw jingle; let B during the computer's thinking cancel
   it and undo.
