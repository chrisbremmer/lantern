# Playtest: Moth Patrol

Playtested 2026-12-17, headless, against `games/moth-patrol.lantern` as it stands in the
repo today. Verdict: **ship.** It is the most polished shoot-'em-up I could have hoped for
on this machine. Nothing I found blocks a release. Every bug below is low severity or
cosmetic. The weakest area is depth and replay: one fixed 2.5-minute night, and after
you win there is nothing new to see.

All tick numbers are "after N ticks" as `lantern run` counts them. Scratch output
(strips, shots, bots, recorded scripts) is in `out/playtest/moth-patrol/`, which git
ignores. Every script you need to reproduce something is copied into this file.

## How I played

1. **Newcomer, title only.** I read the brief and the roster pitch, then looked at the
   title screen for ten seconds before doing anything (`--ticks 600 --strip 0:600:40`).
2. **Idle.** Pressed A and never touched anything again (`0:- 60:A 62:-`).
3. **Hand-written session.** Held A and weaved up and down, like someone on their first
   go. The script is under "Session scripts" below. I played 1,800 ticks and read
   filmstrips every 45 ticks.
4. **Getting good.** I wrote bots that look only at the game's globals (positions of
   enemies, bullets and pickups), which is what a player's eyes see. Each bot returns
   ordinary input scripts. Styles:
   - *good* and *cautious* (stays near the lantern)
   - *reckless* (charges to the right edge and never dodges)
   - *mash* (random buttons every tick, START now and then)
   - *expert* (`bot2`: dodges, uses light-bursts, goes for pickups, prioritises beetles)
   I ran six expert games with different title waits, so six different random seeds.
5. **Breaking it.**
   - Screen edges and all four corners.
   - Every button held from power-on, and from mid-game.
   - Pausing during hit-stop, a burst, the boss's death, the win countdown, and the
     win-screen transition.
   - START during the lantern-out sequence.
   - Ramming the dying boss.
   - 20,000-tick runs: idle, mash, the good bot replaying game after game, and the
     expert win.
6. **Checks.** Cycle profile, sound data, a log of every `play()`/`music()` call, and
   whether save memory survives a restart.
7. **Only then** did I read `games/notes/moth-patrol.md` and the source. I re-ran every
   script in the notes and used the source to check things I could not trigger by playing.

In all I played well over five minutes of game time:
- three expert wins of about 2.5 minutes each (boss included)
- about ten lost runs between 15 seconds and 2 minutes
- three 20,000-tick runs

**Results by style:**

| Style | How far it got | Score |
|---|---|---|
| idle | lantern out at tick ~815 (wave 4) | 0 |
| hold A, never move (from the notes) | out at tick 2,108 | — |
| mash | waves 6–10, every time | 120–390 |
| reckless | waves 20–24 | 3,220 |
| good bot, no bursts | wave 23 | 5,560 |
| cautious bot, no bursts | wave 28 | 6,650 |
| expert | won 3 of 6 games | 20,480 / 26,820 / 24,840 |

The expert's three losses came at waves 34–35, in the darkest hour just before the boss.
I think that is a sensible difficulty for a launch title: a bot that can see every bullet
wins only half the time.

## What playing it was like

**The first ten seconds.**
- The title is lovely:
  - big "MOTH PATROL" lettering made of sprites, gold fading to lilac, with a drop shadow
  - a hanging lantern with a warm glow, and moths circling it
  - a firefly zipping past
  - one line, "HOLD A FIRE  B LIGHT-BURST", then BEST, then a blinking PRESS A
    (`out/playtest/moth-patrol/title/shot-120.png`)
- I could tell straight away that I shoot things and that the lantern matters, because
  the moths on the title are drawn to it.
- Once you press A, "GUARD THE LANTERN" fades in over a 90-tick lull. Then three moths
  drift in at the firefly's height (strip `s1`, ticks 150–330). Holding A kills them.
  That is a good first lesson that needs no text.
