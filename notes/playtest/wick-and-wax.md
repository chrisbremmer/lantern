# Playtest: Wick & Wax

Verdict: **ship**. I found no faults, no lag and no rule bugs. The small problems are
listed below, and most of them are about information the player can't see.

## What playing it was like

The title tells you nothing about controls, and you don't need it to. "LIGHT THE FIRES
BEFORE YOU MELT" and a candle in a corridor with a fire at the end are enough: within
ten seconds I was walking at the fire, and the candle visibly shrank with each step.
Room 2 then killed me on purpose. I walked straight for the exit and burnt out two tiles
short, and the BURNT OUT panel told me B undoes. I undid three steps, took the
wax puddle in the side niche, and understood the whole game. Room 3 does the same for
braziers. I walked into the barred exit first, and the cold brazier pulsed gold to
show me what to do. Each new idea gets its own room and is taught by failing, not by
text. That is the brief's "first thirty seconds teach without text", done well.

The middle rooms are real puzzles. Room 7 (Storeroom) took me three tries. I burnt
out one tile from the exit before I saw that the brazier has to be lit *before* the
puddle, so the refill is still fresh for the crate work. Room 11 (Crosswind) has a
lovely moment: you push a crate along the wind and walk in its shadow, and the
streaks visibly stop at the crate. Room 12 (Long Night) is the best room. It has no
crates, just a maze, three puddles and 18 wax, and the order in which you drink the
puddles is the whole puzzle (par 49). From room 13 on, a newcomer is
going to need pencil and paper, and I used a breadth-first search on a tile map I
read off screen dumps to finish 13 to 16 in reasonable time. My game rules matched the
game's exactly (all my solver's routes worked first time and hit par). That is a good
sign that the rules are clean and readable.

It feels good. Moves are eased over about 8 frames, taps 2 frames apart are all
buffered, a held direction repeats about every 6 frames, and undo slides the candle
backwards. A crate sinks with a splash and a small shake, the exit opens with sparks,
and a hold-A ring fills around the candle before a restart flash. The level select with
a minimap, best, par and wax per room is better than most of the library.

The weak points: **you can't see how many drops of wax you have left**, only a bar.
The darkness that gives the game its mood also hides the shape of the room you have
to plan in. And one 17-second tune loops for the whole session.

## How I played

All runs were headless and deterministic, extending input scripts step by step.
Totals:

- Full run of all 16 rooms with real input: 11,400 ticks (3 min 10 s), 15 of 16
  perfect, 433 steps. Room 11 took 27 steps against a par of 21.
- About 25 shorter sessions while learning rooms (cautious play, deliberate deaths,
  wrong orders): about 40,000 ticks together.
- Reckless: walked straight at exits and into drafts (rooms 2, 7, 10, 12, 14).
- Idle: 20,000 ticks on the title and 20,000 ticks standing in room 1.
- Button mashing: two 20,000-tick runs of pseudo-random button sets changing every
  3 and 7 ticks, including START and all buttons at once (generator below).
- Awkward pauses: START 2 ticks after a move, during the solve flourish, during the
  room fade, and on the tick the candle burns out.
- Save: power-cycled with `--save` after the full run, after one room, and after
  replaying room 11 worse than the stored best.

Every run finished with `"fault":null` and frames on 100 % of ticks.

## Bugs

There are no crashes, faults, soft-locks or rule errors. Everything below is minor.

1. **Minor: holding A restarts the room again and again.** `start_level` sets
   `hold_a = 0` while A is still held, so the ring refills and the room restarts every
   40 frames, each time with a flash and a sound, until A is released. It does no harm
   (the room is already fresh), but it is noisy and looks like a glitch. Expected: one
   restart per press.
   Reproduce: you restart at about tick 240 and again at 280 (flash visible at 280).
   ```
   0:- 100:A 102:- 150:RIGHT 152:- 170:RIGHT 172:- 200:A 290:-
   ```
   `lantern run games/wick-and-wax.lantern --keys "…" --strip 196:296:4`

