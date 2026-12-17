# Kiln Breaker — notes

## Design

A brick breaker where the ball is an ember and the resource is heat. Every hit on the
peel (the paddle) heats the ember one step, up to four: it gets faster, brighter and
louder. In flight it cools (faster when hotter), and every brick it breaks quenches it
by that brick's toughness, so heat is earned at the peel and spent on the wall. Bricks
need heat: **slip** (light clay, one pip) breaks at heat 1, **raw clay** (dark, two
pips) at heat 2, **stoneware** (pale, three pips) at heat 3 and takes two hits,
**coal** breaks at any heat and gives the ember a step of heat back, and **glaze**
(blue) reflects and only shatters when the ember is blazing (heat 4); glaze is never
needed to clear a firing. A blazing ember punches straight through clay. A cold ember
(heat 0) breaks nothing but coal, smokes, and sinks back towards the peel. Bricks the
hottest ember cannot break are drawn in cold dusk colours; when the heat rises enough
for them they flash white and light up in their own colours, so the screen itself
teaches what the pips mean. Twelve designed firings (levels); clearing the twelfth wins.
Power-ups (moss-green capsules, about one brick in eight): BLAZE (heat 4 at once),
WIDE PEEL (15 s), SPLIT (two more embers), +1 EMBER (rare, up to 5).

Score: brick points (slip 10, raw 20, stone 40, coal 15, glaze 50) times the heat of
the ember that broke it (at least 1); 100 x firing number when a firing is cleared;
500 per ember left when the kiln is fired. Save slot 0 is the best score, slot 1 the
furthest firing reached.

## Controls

- LEFT / RIGHT: move the peel (snappy acceleration; reversing kills momentum).
- A: launch the ember from the peel (it also launches by itself after about 3 s; an A
  pressed while the bricks are still dropping in is remembered). A or START on the
  title and end screens.
- START: pause / resume during play.
- The angle off the peel depends on where the ember lands on it (centre: straight up,
  ends: up to about 68 degrees) plus a little of the peel's own movement.

## Screens and timing

TITLE (state 0) -> PLAY (1) <-> CLEARED (2, about 2.5 s, A skips after 40 frames) ->
... -> WIN (4) or OVER (3). End screens accept A after 45 frames and return to the title
by themselves after 15 s. A new firing drops its bricks in over about 50 frames and
shows its name until the first launch.

## Important globals

| Global | Meaning |
|---|---|
| `state`, `state_t` | screen (constants TITLE..WIN) and frames since it began |
| `level` | 0-based firing; layout L is in the map at ((L % 5) * 24, (L / 5) * 10) |
| `score`, `lives`, `best`, `best_level` | as named; best and best_level are saved |
| `btype[88]`, `bhp[88]` | brick type per cell (0 none, 1 slip, 2 raw, 3 stone, 4 coal, 5 glaze), hits left |
| `remaining` | breakable bricks left (glaze not counted); 0 clears the firing |
| `embers[3]` | `x y vx vy` (fix), `heat` (fix 0..4.99, int part is the step), `speed`, `alive` |
| `serving`, `serve_t`, `lost_t` | ember waiting on the peel; frames waiting; countdown after the last ember fell |
| `pad_x`, `pad_vx`, `pad_w`, `wide_t` | the peel |
| `hud_tier`, `hud_heat` | heat of the hottest ember: drives the meter, which bricks are lit, and the kiln's glow |
| `drops[4]`, `parts[96]`, `pops[6]` | capsules, particles (ring buffer), score/label pops |
| `freeze`, `shake`, `flash`, `fade` | hit-stop, screen shake, white flash, fade-in frames |

Tuning constants at the top of the code: `COOL`, `COOL_TIER`, `QUENCH`, `tier_speed`.

Sound: song 0 (play, with drums) and song 1 (title, no drums) on channels 0-2; channel 3
is free for effects. Effect patterns: `P_PEEL`..`P_WALL` (9-26).

## Input scripts

Each runs from power-on with `node src/cli/lantern.js run games/kiln-breaker.lantern`.

- **Title**: `--keys "0:-" --ticks 60 --shot 30`
- **First firing, ember on the peel, level banner**: `--keys "0:- 40:A 42:-" --shot 90`
- **Pause**: `--keys "0:- 40:A 42:- 100:START 102:- 160:START 162:-" --shot 130`
- **Game over** (A to start, then nothing: the ember launches itself and falls three
  times): `--keys "0:- 40:A 42:-" --ticks 1300 --shot 1250` — OVER from about tick
  1110, back to the title by itself about 900 ticks later.
