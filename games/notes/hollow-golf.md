# Hollow Golf: notes

Generated from sources in `out/games/hollow-golf/` (not committed): `code.wick`, `holes.txt`,
`sprites.txt`, `sound.txt` and `header.txt`, which `build.mjs` assembles into
`games/hollow-golf.lantern`. Edit the cart directly if those scratch files are gone. The hole
maps are also written as ASCII comments in the cart's `== map ==` section.

## Design

Nine holes of mini golf in a walled, moonlit hollow, seen from above on one screen each. The
ball is a 2.5 px circle. It moves in sub-steps of 1 px or less and resolves contacts against
box tiles and 45-degree half tiles, so banks off angled stone behave like real geometry. It
also hits round toadstool bumpers (which kick the ball and light up), retracting blade gates
and a turning timber bar.
Grass has rolling drag. Sand drags much harder. Slope tiles push the ball, and chevrons show
which way. Water costs a stroke and puts the ball back where it was struck. The cup captures a
slow ball, pulls in one that is passing close, and lips out a fast one (deterministically).
The holes escalate: a straight first putt, a dog-leg, a bank shot round a long wall, a
toadstool field, a hillside of slopes, a pond with a one-tile bridge, a timed gate, a
spinning bar, and a final island green behind a gate. Total par is 26. After the eighth shot
on a hole the ball is picked up and scores 9. Each hole ends on a scorecard. The round ends
on a final card that saves the best round, per-hole bests, the number of rounds and aces.

## Controls

- LEFT / RIGHT: aim. A tap turns about 0.7 degrees; holding accelerates the sweep.
- Hold A: charge the power meter (top right). Release A to putt.
  - Charging ping-pongs between 0 and full, so holding too long comes back down.
- B while charging: cancel the shot.
- START: pause (RESUME / QUIT ROUND), chosen with UP/DOWN and A.
- A or START on the title, the scorecard and the final card: continue.

## Important globals

| global | meaning |
| --- | --- |
| `state` | 0 title, 1 playing, 2 scorecard, 3 final card |
| `phase` | 0 intro banner, 1 aim, 2 charge, 3 rolling, 4 splash, 5 sinking, 6 result banner |
| `hole` | 0-based hole index (0..8) |
| `strokes` | strokes on this hole, penalties included |
| `hole_score`, `scores[9]` | result of this hole / the round's card |
| `round_total`, `best_total` | this round's total; best saved round (save slot 0) |
| `rounds`, `aces` | saved in slots 10 and 11; per-hole bests are slots 1-9 |
| `ball_x`, `ball_y`, `ball_vx`, `ball_vy` | ball position (screen pixels) and velocity, fix |
| `aim`, `power` | aim in turns (0 = right, 0.25 = down); power 0..1 |

## Input scripts

All of these were run with `node src/cli/lantern.js run games/hollow-golf.lantern ...` and the
result was looked at.

**Title** (any tick before 40): `--keys "0:-" --ticks 120 --shot 110`

**Hole 1 hole-in-one, ace banner and first scorecard** (ace sinks near tick 255; banner at 300;
card at 390):

```
0:- 40:A 41:- 64:A 65:- 160:A 191:- 330:A 331:-
```

**Pause menu** (open at 100, cursor on QUIT ROUND at 120, resumed at 140):

```
0:- 40:A 41:- 64:A 65:- 100:START 101:- 110:DOWN 111:- 130:UP 131:- 140:START 141:-
```

**Picked up** (eight feeble taps on hole 1; the PICKED UP banner shows from about tick 470, `hole_score` = 9):

```
0:- 40:A 41:- 64:A 65:- 90:A 91:- 140:A 141:- 190:A 191:- 240:A 241:- 290:A 291:- 340:A 341:- 390:A 391:- 440:A 441:-
```

**Mid-game**: the header `demo` (`--demo --ticks 3700`). It is a bot playing with human-like
aim and power noise. It plays holes 1-7 and is on hole 8 (the whirligig) at tick 3700.

**Splash on Moon Pond** (the round script up to hole 6, then aimed slightly off the bridge):
the ball goes in near tick 2240, and from 2280 it is back at the tee with `strokes` = 2.

