# Drumlight — notes

## The design in a paragraph

The lantern festival band has lost its drummer, and you are the replacement. Lights
(paper lanterns) fall down four lanes towards four drums on the hit line; press the
lane's button as a light lands and you play that drum — kick, snare, tom or chime.
The band (lead and bass) plays on its own; the drum part is yours, so a miss is a
beat that is simply not there. Every hit keeps the candle on the right burning;
misses melt it, and when it goes out the song fails. The combo lights the twelve
lanterns strung across the sky, one per four hits, and every four lit lanterns raise
the score multiplier (x2, x3, x4); a miss puts them all out. Three songs of rising
difficulty — FIRST LIGHT (100 bpm, quarter notes, teaches one lane at a time),
MOTH PARADE (112 bpm, eighths and a 16th double), THOUSAND WICKS (129 bpm, eighths
with 16th runs) — each ends in a grade (S A B C D, or F for a failed song) and a
saved best. A failed song saves no score, but the song card remembers how far the
best try got ("CANDLE OUT AT 62%"). B on the results screen (or in the pause panel)
plays the song again straight away, with a one-bar count-in instead of the intro.

The charts really are the music: each song has a silent chart pattern on channel 2
whose notes name a drum by instrument (8 kick, 9 snare, 10 tom, 11 chime).
`build_chart()` reads the order list and those patterns straight out of sound RAM and
turns each note into a hit time (ticks of the earlier order rows + row x speed). A
checker run against the sound chip's status mirror confirmed every chart note lands
on exactly the tick the game expects, for all three songs and after a pause/resume.

## Controls

| Button | In a song | On the title |
|--------|-----------|--------------|
| LEFT   | kick lane (red) | previous song (the list does not wrap) |
| DOWN   | snare lane (orange) | |
| UP or B | tom lane (yellow) | |
| RIGHT or A | chime lane (white) | next song (RIGHT) / start (A) |
| START  | pause (at the end of the tick, so a drum pressed on the same tick counts); START again rewinds to the start of the current order row and counts in 3-2-1 | start |
| B while paused | restart the song (quick retry) | |

On the results screen a press first finishes the score tally; half a second after the
tally, A (or START) returns to the title and B plays the same song again.

## Timing

`clk` counts ticks from the tick on which `music()` is called (row 0 of the song is
applied on that same tick). A note at time `t` is PERFECT when pressed on the tick
where `clk == t`: windows are +-3 ticks PERFECT, +-6 GREAT, +-9 GOOD; a press 10-13
ticks early takes the note as a MISS; a note 10 ticks late is missed. A press with no
note near (a **stray beat**) costs 1 point of flame, so mashing fails, but only while
lights are still coming: never before `first_t - 30`, never in a count-in
(`clk < start_clk`), and never once every light is judged, so drumming along to the
outro is free and a cleared song can no longer fail. A stray beat shows a grey cross
rising off the drum, a drop of wax running down the candle and a guttering flame, and
the results count them ("STRAY BEATS").
Flame per miss: 5 / 8 / 8 (FIRST LIGHT / MOTH PARADE / THOUSAND WICKS); the candle
starts at 60 and a PERFECT gives back 2, a GREAT 1.
`resync()` re-aligns `clk` to the order row the sequencer reports if a frame ever
lagged (`drift` counts corrections; it has stayed 0 in every run).

## Feel, and one thing left out on purpose

Hits light the drum in the lane's colour, push a beam of light up the lane, throw
sparks and an expanding ring (a second, ice-blue ring for PERFECT), and pop the
judgement (with EARLY/LATE under GREAT and GOOD). Misses grey the light out and let it
fall past the drum, shake the field when lanterns were lit, and the lit lanterns cool
through ember colours and go dark. Below a quarter of the candle the sky pulses red.
The receptors and beat lines pulse on every beat; a full string of twelve lanterns
flashes the screen. There is **no freeze frame**: stopping the game for even a few
frames would stop the notes while the music plays on, which in a rhythm game reads as
lag. Fades cover every screen change instead.

## Important globals

