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

## 3. `lantern profile` cannot start from a save file (observation, after the playtest)

**What:** `profile` accepts `--input` but not `--save`, so a run that depends on save memory cannot
be profiled as itself. In Moth Patrol that is the new-moon night: without save slot 1 set, the title
ignores RIGHT. Without it, the recorded new-moon script plays a full-moon game.

**Reproduce:**

```bash
node src/cli/lantern.js profile games/moth-patrol.lantern --input newmoon.txt --save moon.sav --ticks 9600
#   lantern: "profile" has no option "--save". ... Its options are: --ticks --keys --input --seed --demo --top --json.
```

**Workaround:** `lantern run … --save moon.sav` reports average and peak CPU in its summary (18.4%
peak for the new-moon win), which was enough here. Not a bug against the spec; noted in case
other carts with unlockable modes want a full profile.