- What the title does **not** teach is the rule that matters most: *getting hit dims the
  lantern too.* There are no lives.
  - In my first hand-played session, the firefly flashed white at tick 1,680, the screen
    greyed, the "x4" multiplier vanished and the lantern bar shrank. The three stars in
    the HUD stayed (strip `s1-3`, ticks 1680–1770).
  - I assumed the stars were lives until I watched them, and only later worked out that
    they are light-bursts.
  - It is learnable within a minute, but the HUD has no labels.

**Feel.** This is where the game shines.
- Movement is sub-pixel with quick turnaround. Fire starts on the frame A is pressed:
  `shots[0]` is alive on the tick A goes down.
- Kills burst into sparks. Beetles and pods add hit-stop and shake.
- Being hit gives a white flash, 8 frames of freeze and a shake, and clears bullets
  within 28 px of the firefly (mercy).
- The light-burst is a real treat. It flashes the whole screen near-white, then two
  rings of gold and white sweep across it and shatter every bullet
  (`burst/strip-498-540.png`, ticks 501–525).
- The lantern-out sequence is a little tableau (`idle/strip-810-870.png`, ticks 810–870):
  - the lantern blinks out, the scenery drains to black, the moon darkens
  - the firefly sputters sparks and fades
  - 135 ticks later a fade brings in "THE LANTERN WENT OUT"
- The dragonfly is a proper three-phase boss (`w143/strip-5800-8900.png`, ticks 5900–8300):
  1. aimed five-bullet fans
  2. telegraphed dashes across the screen that drop bullets
  3. a three-armed spiral with gnat escorts
- The boss's 160-tick death and the turn to dawn are the best moment in the game. Pinks
  and peaches rise, a sun comes up, and a panel reads "DAWN BREAKS / THE LANTERN HOLDS"
  with the light bonus (`save/shot-8800.png`).

**Rising challenge.** The night has three acts, each announced by a banner: dusk,
MIDNIGHT (`notes/shot-1900.png`), and THE DARKEST HOUR.
- Each act adds hit points (x1.4 in act 2, x1.8 in act 3), bullets and faster shots.
- From midnight on, waves overlap.
- Act 1 is forgiving: escaped creatures cost 60% of their usual light. It shows. The mash
  bot never gets past wave 10, but anyone who holds A and moves does.
- By wave 22 the screen is full of spiders on threads, moth swarms and beetles throwing
  fans (`good/strip-2900-3650.png`, ticks 3290–3440). That is genuinely busy but readable.

**What wore thin.**
- The main song is a 7.5-second loop. It plays about 13 times in a winning run.
- The shot blip (`pat30`) fires every 8 ticks for the whole game: 1,034 times in one win.
- Once you have won, there is nothing else:
  - no second loop, harder night or unlock
  - only a small spark next to BEST on the title
- Score chasing (chains up to x4, a light bonus, a burst bonus) is the only reason to
  play again.

## Bugs

None faulted. The cart ran 20,000 ticks in four very different styles with frames on
100% of ticks and peak CPU of 20.6% (expert run, act 3). `lantern verify` passes.

1. **Pausing does not freeze banner timers or screen effects** — *low*
   - `update()` counts down `banner_t`, `whiten`, `dim_flash` and `fade` before it checks
     `paused`. `shake` counts down in `draw()`.
   - So a banner shown when you pause runs out behind the PAUSED box, and you never read
     it. This matters for "MIDNIGHT", "THE DARKEST HOUR" and "THE DRAGONFLY", which are
     the only place the act structure is told. The same goes for "GUARD THE LANTERN".
   - Pausing mid-shake also leaves the paused frame shaking for a moment.
   - Repro: `--keys "0:- 60:A 62:- 100:START 102:- 400:START 402:-" --ticks 420 --strip 100:400:30`.
     The banner is still there at 160 and gone by 190, while paused
     (`edges/strip-100-400.png`).
   - Fix: return early for `paused` before the timers count down, and skip the shake in
     `draw` while paused.

