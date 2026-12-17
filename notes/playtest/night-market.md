# Playtest: Night Market

Tester: fresh eyes, headless (`lantern run` scripts, filmstrips, `--text`, `--dump`, the
profile, `lantern sound`, a WAV level trace). I played it first and read
`games/notes/night-market.md` and the source only at the end.

**Verdict: ship, after the small fixes below.** No faults, no lag, every screen of the
brief is there and looks good. What holds it back is balance (nights 1–3 are far too
easy, night 5 is a coin toss) and a few readability rough edges, not broken code.

## How I played

- **Newcomer**: title only, then the first moves by hand.
- **A player that reads the screen**: a bot (kept in `out/playtest/night-market/tools/`,
  not committed) that sees *only pixels*. It reads the lantern colours off the screen,
  finds the cursor by its corner sprites, picks a swap, walks there and presses A plus a
  direction. Five styles: `greedy` (longest line, prefer low rows), `bottom` (lowest row
  first), `cautious` (best line, then waits 1 s), `first` (top-left-most move), `slowpoke`
  (waits 4 s, like someone thinking hard). None of them aims for specials on purpose.
- **Button mashing**: 20,000 ticks of random d-pad/A/B presses (no START).
- **Idle**, **holding every button**, **pausing at awkward moments** (TIME! banner,
  tally, board drop-in, mid-cascade), **acting mid-cascade**, **edges with a lantern
  lifted**, **runs of 20,000–24,000 ticks**, **save file across restarts**.

That is well over five minutes of game time: each full run is 5 × 60 s plus screens,
and I ran eight of them.

## What playing it was like

The title tells you exactly what to do: "LINE UP 3 LANTERNS OF A COLOUR / A GRAB
D-PAD SWAP / PRESS A". START also starts. Ten seconds is plenty. On the first board two
lanterns glow and lean together after 1.5 s (tick ~200 from `0:- 60:A 62:-`), so the
first move teaches itself. Lifting turns the cursor gold, with arrows only toward
neighbours you can push into (at an edge the missing arrow tells you why nothing
happens). A swap that makes no line slides back with a bonk. Lines flash white, puff into
little sky lanterns that rise over the awning, and the chain banner and rising chimes
count the cascade up. Sparkler and festival lanterns hit hard: shake, freeze frame,
light beams, a whole-screen flash (greedy run, tick 4957: three sparklers chain and wipe
most of the board for +2,790). The candle burning down beside the TIME counter is a
lovely timer. The night tally counts up, and both endings ("CLOSED" with an unlit
garland, "DAWN" with the sun coming up) feel finished.

Then the shape of the run shows. Nights 1–2 (five colours) cascade constantly, and any
competent player sells 5–8× the goal. Random mashing clears night 1. Nights 3–5 (six
colours) slow right down, and night 5 is decided by whether a festival lantern happens
to show up.

| Style | N1 (1500) | N2 (2500) | N3 (2800) | N4 (3500) | N5 (4200) | Result |
|---|---|---|---|---|---|---|
| greedy | 11360 | 13910 | 9270 | 4770 | **4180** | closed on night 5, short by 20 |
| bottom | 9340 | 8090 | 4380 | 5760 | 5120 | DAWN, 32690 |
| cautious (1 s/move) | 11660 | 5090 | 3230 | 4390 | 2370 | closed on night 5 |
| first-found | 3930 | 5360 | 2810 | 840 | – | closed on night 4 |
| slowpoke (4 s/move) | 1760 | 570 | – | – | – | closed on night 2 |
| button mashing | 4850 | 450 | – | – | – | closed on night 2 |

(Tallies read off the screen. The maker's own scripts give the same picture: their win
run makes 12330/17470 on nights 1–2, then 4970/6370/8960.)

## Bugs

No faults in any run: 24,000 ticks greedy, 20,000 ticks mashing, all styles; frames on
100% of ticks; `lantern verify` passes.

### B1 (minor, misleading): the outgoing tally shows the *next* night, and after night 4 says "ALL NIGHTS SOLD!"

`update_tally` does `night += 1` when A is pressed, but the tally box keeps drawing for
the 12-frame fade-out with the new value. Passing night 1, the fading box says "NIGHT 2
OVER". Passing **night 4**, it says **"NIGHT 5 OVER … GOAL 3500 … ALL NIGHTS SOLD!"**
(`night >= NIGHTS` is now true), a false victory message for 12 frames. On the real win
it says "NIGHT 6 OVER" in a five-night game. The HUD's NIGHT number and pips change too.

Reproduce with the maker's **Win** script from `games/notes/night-market.md`:

```
lantern run games/night-market.lantern --input win.txt --ticks 16095 --text 16079,16085 --shot 16085
# 16079: NIGHT 4 OVER … GOAL REACHED!     16085: NIGHT 5 OVER … ALL NIGHTS SOLD!
lantern run games/night-market.lantern --input win.txt --ticks 20053 --text 20041   # NIGHT 6 OVER
```

