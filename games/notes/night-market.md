# Night Market — notes

## The design

A stall of paper lanterns hangs in an 8 × 7 grid. Move the cursor with the d-pad,
press **A** to lift a lantern, then press a direction to push it into its neighbour.
If the swap lines up three or more of a colour, the line lights up white, glows, and
the lanterns float off into the sky as little sky lanterns; the ones above drop down,
new ones fall in from under the awning, and any new lines clear on their own as a
**chain**. Every link of a chain multiplies the points (×2, ×3…), plays a chime one
step higher and shows on a little wooden sign that drops over the awning. A swap that
makes no line slides back with a bonk, and the cursor rides back with it.

A can be pressed at any time: the lantern lifts at once, even while a cascade is still
running. A push made while the board moves is kept (the cursor shows only that arrow,
in white, pressed against its neighbour) and happens the moment the board rests.

Four in a line leaves a **sparkler** lantern (warm halo, two orbiting sparks): when it
is cleared it fires along its whole row and column, with hit-stop, shake, a soft flash
and light beams, and can set off other sparklers. Five in a line leaves a **festival**
lantern (rainbow stripes, colour-cycling ring): swap it with any neighbour and every
lantern of that colour lights at once; two festival lanterns together clear the stall.
A corner or a cross of two lines also leaves a sparkler.

