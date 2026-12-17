# The Lantern launch library — brief for game makers

Sixteen original games ship with the console. Each is one cart, `games/<slug>.lantern`,
written in Wick, made by one agent and then playtested by another. This brief is the
shared bar; `docs/games/roster.md` has the individual pitches.

## The bar

A launch game is small but **finished**. Someone who has never seen it should be able
to pick it up, understand it within ten seconds, and want one more go.

Every game has:

1. **A title screen** with the game's name (drawn with care — a logo made of sprites or
   big pixel lettering, not just `print`), a one-line "how to play", the best score or
   progress loaded from save memory, and "PRESS A" (START also works).
2. **The game itself**, with a clear goal, rising challenge (levels, waves, speed, or
   a designed sequence of puzzles), and feedback for everything the player does.
3. **An ending**: game over and/or a win screen, showing the result, saving a best
   score with `save()`, and returning to the title.
4. **Art**: its own sprites and (where the genre suits) a tile map. Use the palette
   deliberately — pick four to seven colours that belong together and stick to them.
   Things that matter must contrast with the background. Animate what moves.
5. **Sound**: at least four sound effects that fit their events, and one piece of
   looping music of at least four patterns (or a deliberate reason to have none).
6. **Feel**: use what the hardware gives you — sub-pixel movement with `fix`, easing,
   screen shake through `camera()`, particles, palette flashes and fades with
   `palette()`, freeze frames on impact, transitions between screens.
7. **Fairness**: controls respond on the frame they are pressed; hitboxes are slightly
   kinder than the sprite; the first thirty seconds teach the game without text.

Constraints:

- Controls are the d-pad, A, B and START only. A is the main action. START pauses in
  action games.
- **60 frames per second.** The whole frame must fit the 500,000-cycle budget with room
  to spare; check it with the profiler and fix lag rather than accepting it.
- No faults, ever: no out-of-bounds index, no division by zero, no runaway recursion.
- Deterministic and self-contained. Use `rnd()`; seed variety from how many frames
  the player spent on the title screen (`srand(frame())` when they press A).
- Original. Genre conventions are welcome; names, characters, levels, art or music
  from existing games are not.

## The cart header

```
lantern cart v1
title: Glow Worm
author: Lantern Launch Team
desc: One sentence that makes someone want to play.
genre: Arcade
poster: 240
demo: 0:- 20:A 40:RIGHT 90:UP 140:LEFT
```

`poster` is the tick whose frame is the library thumbnail — choose a moment of real
gameplay that looks good. `demo` is an input script (see
`docs/spec/07-interfaces.md` §8) that gets from power-on into gameplay and plays
plausibly for at least ten seconds; the library animates it.

## How to work

1. Read `docs/gamedev-guide.md` and the example carts in `examples/` — they show the
   idioms that work on this machine (entity pools, tile collisions, state machines,
   fixed-point motion, sound).
2. Design on paper first: the core loop, the screens, the entities and their pools,
   the memory you need, the sprites and sounds. Keep the scope honest: one mechanic,
   polished, beats three half-made.
3. Build in slices that run: movement → core mechanic → fail/win → title/ending →
   art pass → sound pass → feel pass.
4. **Test by playing, headless**: `node src/cli/lantern.js run games/<slug>.lantern`
   with an input script, screenshots at chosen ticks, and watched variables. Open the
   screenshots with your image-reading tool and look at them properly: is it readable,
   is anything misaligned, does it look like a game someone would want to play? Use
   `lantern sheet` to look at your sprite sheet. Iterate on the art until it reads.
5. Write `games/notes/<slug>.md`: the design in a paragraph, the controls, a map of the
   important globals, and **input scripts that reach each screen and situation**
   (title, mid-game, death, win) so that the playtester can reproduce them.
6. If you hit what looks like a bug in the compiler, machine or tools: reduce it to a
   few lines, write it up in `notes/issues/game-<slug>.md`, work around it, and report
   it. Do not edit files outside `games/`.

## What "done" means

- `node src/cli/lantern.js check games/<slug>.lantern` is clean.
- A run of at least 3,600 ticks with your demo script has no fault and presents a
  frame on at least 99% of ticks.
- You have looked at screenshots of the title, of gameplay at several moments, and of
  the ending, and they are good.
- You have reached the win or game-over condition through real input scripts.
- The notes file exists and its scripts work.
