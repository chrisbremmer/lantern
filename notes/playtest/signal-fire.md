# Playtest: Signal Fire (`games/signal-fire.lantern`)

Playtester's report. I played blind first, with only the title screen, the library header
and the tools. I read `games/notes/signal-fire.md` and the source only after the playing
was done (section 7). Every script below is an input script for
`node src/cli/lantern.js run games/signal-fire.lantern --keys "…"`. Tick numbers are
"after N ticks", the same as `--shot N`. Scratch output is in `out/playtest/signal-fire/`,
which git ignores, so every picture named here can be made again from its script.

**Verdict: ship.** It is a finished, good-looking tower defence that clears every item of
the bar. In about 115,000 ticks of play and abuse I saw no fault, no lag (peak 28% of the
cycle budget with every plot built and raised) and no softlock. The bugs are cosmetic: a
frozen banner and a stale wave preview on the win, a misleading "deny" on a fully raised
fire, and a banner that covers the build menu. The real weakness is the difficulty curve.
Waves 1-9 barely need you, so you bank kindling without pressure. Then wave 20 (three
glooms) took 6 of my 7 remaining hearths at once, after I had lost only 3 in nineteen waves.

## 1. What playing it was like

**First ten seconds (newcomer).** The title (shot 60) is lovely. "SIGNAL" is in grey
pixel stone and "FIRE" in big lettering with an orange-to-red gradient, over the real
map, where shadows already walk the path and a torch and a brazier glow. Under it is
"Light fires by the path. Keep shadows from the village.", then BEST / WAVES and a
blinking PRESS A. START also starts. After A, the screen is clear at a glance:

- a brown path from the top-left winding down to three lit houses at the bottom right;
- grey stone plots with a red dot;
- a dashed cursor on a plot with a bobbing **A** button over it;
- HUD: kindling (flame), hearths (house), WAVE 1/20 and the score;
- "NEXT [shadow] 5" and a countdown bar.

I pressed A. A radial menu opened: torch on the left, brazier up, beacon right. The name,
cost and a two-word description were in the bottom strip, and the range ring was drawn
(shot 110). I understood the game within ten seconds.

The things I did *not* learn from the screen:

- B is fast-forward. There is only a dim ">>" in the corner.
- A fire's level. The level shows as one to three tiny yellow pips at its base: at 3x zoom
  I had to crop to see them (`sa` session, shot 2200).
- The build menu remembers the last fire you chose. This caught me once: I pressed A, A
  expecting a torch and got a brazier (ticks 2932-2946 of session A).

**Learning it.** Two torches by the first bends hold waves 1-4 on their own (script `s1`,
filmstrip 600-2400). Shadows show health bars, flash white when hit and drop "+2" numbers.
A shadow that gets through flashes the screen red, shakes it and darkens a house's windows
(idle run, tick 1680). That is good feedback for a loss.

The cursor moves the frame you press, eases over about 4 frames, and only ever stops on
plots (strip 199-206). It feels quick.

The raise menu (A on a fire) is UP raise / DOWN put out. It shows the new range ring in
yellow over the old one in blue (shot 2210 of the `upg` run). That is very readable.

**Getting good (three long sessions).**

- *Idle* (only A on the title): wave 1 leaks 5 hearths and wave 2 ends it at tick 3740.
  The result is "THE VILLAGE WENT DARK, Held 1 of 20 waves, SCORE 25, NEW BEST!", for
  doing nothing.
- *Cautious and thrifty* (script `sA`): I built two torches, raised one, then added a
  brazier, two more torches, three beacons and a few raises. I held wave 14 with 3
  hearths left, then died on wave 15 (two glooms) at tick 22,400 (6.2 minutes) with
  **294 kindling unspent**. The game never told me I was under-spending: waves 5-12 were
  clean, so the leaks came as a surprise.
- *Spend-everything* (script `sWin`): the same opening, but I spent at every break, built
  beacons on the free plots and raised the beacons to level 3. I reached wave 20 with 7
  hearths and 484 kindling. I lost wave 20 four times with smaller final spends (§3, U1).
  Spending all of it won with **1 hearth** at tick 30,905 (8.6 minutes): DAWN, "THE
  VILLAGE SLEPT SAFE", score 15,400.