Fix: keep the finished night number for the tally (e.g. increment `night` in
`enter(S_PLAY)`, or draw `tally_night`).

### B2 (minor, feel): A pressed during a cascade is dropped, and the swap direction then moves the cursor

A pressed while the board moves is kept for only 10 frames (`a_buf`). A cascade lasts
60–130 frames, so a quick player's "A, DOWN" mid-cascade loses the A, and the DOWN moves
the cursor a cell. Their next A then lifts the wrong lantern. Nothing on screen says the
A was ignored (no sound, no gold flash).

```
0:- 60:A 62:- 200:LEFT 202:- 206:LEFT 208:- 212:UP 214:- 218:UP 220:- 224:A 226:- 230:DOWN 232:- 260:RIGHT 262:- 280:A 282:- 284:DOWN 286:-
```
`--strip 278:296:2`: no gold cursor or arrows after the A at 280. The cursor steps down a
row at 284–288, and the cascade runs on to ~360.

Fix: keep `a_buf` alive until the board settles (or for the length of a cascade), or
let a lifted lantern stay lifted through the cascade and resolve the push once idle.

### B3 (minor, clarity): the CHAIN banner and +points pop-ups are drawn over the cursor

`draw_play` draws the banner after `draw_cursor`, and the banner is a 66×15 solid box
across board rows 2–3, columns 1–5. It stays 50 frames, well after the board settles, and
hides the lanterns and the cursor under it while you plan the next move.

- Same script as B2, `--strip 278:296:2`: the cursor at row 2 is completely hidden under
  "CHAIN x2" (ticks 278–284).
- Maker's Win script, `--shot 8400`: "CHAIN x2" covers four lanterns, and "+160" sits on
  the cursor bracket.
- `0:- 60:A 62:- 200:LEFT 202:- 206:LEFT 208:- 212:UP 214:- 218:UP 220:- 224:A 226:- 230:DOWN 232:-`
  `--shot 360`: the board is settled but "CHAIN x4" still covers cells.

Fix: draw the banner in the HUD column or the awning strip, or make it a one-line
outlined text without the filled box, and draw the cursor last.

### B4 (cosmetic): after an invalid swap the cursor stays on the neighbour

The pushed lantern bounces back, but the cursor stays on the cell it was pushed into
(`on_dir` moves the cursor before the swap is tested). A newcomer who tries again
expects to be on their lantern.
`0:- 60:A 62:- 200:A 202:- 206:RIGHT 208:-`, `--strip 204:240:3`: the orange lantern
returns to column 3, and the cursor ends on the blue one in column 4.

## Unclear, unfair, dull or ugly

- **Difficulty curve: flat, then a cliff, then luck** (fairness, depth). See the table.
  Night 1 is passed by random mashing (`mash` run: 4,850 of 1,500). Nights 1–3 are 3–8×
  the goal for any player who moves steadily. Night 5 at 4,200 sits right on what a good
  non-special player gets (4,180 / 5,120 / 2,370), so the last night is decided by luck.
  The maker's notes admit this ("the same player can pass night 4 by a mile one run and
  miss it the next").
- **The purple box lantern is dark on dark** (clarity, looks). Its body is colour 2
  (dusk), and the cell background is plum/night: about 1.5:1 contrast against plum. It
  reads by its pale inner panel, not its colour, and is the weakest lantern from night 3
  on. Maker's Win script `--shot 8400` (night 3).
