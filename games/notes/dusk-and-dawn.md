# Dusk & Dawn — notes

## The design in a paragraph

A disc-flipping board game on an 8 × 8 board with the classic rules. Dusk (dark
discs with a crescent, moves first) and Dawn (gold discs with a small sun) take turns
placing a disc so that a straight line of the other side's discs is trapped between
the new disc and one of their own; every trapped disc turns over. A side with no legal
move passes, and when neither side can move the one with more discs wins. You play the
machine at three strengths (GLIMMER, EMBER, BLAZE) or pass the pad to a friend. The
theme carries the feedback: the sky window in the panel leans toward night or day as
the lead changes (the moon or the sun climbs, stars come out at night), the winner's
sky floods the screen at the end, and the board is counted row by row before the
result. The computer thinks in plain sight: a see-through disc wanders over the
squares it is weighing, THINKING bobs in the panel, and BLAZE shows how many moves
ahead it has looked.

## Controls

| Button | Title | Game | Pause menu | Results |
|--------|-------|------|------------|---------|
| d-pad | UP/DOWN pick a row, LEFT/RIGHT change it (opponent; your side) | move the cursor (held: repeats) | choose | — |
| A | start | place a disc | select | back to the title |
| B | — | undo (against the computer: back to your previous turn) | resume | — |
| START | start | pause | resume | back to the title |

The first thirty seconds teach without text: the cursor starts on a legal square,
legal squares carry a small dot in the colour of the side to move, the square under
the cursor shows a see-through disc, the discs that move would turn blink a mark, and
an illegal square turns the cursor red, shakes it and buzzes. Hints can be turned off
in the pause menu (saved).

## Screens and flow

- **Title** (`state` 0): big lettering over a sky that drifts from dusk to dawn and
  back, a one-line how-to, the opponent row (GLIMMER, EMBER, BLAZE, A FRIEND), the
  side row (Dusk moves first / Dawn second), your record against the chosen opponent
  (`WON w OF p  BEST +m`) and PRESS A. `srand(frame())` on start. Fades in and out.
- **Game** (`state` 1), in phases (`phase`): 0 player input, 1 computer thinking,
  2 the move animating (drop, then the flips ripple outward from the new disc, 4 frames
  a step, each flip 14 frames with a lift and an edge-on frame), 3 a pass banner
  (about 1.7 s, A skips after 20 frames), 4 the end-of-game tally (rows counted top to
  bottom with a tick each, the panel counts climbing).
- **Results** (`state` 2): YOU WIN / YOU LOSE / A DRAW (or DUSK WINS / DAWN WINS with a
  friend), the final count, wins against that opponent, NEW BEST +m when the winning
  margin beats the saved one, fireworks in the winner's colours. A or START: title.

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
deepening at the root re-sorts the root moves by the last depth's scores.

| | depth | evaluation | think time (frames) |
|---|---|---|---|
| GLIMMER | 1 | disc count + a little square value, ±25 noise per move | 34 to 60 |
| EMBER | 3 | square values + corner fix + disc count late, ±10 noise | 34 to ~120 |
| BLAZE | deepening to 16 | square values + corner fix + mobility × 9 + disc count late | 30 to 140; no new depth after 45 |

BLAZE typically completes 4 to 6 moves ahead in the middle game and solves the last
nine or so empty squares exactly (a won or lost ending scores ±30000 plus the disc
margin, so it plays endings perfectly once it sees them). If time runs out in the
middle of a depth it keeps the best move found so far in that depth, once the first
(previous best) move has been fully searched.

Tested with input bots (see the scripts below): GLIMMER loses to a corner-aware player
and beats random play; EMBER beats simple corner-first play; a 5-ply searcher with
mobility (in JavaScript, much faster than this machine) wins one and loses one against
BLAZE depending on side.

## Cycle budget

