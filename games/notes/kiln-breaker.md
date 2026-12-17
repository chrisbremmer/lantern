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
teaches what the pips mean. Firings 2, 3 and 4 each bring in one new clay (coal,
stoneware, glaze); the cleared panel before them and their opening banner show that
brick with one line on what it does. Twelve designed firings (levels); clearing the
twelfth wins. Power-ups (moss-green capsules, about one brick in eight): BLAZE (heat 4
at once), WIDE PEEL (15 s), SPLIT (two more embers), +1 EMBER (rare, up to 5).

Angles: the peel sets the angle by where the ember lands (centre: steep, ends: up to
about 68 degrees) plus a little of the peel's movement. A catch near the centre still
leans 13 to 20 degrees the way the ember came in, and in flight the ember never gets
closer than about 10 degrees to vertical, so it can never ride up and down one empty
column.

The draught (catch-up help): when no brick has broken for 10 s (5 s once five or fewer
are left), "DRAUGHT!" appears, the bricks still to break pulse, and every rising ember
curves towards the nearest one it can reach and break. It stops as soon as a brick
breaks. Falling embers are never bent, so the catch stays readable.

Score: brick points (slip 10, raw 20, stone 40, coal 15, glaze 50) times the heat of
the ember that broke it (at least 1); 100 x firing number when a firing is cleared;
500 per ember left when the kiln is fired. Save slot 0 is the best score, slot 1 the
furthest firing reached (shown on the title as FURTHEST once there is one).

## Controls

- LEFT / RIGHT: move the peel (snappy acceleration; reversing kills momentum).
- A: launch the ember from the peel (it also launches by itself after about 3 s; an A
  pressed while the bricks are still dropping in is remembered). A or START on the
  title and end screens.
- START: pause / resume during play.

## Screens and timing

TITLE (state 0) -> PLAY (1) <-> CLEARED (2, about 2.5 s, A skips after 40 frames) ->
... -> WIN (4) or OVER (3). End screens accept A after 45 frames and return to the title
by themselves after 15 s. A new firing drops its bricks in over about 50 frames and
shows its name (and its new clay, on firings 2-4) until the first launch.

## Important globals

| Global | Meaning |
|---|---|
| `state`, `state_t` | screen (constants TITLE..WIN) and frames since it began |
| `level` | 0-based firing; layout L is in the map at ((L % 5) * 24, (L / 5) * 10) |
| `score`, `lives`, `best`, `best_level` | as named; best and best_level are saved |
| `btype[88]`, `bhp[88]` | brick type per cell (0 none, 1 slip, 2 raw, 3 stone, 4 coal, 5 glaze), hits left |
| `remaining` | breakable bricks left (glaze not counted); 0 clears the firing |
| `still_t` | frames of flight since a brick last broke; drives the draught |
| `embers[3]` | `x y vx vy` (fix), `heat` (fix 0..4.99, int part is the step), `speed`, `alive` |
| `serving`, `serve_t`, `lost_t` | ember waiting on the peel; frames waiting; countdown after the last ember fell |
| `pad_x`, `pad_vx`, `pad_w`, `wide_t` | the peel |
| `hud_tier`, `hud_heat` | heat of the hottest ember: drives the meter, which bricks are lit, and the kiln's glow |
| `drops[4]`, `parts[96]`, `pops[6]` | capsules, particles (ring buffer), score/label pops |
| `freeze`, `shake`, `flash`, `fade` | hit-stop, screen shake, warm flash, fade-in frames |
| `tip_type`, `tip_text` | per firing: the new clay it introduces (0 none) and its caption |

Tuning constants at the top of the code: `COOL`, `COOL_TIER`, `QUENCH`, `tier_speed`,
`MIN_PEEL_A`, `MIN_VX`, `DRAUGHT_LEFT`, `DRAUGHT_WAIT`, `DRAUGHT_WAIT_MANY`, `DRAUGHT_PULL`.

Sound: song 0 "Banked Fire" (firings 1-6: an A and a B section with drums, 17 s),
song 1 (title: the A section without drums), song 2 (firings 7-12: the same tune over a
driving bass and four-on-the-floor drums, 17 s), all on channels 0-2; channel 3 is free
for effects. Effect patterns: `P_PEEL`..`P_WALL` (9-26); music patterns 0-8 and 27-39.
`lantern sound` reports no warnings.

## Input scripts

Each runs from power-on with `node src/cli/lantern.js run games/kiln-breaker.lantern`.
Tick numbers are for the cart as committed with these notes.

- **Title**: `--keys "0:-" --ticks 140 --shot 138` (BEST, FURTHEST once a save has
  one: add `--save <file>`).
