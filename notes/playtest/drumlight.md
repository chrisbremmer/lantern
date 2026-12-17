# Playtest: Drumlight (`games/drumlight.lantern`)

**Verdict: needs work, but only a little.** One fix is needed before it ships: drumming
after the last note can fail a song you have already cleared, a full combo included.
The rest is polish. It is the best-feeling game I have tested on this console. The
charts sit exactly on the music, the timing windows are fair, and the "you are the
missing drummer" idea makes every hit sound like part of the song.

Scores (1–5): **clarity 4 · feel 4 · fairness 3 · looks 4 · sound 4 · depth 3**

## How I tested

- I read only the brief, the roster pitch, the guide's testing sections, `--help`
  and the cart header first. I read no source and no notes until the end.
- I played by input script and by a **screen-reading bot**
  (`out/playtest/drumlight/bot/player.mjs`). The bot sees only the presented frame
  (`machine.front`) and never the game's globals. In each lane it finds the falling
  lights, measures how fast they fall, and presses when it predicts a light is on the
  drum. A small seeded random error makes it play like a person: `JIT` is timing error
  in ticks, `MISS` is the chance to skip a note, `BIAS` makes it press early or late,
  `MASH` adds random extra presses, `PAUSES` taps START, `STOPAT` stops playing, and
  `LOOP` plays every song in one sitting. Helper scripts in the same folder:
  - `judge.mjs` logs each judgement as it appears on screen;
  - `audio.mjs` logs the sound chip's song, order row, sfx and note triggers each tick;
  - `candle.mjs` measures the candle's height in pixels;
  - `lightsout.mjs` finds the tick of "THE LIGHTS WENT OUT".
- Play time: more than 25 minutes of game time over about 40 sessions. All three songs
  were full-combo'd by the precise bot. There were human-like runs at ±2 to ±8 tick
  error, late and early players, skipped notes, idle, mashing, holding every button, a
  random masher for 20,000 ticks, a 13,000-tick sitting through all three songs, and
  pauses at awkward moments. I also tested restarts with `--save`.
- Only at the end did I read `games/notes/drumlight.md` and the source. I used them to
  confirm causes and to run the maker's scripts.
- `out/` is git-ignored, so the scripts that matter are written out in full below.

## What playing it was like

**Title (tick 30–600, `0:-`).** This is a handsome screen. DRUMLIGHT is in big orange
pixel lettering under a string of glowing paper lanterns, with a night town below. The
line "DRUM WHEN THE LIGHTS LAND" is the instruction, and there is a song card with
`<` `>`, three dots, "NOT YET PLAYED" and a blinking PRESS A. The title loop plays the
first half of Moth Parade. In ten seconds I knew to pick a song and press A. I did not
yet know which buttons drum, but the play field answers that at once: each drum shows
its arrow, and small B and A marks sit under the UP and RIGHT drums.

**First song, as a newcomer (`0:- 60:A 62:-`, strip 60–900).** A fade, then a
"FIRST LIGHT / GET READY" banner over a 4.8-second intro bar, with beat lines scrolling
down the four lanes. The first lights (red, LEFT lane only) land about 5.3 s after A.
The first ~25 s use one or two lanes, and the first RIGHT note does not come until
about 30 s. That teaches without text, as the brief asks. If you idle, each missed
light greys out and falls past its drum, MISS appears, the candle on the right shrinks,
and the sky pulses red when it gets low. At about tick 800 "THE LIGHTS WENT OUT" fades
in, followed by an F results screen. Nothing more is needed to understand what went
wrong.

**Getting good.** Hits feel crisp. The drum lights in the lane's colour, a beam shoots
up the lane, sparks fly and a ring expands, with an extra ice-blue ring for PERFECT. The
combo number sits as a big watermark behind the lanes, and the lanterns across the top
light one per four hits. Each four lit lanterns raise the multiplier (x2, x3, x4), and
at twelve the screen flashes. A miss puts every lantern out with a little shake. That
is good tension: you feel the string of lights you are about to lose. Timing windows
measured by single presses on the first note (tick 382 in `0:- 60:A 61:-`):

| press offset (ticks) | −14 | −12…−10 | −9…−7 | −6…−4 | −3…+3 | +4…+6 | +7…+9 | ≥+10 |
|---|---|---|---|---|---|---|---|---|
| result | ignored | MISS (EARLY) | GOOD | GREAT | PERFECT | GREAT | GOOD | missed |