2. **Killing the boss on the tick the lantern goes out gives a frozen boss and a game over
   that includes the boss bonus** — *low; found by reading the source, not reproduced*
   - In `update()` for `S_PLAY`, `update_enemies()` runs before `update_shots()`.
   - Suppose an escort gnat reaches the lantern and drops `light` to 0. Then
     `lantern_out()` switches to `S_DYING`, but `update_shots()` still runs that tick.
   - If the same tick's shot takes the boss's last hit point, `hurt_boss()` does all of
     this inside the dying state:
     - adds 5,000 points
     - kills every enemy for points
     - sets `boss.dying = 160`
   - `update_boss()` is never called in `S_DYING`, so the boss hangs frozen mid-screen.
     The run ends as "THE LANTERN WENT OUT" with the 5,000 points banked in best.
   - The window is one tick wide in phase 3. The dying-while-winning case I *could*
     test is safe:
     - Ramming the dying boss does nothing (`out/playtest/moth-patrol/dyingwin/ram.txt`).
     - The boss death clears every bullet and enemy, so nothing can dim the lantern
       during the 290 ticks before dawn.
   - Fix: `if state != S_PLAY { return }` after each update step, or make `hurt_boss`
     check `state`.

3. **Enemies stay frozen and visible beside the game-over panel** — *cosmetic*
   - During `S_DYING`, enemies drift right at 0.2 px/tick, then stop when the panel
     appears.
   - The ones outside the panel stay visible all through the game-over screen. A red gnat
     peeks out at the right edge at about (185, 85)
     (`idle/shot-990.png`; also every frame of `idle/strip-600-3600.png` from t=1050).
   - Repro: `--keys "0:- 60:A 62:-" --ticks 1000 --shot 990`.
   - Fix: kill or skip drawing enemies and bullets in `S_OVER`, as the win screen does.

4. **Music keeps playing under the pause screen** — *cosmetic; maybe intended*
   - In my check, the order row moved from 3 to 0 while paused (ticks 400–500).
   - START plays the pickup chime, so there is feedback, but the song does not stop or
     dip.
   - Repro: `--keys "0:- 60:START 62:- 400:START 402:- 500:START 502:-"`.
   - Fix: `music()` on pause, then restart the song on resume (or keep a "paused" order
     row if the API allows).

5. **The maker's notes are wrong about colour 15** — *nit, notes only*
   - The notes say colour 15 "is used for nothing else" than the pickups' ice bubbles.
     The dragonfly's head is also colour 15 (sprite sheet, sprites 52 and 56).
   - It does no harm in play, because the boss never appears alongside a pickup except
     the phase-change drop.

**Things I tried that held up:**
- Holding every button from power-on stays on the title. Starting needs a fresh press.
- Holding every button mid-game:
  - opposite directions cancel
  - B fires one burst only
  - START toggles pause once and stays paused
- Firing on the frame pressed, and movement within one tick.
- Game over ignores A for 50 ticks, so a mashing player does not skip the result.
- Each phase change clears bullets and drops a pickup.
- The player is clamped to x 24–182, y 15–118. Nothing leaves the screen, and the
  sprite stays 3 px inside the right edge.
- 20,000-tick runs never faulted.
- The best score survives a restart: a win wrote `[26820, 1, …]` to the save file, and a
  fresh run showed "BEST 026820" with the "won before" spark
  (`save/shot-9250.png`, `--save out/playtest/moth-patrol/save/bat.sav`).

## Unclear, unfair, dull or ugly

- **The HUD has no labels**, and the rule that hits drain the lantern is never taught.
  - The stars read as lives. Damage drops the bar 15 and breaks the chain. The bar
    flashes red, but the stars do not change. (s1 strip, 1680–1770)
  - Suggestion: a one-off "HITS DIM THE LANTERN" banner on the first hit, or show a
    tiny lantern-bar dip next to the firefly.
