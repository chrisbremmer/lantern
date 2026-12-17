# Playtest: Bit Garden

Tester: fresh eyes, headless (`lantern run` / `profile` / `sound` / `verify`). I played
before reading `games/notes/bit-garden.md` or the source; the last section is what I
checked afterwards. All scripts and pictures are in `out/playtest/bit-garden/` (scratch,
not committed). "Shot at N" means the frame after N ticks of the named script.

**Verdict: needs work, but it's close.** It's a charming, stable, good-looking sandbox
with a short challenge run that works from start to finish. Five fixes are worth making
before launch (ranked at the end), and each is small. The biggest feel problem is water:
it piles up like sand while you pour.

## Scores (1–5)

| | score | why |
|---|---|---|
| Clarity | 4 | The title's one-liner, the bobbing A/B glyphs and the challenge cards teach the game in seconds. Points lost: the HUD clock is not labelled, the cursor disappears in a full garden, and B+UP/DOWN at the brush limit silently changes the tool. |
| Feel | 3 | Pouring, sprouting and blooming feel lovely: petal bursts, chimes, a shake on failure, a smooth cursor with acceleration. But water spreads as a random walk, so a stream builds a sloped hill of water up to 40 px high that only levels out seconds after you stop. That's the core verb of a falling-sand toy, and it looks wrong. |
| Fairness | 4 | Controls answer on the frame you press them, and the one fail state gives a useful hint. Challenge 4 can be soft-locked (seeds burnt) with no feedback. |
| Looks | 4 | Strong night palette, a logo built from real wax cells, a clean HUD, readable cards. Points lost: the fail-card text runs over its panel, a scrap of the HUD title shows past the pause panel, and the idle title overgrows its own menu. |
| Sound | 3 | 19 short, well-shaped effects (from the sound data). The tune is warm (3 channels, 4 rows, F major), but its whole loop is 8.5 s, which repeats over a long sandbox session. No warnings. |
| Depth | 3 | The sandbox has real interactions: seeds drink, fire spreads along dry stems, wax melts and hardens, water puts out fire, the soil soaks up water. But all six challenges fell on my first try: 48 s of challenge time, one retry. Nothing after that. |

## What playing it was like

**First ten seconds (title only).** The big wax-lettered "BIT GARDEN" has a water spout
and seeds sprouting through it, then "POUR, PLANT, WATER, BURN.", FREE GARDEN /
CHALLENGE 1, the stats strip and a blinking PRESS A (title strip 0:600:60). I pressed A.
The free garden opens with SAND selected, and a yellow **A** bobs beside the cursor
(free garden, `0:- 120:A 122:-`, shot at 200). Holding A pours. After the first pour a
blue **B** bobs under the tool bar (shot at 345 of the s3 script), and tapping B cycles
SAND, WATER, SEEDS, WAX, FIRE, SPADE, with the name popping up beside the cursor. Within
ten seconds I knew what to do. Within twenty I had a sand mound, a pool, sprouting seeds,
blooms (the counter went 0 → 12 in 5 s) and a wax wall I had set on fire. That's a good
first minute.

**Challenges.** Each one opens with a clear card:

1. FIRST SPROUT: cleared in 3 s.
2. TOUCH THE MOON: cleared in 4 s with one seed on the hanging wax tray.
3. MEND THE POND: 16 s. My first wax plug was too small and leaked; the second held.
   Then the water stopped rising 3 cells below the line because my cursor was under
   the surface, and the brush only fills empty cells.
4. RAIN FROM WAX: 8 s. My first fire fell straight past the tank floor; the second,
   poured onto the floor itself, melted a hole.
5. FIREBREAK: failed once ("THE FLOWER BURNED / Wet plants do not burn."). On the
   retry I soaked the flower and won in 5 s.
6. FULL BLOOM: 7 s, by sweeping seeds and then water.

The end card read "ALL SIX IN 0:48 / NEW BEST TIME!", the run returned to the title,
and the title showed 6/6 CLEARED, the trophy time and a `<` to pick any challenge. The
whole run took 5,900 ticks including cards. The challenges are pleasant tutorials for
the elements, but none is hard. 5 is the only one with a twist.

**Getting good, other styles.**

- Reckless (max brush, zigzag pours of every element, `stress.txt`): the garden fills
  completely in 40 s, stays stable and never lags.
- Idle in the free garden (`0:- 60:A 62:-`, 20,000 ticks): the starting pond soaks away
  within about 60 s. The notes say this is deliberate ("the soil drinks"), but nothing
  in the game tells you.
- Idle on the title for 20,000 ticks: see U3.
- Button mashing (`mash.txt`, `mash-all.txt`, 20,000 ticks each), holding every button
  from power-on (`hold-all.txt`), corners with every tool (`edges.txt`), and pausing on
  the tick before and on the tick of a clear: no fault, no stuck state, and 100% of
  ticks presented a frame.

In total I played well over five minutes of game time: about 6,000 ticks of challenges,
about 12,000 ticks of hand-scripted free garden, and 60,000 ticks of mash/hold/idle.