**The look of a full game.** Mid and late waves are a spectacle:

- firelight pools on the ground around each fire;
- beacon beams with a white impact flash;
- red brazier flare rings;
- a pack of 20-30 shadows with health bars filling the path (shot 17,500 of `sA`).

The gloom boss is a big pale ghost that is easy to read (shot 12,900 of `sA`). The dawn
ending tints the map warm, with a "DAWN" logo over it (shot 31,400 of `sWin`).

**Abuse.**

- Holding every button for 20,000 ticks: the game starts, plays itself to a game over and
  sits on the result screen. Input is edge-triggered, so nothing is spammed.
- A pseudo-random mash of A/B/d-pad/START every 3 ticks for 20,000 ticks: it cycled through
  a game over and a new game, and reached wave 5 with no fault.
- START during the build menu: the menu closes and the game pauses. Input while paused is
  ignored.
- START during the death transition: ignored. START on the result screen: back to the
  title.
- B during the title-to-game fade: ignored. That is harmless, but a B at tick 70 did nothing.
- `lantern verify`: meets the bar, demo 100% frames, peak 20.5%.

## 2. Bugs

All are minor. No faults, no lag, no softlocks.

**B1 (low, looks): the win freezes a half-drawn "HELD!" banner and a stale wave preview on
screen.** When the last shadow of wave 20 dies, the game does two things in the same frame.
`wave_cleared()` starts the "HELD! +24" banner sliding in from x = -120, and `win()` starts
the 60-frame ending. `update_play` returns early while `ending > 0`, so `banner_t` never
counts down. For the whole white-out the banner stays parked at the left edge: a dark bar
with only "+24" showing. Meanwhile the bottom strip goes back to "NEXT [3 glooms] [8 husks]
[20 wisps]", because `wave` is still 20 and `wave_on` is false. It also shows an empty
countdown bar. Reproduce with the notes' **Win** script, `--shot 8900`. With my own winning
script `sWin` the ticks are 30,836-30,892.

Fix: skip the banner (or draw "DAWN") when `wave >= WAVES`. Make the preview print "LAST
WAVE", or nothing, once the last wave is cleared.

**B2 (low, clarity): "raise" on a fully raised fire gives the not-enough-kindling deny.**
On a level-3 fire the menu still opens on UP (raise), and the strip reads "TORCH at full
strength". Pressing A plays the deny buzz and blinks the **kindling counter red**, as if
you could not afford it, even with plenty of kindling. The menu then stays open. So the
next d-pad press moves inside the menu, not the cursor, and DOWN, A sells the fire. This
happened to me in a real session: on a level-3 brazier, the extra A, then DOWN and A sold
it for +47 (strip 28,518-28,640 of an earlier `sWin` draft).

```
0:- 60:A 62:- 106:A 108:- 112:A 114:- 128:DOWN 130:- 134:A 136:- 140:A 142:- 2200:A 2202:- 2206:A 2208:- 2216:A 2218:- 2222:A 2224:- 2232:A 2234:- 2248:A 2250:- 2264:DOWN 2266:- 2280:A 2282:-
```

The torch on the plot left of the start is raised to level 3 by tick 2224. The A at 2248
denies; `--text 2250` shows the kindling in colour 8 (red) with 12 kindling. DOWN and A
then sell it: kindling goes 12 to 37 (`--text 2290`).

Fix: on a fire at full strength, open the menu with DOWN (put out) not highlighted, or
make A close it. Do not blink the kindling counter for this case.

**B3 (low, looks): the "HELD!" banner covers the build menu and the cursor.** For about
85 ticks after every wave (1.4 s of a 7 s break), a full-width bar at y = 50-63 hides the
plots on that row: (20,52), (60,52) and (100,52), the three central plots. It is drawn
over an open menu, cursor and fire.

```
0:- 60:A 62:- 106:A 108:- 112:A 114:- 128:DOWN 130:- 134:A 136:- 140:A 142:- 1140:A 1142:-
```