`lantern profile` over a whole BLAZE game: no lag, gameplay frames about 15–20% on
average and up to about 42% while thinking (the first frame, which captures the big
lettering, is also 42%). Drawing a full board is about 25,000 cycles.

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
| `cur_r`, `cur_c` | cursor square |
| `hist_n`, `hb`, `hist_turn` | undo history (board before each move) |
| `fl_t[100]`, `drop_t[100]` | per-square flip and drop countdowns |
| `think_t`, `think_done`, `best_move`, `depth_done`, `nodes` | the current search |
| `sp`, `s_*[ply]`, `r_moves`, `r_score` | the search stack and the root moves |
| `mood` | −1 night sky … +1 day sky |
| `res_winner`, `res_margin`, `res_you_won`, `res_new_best` | the result |

`sb`, `hb` and `gb` are the first three globals so that their addresses are fixed
(`SB`, `HB`, `GB`); `init()` checks this and traces a message if it is ever wrong.

Save slots: 0–2 wins against GLIMMER/EMBER/BLAZE, 3–5 best winning margin against
each, 6–8 games finished against each, 9 hints off, 10 last opponent, 11 last side,
12 games finished with a friend.

## Art and sound

Palette: night 0 background, plum 1 / dusk 2 frames and shadows, lavender 3 / mist 4 /
ice 15 for Dusk, lantern 6 / flame 7 / paper 5 for Dawn, deep teal 13 for the board,
ember 8 only for the illegal cursor. Entries 9, 10, 11 and 14 are repurposed as the
four sky bands and 12 as the stars; their colours are mixed every frame from a night
set and a day set by `mood`.

Sprites (all 16 × 16 blocks, made by a generator and kept in the cart): each side's
disc at full, two-thirds and one-third width, the edge-on frame, a shadow, see-through
ghosts for both sides, the sky moon and sun, hint dots and would-flip marks.

Music: "Two Skies", D minor (Dm Bb | F C | Gm Dm | Bb A), lead, triangle bass and a
plucked arpeggio on channels 0–2; song 0 on the title, song 1 in the game (bass and
arpeggio for four rows, then the melody joins). Effects on channel 3: 20 land,
21–24 flip ticks, 25 illegal, 26 cursor, 27 pass, 28 corner, 29 win, 30 loss/quit,
31 confirm, 32 undo, 33 big capture.

## Input scripts

All scripts start from power-on with an empty save (as `lantern run` and `verify`
do). They were recorded by a bot that walks the cursor one press at a time, and they
replay exactly; if the cart changes, they need recording again.

**Title and menu** (opponent BLAZE, side Dawn, then back to GLIMMER):

```
0:- 60:RIGHT 61:- 70:RIGHT 71:- 80:DOWN 81:- 90:RIGHT 91:- 100:UP 101:- 110:LEFT 111:- 120:LEFT 121:-
```

**Illegal square, undo, pause, hints off** (GLIMMER, Dusk): places a disc at tick 70,
tries an illegal square at 212 (red cursor, shake, buzz), undoes at 240 (back to the
start position), pauses at 270, turns hints off at 300, resumes at 320.

```
0:- 30:A 31:- 70:A 71:- 200:UP 201:- 206:UP 207:- 212:A 213:- 240:B 241:- 270:START 271:- 290:DOWN 291:- 300:A 301:- 320:START 321:-
```