## Bugs

Severity: **medium** hurts play or progress; **low** is noticeable but harmless;
**cosmetic** is looks only. No faults, crashes or lag in any run.

### B1 — medium: challenge 4 can be soft-locked with no feedback
In RAIN FROM WAX, fire is the only tool. If your first fire lands on the ground, it burns
the seeds (and the grass) before the tank is open. After that the challenge can't be won,
but there's no fail card, the HUD clock runs on, and nothing says what happened. The only
way out is pause → RESTART, which a newcomer may not think of. Challenge 5 shows the
right way to handle this ("THE FLOWER BURNED / A: TRY AGAIN"). Challenge 4 needs the same
for "no seeds left and no growers".

`out/playtest/bit-garden/bug-c4-softlock.txt` (fresh save, no `--save`). It clears 1–3
the way a player would, burns the seeds, then melts the tank floor. Watched:
`state=1 chal=3 blooms=0 prog=0` at 3000, 4500 … 9000, with `run_time` still rising.
The tank drains onto ash (strip `bug-c4b`, ticks 3300–6900).

### B2 — low: B+UP at the largest brush, or B+DOWN at the smallest, changes the tool
At the limit, the brush-size press does not set `b_used`, so releasing B counts as a
tap and moves to the next tool (cart lines 1180–1183). A player who presses B+UP a few
times to "make it big" finds they have switched from SAND to WATER.
```input
# free garden: the third B+UP switches SAND -> WATER (text at 160 says WATER)
0:- 60:A 62:- 70:B+UP 72:- 74:B+UP 76:- 78:B+UP 80:-
```
Same with `70:B+DOWN 72:- 74:B+DOWN 76:-` from the default brush.

### B3 — low: blooms are saved only on every 4th bloom, and quitting does not save
`total_blooms` is written to save slot 2 only when `(total_blooms & 3) == 0` in the free
garden (line 707). QUIT does not write it. So the title right after quitting shows one
number, and the title after a power cycle shows a smaller one.
`bug-blooms-save.txt` with `--save` on an empty file: the title at 3200 reads
**83 BLOOMS**, the run's save summary is `[0,0,80,…]`, and a fresh run with the same
file shows **80 BLOOMS**. The brief requires the best/progress to be saved. Save on QUIT
and on leaving the free garden, or on every bloom.

### B4 — cosmetic: the fail-card hint is wider than its panel
"Wet plants do not burn." is 23 characters (138 px) in a 132 px panel (line 1612). The
"W" and the "." sit on the panel border. It's also grey on purple and hard to read.
Notes script "Challenge 5, the fail state" with the unlock save, shot at 600
(`failcard/shot-600.png`). Also in my own run: `c5-k2.txt`, shot at 4020.

### B5 — cosmetic: the challenge name shows past the pause panel
In a challenge, the pause panel covers the HUD title except its last letters: "UT" of
FIRST SPROUT pokes out to the right. Script: `0:- 100:DOWN 102:- 150:A 152:- 200:A
202:- 220:LEFT 228:- 240:A 300:- 330:START 332:-`, any shot from 335 to 380.

### B6 — cosmetic: plants grow over the HUD bloom icons in challenge 6
Tall plants on the right shelf grow up through the row of goal icons at the top left.
`all-k.txt` (my full run), ticks 5400–5480.

## Unclear, unfair, dull or ugly

- **U1 Water piles up (feel).** `water-dome.txt`, a 1-cell stream on flat ground: at
  460–1010 the water is a slope from the screen edge to a peak about 40 px high. It
  levels out over about 5 s after the stream stops (strip 130:2400:110). In challenge 4
  (`c4-k3.txt`), the water from the melted tank stands as a dome from 3520 to 4150.
  Cause: `do_water` picks a random side each frame and moves at most one cell, so
  sideways spread is a random walk. Keeping a per-cell flow direction, or letting
  surface water slide several cells per frame, would make it read as liquid.
- **U2 Two clocks.** The HUD shows the run time and the cards show the challenge time.
  The challenge 2 card shows 0:03 before you have done anything (`to-c2.txt`, shot at
  650). The "MOONLIT! TIME 0:04" card appears while the HUD reads 0:07 (`c2` strip, 960).
  Label one of them ("RUN") or show the challenge time in the HUD.
- **U3 The idle title overgrows its menu.** The attract garden never resets. After 1
  min, water sits in the "I" of BIT and a plant stands on the menu pointer (script
  `0:-`, shot at 3600). After 5.5 min, the "E" of FREE GARDEN is hidden and the logo is
  a hedge (shot at 20000). It's charming, but the menu should stay readable: reset the
  attract garden every minute or so, or keep the rows of the menu text clear.
- **U4 The cursor can get lost.** The ring is drawn in the tool's colour with no outline.
  On a full garden it disappears: `stress.txt` shot at 3300, where the SEEDS ring is
  yellow on sand at the top right. In corners only a quarter of it is on screen
  (`edges.txt`, 190–960). A dark outline, or a ring that alternates colours, would fix
  both.
