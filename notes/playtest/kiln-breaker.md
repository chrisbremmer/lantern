# Playtest: Kiln Breaker (`games/kiln-breaker.lantern`)

Tested 2026-12-17 against the cart at commit `f9722e3`. I played blind first, using only
what the screen and the CLI tools showed me. I read `games/notes/kiln-breaker.md` and the
source only at the end. All tick numbers are `lantern run` ticks from power-on.
Scratch output is in `out/playtest/kiln-breaker/`, which git ignores, so every script
needed to reproduce a finding is written out below.

**Verdict: ship, with one medium fix strongly recommended** (a near-vertical ember can
make a level last minutes, see B1). There were no faults or lag in any run. Every item
of the brief's bar is met.

## What playing it was like

The title screen is the best part of the first impression. "KILN BREAKER" is drawn
in big gradient lettering, a row of clay bricks runs along the bottom, sparks float
up, and an ember bounces around. The screen says "HEAT THE EMBER, BREAK THE CLAY",
shows "BEST 000000  FIRING 1", and has a "PRESS A". Within a second you can tell it is
a brick breaker (shot at tick 120). Pressing A starts "FIRING 1 / FIRST FIRING": the
bricks drop in, the ember sits on the peel, and A launches it. If you do nothing it
launches by itself after about 3.3 s.

The heat twist teaches itself well. On the first firing the top row is drawn in
dull dusk purple and the ember bounces off it with a thud. After one peel hit the
heat bar gains a segment, the row lights up in clay colours, and from then on it
breaks. The background warms from violet to deep red as the heat rises, and the
ember grows from a small red spark into a white-hot ball with a dithered halo and a
trail. Breaking bricks visibly costs heat, so you return to the peel to "stoke" the
ember. That loop of earning heat at the peel and spending it on the wall works, and
it feels like this game's own idea rather than a breakout clone. Score pops
show points × heat, so a hot ember is visibly worth more.