**Demo** (the header's `demo:`): menu to EMBER, then a 3-ply searcher plays Dusk.

**Win against BLAZE** playing Dawn (the bot is a 5-ply searcher with mobility);
the results screen appears at tick 5719 (Dusk 30, Dawn 34); no passes. Shows NEW BEST on a fresh save.

```
0:- 40:RIGHT 41:- 44:RIGHT 45:- 48:DOWN 49:- 52:RIGHT 53:- 56:A 57:- 179:A 180:- 331:RIGHT 332:- 337:RIGHT 338:- 343:RIGHT 344:- 349:RIGHT 350:- 355:A 356:- 491:UP 492:- 497:LEFT 498:- 503:LEFT 504:- 509:LEFT 510:- 515:A 516:- 667:A 668:- 802:UP 803:- 808:UP 809:- 814:UP 815:- 820:LEFT 821:- 826:LEFT 827:- 832:A 833:- 1047:A 1048:- 1262:DOWN 1263:- 1268:DOWN 1269:- 1274:DOWN 1275:- 1280:DOWN 1281:- 1286:RIGHT 1287:- 1292:RIGHT 1293:- 1298:RIGHT 1299:- 1304:RIGHT 1305:- 1310:RIGHT 1311:- 1316:A 1317:- 1512:UP 1513:- 1518:UP 1519:- 1524:UP 1525:- 1530:UP 1531:- 1536:LEFT 1537:- 1542:LEFT 1543:- 1548:LEFT 1549:- 1554:LEFT 1555:- 1560:LEFT 1561:- 1566:A 1567:- 1718:UP 1719:- 1724:UP 1725:- 1730:UP 1731:- 1736:UP 1737:- 1742:RIGHT 1743:- 1748:RIGHT 1749:- 1754:RIGHT 1755:- 1760:A 1761:- 1912:DOWN 1913:- 1918:RIGHT 1919:- 1924:RIGHT 1925:- 1930:RIGHT 1931:- 1936:A 1937:- 2073:UP 2074:- 2079:LEFT 2080:- 2085:LEFT 2086:- 2091:A 2092:- 2254:UP 2255:- 2260:RIGHT 2261:- 2266:A 2267:- 2461:DOWN 2462:- 2467:DOWN 2468:- 2473:LEFT 2474:- 2479:LEFT 2480:- 2485:LEFT 2486:- 2491:LEFT 2492:- 2497:LEFT 2498:- 2503:LEFT 2504:- 2509:A 2510:- 2720:UP 2721:- 2726:UP 2727:- 2732:RIGHT 2733:- 2738:RIGHT 2739:- 2744:RIGHT 2745:- 2750:RIGHT 2751:- 2756:RIGHT 2757:- 2762:RIGHT 2763:- 2768:A 2769:- 2965:A 2966:- 3146:DOWN 3147:- 3152:DOWN 3153:- 3158:LEFT 3159:- 3164:A 3165:- 3391:UP 3392:- 3397:RIGHT 3398:- 3403:RIGHT 3404:- 3409:A 3410:- 3620:A 3621:- 3776:DOWN 3777:- 3782:LEFT 3783:- 3788:LEFT 3789:- 3794:LEFT 3795:- 3800:A 3801:- 4019:A 4020:- 4155:A 4156:- 4339:DOWN 4340:- 4345:LEFT 4346:- 4351:LEFT 4352:- 4357:LEFT 4358:- 4363:LEFT 4364:- 4369:LEFT 4370:- 4375:A 4376:- 4505:UP 4506:- 4511:UP 4512:- 4517:UP 4518:- 4523:UP 4524:- 4529:UP 4530:- 4535:UP 4536:- 4541:A 4542:- 4679:DOWN 4680:- 4685:DOWN 4686:- 4691:DOWN 4692:- 4697:DOWN 4698:- 4703:DOWN 4704:- 4709:RIGHT 4710:- 4715:A 4716:- 4866:A 4867:- 4967:A 4968:- 5083:A 5084:- 5211:UP 5212:- 5217:RIGHT 5218:- 5223:RIGHT 5224:- 5229:RIGHT 5230:- 5235:RIGHT 5236:- 5241:RIGHT 5242:- 5247:RIGHT 5248:- 5253:A 5254:- 5397:DOWN 5398:- 5403:DOWN 5404:- 5409:DOWN 5410:- 5415:DOWN 5416:- 5421:DOWN 5422:- 5427:RIGHT 5428:- 5433:RIGHT 5434:- 5439:RIGHT 5440:- 5445:RIGHT 5446:- 5451:RIGHT 5452:- 5457:A 5458:- 5574:A 5575:-
```

**Win against GLIMMER** playing Dusk, taking corners; the results screen appears at tick 4445 (Dusk 39, Dawn 25);
a side passes at tick 4210 (the pass banner).

```
0:- 40:A 41:- 71:DOWN 72:- 77:DOWN 78:- 83:RIGHT 84:- 89:RIGHT 90:- 95:A 96:- 200:RIGHT 201:- 206:A 207:- 311:DOWN 312:- 317:DOWN 318:- 323:RIGHT 324:- 329:RIGHT 330:- 335:A 336:- 448:UP 449:- 454:UP 455:- 460:LEFT 461:- 466:LEFT 467:- 472:LEFT 473:- 478:LEFT 479:- 484:A 485:- 593:A 594:- 706:DOWN 707:- 712:RIGHT 713:- 718:RIGHT 719:- 724:A 725:- 837:DOWN 838:- 843:LEFT 844:- 849:LEFT 850:- 855:LEFT 856:- 861:LEFT 862:- 867:LEFT 868:- 873:A 874:- 994:DOWN 995:- 1000:DOWN 1001:- 1006:RIGHT 1007:- 1012:RIGHT 1013:- 1018:RIGHT 1019:- 1024:RIGHT 1025:- 1030:RIGHT 1031:- 1036:A 1037:- 1141:DOWN 1142:- 1147:DOWN 1148:- 1153:DOWN 1154:- 1159:DOWN 1160:- 1165:DOWN 1166:- 1171:LEFT 1172:- 1177:A 1178:- 1294:UP 1295:- 1300:UP 1301:- 1306:UP 1307:- 1312:UP 1313:- 1318:UP 1319:- 1324:UP 1325:- 1330:LEFT 1331:- 1336:LEFT 1337:- 1342:LEFT 1343:- 1348:LEFT 1349:- 1354:A 1355:- 1482:UP 1483:- 1488:UP 1489:- 1494:RIGHT 1495:- 1500:RIGHT 1501:- 1506:RIGHT 1507:- 1512:RIGHT 1513:- 1518:A 1519:- 1643:DOWN 1644:- 1649:DOWN 1650:- 1655:DOWN 1656:- 1661:DOWN 1662:- 1667:DOWN 1668:- 1673:DOWN 1674:- 1679:DOWN 1680:- 1685:RIGHT 1686:- 1691:RIGHT 1692:- 1697:RIGHT 1698:- 1703:RIGHT 1704:- 1709:RIGHT 1710:- 1715:A 1716:- 1843:A 1844:- 1948:UP 1949:- 1954:UP 1955:- 1960:UP 1961:- 1966:LEFT 1967:- 1972:LEFT 1973:- 1978:LEFT 1979:- 1984:LEFT 1985:- 1990:LEFT 1991:- 1996:A 1997:- 2109:DOWN 2110:- 2115:RIGHT 2116:- 2121:RIGHT 2122:- 2127:RIGHT 2128:- 2133:A 2134:- 2250:DOWN 2251:- 2256:LEFT 2257:- 2262:LEFT 2263:- 2268:LEFT 2269:- 2274:LEFT 2275:- 2280:LEFT 2281:- 2286:LEFT 2287:- 2292:LEFT 2293:- 2298:A 2299:- 2403:UP 2404:- 2409:UP 2410:- 2415:LEFT 2416:- 2421:A 2422:- 2526:DOWN 2527:- 2532:RIGHT 2533:- 2538:RIGHT 2539:- 2544:RIGHT 2545:- 2550:RIGHT 2551:- 2556:RIGHT 2557:- 2562:RIGHT 2563:- 2568:A 2569:- 2697:UP 2698:- 2703:A 2704:- 2823:LEFT 2824:- 2829:LEFT 2830:- 2835:A 2836:- 2964:A 2965:- 3089:DOWN 3090:- 3095:DOWN 3096:- 3101:DOWN 3102:- 3107:DOWN 3108:- 3113:A 3114:- 3250:RIGHT 3251:- 3256:RIGHT 3257:- 3262:RIGHT 3263:- 3268:A 3269:- 3389:DOWN 3390:- 3395:A 3396:- 3504:UP 3505:- 3510:LEFT 3511:- 3516:LEFT 3517:- 3522:LEFT 3523:- 3528:A 3529:- 3641:A 3642:- 3777:A 3778:- 3886:A 3887:- 3991:A 3992:- 4132:RIGHT 4133:- 4138:RIGHT 4139:- 4144:RIGHT 4145:- 4150:RIGHT 4151:- 4156:RIGHT 4157:- 4162:A 4163:- 4311:A 4312:-
```

**Loss against BLAZE** playing Dusk greedily; the results screen appears at tick 5056 (Dusk 2, Dawn 61);
a side passes at tick 4796.

```
0:- 40:RIGHT 41:- 44:RIGHT 45:- 48:A 49:- 79:DOWN 80:- 85:DOWN 86:- 91:RIGHT 92:- 97:RIGHT 98:- 103:A 104:- 231:RIGHT 232:- 237:A 238:- 367:LEFT 368:- 373:LEFT 374:- 379:LEFT 380:- 385:LEFT 386:- 391:A 392:- 606:DOWN 607:- 612:DOWN 613:- 618:DOWN 619:- 624:DOWN 625:- 630:A 631:- 756:UP 757:- 762:UP 763:- 768:UP 769:- 774:UP 775:- 780:UP 781:- 786:UP 787:- 792:A 793:- 934:A 935:- 1057:DOWN 1058:- 1063:DOWN 1064:- 1069:DOWN 1070:- 1075:DOWN 1076:- 1081:LEFT 1082:- 1087:LEFT 1088:- 1093:A 1094:- 1241:A 1242:- 1375:UP 1376:- 1381:UP 1382:- 1387:UP 1388:- 1393:A 1394:- 1516:DOWN 1517:- 1522:LEFT 1523:- 1528:A 1529:- 1656:A 1657:- 1883:UP 1884:- 1889:RIGHT 1890:- 1895:RIGHT 1896:- 1901:RIGHT 1902:- 1907:A 1908:- 2034:A 2035:- 2178:DOWN 2179:- 2184:LEFT 2185:- 2190:A 2191:- 2311:UP 2312:- 2317:LEFT 2318:- 2323:LEFT 2324:- 2329:LEFT 2330:- 2335:LEFT 2336:- 2341:LEFT 2342:- 2347:LEFT 2348:- 2353:A 2354:- 2576:RIGHT 2577:- 2582:RIGHT 2583:- 2588:RIGHT 2589:- 2594:RIGHT 2595:- 2600:RIGHT 2601:- 2606:RIGHT 2607:- 2612:RIGHT 2613:- 2618:A 2619:- 2833:DOWN 2834:- 2839:DOWN 2840:- 2845:DOWN 2846:- 2851:DOWN 2852:- 2857:LEFT 2858:- 2863:LEFT 2864:- 2869:A 2870:- 3089:UP 3090:- 3095:UP 3096:- 3101:A 3102:- 3242:A 3243:- 3399:A 3400:- 3540:RIGHT 3541:- 3546:A 3547:- 3695:A 3696:- 3843:A 3844:- 3985:A 3986:- 4148:A 4149:- 4300:A 4301:- 4454:A 4455:- 4563:A 4564:- 4664:DOWN 4665:- 4670:DOWN 4671:- 4676:DOWN 4677:- 4682:LEFT 4683:- 4688:A 4689:-
```

**Two players** (A FRIEND), one bot plays both sides; the results screen appears at tick 3869 (Dusk 25, Dawn 39).

```
0:- 40:RIGHT 41:- 44:RIGHT 45:- 48:RIGHT 49:- 52:A 53:- 83:DOWN 84:- 89:DOWN 90:- 95:RIGHT 96:- 101:RIGHT 102:- 107:A 108:- 143:RIGHT 144:- 149:RIGHT 150:- 155:A 156:- 191:A 192:- 227:DOWN 228:- 233:DOWN 234:- 239:LEFT 240:- 245:LEFT 246:- 251:A 252:- 287:A 288:- 323:UP 324:- 329:UP 330:- 335:UP 336:- 341:RIGHT 342:- 347:RIGHT 348:- 353:RIGHT 354:- 359:A 360:- 399:RIGHT 400:- 405:RIGHT 406:- 411:A 412:- 447:DOWN 448:- 453:LEFT 454:- 459:A 460:- 495:UP 496:- 501:UP 502:- 507:LEFT 508:- 513:LEFT 514:- 519:LEFT 520:- 525:A 526:- 561:DOWN 562:- 567:LEFT 568:- 573:A 574:- 609:DOWN 610:- 615:DOWN 616:- 621:RIGHT 622:- 627:A 628:- 663:A 664:- 699:DOWN 700:- 705:DOWN 706:- 711:DOWN 712:- 717:DOWN 718:- 723:DOWN 724:- 729:RIGHT 730:- 735:A 736:- 779:DOWN 780:- 785:A 786:- 821:A 822:- 857:A 858:- 893:UP 894:- 899:UP 900:- 905:UP 906:- 911:RIGHT 912:- 917:RIGHT 918:- 923:A 924:- 963:RIGHT 964:- 969:A 970:- 1017:A 1018:- 1053:A 1054:- 1089:A 1090:- 1129:UP 1130:- 1135:LEFT 1136:- 1141:LEFT 1142:- 1147:A 1148:- 1195:DOWN 1196:- 1201:DOWN 1202:- 1207:LEFT 1208:- 1213:LEFT 1214:- 1219:A 1220:- 1255:DOWN 1256:- 1261:DOWN 1262:- 1267:DOWN 1268:- 1273:RIGHT 1274:- 1279:RIGHT 1280:- 1285:RIGHT 1286:- 1291:RIGHT 1292:- 1297:RIGHT 1298:- 1303:RIGHT 1304:- 1309:A 1310:- 1349:UP 1350:- 1355:UP 1356:- 1361:UP 1362:- 1367:UP 1368:- 1373:UP 1374:- 1379:LEFT 1380:- 1385:A 1386:- 1425:DOWN 1426:- 1431:DOWN 1432:- 1437:DOWN 1438:- 1443:LEFT 1444:- 1449:LEFT 1450:- 1455:LEFT 1456:- 1461:LEFT 1462:- 1467:A 1468:- 1511:A 1512:- 1547:DOWN 1548:- 1553:DOWN 1554:- 1559:DOWN 1560:- 1565:A 1566:- 1601:DOWN 1602:- 1607:LEFT 1608:- 1613:A 1614:- 1653:UP 1654:- 1659:UP 1660:- 1665:UP 1666:- 1671:UP 1672:- 1677:UP 1678:- 1683:RIGHT 1684:- 1689:RIGHT 1690:- 1695:RIGHT 1696:- 1701:A 1702:- 1737:A 1738:- 1773:DOWN 1774:- 1779:DOWN 1780:- 1785:DOWN 1786:- 1791:DOWN 1792:- 1797:DOWN 1798:- 1803:RIGHT 1804:- 1809:A 1810:- 1849:DOWN 1850:- 1855:A 1856:- 1903:UP 1904:- 1909:UP 1910:- 1915:LEFT 1916:- 1921:LEFT 1922:- 1927:LEFT 1928:- 1933:LEFT 1934:- 1939:A 1940:- 1979:UP 1980:- 1985:UP 1986:- 1991:UP 1992:- 1997:UP 1998:- 2003:RIGHT 2004:- 2009:RIGHT 2010:- 2015:A 2016:- 2051:UP 2052:- 2057:A 2058:- 2093:DOWN 2094:- 2099:DOWN 2100:- 2105:DOWN 2106:- 2111:DOWN 2112:- 2117:DOWN 2118:- 2123:DOWN 2124:- 2129:RIGHT 2130:- 2135:A 2136:- 2179:UP 2180:- 2185:UP 2186:- 2191:UP 2192:- 2197:UP 2198:- 2203:UP 2204:- 2209:RIGHT 2210:- 2215:A 2216:- 2271:DOWN 2272:- 2277:DOWN 2278:- 2283:RIGHT 2284:- 2289:RIGHT 2290:- 2295:RIGHT 2296:- 2301:RIGHT 2302:- 2307:RIGHT 2308:- 2313:A 2314:- 2353:DOWN 2354:- 2359:DOWN 2360:- 2365:DOWN 2366:- 2371:DOWN 2372:- 2377:DOWN 2378:- 2383:LEFT 2384:- 2389:A 2390:- 2429:UP 2430:- 2435:A 2436:- 2475:UP 2476:- 2481:UP 2482:- 2487:UP 2488:- 2493:UP 2494:- 2499:LEFT 2500:- 2505:LEFT 2506:- 2511:LEFT 2512:- 2517:LEFT 2518:- 2523:LEFT 2524:- 2529:A 2530:- 2565:DOWN 2566:- 2571:DOWN 2572:- 2577:DOWN 2578:- 2583:DOWN 2584:- 2589:A 2590:- 2625:UP 2626:- 2631:UP 2632:- 2637:UP 2638:- 2643:UP 2644:- 2649:UP 2650:- 2655:RIGHT 2656:- 2661:RIGHT 2662:- 2667:RIGHT 2668:- 2673:RIGHT 2674:- 2679:A 2680:- 2715:UP 2716:- 2721:A 2722:- 2769:A 2770:- 2824:UP 2825:- 2830:LEFT 2831:- 2836:LEFT 2837:- 2842:LEFT 2843:- 2848:LEFT 2849:- 2854:LEFT 2855:- 2860:LEFT 2861:- 2866:A 2867:- 2910:A 2911:- 2953:DOWN 2954:- 2959:DOWN 2960:- 2965:DOWN 2966:- 2971:DOWN 2972:- 2977:DOWN 2978:- 2983:DOWN 2984:- 2989:RIGHT 2990:- 2995:A 2996:- 3039:LEFT 3040:- 3045:A 3046:- 3101:A 3102:- 3144:RIGHT 3145:- 3150:RIGHT 3151:- 3156:RIGHT 3157:- 3162:RIGHT 3163:- 3168:RIGHT 3169:- 3174:RIGHT 3175:- 3180:A 3181:- 3236:UP 3237:- 3242:UP 3243:- 3248:UP 3249:- 3254:UP 3255:- 3260:UP 3261:- 3266:LEFT 3267:- 3272:LEFT 3273:- 3278:LEFT 3279:- 3284:LEFT 3285:- 3290:LEFT 3291:- 3296:LEFT 3297:- 3302:A 3303:- 3346:DOWN 3347:- 3352:DOWN 3353:- 3358:DOWN 3359:- 3364:DOWN 3365:- 3370:DOWN 3371:- 3376:A 3377:- 3416:RIGHT 3417:- 3422:RIGHT 3423:- 3428:RIGHT 3429:- 3434:RIGHT 3435:- 3440:RIGHT 3441:- 3446:RIGHT 3447:- 3452:A 3453:- 3488:A 3489:- 3532:DOWN 3533:- 3538:DOWN 3539:- 3544:DOWN 3545:- 3550:DOWN 3551:- 3556:DOWN 3557:- 3562:DOWN 3563:- 3568:RIGHT 3569:- 3574:RIGHT 3575:- 3580:RIGHT 3581:- 3586:RIGHT 3587:- 3592:RIGHT 3593:- 3598:RIGHT 3599:- 3604:A 3605:- 3663:A 3664:- 3703:A 3704:- 3739:A 3740:-
```

## What is weak

- BLAZE is strong for a casual player but not for an expert: it has no opening book,
  no stability or parity terms and only reaches 4 to 6 moves in the middle game. A
  patient player who plays for mobility can beat it.
- The search budget is counted in work units, not cycles (the machine has no cycle
  counter a program can read), so the units are calibrated by profiling; a busy board
  plus a heavy search slice reaches about 42% of the frame.
- There is no move list or replay of a finished game, and undo is the only way back.