- **Whole-screen white flash** (looks, comfort). Festivals and blasts lift mean screen
  brightness from about 71 to 180 (of 255) in one frame, hold for 9 frames, then fade
  (maker's "First moves" script, ticks 228–244). Over a full greedy run there are 43 such
  jumps, the closest 21 ticks apart (just under 3 a second). Not over the usual 3-per-second
  line, but close. A softer flash, or one limited to the board, would be kinder.
- **Pausing leaves the board fully visible** (fairness). The PAUSED box covers only the
  middle of the board, so a player can pause and plan moves while the clock is stopped.
  `0:- 60:A 62:- 245:START 246:- 500:START 501:-`, `--shot 300`.
- **Music is one 8.5 s loop** (sound). Four patterns of 128 ticks, the same song on the
  title, in play and after the tally. Over a 5½-minute run it repeats about 40 times. It
  rests during pause and the tally (WAV level trace drops to ~0 at the end of night 1),
  which helps.
- **A popped "+90" at the left edge** clips into the board frame (poster tick 674 from
  `--demo`).
- **The title's best line mixes two runs**: "BEST 43490 NIGHT 5" can pair a score from one
  run with a night reached in another. Minor; label it "FURTHEST" or store them as a pair.

Checked and fine:
- Timer runs out mid-cascade: the cascade finishes and still scores; TIME! comes once
  the board rests (greedy run, ticks 3720–3744).
- START during the TIME! banner or the tally is ignored. START during the board
  drop-in pauses cleanly.
- Holding every button from power-on stays on the title (edge-triggered). Holding them
  in play just pauses.
- A lifted lantern pushed off the edge gives a bonk and a nudge, and stays lifted. B or
  A puts it down.
- Cursor taps 2 ticks apart are all honoured. A held direction repeats after 14 frames.
- I never saw a reshuffle in about 2,000 moves. The code (`settle` → `find_move` →
  `shuffle_board`, 40 tries then a fresh board; the clock is stopped during the drop-in)
  looks right. I could not force it by playing.

## Performance

`lantern profile` over a 24,000-tick greedy game: average 6.6% of the budget, peak 59.5%
(tick 4971, the board-wipe cascade). No lag, 24,000/24,000 frames. Drawing is 82% of the
cost (54 lantern sprites a frame).

## Save

`--save` file after a full run holds `[43490, 5, 0…]`. The next power-on shows "BEST 43490
NIGHT 5". A later lower-scoring win keeps 43490 and records night 6 ("DAWN!" on the title).
Best score survives a restart.

## The brief's bar

| Item | Met? | Notes |
|---|---|---|
| Title: logo, how to play, best, PRESS A / START | Yes | Big gradient lettering and a garland. The best line appears once something is saved. |
| Clear goal, rising challenge, feedback | Partly | Goal and feedback are excellent. The challenge rises unevenly (see the curve). |
| Ending, saved best, back to title | Yes | CLOSED and DAWN screens, NEW BEST!, save works. |
| Art: own sprites, deliberate palette, contrast, animation | Yes, one weak spot | Purple lantern has low contrast. |
| Sound: ≥4 effects, ≥4-pattern loop | Yes | 20 effects, song of 4 rows (8 patterns, 3 channels). Short loop. |
| Feel: fix, easing, shake, particles, palette, freeze, transitions | Yes | All of them, used well. |
| Fairness: same-frame response, teaches without text | Mostly | Cursor responds at once. A mid-cascade is dropped (B2). The hint teaches the first move. |
| 60 fps in budget | Yes | Peak 59.5%. |
| No faults | Yes | 20k mash, 24k greedy. |
| Deterministic, `srand(frame())` on A | Yes | `verify` reports two runs identical. |
| Original | Yes | Lantern stall theme, own art and music. |

## Maker's notes and scripts

All six scripts in `games/notes/night-market.md` work as described: title; first moves
(five-line at 145, festival at ~162, colour-clear at 228); pause (PAUSED at 330); idle
game-over (tally by 3790, CLOSED at 3990, title by 4150); real game-over (night 4 tally
3310/3500 at 15726, CLOSED at 15893); win (tally at 19871, DAWN with 50100 at 20053).
The globals map and the scoring formula match the code. `lantern verify`: meets the bar.

## Changes ranked by value

1. **Rebalance the goals.** Raise nights 1–3 (e.g. 3000 / 5000 / 4500) so they ask
   something of the player, and lower night 5 a little or add a small time bonus for
   specials made, so the finale rewards skill more than luck.
2. **Keep a grab pressed during a cascade** until the board settles (B2). It is the one
   place where the controls feel like they ignore you.
3. **Move the CHAIN banner off the board** (or make it thin and translucent) and draw the
   cursor on top (B3).
4. **Fix the tally night number during the fade** (B1), especially the false "ALL NIGHTS
   SOLD!" after night 4.
5. **Brighten the purple box lantern** (colour 3 body with a 2 outline, or a different
   hue) so all six lanterns read by colour as well as shape.
6. **A second music loop or a longer song** (a calmer title tune, or a B section every
   other pass) so 5 minutes don't repeat one 8.5 s phrase.
7. **Soften the whole-screen flash**: limit it to the board, or a smaller brightness jump.
8. Put the cursor back on the original lantern after an invalid swap (B4). Hide or blur
   the board while paused.

## Scores

| | 1–5 | Why |
|---|---|---|
| Clarity | 4 | Instantly readable title and controls, self-teaching hint, gold grab cursor. Banner covers the board, purple lantern is dim. |
| Feel | 4 | Snappy cursor, satisfying swap/flash/float/shake/freeze. Dropped A mid-cascade. |
| Fairness | 3 | Clock and cascade handling are kind. The goal curve is trivial, then luck-driven. Pause shows the board. |
| Looks | 5 | Lantern art, awning, candle timer, lettering, dawn scene: a cohesive, warm night palette. |
| Sound | 4 | 20 well-mapped effects (rising chain chimes, bonk, ticks in the last 10 s, jingles). One short music loop. |
| Depth | 3 | Sparklers, festivals and chains give real choices, but only nights 4–5 make you use them. |