Skilled play (an aiming bot) cleared all twelve firings in 8 to 9 minutes
(win at tick 29,235 in one run and 31,851 in another) and lost 0 to 2 embers. Sloppy play (a
bot that reacts 14 ticks late with ±10 px jitter) never got past firing 3: four games,
12 embers lost. That is a reasonable spread for an arcade game. The weak spot is
pacing. Each firing takes 20 to 65 s, and most of that is spent hunting the last two or
three bricks (the maker's notes say so too). A player who catches the ember on the
middle of the peel gets a near-vertical ember that goes up and down one empty column.
That turned firing 1 into 135 s, compared with about 19 s for an aiming player
(B1).

## Sessions played (more than 30 minutes of game time in total)

| Session | Style | Ticks | Result |
|---|---|---|---|
| Newcomer | press A, watch, then move | 0 to 700 | understood it within 10 s; lost the first ember by moving the wrong way |
| Idle | A on the title, then nothing | 3,000 | 3 embers lost by tick 1,070, game over at 1,125, back to the title at about 2,040 |
| Cautious (centre catches) | peel centred under the ember | 20,000 | firing 1 took 15,948 ticks (4.4 min) with no embers lost |
| Aiming ("pro") | off-centre catches, catches drops | 6 runs of 45,000 | won 6 times out of 6 (ticks 29,235 to 34,681), best 50,275 |
| Aiming ("good", earlier bot) | as above, lowest ember first | 40,000 + 20,000 | reached firing 12 and lost there (41,765); reached firing 8 |
| Reckless | serves at once, catches on the peel's edges | 20,000 | reached firing 8, lost 2 embers |
| Sloppy | 14-tick lag plus jitter | 20,000 | 4 games, best firing 3 |
| Button mashing | random buttons every tick | 20,000 | 16 games, no fault, never cleared firing 1 |
| Every button held | L+R+U+D+A+B+START from tick 138 | 20,000 | the peel stays still (L and R cancel), the game ends, and the title never restarts while A is held (correct) |
| Edges | peel pinned against each wall, serving from the corners | 20,000 | no out-of-bounds peel or ember, no fault |
| Pausing | START on the title, during the intro, mid-flight, during the death animation, on the clear screen | — | see below; all safe |

I checked a set of invariants on every tick of the bot runs (about 200,000 ticks in
all): ember inside the field, peel inside the walls, no ember inside a live brick for
2 or more ticks (tunnelling or sticking), score never falling. None of them failed. The
only flags were near-flat embers just after a SPLIT, which `steer()` corrects on the next tick.

## Bugs and problems, with reproductions

Severity: **medium** hurts real play noticeably; **low** is rare or cosmetic; **nit**
is polish.

To reproduce the bot-recorded situations, save this as
`out/playtest/kiln-breaker/kb-bot.mjs` and run it from the repo root. It reads the
game's globals, as the maker's bot does, and prints an ordinary input script.

```js
// node out/playtest/kiln-breaker/kb-bot.mjs <ticks> <centre|aim> > script.txt
import { readFileSync } from 'node:fs'
import { recordScript } from '../../../src/host/bot.js'
const [ticks, style] = [Number(process.argv[2] ?? 3600), process.argv[3] ?? 'aim']
const cart = readFileSync('games/kiln-breaker.lantern', 'utf8')
function land(e) {
  let { x, y, vx, vy } = e, n = 0
  while (y < 113 && n++ < 3000) { x += vx; y += vy; if (x < 10) { x = 20 - x; vx = -vx } if (x > 182) { x = 364 - x; vx = -vx } }
  return x
}
let since = 0, last = -1
const { script } = recordScript(cart, ({ tick, read }) => {
  const st = read('state')
  if (st !== last) { last = st; since = 0 } else since++
  if (st !== 1) return (st === 0 ? since >= 100 : since >= 200) && since % 40 === 20 ? 'A' : '-'
  const pw = read('pad_w'), centre = read('pad_x') + pw / 2
  if (read('serving')) return since % 50 === 0 ? 'A' : '-'
  let best = null, bt = 1e9
  for (let k = 0; k < 3; k++) {
    const e = read(`embers[${k}]`); if (!e.alive) continue
    const t = e.vy > 0 ? (113 - e.y) / e.vy : (e.y - 16) / -e.vy + 97 / -e.vy
    if (t < bt) { bt = t; best = e.vy > 0 ? e : { ...e, vy: -e.vy, y: 32 - e.y } }
  }
  const want = best ? land(best) - (style === 'aim' ? Math.sin(tick / 97) * pw * 0.3 : 0) : 96
  return want - centre > 1.5 ? 'RIGHT' : want - centre < -1.5 ? 'LEFT' : '-'
}, { ticks })
console.log(script)
```

### B1 (medium): centre catches send the ember straight up, so firings drag on for minutes

`peel_hit()` sets the bounce angle as `off * 0.16 + pad_vx * 0.006` turns. A catch on the
middle of the peel gives an angle of 0 (straight up). `steer()` keeps the ember from going
too flat (a minimum |vy|) but has no minimum |vx|. Near-vertical embers then go up and down
an empty column, and the only thing that changes their angle is the tiny random nudge
from the ceiling. Within ±2 px of the centre (5 of the peel's 24 px) the angle is under
about 8°. Newcomers naturally line the peel up under the ember, so they are exactly the
players who hit this.

- Reproduce: `node out/playtest/kiln-breaker/kb-bot.mjs 9000 centre > /tmp/c.txt`, then
  `node src/cli/lantern.js run games/kiln-breaker.lantern --input /tmp/c.txt --ticks 9000
  --watch 'remaining,embers[0].vx' --watch-every 1000 --strip 3000:6000:250`.
- Seen: |vx| ≤ 0.2 (speed about 2.4) at every sample. `remaining` stays at 11 from tick
  4,000 to 5,750 (29 s with no brick broken) and firing 1 clears only at tick 8,125
  (2 min 15 s). The aiming bot clears the same firing at about tick 1,200. In my 20,000-tick
  cautious session firing 1 took 15,948 ticks, and `remaining` sat at 6 from tick 7,000 to
  15,000 (2 min 13 s).
- Fix: give the peel a minimum deflection (for example `|a| >= 0.03` turns, taking the
  sign from the offset, or a random sign when the offset is 0), or add a little
  random spin on top-wall hits. This also helps the "last few bricks" tail.

### B2 (low): a cold ember that is rising cannot "sink"; it is held at the minimum angle until it hits the ceiling

At heat 0, `update_embers()` adds `vy += 0.035` so the ember sinks back towards the peel.
But when the ember is moving upwards, `steer()` straight away snaps |vy| back up to
`speed * 0.3`, keeping the sign that is still negative. So a rising cold ember flattens to
about 17° and skims along the top until it hits the ceiling. Only then does gravity
take over. It does not break anything, but it goes against the stated design ("smokes,
and sinks") and can keep a cold ember wandering along the top of the wall for about a second.

- Reproduce: in the mash session (script made by the random-button bot) `embers[0].vy`
  sits at exactly −0.345 = 0.3 × speed with heat 0.43, from tick 9,289 to 9,352 (watch
  `embers[0].vy,embers[0].heat` every 8 ticks). In general: let an ember cool below 1
  while it is moving upwards at a shallow angle.
- Fix: in `steer()`, skip the minimum-vy clamp for tier-0 embers, or use the sign
  that gravity is pushing towards.

### B3 (low): every falling capsule disappears the moment the last ember is lost

`update_embers()` clears every drop when the last ember falls. That includes a +1 EMBER
capsule a few pixels above the peel that you were steering to catch. It is clearly
deliberate, but from the player's side it looks like the catch was taken away.

- Reproduce (scenario bot): let the only ember fall while a SPLIT capsule drops. In my run
  the capsule was at y=106.5 (the peel is at y=116) on tick 1,794 when it vanished, in the same tick
  the life was lost.
- Fix (optional): let capsules keep falling during the 50-tick `lost_t` countdown. A
  +1 EMBER caught then could still count.

### B4 (nit): the paddle has no side collision

An ember already below the peel's top edge passes through a peel that is moving sideways into it
(winning aiming run at tick 22,975: the ember was over the wide peel's left end at y=118.6 after the
peel swept left under it). This is normal for the genre and the top hitbox is generous
(`on_peel()` accepts 3 px past either end, and I saw catches 3 px outside). Listed only
so nobody reports it as tunnelling.

### B5 (nit): small cosmetic overlaps

- The title's bouncing ember draws over "FIRING 1" and "PRESS A" (tick 120, shot
  `--keys "0:-" --shot 120`).
- The "PAUSED" panel half-covers the ember (tick 200 of
  `--keys "0:- 120:A 122:- 150:START 152:-"`). That is harmless.
- The level-clear white flash covers the whole screen for about 6 frames (strip
  `1960:2120:8` of the aiming run, frame 1992). It is a single flash, but it is the
  brightest thing in the game. Consider a softer peak.

No faults, out-of-bounds ticks, lag frames or save problems were found.

## Unclear, unfair, dull or ugly (with evidence)

- **Dull, last bricks:** in aiming runs, firings took 1,100 to 3,900 ticks. Frames at
  ticks 1,800 to 2,000 of the first firing show one brick left and two embers bouncing for
  about 5 s (`--strip 1960:2120:8` on run-good-40k). The maker knows this. B1 makes it much worse
  for centre-catchers.
- **Dull, music:** one 4-pattern song of 8.5 s (song 0) loops for the whole 9-minute
  game. It does have melody, bass and drums, but there is no variation by firing or by heat.
- **Unclear, brick kinds:** the five clays are only told apart by colour and pips,
  with no legend. Lighting bricks up when they become breakable teaches the most important
  rule. But the difference between stoneware (two hits), coal (gives heat back) and glaze (only
  breaks at full heat, not needed to clear) is something you work out by accident. I took the
  speckled coal for a "needs heat 4" brick until I read the notes. A one-line caption
  the first time a firing introduces a new clay would fix this.
- **Unclear, "FIRING 1" on the title:** next to "BEST" it reads like a level select.
  It is the furthest firing reached. "BEST 048665  FURTHEST 12" would be clearer.
- **Unclear, "PEEL":** WIDE PEEL is a nice word, but newcomers will not know a peel is
  the paddle. The effect is visible, so this is minor.
- **Unfair-ish:** a newcomer who lets the ember auto-serve straight up and then
  moves loses it, because the first serve angle is only ±0.04 turn (idle session lost 3 embers by
  tick 1,070). This is fine, but the first 30 s are not quite gentle.
- **Ugly:** nothing serious. Every screen I looked at reads well: the player (peel) and
  ember are always the brightest things, and the HUD is on a solid strip. The level
  montage (12 starts, `out/playtest/kiln-breaker/lv-montage.png`) shows clearly different
  layouts.

## The bar from `docs/games/brief.md`

| Item | Met? | Evidence |
|---|---|---|
| Title: logo, how-to line, best from save, PRESS A, START works | **Yes** | shot 120; START at tick 60 starts a game; best 48,665 and FIRING 12 shown after restarting with the save file |
| Clear goal, rising challenge, feedback | **Yes** | 12 designed firings (layouts all different), speed +0.035 per firing, tougher clays and glaze later; pops, sparks, thuds, flashes for every hit |
| Ending: game over and win, saves best, returns to title | **Yes** | "THE FIRE WENT OUT" at 1,125 (idle); "THE KILN IS FIRED" win at 29,235; both save; back to the title by itself after 900 ticks or with A after 45 |
| Art: own sprites, tile map, deliberate palette, contrast, animation | **Yes** | heat-driven palette shift, animated glaze shimmer, ember halo and trail, big lettering made from font pixels |
| Sound: ≥4 effects, looping music ≥4 patterns | **Yes** | 18 effect patterns (peel pitch rises with heat tier: C5→G5, D5→A5, E5→B5, G5→D6); song 0 of 4 rows (melody, bass, drums); `lantern sound` reports no warnings; audio is never silent, with clear peaks on events |
| Feel: fix motion, easing, shake, particles, palette, freeze, transitions | **Yes** | peel accelerates to 3.4 px/tick in 4 ticks; shake/freeze on stoneware cracks and glaze shatters; fades between screens; bricks drop in |
| Fairness: same-frame response, kind hitbox, teaches without text | **Mostly** | the peel moves on the tick LEFT is pressed (0.9 px); catches accepted 3 px past each end; firing 1 teaches heat by lighting bricks. B1 and B3 count against it |
| START pauses | **Yes** | freezes everything, including the death animation; ignored on the clear screen |
| 60 fps within budget | **Yes** | profile over 30,000 ticks: average 6.5 %, peak 15.7 % (tick 0), no lag frames |
| No faults | **Yes** | about 200,000 ticks in 15 sessions, none |
| Deterministic, `srand(frame())` | **Yes** | `verify`: two runs identical; different title waits give different games |
| Original | **Yes** | the heat economy, kiln theme, names and art are its own |
| `check` clean, `verify` passes | **Yes** | "meets the library bar" |

## Saves

`--save` works. After the winning run the file held slot 0 = 48,665 and slot 1 = 12.
I started a new run with that file and played a worse game (score 30). The title still
showed BEST 048665 and FIRING 12, and the file was unchanged afterwards. Best score and
furthest firing are tracked separately, which is right.

## Maker's notes and their scripts (read after playing)

- Title, banner, pause and game-over scripts all reproduce. Game over comes at about tick
  1,060 to 1,070 (the notes say "about 1110"), and the title returns at about 1,970.
- `out/games/kiln-breaker/bot.mjs` is identical to the copy in the notes. `bot.mjs 42300`
  produces a run whose tick 42,230 shows "ALL TWELVE FIRINGS DONE", score 48,050, as
  claimed.
- The notes' design text matches what I saw and explains the brick kinds I could not
  name (see "Unclear, brick kinds"). The "Known weaknesses" section is honest. B1 is the
  bigger form of its first bullet, and its cause is in `peel_hit()`/`steer()`.

## Scores (1 to 5)

- **Clarity 4**: the goal is obvious in seconds and heat is taught by the screen. Clay kinds
  beyond the first two, and "FIRING" on the title, are unexplained.
- **Feel 4**: snappy peel, a lovely ember, good hit-stop and shake. Vertical embers and
  long last-brick hunts drag.
- **Fairness 4**: kind top hitbox, no tunnelling, same-frame input. Centre catches
  punish cautious players with tedium (B1), and capsules vanish on death (B3).
- **Looks 4**: cohesive palette, heat-tinted kiln, readable bricks and HUD, polished
  screens. A few overlaps.
- **Sound 4** (from data): 18 effects tied to events, with the peel note rising with heat.
  It is let down by a single 8.5 s loop for a 9-minute game.
- **Depth 4**: the heat economy (earn at the peel, spend on the wall, coal refunds,
  glaze needs blazing), 5 clays, 4 power-ups, 12 layouts, and score × heat reward
  risk-taking.

## Changes that would most improve it (most valuable first)

1. Add a minimum peel deflection, or a random nudge on ceiling hits, so the ember can never go
   near-vertical (B1). About three lines in `peel_hit()`, and it also shortens the
   last-brick tail.
2. Help with the last bricks: for example, a slight pull of the ember towards the
   remaining bricks, or a free BLAZE capsule when 3 or fewer remain for 15 s.
3. Introduce each new clay once with a short caption the first time it appears
   ("COAL: BREAKS COLD, FEEDS THE FIRE", "GLAZE: ONLY A BLAZING EMBER CRACKS IT").
4. Give the music more than one 8.5 s loop: a second song for later firings, or one
   that rises with heat.
5. Let capsules keep falling during the death countdown (B3), and fix the cold-ember
   clamp in `steer()` so cold embers really sink (B2).
6. Relabel the title's "FIRING n" as the furthest firing reached. Consider a "continue
   from the furthest firing minus 2" option, since a full run is about 9 minutes.
7. Cosmetic: keep the title ember out of the text rows. Soften the full-screen clear
   flash.
