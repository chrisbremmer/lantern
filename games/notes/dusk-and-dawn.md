# Dusk & Dawn — notes

## The design in a paragraph

A disc-flipping board game on an 8 × 8 board with the classic rules. Dusk (dark
discs with a crescent, moves first) and Dawn (gold discs with a small sun) take turns
placing a disc so that a straight line of the other side's discs is trapped between
the new disc and one of their own; every trapped disc turns over. A side with no legal
move passes, and when neither side can move the one with more discs wins. You play the
machine at three strengths (GLIMMER, EMBER, BLAZE, shown on the title as one to three
lit flames) or pass the pad to a friend. The theme carries the feedback: the sky
window in the panel leans toward night or day as the lead changes (the moon or the sun
climbs, stars come out at night), the winner's sky floods the screen at the end, and
the board is counted row by row before the result. The computer thinks in plain
sight: a see-through disc wanders over the squares it is weighing, THINKING bobs in
the panel, and BLAZE shows how many moves ahead it has looked.

## Controls

| Button | Title | Game | Pause menu | Results |
|--------|-------|------|------------|---------|
| d-pad | UP/DOWN pick a row, LEFT/RIGHT change it (opponent; your side) | move the cursor (held: repeats) | choose | — |
| A | start | place a disc | select | back to the title |
| B | — | undo (against the computer: back to your previous turn); also works while a move is turning and while the computer thinks | resume | — |
| START | start | pause | resume | back to the title |

The first thirty seconds teach without text: the cursor starts on a legal square,
legal squares carry a small dot in the colour of the side to move, the square under
the cursor shows a see-through disc once the cursor has arrived there, the discs that
move would turn blink a mark, and an illegal square turns the cursor red, shakes it and
buzzes. Hints can be turned off in the pause menu (saved).

## Screens and flow

- **Title** (`state` 0): big outlined lettering (a hand-drawn ampersand) over a sky
  that drifts from dusk to dawn and back, a one-line how-to, the opponent row
  (GLIMMER, EMBER, BLAZE with 1, 2, 3 lit flames; A FRIEND), the side row (Dusk moves
  first / Dawn second), your record against the chosen opponent (`WON w OF p  BEST +m`)
  and PRESS A. `srand(frame())` on start. Fades in and out.
- **Game** (`state` 1), in phases (`phase`): 0 player input, 1 computer thinking,
  2 the move animating (drop, then the flips ripple outward from the new disc, 4 frames
  a step, each flip 14 frames with a lift and an edge-on frame), 3 a pass banner
  (about 1.7 s, A skips after 20 frames), 4 the end-of-game tally (rows counted top to
  bottom with a tick each, the panel counts climbing).
- **Pause** (START): RESUME, HINTS ON/OFF, QUIT GAME. Against the computer, once you
  have placed a disc, QUIT GAME shows "COUNTS AS LOSS" and quitting adds a game played.
- **Results** (`state` 2): YOU WIN / YOU LOSE / A DRAW (or DUSK WINS / DAWN WINS with a
  friend), the final count, wins against that opponent, NEW BEST +m when a clean
  win's margin beats the saved one ("UNDO USED: NO BEST" when the win used undo),
  fireworks in the winner's colours, a jingle (win, loss or draw) and then a quiet
  loop. A or START: title.

Feedback: a dropping disc lands with a thump, dust and a small shake; flip ticks climb
in pitch as a capture ripples; five or more discs turned at once give a whoosh, a
bigger shake and a palette flash in the mover's colour; a corner gives a sparkle
arpeggio, a burst and a flash; a pass chimes; the panel number of a side pops white
when it changes; the panel shows `TURNED +n` while a move resolves.

## The computer

Negamax with alpha-beta, run on an explicit stack (`sb` holds one 10 × 10 board per
ply) and advanced a slice of work per frame (`WORK_PER_FRAME`, charged per node, per
empty square scanned and per mobility count), so a search never stops the screen.
Moves below the root are found lazily (`next_move`), best squares first. Iterative
deepening at the root re-sorts the root moves by the last depth's scores. Each root
move carries a random offset (`r_noise`, drawn once per turn from the `srand(frame())`
seed) that is added to its score; the search windows are shifted by it, so the result
is exactly "best of (score + offset)".

| | depth | evaluation | root noise | think time (frames) |
|---|---|---|---|---|
| GLIMMER | 1 | disc count + a little square value | ±25 | 34 to 60 |
| EMBER | 3 | square values + corner fix + disc count late | ±10 | 34 to ~120 |
| BLAZE | deepening to 16 | square values + corner fix + mobility × 9 + disc count late | ±18 in the first 6 moves, then ±6 | 30 to 140; no new depth after 45 |

BLAZE's noise only decides between moves its search scores within a few points of each
other (one mobility point is 9, a disc in the endgame 64), so it costs it nothing
measurable, but the same moves from you no longer get the same replies: a game that
beat it once cannot be replayed move for move. BLAZE typically completes 4 to 6 moves
ahead in the middle game and solves the last nine or so empty squares exactly (a won
or lost ending scores ±30000 plus 64 a disc, so it plays endings perfectly once it sees
them). If time runs out in the middle of a depth it keeps the best move found so far
in that depth, once the first (previous best) move has been fully searched.

Tested with input bots (see the scripts below): GLIMMER loses to a corner-aware player
and beats random play; EMBER beats simple corner-first play; BLAZE flattens a greedy
player (4–60) and loses to a JavaScript 4- or 5-ply searcher with mobility (which is
far faster than this machine).

## Cycle budget

`lantern profile` over a whole BLAZE game (the loss script, 5,600 ticks): no lag,
21% of the budget on average, the busiest in-game ticks about 40% while BLAZE thinks;
the peak, 44%, is tick 0 (`init` captures the big lettering). The title is about 8%.
Drawing a full board is about 25,000 cycles.

## Important globals

| Global | Meaning |
|--------|---------|
| `state`, `state_t` | screen (0 title, 1 game, 2 results) and frames in it |
| `phase`, `phase_t` | game phase (above) and frames in it |
| `gb[100]` | the game board, 10 × 10 with a WALL ring: square (r, c) is `(r+1)*10 + c+1`; 0 empty, 1 Dusk, 2 Dawn, 3 wall |
| `turn` | side to move (1 Dusk, 2 Dawn) |
| `level`, `you`, `is_human[3]` | opponent (0 GLIMMER, 1 EMBER, 2 BLAZE, 3 friend), the human's side, who is human |
| `legal[100]`, `n_legal` | legal squares for `turn` while the player chooses |
| `n_dusk`, `n_dawn` | counts as shown (a disc counts for its new side once it is past edge-on) |
| `cur_r`, `cur_c`, `cur_x`, `cur_y` | cursor square and its eased drawing position |
| `hist_n`, `hb`, `hist_turn` | undo history (board before each move) |
| `human_moves`, `undos` | discs the human placed and undos used this game (quit and best-margin rules) |
| `fl_t[100]`, `drop_t[100]` | per-square flip and drop countdowns |
| `think_t`, `think_done`, `best_move`, `depth_done`, `nodes` | the current search |
| `sp`, `s_*[ply]`, `r_moves`, `r_score`, `r_noise` | the search stack and the root moves |
| `mood` | −1 night sky … +1 day sky |
| `res_winner`, `res_margin`, `res_you_won`, `res_new_best` | the result |