2. **Cosmetic: the pause-menu legend doesn't line up.** In the legend under the menu,
   "B" is at x 52 and "UNDO" at x 94, but the next line, "HOLD A RESTART", starts at
   x 52 as plain text. The first line reads as a two-column table and the second
   doesn't, so "B       UNDO" looks like a gap. Reproduce: `0:- 100:A 102:- 150:RIGHT
   152:START 154:-`, `--text 160` / shot 160.

3. **Nit: a restart can't be undone.** The maker's notes already say this. The undo
   history is cleared, so in room 13 (56 steps) an accidental hold of A loses
   everything. The 40-frame hold and the ring make accidents unlikely. Reproduce: `0:-
   100:A 102:- 150:RIGHT 152:- 170:RIGHT 172:- 200:A 245:- 300:B 302:-`: steps
   stay 0 after B.

4. **Nit: presses in the first half second after a solve are lost.** The solved banner
   ignores A, START and B for 30 frames (`banner_t > 30`) and doesn't buffer them. A
   quick player's A at the moment of solving does nothing, and they have to press again
   once "A NEXT  B ROOMS" appears (from tick about 350 in room 1). Reproduce: room 1
   solution, then `314:START 316:-`: no effect.

Things I suspected and then ruled out by testing:

- **Dying while winning.** In room 7 I burnt out with the open exit one tile
  below the candle (tick about 2900, steps 20). I suspected that reaching the exit on
  the last drop counted as burning out. It doesn't. In room 3 (wax 20) I wasted 6
  steps and then walked the 14-step solution, arriving with exactly 0 wax. The result
  was "ROOM LIT, steps 20, SOLVED" (script: room 3 start, then `R L R L R L 5R D 5L
  3D`). The WAX number on the level select is exact.
- **A puddle inside a draft (room 14).** It refills and then blows you out, as the
  notes' rule order says, and undo puts the puddle back.
- **Undoing crate pushes.** Undo un-sinks a crate in room 8, un-lights braziers and
  restores puddles.
- **Best scores.** They survive a restart. A worse replay of room 11 (27 steps) kept
  the stored best of 21.

## Unclear, unfair, dull or ugly

Tick numbers refer to the full-run script built from the room solutions at the end of
this file (`A W30` then rooms 1–16, 20 ticks per move).

- **Wax is a bar with no number or marks.** This is the main clarity and fairness gap.
  Several rooms leave 0–1 drops of slack (room 4: 15 wax, least 14; room 7: 17/16;
  room 12: 18/17; room 14: 22/21; the notes' own table). The bar turns red at
  low wax, but you can't count drops from it. My failures in room 7 (burnt one tile
  from the exit, tick about 2900 in a wrong-order attempt) and room 12 (burnt one tile
  short of the second puddle, step 22) were both "I misjudged by one". The level
  select shows `WAX 17`, but in play that number is gone. A number beside the steps,
  or one notch per drop on the bar, would fix it.
- **The darkness hides the room.** Unlit cells are remapped one or two shades darker,
  so far away the dark floor and the dark wall tops are close in value. At the start
  of room 12 (tick 5530) and room 7 (tick 2460) I misread the far half of the room. I
  had to dump the screen to map it reliably, and a newcomer will just walk over to
  look, which costs wax. The level-select minimap shows each layout perfectly. Showing
  it (or the fully lit room) for a second at room start, or on a held button, would
  keep the mood and remove the guesswork.
- **"0/9" isn't labelled.** The HUD's steps/par only makes sense once the solved
  banner says "STEPS 9  PAR 9". A small "PAR" or a flag icon would explain it.
- **A does nothing on a tap during play.** The brief makes A the main action; here
  it is hold-to-restart. A newcomer pressing A gets no response until the ring shows
  after 6 frames of holding. That is acceptable for a push puzzle, but the pause
  legend is the only place that says so.
- **Music is one 17-second loop for everything.** "Taper" (D minor, 8 rows) is
  pleasant on paper, with sensible envelopes and no warnings. But it runs unchanged
  from power-on through the title, 16 rooms, deaths and the ending. In my full run
  that is 11 loops back to back. Nothing changes when you burn out, sit in the pause
  menu or reach the ending.
- **Rooms 9 and 13 are long sokoban hauls** (36 and 56 steps), as the maker
  admits. Room 13 felt like logistics rather than an idea, but room 12 shows the game
  is at its best when the puzzle is about wax.
- **Room 11 can be solved with one shield.** I did it in 27 steps by shielding with
  one crate and walking along the wind. That's fine (it still teaches crosswind
  shielding), but the two-crate idea in the notes only shows if you chase par.
- **Colour count.** `lantern verify` reports a poster with 12 colours. The brief asks
  for 4 to 7. The notes explain the colour families, and in practice the screens read
  as cohesive purple stone with warm fire. I don't think this needs changing, but it
  is outside the letter of the bar.
- **Poster (tick 900, room 4).** It's fine, but it shows no crate, water or draft, so
  it undersells the game. Something from room 11 or 14 would show more.

## The brief's bar

| Item | Met? | Evidence |
|------|------|----------|
| Title: drawn logo, one-line how-to, progress from save, PRESS A / START | Yes | Big gradient pixel lettering and five flickering candles (t1 shot 600). With a save it shows "ROOMS LIT 16/16" and the perfect count. START works. The one-liner states the goal, not the controls. |
| Clear goal, rising challenge, feedback for everything | Yes | 16 designed rooms, one idea at a time, with par. Bumping a wall, water, a closed exit or a locked room each has its own sound; the barred exit pulses the braziers; low wax gives a red bar and a sound. |
| Ending, result, save, back to title | Yes | "EVERY FIRE IS LIT" with rooms, perfect count, total steps and sparks, then A back to the title (10680–11400). Failure is per room with undo. There is no game-over screen, which suits the genre. |
| Own art, tile map, deliberate palette, contrast, animation | Mostly | Strong sprites, an animated flame, lighting by remap, a candle that shrinks with wax. 12 colours per frame (see above). Dark distant tiles have low contrast. |
| ≥4 SFX, looping music ≥4 patterns | Yes | 17 effects on channel 3 with sensible envelopes. One 8-row song on channels 0–2. `lantern sound`: no warnings. |
| Feel: fix motion, easing, shake, particles, palette flashes, freeze, transitions | Yes | Eased lerp moves, shake on sinking crates, sparks, smoke, splash, flash on restart, fades between rooms, sliding banners. |
| Fairness: same-frame input, kind hitboxes, teach without text | Yes | Taps 2 frames apart all register, hold repeats, and the HUD updates on the frame. Hitboxes don't apply to a grid game. Rooms 1–3 teach without text. The unnumbered wax bar is the one fairness gap. |
| D-pad/A/B/START, A main, START pauses | Yes, mostly | START opens a pause menu (resume, restart, rooms). A is hold-to-restart, not the main action. |
| 60 fps with room to spare | Yes | Profile over 11,000 ticks: average 8.0 %, peak 14.9 % (tick 9390), no lag. `draw_room` is 84 % of the frame. |
| No faults | Yes | About 120,000 ticks across all sessions, including 40,000 ticks of mashing, with no faults. |
| Deterministic, `srand(frame())` on leaving title | Yes | `verify`: two identical runs. `srand(frame())` in `update_title`. |
| Original | Yes | I didn't recognise any borrowed names, levels or tunes. |
| `verify` clean, demo, notes with working scripts | Yes | `verify` meets the bar. All four scripts in the notes work: burnt out at 203 and undo at 256; select cursor on DRIP at 230; blown out at about 1340 and solved by 1490; full run ending with 16/16 and 16 perfect in 427 steps. |

## Ranked changes that would most improve it

1. **Show wax as a number or as one notch per drop** next to the steps. It is the
   resource the whole game is about, and the tight rooms (4, 7, 12, 14, 16) are
   currently tight partly because you can't count.
2. **Let the player see the whole room.** Flash the room fully lit (or the select
   minimap) for a second at room start, or while a button is held. Keep the darkness
   for mood, but not as a fog of war over a planning puzzle.
3. **Give the music some variety.** A quieter or second song for later rooms, the
   song dropping out on burnout, or a short ending theme. One 17-second loop
   over 15+ minutes gets old.
4. **Make hold-A restart once per press** (require release before another restart),
   and consider making the restart itself undoable.
5. **Label the HUD par** ("9/9" → steps and a flag or "PAR" icon), and buffer A/START
   pressed during the 30-frame banner lockout.
6. **Pick a poster** that shows crates, water and wind (room 11 or 14) rather than
   room 4.
7. Line up the pause legend ("B UNDO" / "HOLD A RESTART" in the same format).

## Scores (1–5)

| | |
|--|--|
| Clarity | 4: teaches every idea by play; wax count, dark layout and unlabelled par hold it back |
| Feel | 5: eased, buffered, auto-repeating, animated undo, juicy feedback on every action |
| Fairness | 4: everything undoable and rules exact, but tight wax with an unnumbered bar |
| Looks | 4: cohesive and moody, good sprites and lighting; distant tiles too low-contrast |
| Sound | 4: 17 well-shaped effects and a real song; one short loop for everything |
| Depth | 4: 16 rooms, par and perfect flames, real routing puzzles (7, 12, 14); 9 and 13 drag |

## Scripts

Per-room solutions in compact form (`3R` = three presses of RIGHT, `W40` = wait 40
ticks). Each line ends on the solved banner and presses A for the next room. Rooms
1–10 and 12–16 hit par; room 11 is my 27-step solve.

```
1  4R 2D 3R W40 A W60
2  4R D U 5R W40 A W60
3  5R D 5L 3D W40 A W60
4  3U 5R 8L 3R 4D W40 A W60
5  D 4R U 3R D W40 A W60
6  2L U L D 4L 3R U 2R W40 A W60
7  2R 3D 4R 3L U 2L D U 2R D 2R 3U 2R D R 2D W40 A W60
8  6R U D W40 A W60
9  2R D U 2L D 4R 4L 2D 2R U D 2L 2U 5R 3R D R D W40 A W60
10 2D 3R 3L 2U 9R W40 A W60
11 3D 3R U D 3L 2U R U 2R D 6R 2D R W40 A W60
12 4D 2R 2U 4R 2D 2R 2U R 2U D L 2D 2L 2U 2L 2U 2D 2R 2U 2R L 4D 3R W40 A W60
13 R 2D 2R 2L 2U 2R D U 2L 2D R 2D 2R 2U 2L R 2U 2L 3D L D 7R 2U R 2U 2L 2R 4D W40 A W60
14 3R 2D 2R U L D 3L 2U 2R D R 2D U L 2U 2L 2D 7R D R U L 2U R 2D R 2D W40 A W60
15 4D 8R U R U L 2U 4L D 5R 4D W40 A W60
16 3R 2D 2L 2R 2U L D R 2D R D 2L 2U R L 2D 2R 2U L U 3R U R D R D 2R 2D R W40 A W100
```

To turn the compact form into an input script (paste into a file and run with Node):

```js
// node expand.mjs START GAP "A W30 4R 2D 3R ..."  -> tick:BUTTON script
const [s, g, m] = [+process.argv[2], +process.argv[3], process.argv[4]]
const k = { R: 'RIGHT', L: 'LEFT', U: 'UP', D: 'DOWN', A: 'A', B: 'B', S: 'START' }
let t = s; const o = ['0:-']
for (const tok of m.trim().split(/\s+/)) {
  if (tok[0] === 'W') { t += +tok.slice(1); continue }
  const [, n, b] = tok.match(/^(\d*)([RLUDABS])$/)
  for (let i = 0; i < (+n || 1); i++) { o.push(`${t}:${k[b]}`, `${t + 2}:-`); t += g }
}
console.log(o.join(' '))
```

The full run is `node expand.mjs 100 20 "A W30 <rooms 1-16>"`. The ending appears at
about 10680, and `--save FILE` keeps a 16/16 save. Some situations:

- Room 2, walk straight and burn out (about tick 600):
  `0:- 100:A 102:- 150:RIGHT 152:- 170:RIGHT 172:- 190:RIGHT 192:- 210:RIGHT 212:- 230:DOWN 232:- 250:DOWN 252:- 270:RIGHT 272:- 290:RIGHT 292:- 310:RIGHT 312:- 370:A 372:- 450:RIGHT 452:- 470:RIGHT 472:- 490:RIGHT 492:- 510:RIGHT 512:- 530:RIGHT 532:- 550:RIGHT 552:- 570:RIGHT 572:- 590:RIGHT 592:- 610:RIGHT 612:-`
- Room 7, the wrong order (puddle first) burns out one tile from the exit: `A W30`,
  rooms 1–6, then `3D U 2R D 4R L 3U 2R D R 2D`.
- Button mashing: every 3 ticks, each direction is held with probability 0.3, A and
  B with 0.25 and START with 0.05, from a fixed seed. Over 20,000 ticks there were
  no faults and the room 1 best was saved.