- **U5 Water does not rise past the cursor.** The brush only fills empty cells, so with
  the cursor under the surface, holding A adds nothing. In MEND THE POND the meter sat at
  about 90% for 10 s while I poured (`c3-k2.txt`, 1900–2600). It's logical, but some
  splash or sound with no water added would tell the player why.
- **U6 Fire falls.** Poured fire drops like sand ("an ember that falls", per the notes).
  In challenge 4 my first instinct, fire just under the tank, fell to the ground and
  burnt the seeds (B1). Embers that hover or rise for a moment would match what players
  expect, and make B1 rarer.
- **U7 Challenges are short and flat.** Clear times: 3, 4, 16, 8, 5 and 7 s. Only 3
  and 5 need a moment's thought. The maker knows this ("Known weak spots"). One or two
  harder set pieces (a fire maze, a pond with two leaks, timed rain) would give the run
  a reason to replay beyond the best time.
- **U8 Silent evaporation.** The free-garden pond is gone in about a minute with no
  hint. It's fine as a rule, but a small visible cue (darker damp soil, a hiss) would
  explain it.

## The brief's bar, item by item

| Item | Met? | Evidence |
|---|---|---|
| Title: drawn logo, one-line how-to, saved best, PRESS A / START | **Yes** | Wax-cell logo; "POUR, PLANT, WATER, BURN."; blooms, cleared and best time from save; START also starts. |
| Game: clear goal, rising challenge, feedback | **Mostly** | Six goal cards, meters and banners. The challenge rises only a little (U7). The free garden has no goal, by design. |
| Ending: result, `save()` best, back to title | **Yes** | "ALL SIX IN 0:48 / NEW BEST TIME!", saved (slot 1 = 2920), back to the title. Blooms total saved with a lag (B3). |
| Art: own sprites, deliberate palette, contrast, animation | **Yes** | Night palette, textured cells, animated petals and fireflies. Cursor contrast is weak (U4). |
| Sound: ≥4 effects, ≥4-pattern loop | **Yes** | 19 effect patterns; song 0 is 4 rows × 3 channels. The loop is short (8.5 s). |
| Feel: fix motion, easing, shake, particles, palette, transitions | **Yes** | Accelerating fix cursor, eased cards, shake on fail, petal particles, flash on clear, fades. Water flow (U1) is the weak spot. |
| Fairness: same-frame controls, kind hitboxes, teaches without text | **Mostly** | Same-frame input, A/B glyph hints, 1-tick STEP in pause. Soft-lock in 4 (B1). |
| 60 fps within budget | **Yes** | Profile of `stress.txt`: average 29.2%, peak 60.2%, no lag. 20,000-tick mash: average 12.6%, peak 48.4% (tick 0, building the title). |
| No faults | **Yes** | 3 × 20,000-tick abuse runs, the full challenge run, every notes script: no fault. |
| Deterministic, `srand` from the title | **Yes** | `lantern verify`: "meets the library bar", two identical runs. |
| `check` clean | **Yes** | code 18,043 / 65,536 bytes, data 11,397 / 32,768. |

## After reading the notes and the source

- **The notes' scripts all work.** Pause/step/clear/quit; the whole fresh run (state 5
  at 2850, best 2150 = 0:35, title at 3000); challenge 1 fresh (cleared at 270); with
  the unlock save, challenges 2, 3, 4 and 5 (win) clear, 5 (fail) reaches state 4, and
  6 reaches the end card (state 5 at 1350). Running each one is quick to repeat with
  `--watch state,chal,…`.
- **Things I could not reach by playing:**
  - the end card's "START AT CHALLENGE 1 FOR A BEST TIME" message (notes script 6
    reaches it);
  - ash hanging in sleeping chunks (a known weak spot);
  - the `top_y ≤ 9, x 44–60` moon window.
- **The notes hide the brush limit.** They give brush sizes 1/3/5/9 with "B+UP/DOWN:
  brush size" and "B (tap, released without a direction): next tool". The code
  contradicts that at the limits (B2).
- **The profile agrees with the notes:** 56–60% worst case, about 13% ordinary play.

## Ranked changes that would most improve it

1. **Make water flow** (U1): keep a sideways direction per water cell, or slide
   surface water several cells per frame, so streams spread into pools instead of
   hills.
2. **Fix the challenge 4 soft-lock** (B1): fail with "THE SEEDS BURNED / Pour fire on
   the wax, not the ground. A: TRY AGAIN" when no seeds or growers are left.
3. **Save blooms on QUIT and on leaving the garden** (B3), and **stop B+UP/DOWN at the
   limit from changing the tool** (B2). Each is a one-line fix.
4. **Make the cursor readable on any background** (U4): a dark outline or a ring that
   alternates colours.
5. **Add one or two harder challenges** (U7), and **a longer song or a second track**
   for the free garden.
6. **Cosmetics:** widen the fail panel or shorten its hint (B4); hide the HUD title
   while paused (B5); keep plants out of the top HUD row (B6); reset the title's attract
   garden now and then (U3); label the run clock (U2).
