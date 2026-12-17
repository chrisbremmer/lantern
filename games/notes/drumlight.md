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
saved best.

The charts really are the music: each song has a silent chart pattern on channel 2
whose notes name a drum by instrument (8 kick, 9 snare, 10 tom, 11 chime).
`build_chart()` reads the order list and those patterns straight out of sound RAM and
turns each note into a hit time (ticks of the earlier order rows + row x speed). A
checker run against the sound chip's status mirror confirmed every chart note lands
on exactly the tick the game expects, for all three songs and after a pause/resume.

## Controls

| Button | In a song | On the title |
|--------|-----------|--------------|
| LEFT   | kick lane (red) | previous song |
| DOWN   | snare lane (orange) | |
| UP or B | tom lane (yellow) | |
| RIGHT or A | chime lane (white) | next song (RIGHT) / start (A) |
| START  | pause; START again rewinds to the start of the current order row and counts in 3-2-1 | start |

On the results screen A (or START) first finishes the score tally, then returns to
the title.

## Timing

`clk` counts ticks from the tick on which `music()` is called (row 0 of the song is
applied on that same tick). A note at time `t` is PERFECT when pressed on the tick
where `clk == t`: windows are +-3 ticks PERFECT, +-6 GREAT, +-9 GOOD; a press 10-13
ticks early takes the note as a MISS; a note 10 ticks late is missed. A press with no
note near costs 1 point of flame once the song is under way (so mashing fails).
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
| `cnt[0..3]` | PERFECT, GREAT, GOOD, MISS counts |
| `acc`, `grade`, `failed`, `new_best` | results (grade 0 F .. 5 S) |
| `paused`, `resume_k` | pause; order row resumed from (-1: none) |
| `drift` | clock corrections made by `resync()` (should be 0) |

Save slots: `2*s` best score of song `s`, `2*s+1` best grade, slot 6 the last song
chosen. Sound: patterns 0-39 music (13-14 per song), 40-43 the drums, 44 miss,
45 blip, 46 clear fanfare, 47 failure. Songs 0-2 are the three songs, 3 the title
loop, 7 is rewritten at run time to resume from an order row.

## Input scripts

All run from power-on with a fresh save, e.g.
`node src/cli/lantern.js run games/drumlight.lantern --keys "SCRIPT" --ticks N --shot ...`

- **Title**: `0:-` — shot at 60.
- **Song select**: `0:- 30:RIGHT 32:- 60:RIGHT 62:-` — THOUSAND WICKS selected at 70;
  one more RIGHT wraps to FIRST LIGHT.
- **Into a song**: `0:- 40:A 42:-` — fade in by 60, "FIRST LIGHT / GET READY" banner
  until about 300, first lights land from tick ~350.
- **Game over (idle)**: `0:- 40:A 42:-` with `--ticks 1000` — nobody plays the drums,
  the candle burns down, state 2 ("THE LIGHTS WENT OUT") at tick ~770, results with an
  F at ~900.
- **Pause and resume**: `0:- 40:A 42:- 400:START 402:- 460:START 462:-` — PAUSED at
  430; at 460 the song rewinds to its order row 1 (clk 288) and counts in from clk 180;
  the music restarts at tick ~568.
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

Measured with it: perfect play gets every note PERFECT on all three songs; timing
errors of up to +-5 ticks with 8% skipped notes clear THOUSAND WICKS with a B;
+-7 ticks with 15% skipped fails it; FIRST LIGHT is cleared even with 20% skipped.

## Performance

`lantern profile --demo --ticks 3600`: average 3.1% of the budget, peak 12.6% on
tick 0 (`init` reads the font for the big lettering); no lag frames.