That is ±50 ms for PERFECT and ±150 ms for GOOD: generous and symmetric. Feedback text
and the drum sound arrive on the same tick as the press. The sound log shows each
PERFECT drum hit starting on the exact tick of the silent chart note on channel 2, for
every note I checked, so the charts really are the music.

Results across play styles (bot sessions; script files are in `out/playtest/drumlight/bot/`):

| style | song | result |
|---|---|---|
| precise | all three | FULL COMBO, 100 %, grade S (27,900 / 75,500 / 95,100) |
| ±3 ticks | First Light / Moth Parade / Thousand Wicks | S 97 % / FC 99 % / FC 98 % |
| ±5 ticks | Moth Parade | clear, A, 90 % |
| ±8 ticks | Moth Parade | clear, B, 78 % |
| always 4 late (+2 jitter) | Moth Parade | clear, C, 72 % (mostly GREAT) |
| always 5 early | Moth Parade | clear, B, 77 % |
| ±7 ticks, skips 15 % | First Light | clear, C, 70 % |
| ±3 ticks, skips 10 % | Thousand Wicks | clear, B, 85 % |
| ±6 ticks | Thousand Wicks | lights out halfway |
| idle | any | lights out after 12 misses (~tick 800) |
| four-lane drum roll | First Light | lights out within 1 s of the first note |
| hold every button | First Light | nothing registers; lights out as when idle |

Difficulty rises nicely: quarter notes, then eighths with doubles, then 16th runs at
129 bpm. Thousand Wicks punishes sloppiness hard. A miss there costs 10 flame, a PERFECT
gives back only 2, and the candle starts at 60, so six straight misses at the start
fail it. That is fair for the last song, but it is steep. Sessions are short: about one
minute per song and three songs in all.

**Pause.** START pauses. A second START rewinds to the start of the current bar and
counts in 3-2-1 with blips. Lights you already hit stay hit, and the music comes back
in sync. This is the right design for a rhythm game, and it held up under everything I
tried: pausing in GET READY, START spam, pausing on the last note, after the last note,
and on the tick of the fatal miss.

## Bugs

### 1. MAJOR: drumming after the last note can fail a song you already cleared, even a full combo

A press with no light nearby costs 1 flame "once the song is under way". That check
also runs after the last note, during the ~2 s outro before the results screen. A player
who celebrates by drumming along to the outro can burn the candle out. The game then
shows **THE LIGHTS WENT OUT, grade F**, next to MISS 0 and ACCURACY 100 %, and **saves
nothing**. The game plays a drum sound on every press, so drumming along is exactly
what the game invites.

Repro A (5 taps), from a fresh save, `--ticks 3800 --text 3799`. Use the maker's
full-clear script from `games/notes/drumlight.md`, but keep only the tokens before
`2886`, so the last 19 lights are missed and the song still clears with 5 flame left.
Then add five LEFT taps after the last light:

```input
0:- 44:A 45:- 366:LEFT 368:- 402:LEFT 404:- 438:LEFT 440:- 474:LEFT 476:- 510:LEFT 512:- 546:LEFT 548:- 582:LEFT 584:- 618:LEFT 620:- 654:LEFT 656:- 690:LEFT 692:- 726:LEFT 728:- 762:LEFT 764:- 798:LEFT 800:- 834:LEFT 836:- 870:LEFT 872:- 906:LEFT 908:- 942:LEFT 944:- 978:DOWN 980:- 1014:LEFT 1016:- 1050:DOWN 1052:- 1086:LEFT 1088:- 1122:DOWN 1124:- 1158:LEFT 1160:- 1194:DOWN 1196:- 1230:LEFT 1232:- 1266:DOWN 1268:- 1302:LEFT 1304:- 1338:DOWN 1340:- 1374:LEFT 1376:- 1410:DOWN 1412:- 1446:LEFT 1448:- 1482:DOWN 1484:- 1518:LEFT 1520:- 1554:DOWN 1556:- 1590:LEFT 1592:- 1626:DOWN 1628:- 1662:LEFT 1664:- 1698:DOWN 1700:- 1734:B 1736:- 1770:B 1772:- 1806:LEFT 1808:- 1842:DOWN 1844:- 1878:LEFT 1880:- 1914:DOWN 1916:- 1950:LEFT 1952:- 1986:DOWN 1988:- 2022:B 2024:- 2058:UP 2060:- 2094:RIGHT 2096:- 2130:DOWN 2132:- 2166:LEFT 2168:- 2184:LEFT 2186:- 2202:DOWN 2204:- 2238:LEFT 2240:- 2274:DOWN 2276:- 2310:UP 2312:- 2328:UP 2330:- 2346:DOWN 2348:- 2382:RIGHT 2384:- 2418:DOWN 2420:- 2454:LEFT 2456:- 2472:LEFT 2474:- 2490:DOWN 2492:- 2526:LEFT 2528:- 2562:DOWN 2564:- 2598:UP 2600:- 2616:UP 2618:- 2634:DOWN 2636:- 2670:LEFT 2672:- 2706:DOWN 2708:- 2742:LEFT 2744:- 2778:DOWN 2780:- 2814:LEFT 2816:- 2850:DOWN 2852:-
3500:LEFT 3502:- 3510:LEFT 3512:- 3520:LEFT 3522:- 3530:LEFT 3532:- 3540:LEFT 3542:-
```