The run is five **nights** of 60 seconds. Each night opens with a card while the
lanterns drop in ("NIGHT 2 / SELL 3000 / NEW LANTERN"); A or a direction sends it away
early. Goals: **2000, 3000, 3600, 4200, 4800**. Night 1 uses five colours (it cascades
constantly and teaches the game); from night 2 on there are six (the purple box joins),
so every later night asks for a little more on the same board. Miss a goal and the
stall closes (game over); sell through all five and the sun comes up (the win screen).
Lines that are still clearing when the candle goes out still count. The board always
has a move: after every settle the game looks for one and reshuffles ("NO MOVES /
SHUFFLE!") if there is none. The best score and the furthest night are saved, and the
title shows them as two separate facts ("BEST 46990  FURTHEST NIGHT 4", or "SAW THE
DAWN!"), because they can come from different runs.

Teaching without text: the first lantern is under the cursor; after 1.5 s idle on night 1
(5 s later on) two lanterns that make a line lean toward each other and glow; lifting a
lantern turns the cursor gold and shows arrows to the neighbours it can be pushed into.
START pauses and draws a curtain over the stall, so the clock cannot be stopped to study
the board.

## Controls

| Button | Does |
|--------|------|
| d-pad | move the cursor (repeats when held); with a lantern lifted, push it that way (waits for the board if it is still moving) |
| A | lift / put down the lantern under the cursor, at any time during a night; also sends the night's card away |
| B | put the lifted lantern down (and forget a waiting push) |
| START | pause / resume during a night; also starts from the title and continues on the result screens |

## Scoring

Per clear: `(lanterns × 10 + (lanterns − 3) × 10) × chain + special lanterns made × 30`.
The +points pop up where the lanterns were (kept inside the board, and stacked so two
never print over each other).

## Balance

Measured with bots that read the board (`out/games/night-market/pt/bal.mjs`, not
committed), 20 different games each, every night played in full (goals switched off in
a scratch copy) to see the spread. Median sales per night, and where real runs (goals on)
ended:

| Player | N1 | N2 | N3 | N4 | N5 | Runs end |
|---|---|---|---|---|---|---|
| slow hint-follower (2.5 s, then walks to the hint) | 2280 | 1330 | – | – | – | night 1 ×9, night 2 ×11 |
| novice (2 s, any line) | 3540 | 1350 | 1750 | – | – | night 2 mostly |
| casual (2 s, longest line) | 6000 | 3290 | 2760 | 3340 | 3300 | nights 2–3 mostly |
| steady (1 s, longest line) | 9310 | 4320 | 4800 | 5040 | 4640 | nights 4–5; dawn 6 of 20 |
| quick (⅓ s, longest line) | 14310 | 7270 | 8590 | 8980 | 7560 | dawn 18 of 20 |
| expert (½ s, aims for specials) | 13920 | 7680 | 7730 | 7760 | 7640 | dawn 20 of 20 |

So the curve climbs every night, the finale is a real test for a steady player and a
near-certainty for a quick one or one who builds specials, rather than a coin toss.
Night 1 is still passed by button mashing (five colours cascade on their own); it is the
teaching night.

## Screens (`state`)

`0` title → `1` a night (board phases below) → `2` tally over the board (score counts up,
"GOAL REACHED!", "ALL NIGHTS SOLD!" or "SHORT OF GOAL") → next night, or `3` CLOSED
(game over) or `4` DAWN (win) → title. All changes go through a 12-frame fade out /
12-frame fade in. The night number only goes up when the next night begins, so the
fading tally still shows the night it was about.

Board `phase`: `0` intro drop (and the night's card), `1` idle (player's turn), `2` swap,
`3` swap back, `4` flash (matched lanterns lit), `5` fall.

## Important globals

| Global | Meaning |
|--------|---------|
| `state`, `state_t` | screen and frames since it began |
| `phase`, `phase_t` | board phase and frames since it began |
| `kind[56]` | cell contents, row-major (`r * 8 + c`): 0 empty, 1 red globe, 2 gold tall, 3 green drum, 4 blue diamond, 5 white bell, 6 purple box, 7 festival |
| `spec[56]` | 1 = sparkler |
| `dy[56]`, `vy[56]` | fall offset (pixels above rest, fix) and speed |
| `mark[56]`, `make[56]` | during a clear: 1 row / 2 column / 4 blast; special to leave behind |
| `cur_c`, `cur_r`, `grabbed` | cursor cell, lantern lifted |
| `push` | a push waiting for the board to rest (a `BTN_` number), −1 for none |
| `card_t` | frames left of the night's card |
| `hint_a`, `hint_b` | a valid move (cells), found whenever the board settles |
| `idle_t` | frames idle (hint shows after 90 / 300) |
| `chain`, `blasts` | current chain link; sparklers fired by the last clear |
| `banner_t`, `banner_chain` | the chain sign over the awning |
| `night`, `next_night`, `goal`, `night_score`, `score`, `time_left` | the run (time in frames, 3600 a night) |
| `best`, `best_night` | save slots 0 and 1 (`best_night` 6 means the dawn was reached) |
| `shuffles` | reshuffles this night |

Sprites: lanterns 0–12 (16 × 16, `(kind − 1) × 2`), their lit versions 32–42, cursor
corner 64, arrows 65–66, spark 67, candle flame 68, mini sky lanterns 80–85 (by kind).
Sound: song 0 in play (order rows 0–7: the A section, patterns 0–7, then a B section,
patterns 30–35, about 17 s a loop) and song 1 on the title and end screens (order rows
8–11: a soft flute, instrument 5, patterns 36–39, bass only); effects 10–29 always on
channel 3 (`SFX_*` constants in the code say which is which).

## Input scripts

All scripts start from power-on. The board depends on the tick A is pressed on the
title (`srand(frame())`), so each script reproduces exactly one game. Use a fresh
`--save` file (or none) unless a script says otherwise.

**Title** (logo, how-to, PRESS A; the best line appears once something is saved):

```input
0:-
```
`lantern run games/night-market.lantern --ticks 60 --shot 10`

**First moves** — a newcomer who waits and follows the hint. The night card shows from
~72 to ~144 (the board is still and the clock waits); the hint leans two lanterns
together from ~234; the player lifts at 305 and pushes at 308; the swap (309) sets off
a cascade to ×4 (sign at the top, 540 sold by 389). Two more slow moves follow (585, 797).

```input
0:- 60:A 62:- 296:LEFT 298:- 300:LEFT 301:UP 302:- 304:UP 305:A 306:- 308:DOWN 309:- 564:RIGHT 566:- 568:RIGHT 570:- 572:RIGHT 574:- 576:RIGHT 578:- 580:RIGHT 581:A 582:- 584:RIGHT 585:- 769:LEFT 770:- 772:LEFT 774:- 776:LEFT 778:- 780:LEFT 781:DOWN 782:- 784:DOWN 786:- 788:DOWN 790:- 792:DOWN 793:A 794:- 796:RIGHT 797:-
```

**Pause** — START at 300, resume at 360 (shot at 330 shows the curtain and PAUSED box):

```input
0:- 40:A 42:- 300:START 302:- 360:START 362:-
```

**Mid-game, chains and sparklers** — the cart's own `demo:` line (`--demo`), an expert
bot. A festival lantern and two sparklers go off together at tick 376 (the poster is
386), three sparklers at 700, and a ×6 chain at 828.

**TIME! and game over by doing nothing** — the candle burns out (TIME! banner from
3724), the tally shows SHORT OF GOAL (3815), A goes to the CLOSED screen (3913), A
again to the title (4113).

```input
0:- 40:A 42:- 3900:A 3902:- 4100:A 4102:-
```

**Game over after a real run** — a steady player (a bot: 1 s per move, longest line)
passes nights 1–3 (7820, 4320, 4280) and falls short on night 4 (3890 of 4200): the
tally is at 15716, the CLOSED screen at 15893 (NEW BEST! with 20310), A at 16100 goes
back to the title (16113), which then reads "BEST 20310  FURTHEST NIGHT 4".

```input
0:- 31:A 33:- 176:DOWN 177:A 178:- 180:DOWN 181:- 297:UP 298:- 300:UP 301:A 302:- 304:DOWN 305:- 501:RIGHT 502:- 504:RIGHT 505:UP 506:- 508:A 509:DOWN 510:- 628:LEFT 630:- 632:LEFT 634:- 636:LEFT 638:- 640:LEFT 641:A 642:- 644:RIGHT 645:- 784:LEFT 785:UP 786:- 788:A 789:RIGHT 790:- 884:LEFT 885:DOWN 886:- 888:A 889:RIGHT 890:- 984:UP 986:- 988:UP 990:- 992:UP 993:A 994:- 996:DOWN 997:- 1116:RIGHT 1118:- 1120:RIGHT 1122:- 1124:RIGHT 1126:- 1128:RIGHT 1130:- 1132:RIGHT 1133:DOWN 1134:- 1136:DOWN 1138:- 1140:DOWN 1141:A 1142:- 1144:DOWN 1145:- 1240:LEFT 1242:- 1244:LEFT 1246:- 1248:LEFT 1249:A 1250:- 1252:RIGHT 1253:- 1369:LEFT 1370:- 1372:LEFT 1373:A 1374:- 1376:RIGHT 1377:- 1536:RIGHT 1537:UP 1538:- 1540:UP 1542:- 1544:UP 1546:- 1548:UP 1549:A 1550:- 1552:DOWN 1553:- 1668:RIGHT 1669:UP 1670:- 1672:A 1673:RIGHT 1674:- 1768:LEFT 1769:DOWN 1770:- 1772:DOWN 1774:- 1776:DOWN 1777:A 1778:- 1780:DOWN 1781:- 1872:LEFT 1874:- 1876:LEFT 1878:- 1880:LEFT 1882:- 1884:LEFT 1885:A 1886:- 1888:RIGHT 1889:- 2004:RIGHT 2005:UP 2006:- 2008:UP 2009:A 2010:- 2012:RIGHT 2013:- 2173:RIGHT 2174:- 2176:DOWN 2178:- 2180:DOWN 2181:A 2182:- 2184:RIGHT 2185:- 2280:LEFT 2282:- 2284:LEFT 2286:- 2288:LEFT 2289:UP 2290:- 2292:UP 2294:- 2296:UP 2298:- 2300:UP 2301:A 2302:- 2304:RIGHT 2305:- 2400:LEFT 2402:- 2404:LEFT 2406:- 2408:LEFT 2410:- 2412:LEFT 2413:DOWN 2414:- 2416:DOWN 2417:A 2418:- 2420:DOWN 2421:- 2528:UP 2529:A 2530:- 2532:DOWN 2533:- 2661:RIGHT 2662:- 2664:RIGHT 2666:- 2668:RIGHT 2670:- 2672:RIGHT 2673:UP 2674:- 2676:UP 2678:- 2680:UP 2682:- 2684:UP 2686:- 2688:UP 2689:A 2690:- 2692:DOWN 2693:- 2785:LEFT 2786:- 2788:DOWN 2790:- 2792:DOWN 2793:A 2794:- 2796:RIGHT 2797:- 2892:RIGHT 2894:- 2896:RIGHT 2897:UP 2898:- 2900:UP 2901:A 2902:- 2904:DOWN 2905:- 3004:LEFT 3006:- 3008:LEFT 3010:- 3012:LEFT 3014:- 3016:LEFT 3017:A 3018:- 3020:RIGHT 3021:- 3116:LEFT 3117:A 3118:- 3120:DOWN 3121:- 3240:A 3241:DOWN 3242:- 3384:RIGHT 3386:- 3388:RIGHT 3390:- 3392:RIGHT 3393:UP 3394:- 3396:UP 3397:A 3398:- 3400:RIGHT 3401:- 3493:LEFT 3494:- 3496:LEFT 3498:- 3500:LEFT 3502:- 3504:LEFT 3505:DOWN 3506:- 3508:A 3509:DOWN 3510:- 3640:LEFT 3642:- 3644:LEFT 3646:- 3648:LEFT 3649:UP 3650:- 3652:A 3653:DOWN 3654:- 4000:A 4002:- 4144:RIGHT 4145:DOWN 4146:- 4148:A 4149:RIGHT 4150:- 4244:A 4245:DOWN 4246:- 4364:LEFT 4366:- 4368:LEFT 4370:- 4372:LEFT 4374:- 4376:LEFT 4377:A 4378:- 4380:DOWN 4381:- 4469:UP 4470:- 4472:A 4473:DOWN 4474:- 4584:UP 4585:A 4586:- 4588:RIGHT 4589:- 4693:RIGHT 4694:- 4696:RIGHT 4697:UP 4698:- 4700:UP 4702:- 4704:UP 4705:A 4706:- 4708:RIGHT 4709:- 4804:DOWN 4806:- 4808:DOWN 4810:- 4812:DOWN 4813:A 4814:- 4816:DOWN 4817:- 4908:UP 4909:A 4910:- 4912:DOWN 4913:- 5021:LEFT 5022:- 5024:LEFT 5026:- 5028:LEFT 5029:UP 5030:- 5032:UP 5034:- 5036:UP 5038:- 5040:UP 5041:A 5042:- 5044:RIGHT 5045:- 5140:LEFT 5142:- 5144:LEFT 5146:- 5148:LEFT 5149:DOWN 5150:- 5152:A 5153:RIGHT 5154:- 5276:RIGHT 5278:- 5280:RIGHT 5281:A 5282:- 5284:RIGHT 5285:- 5400:LEFT 5402:- 5404:LEFT 5406:- 5408:LEFT 5409:UP 5410:- 5412:A 5413:RIGHT 5414:- 5560:RIGHT 5562:- 5564:RIGHT 5566:- 5568:RIGHT 5570:- 5572:RIGHT 5574:- 5576:RIGHT 5577:DOWN 5578:- 5580:DOWN 5581:A 5582:- 5584:DOWN 5585:- 5701:LEFT 5702:- 5704:LEFT 5705:UP 5706:- 5708:UP 5710:- 5712:UP 5714:- 5716:UP 5717:A 5718:- 5720:DOWN 5721:- 5812:RIGHT 5814:- 5816:RIGHT 5817:DOWN 5818:- 5820:DOWN 5821:A 5822:- 5824:DOWN 5825:- 5920:A 5921:DOWN 5922:- 6012:LEFT 6013:UP 6014:- 6016:UP 6018:- 6020:UP 6021:A 6022:- 6024:RIGHT 6025:- 6120:LEFT 6121:DOWN 6122:- 6124:A 6125:RIGHT 6126:- 6220:LEFT 6222:- 6224:LEFT 6225:UP 6226:- 6228:UP 6230:- 6232:UP 6233:A 6234:- 6236:DOWN 6237:- 6332:LEFT 6333:A 6334:- 6336:DOWN 6337:- 6520:UP 6521:A 6522:- 6524:DOWN 6525:- 6613:LEFT 6614:- 6616:UP 6618:- 6620:UP 6621:A 6622:- 6624:DOWN 6625:- 6713:RIGHT 6714:- 6716:RIGHT 6717:A 6718:- 6720:RIGHT 6721:- 6816:LEFT 6818:- 6820:LEFT 6821:A 6822:- 6824:DOWN 6825:- 6916:LEFT 6918:- 6920:LEFT 6922:- 6924:LEFT 6925:UP 6926:- 6928:UP 6930:- 6932:UP 6933:A 6934:- 6936:DOWN 6937:- 7025:RIGHT 7026:- 7028:RIGHT 7029:DOWN 7030:- 7032:DOWN 7034:- 7036:DOWN 7037:A 7038:- 7040:RIGHT 7041:- 7136:RIGHT 7137:UP 7138:- 7140:A 7141:DOWN 7142:- 7232:RIGHT 7233:UP 7234:- 7236:A 7237:DOWN 7238:- 7328:LEFT 7329:DOWN 7330:- 7332:A 7333:RIGHT 7334:- 7428:LEFT 7429:A 7430:- 7432:DOWN 7433:- 7524:UP 7526:- 7528:UP 7529:A 7530:- 7532:DOWN 7533:- 7629:A 7630:- 7632:DOWN 7633:- 7960:A 7962:- 8104:LEFT 8105:DOWN 8106:- 8108:A 8109:RIGHT 8110:- 8228:UP 8229:A 8230:- 8232:DOWN 8233:- 8324:RIGHT 8326:- 8328:RIGHT 8330:- 8332:RIGHT 8334:- 8336:RIGHT 8337:DOWN 8338:- 8340:A 8341:DOWN 8342:- 8436:LEFT 8438:- 8440:LEFT 8442:- 8444:LEFT 8445:UP 8446:- 8448:UP 8449:A 8450:- 8452:RIGHT 8453:- 8576:DOWN 8577:A 8578:- 8580:RIGHT 8581:- 8676:UP 8677:A 8678:- 8680:RIGHT 8681:- 8776:LEFT 8777:A 8778:- 8780:RIGHT 8781:- 8876:UP 8877:A 8878:- 8880:DOWN 8881:- 8976:LEFT 8978:- 8980:LEFT 8982:- 8984:LEFT 8986:- 8988:LEFT 8990:- 8992:LEFT 8994:- 8996:LEFT 8997:UP 8998:- 9000:UP 9001:A 9002:- 9004:DOWN 9005:- 9120:RIGHT 9121:A 9122:- 9124:DOWN 9125:- 9232:LEFT 9234:- 9236:LEFT 9237:UP 9238:- 9240:UP 9241:A 9242:- 9244:DOWN 9245:- 9332:RIGHT 9334:- 9336:RIGHT 9338:- 9340:RIGHT 9341:UP 9342:- 9344:A 9345:DOWN 9346:- 9480:DOWN 9482:- 9484:DOWN 9486:- 9488:DOWN 9489:A 9490:- 9492:RIGHT 9493:- 9588:UP 9590:- 9592:UP 9594:- 9596:UP 9598:- 9600:UP 9602:- 9604:UP 9605:A 9606:- 9608:RIGHT 9609:- 9704:LEFT 9706:- 9708:LEFT 9710:- 9712:LEFT 9714:- 9716:LEFT 9718:- 9720:LEFT 9721:DOWN 9722:- 9724:DOWN 9726:- 9728:DOWN 9730:- 9732:DOWN 9733:A 9734:- 9736:RIGHT 9737:- 9829:RIGHT 9830:- 9832:A 9833:RIGHT 9834:- 9924:RIGHT 9926:- 9928:RIGHT 9930:- 9932:RIGHT 9933:UP 9934:- 9936:A 9937:DOWN 9938:- 10048:LEFT 10050:- 10052:LEFT 10054:- 10056:LEFT 10058:- 10060:LEFT 10062:- 10064:LEFT 10066:- 10068:LEFT 10069:UP 10070:- 10072:UP 10073:A 10074:- 10076:RIGHT 10077:- 10172:LEFT 10173:UP 10174:- 10176:A 10177:RIGHT 10178:- 10272:DOWN 10274:- 10276:DOWN 10278:- 10280:DOWN 10281:A 10282:- 10284:RIGHT 10285:- 10416:RIGHT 10418:- 10420:RIGHT 10422:- 10424:RIGHT 10425:UP 10426:- 10428:A 10429:RIGHT 10430:- 10521:LEFT 10522:- 10524:LEFT 10526:- 10528:LEFT 10530:- 10532:LEFT 10534:- 10536:LEFT 10538:- 10540:LEFT 10541:DOWN 10542:- 10544:A 10545:DOWN 10546:- 10640:RIGHT 10642:- 10644:RIGHT 10645:A 10646:- 10648:RIGHT 10649:- 10744:LEFT 10746:- 10748:LEFT 10750:- 10752:LEFT 10753:UP 10754:- 10756:UP 10757:A 10758:- 10760:RIGHT 10761:- 10853:RIGHT 10854:- 10856:RIGHT 10858:- 10860:RIGHT 10861:UP 10862:- 10864:UP 10865:A 10866:- 10868:DOWN 10869:- 10957:LEFT 10958:- 10960:DOWN 10961:A 10962:- 10964:RIGHT 10965:- 11084:LEFT 11086:- 11088:LEFT 11089:UP 11090:- 11092:UP 11094:- 11096:UP 11097:A 11098:- 11100:DOWN 11101:- 11260:A 11261:RIGHT 11262:- 11377:DOWN 11378:- 11380:DOWN 11382:- 11384:DOWN 11385:A 11386:- 11388:DOWN 11389:- 11532:LEFT 11534:- 11536:LEFT 11537:UP 11538:- 11540:UP 11541:A 11542:- 11544:DOWN 11545:- 11920:A 11922:- 12064:LEFT 12065:DOWN 12066:- 12068:DOWN 12069:A 12070:- 12072:DOWN 12073:- 12160:RIGHT 12162:- 12164:RIGHT 12166:- 12168:RIGHT 12169:UP 12170:- 12172:A 12173:DOWN 12174:- 12285:LEFT 12286:- 12288:LEFT 12289:UP 12290:- 12292:UP 12293:A 12294:- 12296:DOWN 12297:- 12385:LEFT 12386:- 12388:LEFT 12389:A 12390:- 12392:RIGHT 12393:- 12481:A 12482:- 12484:DOWN 12485:- 12572:RIGHT 12573:UP 12574:- 12576:A 12577:DOWN 12578:- 12688:LEFT 12690:- 12692:LEFT 12694:- 12696:LEFT 12697:UP 12698:- 12700:A 12701:RIGHT 12702:- 12812:RIGHT 12814:- 12816:RIGHT 12818:- 12820:RIGHT 12822:- 12824:RIGHT 12825:UP 12826:- 12828:UP 12829:A 12830:- 12832:DOWN 12833:- 12924:LEFT 12925:UP 12926:- 12928:A 12929:DOWN 12930:- 13064:UP 13065:A 13066:- 13068:DOWN 13069:- 13184:RIGHT 13185:A 13186:- 13188:DOWN 13189:- 13300:LEFT 13302:- 13304:LEFT 13306:- 13308:LEFT 13309:UP 13310:- 13312:UP 13314:- 13316:UP 13317:A 13318:- 13320:RIGHT 13321:- 13416:LEFT 13418:- 13420:LEFT 13421:DOWN 13422:- 13424:DOWN 13426:- 13428:DOWN 13429:A 13430:- 13432:RIGHT 13433:- 13528:RIGHT 13529:UP 13530:- 13532:UP 13533:A 13534:- 13536:DOWN 13537:- 13645:RIGHT 13646:- 13648:RIGHT 13649:DOWN 13650:- 13652:A 13653:RIGHT 13654:- 13784:LEFT 13786:- 13788:LEFT 13790:- 13792:LEFT 13794:- 13796:LEFT 13798:- 13800:LEFT 13801:UP 13802:- 13804:UP 13806:- 13808:UP 13810:- 13812:UP 13814:- 13816:UP 13817:A 13818:- 13820:DOWN 13821:- 13937:RIGHT 13938:- 13940:DOWN 13942:- 13944:DOWN 13946:- 13948:DOWN 13950:- 13952:DOWN 13953:A 13954:- 13956:DOWN 13957:- 14044:LEFT 14045:UP 14046:- 14048:UP 14050:- 14052:UP 14054:- 14056:UP 14057:A 14058:- 14060:RIGHT 14061:- 14180:RIGHT 14182:- 14184:RIGHT 14185:DOWN 14186:- 14188:DOWN 14190:- 14192:DOWN 14194:- 14196:DOWN 14197:A 14198:- 14200:RIGHT 14201:- 14296:LEFT 14298:- 14300:LEFT 14302:- 14304:LEFT 14306:- 14308:LEFT 14310:- 14312:LEFT 14313:UP 14314:- 14316:A 14317:RIGHT 14318:- 14412:LEFT 14413:UP 14414:- 14416:A 14417:DOWN 14418:- 14512:RIGHT 14514:- 14516:RIGHT 14518:- 14520:RIGHT 14521:A 14522:- 14524:RIGHT 14525:- 14620:UP 14621:A 14622:- 14624:DOWN 14625:- 14800:LEFT 14802:- 14804:LEFT 14805:UP 14806:- 14808:UP 14809:A 14810:- 14812:RIGHT 14813:- 14908:RIGHT 14909:DOWN 14910:- 14912:A 14913:DOWN 14914:- 15025:LEFT 15026:- 15028:LEFT 15029:UP 15030:- 15032:A 15033:DOWN 15034:- 15141:LEFT 15142:- 15144:A 15145:DOWN 15146:- 15240:RIGHT 15242:- 15244:RIGHT 15246:- 15248:RIGHT 15250:- 15252:RIGHT 15253:UP 15254:- 15256:A 15257:DOWN 15258:- 15352:RIGHT 15354:- 15356:RIGHT 15357:UP 15358:- 15360:UP 15362:- 15364:UP 15365:A 15366:- 15368:DOWN 15369:- 15460:LEFT 15462:- 15464:LEFT 15465:A 15466:- 15468:RIGHT 15469:- 15585:LEFT 15586:- 15588:UP 15589:A 15590:- 15592:DOWN 15593:- 15880:A 15882:- 15900:- 16100:A 16102:-
```

**Win** — an expert player (a bot: ½ s per move, builds and uses specials) sells
through all five nights (10320, 8520, 8420, 10530, 9200; total 46990). Night 4's tally
fades out at 16241–16253 still saying "NIGHT 4 OVER … GOAL REACHED!"; night 5's tally is
at 20081 ("ALL NIGHTS SOLD!"), the DAWN screen at 20253, A at 20460 goes back to the
title ("BEST 46990  SAW THE DAWN!").

```input
0:- 52:A 54:- 168:RIGHT 169:DOWN 170:- 172:DOWN 174:- 176:DOWN 177:A 178:- 180:RIGHT 181:- 289:LEFT 290:- 292:LEFT 294:- 296:LEFT 298:- 300:LEFT 301:UP 302:- 304:A 305:RIGHT 306:- 364:RIGHT 366:- 368:RIGHT 370:- 372:RIGHT 373:A 374:- 376:RIGHT 377:- 436:LEFT 438:- 440:LEFT 442:- 444:LEFT 446:- 448:LEFT 449:A 450:- 452:DOWN 453:- 512:RIGHT 513:UP 514:- 516:A 517:DOWN 518:- 604:UP 606:- 608:UP 610:- 612:UP 613:A 614:- 616:RIGHT 617:- 724:LEFT 726:- 728:LEFT 729:UP 730:- 732:UP 733:A 734:- 736:DOWN 737:- 796:DOWN 798:- 800:DOWN 802:- 804:DOWN 805:A 806:- 808:DOWN 809:- 889:RIGHT 890:- 892:RIGHT 894:- 896:RIGHT 897:UP 898:- 900:UP 902:- 904:UP 906:- 908:UP 909:A 910:- 912:RIGHT 913:- 1001:LEFT 1002:- 1004:DOWN 1005:A 1006:- 1008:DOWN 1009:- 1112:RIGHT 1113:UP 1114:- 1116:UP 1117:A 1118:- 1120:RIGHT 1121:- 1233:LEFT 1234:- 1236:LEFT 1238:- 1240:LEFT 1242:- 1244:LEFT 1246:- 1248:LEFT 1250:- 1252:LEFT 1253:DOWN 1254:- 1256:DOWN 1258:- 1260:DOWN 1261:A 1262:- 1264:RIGHT 1265:- 1432:LEFT 1433:UP 1434:- 1436:A 1437:DOWN 1438:- 1552:A 1553:DOWN 1554:- 1632:UP 1633:A 1634:- 1636:DOWN 1637:- 1740:RIGHT 1741:UP 1742:- 1744:UP 1746:- 1748:UP 1749:A 1750:- 1752:DOWN 1753:- 1812:RIGHT 1814:- 1816:RIGHT 1817:UP 1818:- 1820:A 1821:DOWN 1822:- 1880:LEFT 1881:A 1882:- 1884:DOWN 1885:- 1972:UP 1974:- 1976:UP 1978:- 1980:UP 1982:- 1984:UP 1985:A 1986:- 1988:DOWN 1989:- 2048:LEFT 2050:- 2052:LEFT 2053:DOWN 2054:- 2056:A 2057:DOWN 2058:- 2121:UP 2122:- 2124:A 2125:DOWN 2126:- 2253:LEFT 2254:- 2256:DOWN 2258:- 2260:DOWN 2261:A 2262:- 2264:RIGHT 2265:- 2328:RIGHT 2330:- 2332:RIGHT 2334:- 2336:RIGHT 2338:- 2340:RIGHT 2341:UP 2342:- 2344:UP 2346:- 2348:UP 2349:A 2350:- 2352:DOWN 2353:- 2412:DOWN 2413:A 2414:- 2416:DOWN 2417:- 2592:LEFT 2594:- 2596:LEFT 2597:UP 2598:- 2600:UP 2602:- 2604:UP 2606:- 2608:UP 2609:A 2610:- 2612:RIGHT 2613:- 2716:A 2717:DOWN 2718:- 2856:RIGHT 2857:A 2858:- 2860:DOWN 2861:- 2925:LEFT 2926:- 2928:UP 2930:- 2932:UP 2934:- 2936:UP 2937:A 2938:- 2940:DOWN 2941:- 3124:RIGHT 3126:- 3128:RIGHT 3129:DOWN 3130:- 3132:A 3133:RIGHT 3134:- 3200:LEFT 3202:- 3204:LEFT 3206:- 3208:LEFT 3209:UP 3210:- 3212:A 3213:DOWN 3214:- 3273:RIGHT 3274:- 3276:RIGHT 3277:UP 3278:- 3280:A 3281:DOWN 3282:- 3384:LEFT 3386:- 3388:LEFT 3390:- 3392:LEFT 3394:- 3396:LEFT 3398:- 3400:LEFT 3402:- 3404:LEFT 3405:UP 3406:- 3408:A 3409:RIGHT 3410:- 3532:RIGHT 3534:- 3536:RIGHT 3538:- 3540:RIGHT 3542:- 3544:RIGHT 3545:DOWN 3546:- 3548:DOWN 3549:A 3550:- 3552:DOWN 3553:- 3684:LEFT 3686:- 3688:LEFT 3690:- 3692:LEFT 3693:A 3694:- 3696:DOWN 3697:- 3756:LEFT 3758:- 3760:LEFT 3761:UP 3762:- 3764:A 3765:DOWN 3766:- 4080:A 4082:- 4196:LEFT 4198:- 4200:LEFT 4201:DOWN 4202:- 4204:A 4205:DOWN 4206:- 4264:LEFT 4265:UP 4266:- 4268:A 4269:DOWN 4270:- 4348:RIGHT 4350:- 4352:RIGHT 4353:UP 4354:- 4356:UP 4358:- 4360:UP 4361:A 4362:- 4364:RIGHT 4365:- 4476:DOWN 4477:A 4478:- 4480:DOWN 4481:- 4616:LEFT 4617:UP 4618:- 4620:UP 4621:A 4622:- 4624:RIGHT 4625:- 4732:DOWN 4734:- 4736:DOWN 4738:- 4740:DOWN 4741:A 4742:- 4744:DOWN 4745:- 4825:RIGHT 4826:- 4828:UP 4830:- 4832:UP 4834:- 4836:UP 4837:A 4838:- 4840:RIGHT 4841:- 4929:LEFT 4930:- 4932:DOWN 4933:A 4934:- 4936:DOWN 4937:- 5016:LEFT 5017:UP 5018:- 5020:UP 5021:A 5022:- 5024:DOWN 5025:- 5104:RIGHT 5106:- 5108:RIGHT 5109:A 5110:- 5112:RIGHT 5113:- 5288:LEFT 5290:- 5292:LEFT 5294:- 5296:LEFT 5298:- 5300:LEFT 5301:UP 5302:- 5304:UP 5305:A 5306:- 5308:RIGHT 5309:- 5388:LEFT 5389:A 5390:- 5392:RIGHT 5393:- 5456:RIGHT 5458:- 5460:RIGHT 5462:- 5464:RIGHT 5465:DOWN 5466:- 5468:A 5469:RIGHT 5470:- 5560:LEFT 5561:DOWN 5562:- 5564:DOWN 5565:A 5566:- 5568:DOWN 5569:- 5656:RIGHT 5657:UP 5658:- 5660:UP 5662:- 5664:UP 5665:A 5666:- 5668:DOWN 5669:- 5752:LEFT 5753:UP 5754:- 5756:A 5757:DOWN 5758:- 5817:LEFT 5818:- 5820:LEFT 5822:- 5824:LEFT 5825:UP 5826:- 5828:UP 5829:A 5830:- 5832:DOWN 5833:- 5892:A 5893:DOWN 5894:- 5957:LEFT 5958:- 5960:LEFT 5962:- 5964:LEFT 5965:A 5966:- 5968:RIGHT 5969:- 6073:RIGHT 6074:- 6076:RIGHT 6077:A 6078:- 6080:RIGHT 6081:- 6192:LEFT 6194:- 6196:LEFT 6198:- 6200:LEFT 6201:A 6202:- 6204:RIGHT 6205:- 6268:RIGHT 6270:- 6272:RIGHT 6273:A 6274:- 6276:RIGHT 6277:- 6340:LEFT 6341:A 6342:- 6344:DOWN 6345:- 6404:LEFT 6405:A 6406:- 6408:RIGHT 6409:- 6509:UP 6510:- 6512:A 6513:DOWN 6514:- 6648:UP 6650:- 6652:UP 6654:- 6656:UP 6657:A 6658:- 6660:RIGHT 6661:- 6724:LEFT 6725:DOWN 6726:- 6728:DOWN 6729:A 6730:- 6732:DOWN 6733:- 6812:LEFT 6814:- 6816:LEFT 6818:- 6820:LEFT 6821:DOWN 6822:- 6824:A 6825:RIGHT 6826:- 6909:LEFT 6910:- 6912:UP 6914:- 6916:UP 6918:- 6920:UP 6922:- 6924:UP 6926:- 6928:UP 6930:- 6932:UP 6933:A 6934:- 6936:DOWN 6937:- 6996:RIGHT 6997:A 6998:- 7000:RIGHT 7001:- 7085:LEFT 7086:- 7088:LEFT 7089:DOWN 7090:- 7092:A 7093:RIGHT 7094:- 7157:RIGHT 7158:- 7160:RIGHT 7162:- 7164:RIGHT 7166:- 7168:RIGHT 7169:DOWN 7170:- 7172:DOWN 7173:A 7174:- 7176:RIGHT 7177:- 7264:LEFT 7266:- 7268:LEFT 7269:DOWN 7270:- 7272:A 7273:DOWN 7274:- 7333:RIGHT 7334:- 7336:RIGHT 7337:UP 7338:- 7340:A 7341:DOWN 7342:- 7408:LEFT 7410:- 7412:LEFT 7414:- 7416:LEFT 7417:UP 7418:- 7420:A 7421:RIGHT 7422:- 7508:LEFT 7510:- 7512:LEFT 7514:- 7516:LEFT 7517:A 7518:- 7520:RIGHT 7521:- 7672:LEFT 7673:A 7674:- 7676:DOWN 7677:- 7756:UP 7757:A 7758:- 7760:DOWN 7761:- 8080:A 8082:- 8196:LEFT 8197:DOWN 8198:- 8200:A 8201:DOWN 8202:- 8260:RIGHT 8262:- 8264:RIGHT 8265:A 8266:- 8268:DOWN 8269:- 8328:RIGHT 8330:- 8332:RIGHT 8333:A 8334:- 8336:RIGHT 8337:- 8401:LEFT 8402:- 8404:LEFT 8406:- 8408:LEFT 8410:- 8412:LEFT 8414:- 8416:LEFT 8417:UP 8418:- 8420:A 8421:RIGHT 8422:- 8500:LEFT 8501:UP 8502:- 8504:UP 8505:A 8506:- 8508:DOWN 8509:- 8628:UP 8629:A 8630:- 8632:RIGHT 8633:- 8760:DOWN 8761:A 8762:- 8764:RIGHT 8765:- 8828:LEFT 8830:- 8832:LEFT 8833:A 8834:- 8836:RIGHT 8837:- 8952:LEFT 8954:- 8956:LEFT 8957:DOWN 8958:- 8960:A 8961:DOWN 8962:- 9020:UP 9022:- 9024:UP 9025:A 9026:- 9028:DOWN 9029:- 9108:RIGHT 9109:UP 9110:- 9112:UP 9114:- 9116:UP 9118:- 9120:UP 9122:- 9124:UP 9125:A 9126:- 9128:DOWN 9129:- 9208:DOWN 9209:A 9210:- 9212:DOWN 9213:- 9272:UP 9273:A 9274:- 9276:RIGHT 9277:- 9356:RIGHT 9358:- 9360:RIGHT 9362:- 9364:RIGHT 9365:DOWN 9366:- 9368:DOWN 9369:A 9370:- 9372:DOWN 9373:- 9437:LEFT 9438:- 9440:LEFT 9442:- 9444:LEFT 9446:- 9448:LEFT 9450:- 9452:LEFT 9454:- 9456:LEFT 9457:UP 9458:- 9460:UP 9461:A 9462:- 9464:DOWN 9465:- 9548:UP 9549:A 9550:- 9552:DOWN 9553:- 9613:A 9614:- 9616:RIGHT 9617:- 9676:RIGHT 9677:A 9678:- 9680:DOWN 9681:- 9740:LEFT 9741:UP 9742:- 9744:A 9745:RIGHT 9746:- 9809:DOWN 9810:- 9812:DOWN 9813:A 9814:- 9816:RIGHT 9817:- 9896:LEFT 9897:UP 9898:- 9900:UP 9902:- 9904:UP 9906:- 9908:UP 9909:A 9910:- 9912:RIGHT 9913:- 9976:LEFT 9977:UP 9978:- 9980:A 9981:DOWN 9982:- 10065:DOWN 10066:- 10068:DOWN 10069:A 10070:- 10072:RIGHT 10073:- 10177:RIGHT 10178:- 10180:UP 10182:- 10184:UP 10186:- 10188:UP 10189:A 10190:- 10192:RIGHT 10193:- 10325:LEFT 10326:- 10328:LEFT 10330:- 10332:LEFT 10334:- 10336:LEFT 10337:DOWN 10338:- 10340:A 10341:DOWN 10342:- 10420:RIGHT 10422:- 10424:RIGHT 10426:- 10428:RIGHT 10430:- 10432:RIGHT 10433:UP 10434:- 10436:A 10437:RIGHT 10438:- 10504:RIGHT 10505:DOWN 10506:- 10508:DOWN 10509:A 10510:- 10512:DOWN 10513:- 10572:LEFT 10574:- 10576:LEFT 10578:- 10580:LEFT 10581:UP 10582:- 10584:A 10585:DOWN 10586:- 10744:RIGHT 10745:UP 10746:- 10748:UP 10750:- 10752:UP 10753:A 10754:- 10756:RIGHT 10757:- 10896:UP 10897:A 10898:- 10900:DOWN 10901:- 10960:A 10961:RIGHT 10962:- 11068:LEFT 11070:- 11072:LEFT 11074:- 11076:LEFT 11077:DOWN 11078:- 11080:A 11081:RIGHT 11082:- 11145:LEFT 11146:- 11148:LEFT 11150:- 11152:LEFT 11153:A 11154:- 11156:DOWN 11157:- 11216:DOWN 11217:A 11218:- 11220:DOWN 11221:- 11328:LEFT 11329:UP 11330:- 11332:A 11333:DOWN 11334:- 11392:RIGHT 11394:- 11396:RIGHT 11398:- 11400:RIGHT 11402:- 11404:RIGHT 11405:UP 11406:- 11408:UP 11409:A 11410:- 11412:RIGHT 11413:- 11477:LEFT 11478:- 11480:A 11481:RIGHT 11482:- 11548:LEFT 11549:UP 11550:- 11552:A 11553:DOWN 11554:- 11644:LEFT 11645:DOWN 11646:- 11648:A 11649:DOWN 11650:- 11713:RIGHT 11714:- 11716:UP 11718:- 11720:UP 11721:A 11722:- 11724:DOWN 11725:- 11784:RIGHT 11785:A 11786:- 11788:DOWN 11789:- 12160:A 12162:- 12276:RIGHT 12278:- 12280:RIGHT 12281:A 12282:- 12284:DOWN 12285:- 12344:LEFT 12346:- 12348:LEFT 12350:- 12352:LEFT 12354:- 12356:LEFT 12357:DOWN 12358:- 12360:A 12361:DOWN 12362:- 12425:LEFT 12426:- 12428:UP 12430:- 12432:UP 12434:- 12436:UP 12437:A 12438:- 12440:RIGHT 12441:- 12588:RIGHT 12590:- 12592:RIGHT 12594:- 12596:RIGHT 12598:- 12600:RIGHT 12602:- 12604:RIGHT 12606:- 12608:RIGHT 12609:DOWN 12610:- 12612:DOWN 12613:A 12614:- 12616:DOWN 12617:- 12725:LEFT 12726:- 12728:LEFT 12729:UP 12730:- 12732:UP 12734:- 12736:UP 12738:- 12740:UP 12742:- 12744:UP 12745:A 12746:- 12748:DOWN 12749:- 12836:UP 12837:A 12838:- 12840:DOWN 12841:- 12972:LEFT 12974:- 12976:LEFT 12977:DOWN 12978:- 12980:A 12981:DOWN 12982:- 13045:RIGHT 13046:- 13048:A 13049:RIGHT 13050:- 13116:LEFT 13117:UP 13118:- 13120:UP 13122:- 13124:UP 13126:- 13128:UP 13129:A 13130:- 13132:RIGHT 13133:- 13212:LEFT 13214:- 13216:LEFT 13217:A 13218:- 13220:DOWN 13221:- 13304:LEFT 13305:DOWN 13306:- 13308:DOWN 13310:- 13312:DOWN 13313:A 13314:- 13316:DOWN 13317:- 13464:LEFT 13466:- 13468:LEFT 13469:UP 13470:- 13472:UP 13473:A 13474:- 13476:RIGHT 13477:- 13540:RIGHT 13542:- 13544:RIGHT 13546:- 13548:RIGHT 13550:- 13552:RIGHT 13554:- 13556:RIGHT 13557:DOWN 13558:- 13560:A 13561:DOWN 13562:- 13664:LEFT 13666:- 13668:LEFT 13670:- 13672:LEFT 13673:UP 13674:- 13676:UP 13678:- 13680:UP 13682:- 13684:UP 13685:A 13686:- 13688:RIGHT 13689:- 13752:DOWN 13754:- 13756:DOWN 13758:- 13760:DOWN 13762:- 13764:DOWN 13765:A 13766:- 13768:DOWN 13769:- 13869:LEFT 13870:- 13872:UP 13874:- 13876:UP 13878:- 13880:UP 13882:- 13884:UP 13886:- 13888:UP 13890:- 13892:UP 13893:A 13894:- 13896:DOWN 13897:- 13984:LEFT 13985:A 13986:- 13988:RIGHT 13989:- 14104:LEFT 14106:- 14108:LEFT 14110:- 14112:LEFT 14113:DOWN 14114:- 14116:DOWN 14117:A 14118:- 14120:DOWN 14121:- 14292:RIGHT 14294:- 14296:RIGHT 14297:UP 14298:- 14300:UP 14302:- 14304:UP 14305:A 14306:- 14308:DOWN 14309:- 14368:DOWN 14370:- 14372:DOWN 14374:- 14376:DOWN 14377:A 14378:- 14380:DOWN 14381:- 14465:UP 14466:- 14468:UP 14470:- 14472:UP 14474:- 14476:UP 14478:- 14480:UP 14481:A 14482:- 14484:RIGHT 14485:- 14548:LEFT 14550:- 14552:LEFT 14553:DOWN 14554:- 14556:DOWN 14557:A 14558:- 14560:DOWN 14561:- 14620:UP 14621:A 14622:- 14624:DOWN 14625:- 14708:LEFT 14709:DOWN 14710:- 14712:A 14713:RIGHT 14714:- 14861:RIGHT 14862:- 14864:RIGHT 14866:- 14868:RIGHT 14870:- 14872:RIGHT 14873:UP 14874:- 14876:UP 14878:- 14880:UP 14882:- 14884:UP 14886:- 14888:UP 14889:A 14890:- 14892:RIGHT 14893:- 14993:LEFT 14994:- 14996:DOWN 14998:- 15000:DOWN 15002:- 15004:DOWN 15006:- 15008:DOWN 15010:- 15012:DOWN 15013:A 15014:- 15016:RIGHT 15017:- 15104:LEFT 15106:- 15108:LEFT 15109:A 15110:- 15112:DOWN 15113:- 15197:RIGHT 15198:- 15200:RIGHT 15201:UP 15202:- 15204:UP 15206:- 15208:UP 15209:A 15210:- 15212:DOWN 15213:- 15300:LEFT 15302:- 15304:LEFT 15306:- 15308:LEFT 15309:A 15310:- 15312:DOWN 15313:- 15372:LEFT 15373:A 15374:- 15376:RIGHT 15377:- 15436:LEFT 15437:A 15438:- 15440:RIGHT 15441:- 15524:LEFT 15526:- 15528:LEFT 15529:UP 15530:- 15532:A 15533:RIGHT 15534:- 15597:LEFT 15598:- 15600:UP 15601:A 15602:- 15604:DOWN 15605:- 15716:A 15717:DOWN 15718:- 15776:RIGHT 15777:A 15778:- 15780:RIGHT 15781:- 15885:A 15886:- 15888:DOWN 15889:- 16240:A 16242:- 16356:LEFT 16357:A 16358:- 16360:DOWN 16361:- 16440:UP 16441:A 16442:- 16444:RIGHT 16445:- 16548:DOWN 16549:A 16550:- 16552:RIGHT 16553:- 16664:UP 16666:- 16668:UP 16670:- 16672:UP 16673:A 16674:- 16676:DOWN 16677:- 16760:LEFT 16762:- 16764:LEFT 16765:UP 16766:- 16768:A 16769:RIGHT 16770:- 16921:DOWN 16922:- 16924:DOWN 16926:- 16928:DOWN 16929:A 16930:- 16932:RIGHT 16933:- 17008:LEFT 17009:UP 17010:- 17012:A 17013:DOWN 17014:- 17096:RIGHT 17098:- 17100:RIGHT 17101:UP 17102:- 17104:UP 17106:- 17108:UP 17109:A 17110:- 17112:DOWN 17113:- 17176:LEFT 17177:DOWN 17178:- 17180:A 17181:RIGHT 17182:- 17336:LEFT 17337:A 17338:- 17340:RIGHT 17341:- 17476:LEFT 17477:DOWN 17478:- 17480:A 17481:DOWN 17482:- 17605:LEFT 17606:- 17608:LEFT 17610:- 17612:LEFT 17614:- 17616:LEFT 17617:UP 17618:- 17620:UP 17621:A 17622:- 17624:DOWN 17625:- 17728:RIGHT 17730:- 17732:RIGHT 17734:- 17736:RIGHT 17738:- 17740:RIGHT 17742:- 17744:RIGHT 17746:- 17748:RIGHT 17749:UP 17750:- 17752:UP 17754:- 17756:UP 17757:A 17758:- 17760:DOWN 17761:- 17876:DOWN 17878:- 17880:DOWN 17882:- 17884:DOWN 17885:A 17886:- 17888:DOWN 17889:- 17948:RIGHT 17949:UP 17950:- 17952:A 17953:DOWN 17954:- 18020:LEFT 18021:A 18022:- 18024:RIGHT 18025:- 18084:LEFT 18086:- 18088:LEFT 18090:- 18092:LEFT 18093:A 18094:- 18096:RIGHT 18097:- 18176:LEFT 18178:- 18180:LEFT 18181:UP 18182:- 18184:A 18185:DOWN 18186:- 18249:UP 18250:- 18252:UP 18253:A 18254:- 18256:DOWN 18257:- 18316:UP 18317:A 18318:- 18320:RIGHT 18321:- 18428:LEFT 18429:UP 18430:- 18432:UP 18433:A 18434:- 18436:DOWN 18437:- 18524:LEFT 18526:- 18528:LEFT 18529:DOWN 18530:- 18532:DOWN 18533:A 18534:- 18536:RIGHT 18537:- 18600:RIGHT 18602:- 18604:RIGHT 18605:UP 18606:- 18608:UP 18610:- 18612:UP 18614:- 18616:UP 18618:- 18620:UP 18621:A 18622:- 18624:DOWN 18625:- 18684:RIGHT 18686:- 18688:RIGHT 18690:- 18692:RIGHT 18693:DOWN 18694:- 18696:DOWN 18698:- 18700:DOWN 18702:- 18704:DOWN 18705:A 18706:- 18708:DOWN 18709:- 18772:LEFT 18774:- 18776:LEFT 18777:UP 18778:- 18780:UP 18782:- 18784:UP 18786:- 18788:UP 18790:- 18792:UP 18793:A 18794:- 18796:RIGHT 18797:- 18861:LEFT 18862:- 18864:LEFT 18866:- 18868:LEFT 18870:- 18872:LEFT 18874:- 18876:LEFT 18877:DOWN 18878:- 18880:DOWN 18881:A 18882:- 18884:DOWN 18885:- 18964:RIGHT 18965:UP 18966:- 18968:A 18969:DOWN 18970:- 19069:RIGHT 19070:- 19072:A 19073:DOWN 19074:- 19132:A 19133:DOWN 19134:- 19212:LEFT 19213:UP 19214:- 19216:UP 19218:- 19220:UP 19222:- 19224:UP 19226:- 19228:UP 19230:- 19232:UP 19233:A 19234:- 19236:DOWN 19237:- 19296:LEFT 19297:DOWN 19298:- 19300:DOWN 19301:A 19302:- 19304:DOWN 19305:- 19389:RIGHT 19390:- 19392:UP 19394:- 19396:UP 19397:A 19398:- 19400:RIGHT 19401:- 19528:LEFT 19529:A 19530:- 19532:RIGHT 19533:- 19596:LEFT 19597:DOWN 19598:- 19600:DOWN 19601:A 19602:- 19604:DOWN 19605:- 19668:UP 19670:- 19672:UP 19674:- 19676:UP 19677:A 19678:- 19680:DOWN 19681:- 19809:RIGHT 19810:- 19812:A 19813:RIGHT 19814:- 19877:LEFT 19878:- 19880:A 19881:DOWN 19882:- 19945:LEFT 19946:- 19948:LEFT 19950:- 19952:LEFT 19953:A 19954:- 19956:RIGHT 19957:- 20240:A 20242:- 20260:- 20460:A 20462:-
```

**Playtest bugs, after the fix** (`notes/playtest/night-market.md`):

- B1, tally night during the fade: the Win script above, `--text 16246,20246`
  shows NIGHT 4 / GOAL REACHED! and NIGHT 5 / ALL NIGHTS SOLD!.
- B2, A during a cascade: `0:- 60:A 62:- 200:LEFT 202:- 206:LEFT 208:- 212:UP 214:- 218:UP 220:- 224:A 226:- 230:DOWN 232:- 260:RIGHT 262:- 280:A 282:- 284:DOWN 286:-`
  with `--strip 278:340:4`: the A at 280 lifts at once (gold cursor), the DOWN at 284
  waits as a white arrow, the push happens at 336 when the board rests (here it makes
  no line any more, so it slides back and the cursor returns to the lifted lantern).
- B3, the same script, `--shot 318`: the CHAIN ×4 sign hangs over the awning and the
  cursor is drawn above everything on the board.
- B4, failed swap: `0:- 60:A 62:- 200:A 202:- 206:RIGHT 208:-`, `--strip 204:240:3`: the
  orange lantern slides back and the cursor ends on it (column 3).

How these were made: the long scripts were recorded with `recordScript`
(`src/host/bot.js`) by bots that read `kind[]` and `spec[]` and wait a set time after
each settle (see Balance). The scripts stay valid only while the update logic and the
use of `rnd()` stay the same.

## Randomness

The board uses `rnd()` (seeded by `srand(frame())` on the title): new boards, refills,
reshuffles and the hint search. Particles, sky lanterns and screen shake use their own
little generator (`fx_rnd`), so changing an effect never changes a game and the scripts
keep replaying the same games.

## Budget

`lantern profile` over the 20,650-tick Win script: 6.6 % of the budget on average, peak
32.9 %, no lag. `lantern verify` on the demo: peak 44.9 % (a festival and sparkler blast).
No faults in 40,000 ticks of random buttons (START included) or the playtester's
20,000-tick mash script. Drawing is about 80 % of the cost (54 lantern sprites a frame).

## Changes after playtest

Fixed (most severe first; each reproduced with its script before and after):

1. **B2** A pressed during a cascade was dropped and the direction then moved the
   cursor. A now lifts at once in any phase; a push made while the board moves waits
   (shown as a white arrow) and happens as soon as the board rests. B cancels it.
2. **B1** the fading tally showed the next night ("NIGHT 5 OVER … ALL NIGHTS SOLD!"
   after night 4, "NIGHT 6" at the end). The night number now goes up when the next
   night begins; the win saves night 6 explicitly.
3. **B3** the CHAIN banner covered the board and the cursor. It is now a small wooden
   sign over the awning, dropping in once per cascade and only changing its number for
   later links; the cursor is drawn after the pops, so nothing on the board covers it.
4. **B4** after a failed swap the cursor stayed on the neighbour; it now rides back with
   the lantern.

Improvements, in the playtester's order:

1. **Rebalance**: goals 2000 / 3000 / 3600 / 4200 / 4800 (were 1500 / 2500 / 2800 /
   3500 / 4200) and six colours from night 2 (was night 3), so the goals climb every
   night instead of falling off a cliff at night 3; see Balance. Each night opens with a
   card that states the goal (and "NEW LANTERN" on night 2, "THE LAST NIGHT!" on 5).
2. (B2, above.)
3. (B3, above.)
4. (B1, above.)
5. **Purple box lantern**: lavender body (colour 3) with wine panes and a light left
   edge, instead of dusk on plum; it now reads by colour as well as by shape and no
   longer looks like the white bell.
6. **Music**: song 0 gained a B section (G A | F#m Bm | Em A | G A) with its own melody
   and bass, doubling the loop to about 17 s; a calmer title song (soft flute, bass
   only) plays on the title and end screens.
7. **Flash**: the palette flash is about half as strong (festival from +57 % to +25 %
   toward white). Over a quick bot's full run the mean brightness peaks at 135 (was
   157 with this run; the playtester measured 180 before), with at most one jump of
   more than 40 every 40 frames (was 21).
8. **B4** (above), and the **pause curtain** hides the board.

Also: the title's best line says "FURTHEST NIGHT n" (or "SAW THE DAWN!"), score pops
no longer clip into the frame or overlap each other.

Left as they were, and why:

- A time bonus for specials (the playtester's other option for night 5) was tried:
  even +1 s for a player-made sparkler stretched nights by a quarter, and +2 s let a
  quick player keep night 1 going for minutes. The pitch promises sixty-second nights,
  so the finale is tuned by its goal instead.
- Night 1 can still be passed by mashing (about 3,000 in the playtester's mash script):
  five colours cascade on their own. Raising the goal enough to stop that would fail
  real newcomers on their first night.
- The B2 push keeps the lifted cell, not the lantern: if the cascade replaces the
  lantern under the cursor, the waiting push moves the new one (and may slide back).

## Known weak spots

- Luck still matters: a festival lantern or a long cascade can double a night's score.
  A steady player passes night 5 about one time in three; the bots that win every time
  are faster than most people will be at first.
- A slow first-timer (2–3 s a move) fails night 1 about half the time at 2000.
- The sky lanterns of a big clear rise over the board for about a third of a second and
  can briefly cover the next lines (small, 8 × 8, but there can be a dozen).
- The music and effects have only been checked as numbers (`lantern sound`: no
  warnings) and by reading envelopes, never heard.
- Resuming from pause restarts the song from its first row.