- **The pickups all look alike.** Power, oil and spark are all small icons in the same
  cyan ring and are hard to tell apart at a glance (`pickups/shot-1350.png`, `shot-1645.png`).
  Since all three are good, this only matters for strategy. Each is worth 500 when full,
  which nobody would guess.
- **Beetles are the real killers, and the game does not say so.**
  - A beetle that reaches the lantern costs 25 light: a quarter of the bar.
  - Beetles have 12/17/22 hit points across the acts and creep in for 500+ ticks, often
    low in the dark hills.
  - In the expert run that ended at wave 29, one beetle took 41 to 16 at tick 4,688
    (`w143/strip-4520-4790.png`, ticks 4,520–4,682).
  - Fair once you know, but a first-time player will not tell a beetle from a big moth.
    A warmer outline or a pulsing glow as it gets near the lantern would help.
- **The firefly hides in the grass** when it hugs the bottom edge (y=118). It blends into
  the reeds (`edges/shot-459.png`, `edges/shot-599.png`).
- **Red bullets over the lantern's dark-red glow** have weaker contrast than anywhere else
  (`demo/shot-3030.png`, near (25, 70)). They are still readable.
- **The palette is wide.** The poster frame has 14 colours, against the brief's 4–7.
  - It holds together, because the scenery is all purples and the actors are warm.
  - But it is not the restrained palette the brief asks for.
- **Dull bits:**
  - The 90-tick breath at the start, plus a slow first wave of three moths, means about
    4 seconds of nothing on every retry.
  - The boss gives no points per hit, so the score freezes for about 40 seconds (score
    18,350 from tick 6,100 to 7,600 in `w143`).

## The brief's bar

| Item | Met? | Evidence |
|---|---|---|
| Title: name in big lettering | Yes | Sprite-built two-line logo with shadow (`title/shot-120.png`) |
| Title: one-line how to play | Yes, partly | Controls only. It does not say to guard the lantern; the in-game banner does |
| Title: best score from save | Yes | BEST 026820 after a restart (`save/shot-9250.png`) |
| Title: PRESS A, START also works | Yes | START at tick 60 starts the game |
| Clear goal | Yes | "GUARD THE LANTERN" banner and the lantern bar |
| Rising challenge | Yes | 37 scripted waves in 3 acts, then a 3-phase boss |
| Feedback for everything | Yes | Sparks, sounds, flashes, freezes, lantern dim flash, chain multiplier |
| Ending: game over and win, shows result, saves best, returns to title | Yes | Both screens. `save()` in `finish()`. A/START returns to title after 50 ticks |
| Art: own sprites, tile map, deliberate palette, contrast, animation | Mostly | Every enemy has 2 frames; parallax hills, trees and reeds. The palette is wider than 4–7 |
| Sound: 4+ effects, 4+ pattern looping music | Yes | 13 effects (pattern 30–42). 3 songs of 4 rows each (play, boss, title/dawn). `lantern sound` gives no warnings |
| Feel: fix motion, easing, shake, particles, palette flashes/fades, freeze, transitions | Yes | All present and well judged |
| Fairness: same-frame controls | Yes | Shot alive on the pressed tick |
| Fairness: kind hitboxes | Yes | Bullets hit within ±3 px of centre; enemy contact uses the enemy box +1 against the firefly's centre, smaller than the sprites' overlap; pickups collect at ±9 |
| Fairness: first 30 s teach without text | Mostly | Wave 0 teaches shooting. Hits draining the lantern is not taught |
| START pauses | Yes | With the caveats in bugs 1 and 4 |
| 60 fps within budget | Yes | Profile of a 9,000-tick win: average 8.9%, peak 18.8% at tick 5,425, no lag. Peak 20.6% in another win |
| No faults | Yes | None in any run, including 20,000-tick runs |
| Deterministic, `srand(frame())` on title | Yes | `verify`: two runs identical. Different title waits give different games |
| Original | Yes | Nothing recognisable from an existing game |

## The maker's notes, checked

Every script in `games/notes/moth-patrol.md` works as described:

- **Title:** `--ticks 120 --shot 100` gives the title.
- **First thirty seconds:** light 100 and score 410 at 900, as claimed.
- **Mid-game:** `--demo`; the MIDNIGHT banner is visible at 1900 and the poster is at 3030.
- **Light-burst:** bursts go from 3 to 2.
- **Pause:** paused at 620, resumed by 650.
- **Game over:** state 3 from 2238 (`state_t` = 62 at 2300).
- **Win:** the boss arrives at 5806, its hit points reach 0 at 7954, dawn (state 4) at
  8266, final score 24,050.

The design text matches the source:
- enemies that escape in act 1 cost 60% of their light
- chains reach x2/x3/x4 at 8/16/24 kills
- bursts do 4 damage to enemies and 14 to the boss

The only inaccuracy is the colour-15 claim (bug 5).

## Scores

| | Score | Why |
|---|---|---|
| Clarity | 4 | The title and first wave teach shooting at once. The unlabelled HUD and the untaught "hits dim the lantern" rule cost a point |
| Feel | 5 | Same-frame fire, hit-stop, shake, white flashes, a superb light-burst, a boss death, and a dawn transition |
| Fairness | 4 | Kind hitboxes, mercy bullet-clear, act-1 discount, telegraphed hawk dives and boss dashes. Beetles (−25) are under-signalled, and phase 3 is dense |
| Looks | 5 | Cohesive moonlit scene with parallax, the lantern glow shrinking as light falls, animated sprites, and a beautiful dawn. The palette is wider than the brief asks |
| Sound | 4 | 13 well-shaped effects, three 4-pattern songs that fit (minor-key play theme, a faster boss song, a slow title/dawn piece), no warnings. Judged from data only: the 7.5 s loop and the constant shot blip will feel repetitive, and music plays through pause |
| Depth | 3 | Six enemy types, three power-up kinds, chain scoring, bursts and a three-phase boss give plenty to learn once. But it is one fixed 2.5-minute night with nothing after the first win |

## Changes that would most improve it, in order

1. **Teach the damage rule and label the HUD.** On the first hit, show a short banner such
   as "HITS DIM THE LANTERN". Make the burst stars and power pips visibly different from
   lives, for example a tiny "B" by the stars.
2. **Give a reason to play again after winning.** For example a second, harder night unlocked
   by `SLOT_WON`, or a "dawn rank" from light left plus the best multiplier. Show it on the
   title next to the spark.
3. **Make pause truly pause** (bug 1): stop banners, flashes and shake, and lower or stop
   the music (bug 4).
4. **Signal beetles as the heavy threat**: a distinct outline or warning pulse, or the
   lantern flickering when one is within ~60 px.
5. **Score the boss fight**: a few points per hit, or the chain continuing through it, so
   the counter is not frozen for 40 seconds.
6. **Vary the soundtrack**: add a second set of patterns to song 0 for midnight and the
   darkest hour, and make the shot blip quieter or play it every other shot.
7. **Make the pickups different shapes or colours** (oil gold, spark white, power orange
   arrow) and say what they do the first time each is collected.
8. **Guard the same-tick boss-kill and lantern-out case** (bug 2), and clear enemies from
   the game-over screen (bug 3).
9. **Shorten the opening breath on retries**, for example 45 ticks instead of 90.
10. Tighten the palette toward the brief's 4–7 colours per scene. This is optional: the
    current look works.

## Session scripts

Hand-written newcomer session (s1). The firefly is hit at about 1,680:

```input
# session 1: newcomer - press A, hold fire, weave up and down a bit
0:- 60:A 62:- 150:A 240:A+UP 260:A 330:A+DOWN 350:A 420:A+UP 440:A 520:A+DOWN 545:A 620:A+RIGHT 650:A 700:A+UP 720:A 800:A+DOWN 830:A 900:A+LEFT 920:A 1000:A+UP 1020:A 1100:A+DOWN 1130:A 1200:A+UP 1220:A
```