`sb`, `hb` and `gb` are the first three globals so that their addresses are fixed
(`SB`, `HB`, `GB`); `init()` checks this and traces a message if it is ever wrong.

Save slots: 0–2 wins against GLIMMER/EMBER/BLAZE, 3–5 best winning margin against
each (clean wins only), 6–8 games played against each (finished, or quit after your
first disc), 9 hints off (1), 10 last opponent, 11 last side, 12 games finished with a
friend. Everything is clamped when loaded (`load_count`): counts to 0–999, margins to
0–64, wins to at most games played; an unknown opponent falls back to GLIMMER and
anything but 1 in slot 9 means hints on.

## Art and sound

Palette: night 0 background, plum 1 / dusk 2 frames and shadows, lavender 3 / mist 4 /
ice 15 for Dusk, lantern 6 / flame 7 / paper 5 for Dawn, deep teal 13 for the board,
ember 8 only for the illegal cursor, the "counts as loss" warning and the lit strength
flames. Entries 9, 10, 11 and 14 are repurposed as the four sky bands and 12 as the
stars; their colours are mixed every frame from a night set and a day set by `mood`.

Sprites (16 × 16 blocks unless noted, made by a generator and kept in the cart): each
side's disc at full, two-thirds and one-third width (Dusk with a mist rim on the lit
side and lavender round the rest, so the plum disc stands off the teal board), the
edge-on frame, a shadow, see-through ghosts for both sides, the sky moon and sun, and
8 × 8 hint dots, would-flip marks and the title's lit and unlit flames.

Music: "Two Skies", D minor (Dm Bb | F C | Gm Dm | Bb A), lead, triangle bass and a
plucked arpeggio on channels 0–2. Song 0 on the title (9.6 s loop). Song 1 in the
game: bass and arpeggio for four rows, then melody A (patterns 0–3), its answer,
melody B (12–15, higher and falling), and four rows without melody before A returns
(a 28.8 s loop). Song 2 on the results screen, started 100 frames after the jingle:
the arpeggios slowed and softened (16–19) under a slow quiet line (35–38). `lantern
sound` reports no warnings. Effects on channel 3: 20 land, 21–24 flip ticks,
25 illegal, 26 cursor, 27 pass, 28 corner, 29 win, 30 loss/quit, 31 confirm, 32 undo,
33 big capture, 34 draw.

## Input scripts

All scripts start from power-on with an empty save (as `lantern run` and `verify`
do). The long ones were recorded by a bot (`out/games/dusk-and-dawn/bot.mjs`, scratch)
that walks the cursor one press at a time; they replay exactly. If the game's logic or
timing changes they need recording again; the BLAZE ones in particular depend on the
`srand(frame())` seed, so they only replay with the exact title timing they contain.

**Title and menu** (opponent BLAZE, side Dawn, then back to GLIMMER):

```
0:- 60:RIGHT 61:- 70:RIGHT 71:- 80:DOWN 81:- 90:RIGHT 91:- 100:UP 101:- 110:LEFT 111:- 120:LEFT 121:-
```

**Illegal square, undo, pause, hints off** (GLIMMER, Dusk): places a disc at tick 70,
tries an illegal square at 212 (red cursor, shake, buzz), undoes at 240 (back to the
start position by 245), pauses at 270, turns hints off at 300, resumes at 320.

```
0:- 30:A 31:- 70:A 71:- 200:UP 201:- 206:UP 207:- 212:A 213:- 240:B 241:- 270:START 271:- 290:DOWN 291:- 300:A 301:- 320:START 321:-
```

**Cursor slide** (playtest bug 1): after the computer's reply the cursor slides from
c4 to c3 over ticks 255–259; the see-through disc appears on c3 only at 260 and never
covers a disc on the way (`--strip 252:263:1`).

```
0:- 60:A 62:- 150:A 152:-
```

**B while the computer thinks** (GLIMMER): a disc at 100, B at 150 during the
computer's thinking; by 160 the board is back at the start (2–2) and it is your move.

```
0:- 60:A 61:- 100:A 101:- 150:B 151:-
```

**Quit counts** (GLIMMER, with `--save FILE` on an empty save): a disc at 100, pause at
260, QUIT GAME highlighted at 280 shows "COUNTS AS LOSS", quit at 282; the save then
holds 1 game played against GLIMMER and the title says `WON 0 OF 1`. The same quit
before placing a disc (`0:- 60:A 61:- 120:START 121:- 130:DOWN 131:- 136:DOWN 137:- 142:A 143:-`)
records nothing.

```
0:- 60:A 61:- 100:A 101:- 260:START 261:- 270:DOWN 271:- 276:DOWN 277:- 282:A 283:-
```

**A damaged save** (playtest bug 2): write 64 bytes of 0xFF (or sixteen 0x7FFFFFFF, or
sixteen −5) to a file and run `lantern run games/dusk-and-dawn.lantern --save FILE
--ticks 60 --text 30`. The title shows GLIMMER and `WON 0 OF 0` (0xFF, −5) or `WON 999
OF 999  BEST +64` (0x7FFFFFFF), never a negative or overlong record.