```
0:- 40:A 41:- 64:A 65:- 66:RIGHT 93:- 94:RIGHT 95:- 96:RIGHT 97:- 98:RIGHT 99:- 100:RIGHT 101:- 102:RIGHT 103:- 104:RIGHT 105:- 106:RIGHT 107:- 108:RIGHT 109:- 110:RIGHT 111:- 112:RIGHT 113:- 114:RIGHT 115:- 116:RIGHT 117:- 122:A 160:- 272:A 273:- 314:A 315:- 338:A 339:- 340:RIGHT 361:- 362:RIGHT 363:- 364:RIGHT 365:- 366:RIGHT 367:- 368:RIGHT 369:- 370:RIGHT 371:- 372:RIGHT 373:- 374:RIGHT 375:- 376:RIGHT 377:- 378:RIGHT 379:- 380:RIGHT 381:- 382:RIGHT 383:- 384:RIGHT 385:- 390:A 436:- 535:LEFT 536:- 537:LEFT 538:- 539:LEFT 540:- 541:LEFT 542:- 543:LEFT 544:- 545:LEFT 546:- 547:RIGHT 548:- 553:A 580:- 658:A 659:- 700:A 701:- 724:A 725:- 726:RIGHT 777:- 778:RIGHT 779:- 780:RIGHT 781:- 782:RIGHT 783:- 784:RIGHT 785:- 786:RIGHT 787:- 788:RIGHT 789:- 790:RIGHT 791:- 792:RIGHT 793:- 794:RIGHT 795:- 796:RIGHT 797:- 798:RIGHT 799:- 800:RIGHT 801:- 806:A 852:- 959:LEFT 994:- 995:LEFT 996:- 997:LEFT 998:- 999:LEFT 1000:- 1001:LEFT 1002:- 1003:LEFT 1004:- 1005:LEFT 1006:- 1007:LEFT 1008:- 1009:LEFT 1010:- 1011:LEFT 1012:- 1013:LEFT 1014:- 1015:LEFT 1016:- 1017:LEFT 1018:- 1023:A 1069:- 1178:RIGHT 1246:- 1247:RIGHT 1248:- 1249:RIGHT 1250:- 1251:RIGHT 1252:- 1253:RIGHT 1254:- 1255:RIGHT 1256:- 1257:RIGHT 1258:- 1259:RIGHT 1260:- 1261:RIGHT 1262:- 1263:RIGHT 1264:- 1265:RIGHT 1266:- 1267:RIGHT 1268:- 1269:LEFT 1270:- 1275:A 1307:- 1394:A 1395:- 1436:A 1437:- 1460:A 1461:- 1463:RIGHT 1464:- 1465:RIGHT 1466:- 1471:A 1506:- 1628:LEFT 1629:- 1630:LEFT 1631:- 1632:RIGHT 1633:- 1638:A 1673:- 1798:A 1799:- 1840:A 1841:- 1864:A 1865:- 1866:LEFT 1901:- 1902:LEFT 1903:- 1904:LEFT 1905:- 1906:LEFT 1907:- 1908:LEFT 1909:- 1910:LEFT 1911:- 1912:LEFT 1913:- 1914:LEFT 1915:- 1916:LEFT 1917:- 1918:LEFT 1919:- 1920:LEFT 1921:- 1922:LEFT 1923:- 1924:LEFT 1925:- 1926:LEFT 1927:- 1928:LEFT 1929:- 1930:LEFT 1931:- 1936:A 1982:- 2091:A 2092:- 2133:A 2134:- 2157:A 2158:-  2160:RIGHT 2178:- 2185:A 2215:-
```

**Win: a full round to the final card** (scores 16, ten under par; the final card is on
screen from about tick 3926; save slot 0 then holds 16; add `4100:A 4101:-` to return to
the title, which shows BEST ROUND 16 (-10)):