`--shot 1150`: the raise menu is open on the middle-left torch. Its tower and cursor are
under "HELD! +5". Fix: draw the banner under the menu, move it to the top or bottom
third, or shorten it while a menu is open.

**B4 (cosmetic): pausing during a gloom's death flash leaves the pause box washed out.**
`flash_white` holds during the freeze, and START is accepted then. The whole screen stays
in the pale flash palette while paused, so "PAUSED / START to go on" is pale yellow on
light grey. Script: the notes' Win script cut at tick 3907, then `3908:START 3910:-`. Take
`--shot 3930`. It is `out/playtest/signal-fire/notes/pause-flash.txt` if it still exists.

**B5 (cosmetic): the bobbing "A" hint hides under the HUD on the top-row plots.** On plots
(44,20) and (124,20), only the bottom 2 px of the hint show under the HUD bar.
`0:- 60:A 62:- 200:RIGHT 202:-`, `--shot 230`.

**B6 (nit): pause box text is cramped.** "START to go on" sits 1 px from the left border
and 2 px from the right (`--dump 340` with `0:- 60:A 62:- 300:START 302:-`).

**B7 (nit, wording):**

- "HELD!" and its bonus show after every wave, even one where you lost hearths. Wave 1 of
  the idle run says HELD after 5 shadows got through.
- The idle game ends with "Held 1 of 20 waves … NEW BEST!" for 25 points.

Not bugs, checked:

- A gloom reaching the gate with 1 hearth left clamps to 0 (`max(hearths - loss, 0)`).
- Losing the last hearth on the frame the last shadow dies gives game over, not dawn. The
  `ending == 0` guard on `wave_cleared` handles it.
- Fast-forward gives the same outcome as normal speed (variant 7 below).
- The radial menu icons are clamped inside the screen on every edge plot (`edge` shots
  170, 236, 305, 380).

## 3. Unclear, unfair, dull or ugly

- **U1, unfair curve (wave 20).** In `sWin` I lost 3 hearths in waves 1-19. Then wave 20
  went from 7 to 0 in about 200 ticks unless I had spent the full 484 kindling first. The
  variants below differ only in the spend at tick 28,520:

  | `sWin` cut at tick | what is left out | result |
  |---|---|---|
  | (none) | nothing: spends 455 of 484 | dawn, 1 hearth, 15,400 |
  | 28,718 | the two raises of the last beacon (100) | dark on wave 20, 13,180 |
  | 28,690 | the last beacon entirely (130) | dark on wave 20, 13,120 |
  | 28,668 | that, and one torch raise (155) | dark on wave 20, 13,100 |
  | 28,520 | the whole final spend | dark on wave 20, 13,000 |

  Each loses on the last wave. The notes say the full plan (every plot built and raised)
  wins with 10 hearths. So the curve rewards one exact economy and punishes a merely
  decent one only at the very end. The middle waves should squeeze more and wave 20 less.
- **U2, dull stretches.** A gloom wave is one slow boss walking the whole path alone. In
  `sA`, wave 10 has about 1,300 ticks (21 s) after the escorts die with nothing to do or
  watch but one HP bar (filmstrip 11,700-13,680). Wave 7 has a 600-tick lull (7,500-8,100)
  where husks walk the far side out of range. With fast-forward this is fine, but the game
  never suggests B.
- **U3, nothing tells you to spend.** Kindling piles up (130 at wave 8, 294 at death in
  `sA`, 484 before wave 20 in `sWin`). There is no "can afford" hint on plots or fires. A
  dim glow on affordable raises, or a pulse on the kindling icon when you could build,
  would guide players.
- **U4, levels are hard to read.** Level 1, 2 and 3 fires share one sprite. Only 1-3
  one-pixel pips at the base differ (zoom of `sA` shot 2200). The firelight pool radius
  doesn't change with level either. Late in a game I could not see which fires were maxed.
- **U5, the remembered menu choice** is efficient but a trap for newcomers: A, A builds
  whatever you built last. Labelling the strip in the fire's colour helps a little; the
  bigger issue is B2.
