# Deepvault — notes for the playtester

## The design in a paragraph

A turn-based descent through five generated floors of a sunken vault. You carry a lantern
and see only what it lights; everything it has touched stays on the map in the cold
colours of memory. Each step, bump-attack, wait or item use is one turn, and then every
monster on the floor acts. Lamp oil burns one drop a turn and the light shrinks with it
(radius 7 when full, 4 when nearly empty, 2 when out), so oil is the clock. While the
lantern burns you heal 1 HP every 24 turns; at 0 oil you stop healing and the dark itself
bites for 1 HP every 12 turns ("THE DARK GNAWS AT YOU.", "DARK" blinks where the oil bar
was), so waiting to heal costs oil and running dry kills you within about 120 turns. The deepest
floor (B5) holds the relic; taking it wakes the vault, switches the music, and sends
wraiths through the walls after you as you climb back to the daylight stair on B1. Floors
persist: on the way up you walk through the rooms you cleared, guided by your memory map.
Score is gold + 100 per floor reached + 1000 for escaping; the best score, deepest floor
and number of escapes are saved.

## Controls

| Button | Action |
|--------|--------|
| D-pad | step; step into a monster to attack it. Hold to keep walking (one step every 7 frames). |
| A | on stairs: go down / up (on B1's daylight stair: leave, if you carry the relic); elsewhere: wait a turn. Holding A keeps waiting (one turn every 14 frames) but never takes stairs; that needs a fresh press. |
| B | items: UP/DOWN choose, A use (takes a turn), B close |
| START | pause (shows the controls) |

## Screens and states (`state`)

0 title, 1 play, 2 items menu, 3 pause, 4 stairs transition (fade out, change floor, fade in),
5 dead (red fade, then the result panel; A returns to the title after 1.5 s), 6 escaped
(dawn scene, result; A returns to the title).

## What lives where

- Floors: 42 x 32 cells each, generated on first arrival and written into the tile map side by
  side: floor `f` at map cell `(f % 3 * 42, f / 3 * 32)`. Tiles: 1 rock, 2 wall face,
  3-5 floor, 6 stairs down, 7 stairs up, 8 the daylight stair. Flags: bit 0 blocks
  movement, bit 1 blocks light.
- Generation: up to 10 rooms (2-cell gaps), each joined to its nearest earlier room by an
  L-shaped corridor, plus up to two extra links for loops. Up stairs in the first room;
  the room farthest by walking distance gets the down stairs (or, on B5, the relic and two
  husk guards).
- Light: `compute_fov()` traces a Bresenham line to every cell in the lantern's circle,
  then lights walls next to lit floor. Sprite rows 1-3 and 5-7 are made at power-on from
  rows 0 and 4: the same tiles in the mid light, the dim edge, and memory.
- Each floor retints palette entries 10/11 (the floor stone): clay, brick, bone, moss, gold.

## Important globals

| Global | Meaning |
|--------|---------|
| `state`, `state_t` | screen and frames in it |
| `cur` | floor 0-4 (shown as B1-B5); `deepest` the deepest reached |
| `px`, `py` | your cell on the floor; `pfx`, `pfy` the eased drawing position |
| `hp`, `hp_max` | health (2 per heart; +1 heart on first reaching B3 and B5) |
| `regen_t`, `dark_t` | turns towards the next healed point (`REGEN_T` = 24, only while there is light: oil > 0 or a flare) and towards the dark's next bite (`DARK_BITE` = 12, only at 0 oil) |
| `oil` | 0-400; `flare_t` turns of flare light left |
| `potions`, `flasks`, `flares`, `gold`, `blade` (0 dagger, 1 sword, 2 vaultblade) | inventory |
| `has_relic`, `won`, `turns`, `killer` (kind that killed you; 8 = the dark) | run state |
| `taught_fight` | the first foe you see wake prints "WALK INTO FOES TO FIGHT." once a run |
| `mons[i]` | `kind` (0 free, 1 rat, 2 bat, 3 ooze, 4 husk, 5 shade, 6 eye, 7 wraith), `fl` floor, `x`, `y`, `hp`, `awake`, `cd` (ooze tempo / eye charge: 10 = charging) |
| `items[f*1344 + y*42 + x]`, `seen[...]` | item layer and memory of each floor |
| `upx[f]`, `upy[f]`, `dnx[f]`, `dny[f]` | stairs of each floor (on B5, `dnx/dny` is the relic) |
| `vis`, `dist`, `occ` | this turn's light, the monsters' flow field, who stands where |

Save slots: 0 best score, 1 deepest floor (1-5), 2 escapes.

## Monsters

| Monster | Floors | Behaviour |
|---------|--------|-----------|
| Rat | B1-B2 | weak; a third of its moves are random |
| Ooze | B1-B5 | tough and heavy, but acts only every other turn |
| Bat | B2-B5 | two erratic moves a turn |
| Husk | B2-B5 | relentless: follows the shortest walk to you |
| Eye | B2-B5 | never moves; when you stand in its row or column it charges for a turn (dotted line of fire, message), then fires. Step out of line. |
| Shade | B3-B5 | only its eyes show until it is next to you; its touch drinks 60 oil |
| Wraith | after the relic | drifts through walls (half speed inside them) |

Monsters sleep (a "z") until your light falls on them or you come within 3 steps; they
wake with a "!" and lose that turn.

Supplies per floor: 4 + floor coins, one potion (you start with one), one or two flasks
(B1's first room always has one more), a flare on B2-B5 two times in three, a better
blade on B2 and B4. Items refuse to be wasted: a potion at full health ("YOU ARE WHOLE.
KEEP IT.") and a flask while the lantern holds more than 320 of 400 ("THE LANTERN IS
NEARLY FULL.") are not used up, take no turn, and show gray in the menu.

## Input scripts

Run them with `node src/cli/lantern.js run games/deepvault.lantern --keys "..."` (or
`--input FILE` for the long ones; paste the line into a file). All of them were re-recorded
after the playtest changes and checked against the cart as committed.

Title only (records shown, lantern swinging):

```input
0:-
```
`--ticks 120 --shot 100`

Into the game: the first room (the daylight stair, a coin and a flask of oil), then the
items menu and the pause screen:

```input
0:- 40:A 42:- 120:B 122:- 130:DOWN 132:- 200:B 202:- 220:START 222:- 260:START 262:-
```
`--ticks 300 --shot 100,140,240` (100: first room under the floor banner and "THE RELIC
WAITS ON B5."; 140: the items menu on LAMP OIL, every row gray because nothing would do
anything yet (a potion at full health, no oil, no flare); 240: pause,
with "WALK INTO FOES TO FIGHT" and "NO OIL: THE DARK BITES").

Mid-game: the cart's own demo (`--demo`), the first 2,400 ticks of the escape below: a rat
wakes at tick 600 ("WALK INTO FOES TO FIGHT."), the down stairs with their chevron at 700,
an ooze fought at 812-860 (the poster is 846), rats, potions and oil on B1, down to B2 at
tick 2120. `--demo --ticks 2400 --strip 200:2400:100`.

Death by a monster (a bot that never drinks its potions; killed by a bat on B2 at tick 1808):
`--input death.txt --ticks 1990 --shot 1990` ("SLAIN BY BAT ON B2", score 245).

<details><summary>death.txt</summary>

```input
0:- 123:A 124:- 146:RIGHT 147:- 154:UP 155:- 162:LEFT 163:- 170:LEFT 171:- 178:LEFT 179:- 186:DOWN 187:- 194:RIGHT 195:- 202:DOWN 203:- 210:DOWN 211:- 218:RIGHT 219:- 226:RIGHT 227:- 234:UP 235:- 242:UP 243:- 250:RIGHT 251:- 258:RIGHT 259:- 266:RIGHT 267:- 274:LEFT 275:- 282:LEFT 283:- 290:LEFT 291:- 298:LEFT 299:- 306:UP 307:- 314:UP 315:- 322:UP 323:- 330:UP 331:- 338:UP 339:- 346:LEFT 347:- 354:LEFT 355:- 362:LEFT 363:- 370:LEFT 371:- 378:LEFT 379:- 386:LEFT 387:- 394:LEFT 395:- 402:LEFT 403:- 410:LEFT 411:- 418:LEFT 419:- 426:LEFT 427:- 434:DOWN 435:- 442:DOWN 443:- 450:DOWN 451:- 458:DOWN 459:- 466:DOWN 467:- 474:DOWN 475:- 482:DOWN 483:- 490:LEFT 491:- 498:LEFT 499:- 506:LEFT 507:- 518:DOWN 519:- 526:DOWN 527:- 534:DOWN 535:- 542:DOWN 543:- 550:DOWN 551:- 558:DOWN 559:- 566:RIGHT 567:- 574:RIGHT 575:- 582:DOWN 583:- 590:RIGHT 591:- 598:RIGHT 599:- 606:RIGHT 607:- 614:RIGHT 615:- 622:RIGHT 623:- 630:RIGHT 631:- 638:RIGHT 639:- 646:DOWN 647:- 654:DOWN 655:- 662:DOWN 663:- 670:DOWN 671:- 678:DOWN 679:- 686:DOWN 687:- 694:DOWN 695:- 702:RIGHT 703:- 710:RIGHT 711:- 718:LEFT 719:- 726:LEFT 727:- 734:UP 735:- 742:UP 743:- 750:UP 751:- 758:UP 759:- 766:UP 767:- 774:LEFT 775:- 782:LEFT 783:- 790:LEFT 791:- 798:UP 799:- 806:UP 807:- 814:LEFT 815:- 822:LEFT 823:- 830:LEFT 831:- 838:LEFT 839:- 846:LEFT 847:- 854:LEFT 855:- 862:UP 863:- 870:UP 871:- 878:UP 879:- 886:UP 887:- 894:UP 895:- 902:UP 903:- 910:UP 911:- 918:UP 919:- 926:UP 927:- 934:UP 935:- 942:UP 943:- 950:UP 951:- 958:UP 959:- 966:LEFT 967:- 974:LEFT 975:- 982:UP 983:- 990:LEFT 991:- 998:LEFT 999:- 1006:LEFT 1007:- 1014:LEFT 1015:- 1022:LEFT 1023:- 1030:LEFT 1031:- 1038:DOWN 1039:- 1046:DOWN 1047:- 1054:DOWN 1055:- 1062:DOWN 1063:- 1070:DOWN 1071:- 1078:DOWN 1079:- 1086:DOWN 1087:- 1094:DOWN 1095:- 1102:DOWN 1103:- 1110:DOWN 1111:- 1118:DOWN 1119:- 1126:DOWN 1127:- 1134:DOWN 1135:- 1142:DOWN 1143:- 1150:DOWN 1151:- 1158:DOWN 1159:- 1166:DOWN 1167:- 1174:DOWN 1175:- 1182:DOWN 1183:- 1190:DOWN 1191:- 1198:DOWN 1199:- 1206:DOWN 1207:- 1214:DOWN 1215:- 1226:LEFT 1227:- 1234:LEFT 1235:- 1242:LEFT 1243:- 1250:LEFT 1251:- 1258:LEFT 1259:- 1266:LEFT 1267:- 1274:LEFT 1275:- 1286:LEFT 1287:- 1294:RIGHT 1295:- 1302:DOWN 1303:- 1310:UP 1311:- 1318:RIGHT 1319:- 1326:RIGHT 1327:- 1334:RIGHT 1335:- 1342:RIGHT 1343:- 1350:RIGHT 1351:- 1358:RIGHT 1359:- 1370:RIGHT 1371:- 1378:RIGHT 1379:- 1386:RIGHT 1387:- 1394:LEFT 1395:- 1402:LEFT 1403:- 1410:LEFT 1411:- 1418:LEFT 1419:- 1426:LEFT 1427:- 1434:LEFT 1435:- 1442:LEFT 1443:- 1450:LEFT 1451:- 1458:A 1459:- 1491:RIGHT 1492:- 1499:RIGHT 1500:- 1507:DOWN 1508:- 1515:LEFT 1516:- 1523:DOWN 1524:- 1531:DOWN 1532:- 1539:DOWN 1540:- 1547:DOWN 1548:- 1555:DOWN 1556:- 1563:LEFT 1564:- 1571:DOWN 1572:- 1579:LEFT 1580:- 1587:LEFT 1588:- 1595:LEFT 1596:- 1603:RIGHT 1604:- 1611:RIGHT 1612:- 1619:RIGHT 1620:- 1627:RIGHT 1628:- 1635:RIGHT 1636:- 1647:RIGHT 1648:- 1655:RIGHT 1656:- 1663:DOWN 1664:- 1671:DOWN 1672:- 1679:DOWN 1680:- 1687:DOWN 1688:- 1695:DOWN 1696:- 1703:DOWN 1704:- 1711:DOWN 1712:- 1719:DOWN 1720:- 1727:LEFT 1728:- 1735:LEFT 1736:- 1743:LEFT 1744:- 1751:LEFT 1752:- 1759:LEFT 1760:- 1767:LEFT 1768:- 1775:LEFT 1776:- 1783:LEFT 1784:- 1791:LEFT 1792:- 1799:LEFT 1800:- 1807:UP 1808:-
```
</details>

Death by the dark (pace left and right on B1 without picking anything up; the light goes
out at tick 2924, turn 400; the dark bites every 12 turns; dead at tick 3758, "SLAIN BY THE
DARK ON B1"): `--input pace.txt --ticks 3900 --shot 3520,3900 --watch oil,hp,turns --watch-every 100`.
Tick 3520 shows "THE DARK GNAWS AT YOU.", "DARK" in the HUD and the last hearts blinking pale.
The script is
`node -e 'let o=["0:-","60:A","61:-"];for(let t=130;t<3900;t+=120){o.push(t+":LEFT",(t+60)+":RIGHT")}console.log(o.join(" "))' > pace.txt`:

<details><summary>pace.txt</summary>

```input
0:- 60:A 61:- 130:LEFT 190:RIGHT 250:LEFT 310:RIGHT 370:LEFT 430:RIGHT 490:LEFT 550:RIGHT 610:LEFT 670:RIGHT 730:LEFT 790:RIGHT 850:LEFT 910:RIGHT 970:LEFT 1030:RIGHT 1090:LEFT 1150:RIGHT 1210:LEFT 1270:RIGHT 1330:LEFT 1390:RIGHT 1450:LEFT 1510:RIGHT 1570:LEFT 1630:RIGHT 1690:LEFT 1750:RIGHT 1810:LEFT 1870:RIGHT 1930:LEFT 1990:RIGHT 2050:LEFT 2110:RIGHT 2170:LEFT 2230:RIGHT 2290:LEFT 2350:RIGHT 2410:LEFT 2470:RIGHT 2530:LEFT 2590:RIGHT 2650:LEFT 2710:RIGHT 2770:LEFT 2830:RIGHT 2890:LEFT 2950:RIGHT 3010:LEFT 3070:RIGHT 3130:LEFT 3190:RIGHT 3250:LEFT 3310:RIGHT 3370:LEFT 3430:RIGHT 3490:LEFT 3550:RIGHT 3610:LEFT 3670:RIGHT 3730:LEFT 3790:RIGHT 3850:LEFT 3910:RIGHT
```
</details>

Escape (a bot that plays the whole game, then leaves by the daylight stair at tick 10144;
the win screen from then on): `--input win.txt --ticks 10300 --shot 10300`. Arrivals:
B2 at tick 2120, B3 3573, B4 5670, B5 7667, the relic taken at 8304, then back up: B4
8732, B3 9037, B2 9358, B1 9847. On B3 (tick 3573 + 32) "YOU FEEL HARDIER. +1 HEART".

<details><summary>win.txt</summary>

```input
0:- 200:A 201:- 223:DOWN 224:- 231:RIGHT 232:- 239:RIGHT 240:- 247:UP 248:- 255:UP 256:- 263:LEFT 264:- 271:LEFT 272:- 279:LEFT 280:- 287:LEFT 288:- 295:LEFT 296:- 303:DOWN 304:- 311:DOWN 312:- 319:DOWN 320:- 327:DOWN 328:- 335:DOWN 336:- 343:DOWN 344:- 351:DOWN 352:- 359:LEFT 360:- 367:LEFT 368:- 375:RIGHT 376:- 383:RIGHT 384:- 391:RIGHT 392:- 399:RIGHT 400:- 407:RIGHT 408:- 415:UP 416:- 423:UP 424:- 431:RIGHT 432:- 439:RIGHT 440:- 447:RIGHT 448:- 455:RIGHT 456:- 463:RIGHT 464:- 471:RIGHT 472:- 479:RIGHT 480:- 487:RIGHT 488:- 495:RIGHT 496:- 503:DOWN 504:- 511:DOWN 512:- 519:DOWN 520:- 527:RIGHT 528:- 535:RIGHT 536:- 543:RIGHT 544:- 551:DOWN 552:- 559:DOWN 560:- 567:RIGHT 568:- 575:RIGHT 576:- 583:RIGHT 584:- 591:RIGHT 592:- 599:RIGHT 600:- 607:RIGHT 608:- 615:RIGHT 616:- 623:RIGHT 624:- 631:RIGHT 632:- 639:RIGHT 640:- 647:RIGHT 648:- 655:DOWN 656:- 663:RIGHT 664:- 671:RIGHT 672:- 679:UP 680:- 687:UP 688:- 695:UP 696:- 703:UP 704:- 711:UP 712:- 719:LEFT 720:- 727:LEFT 728:- 735:LEFT 736:- 743:LEFT 744:- 751:UP 752:- 759:UP 760:- 767:UP 768:- 775:UP 776:- 783:UP 784:- 791:UP 792:- 799:UP 800:- 807:UP 808:- 815:UP 816:- 823:RIGHT 824:- 831:RIGHT 832:- 839:UP 840:- 847:UP 848:- 855:UP 856:- 867:RIGHT 868:- 875:UP 876:- 883:UP 884:- 891:LEFT 892:- 899:LEFT 900:- 911:LEFT 912:- 919:LEFT 920:- 927:DOWN 928:- 935:DOWN 936:- 943:DOWN 944:- 951:DOWN 952:- 959:DOWN 960:- 967:DOWN 968:- 975:DOWN 976:- 983:DOWN 984:- 991:DOWN 992:- 999:DOWN 1000:- 1007:LEFT 1008:- 1015:LEFT 1016:- 1023:LEFT 1024:- 1031:LEFT 1032:- 1039:LEFT 1040:- 1047:LEFT 1048:- 1055:LEFT 1056:- 1063:LEFT 1064:- 1071:LEFT 1072:- 1079:LEFT 1080:- 1087:LEFT 1088:- 1095:LEFT 1096:- 1103:UP 1104:- 1111:UP 1112:- 1119:UP 1120:- 1127:RIGHT 1128:- 1135:RIGHT 1136:- 1143:RIGHT 1144:- 1151:RIGHT 1152:- 1159:RIGHT 1160:- 1171:RIGHT 1172:- 1179:DOWN 1180:- 1187:LEFT 1188:- 1195:LEFT 1196:- 1203:UP 1204:- 1211:LEFT 1212:- 1219:LEFT 1220:- 1227:LEFT 1228:- 1235:DOWN 1236:- 1243:DOWN 1244:- 1251:DOWN 1252:- 1259:LEFT 1260:- 1267:LEFT 1268:- 1275:LEFT 1276:- 1283:LEFT 1284:- 1291:LEFT 1292:- 1299:LEFT 1300:- 1307:LEFT 1308:- 1315:LEFT 1316:- 1323:LEFT 1324:- 1331:UP 1332:- 1339:UP 1340:- 1347:UP 1348:- 1355:UP 1356:- 1363:UP 1364:- 1371:UP 1372:- 1379:UP 1380:- 1387:UP 1388:- 1395:UP 1396:- 1403:UP 1404:- 1411:UP 1412:- 1419:RIGHT 1420:- 1427:RIGHT 1428:- 1435:RIGHT 1436:- 1443:RIGHT 1444:- 1451:RIGHT 1452:- 1459:UP 1460:- 1467:UP 1468:- 1475:RIGHT 1476:- 1483:RIGHT 1484:- 1491:RIGHT 1492:- 1499:UP 1500:- 1511:RIGHT 1512:- 1519:RIGHT 1520:- 1527:RIGHT 1528:- 1535:RIGHT 1536:- 1543:RIGHT 1544:- 1551:RIGHT 1552:- 1559:UP 1560:- 1567:UP 1568:- 1575:UP 1576:- 1583:LEFT 1584:- 1591:LEFT 1592:- 1599:LEFT 1600:- 1607:LEFT 1608:- 1615:LEFT 1616:- 1623:LEFT 1624:- 1631:DOWN 1632:- 1639:DOWN 1640:- 1647:DOWN 1648:- 1655:LEFT 1656:- 1663:LEFT 1664:- 1671:LEFT 1672:- 1679:LEFT 1680:- 1687:LEFT 1688:- 1695:LEFT 1696:- 1703:LEFT 1704:- 1711:LEFT 1712:- 1719:DOWN 1720:- 1727:DOWN 1728:- 1735:DOWN 1736:- 1743:DOWN 1744:- 1751:DOWN 1752:- 1759:DOWN 1760:- 1767:DOWN 1768:- 1775:DOWN 1776:- 1783:DOWN 1784:- 1791:DOWN 1792:- 1799:DOWN 1800:- 1807:DOWN 1808:- 1815:DOWN 1816:- 1823:RIGHT 1824:- 1831:RIGHT 1832:- 1839:RIGHT 1840:- 1847:RIGHT 1848:- 1855:RIGHT 1856:- 1863:RIGHT 1864:- 1871:RIGHT 1872:- 1879:RIGHT 1880:- 1887:RIGHT 1888:- 1895:RIGHT 1896:- 1903:RIGHT 1904:- 1911:RIGHT 1912:- 1919:RIGHT 1920:- 1927:RIGHT 1928:- 1935:RIGHT 1936:- 1943:RIGHT 1944:- 1951:RIGHT 1952:- 1959:RIGHT 1960:- 1967:RIGHT 1968:- 1975:RIGHT 1976:- 1983:RIGHT 1984:- 1991:RIGHT 1992:- 1999:RIGHT 2000:- 2007:RIGHT 2008:- 2015:RIGHT 2016:- 2023:RIGHT 2024:- 2031:DOWN 2032:- 2039:DOWN 2040:- 2047:DOWN 2048:- 2055:DOWN 2056:- 2063:DOWN 2064:- 2071:DOWN 2072:- 2079:DOWN 2080:- 2087:A 2088:- 2120:LEFT 2121:- 2128:LEFT 2129:- 2136:LEFT 2137:- 2144:DOWN 2145:- 2152:DOWN 2153:- 2160:DOWN 2161:- 2168:DOWN 2169:- 2176:DOWN 2177:- 2184:DOWN 2185:- 2192:DOWN 2193:- 2200:DOWN 2201:- 2208:LEFT 2209:- 2216:DOWN 2217:- 2224:DOWN 2225:- 2232:DOWN 2233:- 2240:RIGHT 2241:- 2248:RIGHT 2249:- 2256:RIGHT 2257:- 2264:RIGHT 2265:- 2272:RIGHT 2273:- 2280:DOWN 2281:- 2288:DOWN 2289:- 2300:LEFT 2301:- 2308:LEFT 2309:- 2316:LEFT 2317:- 2324:LEFT 2325:- 2332:UP 2333:- 2340:UP 2341:- 2348:UP 2349:- 2356:UP 2357:- 2364:UP 2365:- 2372:UP 2373:- 2380:UP 2381:- 2388:UP 2389:- 2396:UP 2397:- 2404:RIGHT 2405:- 2412:RIGHT 2413:- 2420:RIGHT 2421:- 2428:UP 2429:- 2436:UP 2437:- 2444:UP 2445:- 2452:UP 2453:- 2460:UP 2461:- 2468:UP 2469:- 2476:UP 2477:- 2484:UP 2485:- 2492:UP 2493:- 2500:UP 2501:- 2508:UP 2509:- 2516:LEFT 2517:- 2524:LEFT 2525:- 2532:LEFT 2533:- 2540:LEFT 2541:- 2548:UP 2549:- 2556:UP 2557:- 2568:UP 2569:- 2576:LEFT 2577:- 2584:LEFT 2585:- 2592:LEFT 2593:- 2600:LEFT 2601:- 2608:LEFT 2609:- 2616:LEFT 2617:- 2624:DOWN 2625:- 2632:LEFT 2633:- 2640:LEFT 2641:- 2648:LEFT 2649:- 2656:LEFT 2657:- 2664:LEFT 2665:- 2672:DOWN 2673:- 2680:LEFT 2681:- 2688:LEFT 2689:- 2696:LEFT 2697:- 2704:LEFT 2705:- 2712:LEFT 2713:- 2724:DOWN 2725:- 2732:DOWN 2733:- 2740:DOWN 2741:- 2748:DOWN 2749:- 2756:DOWN 2757:- 2764:B 2765:- 2766:DOWN 2767:- 2768:A 2769:- 2776:DOWN 2777:- 2784:LEFT 2785:- 2792:LEFT 2793:- 2800:LEFT 2801:- 2808:DOWN 2809:- 2816:DOWN 2817:- 2824:LEFT 2825:- 2832:LEFT 2833:- 2840:LEFT 2841:- 2848:DOWN 2849:- 2856:DOWN 2857:- 2864:DOWN 2865:- 2872:DOWN 2873:- 2880:DOWN 2881:- 2888:RIGHT 2889:- 2896:RIGHT 2897:- 2904:DOWN 2905:- 2916:RIGHT 2917:- 2924:UP 2925:- 2932:RIGHT 2933:- 2940:RIGHT 2941:- 2948:RIGHT 2949:- 2956:RIGHT 2957:- 2964:RIGHT 2965:- 2972:RIGHT 2973:- 2980:RIGHT 2981:- 2988:RIGHT 2989:- 2996:RIGHT 2997:- 3004:RIGHT 3005:- 3012:UP 3013:- 3020:LEFT 3021:- 3028:LEFT 3029:- 3036:LEFT 3037:- 3048:LEFT 3049:- 3056:LEFT 3057:- 3064:LEFT 3065:- 3072:DOWN 3073:- 3080:LEFT 3081:- 3088:LEFT 3089:- 3096:LEFT 3097:- 3104:LEFT 3105:- 3112:LEFT 3113:- 3120:LEFT 3121:- 3128:LEFT 3129:- 3136:LEFT 3137:- 3144:UP 3145:- 3152:UP 3153:- 3160:UP 3161:- 3168:UP 3169:- 3176:UP 3177:- 3184:UP 3185:- 3192:UP 3193:- 3200:UP 3201:- 3208:UP 3209:- 3216:UP 3217:- 3224:UP 3225:- 3232:UP 3233:- 3240:LEFT 3241:- 3248:DOWN 3249:- 3256:DOWN 3257:- 3268:DOWN 3269:- 3276:LEFT 3277:- 3284:LEFT 3285:- 3292:LEFT 3293:- 3300:LEFT 3301:- 3308:LEFT 3309:- 3316:RIGHT 3317:- 3324:RIGHT 3325:- 3332:RIGHT 3333:- 3340:RIGHT 3341:- 3348:RIGHT 3349:- 3356:RIGHT 3357:- 3364:DOWN 3365:- 3372:DOWN 3373:- 3380:DOWN 3381:- 3388:DOWN 3389:- 3396:DOWN 3397:- 3404:DOWN 3405:- 3412:DOWN 3413:- 3420:DOWN 3421:- 3428:DOWN 3429:- 3436:DOWN 3437:- 3444:DOWN 3445:- 3452:RIGHT 3453:- 3460:RIGHT 3461:- 3468:RIGHT 3469:- 3476:RIGHT 3477:- 3484:RIGHT 3485:- 3492:RIGHT 3493:- 3500:RIGHT 3501:- 3508:RIGHT 3509:- 3516:RIGHT 3517:- 3524:RIGHT 3525:- 3532:RIGHT 3533:- 3540:A 3541:- 3573:DOWN 3574:- 3581:DOWN 3582:- 3589:DOWN 3590:- 3597:DOWN 3598:- 3605:LEFT 3606:- 3613:LEFT 3614:- 3621:LEFT 3622:- 3629:LEFT 3630:- 3637:LEFT 3638:- 3645:LEFT 3646:- 3653:LEFT 3654:- 3661:LEFT 3662:- 3669:LEFT 3670:- 3677:UP 3678:- 3685:UP 3686:- 3693:RIGHT 3694:- 3701:UP 3702:- 3709:UP 3710:- 3721:UP 3722:- 3729:LEFT 3730:- 3737:LEFT 3738:- 3745:LEFT 3746:- 3753:LEFT 3754:- 3761:LEFT 3762:- 3769:LEFT 3770:- 3777:LEFT 3778:- 3785:DOWN 3786:- 3793:DOWN 3794:- 3801:DOWN 3802:- 3809:RIGHT 3810:- 3817:UP 3818:- 3825:UP 3826:- 3833:UP 3834:- 3841:UP 3842:- 3849:UP 3850:- 3857:UP 3858:- 3865:UP 3866:- 3873:UP 3874:- 3885:UP 3886:- 3893:LEFT 3894:- 3901:LEFT 3902:- 3909:LEFT 3910:- 3917:LEFT 3918:- 3925:UP 3926:- 3933:UP 3934:- 3941:UP 3942:- 3949:RIGHT 3950:- 3957:RIGHT 3958:- 3965:RIGHT 3966:- 3973:RIGHT 3974:- 3981:DOWN 3982:- 3989:DOWN 3990:- 3997:DOWN 3998:- 4005:DOWN 4006:- 4013:DOWN 4014:- 4021:DOWN 4022:- 4029:DOWN 4030:- 4037:DOWN 4038:- 4045:RIGHT 4046:- 4053:RIGHT 4054:- 4061:RIGHT 4062:- 4069:RIGHT 4070:- 4077:RIGHT 4078:- 4085:RIGHT 4086:- 4093:RIGHT 4094:- 4101:B 4102:- 4103:DOWN 4104:- 4105:A 4106:- 4113:RIGHT 4114:- 4121:RIGHT 4122:- 4129:RIGHT 4130:- 4137:RIGHT 4138:- 4145:RIGHT 4146:- 4153:RIGHT 4154:- 4161:RIGHT 4162:- 4169:RIGHT 4170:- 4177:RIGHT 4178:- 4185:UP 4186:- 4193:RIGHT 4194:- 4201:RIGHT 4202:- 4209:RIGHT 4210:- 4217:RIGHT 4218:- 4225:RIGHT 4226:- 4233:RIGHT 4234:- 4241:RIGHT 4242:- 4249:RIGHT 4250:- 4257:RIGHT 4258:- 4265:RIGHT 4266:- 4273:RIGHT 4274:- 4281:RIGHT 4282:- 4289:RIGHT 4290:- 4297:RIGHT 4298:- 4305:UP 4306:- 4313:UP 4314:- 4321:UP 4322:- 4329:UP 4330:- 4337:UP 4338:- 4345:UP 4346:- 4353:UP 4354:- 4365:LEFT 4366:- 4373:LEFT 4374:- 4381:UP 4382:- 4389:UP 4390:- 4397:UP 4398:- 4409:UP 4410:- 4417:LEFT 4418:- 4425:LEFT 4426:- 4437:LEFT 4438:- 4445:RIGHT 4446:- 4457:LEFT 4458:- 4465:LEFT 4466:- 4473:LEFT 4474:- 4481:LEFT 4482:- 4489:RIGHT 4490:- 4497:RIGHT 4498:- 4505:RIGHT 4506:- 4513:RIGHT 4514:- 4521:RIGHT 4522:- 4529:RIGHT 4530:- 4537:RIGHT 4538:- 4545:RIGHT 4546:- 4553:DOWN 4554:- 4561:DOWN 4562:- 4569:DOWN 4570:- 4577:DOWN 4578:- 4585:DOWN 4586:- 4593:LEFT 4594:- 4601:LEFT 4602:- 4609:LEFT 4610:- 4617:LEFT 4618:- 4625:LEFT 4626:- 4633:LEFT 4634:- 4641:LEFT 4642:- 4649:LEFT 4650:- 4657:DOWN 4658:- 4665:DOWN 4666:- 4673:LEFT 4674:- 4681:LEFT 4682:- 4689:LEFT 4690:- 4697:LEFT 4698:- 4705:LEFT 4706:- 4713:LEFT 4714:- 4721:LEFT 4722:- 4729:LEFT 4730:- 4737:DOWN 4738:- 4745:DOWN 4746:- 4753:DOWN 4754:- 4761:DOWN 4762:- 4769:DOWN 4770:- 4777:DOWN 4778:- 4785:DOWN 4786:- 4793:DOWN 4794:- 4801:DOWN 4802:- 4809:DOWN 4810:- 4817:DOWN 4818:- 4825:LEFT 4826:- 4833:LEFT 4834:- 4845:LEFT 4846:- 4853:LEFT 4854:- 4865:LEFT 4866:- 4873:DOWN 4874:- 4881:DOWN 4882:- 4889:LEFT 4890:- 4897:LEFT 4898:- 4905:LEFT 4906:- 4913:LEFT 4914:- 4921:UP 4922:- 4929:B 4930:- 4931:DOWN 4932:- 4933:A 4934:- 4941:LEFT 4942:- 4949:LEFT 4950:- 4957:LEFT 4958:- 4965:LEFT 4966:- 4973:LEFT 4974:- 4981:LEFT 4982:- 4989:LEFT 4990:- 4997:RIGHT 4998:- 5005:RIGHT 5006:- 5013:RIGHT 5014:- 5021:RIGHT 5022:- 5029:RIGHT 5030:- 5037:RIGHT 5038:- 5045:RIGHT 5046:- 5053:RIGHT 5054:- 5061:RIGHT 5062:- 5069:RIGHT 5070:- 5077:RIGHT 5078:- 5085:RIGHT 5086:- 5093:RIGHT 5094:- 5101:RIGHT 5102:- 5109:RIGHT 5110:- 5117:RIGHT 5118:- 5125:RIGHT 5126:- 5133:RIGHT 5134:- 5141:DOWN 5142:- 5149:RIGHT 5150:- 5157:DOWN 5158:- 5165:RIGHT 5166:- 5173:RIGHT 5174:- 5181:DOWN 5182:- 5189:LEFT 5190:- 5197:LEFT 5198:- 5205:LEFT 5206:- 5213:UP 5214:- 5221:UP 5222:- 5229:UP 5230:- 5237:LEFT 5238:- 5245:LEFT 5246:- 5253:LEFT 5254:- 5261:LEFT 5262:- 5269:LEFT 5270:- 5277:UP 5278:- 5285:UP 5286:- 5293:UP 5294:- 5301:UP 5302:- 5309:UP 5310:- 5317:UP 5318:- 5325:UP 5326:- 5333:UP 5334:- 5341:UP 5342:- 5349:UP 5350:- 5357:UP 5358:- 5365:RIGHT 5366:- 5373:RIGHT 5374:- 5381:UP 5382:- 5389:RIGHT 5390:- 5397:RIGHT 5398:- 5405:RIGHT 5406:- 5413:RIGHT 5414:- 5421:RIGHT 5422:- 5429:RIGHT 5430:- 5437:RIGHT 5438:- 5445:RIGHT 5446:- 5453:RIGHT 5454:- 5461:RIGHT 5462:- 5469:RIGHT 5470:- 5477:RIGHT 5478:- 5485:RIGHT 5486:- 5493:RIGHT 5494:- 5501:UP 5502:- 5509:UP 5510:- 5517:UP 5518:- 5525:UP 5526:- 5533:UP 5534:- 5541:LEFT 5542:- 5549:LEFT 5550:- 5557:UP 5558:- 5565:UP 5566:- 5573:LEFT 5574:- 5581:LEFT 5582:- 5589:LEFT 5590:- 5597:LEFT 5598:- 5605:LEFT 5606:- 5613:LEFT 5614:- 5621:LEFT 5622:- 5629:UP 5630:- 5637:A 5638:- 5670:RIGHT 5671:- 5678:RIGHT 5679:- 5686:RIGHT 5687:- 5694:DOWN 5695:- 5702:LEFT 5703:- 5710:LEFT 5711:- 5718:LEFT 5719:- 5726:DOWN 5727:- 5734:DOWN 5735:- 5742:DOWN 5743:- 5750:DOWN 5751:- 5758:DOWN 5759:- 5766:DOWN 5767:- 5774:DOWN 5775:- 5782:DOWN 5783:- 5790:DOWN 5791:- 5798:DOWN 5799:- 5806:DOWN 5807:- 5814:DOWN 5815:- 5822:LEFT 5823:- 5830:LEFT 5831:- 5838:LEFT 5839:- 5846:LEFT 5847:- 5854:LEFT 5855:- 5862:LEFT 5863:- 5870:UP 5871:- 5878:RIGHT 5879:- 5886:RIGHT 5887:- 5894:RIGHT 5895:- 5902:RIGHT 5903:- 5910:DOWN 5911:- 5918:RIGHT 5919:- 5926:DOWN 5927:- 5934:DOWN 5935:- 5942:DOWN 5943:- 5950:DOWN 5951:- 5958:DOWN 5959:- 5966:LEFT 5967:- 5974:LEFT 5975:- 5986:LEFT 5987:- 5994:DOWN 5995:- 6002:RIGHT 6003:- 6010:RIGHT 6011:- 6018:RIGHT 6019:- 6026:LEFT 6027:- 6034:LEFT 6035:- 6042:LEFT 6043:- 6050:LEFT 6051:- 6058:LEFT 6059:- 6066:LEFT 6067:- 6074:DOWN 6075:- 6082:RIGHT 6083:- 6090:RIGHT 6091:- 6098:RIGHT 6099:- 6106:RIGHT 6107:- 6114:UP 6115:- 6122:UP 6123:- 6130:UP 6131:- 6138:UP 6139:- 6146:UP 6147:- 6154:UP 6155:- 6162:UP 6163:- 6170:RIGHT 6171:- 6178:RIGHT 6179:- 6186:RIGHT 6187:- 6194:RIGHT 6195:- 6202:RIGHT 6203:- 6210:RIGHT 6211:- 6218:RIGHT 6219:- 6226:RIGHT 6227:- 6234:RIGHT 6235:- 6242:RIGHT 6243:- 6250:B 6251:- 6252:DOWN 6253:- 6254:A 6255:- 6262:DOWN 6263:- 6270:DOWN 6271:- 6278:DOWN 6279:- 6290:DOWN 6291:- 6298:DOWN 6299:- 6306:UP 6307:- 6314:UP 6315:- 6322:RIGHT 6323:- 6330:RIGHT 6331:- 6338:UP 6339:- 6346:RIGHT 6347:- 6354:RIGHT 6355:- 6362:RIGHT 6363:- 6370:RIGHT 6371:- 6378:RIGHT 6379:- 6386:RIGHT 6387:- 6394:RIGHT 6395:- 6402:RIGHT 6403:- 6414:RIGHT 6415:- 6422:UP 6423:- 6430:UP 6431:- 6438:RIGHT 6439:- 6446:RIGHT 6447:- 6454:RIGHT 6455:- 6462:RIGHT 6463:- 6470:DOWN 6471:- 6478:LEFT 6479:- 6486:LEFT 6487:- 6494:LEFT 6495:- 6502:LEFT 6503:- 6510:DOWN 6511:- 6518:LEFT 6519:- 6526:LEFT 6527:- 6534:LEFT 6535:- 6542:LEFT 6543:- 6550:LEFT 6551:- 6558:LEFT 6559:- 6566:LEFT 6567:- 6574:LEFT 6575:- 6582:LEFT 6583:- 6590:LEFT 6591:- 6598:LEFT 6599:- 6606:LEFT 6607:- 6614:UP 6615:- 6622:LEFT 6623:- 6630:LEFT 6631:- 6638:LEFT 6639:- 6646:LEFT 6647:- 6654:LEFT 6655:- 6662:LEFT 6663:- 6670:UP 6671:- 6678:UP 6679:- 6686:UP 6687:- 6694:UP 6695:- 6702:UP 6703:- 6710:UP 6711:- 6718:UP 6719:- 6726:UP 6727:- 6734:UP 6735:- 6742:UP 6743:- 6750:UP 6751:- 6758:UP 6759:- 6766:RIGHT 6767:- 6774:RIGHT 6775:- 6782:RIGHT 6783:- 6790:UP 6791:- 6798:RIGHT 6799:- 6806:RIGHT 6807:- 6814:RIGHT 6815:- 6822:RIGHT 6823:- 6830:RIGHT 6831:- 6838:RIGHT 6839:- 6846:RIGHT 6847:- 6854:RIGHT 6855:- 6862:RIGHT 6863:- 6870:RIGHT 6871:- 6878:DOWN 6879:- 6886:RIGHT 6887:- 6894:RIGHT 6895:- 6902:DOWN 6903:- 6910:DOWN 6911:- 6918:DOWN 6919:- 6926:DOWN 6927:- 6934:DOWN 6935:- 6946:DOWN 6947:- 6954:LEFT 6955:- 6962:LEFT 6963:- 6970:RIGHT 6971:- 6978:RIGHT 6979:- 6990:RIGHT 6991:- 6998:RIGHT 6999:- 7006:DOWN 7007:- 7014:DOWN 7015:- 7022:UP 7023:- 7030:B 7031:- 7032:DOWN 7033:- 7034:A 7035:- 7042:LEFT 7043:- 7050:B 7051:- 7052:DOWN 7053:- 7054:A 7055:- 7062:LEFT 7063:- 7074:UP 7075:- 7082:RIGHT 7083:- 7090:RIGHT 7091:- 7098:RIGHT 7099:- 7106:RIGHT 7107:- 7114:RIGHT 7115:- 7122:RIGHT 7123:- 7130:RIGHT 7131:- 7138:LEFT 7139:- 7146:LEFT 7147:- 7154:LEFT 7155:- 7162:LEFT 7163:- 7170:LEFT 7171:- 7178:LEFT 7179:- 7186:LEFT 7187:- 7194:LEFT 7195:- 7202:UP 7203:- 7210:UP 7211:- 7218:UP 7219:- 7226:UP 7227:- 7234:LEFT 7235:- 7242:LEFT 7243:- 7250:LEFT 7251:- 7258:LEFT 7259:- 7266:UP 7267:- 7274:LEFT 7275:- 7282:LEFT 7283:- 7290:LEFT 7291:- 7298:LEFT 7299:- 7306:LEFT 7307:- 7314:LEFT 7315:- 7322:LEFT 7323:- 7330:LEFT 7331:- 7338:LEFT 7339:- 7346:LEFT 7347:- 7354:LEFT 7355:- 7362:DOWN 7363:- 7370:DOWN 7371:- 7378:DOWN 7379:- 7386:DOWN 7387:- 7394:DOWN 7395:- 7402:DOWN 7403:- 7410:DOWN 7411:- 7418:DOWN 7419:- 7426:DOWN 7427:- 7434:DOWN 7435:- 7442:DOWN 7443:- 7450:DOWN 7451:- 7458:DOWN 7459:- 7466:RIGHT 7467:- 7474:RIGHT 7475:- 7482:RIGHT 7483:- 7490:RIGHT 7491:- 7498:RIGHT 7499:- 7506:RIGHT 7507:- 7514:RIGHT 7515:- 7522:RIGHT 7523:- 7530:RIGHT 7531:- 7538:RIGHT 7539:- 7546:RIGHT 7547:- 7554:DOWN 7555:- 7562:RIGHT 7563:- 7570:RIGHT 7571:- 7578:RIGHT 7579:- 7586:RIGHT 7587:- 7594:RIGHT 7595:- 7602:RIGHT 7603:- 7610:RIGHT 7611:- 7618:RIGHT 7619:- 7626:RIGHT 7627:- 7634:A 7635:- 7667:RIGHT 7668:- 7675:RIGHT 7676:- 7683:RIGHT 7684:- 7691:RIGHT 7692:- 7699:RIGHT 7700:- 7707:RIGHT 7708:- 7715:RIGHT 7716:- 7723:RIGHT 7724:- 7731:RIGHT 7732:- 7739:UP 7740:- 7747:UP 7748:- 7755:B 7756:- 7757:DOWN 7758:- 7759:A 7760:- 7767:RIGHT 7768:- 7775:RIGHT 7776:- 7783:RIGHT 7784:- 7791:RIGHT 7792:- 7799:RIGHT 7800:- 7811:RIGHT 7812:- 7819:DOWN 7820:- 7827:DOWN 7828:- 7835:LEFT 7836:- 7843:LEFT 7844:- 7851:LEFT 7852:- 7859:UP 7860:- 7867:UP 7868:- 7875:UP 7876:- 7883:UP 7884:- 7891:UP 7892:- 7899:UP 7900:- 7907:UP 7908:- 7915:UP 7916:- 7923:UP 7924:- 7931:UP 7932:- 7939:UP 7940:- 7947:UP 7948:- 7955:UP 7956:- 7963:UP 7964:- 7971:UP 7972:- 7979:RIGHT 7980:- 7987:LEFT 7988:- 7995:UP 7996:- 8003:UP 8004:- 8011:UP 8012:- 8019:UP 8020:- 8027:LEFT 8028:- 8035:LEFT 8036:- 8043:DOWN 8044:- 8051:DOWN 8052:- 8059:DOWN 8060:- 8067:DOWN 8068:- 8075:LEFT 8076:- 8083:LEFT 8084:- 8091:LEFT 8092:- 8099:LEFT 8100:- 8107:LEFT 8108:- 8115:LEFT 8116:- 8123:LEFT 8124:- 8131:LEFT 8132:- 8139:LEFT 8140:- 8147:LEFT 8148:- 8155:LEFT 8156:- 8163:LEFT 8164:- 8171:UP 8172:- 8179:UP 8180:- 8187:LEFT 8188:- 8195:LEFT 8196:- 8207:LEFT 8208:- 8215:LEFT 8216:- 8223:LEFT 8224:- 8235:LEFT 8236:- 8243:LEFT 8244:- 8251:B 8252:- 8253:A 8254:- 8261:LEFT 8262:- 8273:UP 8274:- 8281:B 8282:- 8283:A 8284:- 8291:UP 8292:- 8303:LEFT 8304:- 8319:RIGHT 8320:- 8327:RIGHT 8328:- 8335:RIGHT 8336:- 8343:RIGHT 8344:- 8351:RIGHT 8352:- 8359:RIGHT 8360:- 8367:RIGHT 8368:- 8375:DOWN 8376:- 8383:DOWN 8384:- 8391:RIGHT 8392:- 8399:RIGHT 8400:- 8407:RIGHT 8408:- 8415:RIGHT 8416:- 8423:RIGHT 8424:- 8431:RIGHT 8432:- 8439:RIGHT 8440:- 8447:RIGHT 8448:- 8455:RIGHT 8456:- 8463:RIGHT 8464:- 8471:RIGHT 8472:- 8479:DOWN 8480:- 8487:DOWN 8488:- 8495:DOWN 8496:- 8503:DOWN 8504:- 8511:DOWN 8512:- 8519:DOWN 8520:- 8527:DOWN 8528:- 8535:DOWN 8536:- 8543:DOWN 8544:- 8551:DOWN 8552:- 8559:DOWN 8560:- 8567:DOWN 8568:- 8575:DOWN 8576:- 8583:LEFT 8584:- 8591:LEFT 8592:- 8599:LEFT 8600:- 8607:DOWN 8608:- 8615:DOWN 8616:- 8623:LEFT 8624:- 8631:LEFT 8632:- 8639:LEFT 8640:- 8647:LEFT 8648:- 8655:LEFT 8656:- 8663:LEFT 8664:- 8675:LEFT 8676:- 8683:LEFT 8684:- 8691:LEFT 8692:- 8699:A 8700:- 8732:LEFT 8733:- 8740:LEFT 8741:- 8748:LEFT 8749:- 8756:LEFT 8757:- 8764:LEFT 8765:- 8772:LEFT 8773:- 8780:LEFT 8781:- 8788:LEFT 8789:- 8796:LEFT 8797:- 8804:LEFT 8805:- 8812:LEFT 8813:- 8820:LEFT 8821:- 8828:LEFT 8829:- 8836:LEFT 8837:- 8844:UP 8845:- 8852:LEFT 8853:- 8860:LEFT 8861:- 8868:LEFT 8869:- 8876:LEFT 8877:- 8884:LEFT 8885:- 8892:LEFT 8893:- 8900:UP 8901:- 8908:UP 8909:- 8916:UP 8917:- 8924:UP 8925:- 8932:UP 8933:- 8940:UP 8941:- 8948:UP 8949:- 8956:UP 8957:- 8964:UP 8965:- 8972:UP 8973:- 8980:UP 8981:- 8988:UP 8989:- 8996:UP 8997:- 9004:A 9005:- 9037:RIGHT 9038:- 9045:RIGHT 9046:- 9053:RIGHT 9054:- 9061:DOWN 9062:- 9069:RIGHT 9070:- 9077:RIGHT 9078:- 9085:RIGHT 9086:- 9093:RIGHT 9094:- 9101:RIGHT 9102:- 9109:RIGHT 9110:- 9117:DOWN 9118:- 9125:DOWN 9126:- 9133:DOWN 9134:- 9141:B 9142:- 9143:DOWN 9144:- 9145:A 9146:- 9153:DOWN 9154:- 9161:DOWN 9162:- 9169:LEFT 9170:- 9177:LEFT 9178:- 9185:LEFT 9186:- 9193:LEFT 9194:- 9201:LEFT 9202:- 9209:LEFT 9210:- 9217:LEFT 9218:- 9225:LEFT 9226:- 9233:DOWN 9234:- 9241:DOWN 9242:- 9249:LEFT 9250:- 9261:LEFT 9262:- 9269:LEFT 9270:- 9277:LEFT 9278:- 9285:LEFT 9286:- 9293:LEFT 9294:- 9301:LEFT 9302:- 9309:LEFT 9310:- 9317:LEFT 9318:- 9325:A 9326:- 9358:LEFT 9359:- 9366:LEFT 9367:- 9374:LEFT 9375:- 9382:LEFT 9383:- 9390:LEFT 9391:- 9398:LEFT 9399:- 9406:LEFT 9407:- 9414:LEFT 9415:- 9422:LEFT 9423:- 9430:LEFT 9431:- 9438:LEFT 9439:- 9446:UP 9447:- 9454:UP 9455:- 9462:UP 9463:- 9470:UP 9471:- 9478:RIGHT 9479:- 9486:RIGHT 9487:- 9494:RIGHT 9495:- 9502:RIGHT 9503:- 9510:RIGHT 9511:- 9518:UP 9519:- 9526:RIGHT 9527:- 9534:UP 9535:- 9542:UP 9543:- 9550:UP 9551:- 9558:UP 9559:- 9566:UP 9567:- 9574:UP 9575:- 9582:UP 9583:- 9590:RIGHT 9591:- 9598:RIGHT 9599:- 9606:UP 9607:- 9614:RIGHT 9615:- 9622:RIGHT 9623:- 9630:RIGHT 9631:- 9638:RIGHT 9639:- 9646:RIGHT 9647:- 9654:RIGHT 9655:- 9662:RIGHT 9663:- 9670:RIGHT 9671:- 9678:RIGHT 9679:- 9686:RIGHT 9687:- 9694:RIGHT 9695:- 9702:RIGHT 9703:- 9710:RIGHT 9711:- 9718:RIGHT 9719:- 9726:RIGHT 9727:- 9734:DOWN 9735:- 9742:DOWN 9743:- 9750:DOWN 9751:- 9758:DOWN 9759:- 9766:DOWN 9767:- 9774:DOWN 9775:- 9782:DOWN 9783:- 9790:DOWN 9791:- 9798:DOWN 9799:- 9806:DOWN 9807:- 9814:A 9815:- 9847:LEFT 9848:- 9855:LEFT 9856:- 9863:LEFT 9864:- 9871:LEFT 9872:- 9879:UP 9880:- 9887:UP 9888:- 9895:LEFT 9896:- 9903:LEFT 9904:- 9911:LEFT 9912:- 9919:LEFT 9920:- 9927:LEFT 9928:- 9935:LEFT 9936:- 9943:LEFT 9944:- 9951:LEFT 9952:- 9959:LEFT 9960:- 9967:LEFT 9968:- 9975:LEFT 9976:- 9983:LEFT 9984:- 9991:LEFT 9992:- 9999:LEFT 10000:- 10007:LEFT 10008:- 10015:LEFT 10016:- 10023:LEFT 10024:- 10031:LEFT 10032:- 10039:LEFT 10040:- 10047:LEFT 10048:- 10055:LEFT 10056:- 10063:LEFT 10064:- 10071:UP 10072:- 10079:UP 10080:- 10087:UP 10088:- 10095:UP 10096:- 10103:UP 10104:- 10111:UP 10112:- 10119:UP 10120:- 10127:UP 10128:- 10135:UP 10136:- 10143:A 10144:-
```
</details>

### The four playtest bugs, before and after

Each of these was run on commit `f90080e` (before) and on the current cart (after).

1. Potion at full health: `--keys "0:- 60:A 61:- 130:B 131:- 140:A 141:-" --ticks 150 --watch hp,potions`.
   Before: `hp 10, potions 0` (the potion was used for +0). After: `hp 10, potions 1`, the
   message line says "YOU ARE WHOLE. KEEP IT." and the menu shows POTION in gray.
2. Flask at 395 of 400 oil:
   `--keys "0:- 60:A 61:- 128:RIGHT 129:- 136:RIGHT 137:- 144:RIGHT 145:- 152:RIGHT 153:- 160:DOWN 161:- 200:B 201:- 210:DOWN 211:- 220:A 221:-" --ticks 230 --watch oil,flasks`.
   Before: `oil 399, flasks 0`. After: `oil 395, flasks 1`, "THE LANTERN IS NEARLY FULL."
   (A flask is now refused above 320 oil, where more than half of it would spill.)
3. "+1 HEART" under the floor number: `--input win.txt --ticks 3610 --text 3610` (the new
   win.txt; the playtester's was the old one at 3800). Before: `+1 HEAR` with "B3" drawn
   over it. After: `YOU FEEL HARDIER. +1 HEART` and `B3` side by side. The HUD now also
   leaves out the floor number whenever a message would run past x = 176.
4. The last message following you downstairs. Before: the playtester's hand-play script
   (in `notes/playtest/deepvault.md`) on commit `f90080e`, `--ticks 1360 --text 1360`,
   shows `c7: A FLASK OF LAMP OIL.` on B2. That script no longer fits the vault (B1 has one
   potion fewer, so the layout differs), so after the fix use win.txt's tokens before tick
   2080 followed by `2080:B 2081:- 2084:A 2085:- 2088:B 2089:- 2092:A 2093:-` (open the
   menu on the down stair, try the potion at full health, close it, take the stairs):
   `--ticks 2140 --text 2090,2140`. At 2090 on B1 the line says "YOU ARE WHOLE. KEEP IT.";
   at 2140 on B2 it shows only "B2" under the "FLOOR B2 / THE CISTERNS" banner.

### The bot that made these

The death and win scripts were recorded by this bot (`src/host/bot.js` `recordScript`): it
explores to the nearest unknown cell, picks up what it sees, fights what is next to it,
drinks at 4 HP, refills at 90 oil, and with the relic runs for the up stairs. Save it as
`out/deepvault-bot.mjs` and run `node out/deepvault-bot.mjs --title 200 --ticks 10400 --stop win --out win.txt`
(the win script; `--title 123 --ticks 2000 --careless --stop dead` gives the death script,
`--title 40 --ticks 10100 --stop dead` a death to the dark on B4 with the relic). Each state
change is logged with HP, oil, potions, flasks, the killer and `dark` (turns spent at 0 oil)
(`--careless` never drinks; `--stop dead|win|relic|floor3` stops holding buttons at that
point). Different `--title` ticks give different vaults.

<details><summary>out/deepvault-bot.mjs</summary>

```js
// A bot that plays Deepvault, to record input scripts that reach deep floors, the
// relic, the win and death. Usage:
//   node out/deepvault-bot.mjs [--title N] [--ticks N] [--careless] [--out file]
// Prints a summary and writes the input script.
import { readFileSync, writeFileSync } from 'node:fs'
import { recordScript } from '../src/host/bot.js'

const args = process.argv.slice(2)
const opt = (name, def) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : def
}
const TITLE = Number(opt('--title', 40))
const TICKS = Number(opt('--ticks', 20000))
const CARELESS = args.includes('--careless')     // never drinks potions: for death scripts
const STOP_AT = opt('--stop', null)               // 'dead' | 'win' | 'floorN' | 'relic'
const OUT = opt('--out', 'out/deepvault-script.txt')
const CART = readFileSync('games/deepvault.lantern', 'utf8')

const FW = 42, FH = 32
const MAP = 0x5000, VIS = 0x8000, OCC = 0x8A80, SEEN = 0x8FC0, ITEMS = 0xAA00
const DX = [1, -1, 0, 0], DY = [0, 0, 1, -1], NAMES = ['RIGHT', 'LEFT', 'DOWN', 'UP']

let queue = []          // pending button tokens, one per tick
let lastState = -1
let log = []
let finds = []
let stopTick = null
let release = false
let darkTurns = 0, lastTurn = -1

function bot({ tick, machine, read }) {
  const ram = machine.ram
  const state = read('state')
  const tn = read('turns')
  if (tn !== lastTurn) { if (read('oil') === 0 && read('flare_t') === 0) darkTurns++; lastTurn = tn }
  if (state !== lastState) {
    log.push(`${tick}: state ${lastState} -> ${state} floor B${read('cur') + 1} hp ${read('hp')} oil ${read('oil')} gold ${read('gold')} turns ${read('turns')} potions ${read('potions')} flasks ${read('flasks')} relic ${read('has_relic')} killer ${read('killer')} dark ${darkTurns}`)
    lastState = state
  }
  if (stopTick === null) {
    if (STOP_AT === 'dead' && state === 5) stopTick = tick
    if (STOP_AT === 'win' && state === 6) stopTick = tick
    if (STOP_AT === 'relic' && read('has_relic')) stopTick = tick
    if (STOP_AT && STOP_AT.startsWith('floor') && read('cur') + 1 === Number(STOP_AT.slice(5)) && state === 1) stopTick = tick
  }
  if (args.includes('--find') && state === 1 && tick % 4 === 0) {
    const cur0 = read('cur')
    for (let i = 0; i < 80; i++) {
      const k = read(`mons[${i}].kind`)
      if (k && read(`mons[${i}].fl`) === cur0) {
        const x = read(`mons[${i}].x`), y = read(`mons[${i}].y`)
        if (machine.ram[0x8000 + y * 42 + x]) {
          if (k === 6 && read(`mons[${i}].cd`) === 10) finds.push(`${tick} eye-charging`)
          if (k === 5) finds.push(`${tick} shade`)
          if (k === 3) finds.push(`${tick} ooze`)
          if (k === 2) finds.push(`${tick} bat`)
        }
      }
    }
  }
  if (stopTick !== null) return '-'
  if (queue.length) return queue.shift()
  if (release) { release = false; return '-' }
  if (state === 0) {
    if (tick === TITLE) return 'A'
    return '-'
  }
  if (state === 5 || state === 6) return '-'
  if (state !== 1) return '-'
  if (read('act_t') < 7 || read('freeze') > 0) return '-'

  const cur = read('cur'), px = read('px'), py = read('py')
  const fox = (cur % 3) * FW, foy = Math.floor(cur / 3) * FH
  const tileAt = (x, y) => (x < 0 || y < 0 || x >= FW || y >= FH) ? 1 : ram[MAP + (foy + y) * 128 + fox + x]
  const solid = (x, y) => { const t = tileAt(x, y); return t === 1 || t === 2 }
  const occ = (x, y) => ram[OCC + y * FW + x]
  const seen = (x, y) => ram[SEEN + cur * 1344 + y * FW + x]
  const item = (x, y) => ram[ITEMS + cur * 1344 + y * FW + x]
  const hp = read('hp'), oil = read('oil')

  const press = (b) => { release = true; return b }
  const useItem = (k) => {
    queue = ['-']
    for (let i = 0; i < k; i++) queue.push('DOWN', '-')
    queue.push('A', '-')
    return press('B')
  }
  if (!CARELESS && hp <= 4 && read('potions') > 0) return useItem(0)
  if (oil <= 90 && read('flasks') > 0) return useItem(1)
  // Several foes close and hurt: flare.
  let near = 0
  for (let y = py - 3; y <= py + 3; y++) for (let x = px - 3; x <= px + 3; x++) if (x >= 0 && y >= 0 && x < FW && y < FH && occ(x, y)) near++
  if (!CARELESS && near >= 2 && hp <= 6 && read('flares') > 0) return useItem(2)

  // Adjacent foe: hit it (with the relic, only if it stands in the way: run instead).
  for (let d = 0; d < 4 && !read('has_relic'); d++) {
    const nx = px + DX[d], ny = py + DY[d]
    if (nx >= 0 && ny >= 0 && nx < FW && ny < FH && occ(nx, ny)) return press(NAMES[d])
  }

  // Breadth-first search from the player over walkable cells (monsters count as walkable:
  // walking into one attacks it).
  const dist = new Int32Array(FW * FH).fill(-1)
  const first = new Int8Array(FW * FH).fill(-1)
  const q = [[px, py]]
  dist[py * FW + px] = 0
  for (let h = 0; h < q.length; h++) {
    const [x, y] = q[h]
    for (let d = 0; d < 4; d++) {
      const nx = x + DX[d], ny = y + DY[d]
      if (nx < 0 || ny < 0 || nx >= FW || ny >= FH) continue
      const n = ny * FW + nx
      if (dist[n] >= 0 || solid(nx, ny) || !seen(nx, ny)) continue
      dist[n] = dist[y * FW + x] + 1
      first[n] = first[y * FW + x] < 0 ? d : first[y * FW + x]
      q.push([nx, ny])
    }
  }
  const goTo = (x, y) => {
    const n = y * FW + x
    if (dist[n] > 0) return press(NAMES[first[n]])
    return null
  }
  const hasRelic = read('has_relic')
  const upx = read(`upx[${cur}]`), upy = read(`upy[${cur}]`)
  const dnx = read(`dnx[${cur}]`), dny = read(`dny[${cur}]`)
  if (hasRelic) {
    if (px === upx && py === upy) return press('A')
    const r = goTo(upx, upy)
    if (r) return r
  }
  // Nearest item.
  let best = null
  for (const [x, y] of q) if (item(x, y) && (best === null || dist[y * FW + x] < dist[best[1] * FW + best[0]])) best = [x, y]
  if (best && dist[best[1] * FW + best[0]] < 30) return goTo(best[0], best[1])
  // Nearest frontier.
  let front = null
  if (oil > 120 || read('flasks') > 0 || cur === 4 || !(cur < 4 && seen(dnx, dny))) {
    for (const [x, y] of q) {
      let open = false
      for (let d = 0; d < 4; d++) {
        const nx = x + DX[d], ny = y + DY[d]
        if (nx >= 0 && ny >= 0 && nx < FW && ny < FH && !seen(nx, ny)) open = true
      }
      if (open) { front = [x, y]; break }
    }
  }
  const stairsSeen = cur < 4 && seen(dnx, dny) && dist[dny * FW + dnx] >= 0
  if (front && !(stairsSeen && read('turns') > 260 * (cur + 1))) return goTo(front[0], front[1])
  if (best) return goTo(best[0], best[1])
  if (stairsSeen) {
    if (px === dnx && py === dny) return press('A')
    return goTo(dnx, dny)
  }
  const t0 = tileAt(px, py)
  if (t0 >= 6) { for (let d = 0; d < 4; d++) if (!solid(px + DX[d], py + DY[d]) && !occ(px + DX[d], py + DY[d])) return press(NAMES[d]) }
  return press('A')   // wait
}

const { script, machine } = recordScript(CART, bot, { ticks: TICKS })
const read = (n) => machine.ram
for (const l of log) console.log(l)
if (finds.length) console.log('FINDS', [...new Set(finds)].slice(0, 400).join(', '))
console.log('end tick', TICKS, 'stopTick', stopTick, 'script tokens', script.split(' ').length)
writeFileSync(OUT, script + '\n')
console.log('wrote', OUT)
```
</details>

## Changes after playtest

The playtest (`notes/playtest/deepvault.md`, cart `f90080e`) said ship after small fixes.
What was done with each item:

**Bugs — all four fixed** (scripts and before/after values above):

1. Potion at full health: refused, no turn taken, gray in the menu with "YOU ARE ALREADY WHOLE".
2. Flask at a nearly full lantern: refused above 320 of 400 oil, gray with "LANTERN NEARLY FULL".
3. "+1 HEART" under the floor number: now "YOU FEEL HARDIER. +1 HEART" (26 characters), and
   the HUD drops the floor number whenever any message would run into it.
4. Stale message on the next floor: `enter_floor` clears the message line; each floor opens
   with its banner and name. The new game's own line ("THE RELIC WAITS ON B5.") is said
   after entering.

**Improvements, in the playtester's order:**

1. *Give darkness teeth* — done. At 0 oil (and no flare) you stop healing and lose 1 HP every
   12 turns ("THE DARK GNAWS AT YOU.", purple sparks, "DARK" blinking in the HUD, a sound when
   the light goes out); the killer reads "SLAIN BY THE DARK". The pause screen says "NO OIL:
   THE DARK BITES". Healing (1 HP / 24 turns) now costs oil, so waiting is no longer free.
   I tried slower healing too (every 30 and 40 turns): the bot then escaped 1 and 0 vaults
   of 12, so healing stayed at 24. Bot sweep with the final cart (12 vaults, titles 40-999):
   cautious bot 5 escapes, 7 deaths, 3 of them in the dark (two on the climb with the relic);
   careless bot 1 escape. Before the change the dark never killed anyone.
2. *Do not waste items* — done (bugs 1 and 2).
3. *Fit "+1 HEART"* — done (bug 3).
4. *Clear the message line on the stairs* — done (bug 4).
5. *Redraw the down stairs* — done: steps narrowing into a black hole (the up stair's family,
   turned over), and the pulsing orange frame that made it look like a crate is replaced by a
   yellow chevron bobbing over it, pointing in.
6. *Lighten the bat* — done: lavender and mist (3, 4) instead of dusk and lavender (2, 3).
7. *Tighten supplies* — done in part: one potion per floor instead of one or two. No carry cap
   (a cap would leave potions on the floor and make the bot, and players, walk back and forth
   over them). A careful player still ends B4 with 3-5 potions; with the dark biting, flasks
   and the oil they buy are now the scarcer thing.
8. *Lengthen the escape song* — done: song 2 is eight order rows (12.8 s), with two new
   melody patterns (6, 7), a walking bass (45) and a drum roll into the loop (46).
9. *Say "BUMP TO FIGHT"* — done in play rather than on the title (no room on the title's
   two lines): the first time a foe wakes in your light, the message line says "WALK INTO
   FOES TO FIGHT."; the pause screen says it too.
10. *Small things* — the win sun is one solid disc with an orange rim; at low health only
    the hearts you still have blink, pale, instead of all going empty; healing is described
    in the design paragraph and the globals table.

**Left as they were, and why:**

- *Busy floating numbers* (several numbers and "!" in one tile): they still stack upwards
  in a short column during a fight. It reads, and thinning them would hide damage you took.
- *Holding a direction into a monster keeps attacking* (the playtester lost 2 HP without
  noticing): that is the hold-to-walk rule applied to bumps, and the hurt flash and number
  show each hit. Left alone.
- *Supplies on the way down for a careful player* are still a little generous (see 7).

Checked after the changes: `lantern verify` meets the bar (3,600 demo ticks, 100% frames,
peak 33.3%); the profile of the 10,300-tick escape averages 8.6% of the budget, peak 34.7%
on tick 7646, no lag; `lantern sound` has no warnings.