```
0:- 40:A 41:- 64:A 65:- 66:RIGHT 93:- 94:RIGHT 95:- 96:RIGHT 97:- 98:RIGHT 99:- 100:RIGHT 101:- 102:RIGHT 103:- 104:RIGHT 105:- 106:RIGHT 107:- 108:RIGHT 109:- 110:RIGHT 111:- 112:RIGHT 113:- 114:RIGHT 115:- 116:RIGHT 117:- 122:A 160:- 272:A 273:- 314:A 315:- 338:A 339:- 340:RIGHT 361:- 362:RIGHT 363:- 364:RIGHT 365:- 366:RIGHT 367:- 368:RIGHT 369:- 370:RIGHT 371:- 372:RIGHT 373:- 374:RIGHT 375:- 376:RIGHT 377:- 378:RIGHT 379:- 380:RIGHT 381:- 382:RIGHT 383:- 384:RIGHT 385:- 390:A 436:- 535:LEFT 536:- 537:LEFT 538:- 539:LEFT 540:- 541:LEFT 542:- 543:LEFT 544:- 545:LEFT 546:- 547:RIGHT 548:- 553:A 580:- 658:A 659:- 700:A 701:- 724:A 725:- 726:RIGHT 777:- 778:RIGHT 779:- 780:RIGHT 781:- 782:RIGHT 783:- 784:RIGHT 785:- 786:RIGHT 787:- 788:RIGHT 789:- 790:RIGHT 791:- 792:RIGHT 793:- 794:RIGHT 795:- 796:RIGHT 797:- 798:RIGHT 799:- 800:RIGHT 801:- 806:A 852:- 959:LEFT 994:- 995:LEFT 996:- 997:LEFT 998:- 999:LEFT 1000:- 1001:LEFT 1002:- 1003:LEFT 1004:- 1005:LEFT 1006:- 1007:LEFT 1008:- 1009:LEFT 1010:- 1011:LEFT 1012:- 1013:LEFT 1014:- 1015:LEFT 1016:- 1017:LEFT 1018:- 1023:A 1069:- 1178:RIGHT 1246:- 1247:RIGHT 1248:- 1249:RIGHT 1250:- 1251:RIGHT 1252:- 1253:RIGHT 1254:- 1255:RIGHT 1256:- 1257:RIGHT 1258:- 1259:RIGHT 1260:- 1261:RIGHT 1262:- 1263:RIGHT 1264:- 1265:RIGHT 1266:- 1267:RIGHT 1268:- 1269:LEFT 1270:- 1275:A 1307:- 1394:A 1395:- 1436:A 1437:- 1460:A 1461:- 1463:RIGHT 1464:- 1465:RIGHT 1466:- 1471:A 1506:- 1628:LEFT 1629:- 1630:LEFT 1631:- 1632:RIGHT 1633:- 1638:A 1673:- 1798:A 1799:- 1840:A 1841:- 1864:A 1865:- 1866:LEFT 1901:- 1902:LEFT 1903:- 1904:LEFT 1905:- 1906:LEFT 1907:- 1908:LEFT 1909:- 1910:LEFT 1911:- 1912:LEFT 1913:- 1914:LEFT 1915:- 1916:LEFT 1917:- 1918:LEFT 1919:- 1920:LEFT 1921:- 1922:LEFT 1923:- 1924:LEFT 1925:- 1926:LEFT 1927:- 1928:LEFT 1929:- 1930:LEFT 1931:- 1936:A 1982:- 2091:A 2092:- 2133:A 2134:- 2157:A 2158:- 2160:RIGHT 2161:- 2162:RIGHT 2163:- 2168:A 2209:- 2340:A 2341:- 2382:A 2383:- 2406:A 2407:- 2408:RIGHT 2482:- 2483:RIGHT 2484:- 2485:RIGHT 2486:- 2487:RIGHT 2488:- 2489:RIGHT 2490:- 2491:RIGHT 2492:- 2493:RIGHT 2494:- 2495:RIGHT 2496:- 2497:RIGHT 2498:- 2499:RIGHT 2500:- 2501:RIGHT 2502:- 2507:A 2551:- 2714:A 2715:- 2756:A 2757:- 2780:A 2781:- 2782:LEFT 2815:- 2816:LEFT 2817:- 2818:LEFT 2819:- 2820:LEFT 2821:- 2822:LEFT 2823:- 2824:LEFT 2825:- 2826:LEFT 2827:- 2828:LEFT 2829:- 2830:LEFT 2831:- 2832:LEFT 2833:- 2834:LEFT 2835:- 2836:LEFT 2837:- 2838:LEFT 2839:- 2840:LEFT 2841:- 2846:A 2891:- 3062:A 3063:- 3104:A 3105:- 3128:A 3129:- 3130:RIGHT 3168:- 3169:RIGHT 3170:- 3171:RIGHT 3172:- 3173:RIGHT 3174:- 3175:RIGHT 3176:- 3177:RIGHT 3178:- 3179:RIGHT 3180:- 3181:RIGHT 3182:- 3183:RIGHT 3184:- 3185:RIGHT 3186:- 3216:RIGHT 3217:- 3218:RIGHT 3219:- 3224:A 3270:- 3406:LEFT 3420:- 3421:LEFT 3422:- 3423:LEFT 3424:- 3425:LEFT 3426:- 3427:LEFT 3428:- 3429:LEFT 3430:- 3431:LEFT 3432:- 3433:LEFT 3434:- 3435:LEFT 3436:- 3437:LEFT 3438:- 3439:LEFT 3440:- 3441:LEFT 3442:- 3443:LEFT 3444:- 3445:LEFT 3446:- 3447:LEFT 3448:- 3453:A 3499:- 3615:RIGHT 3683:- 3684:RIGHT 3685:- 3686:RIGHT 3687:- 3688:RIGHT 3689:- 3690:RIGHT 3691:- 3692:RIGHT 3693:- 3694:RIGHT 3695:- 3696:RIGHT 3697:- 3698:RIGHT 3699:- 3700:RIGHT 3701:- 3702:RIGHT 3703:- 3704:LEFT 3705:- 3710:A 3754:- 3863:A 3864:-
```