| Global | Meaning |
|--------|---------|
| `state` | 0 title, 1 play, 2 failing (lights going out), 3 results |
| `st`, `anim` | frames in the state, frames since power-on |
| `pending`, `fade` | state to enter after the fade-out; palette fade 0..1 |
| `sel`, `song` | song chosen on the title / being played (0-2) |
| `clk`, `start_clk`, `music_on` | song clock (ticks); clk at which music (re)starts |
| `nt[i]`, `nl[i]`, `nj[i]`, `ncount` | chart: hit time, lane, 0 waiting / 1 hit / 2 missed |
| `nfirst`, `dfirst` | first unjudged note; first note still on screen |
| `rs[k]`, `nrows`, `song_len`, `song_speed` | start tick of each order row; song length |
| `score`, `combo`, `max_combo`, `mult`, `lit` | scoring; lit lanterns (combo / 4, max 12) |
| `life` | the candle, 0-100 (starts 60); 0 fails the song |
| `cnt[0..3]`, `stray` | PERFECT, GREAT, GOOD, MISS counts; stray beats |
| `acc`, `grade`, `failed`, `new_best` | results (grade 0 F .. 5 S) |
| `tally_at` | `st` when the results tally finished (-1 before); input waits 30 ticks after it |
| `best[s]`, `best_grade[s]`, `tried[s]` | saved best score, grade, furthest failed try (%) |
| `paused`, `resume_k` | pause; order row resumed from (-1: none) |
| `retry` | the next song start skips the intro (one-bar count-in into the first light's row) |
| `rstray[l]`, `drip` | stray-beat cross per lane; candle drip / guttering flame |
| `drift` | clock corrections made by `resync()` (should be 0) |

Save slots: `2*s` best score of song `s`, `2*s+1` best grade, slot 6 the last song
chosen, `7+s` how far (% of lights judged) the furthest failed try of song `s` got. Sound: patterns 0-39 music (13-14 per song), 40-43 the drums, 44 miss,
45 blip, 46 clear fanfare, 47 failure. Songs 0-2 are the three songs, 3 the title
loop, 7 is rewritten at run time to resume from an order row.

## Input scripts

All run from power-on with a fresh save, e.g.
`node src/cli/lantern.js run games/drumlight.lantern --keys "SCRIPT" --ticks N --shot ...`

- **Title**: `0:-` — shot at 60.
- **Song select**: `0:- 30:RIGHT 32:- 60:RIGHT 62:-` — THOUSAND WICKS ("FIERCE",
  three lit lanterns) selected at 70; one more RIGHT does nothing (the list does not
  wrap, the `>` greys out). `0:- 30:LEFT 32:-` stays on FIRST LIGHT.
- **Into a song**: `0:- 40:A 42:-` — fade in by 60, "FIRST LIGHT / GET READY" banner
  until about 300, first lights land from tick ~350.
- **Game over (idle)**: `0:- 40:A 42:-` with `--ticks 1000` — nobody plays the drums,
  the candle burns down, state 2 ("THE LIGHTS WENT OUT") at tick ~770, results with an
  F at ~900.
- **The failed try on the song card**: `0:- 40:A 42:- 960:A 961:-` with a fresh
  `--save FILE` and `--ticks 1060` — the idle game over above, then A back to the
  title: the card reads "CANDLE OUT AT 12%" (slot 7 = 12).
- **Pause and resume**: `0:- 40:A 42:- 400:START 402:- 460:START 462:-` — paused from
  the end of tick 400 (clk 326); at 460 the song rewinds to its order row 1 (clk 288)
  and counts in from clk 189; the music restarts at tick ~568.
- **Pause and restart**: `0:- 40:A 42:- 400:START 402:- 430:B 432:-` — the pause panel
  (high in the field: PAUSED / START: GO ON / B: RESTART), then a fresh song with a
  4-3-2-1 count-in; music and the first light at tick ~585.
- **A stray beat**: `0:- 44:A 45:- 420:DOWN 421:-`, `--strip 420:444:3` — the DOWN drum
  sounds, a grey cross rises off it, wax runs down the candle and the flame gutters;
  `stray` = 1.
- **Mashing fails, and says why**: `0:- 30:A 32:-` followed by DOWN for one tick every
  4 ticks from 300 to 696 (generator below), `--ticks 1000` — the lights go out at
  tick 482 and the results show MISS 4 and STRAY BEATS 40 (in red).

```js
let s = '0:- 30:A 32:-'
for (let t = 300; t < 700; t += 4) s += ` ${t}:DOWN ${t + 1}:-`
console.log(s)
```
- **A full clear with every note PERFECT (FIRST LIGHT, grade S, 27,900), then back to
  the title** — results at tick ~3580, title again at ~3780. Run with `--ticks 3900`:

```input
0:- 44:A 45:- 366:LEFT 368:- 402:LEFT 404:- 438:LEFT 440:- 474:LEFT 476:- 510:LEFT 512:- 546:LEFT 
548:- 582:LEFT 584:- 618:LEFT 620:- 654:LEFT 656:- 690:LEFT 692:- 726:LEFT 728:- 762:LEFT 764:- 
798:LEFT 800:- 834:LEFT 836:- 870:LEFT 872:- 906:LEFT 908:- 942:LEFT 944:- 978:DOWN 980:- 1014:LEFT 
1016:- 1050:DOWN 1052:- 1086:LEFT 1088:- 1122:DOWN 1124:- 1158:LEFT 1160:- 1194:DOWN 1196:- 
1230:LEFT 1232:- 1266:DOWN 1268:- 1302:LEFT 1304:- 1338:DOWN 1340:- 1374:LEFT 1376:- 1410:DOWN 
1412:- 1446:LEFT 1448:- 1482:DOWN 1484:- 1518:LEFT 1520:- 1554:DOWN 1556:- 1590:LEFT 1592:- 
1626:DOWN 1628:- 1662:LEFT 1664:- 1698:DOWN 1700:- 1734:B 1736:- 1770:B 1772:- 1806:LEFT 1808:- 
1842:DOWN 1844:- 1878:LEFT 1880:- 1914:DOWN 1916:- 1950:LEFT 1952:- 1986:DOWN 1988:- 2022:B 2024:- 
2058:UP 2060:- 2094:RIGHT 2096:- 2130:DOWN 2132:- 2166:LEFT 2168:- 2184:LEFT 2186:- 2202:DOWN 
2204:- 2238:LEFT 2240:- 2274:DOWN 2276:- 2310:UP 2312:- 2328:UP 2330:- 2346:DOWN 2348:- 2382:RIGHT 
2384:- 2418:DOWN 2420:- 2454:LEFT 2456:- 2472:LEFT 2474:- 2490:DOWN 2492:- 2526:LEFT 2528:- 
2562:DOWN 2564:- 2598:UP 2600:- 2616:UP 2618:- 2634:DOWN 2636:- 2670:LEFT 2672:- 2706:DOWN 2708:- 
2742:LEFT 2744:- 2778:DOWN 2780:- 2814:LEFT 2816:- 2850:DOWN 2852:- 2886:UP 2888:- 2922:UP 2924:- 
2958:A 2960:- 2994:DOWN 2996:- 3030:LEFT 3032:- 3048:LEFT 3050:- 3066:DOWN 3068:- 3102:LEFT 3104:- 
3138:DOWN 3140:- 3174:UP 3176:- 3192:UP 3194:- 3210:DOWN 3212:- 3246:A 3248:- 3282:DOWN 3284:- 
3318:LEFT 3320:- 3354:DOWN 3356:- 3390:UP 3392:- 3426:UP 3428:- 3462:A 3464:- 3780:A 3781:-
```

  Variants of this script:
  - **Quick retry**: replace `3780:A 3781:-` with `3780:B 3781:-`, `--ticks 4100` — the
    results fade straight into FIRST LIGHT again with a 4-3-2-1 count-in; music and
    the first light at tick ~3935 (2.5 s after B, instead of 5.3 s through the intro).
  - **Drumming along to the outro cannot fail a cleared song** (the playtest's bug 1):
    drop `3780:A 3781:-` and append the output of the generator below, `--ticks 3800
    --save FILE` with a fresh FILE — FULL COMBO, S, 27,900, saved; `stray` stays 0.
    Before the fix the same input put the lights out at ~3560 with an F and saved
    nothing.
  - **A cleared song with five outro taps**: keep only the tokens before `2886` (the
    last 19 lights are missed, the song still clears with 5 flame left) and add
    `3500:LEFT 3502:- 3510:LEFT 3512:- 3520:LEFT 3522:- 3530:LEFT 3532:- 3540:LEFT
    3542:-` — SONG CLEAR, B, 20,300 saved (before the fix: F, nothing saved).

```js
let s = ''
for (let t = 3474; t < 3574; t += 2) s += ` ${t}:LEFT+DOWN+UP+RIGHT ${t + 1}:-`
console.log(s)
```

- **The demo** (`--demo`): picks MOTH PARADE and plays it well with a few mistakes;
  the poster (tick 2568) is mid-song with all twelve lanterns lit.

Longer scripts (other songs, sloppier play, a pause in a busy part) are easiest to
record with this bot, which reads the game's own chart (save it as
`out/games/drumlight/bot.mjs` and run `node out/games/drumlight/bot.mjs --song 2
--err 5 --miss 0.08 --seed 9 --ticks 4800 > s.txt`; `--stopat CLK` stops playing to
reach the game over, `--pause TICK` pauses, `--after title` returns to the title):

```js
// Records input scripts for Drumlight by playing it.
// node out/games/drumlight/bot.mjs --song 0 --ticks 4200 --err 2 --miss 0.05 --seed 7 [--idle N] [--after title|stay] [--pause T]
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { recordScript } from '../../../src/host/bot.js'

const here = dirname(fileURLToPath(import.meta.url))
const cart = readFileSync(join(here, '../../../games/drumlight.lantern'), 'utf8')
const args = Object.fromEntries(process.argv.slice(2).join(' ').split('--').filter(Boolean).map((a) => {
  const [k, v] = a.trim().split(/\s+/)
  return [k, v ?? '1']
}))
const SONG = Number(args.song ?? 0)
const TICKS = Number(args.ticks ?? 4200)
const ERR = Number(args.err ?? 0)        // max timing error in ticks (uniform +-)
const MISS = Number(args.miss ?? 0)      // chance to skip a note
const STOP_AT = Number(args.stopat ?? 1e9) // stop playing (let notes pass) from this clk
const PAUSE = Number(args.pause ?? -1)   // press START at this tick, and again 60 later
let seed = Number(args.seed ?? 1)
const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff }
const KEYS = ['LEFT', 'DOWN', 'UP', 'RIGHT']
const ALT = { 2: 'B', 3: 'A' }

const plan = new Map()   // note index -> planned clk of the press, or null to skip
let holdUntil = [-1e9, -1e9, -1e9, -1e9]
const holdKey = ['LEFT', 'DOWN', 'UP', 'RIGHT']
let titlePresses = 0
let lastState = -1
let stateSince = 0
let finished = false
const { script, machine } = recordScript(cart, ({ tick, read }) => {
  if (tick < 2) return '-'
  if (PAUSE >= 0 && (tick === PAUSE || tick === PAUSE + 60)) return 'START'
  const state = read('state')
  if (state !== lastState) { if (lastState === 3 && state === 0) finished = true; lastState = state; stateSince = tick }
  if (finished) return '-'
  if (read('pending') >= 0) return '-'
  if (state === 0) {
    const sel = read('sel')
    if (sel !== SONG) return (tick % 8 < 2) ? 'RIGHT' : '-'
    if (titlePresses < 1 && tick - stateSince > 40 && tick % 4 < 2) { if (tick % 4 === 1) titlePresses++; return 'A' }
    return '-'
  }
  if (state === 3) {
    if (args.after === 'title' && tick - stateSince > 200 && tick % 30 < 2) return 'A'
    return '-'
  }
  if (state !== 1) return '-'
  titlePresses = 0
  const clk = read('clk') + 1   // the value the coming update will use
  if (read('paused')) { holdUntil = [-1e9, -1e9, -1e9, -1e9]; return '-' }
  const nfirst = read('nfirst')
  const n = read('ncount')
  const held = []
  for (let i = nfirst; i < Math.min(n, nfirst + 16); i++) {
    const t = read(`nt[${i}]`)
    if (t > clk + 20) break
    if (read(`nj[${i}]`) !== 0) continue
    if (!plan.has(i)) {
      if (t >= STOP_AT || rand() < MISS) plan.set(i, null)
      else plan.set(i, t + Math.round((rand() * 2 - 1) * ERR))
    }
    const at = plan.get(i)
    if (at === clk) {
      const l = read(`nl[${i}]`)
      holdUntil[l] = clk + 2
      holdKey[l] = l >= 2 && (tick >> 7) % 2 ? ALT[l] : KEYS[l]
    }
  }
  for (let l = 0; l < 4; l++) {
    if (clk < holdUntil[l]) held.push(holdKey[l])
  }
  return held.length ? held.join('+') : '-'
}, { ticks: TICKS })
console.log(script)
const ram = machine
console.error(JSON.stringify({ frame: machine.frame ?? null }))
```

Measured with it (after the playtest changes): perfect play gets every note PERFECT on
all three songs. THOUSAND WICKS: +-6 ticks clears with a B (85%, 8 misses); +-7 ticks
with 10% skipped clears with a C (it failed before the drain was softened: six early
misses at 10 flame each put the candle out); +-8 with 15% skipped and +-9 with 10%
skipped still fail. FIRST LIGHT is cleared even with 20% skipped.

## Performance

`lantern profile` of THOUSAND WICKS played well (4,800 ticks): average 3.2% of the
budget, peak 12.8% on tick 0 (`init` reads the font for the big lettering); no lag
frames. `lantern verify`: 100% of frames, two runs identical.

## Changes after playtest

The playtest (`notes/playtest/drumlight.md`, verdict needs-work) listed five bugs and a
polish list. Each bug was reproduced with its input script before the change and
re-run after it (scripts above; the repros live in `out/games/drumlight/pt/`).

Fixed:

1. **Bug 1 (major): drumming after the last note could fail a cleared song.** Stray
   beats now cost flame only while unjudged lights remain (and not in a count-in), so
   the outro is free. Repro A (5 outro taps): F and nothing saved before, SONG CLEAR B
   20,300 saved after. Repro B (full combo, then four-lane mash through the outro): F
   before, FULL COMBO S 27,900 saved after.
2. **Bug 2: the stray-press cost was invisible.** A stray beat now shows a grey cross
   over the drum, a drop of wax down the candle and a guttering flame, and the results
   list STRAY BEATS (red when not zero). The mash repro still fails (the rule is
   kept), but the result now says MISS 4, STRAY BEATS 40.
3. **Bug 3: a failed song left the card at "NOT YET PLAYED".** Slots 7-9 keep the
   furthest failed try; the card reads "CANDLE OUT AT 12%" until the song is cleared.
4. **Bug 4: START and a drum on the same tick dropped the drum.** START now pauses at
   the end of the tick. The repro (`3480:RIGHT+START`) went from MISS 1 to 93 PERFECT,
   MISS 0.
5. **Bug 5: pausing on the tick of the fatal miss replayed an empty bar.** Same change:
   the miss is judged on that tick and the song fails at once (tick ~3490 instead of
   3916 in the repro).
6. **Lights hidden behind the drums at the hit moment**: lights are now drawn over the
   drums, and the judgement text behind the lights.
7. **Hit rings covering the next lights**: rings are clipped to their own lane.
8. **Title card**: difficulty word and pips (GENTLE / LIVELY / FIERCE), the list no
   longer wraps (LEFT from the first song cannot land on the hardest), a line "DRUMS:
   D-PAD, OR B AND A"; the in-game B and A marks are brighter.
9. **Thousand Wicks drain** softened from 10 to 8 flame per miss.
10. **Waiting on a retry**: B on the results (or in the pause panel) restarts the song
    with a one-bar count-in instead of the 4.8 s intro (first light 2.5 s after B).
11. **Mashing A through the results**: input waits half a second after the tally, so
    the result and NEW BEST are seen.
12. **The pause panel** moved high in the field, so the lights about to land stay in
    view.

Left, and why:

- **More content** (a fourth song or chart variants): the biggest remaining weakness,
  about 3.5 minutes of songs. A new song means composing 13-14 patterns plus a chart;
  it was not worth risking the three finished songs for it in this pass.
- **Rewinding to just before the next unjudged light** (bug 5's second idea): the
  sequencer can only restart a song at an order row, so the rewind stays at the start
  of the current row. The odd empty replay the playtester saw is gone with fix 5.
- **The four-lane drum roll still fails within seconds**, by design: mashing must not
  pay. It is now visible why.
