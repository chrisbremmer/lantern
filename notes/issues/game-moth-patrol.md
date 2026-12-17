# Moth Patrol — issues found while making the game

No bugs in the compiler, machine or tools blocked this game. Two observations that may
help the next person:

## 1. `lantern run --text` misses a glyph that has a sprite drawn behind it

**What:** `--text` reports a character as a space when a sprite was drawn under the
text cell before the `print`, even though the glyph is drawn on top and reads fine
on screen. It looks as if the text reader needs the whole 6 × 8 cell to match a glyph
exactly, background included.

**Reproduce** (with `games/moth-patrol.lantern`): a moth circling on the title passes
behind the "A" of "HOLD A FIRE" at tick 100:

```bash
node src/cli/lantern.js run games/moth-patrol.lantern --ticks 120 --text 100,110
#   @(18,90) c4: HOLD   FIRE  B LIGHT-BURST     <- tick 100: the A is missing
#   @(18,90) c4: HOLD A FIRE  B LIGHT-BURST     <- tick 110: the moth has moved on
```

The screenshot at tick 100 shows the A clearly. **Workaround:** none needed. I gave the
line an outline so it reads over anything, and checked it by eye.

## 2. A `step` in a `for` must be a constant (by the spec, not a bug)

`for x in 0..192 step gap * 2` is `E_CONST` (spec 04-wick §4: a `step` that is not a
constant `int` is an error). The message is clear. I used a `while` loop instead.
Noted only because a variable step comes up naturally in dithering code.