- **First firing, ember on the peel, level banner**: `--keys "0:- 40:A 42:-" --shot 90`
- **Pause**: `--keys "0:- 40:A 42:- 100:START 102:- 160:START 162:-" --shot 130`
- **Game over** (A to start, then nothing: the ember launches itself and falls three
  times): `--keys "0:- 40:A 42:-" --ticks 1300 --shot 1250`. OVER from tick 1,070,
  back to the title by itself at 1,970.
- **Gameplay**: `--demo` (the header's demo: a bot game of 3,600 ticks that clears the
  first firing at tick 1,868 and plays into the second; the poster is tick 2,240).
- **Firing cleared, new-clay captions, every layout, the hot music, and the win**:
  recorded with the bot below, which reads the game's globals and writes an ordinary
  input script.

  ```bash
  node out/games/kiln-breaker/bot.mjs 37500 > out/games/kiln-breaker/win.txt
  node src/cli/lantern.js run games/kiln-breaker.lantern --input out/games/kiln-breaker/win.txt \
       --ticks 37500 --shot 1960,2050,7830,37425 --out out/games/kiln-breaker/win
  ```

  1,868 FIRED! (1,960: the cleared panel previews coal), 2,050 the FIRING 2 / COAL SEAM
  banner with its caption, 7,830 the FIRING 4 / GLAZE banner, 37,371 the win screen
  ("THE KILN IS FIRED", score 49,820). Firing starts in that run (add about 30 for a
  screenshot of the layout): 2019, 5407, 7778, 12099, 15494, 17456, 20540, 23303, 26124,
  29048, 31584. Song 2 starts at 17,456 (firing 7). The bot clears all twelve firings
  without losing an ember (it sees exact positions). `bot.mjs 4000 lazy` plays for 40 s
  and then lets go. Any change to the cart's code changes the run, so re-record
  (`bash out/games/kiln-breaker/setdemo.sh` re-records the demo line too).
- **The draught**: the playtester's centre-catching bot (`kb-bot.mjs`, printed in
  `notes/playtest/kiln-breaker.md`; save it as `out/games/kiln-breaker/kb-bot.mjs`):

  ```bash
  node out/games/kiln-breaker/kb-bot.mjs 6000 centre > out/games/kiln-breaker/centre.txt
  node src/cli/lantern.js run games/kiln-breaker.lantern --input out/games/kiln-breaker/centre.txt \
       --ticks 6000 --strip 5800:5990:8 --watch 'remaining,still_t' --watch-every 10
  ```

  "DRAUGHT!" at tick 5,810 with two bricks left in the far top-left corner; the ember
  bends into them and firing 2 is cleared by 5,870.
- **Cold embers and capsules on a lost ember** (playtest B2 and B3): the probe below
  plays a seeded button-masher and counts the two cases. `SEED=3 node
  out/games/kiln-breaker/probe.mjs games/kiln-breaker.lantern 30000`.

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

The probe (save as `out/games/kiln-breaker/probe.mjs`):

```js
// SEED=3 node out/games/kiln-breaker/probe.mjs <cart> <ticks>
// A seeded button-masher (START included) that measures two playtest bugs:
//  B2: ticks a cold ember (heat < 1) spends rising at exactly the minimum angle (|vy| = 0.3 x speed)
//  B3: capsules above y 108 that vanish on the tick the last ember is lost, and capsules
//      caught during the countdown after it
import { readFileSync } from 'node:fs'
import { recordScript } from '../../../src/host/bot.js'
const [cartPath, ticks] = process.argv.slice(2)
let seed = Number(process.env.SEED ?? 3)
const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
const names = ['-', 'LEFT', 'RIGHT', 'A', 'LEFT+A', 'RIGHT+A', 'B', 'START']
let held = '-', heldFor = 0, streak = 0
const r = { coldRising: 0, clampTicks: 0, longestClampStreak: 0, dropsVanishedOnLoss: 0, dropsCaughtDuringLoss: 0 }
let prevDrops = null, prevLives = -1, prevLost = 0
recordScript(readFileSync(cartPath, 'utf8'), ({ read }) => {
  if (read('state') === 1) {
    const still = read('serving') || read('lost_t') > 0 || read('paused') || read('freeze') > 0
    for (let k = 0; k < 3 && !still; k++) {
      const e = read(`embers[${k}]`)
      if (!e.alive || e.heat >= 1 || e.vy >= 0) continue
      r.coldRising++
      if (Math.abs(Math.abs(e.vy) - 0.3 * e.speed) < 0.004) {
        r.clampTicks++
        r.longestClampStreak = Math.max(r.longestClampStreak, ++streak)
      } else streak = 0
    }
    const drops = [0, 1, 2, 3].map((k) => read(`drops[${k}]`))
    const lives = read('lives')
    for (let k = 0; prevDrops && k < 4; k++) {
      const gone = prevDrops[k].alive && !drops[k].alive
      if (gone && lives < prevLives && prevDrops[k].y < 108) r.dropsVanishedOnLoss++
      if (gone && prevLost > 0 && prevDrops[k].y < 120) r.dropsCaughtDuringLoss++
    }
    prevDrops = drops; prevLives = lives; prevLost = read('lost_t')
  } else prevDrops = null
  if (heldFor-- <= 0) { held = names[Math.floor(rand() * names.length)]; heldFor = Math.floor(rand() * 20) }
  if (held === 'START') { held = '-'; return 'START' }
  return held
}, { ticks: Number(ticks) })
console.log(JSON.stringify(r))
```