Idle until game over (state 2 at about 815, panel at 950, A accepted from about 1000):
`--keys "0:- 60:A 62:-" --ticks 1100 --strip 600:1100:25`

Corners and holding everything:

```input
# corners: top-left, top-right, bottom-right, bottom-left, then every button but START
0:- 60:A 62:- 100:A+UP+LEFT 200:A+UP+RIGHT 330:A+DOWN+RIGHT 460:A+DOWN+LEFT 600:UP+DOWN+LEFT+RIGHT+A+B 700:-
```

Pause inside the win sequence: take any winning script and append, for example,
`8301:START 8303:- 8361:START 8363:-`. This pauses during the boss's death freeze, and it
resumes cleanly. I tried ticks 8301, 8320, 8470 and 8605 and all were fine.

The expert bot that won 3 of 6 games. Save it as `out/playtest/moth-patrol/bot2.mjs` and
run `node out/playtest/moth-patrol/bot2.mjs 12000 out/playtest/moth-patrol/bot2-143.txt 143`.
It writes the input script. With a title wait of 143 it wins with 26,820:
- boss at 5,880
- boss killed at 8,300
- dawn at 8,610

```js
import { readFileSync, writeFileSync } from 'node:fs'
import { recordScript } from '../../../src/host/bot.js'
const [T = '12000', out = '/dev/stdout', titleWait = '60', mode = 'expert'] = process.argv.slice(2)
const cart = readFileSync('games/moth-patrol.lantern', 'utf8')
let games = 0
const { script } = recordScript(cart, ({ tick, read }) => {
  const st = read('state')
  if (tick < +titleWait) return '-'
  if (st === 0) return games === 0 && tick % 30 < 2 ? 'A' : '-'
  if (st !== 1) return '-'
  games = 1
  const px = read('px'), py = read('py')
  const en = read('enemies').filter(e => e.alive)
  const eb = read('ebul').filter(b => b.alive)
  const pk = read('pickups').filter(p => p.alive)
  const boss = read('boss')
  let targetX = 50, targetY = 64, tgt = null, best = 1e9
  for (const e of en) {
    if (e.x > 196) continue
    const s = e.x * (e.kind === 3 || e.kind === 2 ? 0.6 : 1) + Math.abs(e.y - py) * 0.3
    if (s < best) { best = s; tgt = e }
  }
  if (boss.on) { tgt = { x: boss.x, y: boss.y }; targetX = 40 }
  if (tgt) { targetY = tgt.y; if (tgt.x < px + 6) targetX = Math.max(12, tgt.x - 24) }
  for (const p of pk) if (p.x < 170 && p.x > 10) { targetX = p.x; targetY = p.y; break }
  let near = 0, up = 0, down = 0
  for (const b of eb) { const dx = b.x - px, dy = b.y - py
    if (dx > -8 && dx < 36 && Math.abs(dy) < 12) { near++; if (dy > 0) up++; else down++ } }
  for (const e of en) { const dx = e.x - px, dy = e.y - py
    if (dx > -10 && dx < 16 && Math.abs(dy) < 12) { near += 2; if (dy > 0) up++; else down++ } }
  const keys = ['A']
  if (near) {
    targetY = up >= down ? py - 18 : py + 18
    if (targetY < 20) targetY = py + 18
    if (targetY > 116) targetY = py - 18
  }
  if (mode !== 'nobomb' && read('bursts') > 0 && read('burst_r') < 0 && read('invuln') === 0 &&
      (near >= 4 || en.some(e => e.x < 34 && (e.kind === 3 || e.kind === 2 || read('light') < 40)))) keys.push('B')
  if (targetY < py - 2) keys.push('UP'); else if (targetY > py + 2) keys.push('DOWN')
  if (targetX < px - 3) keys.push('LEFT'); else if (targetX > px + 3) keys.push('RIGHT')
  return keys.join('+')
}, { ticks: +T })
writeFileSync(out, '# bot2 ' + mode + ' titleWait ' + titleWait + '\n' + script + '\n')
```