With no taps, or four taps, the result is SONG CLEAR (grade B, 20,300, which saves a
best). With five taps it is THE LIGHTS WENT OUT, F, and the save stays empty.

Repro B (a perfect run lost): take the maker's full-clear script, drop `3780:A 3781:-`,
and add `LEFT+DOWN+UP+RIGHT` on every even tick from 3474 to 3572, releasing on the odd
ticks:
``node -e 'let s="";for(let t=3474;t<3574;t+=2)s+=` ${t}:LEFT+DOWN+UP+RIGHT ${t+1}:-`;console.log(s)'``.
Result: 93 PERFECT, MISS 0, 100 %, "THE LIGHTS WENT OUT", F, nothing saved. Filmstrip
`out/playtest/drumlight/outro-mash/strip-3470-3640.png` (my bot's version): the candle
shrinks from tick 3500, the sky turns red at 3530, and the lights go out at 3560.

Cause (source): `hit_lane()` does `if clk > first_t - 30 { life -= 1 }` with no upper
bound. `update_play()` then checks `life <= 0` before it checks for the end of the
song. Fix: charge stray presses only while unjudged notes remain (`nfirst < ncount`),
or only up to the last note's time. Never fail once `nfirst >= ncount`.

### 2. MINOR: the cost of stray presses is invisible, so a mash failure is confusing

Pressing a lane with no light near it plays the drum, shows nothing and costs 1 flame.
There is no MISS text, no miss sound, and the press is not counted. Fast mashing
therefore fails a song after only a few real misses, and the results screen does not
explain why. Repro (fresh save, `--ticks 800 --strip 300:780:40`): `0:- 30:A 32:-`
followed by `DOWN` for one tick every 4 ticks from 300 to 696 (generator:
``for(t=300;t<700;t+=4) s+=` ${t}:DOWN ${t+1}:-` ``). The lights go out at tick 504
instead of 780 when idle. The results say **MISS 4**, and the DOWN lane never had a
light. Strip `out/playtest/drumlight/rollD/strip-300-780.png`, ticks 380–620. The
anti-mash rule itself is good; the player just needs to see it. For example: a small
grey "×" or a dull thud on a costly stray press, a flicker on the candle, and stray
presses counted on the results screen.

### 3. MINOR: a failed song records nothing, so the title still says "NOT YET PLAYED"

`finish_song()` saves only `if !failed`. After a 93-note run that scored 19,900 and
died on the very last light (repro: my bot run `bot/d2840.txt`, or see bug 1 repro A
with eight taps), the title card for First Light still reads "NOT YET PLAYED".
Restarting with the same `--save` file gives the same card. Not saving failed scores
is a fair rule for a rhythm game, but the card's wording is wrong. Say "NOT CLEARED
YET", or keep a best-attempt line.

### 4. MINOR: START and a drum pressed on the same tick drop the drum

`update_play()` handles START first and returns, so a lane pressed on that tick is
lost. Repro: my bot run `bot/s0-103.txt` with the token `3479:RIGHT` changed to
`3479:RIGHT+START`, then `3540:START 3542:-`. The final light is not judged before the
pause, comes round again after the count-in, and is then missed (MISS 1). This is
rare, and the press is arguably ambiguous, but processing lane presses before the pause
costs nothing.

### 5. MINOR / cosmetic: pausing on the tick of the fatal miss replays an empty bar before failing

Repro: my bot run `bot/d2840.txt` (stops playing at clk 2840) with `3488:START 3490:-
3560:START 3562:-` added. The pause takes the tick that would have put the candle out.
After the count-in, the whole last bar replays with a red sky and an empty field for
about 4 s. Then the final light comes round again, is missed, and the lights go out at
3916 instead of 3488 (strip `out/playtest/drumlight/e_po/strip-3480-4600.png`, ticks
3600–3920). The result is consistent, just odd to watch. A rewind that starts about one
beat before the next unjudged light would also shorten every ordinary resume.

No faults, lag or determinism problems in any run. The longest runs were 20,000 ticks
of a random masher over all buttons including START, and 20,000 ticks holding every
button from power-on. Holding every button does not start the game or score anything,
because presses are edges. Two identical runs match (`lantern verify`).

## Unclear, unfair, dull or ugly (with screenshots)

- **The note is behind the drum at the moment that matters.** Notes are drawn before
  the receptors, so a light sliding onto its drum is half covered by the ring at the
  exact hit tick. Strip `occl/strip-372-396.png` (`0:- 60:A 61:-`, ticks 378–386).
  Drawing the light over the receptor ring, or making the ring hollow where the light
  sits, would make the hit moment read better.
- **Judgement text sits in the lanes' path.** PERFECT/GREAT/MISS are printed at y≈64
  across the middle lanes, and lights fall through and under the text. You can see it
  in the library poster itself (demo, tick 2568: PERFECT over an UP light), in
  `s2dense/strip-2000-2240.png` at 2064 and 2192, and in the bot run at 9892–9904
  (`bot/loop.txt`). Move the text higher, or draw it behind the lights.
- **Hit rings in note colours cover the next lights in dense passages.** The expanding
  orange and red rings are about 40 px across, so they reach into neighbouring lanes
  just where the next lights arrive (`s2dense` 2064, 2080, 2096; `bot/loop.txt` 9884).
  My screen-reading bot lost lights under these rings on Thousand Wicks, and a person
  can too. Clip the rings to their own lane, or fade them faster.
- **The A/B marks are faint.** The B and A under the UP and RIGHT drums are dark purple
  on a dark lane (`n1/shot-400.png`). The title's how-to line never mentions buttons.
  This is fine for arrow players, but people who prefer A/B will not notice the option.
- **One LEFT press from the default song lands on the hardest song.** All songs are
  open from the start, and the list wraps. A curious newcomer who presses LEFT gets
  Thousand Wicks, where six misses fail the song. Showing difficulty pips on the card,
  or not wrapping, would help.
- **Waiting.** Every song starts with a full 4.8 s intro bar under GET READY, so the
  first light lands about 5.3 s after A on every retry. That is fine the first time and
  a little long on a quick retry.
- **Mashing A through the results** (`bot/amash.txt`, strip `amash/strip-3590-3760.png`)
  goes tally, title, new song within about one second. "NEW BEST!" only appears after
  the tally, so a masher never sees it (3640, already fading out). A half-second input
  lock after the tally would fix it.
- **The pause panel covers the middle of the field**, so you cannot see what is coming
  when you resume (`p1/strip-990-1240.png`). The count-in and rewind make this harmless.

## The bar (docs/games/brief.md)

| item | met? | evidence |
|---|---|---|
| Title: drawn logo, one-line how-to, saved best, PRESS A / START | yes | `t0/shot-300.png`. START starts too (`0:- 30:START 32:-`). Card shows BEST 27900 S after a clear and restart (`--save`) |
| Clear goal, rising challenge, feedback for everything | mostly | three songs, quarter notes up to 16th runs; stray-press cost has no feedback (bug 2) |
| Ending, saved best, back to title | yes, with bug 1 | results with S–F grade, score tally, NEW BEST!, A returns; failed songs save nothing (bug 3) |
| Art: own sprites, deliberate palette, contrast, animation | yes | consistent lantern/night palette, lights coloured by lane, animated lanterns, stars, candle flame. `verify` counts 11 colours in the poster, more than the brief's 4–7, but they read as one family |
| Sound: ≥4 sfx, looping music ≥4 patterns | yes | 4 drums, miss thud, blip, clear fanfare, failure fall (8 sfx). Three songs of 12–16 order rows with 13–14 patterns each, plus a title loop. The drums are the player's, a strong idea |
| Feel: fix, easing, shake, particles, palette, freeze, transitions | yes | sparks, rings, beams, shake on combo loss, red-sky pulse, full-string flash, fades. Freeze frames deliberately left out, correctly for a rhythm game |
| Fairness: same-frame response, kind hitboxes, teaches in 30 s | mostly | same-tick response; ±3/±6/±9 windows; one lane at a time for the first ~25 s. Fails: bug 1, and the steep Thousand Wicks drain |
| 60 fps within budget | yes | profile of Thousand Wicks played well: average 3.4 %, peak 12.6 % (tick 0), no lag |
| No faults ever | yes | none in about 40 sessions, two 20,000-tick runs and every edge case above |
| Deterministic, `srand(frame())` at A | yes | `verify`: two runs identical |
| Original | yes | four-lane rhythm is a genre convention. Lanterns, candle, band story and songs are its own |

## Maker's notes: do the scripts work?

I read them after playing. All of them work as described, from a fresh save:

- Song select `0:- 30:RIGHT 32:- 60:RIGHT 62:-`: THOUSAND WICKS at 70. ✔
- Idle game over `0:- 40:A 42:-`: state 2 between ticks 750 and 800 (`life` 60 → 0 in
  steps of 5), results at 900. ✔
- Pause `… 400:START 402:- 460:START 462:-`: paused at 400 (the notes say "PAUSED at
  430", which is just where they took the shot), clk rewound to 199 and counting in,
  music back at ~570. ✔
- Full clear: 93 PERFECT, 27,900, S, title at 3780, save `[27900,5,…]`. ✔
- Their claims about the windows (±3/±6/±9, early miss at 10–13) and "stray press
  costs 1 flame" match what I measured blind. The stray-press rule simply has no end
  date (bug 1).
- They list "a full string of twelve lanterns flashes the screen". It does, briefly
  (the whole screen goes pale for ~3 frames, about once per song). It does not hurt.
- Save slot 6 remembers the last song picked; checked (`[0,…,1,…]` after choosing
  Moth Parade, and the next boot shows Moth Parade). ✔

## Scores

- **Clarity 4.** It reads at a glance: arrows on the drums, lane-coloured lights, beat
  lines, candle, and a results screen that explains itself. Points off because the
  stray-press cost is invisible, judgement text and rings clutter dense passages, and
  the A/B option is faint.
- **Feel 4.** Same-tick response, sound locked to the chart, and juicy hits. The
  lantern string is a lovely combo meter. It falls short of 5 only because the hit
  moment is half hidden behind the receptor.
- **Fairness 3.** The windows are generous and the teaching is good, but you can lose
  a cleared song after the last note (bug 1). Thousand Wicks' 10-flame misses against
  2-flame perfects are steep.
- **Looks 4.** A cohesive night-festival palette, a fine logo and grade letters. Busy
  in the hardest song.
- **Sound 4 (from the data).** Clean envelopes, drums that decay in 3–9 ticks, three
  real compositions on lead and bass, a title loop, a fanfare and a failure fall. The
  player supplies the drum part, which is the best idea in the game. The music has
  only two voices, but the drums fill the third.
- **Depth 3.** Three one-minute songs with grades, full combos and a multiplier. It is
  polished but there is little of it: about 3.5 minutes of content in total.

## Changes that would most improve it (most valuable first)

1. **Stop charging flame once every light is judged**, and never fail a song after
   its last note (bug 1). One condition in `hit_lane()`.
2. **Show the stray-press cost**: a dull sound or a candle flicker, and the count on
   the results screen (bug 2).
3. **Draw the lights over the receptor rings**, and move the judgement text out of the
   lanes' path or behind the lights, so the hit moment is never covered.
4. **Keep hit rings inside their lane** (or shorten them) so dense passages in
   Thousand Wicks stay readable.
5. **Title card:** "NOT CLEARED YET" or a best-attempt line after a failed song (bug 3);
   difficulty pips per song; a brighter mention of the A/B option.
6. **Soften Thousand Wicks' drain a little** (for example 8 per miss, or +3 per
   PERFECT), or start the candle fuller on that song. It is the "one more go" song, and
   right now a mid-song wobble usually means a restart.
7. **More content**: a fourth song, or a mirror/fast variant of each chart, would double
   the game's life cheaply, since charts are just silent patterns.
8. Small things: handle lane presses before START (bug 4); rewind to just before the
   next unjudged light on resume (bug 5); a short input lock after the results tally.

## Files

- Scratch (git-ignored): `out/playtest/drumlight/`, with the screen-reading bot
  `bot/player.mjs`, helpers `bot/judge.mjs`, `bot/audio.mjs`, `bot/candle.mjs`,
  `bot/lightsout.mjs`, every recorded script (`bot/*.txt`), the repro scripts
  `repro-outro-5.txt` and `repro-outro-fc.txt`, and the strips named above.