These scripts depend on exact physics. If the cart's update code changes, re-record them with
the bot in `out/games/hollow-golf/bot.mjs` (`--holes 9 --noise 0.6 --seed 7`).

## Holes

```
# Hollow Golf holes. Each hole is 24 x 15 cells between | marks.
#   ' ' hedge (outside)   '#' stone wall   1 2 3 4  angled wall, solid in the TL TR BL BR corner
#   '.' grass   s sand   w water   h bridge   ^ > v <  slope (the way the ball is pushed)
#   T tee   O cup   B toadstool bumper (centred on the cell)
# Extra lines: name, par, spin: x y half_len period,
#   gate: x0 y0 (open, hidden in a wall) x1 y1 (closed, across the doorway) w h period (pixels)

== hole ==
name: FIRST LIGHT
par: 2
|                        |
|                        |
|                        |
|   ##################   |
|   #1..............2#   |
|   #................#   |
|   #................#   |
|   #..T..........O..#   |
|   #................#   |
|   #................#   |
|   #3..............4#   |
|   ##################   |
|                        |
|                        |
|                        |

== hole ==
name: THE ELBOW
par: 2
|                        |
|                ######  |
|                #1..2#  |
|                #..O.#  |
|                #....#  |
|                #....#  |
|                #....#  |
|  ###############....#  |
|  #1.................#  |
|  #.................4#  |
|  #..T.............4##  |
|  #3..............4###  |
|  ####################  |
|                        |
|                        |

== hole ==
name: DOUBLE BACK
par: 3
|                        |
| ###################### |
| #1....ss...........2## |
| #..O..ss............2# |
| #.........ss.........# |
| #.........ss.........# |
| ###############3.....# |
| ################.....# |
| ###############1.....# |
| #....................# |
| #....................# |
| #.T.................4# |
| #3.................4## |
| ###################### |
|                        |

== hole ==
name: TOADSTOOLS
par: 3
|                        |
|  ####################  |
|  #1................2#  |
|  #..................#  |
|  #....B......B......#  |
|  #..................#  |
|  #.........B.....B..#  |
|  #.T............O...#  |
|  #.........B.....B..#  |
|  #..................#  |
|  #....B......B......#  |
|  #..................#  |
|  #3................4#  |
|  ####################  |
|                        |

== hole ==
name: HILLSIDE
par: 3
|                        |
|    ################    |
|    #1............2#    |
|    #......O.......#    |
|    #..............#    |
|    #vvvvvvvvvvvvvv#    |
|    #vvvvvv##vvvvvv#    |
|    #vvvvvvvvvvvvvv#    |
|    #..............#    |
|    #..............#    |
|    #ss..........ss#    |
|    #s.....T......s#    |
|    #3............4#    |
|    ################    |
|                        |

== hole ==
name: MOON POND
par: 3
|                        |
| ###################### |
| #1..................2# |
| #....................# |
| #.....wwwwwwwwww.....# |
| #....wwwwwwwwwwww....# |
| #....wwwwwwwwwwww....# |
| #.T..hhhhhhhhhhhh..O.# |
| #....wwwwwwwwwwww....# |
| #....wwwwwwwwwwww....# |
| #.....wwwwwwwwww.....# |
| #....................# |
| #3..................4# |
| ###################### |
|                        |

== hole ==
name: NIGHT GATE
par: 3
gate: 94 32 94 56 4 24 200
|                        |
| ###################### |
| #1........##........2# |
| #.........##.........# |
| #.........##.........# |
| #.........##.........# |
| #....................# |
| #.T...............O..# |
| #....................# |
| #.........##.........# |
| #.........##.........# |
| #.........##.........# |
| #3........##........4# |
| ###################### |
|                        |

== hole ==
name: WHIRLIGIG
par: 3
spin: 96 52 24 240
|                        |
| ###################### |
| ######1........2###### |
| #####1..........2##### |
| #####............##### |
| #####............##### |
| #....................# |
| #.T................O.# |
| #....................# |
| #####............##### |
| #####............##### |
| #####3..........4##### |
| ######3........4###### |
| ###################### |
|                        |

== hole ==
name: HOLLOW HEART
par: 4
gate: 112 74 144 74 32 4 240
|                        |
| ###################### |
| #1..wwwwwwwwwww.....2# |
| #...ww#.vvv..hh......# |
| #...ww#.>O<..hh......# |
| #...ww#.^^^..ww......# |
| #...wwwwwwwwwww......# |
| #3...................# |
| #################....# |
| #1...................# |
| #........B...........# |
| #.T...........B.....4# |
| #3.................4## |
| ###################### |
|                        |
```