- **Gameplay**: `--demo` (the header's demo: a bot game of 3,600 ticks that clears the
  first firing at about tick 2,690 and plays into the second).
- **Firing cleared, every layout, and the win**: recorded with the bot below, which
  reads the game's globals and writes an ordinary input script. With the cart as
  committed:

  ```bash
  node out/games/kiln-breaker/bot.mjs 2900  > out/games/kiln-breaker/l1.txt   # FIRED! banner at ~2700
  node out/games/kiln-breaker/bot.mjs 42300 > out/games/kiln-breaker/win.txt  # WIN at tick 42179
  node src/cli/lantern.js run games/kiln-breaker.lantern --input out/games/kiln-breaker/win.txt \
       --ticks 42300 --shot 42230 --out out/games/kiln-breaker/win
  ```

  The bot plays well enough to clear all twelve firings without losing an ember (it
  sees exact positions). Firing starts in that run (for screenshots of each layout,
  add about 70): 2843, 5399, 7849, 12654, 15017, 19396, 23170, 26411, 29970, 33332,
  36523. `node out/games/kiln-breaker/bot.mjs 4000 lazy` plays for 40 s and then lets
  go (game over at about 3,200). Any change to the cart's code changes the run, so
  re-record (`bash out/games/kiln-breaker/setdemo.sh` re-records the demo line too).

The bot (save as `out/games/kiln-breaker/bot.mjs`):

```js
import { readFileSync } from 'node:fs'
import { recordScript } from '../../../src/host/bot.js'

const ticks = Number(process.argv[2] ?? 3600)
const mode = process.argv[3] ?? 'good'          // good | lazy | human (LAG=12 env: reacts late)
const cart = readFileSync('games/kiln-breaker.lantern', 'utf8')
const PAD_Y = 116
let aim = 0, seed = 12345, lastVy = 0
const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
const history = [], LAG = Number(process.env.LAG ?? 12)

function land(x, y, vx, vy) {                    // where a falling ember meets the peel
  if (vy <= 0) return x
  let lx = x + vx * ((PAD_Y - 3 - y) / vy)
  for (let i = 0; i < 8; i++) {
    if (lx < 10) lx = 20 - lx
    else if (lx > 182) lx = 364 - lx
    else break
  }
  return lx
}

const { script } = recordScript(cart, ({ tick, read }) => {
  const state = read('state')
  if (state === 0) return tick >= 40 && tick % 30 < 2 ? 'A' : '-'
  if (state === 3 || state === 4) return tick % 60 < 2 ? 'A' : '-'
  if (mode === 'lazy' && tick > 2400) return '-'
  const centre = read('pad_x') + read('pad_w') / 2
  let best = null, bestT = 1e9
  for (let k = 0; k < 3; k++) {
    if (!read(`embers[${k}].alive`)) continue
    const e = { x: read(`embers[${k}].x`), y: read(`embers[${k}].y`), vx: read(`embers[${k}].vx`), vy: read(`embers[${k}].vy`) }
    const t = e.vy > 0 ? (PAD_Y - e.y) / e.vy : 1000 + (PAD_Y - e.y)
    if (t < bestT) { bestT = t; best = e }
  }
  let target = centre
  if (best) {
    if (best.vy > 0 && lastVy <= 0) aim = (rand() * 2 - 1) * read('pad_w') * 0.35
    lastVy = best.vy
    target = best.vy < 0 ? best.x : land(best.x, best.y, best.vx, best.vy) - aim
  }
  if (read('serving') && read('intro_t') > 30 && tick % 40 < 2) return 'A'
  if (mode === 'human') {
    history.push(target + (rand() - 0.5) * 6)
    if (history.length > LAG) target = history.shift()
  }
  const d = target - centre
  return d > 2 ? 'RIGHT' : d < -2 ? 'LEFT' : '-'
}, { ticks })
console.log(script)
```

## Known weaknesses

- The last two or three bricks of a firing can take a while to find; there is no
  catch-up help.
- A well-aimed player keeps the ember near blazing most of the time; the heat economy
  (cooling and quenching) is tuned by bot runs, not by people.
- B is not used.