## Changes after playtest

The playtest (`notes/playtest/kiln-breaker.md`, against `f9722e3`) said ship, with B1
strongly recommended. To compare with the cart before these changes:
`git show f9722e3:games/kiln-breaker.lantern > out/games/kiln-breaker/before.lantern`.

Fixed:

- **B1 (medium), near-vertical embers.** A catch near the centre of the peel now leans
  at least 0.035 turn (13 degrees, plus up to 7 more at random) the way the ember came
  in, and `steer()` keeps |vx| at least 0.17 of the speed. With the playtester's script
  (`kb-bot.mjs 9000 centre`, watch `remaining,embers[0].vx`): before, |vx| ≤ 0.2 at
  every sample and firing 1 was cleared at tick 8,125. After, |vx| is 0.25 to 1.7 at
  the samples (0.25 is the floor at the slowest speed), and firing 1 is cleared at tick 2,938. Over 20,000 ticks of centre catches, firing 1
  used to take 15,948 ticks. Now the same play clears seven firings in that time.
- **Playtest change 2, the last bricks.** The draught (above). For the
  centre-catcher over 30,000 ticks, the longest wait without a broken brick is at most
  762 ticks in every firing (it was 29 s and more), and it reaches firing 10. Strong
  bots are barely affected: the maker's bot still wins at tick 37,371 without losing
  an ember (it won at 42,179 before), and the playtester's aiming bot
  (`kb-bot.mjs 45000 aim`) wins at 29,944 without losing one.
- **Playtest change 3, clay kinds.** Captions for coal ("BREAKS COLD, FEEDS HEAT"),
  stoneware ("NEEDS 3 BARS AND 2 HITS") and glaze ("ONLY 4 BARS SHATTER IT") with the
  brick drawn beside them, on the cleared panel before firings 2-4 and in their opening
  banner. Firing 1 still teaches heat without text.
- **Playtest change 4, music.** "Banked Fire" gained a B section (now 17 s before it
  repeats), and firings 7-12 play song 2, the same tune over a driving bass and
  four-on-the-floor drums.
- **B3 (low), capsules vanishing on a lost ember.** Capsules keep falling during
  the 50-tick countdown and can still be caught (a +1 EMBER caught then saves the
  game). `probe.mjs` with SEED=3, 30,000 ticks: before, 10 capsules above y 108 vanished
  the moment an ember was lost; after, 0 vanish and 4 are caught in the countdown.
- **B2 (low), cold embers that could not sink.** The minimum-angle clamp in `steer()` is
  skipped for an ember below heat 1, so gravity bends it down at once. `probe.mjs`
  SEED=3: before, a cold rising ember sat at exactly 0.3 x speed for 49 ticks in a
  row; after, never (0 ticks with SEED=3, at most 1 passing tick on other seeds).
- **Playtest change 6 (first half), "FIRING n" on the title**, which read like a level
  select. It is now "BEST 000000  FURTHEST 12", and only appears once a firing has been
  reached.
- **B5 / change 7 (cosmetic).** The title ember now hops along the clay below the text
  instead of across it. The level-clear flash is warm and at half strength (peak 50%
  for 4 frames instead of 75% white for 6).

Left, and why:

- **B4, no side collision on the peel.** This is normal for the genre and the top
  hitbox is already generous (3 px past each end). Side hits would add surprises,
  not fairness.
- **B5, the PAUSED panel covers the ember.** It is harmless, and the game is frozen
  under it.
- **Change 6 (second half), continue from a later firing.** I left it out so that best
  scores stay comparable. With the draught, a full run for a skilled player is about
  10 minutes, and early firings take 30-50 s.
- **"PEEL" as a word.** WIDE PEEL keeps the kiln theme, and its effect is visible at once.
- **The first auto-serve is nearly straight up** (±0.04 turn). With the new minimum
  angles the ember now always leans, and losing the first ember by moving the wrong
  way is how a newcomer learns. It is unchanged.

## Known weaknesses

- The heat economy (cooling and quenching) is still tuned by bot runs, not by people.
  A well-aimed player keeps the ember near blazing most of the time.
- The draught is a rescue, not a skill: a patient player can wait for it. It only starts
  after 5-10 s without a break, so it is rarely needed in good play.
- B is not used.
- The demo bot lets the ember go cold for a while in firing 2, so the library animation
  shows a dark stretch around ticks 2,400-2,600.