**Demo** (the header's `demo:`): menu to EMBER, then a 3-ply searcher plays Dusk.

**Win against BLAZE** playing Dawn (the bot is a 5-ply searcher with mobility);
the results screen appears at tick 5922 (Dusk 16, Dawn 48); a side passes at tick 5639. Shows NEW BEST on a fresh save.

```
0:- 40:RIGHT 41:- 44:RIGHT 45:- 48:DOWN 49:- 52:RIGHT 53:- 56:A 57:- 175:DOWN 176:- 181:DOWN 182:- 187:A 188:- 322:DOWN 323:- 328:LEFT 329:- 334:LEFT 335:- 340:LEFT 341:- 346:A 347:- 479:DOWN 480:- 485:RIGHT 486:- 491:RIGHT 492:- 497:RIGHT 498:- 503:A 504:- 652:A 653:- 786:DOWN 787:- 792:DOWN 793:- 798:DOWN 799:- 804:RIGHT 805:- 810:RIGHT 811:- 816:A 817:- 938:UP 939:- 944:UP 945:- 950:UP 951:- 956:LEFT 957:- 962:A 963:- 1179:DOWN 1180:- 1185:DOWN 1186:- 1191:DOWN 1192:- 1197:DOWN 1198:- 1203:DOWN 1204:- 1209:RIGHT 1210:- 1215:A 1216:- 1341:UP 1342:- 1347:LEFT 1348:- 1353:LEFT 1354:- 1359:LEFT 1360:- 1365:A 1366:- 1561:UP 1562:- 1567:UP 1568:- 1573:A 1574:- 1749:DOWN 1750:- 1755:DOWN 1756:- 1761:DOWN 1762:- 1767:RIGHT 1768:- 1773:RIGHT 1774:- 1779:RIGHT 1780:- 1785:RIGHT 1786:- 1791:RIGHT 1792:- 1797:RIGHT 1798:- 1803:RIGHT 1804:- 1809:A 1810:- 1949:UP 1950:- 1955:UP 1956:- 1961:LEFT 1962:- 1967:LEFT 1968:- 1973:LEFT 1974:- 1979:LEFT 1980:- 1985:LEFT 1986:- 1991:LEFT 1992:- 1997:A 1998:- 2137:A 2138:- 2351:DOWN 2352:- 2357:DOWN 2358:- 2363:DOWN 2364:- 2369:RIGHT 2370:- 2375:RIGHT 2376:- 2381:RIGHT 2382:- 2387:RIGHT 2388:- 2393:A 2394:- 2524:DOWN 2525:- 2530:DOWN 2531:- 2536:DOWN 2537:- 2542:DOWN 2543:- 2548:LEFT 2549:- 2554:LEFT 2555:- 2560:LEFT 2561:- 2566:A 2567:- 2757:UP 2758:- 2763:UP 2764:- 2769:UP 2770:- 2775:UP 2776:- 2781:UP 2782:- 2787:RIGHT 2788:- 2793:RIGHT 2794:- 2799:RIGHT 2800:- 2805:RIGHT 2806:- 2811:A 2812:- 3010:DOWN 3011:- 3016:DOWN 3017:- 3022:RIGHT 3023:- 3028:RIGHT 3029:- 3034:RIGHT 3035:- 3040:A 3041:- 3239:DOWN 3240:- 3245:DOWN 3246:- 3251:DOWN 3252:- 3257:DOWN 3258:- 3263:DOWN 3264:- 3269:LEFT 3270:- 3275:LEFT 3276:- 3281:LEFT 3282:- 3287:LEFT 3288:- 3293:LEFT 3294:- 3299:LEFT 3300:- 3305:A 3306:- 3501:UP 3502:- 3507:UP 3508:- 3513:UP 3514:- 3519:UP 3520:- 3525:UP 3526:- 3531:UP 3532:- 3537:RIGHT 3538:- 3543:A 3544:- 3683:DOWN 3684:- 3689:RIGHT 3690:- 3695:RIGHT 3696:- 3701:RIGHT 3702:- 3707:RIGHT 3708:- 3713:RIGHT 3714:- 3719:RIGHT 3720:- 3725:A 3726:- 3891:UP 3892:- 3897:LEFT 3898:- 3903:A 3904:- 4042:DOWN 4043:- 4048:DOWN 4049:- 4054:DOWN 4055:- 4060:DOWN 4061:- 4066:DOWN 4067:- 4072:DOWN 4073:- 4078:RIGHT 4079:- 4084:RIGHT 4085:- 4090:A 4091:- 4259:LEFT 4260:- 4265:A 4266:- 4419:UP 4420:- 4425:UP 4426:- 4431:UP 4432:- 4437:UP 4438:- 4443:UP 4444:- 4449:RIGHT 4450:- 4455:RIGHT 4456:- 4461:RIGHT 4462:- 4467:A 4468:- 4611:DOWN 4612:- 4617:DOWN 4618:- 4623:DOWN 4624:- 4629:DOWN 4630:- 4635:DOWN 4636:- 4641:LEFT 4642:- 4647:LEFT 4648:- 4653:A 4654:- 4829:UP 4830:- 4835:UP 4836:- 4841:UP 4842:- 4847:UP 4848:- 4853:RIGHT 4854:- 4859:RIGHT 4860:- 4865:RIGHT 4866:- 4871:RIGHT 4872:- 4877:RIGHT 4878:- 4883:RIGHT 4884:- 4889:RIGHT 4890:- 4895:A 4896:- 5055:LEFT 5056:- 5061:LEFT 5062:- 5067:LEFT 5068:- 5073:LEFT 5074:- 5079:LEFT 5080:- 5085:LEFT 5086:- 5091:A 5092:- 5211:DOWN 5212:- 5217:DOWN 5218:- 5223:DOWN 5224:- 5229:DOWN 5230:- 5235:DOWN 5236:- 5241:DOWN 5242:- 5247:RIGHT 5248:- 5253:RIGHT 5254:- 5259:RIGHT 5260:- 5265:A 5266:- 5402:A 5403:- 5531:A 5532:-
```

**Win against GLIMMER** playing Dusk, taking corners; the results screen appears at tick 4445 (Dusk 39, Dawn 25);
a side passes at tick 4210 (the pass banner).

```
0:- 40:A 41:- 71:DOWN 72:- 77:DOWN 78:- 83:RIGHT 84:- 89:RIGHT 90:- 95:A 96:- 200:RIGHT 201:- 206:A 207:- 311:DOWN 312:- 317:DOWN 318:- 323:RIGHT 324:- 329:RIGHT 330:- 335:A 336:- 448:UP 449:- 454:UP 455:- 460:LEFT 461:- 466:LEFT 467:- 472:LEFT 473:- 478:LEFT 479:- 484:A 485:- 593:A 594:- 706:DOWN 707:- 712:RIGHT 713:- 718:RIGHT 719:- 724:A 725:- 837:DOWN 838:- 843:LEFT 844:- 849:LEFT 850:- 855:LEFT 856:- 861:LEFT 862:- 867:LEFT 868:- 873:A 874:- 994:DOWN 995:- 1000:DOWN 1001:- 1006:RIGHT 1007:- 1012:RIGHT 1013:- 1018:RIGHT 1019:- 1024:RIGHT 1025:- 1030:RIGHT 1031:- 1036:A 1037:- 1141:DOWN 1142:- 1147:DOWN 1148:- 1153:DOWN 1154:- 1159:DOWN 1160:- 1165:DOWN 1166:- 1171:LEFT 1172:- 1177:A 1178:- 1294:UP 1295:- 1300:UP 1301:- 1306:UP 1307:- 1312:UP 1313:- 1318:UP 1319:- 1324:UP 1325:- 1330:LEFT 1331:- 1336:LEFT 1337:- 1342:LEFT 1343:- 1348:LEFT 1349:- 1354:A 1355:- 1482:UP 1483:- 1488:UP 1489:- 1494:RIGHT 1495:- 1500:RIGHT 1501:- 1506:RIGHT 1507:- 1512:RIGHT 1513:- 1518:A 1519:- 1643:DOWN 1644:- 1649:DOWN 1650:- 1655:DOWN 1656:- 1661:DOWN 1662:- 1667:DOWN 1668:- 1673:DOWN 1674:- 1679:DOWN 1680:- 1685:RIGHT 1686:- 1691:RIGHT 1692:- 1697:RIGHT 1698:- 1703:RIGHT 1704:- 1709:RIGHT 1710:- 1715:A 1716:- 1843:A 1844:- 1948:UP 1949:- 1954:UP 1955:- 1960:UP 1961:- 1966:LEFT 1967:- 1972:LEFT 1973:- 1978:LEFT 1979:- 1984:LEFT 1985:- 1990:LEFT 1991:- 1996:A 1997:- 2109:DOWN 2110:- 2115:RIGHT 2116:- 2121:RIGHT 2122:- 2127:RIGHT 2128:- 2133:A 2134:- 2250:DOWN 2251:- 2256:LEFT 2257:- 2262:LEFT 2263:- 2268:LEFT 2269:- 2274:LEFT 2275:- 2280:LEFT 2281:- 2286:LEFT 2287:- 2292:LEFT 2293:- 2298:A 2299:- 2403:UP 2404:- 2409:UP 2410:- 2415:LEFT 2416:- 2421:A 2422:- 2526:DOWN 2527:- 2532:RIGHT 2533:- 2538:RIGHT 2539:- 2544:RIGHT 2545:- 2550:RIGHT 2551:- 2556:RIGHT 2557:- 2562:RIGHT 2563:- 2568:A 2569:- 2697:UP 2698:- 2703:A 2704:- 2823:LEFT 2824:- 2829:LEFT 2830:- 2835:A 2836:- 2964:A 2965:- 3089:DOWN 3090:- 3095:DOWN 3096:- 3101:DOWN 3102:- 3107:DOWN 3108:- 3113:A 3114:- 3250:RIGHT 3251:- 3256:RIGHT 3257:- 3262:RIGHT 3263:- 3268:A 3269:- 3389:DOWN 3390:- 3395:A 3396:- 3504:UP 3505:- 3510:LEFT 3511:- 3516:LEFT 3517:- 3522:LEFT 3523:- 3528:A 3529:- 3641:A 3642:- 3777:A 3778:- 3886:A 3887:- 3991:A 3992:- 4132:RIGHT 4133:- 4138:RIGHT 4139:- 4144:RIGHT 4145:- 4150:RIGHT 4151:- 4156:RIGHT 4157:- 4162:A 4163:- 4311:A 4312:-
```

**Win against GLIMMER with one undo** (a 3-ply searcher as Dusk presses B at tick 708);
the results screen appears at tick 4900 (Dusk 52, Dawn 12). The results say `UNDO USED: NO BEST` and slot 3 stays 0.

```
0:- 40:A 41:- 71:UP 72:- 77:RIGHT 78:- 83:A 84:- 188:RIGHT 189:- 194:RIGHT 195:- 200:A 201:- 309:UP 310:- 315:UP 316:- 321:UP 322:- 327:UP 328:- 333:A 334:- 438:DOWN 439:- 444:DOWN 445:- 450:RIGHT 451:- 456:RIGHT 457:- 462:RIGHT 463:- 468:A 469:- 577:DOWN 578:- 583:DOWN 584:- 589:LEFT 590:- 595:A 596:- 708:B 709:- 739:DOWN 740:- 745:DOWN 746:- 751:DOWN 752:- 757:DOWN 758:- 763:A 764:- 876:A 877:- 985:DOWN 986:- 991:DOWN 992:- 997:DOWN 998:- 1003:RIGHT 1004:- 1009:RIGHT 1010:- 1015:RIGHT 1016:- 1021:RIGHT 1022:- 1027:A 1028:- 1136:DOWN 1137:- 1142:DOWN 1143:- 1148:DOWN 1149:- 1154:DOWN 1155:- 1160:RIGHT 1161:- 1166:A 1167:- 1278:DOWN 1279:- 1284:LEFT 1285:- 1290:LEFT 1291:- 1296:LEFT 1297:- 1302:LEFT 1303:- 1308:A 1309:- 1421:UP 1422:- 1427:UP 1428:- 1433:UP 1434:- 1439:UP 1440:- 1445:LEFT 1446:- 1451:A 1452:- 1564:DOWN 1565:- 1570:DOWN 1571:- 1576:DOWN 1577:- 1582:DOWN 1583:- 1588:RIGHT 1589:- 1594:RIGHT 1595:- 1600:RIGHT 1601:- 1606:A 1607:- 1727:UP 1728:- 1733:UP 1734:- 1739:UP 1740:- 1745:UP 1746:- 1751:UP 1752:- 1757:LEFT 1758:- 1763:LEFT 1764:- 1769:LEFT 1770:- 1775:A 1776:- 1896:DOWN 1897:- 1902:DOWN 1903:- 1908:DOWN 1909:- 1914:RIGHT 1915:- 1920:RIGHT 1921:- 1926:RIGHT 1927:- 1932:RIGHT 1933:- 1938:A 1939:- 2047:UP 2048:- 2053:UP 2054:- 2059:RIGHT 2060:- 2065:RIGHT 2066:- 2071:RIGHT 2072:- 2077:RIGHT 2078:- 2083:A 2084:- 2192:UP 2193:- 2198:UP 2199:- 2204:UP 2205:- 2210:LEFT 2211:- 2216:LEFT 2217:- 2222:LEFT 2223:- 2228:LEFT 2229:- 2234:LEFT 2235:- 2240:LEFT 2241:- 2246:LEFT 2247:- 2252:A 2253:- 2376:DOWN 2377:- 2382:DOWN 2383:- 2388:RIGHT 2389:- 2394:RIGHT 2395:- 2400:RIGHT 2401:- 2406:RIGHT 2407:- 2412:RIGHT 2413:- 2418:A 2419:- 2527:DOWN 2528:- 2533:LEFT 2534:- 2539:LEFT 2540:- 2545:LEFT 2546:- 2551:LEFT 2552:- 2557:LEFT 2558:- 2563:A 2564:- 2672:DOWN 2673:- 2678:DOWN 2679:- 2684:A 2685:- 2793:DOWN 2794:- 2799:DOWN 2800:- 2805:DOWN 2806:- 2811:RIGHT 2812:- 2817:RIGHT 2818:- 2823:RIGHT 2824:- 2829:RIGHT 2830:- 2835:A 2836:- 2952:UP 2953:- 2958:UP 2959:- 2964:UP 2965:- 2970:LEFT 2971:- 2976:LEFT 2977:- 2982:LEFT 2983:- 2988:A 2989:- 3105:A 3106:- 3226:UP 3227:- 3232:UP 3233:- 3238:UP 3239:- 3244:UP 3245:- 3250:UP 3251:- 3256:LEFT 3257:- 3262:A 3263:- 3371:DOWN 3372:- 3377:DOWN 3378:- 3383:DOWN 3384:- 3389:DOWN 3390:- 3395:DOWN 3396:- 3401:DOWN 3402:- 3407:DOWN 3408:- 3413:LEFT 3414:- 3419:LEFT 3420:- 3425:A 3426:- 3569:A 3570:- 3702:UP 3703:- 3708:UP 3709:- 3714:UP 3715:- 3720:UP 3721:- 3726:UP 3727:- 3732:RIGHT 3733:- 3738:RIGHT 3739:- 3744:RIGHT 3745:- 3750:RIGHT 3751:- 3756:RIGHT 3757:- 3762:A 3763:- 3907:UP 3908:- 3913:UP 3914:- 3919:UP 3920:- 3925:A 3926:- 4057:A 4058:- 4186:DOWN 4187:- 4192:DOWN 4193:- 4198:DOWN 4199:- 4204:RIGHT 4205:- 4210:RIGHT 4211:- 4216:A 4217:- 4365:LEFT 4366:- 4371:LEFT 4372:- 4377:LEFT 4378:- 4383:A 4384:- 4500:A 4501:- 4613:A 4614:- 4770:A 4771:-
```

**Loss against BLAZE** playing Dusk greedily; the results screen appears at tick 5419 (Dusk 4, Dawn 60);
no passes.

```
0:- 40:RIGHT 41:- 44:RIGHT 45:- 48:A 49:- 79:DOWN 80:- 85:DOWN 86:- 91:RIGHT 92:- 97:RIGHT 98:- 103:A 104:- 235:DOWN 236:- 241:RIGHT 242:- 247:A 248:- 372:UP 373:- 378:UP 379:- 384:A 385:- 572:DOWN 573:- 578:DOWN 579:- 584:LEFT 585:- 590:A 591:- 711:A 712:- 909:A 910:- 1031:DOWN 1032:- 1037:A 1038:- 1259:A 1260:- 1424:DOWN 1425:- 1430:DOWN 1431:- 1436:DOWN 1437:- 1442:RIGHT 1443:- 1448:RIGHT 1449:- 1454:A 1455:- 1604:A 1605:- 1831:UP 1832:- 1837:UP 1838:- 1843:LEFT 1844:- 1849:LEFT 1850:- 1855:LEFT 1856:- 1861:LEFT 1862:- 1867:LEFT 1868:- 1873:A 1874:- 2031:DOWN 2032:- 2037:RIGHT 2038:- 2043:A 2044:- 2262:UP 2263:- 2268:A 2269:- 2479:A 2480:- 2675:A 2676:- 2886:A 2887:- 3029:A 3030:- 3182:A 3183:- 3305:A 3306:- 3497:A 3498:- 3658:A 3659:- 3869:A 3870:- 4045:A 4046:- 4266:DOWN 4267:- 4272:DOWN 4273:- 4278:A 4279:- 4474:DOWN 4475:- 4480:DOWN 4481:- 4486:DOWN 4487:- 4492:DOWN 4493:- 4498:LEFT 4499:- 4504:LEFT 4505:- 4510:A 4511:- 4670:A 4671:- 4831:UP 4832:- 4837:A 4838:- 4958:UP 4959:- 4964:UP 4965:- 4970:UP 4971:- 4976:RIGHT 4977:- 4982:RIGHT 4983:- 4988:RIGHT 4989:- 4994:RIGHT 4995:- 5000:RIGHT 5001:- 5006:A 5007:- 5111:A 5112:- 5220:A 5221:-
```

**Two players** (A FRIEND), one bot plays both sides; the results screen appears at tick 3869 (Dusk 25, Dawn 39).

```
0:- 40:RIGHT 41:- 44:RIGHT 45:- 48:RIGHT 49:- 52:A 53:- 83:DOWN 84:- 89:DOWN 90:- 95:RIGHT 96:- 101:RIGHT 102:- 107:A 108:- 143:RIGHT 144:- 149:RIGHT 150:- 155:A 156:- 191:A 192:- 227:DOWN 228:- 233:DOWN 234:- 239:LEFT 240:- 245:LEFT 246:- 251:A 252:- 287:A 288:- 323:UP 324:- 329:UP 330:- 335:UP 336:- 341:RIGHT 342:- 347:RIGHT 348:- 353:RIGHT 354:- 359:A 360:- 399:RIGHT 400:- 405:RIGHT 406:- 411:A 412:- 447:DOWN 448:- 453:LEFT 454:- 459:A 460:- 495:UP 496:- 501:UP 502:- 507:LEFT 508:- 513:LEFT 514:- 519:LEFT 520:- 525:A 526:- 561:DOWN 562:- 567:LEFT 568:- 573:A 574:- 609:DOWN 610:- 615:DOWN 616:- 621:RIGHT 622:- 627:A 628:- 663:A 664:- 699:DOWN 700:- 705:DOWN 706:- 711:DOWN 712:- 717:DOWN 718:- 723:DOWN 724:- 729:RIGHT 730:- 735:A 736:- 779:DOWN 780:- 785:A 786:- 821:A 822:- 857:A 858:- 893:UP 894:- 899:UP 900:- 905:UP 906:- 911:RIGHT 912:- 917:RIGHT 918:- 923:A 924:- 963:RIGHT 964:- 969:A 970:- 1017:A 1018:- 1053:A 1054:- 1089:A 1090:- 1129:UP 1130:- 1135:LEFT 1136:- 1141:LEFT 1142:- 1147:A 1148:- 1195:DOWN 1196:- 1201:DOWN 1202:- 1207:LEFT 1208:- 1213:LEFT 1214:- 1219:A 1220:- 1255:DOWN 1256:- 1261:DOWN 1262:- 1267:DOWN 1268:- 1273:RIGHT 1274:- 1279:RIGHT 1280:- 1285:RIGHT 1286:- 1291:RIGHT 1292:- 1297:RIGHT 1298:- 1303:RIGHT 1304:- 1309:A 1310:- 1349:UP 1350:- 1355:UP 1356:- 1361:UP 1362:- 1367:UP 1368:- 1373:UP 1374:- 1379:LEFT 1380:- 1385:A 1386:- 1425:DOWN 1426:- 1431:DOWN 1432:- 1437:DOWN 1438:- 1443:LEFT 1444:- 1449:LEFT 1450:- 1455:LEFT 1456:- 1461:LEFT 1462:- 1467:A 1468:- 1511:A 1512:- 1547:DOWN 1548:- 1553:DOWN 1554:- 1559:DOWN 1560:- 1565:A 1566:- 1601:DOWN 1602:- 1607:LEFT 1608:- 1613:A 1614:- 1653:UP 1654:- 1659:UP 1660:- 1665:UP 1666:- 1671:UP 1672:- 1677:UP 1678:- 1683:RIGHT 1684:- 1689:RIGHT 1690:- 1695:RIGHT 1696:- 1701:A 1702:- 1737:A 1738:- 1773:DOWN 1774:- 1779:DOWN 1780:- 1785:DOWN 1786:- 1791:DOWN 1792:- 1797:DOWN 1798:- 1803:RIGHT 1804:- 1809:A 1810:- 1849:DOWN 1850:- 1855:A 1856:- 1903:UP 1904:- 1909:UP 1910:- 1915:LEFT 1916:- 1921:LEFT 1922:- 1927:LEFT 1928:- 1933:LEFT 1934:- 1939:A 1940:- 1979:UP 1980:- 1985:UP 1986:- 1991:UP 1992:- 1997:UP 1998:- 2003:RIGHT 2004:- 2009:RIGHT 2010:- 2015:A 2016:- 2051:UP 2052:- 2057:A 2058:- 2093:DOWN 2094:- 2099:DOWN 2100:- 2105:DOWN 2106:- 2111:DOWN 2112:- 2117:DOWN 2118:- 2123:DOWN 2124:- 2129:RIGHT 2130:- 2135:A 2136:- 2179:UP 2180:- 2185:UP 2186:- 2191:UP 2192:- 2197:UP 2198:- 2203:UP 2204:- 2209:RIGHT 2210:- 2215:A 2216:- 2271:DOWN 2272:- 2277:DOWN 2278:- 2283:RIGHT 2284:- 2289:RIGHT 2290:- 2295:RIGHT 2296:- 2301:RIGHT 2302:- 2307:RIGHT 2308:- 2313:A 2314:- 2353:DOWN 2354:- 2359:DOWN 2360:- 2365:DOWN 2366:- 2371:DOWN 2372:- 2377:DOWN 2378:- 2383:LEFT 2384:- 2389:A 2390:- 2429:UP 2430:- 2435:A 2436:- 2475:UP 2476:- 2481:UP 2482:- 2487:UP 2488:- 2493:UP 2494:- 2499:LEFT 2500:- 2505:LEFT 2506:- 2511:LEFT 2512:- 2517:LEFT 2518:- 2523:LEFT 2524:- 2529:A 2530:- 2565:DOWN 2566:- 2571:DOWN 2572:- 2577:DOWN 2578:- 2583:DOWN 2584:- 2589:A 2590:- 2625:UP 2626:- 2631:UP 2632:- 2637:UP 2638:- 2643:UP 2644:- 2649:UP 2650:- 2655:RIGHT 2656:- 2661:RIGHT 2662:- 2667:RIGHT 2668:- 2673:RIGHT 2674:- 2679:A 2680:- 2715:UP 2716:- 2721:A 2722:- 2769:A 2770:- 2824:UP 2825:- 2830:LEFT 2831:- 2836:LEFT 2837:- 2842:LEFT 2843:- 2848:LEFT 2849:- 2854:LEFT 2855:- 2860:LEFT 2861:- 2866:A 2867:- 2910:A 2911:- 2953:DOWN 2954:- 2959:DOWN 2960:- 2965:DOWN 2966:- 2971:DOWN 2972:- 2977:DOWN 2978:- 2983:DOWN 2984:- 2989:RIGHT 2990:- 2995:A 2996:- 3039:LEFT 3040:- 3045:A 3046:- 3101:A 3102:- 3144:RIGHT 3145:- 3150:RIGHT 3151:- 3156:RIGHT 3157:- 3162:RIGHT 3163:- 3168:RIGHT 3169:- 3174:RIGHT 3175:- 3180:A 3181:- 3236:UP 3237:- 3242:UP 3243:- 3248:UP 3249:- 3254:UP 3255:- 3260:UP 3261:- 3266:LEFT 3267:- 3272:LEFT 3273:- 3278:LEFT 3279:- 3284:LEFT 3285:- 3290:LEFT 3291:- 3296:LEFT 3297:- 3302:A 3303:- 3346:DOWN 3347:- 3352:DOWN 3353:- 3358:DOWN 3359:- 3364:DOWN 3365:- 3370:DOWN 3371:- 3376:A 3377:- 3416:RIGHT 3417:- 3422:RIGHT 3423:- 3428:RIGHT 3429:- 3434:RIGHT 3435:- 3440:RIGHT 3441:- 3446:RIGHT 3447:- 3452:A 3453:- 3488:A 3489:- 3532:DOWN 3533:- 3538:DOWN 3539:- 3544:DOWN 3545:- 3550:DOWN 3551:- 3556:DOWN 3557:- 3562:DOWN 3563:- 3568:RIGHT 3569:- 3574:RIGHT 3575:- 3580:RIGHT 3581:- 3586:RIGHT 3587:- 3592:RIGHT 3593:- 3598:RIGHT 3599:- 3604:A 3605:- 3663:A 3664:- 3703:A 3704:- 3739:A 3740:-
```

**A draw** (A FRIEND, random play): the results screen appears at tick 4005 (Dusk 32, Dawn 32); A DRAW, the draw jingle
(effect 34, not the win jingle) as the results appear, and the quiet loop 100 frames
later.

```
0:- 40:RIGHT 41:- 44:RIGHT 45:- 48:RIGHT 49:- 52:A 53:- 83:DOWN 84:- 89:RIGHT 90:- 95:RIGHT 96:- 101:RIGHT 102:- 107:A 108:- 143:DOWN 144:- 149:DOWN 150:- 155:LEFT 156:- 161:LEFT 162:- 167:A 168:- 203:DOWN 204:- 209:A 210:- 245:UP 246:- 251:RIGHT 252:- 257:RIGHT 258:- 263:A 264:- 299:UP 300:- 305:UP 306:- 311:RIGHT 312:- 317:A 318:- 353:A 354:- 393:DOWN 394:- 399:DOWN 400:- 405:RIGHT 406:- 411:RIGHT 412:- 417:A 418:- 453:A 454:- 497:A 498:- 537:DOWN 538:- 543:LEFT 544:- 549:A 550:- 585:A 586:- 625:A 626:- 661:UP 662:- 667:UP 668:- 673:LEFT 674:- 679:LEFT 680:- 685:LEFT 686:- 691:LEFT 692:- 697:A 698:- 733:UP 734:- 739:UP 740:- 745:UP 746:- 751:RIGHT 752:- 757:RIGHT 758:- 763:RIGHT 764:- 769:RIGHT 770:- 775:RIGHT 776:- 781:A 782:- 821:A 822:- 861:DOWN 862:- 867:DOWN 868:- 873:DOWN 874:- 879:LEFT 880:- 885:LEFT 886:- 891:LEFT 892:- 897:LEFT 898:- 903:LEFT 904:- 909:LEFT 910:- 915:A 916:- 951:DOWN 952:- 957:DOWN 958:- 963:RIGHT 964:- 969:RIGHT 970:- 975:RIGHT 976:- 981:RIGHT 982:- 987:RIGHT 988:- 993:A 994:- 1037:LEFT 1038:- 1043:LEFT 1044:- 1049:A 1050:- 1089:UP 1090:- 1095:UP 1096:- 1101:UP 1102:- 1107:LEFT 1108:- 1113:LEFT 1114:- 1119:A 1120:- 1159:DOWN 1160:- 1165:DOWN 1166:- 1171:DOWN 1172:- 1177:DOWN 1178:- 1183:RIGHT 1184:- 1189:RIGHT 1190:- 1195:RIGHT 1196:- 1201:RIGHT 1202:- 1207:RIGHT 1208:- 1213:A 1214:- 1249:UP 1250:- 1255:UP 1256:- 1261:UP 1262:- 1267:UP 1268:- 1273:UP 1274:- 1279:A 1280:- 1315:DOWN 1316:- 1321:LEFT 1322:- 1327:A 1328:- 1367:LEFT 1368:- 1373:A 1374:- 1409:RIGHT 1410:- 1415:RIGHT 1416:- 1421:RIGHT 1422:- 1427:A 1428:- 1463:DOWN 1464:- 1469:DOWN 1470:- 1475:DOWN 1476:- 1481:DOWN 1482:- 1487:DOWN 1488:- 1493:LEFT 1494:- 1499:A 1500:- 1535:RIGHT 1536:- 1541:A 1542:- 1581:DOWN 1582:- 1587:RIGHT 1588:- 1593:RIGHT 1594:- 1599:A 1600:- 1643:UP 1644:- 1649:LEFT 1650:- 1655:A 1656:- 1703:UP 1704:- 1709:UP 1710:- 1715:UP 1716:- 1721:LEFT 1722:- 1727:LEFT 1728:- 1733:LEFT 1734:- 1739:LEFT 1740:- 1745:A 1746:- 1781:UP 1782:- 1787:UP 1788:- 1793:UP 1794:- 1799:RIGHT 1800:- 1805:RIGHT 1806:- 1811:A 1812:- 1847:DOWN 1848:- 1853:DOWN 1854:- 1859:DOWN 1860:- 1865:DOWN 1866:- 1871:DOWN 1872:- 1877:DOWN 1878:- 1883:DOWN 1884:- 1889:LEFT 1890:- 1895:A 1896:- 1935:UP 1936:- 1941:LEFT 1942:- 1947:LEFT 1948:- 1953:A 1954:- 1989:A 1990:- 2025:DOWN 2026:- 2031:DOWN 2032:- 2037:DOWN 2038:- 2043:A 2044:- 2087:RIGHT 2088:- 2093:RIGHT 2094:- 2099:RIGHT 2100:- 2105:A 2106:- 2141:UP 2142:- 2147:UP 2148:- 2153:UP 2154:- 2159:UP 2160:- 2165:UP 2166:- 2171:UP 2172:- 2177:LEFT 2178:- 2183:LEFT 2184:- 2189:LEFT 2190:- 2195:LEFT 2196:- 2201:A 2202:- 2241:UP 2242:- 2247:RIGHT 2248:- 2253:RIGHT 2254:- 2259:RIGHT 2260:- 2265:A 2266:- 2313:DOWN 2314:- 2319:DOWN 2320:- 2325:LEFT 2326:- 2331:LEFT 2332:- 2337:LEFT 2338:- 2343:LEFT 2344:- 2349:LEFT 2350:- 2355:A 2356:- 2395:UP 2396:- 2401:UP 2402:- 2407:RIGHT 2408:- 2413:A 2414:- 2453:DOWN 2454:- 2459:RIGHT 2460:- 2465:RIGHT 2466:- 2471:RIGHT 2472:- 2477:RIGHT 2478:- 2483:A 2484:- 2523:DOWN 2524:- 2529:DOWN 2530:- 2535:DOWN 2536:- 2541:DOWN 2542:- 2547:LEFT 2548:- 2553:LEFT 2554:- 2559:A 2560:- 2595:UP 2596:- 2601:UP 2602:- 2607:UP 2608:- 2613:UP 2614:- 2619:UP 2620:- 2625:RIGHT 2626:- 2631:RIGHT 2632:- 2637:RIGHT 2638:- 2643:RIGHT 2644:- 2649:RIGHT 2650:- 2655:A 2656:- 2698:DOWN 2699:- 2704:LEFT 2705:- 2710:LEFT 2711:- 2716:LEFT 2717:- 2722:LEFT 2723:- 2728:LEFT 2729:- 2734:LEFT 2735:- 2740:A 2741:- 2776:DOWN 2777:- 2782:DOWN 2783:- 2788:DOWN 2789:- 2794:RIGHT 2795:- 2800:A 2801:- 2836:UP 2837:- 2842:A 2843:- 2878:UP 2879:- 2884:UP 2885:- 2890:UP 2891:- 2896:RIGHT 2897:- 2902:RIGHT 2903:- 2908:A 2909:- 2948:DOWN 2949:- 2954:DOWN 2955:- 2960:DOWN 2961:- 2966:RIGHT 2967:- 2972:RIGHT 2973:- 2978:RIGHT 2979:- 2984:A 2985:- 3020:DOWN 3021:- 3026:DOWN 3027:- 3032:DOWN 3033:- 3038:DOWN 3039:- 3044:DOWN 3045:- 3050:LEFT 3051:- 3056:LEFT 3057:- 3062:LEFT 3063:- 3068:LEFT 3069:- 3074:A 3075:- 3110:UP 3111:- 3116:UP 3117:- 3122:A 3123:- 3166:UP 3167:- 3172:UP 3173:- 3178:UP 3179:- 3184:UP 3185:- 3190:UP 3191:- 3196:RIGHT 3197:- 3202:A 3203:- 3250:DOWN 3251:- 3256:DOWN 3257:- 3262:DOWN 3263:- 3268:DOWN 3269:- 3274:DOWN 3275:- 3280:DOWN 3281:- 3286:DOWN 3287:- 3292:RIGHT 3293:- 3298:A 3299:- 3342:A 3343:- 3382:UP 3383:- 3388:UP 3389:- 3394:UP 3395:- 3400:UP 3401:- 3406:RIGHT 3407:- 3412:RIGHT 3413:- 3418:RIGHT 3419:- 3424:A 3425:- 3468:UP 3469:- 3474:UP 3475:- 3480:LEFT 3481:- 3486:LEFT 3487:- 3492:LEFT 3493:- 3498:A 3499:- 3545:A 3546:- 3589:A 3590:- 3637:A 3638:- 3673:LEFT 3674:- 3679:LEFT 3680:- 3685:LEFT 3686:- 3691:LEFT 3692:- 3697:LEFT 3698:- 3703:LEFT 3704:- 3709:LEFT 3710:- 3715:A 3716:- 3758:DOWN 3759:- 3764:DOWN 3765:- 3770:RIGHT 3771:- 3776:RIGHT 3777:- 3782:RIGHT 3783:- 3788:RIGHT 3789:- 3794:RIGHT 3795:- 3800:RIGHT 3801:- 3806:RIGHT 3807:- 3812:A 3813:- 3863:A 3864:-
```

**Friend mode, a forced pass** (written by the playtester): "DUSK HAS NO MOVE / DAWN
PLAYS AGAIN" from tick 590.

```
0:- 40:LEFT 41:- 70:A 71:- 84:UP 85:- 90:RIGHT 91:- 100:A 101:- 142:A 143:- 184:A 185:- 226:A 227:- 268:DOWN 269:- 278:DOWN 279:- 284:DOWN 285:- 290:DOWN 291:- 308:RIGHT 309:- 314:RIGHT 315:- 320:RIGHT 321:- 338:RIGHT 339:- 344:A 345:- 398:UP 399:- 404:LEFT 405:- 410:LEFT 411:- 420:LEFT 421:- 426:LEFT 427:- 432:LEFT 433:- 438:A 439:- 476:UP 477:- 482:A 483:- 548:RIGHT 549:- 554:A 555:-
```

**Friend mode, a 9-move wipeout** (written by the playtester): counting, then DUSK
WINS 13 – 0 from tick 744.

```
0:- 40:LEFT 41:- 70:A 71:- 84:UP 85:- 90:RIGHT 91:- 100:A 101:- 142:A 143:- 184:A 185:- 226:RIGHT 227:- 248:RIGHT 249:- 254:A 255:- 308:RIGHT 309:- 314:A 315:- 356:DOWN 357:- 366:DOWN 367:- 372:DOWN 373:- 378:DOWN 379:- 396:DOWN 397:- 402:A 403:- 456:DOWN 457:- 462:RIGHT 463:- 468:A 469:- 522:UP 523:- 528:UP 529:- 534:UP 535:- 540:UP 541:- 546:RIGHT 547:- 552:RIGHT 553:- 558:A 559:- 608:DOWN 609:- 614:A 615:-
```

## Changes after playtest

The playtest (`notes/playtest/dusk-and-dawn.md`) found no faults, lag or rule errors.
Each item below was reproduced with its script before the change and checked again
after it.

Fixed, most severe first:

1. **BLAZE played the same game every time** (bug 4). It now has root noise (±18 in
   the first six moves, ±6 after). Before: a 4-ply bot playing the same moves with the
   title pressed at tick 60 and 400 got two identical games, move for move. After: the
   title pressed at 60, 61 and 400 gives three different games (BLAZE's first replies
   were 33, 35 and 53). BLAZE was not weakened
   measurably by it.
2. **The cursor's see-through disc hatched real discs while sliding** (bug 1). The
   ghost is now drawn on the target square, and only once the eased bracket is within
   2 pixels of it. Strip 252–263 of the cursor-slide script: before, ghost over c4 at
   255 and over the new gold disc at 256; after, nothing until 260.
3. **Save data was trusted** (bug 2). Counts are clamped to 0–999, margins to 0–64,
   wins to at most games played; a bad opponent slot now falls back to GLIMMER, not
   BLAZE; any hints value but 1 means hints on.
4. **The record could be kept clean** (bug 3). QUIT GAME against the computer, after
   you have placed a disc, counts as a game played (and so as a loss); the pause menu
   says so in red when QUIT is highlighted. A win that used undo still counts as a win
   but cannot set the best margin, and the results screen says why.
5. **A draw played the win jingle** (bug 5). It now has its own open-ended chime
   (effect 34), in both modes. Reached by play: friend mode, random bot, seed 48,
   32–32 at tick 4005.

Improvements, in the playtester's order:

1. BLAZE variety: done (above).
2. Opponent strength on the title: one, two or three lit flames beside the name. The
   fallback opponent for a fresh or damaged save is GLIMMER.
3. Cursor ghost: done (above).
4. Dusk discs' contrast: the rim is now mist on the lit side and lavender round the
   rest (it was lavender and dusk), the Dusk hint dot is mist and lavender (it was
   lavender only, 1.6:1 on the board), the Dusk ghost's rim is mist.
5. More music: a second melody (B) in the game song, which now loops every 28.8 s
   instead of 19.2 s and only returns to melody A after B and a breath; a quiet loop on
   the results screen instead of 17 s of silence.
6. Saves clamped: done (above).
7. Honest record: done (above).
8. Draw jingle: done. B while the computer thinks (or while any move is still turning)
   now takes back your last move at once, so pressing B twice can no longer undo two
   turns by surprise.

Also: the title's "&" (which read as an 8) is hand-drawn now, and the DUSK, & and DAWN
lettering has a plum outline so it stays sharp on the pale daytime sky.

Left as they are:

- No in-between strength between EMBER and BLAZE. The flames make the order clear, and
  a fourth opponent would need its own tuning and testing; the gap is noted below.
- The pass banner still covers rows 4–5 for up to 1.7 s; A skips it, as the playtester
  found fine.
- The moon still crosses behind the DUSK lettering at night; it passes behind the
  letters, which reads as intended depth rather than a clash.
- No on-screen hint that B works while the computer thinks: the panel has no free line
  there, and the YOUR MOVE panel already says B: UNDO.

## What is weak

- The gap between EMBER and BLAZE is large: a player who has just beaten EMBER will
  usually be flattened by BLAZE for a while.
- BLAZE is strong for a casual player but not for an expert: it has no opening book,
  no stability or parity terms and only reaches 4 to 6 moves in the middle game. A
  patient player who plays for mobility can beat it, and a 4-ply JavaScript bot beats
  it comfortably.
- The search budget is counted in work units, not cycles (the machine has no cycle
  counter a program can read), so the units are calibrated by profiling; a busy board
  plus a heavy search slice reaches about 40% of the frame.
- There is no move list or replay of a finished game, and undo is the only way back.
- The music is still one tune in three arrangements; there is no separate night and
  day theme that follows the lead.