- **U6, the bottom strip during waves.** "NEXT" means the wave after the one in progress,
  but it sits beside nothing that names the current wave. That was confusing until I
  counted shadows.
- **Ugly:** nothing seriously. The octagonal firelight pools show steps at their edges (the
  notes admit it). The dawn white-out (30,796-30,892) is long and very bright, 1.6 s at
  near-full white.

## 4. The bar (docs/games/brief.md)

| Item | Met? | Notes |
|---|---|---|
| Title: drawn name, how-to-play, best from save, PRESS A / START | yes | Lovely live title. BEST and WAVES come from slots 0/1. START works. |
| Clear goal, rising challenge, feedback for everything | mostly | Feedback is excellent. The challenge rises unevenly (U1). |
| Ending: game over and win, result, `save()`, back to title | yes | Both screens. The best survives a worse game: save `[15400,20]` kept after an idle loss. A and START return to the title. |
| Art: own sprites, tile map, deliberate palette, contrast, animation | yes | Night purples with fire oranges. Shadows are dark on mid-purple but outlined and lit by fire. Embers rise and shadows bob. |
| Sound: ≥ 4 effects, looping music ≥ 4 patterns | yes | 14 effect patterns. Song 0 has 4 rows on 3 channels (lead, bass, drums), with channel 3 free. A WAV of 75 s of play has music throughout with effect spikes on top. The song loops every 9.6 s, which is short for an 8-minute game. |
| Feel: fix motion, easing, shake, particles, flashes, freeze, transitions | yes | Eased cursor. Red flash + shake + freeze on a lost hearth, white flash on a gloom. Fades between screens. |
| Fairness: same-frame input, kind hitboxes, first 30 s teach | yes, with U1 | Input acts the same frame (strip 199-206). The first wave is 5 slow shades. |
| Controls: d-pad/A/B/START only, START pauses | yes | |
| 60 fps within budget | yes | Peak 19.8% in `sWin` and 28.3% with the full build (notes' Win). No lagged tick in 31,000. |
| No faults | yes | None in any run. |
| `srand(frame())` on leaving the title | not checked by play | Same input gives the same run, as it should. |
| Original | yes | |
| Header: poster, demo ≥ 10 s | yes | The poster (tick 3200) is wave 9 with fires and a shadow pack: a good thumbnail. |

## 5. Scores (1-5)

- **Clarity 4**: the radial menu, range rings, costs, preview and hint are excellent. B
  (fast-forward), fire levels and the remembered menu choice are not taught or are hard
  to see.
- **Feel 4**: snappy eased cursor, satisfying beams, flashes, freezes and dawn. The menu
  trap in B2 and the banner over the menu (B3) cost a point.
- **Fairness 3**: the early game is a walkover and the last wave a wall (U1). A
  one-press sell with no confirmation follows a deny that leaves the menu open (B2).
- **Looks 4**: a beautiful title, firelight pools and good readability. Fire levels are
  indistinguishable and the win has a glitched banner.
- **Sound 3**: judged from data only. Plenty of fitting effects with good envelopes, and a
  decent D-minor loop. But one 9.6-second song for title and all of play gets
  repetitive. No warnings from `lantern sound`.
- **Depth 3**: three fires × three levels, four shadow types, 14 plots. Beacons at level 3
  carry the late game. There is no targeting choice, no early-wave call and one map.

## 6. Ranked improvements

1. **Smooth the difficulty curve.** Make waves 5-15 cost hearths for a player who does not
   spend, and soften wave 20's three glooms (or space them out). Then a decent economy
   wins with a few hearths lost.
2. **Fix the maxed-fire menu (B2).** No red kindling blink, and A on "full strength" closes
   the menu. Consider a second press, or holding A, to put out a level 2+ fire.
3. **Clean up the win moment (B1).** No HELD banner on the final wave, and the bottom strip
   says "LAST WAVE" or "DAWN" instead of the stale preview.
4. **Show fire level on the sprite**: a taller flame or bigger brazier per level, or a
   brighter, wider glow pool.
5. **Prompt spending and fast-forward.** A soft highlight on fires and plots you can
   afford, and a one-time ">> B" hint during the first long break.
6. **Keep the HELD banner off the central row while a menu is open (B3)**, or put it at
   the top.
7. **Make gloom waves less empty.** Escort shadows behind the gloom, or let a gloom spawn
   wisps when hit.
8. A second, longer song, or a variation for waves 15-20, so the 9.6 s loop doesn't carry
   eight minutes.

## 7. After reading the notes and the source

The notes' scripts all work as described:

- **First fires / menus / pause**: torch chosen at 155, beacon chosen with red cost at 385,
  deny blink at 405, PAUSED at 620.
- **Raise and put out**: RAISE 15 at 205, PUT OUT +5 at 220.
- **Game over**: dark at 2900, held 5 waves, 1105 points.
- **Win**: dawn at about 8878. "THE VILLAGE SLEPT SAFE", 10 hearths, 16,770.

The notes' numbers matched what I found by play:

- costs 10/15/25, 20/30/45 and 30/40/60;
- half the spend back on a put-out;
- glooms on 10/15/20 taking two hearths;
- fast-forward ×3 (wave 1 came at 350 instead of 700) and suspended while a menu is open.

The notes' own balance remark ("the top of the difficulty is 'can you afford it in
time'") is the same problem I hit from the other side (U1).

Things I could only confirm in the source:

- B1: `update_play` returns before `banner_t -= 1` during `ending`, and the preview uses
  `wave` when `!wave_on`.
- B2: `confirm()` calls `deny()` for `t.lvl >= 2`, the same as for lack of kindling.
- The gloom-at-1-hearth clamp and the game-over-wins-over-dawn guard are correct.

`notes/issues/game-signal-fire.md` reports no platform bugs. I found none either.

## 8. Scripts

Sessions used for the ticks above (from power-on):

**`s1`**: two torches, then nothing (holds waves 1-3):

```
0:- 60:A 62:- 106:A 108:- 112:A 114:- 128:DOWN 130:- 134:A 136:- 140:A 142:-
```

**`sA`**: cautious, under-spending. Dies on wave 15 at about tick 22,400:

```
0:- 60:A 62:- 106:A 108:- 112:A 114:- 128:DOWN 130:- 134:A 136:- 140:A 142:- 1160:A 1162:- 1166:UP 1168:- 1172:A 1174:- 1188:RIGHT 1190:- 1194:A 1196:- 1200:A 1202:- 2200:LEFT 2202:- 2206:DOWN 2208:- 2212:A 2214:- 2218:UP 2220:- 2224:A 2226:- 2920:RIGHT 2922:- 2926:RIGHT 2928:- 2932:UP 2934:- 2938:A 2940:- 2944:A 2946:- 3920:RIGHT 3922:- 3926:DOWN 3928:- 3932:A 3934:- 3938:LEFT 3940:- 3944:A 3946:- 3950:UP 3952:- 3956:A 3958:- 3962:LEFT 3964:- 3968:A 3970:- 8500:DOWN 8502:- 8506:DOWN 8508:- 8512:A 8514:- 8518:RIGHT 8520:- 8524:A 8526:- 8534:LEFT 8536:- 8540:A 8542:- 8546:RIGHT 8548:- 8552:A 8554:- 8562:LEFT 8564:- 8568:A 8570:- 8574:RIGHT 8576:- 8580:A 8582:- 8590:UP 8592:- 8596:A 8598:- 8602:UP 8604:- 8608:A 8610:- 13720:DOWN 13722:- 13726:A 13728:- 13732:UP 13734:- 13738:A 13740:- 13748:RIGHT 13750:- 13754:A 13756:- 13760:UP 13762:- 13766:A 13768:- 13776:RIGHT 13778:- 13782:DOWN 13784:- 13788:A 13790:- 13794:UP 13796:- 13800:A 13802:-
```

**`sWin`**: the same opening, spends everything from wave 12 on. Wins with 1 hearth at
about tick 30,905; run `--ticks 31300`:

```
0:- 60:A 62:- 106:A 108:- 112:A 114:- 128:DOWN 130:- 134:A 136:- 140:A 142:- 1160:A 1162:- 1166:UP 1168:- 1172:A 1174:- 1188:RIGHT 1190:- 1194:A 1196:- 1200:A 1202:- 2200:LEFT 2202:- 2206:DOWN 2208:- 2212:A 2214:- 2218:UP 2220:- 2224:A 2226:- 2920:RIGHT 2922:- 2926:RIGHT 2928:- 2932:UP 2934:- 2938:A 2940:- 2944:A 2946:- 3920:RIGHT 3922:- 3926:DOWN 3928:- 3932:A 3934:- 3938:LEFT 3940:- 3944:A 3946:- 3950:UP 3952:- 3956:A 3958:- 3962:LEFT 3964:- 3968:A 3970:- 8500:DOWN 8502:- 8506:DOWN 8508:- 8512:A 8514:- 8518:RIGHT 8520:- 8524:A 8526:- 8534:LEFT 8536:- 8540:A 8542:- 8546:RIGHT 8548:- 8552:A 8554:- 8562:LEFT 8564:- 8568:A 8570:- 8574:RIGHT 8576:- 8580:A 8582:- 8590:UP 8592:- 8596:A 8598:- 8602:UP 8604:- 8608:A 8610:- 13720:DOWN 13722:- 13726:A 13728:- 13732:UP 13734:- 13738:A 13740:- 13748:RIGHT 13750:- 13754:A 13756:- 13760:UP 13762:- 13766:A 13768:- 13776:RIGHT 13778:- 13782:DOWN 13784:- 13788:A 13790:- 13794:UP 13796:- 13800:A 13802:- 14960:UP 14962:- 14966:A 14968:- 14972:UP 14974:- 14978:A 14980:- 14988:UP 14990:- 14994:A 14996:- 15000:UP 15002:- 15006:A 15008:- 15016:LEFT 15018:- 15022:A 15024:- 15028:UP 15030:- 15034:A 15036:- 15044:LEFT 15046:- 15050:A 15052:- 15056:UP 15058:- 15062:A 15064:- 19420:DOWN 19422:- 19426:A 19428:- 19432:UP 19434:- 19438:A 19440:- 19448:RIGHT 19450:- 19454:A 19456:- 19460:UP 19462:- 19466:A 19468:- 19476:RIGHT 19478:- 19482:DOWN 19484:- 19488:A 19490:- 19494:UP 19496:- 19500:A 19502:- 21520:UP 21522:- 21526:UP 21528:- 21532:UP 21534:- 21538:A 21540:- 21544:RIGHT 21546:- 21550:A 21552:- 21560:LEFT 21562:- 21566:A 21568:- 21572:RIGHT 21574:- 21578:A 21580:- 28520:A 28522:- 28526:A 28528:- 28536:RIGHT 28538:- 28542:A 28544:- 28548:A 28550:- 28558:A 28560:- 28564:A 28566:- 28574:DOWN 28576:- 28580:A 28582:- 28586:A 28588:- 28596:UP 28598:- 28602:LEFT 28604:- 28608:LEFT 28610:- 28614:A 28616:- 28620:RIGHT 28622:- 28626:A 28628:- 28636:A 28638:- 28642:A 28644:- 28652:A 28654:- 28658:A 28660:- 28668:DOWN 28670:- 28674:A 28676:- 28680:A 28682:- 28690:LEFT 28692:- 28696:A 28698:- 28702:RIGHT 28704:- 28708:A 28710:- 28718:A 28720:- 28724:A 28726:- 28734:A 28736:- 28740:A 28742:-
```

For the losing variants in U1, keep only the tokens of `sWin` before tick 28,718, 28,690,
28,668 or 28,520, and add `<cut>:-`. Fast-forward variant: append `28904:B 28906:-`; it
gives the same 15,400.

**Idle**: `0:- 60:A 62:-`. Game over at about 3740. With `--save FILE`, run it again to
see BEST on the title.

**Hold everything**: `0:- 60:A+B+START+UP+DOWN+LEFT+RIGHT`, 20,000 ticks, no fault.
