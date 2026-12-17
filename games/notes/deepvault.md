# Deepvault — notes for the playtester

## The design in a paragraph

A turn-based descent through five generated floors of a sunken vault. You carry a lantern
and see only what it lights; everything it has touched stays on the map in the cold
colours of memory. Each step, bump-attack, wait or item use is one turn, and then every
monster on the floor acts. Lamp oil burns one drop a turn and the light shrinks with it
(radius 7 when full, 4 when nearly empty, 2 when out), so oil is the clock. The deepest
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
| `oil` | 0-400; `flare_t` turns of flare light left |
| `potions`, `flasks`, `flares`, `gold`, `blade` (0 dagger, 1 sword, 2 vaultblade) | inventory |
| `has_relic`, `won`, `turns`, `killer` (kind that killed you) | run state |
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

## Input scripts

Run them with `node src/cli/lantern.js run games/deepvault.lantern --keys "..."` (or
`--input FILE` for the long ones; paste the line into a file).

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
`--ticks 300 --shot 100,140,240` (100: first room under the floor banner; 140: items
menu on LAMP OIL; 240: pause).

Mid-game: the cart's own demo (`--demo`): an ooze wakes and is fought at tick 476 (the
poster), rats, potions and oil on B1, down to B2 at tick 2272, a flare picked up there.
`--demo --ticks 2400 --strip 200:2400:100`.

Death (a bot that never drinks its potions; killed by an ooze on B1 at tick 1208):
`--input death.txt --ticks 1400 --shot 1390`

<details><summary>death.txt</summary>

```input
0:- 260:A 261:- 283:UP 284:- 291:LEFT 292:- 299:LEFT 300:- 307:DOWN 308:- 315:DOWN 316:- 323:RIGHT 324:- 331:RIGHT 332:- 339:RIGHT 340:- 347:UP 348:- 355:RIGHT 356:- 363:RIGHT 364:- 371:RIGHT 372:- 379:RIGHT 380:- 387:RIGHT 388:- 395:RIGHT 396:- 403:UP 404:- 411:UP 412:- 419:UP 420:- 427:UP 428:- 435:DOWN 436:- 443:DOWN 444:- 451:DOWN 452:- 459:DOWN 460:- 467:DOWN 468:- 475:DOWN 476:- 483:DOWN 484:- 491:DOWN 492:- 499:LEFT 500:- 507:LEFT 508:- 515:LEFT 516:- 523:LEFT 524:- 531:LEFT 532:- 543:LEFT 544:- 551:DOWN 552:- 559:DOWN 560:- 567:LEFT 568:- 575:LEFT 576:- 583:LEFT 584:- 591:LEFT 592:- 599:LEFT 600:- 607:LEFT 608:- 615:LEFT 616:- 623:LEFT 624:- 631:LEFT 632:- 639:UP 640:- 647:DOWN 648:- 655:RIGHT 656:- 663:RIGHT 664:- 671:RIGHT 672:- 679:RIGHT 680:- 687:RIGHT 688:- 695:UP 696:- 703:UP 704:- 711:UP 712:- 719:UP 720:- 727:UP 728:- 735:UP 736:- 743:UP 744:- 751:UP 752:- 759:UP 760:- 767:UP 768:- 775:UP 776:- 783:LEFT 784:- 791:LEFT 792:- 799:LEFT 800:- 807:LEFT 808:- 815:LEFT 816:- 827:LEFT 828:- 835:LEFT 836:- 843:UP 844:- 851:UP 852:- 859:LEFT 860:- 867:LEFT 868:- 875:LEFT 876:- 883:LEFT 884:- 891:LEFT 892:- 899:DOWN 900:- 907:RIGHT 908:- 915:RIGHT 916:- 923:RIGHT 924:- 931:RIGHT 932:- 939:RIGHT 940:- 947:RIGHT 948:- 955:RIGHT 956:- 963:DOWN 964:- 971:DOWN 972:- 979:DOWN 980:- 987:DOWN 988:- 995:RIGHT 996:- 1003:DOWN 1004:- 1011:DOWN 1012:- 1019:RIGHT 1020:- 1027:RIGHT 1028:- 1035:RIGHT 1036:- 1043:RIGHT 1044:- 1051:RIGHT 1052:- 1059:RIGHT 1060:- 1067:DOWN 1068:- 1075:DOWN 1076:- 1083:DOWN 1084:- 1091:RIGHT 1092:- 1099:RIGHT 1100:- 1107:RIGHT 1108:- 1115:RIGHT 1116:- 1123:RIGHT 1124:- 1131:RIGHT 1132:- 1139:RIGHT 1140:- 1147:RIGHT 1148:- 1155:RIGHT 1156:- 1163:RIGHT 1164:- 1171:RIGHT 1172:- 1179:RIGHT 1180:- 1187:RIGHT 1188:- 1199:RIGHT 1200:- 1207:RIGHT 1208:-
```
</details>

Escape (a bot that plays the whole game, then leaves by the daylight stair at tick 11298;
the win screen from then on): `--input win.txt --ticks 11500 --shot 11440`. Arrivals:
B2 at tick 2272, B3 3749, B4 5728, B5 7521 (relic taken there), then back up: B4
9682, B3 10211, B2 10588, B1 10989.

<details><summary>win.txt</summary>

```input
0:- 200:A 201:- 223:DOWN 224:- 231:RIGHT 232:- 239:RIGHT 240:- 247:UP 248:- 255:UP 256:- 263:LEFT 264:- 271:LEFT 272:- 279:LEFT 280:- 287:LEFT 288:- 295:LEFT 296:- 303:DOWN 304:- 311:DOWN 312:- 319:DOWN 320:- 327:DOWN 328:- 335:DOWN 336:- 343:DOWN 344:- 351:DOWN 352:- 359:RIGHT 360:- 367:RIGHT 368:- 375:RIGHT 376:- 383:UP 384:- 391:UP 392:- 399:DOWN 400:- 407:DOWN 408:- 415:DOWN 416:- 423:DOWN 424:- 431:DOWN 432:- 439:RIGHT 440:- 447:RIGHT 448:- 455:RIGHT 456:- 463:RIGHT 464:- 471:RIGHT 472:- 479:DOWN 480:- 487:DOWN 488:- 499:RIGHT 500:- 507:RIGHT 508:- 515:RIGHT 516:- 523:RIGHT 524:- 531:UP 532:- 539:UP 540:- 547:UP 548:- 555:UP 556:- 563:UP 564:- 571:UP 572:- 579:UP 580:- 587:UP 588:- 595:RIGHT 596:- 603:RIGHT 604:- 611:RIGHT 612:- 619:RIGHT 620:- 627:RIGHT 628:- 639:RIGHT 640:- 647:RIGHT 648:- 655:DOWN 656:- 663:LEFT 664:- 671:LEFT 672:- 679:UP 680:- 687:LEFT 688:- 699:LEFT 700:- 707:LEFT 708:- 715:LEFT 716:- 723:DOWN 724:- 731:DOWN 732:- 739:DOWN 740:- 747:RIGHT 748:- 755:RIGHT 756:- 763:RIGHT 764:- 771:RIGHT 772:- 779:RIGHT 780:- 787:RIGHT 788:- 795:RIGHT 796:- 803:RIGHT 804:- 811:RIGHT 812:- 819:RIGHT 820:- 827:RIGHT 828:- 835:RIGHT 836:- 843:RIGHT 844:- 851:RIGHT 852:- 859:RIGHT 860:- 867:RIGHT 868:- 875:RIGHT 876:- 883:RIGHT 884:- 891:RIGHT 892:- 899:RIGHT 900:- 911:RIGHT 912:- 919:RIGHT 920:- 927:LEFT 928:- 935:DOWN 936:- 943:DOWN 944:- 951:DOWN 952:- 959:DOWN 960:- 967:DOWN 968:- 975:DOWN 976:- 983:LEFT 984:- 991:LEFT 992:- 999:LEFT 1000:- 1007:LEFT 1008:- 1015:UP 1016:- 1023:RIGHT 1024:- 1031:RIGHT 1032:- 1039:RIGHT 1040:- 1047:UP 1048:- 1055:UP 1056:- 1063:UP 1064:- 1071:UP 1072:- 1079:LEFT 1080:- 1087:LEFT 1088:- 1095:LEFT 1096:- 1103:LEFT 1104:- 1111:UP 1112:- 1119:UP 1120:- 1127:UP 1128:- 1135:UP 1136:- 1143:UP 1144:- 1151:UP 1152:- 1159:UP 1160:- 1167:UP 1168:- 1175:UP 1176:- 1183:RIGHT 1184:- 1191:RIGHT 1192:- 1199:RIGHT 1200:- 1207:UP 1208:- 1215:UP 1216:- 1223:LEFT 1224:- 1231:LEFT 1232:- 1239:LEFT 1240:- 1247:DOWN 1248:- 1255:DOWN 1256:- 1263:DOWN 1264:- 1271:DOWN 1272:- 1279:DOWN 1280:- 1287:DOWN 1288:- 1295:DOWN 1296:- 1303:DOWN 1304:- 1311:DOWN 1312:- 1319:DOWN 1320:- 1327:LEFT 1328:- 1335:LEFT 1336:- 1343:LEFT 1344:- 1351:LEFT 1352:- 1359:LEFT 1360:- 1367:LEFT 1368:- 1375:LEFT 1376:- 1383:LEFT 1384:- 1391:LEFT 1392:- 1399:LEFT 1400:- 1407:LEFT 1408:- 1415:LEFT 1416:- 1423:LEFT 1424:- 1431:LEFT 1432:- 1439:LEFT 1440:- 1447:LEFT 1448:- 1455:LEFT 1456:- 1463:LEFT 1464:- 1471:LEFT 1472:- 1479:LEFT 1480:- 1487:LEFT 1488:- 1495:UP 1496:- 1503:UP 1504:- 1511:UP 1512:- 1519:UP 1520:- 1527:UP 1528:- 1535:UP 1536:- 1543:UP 1544:- 1551:UP 1552:- 1559:UP 1560:- 1567:UP 1568:- 1575:UP 1576:- 1583:RIGHT 1584:- 1591:RIGHT 1592:- 1599:RIGHT 1600:- 1607:RIGHT 1608:- 1615:RIGHT 1616:- 1623:UP 1624:- 1631:UP 1632:- 1639:RIGHT 1640:- 1647:RIGHT 1648:- 1655:RIGHT 1656:- 1663:RIGHT 1664:- 1671:RIGHT 1672:- 1679:RIGHT 1680:- 1687:RIGHT 1688:- 1695:RIGHT 1696:- 1703:RIGHT 1704:- 1711:UP 1712:- 1719:UP 1720:- 1727:UP 1728:- 1735:LEFT 1736:- 1743:LEFT 1744:- 1751:LEFT 1752:- 1759:LEFT 1760:- 1767:LEFT 1768:- 1775:LEFT 1776:- 1783:DOWN 1784:- 1791:DOWN 1792:- 1799:DOWN 1800:- 1807:LEFT 1808:- 1815:LEFT 1816:- 1823:LEFT 1824:- 1831:LEFT 1832:- 1839:LEFT 1840:- 1847:LEFT 1848:- 1855:LEFT 1856:- 1863:LEFT 1864:- 1871:DOWN 1872:- 1879:DOWN 1880:- 1887:DOWN 1888:- 1895:DOWN 1896:- 1903:DOWN 1904:- 1911:DOWN 1912:- 1919:DOWN 1920:- 1927:DOWN 1928:- 1935:DOWN 1936:- 1943:DOWN 1944:- 1951:DOWN 1952:- 1959:DOWN 1960:- 1967:DOWN 1968:- 1975:RIGHT 1976:- 1983:RIGHT 1984:- 1991:RIGHT 1992:- 1999:RIGHT 2000:- 2007:RIGHT 2008:- 2015:RIGHT 2016:- 2023:RIGHT 2024:- 2031:RIGHT 2032:- 2039:RIGHT 2040:- 2047:RIGHT 2048:- 2055:RIGHT 2056:- 2063:RIGHT 2064:- 2071:RIGHT 2072:- 2079:RIGHT 2080:- 2087:RIGHT 2088:- 2095:RIGHT 2096:- 2103:RIGHT 2104:- 2111:RIGHT 2112:- 2119:RIGHT 2120:- 2127:RIGHT 2128:- 2135:RIGHT 2136:- 2143:RIGHT 2144:- 2151:RIGHT 2152:- 2159:RIGHT 2160:- 2167:RIGHT 2168:- 2175:RIGHT 2176:- 2183:DOWN 2184:- 2191:DOWN 2192:- 2199:DOWN 2200:- 2207:DOWN 2208:- 2215:DOWN 2216:- 2223:DOWN 2224:- 2231:DOWN 2232:- 2239:A 2240:- 2272:UP 2273:- 2280:LEFT 2281:- 2288:LEFT 2289:- 2296:UP 2297:- 2304:LEFT 2305:- 2312:LEFT 2313:- 2320:DOWN 2321:- 2328:DOWN 2329:- 2336:LEFT 2337:- 2344:LEFT 2345:- 2352:LEFT 2353:- 2360:LEFT 2361:- 2368:LEFT 2369:- 2376:DOWN 2377:- 2384:DOWN 2385:- 2392:DOWN 2393:- 2400:DOWN 2401:- 2408:DOWN 2409:- 2416:DOWN 2417:- 2424:DOWN 2425:- 2432:DOWN 2433:- 2440:DOWN 2441:- 2448:DOWN 2449:- 2456:DOWN 2457:- 2464:LEFT 2465:- 2472:LEFT 2473:- 2480:LEFT 2481:- 2488:DOWN 2489:- 2496:DOWN 2497:- 2504:DOWN 2505:- 2512:RIGHT 2513:- 2520:RIGHT 2521:- 2528:RIGHT 2529:- 2536:DOWN 2537:- 2544:DOWN 2545:- 2552:DOWN 2553:- 2560:RIGHT 2561:- 2568:RIGHT 2569:- 2576:RIGHT 2577:- 2584:RIGHT 2585:- 2592:RIGHT 2593:- 2600:UP 2601:- 2608:UP 2609:- 2616:UP 2617:- 2624:UP 2625:- 2632:UP 2633:- 2640:UP 2641:- 2648:UP 2649:- 2656:UP 2657:- 2664:UP 2665:- 2672:UP 2673:- 2680:RIGHT 2681:- 2688:UP 2689:- 2696:UP 2697:- 2704:LEFT 2705:- 2712:LEFT 2713:- 2720:LEFT 2721:- 2728:LEFT 2729:- 2736:LEFT 2737:- 2744:LEFT 2745:- 2752:B 2753:- 2754:DOWN 2755:- 2756:A 2757:- 2764:DOWN 2765:- 2772:DOWN 2773:- 2780:DOWN 2781:- 2788:LEFT 2789:- 2796:LEFT 2797:- 2804:LEFT 2805:- 2812:LEFT 2813:- 2820:LEFT 2821:- 2828:LEFT 2829:- 2836:LEFT 2837:- 2844:LEFT 2845:- 2856:UP 2857:- 2864:UP 2865:- 2876:LEFT 2877:- 2884:LEFT 2885:- 2892:LEFT 2893:- 2904:DOWN 2905:- 2912:LEFT 2913:- 2920:LEFT 2921:- 2928:LEFT 2929:- 2936:UP 2937:- 2944:LEFT 2945:- 2952:LEFT 2953:- 2960:LEFT 2961:- 2968:LEFT 2969:- 2976:LEFT 2977:- 2984:LEFT 2985:- 2992:UP 2993:- 3000:UP 3001:- 3008:UP 3009:- 3016:UP 3017:- 3028:UP 3029:- 3036:UP 3037:- 3044:RIGHT 3045:- 3052:RIGHT 3053:- 3060:RIGHT 3061:- 3068:DOWN 3069:- 3076:DOWN 3077:- 3084:DOWN 3085:- 3092:DOWN 3093:- 3100:DOWN 3101:- 3108:RIGHT 3109:- 3116:RIGHT 3117:- 3124:RIGHT 3125:- 3132:RIGHT 3133:- 3140:RIGHT 3141:- 3148:RIGHT 3149:- 3156:RIGHT 3157:- 3164:RIGHT 3165:- 3172:UP 3173:- 3180:UP 3181:- 3188:UP 3189:- 3196:UP 3197:- 3204:UP 3205:- 3212:LEFT 3213:- 3220:RIGHT 3221:- 3228:DOWN 3229:- 3236:DOWN 3237:- 3244:DOWN 3245:- 3252:DOWN 3253:- 3260:DOWN 3261:- 3268:RIGHT 3269:- 3276:RIGHT 3277:- 3284:RIGHT 3285:- 3292:RIGHT 3293:- 3300:RIGHT 3301:- 3308:RIGHT 3309:- 3316:DOWN 3317:- 3324:DOWN 3325:- 3332:DOWN 3333:- 3340:DOWN 3341:- 3348:DOWN 3349:- 3356:DOWN 3357:- 3364:DOWN 3365:- 3372:DOWN 3373:- 3380:DOWN 3381:- 3388:LEFT 3389:- 3396:LEFT 3397:- 3404:LEFT 3405:- 3412:LEFT 3413:- 3420:LEFT 3421:- 3428:LEFT 3429:- 3436:LEFT 3437:- 3444:LEFT 3445:- 3452:LEFT 3453:- 3460:RIGHT 3461:- 3468:RIGHT 3469:- 3476:RIGHT 3477:- 3484:RIGHT 3485:- 3492:RIGHT 3493:- 3500:RIGHT 3501:- 3508:RIGHT 3509:- 3516:RIGHT 3517:- 3524:RIGHT 3525:- 3532:DOWN 3533:- 3540:DOWN 3541:- 3548:DOWN 3549:- 3556:DOWN 3557:- 3564:DOWN 3565:- 3572:DOWN 3573:- 3580:LEFT 3581:- 3588:DOWN 3589:- 3596:RIGHT 3597:- 3604:RIGHT 3605:- 3612:UP 3613:- 3620:UP 3621:- 3628:RIGHT 3629:- 3636:RIGHT 3637:- 3644:RIGHT 3645:- 3652:RIGHT 3653:- 3660:RIGHT 3661:- 3668:RIGHT 3669:- 3676:RIGHT 3677:- 3684:RIGHT 3685:- 3692:RIGHT 3693:- 3700:RIGHT 3701:- 3708:RIGHT 3709:- 3716:A 3717:- 3749:RIGHT 3750:- 3757:UP 3758:- 3765:RIGHT 3766:- 3773:RIGHT 3774:- 3781:RIGHT 3782:- 3789:RIGHT 3790:- 3797:RIGHT 3798:- 3805:RIGHT 3806:- 3813:RIGHT 3814:- 3821:RIGHT 3822:- 3829:RIGHT 3830:- 3837:RIGHT 3838:- 3845:RIGHT 3846:- 3853:RIGHT 3854:- 3861:RIGHT 3862:- 3869:RIGHT 3870:- 3877:RIGHT 3878:- 3885:UP 3886:- 3893:UP 3894:- 3901:RIGHT 3902:- 3909:RIGHT 3910:- 3917:RIGHT 3918:- 3925:RIGHT 3926:- 3933:RIGHT 3934:- 3941:RIGHT 3942:- 3949:RIGHT 3950:- 3957:RIGHT 3958:- 3965:RIGHT 3966:- 3977:RIGHT 3978:- 3985:RIGHT 3986:- 3993:UP 3994:- 4001:LEFT 4002:- 4009:LEFT 4010:- 4017:DOWN 4018:- 4025:LEFT 4026:- 4033:LEFT 4034:- 4041:LEFT 4042:- 4049:LEFT 4050:- 4057:LEFT 4058:- 4065:LEFT 4066:- 4073:LEFT 4074:- 4081:LEFT 4082:- 4089:B 4090:- 4091:DOWN 4092:- 4093:A 4094:- 4101:LEFT 4102:- 4109:LEFT 4110:- 4117:LEFT 4118:- 4125:LEFT 4126:- 4133:LEFT 4134:- 4141:LEFT 4142:- 4149:UP 4150:- 4157:UP 4158:- 4165:UP 4166:- 4173:UP 4174:- 4181:UP 4182:- 4189:UP 4190:- 4197:LEFT 4198:- 4205:RIGHT 4206:- 4213:RIGHT 4214:- 4221:RIGHT 4222:- 4229:RIGHT 4230:- 4237:LEFT 4238:- 4245:LEFT 4246:- 4253:LEFT 4254:- 4261:LEFT 4262:- 4269:LEFT 4270:- 4277:LEFT 4278:- 4285:UP 4286:- 4293:UP 4294:- 4301:UP 4302:- 4309:UP 4310:- 4317:UP 4318:- 4325:UP 4326:- 4333:LEFT 4334:- 4345:LEFT 4346:- 4353:RIGHT 4354:- 4361:LEFT 4362:- 4369:UP 4370:- 4377:RIGHT 4378:- 4389:UP 4390:- 4397:UP 4398:- 4409:UP 4410:- 4417:LEFT 4418:- 4425:LEFT 4426:- 4433:LEFT 4434:- 4441:LEFT 4442:- 4449:LEFT 4450:- 4457:LEFT 4458:- 4465:LEFT 4466:- 4473:LEFT 4474:- 4481:LEFT 4482:- 4489:LEFT 4490:- 4497:RIGHT 4498:- 4505:RIGHT 4506:- 4513:DOWN 4514:- 4521:DOWN 4522:- 4529:DOWN 4530:- 4537:DOWN 4538:- 4545:DOWN 4546:- 4553:DOWN 4554:- 4561:RIGHT 4562:- 4569:DOWN 4570:- 4577:DOWN 4578:- 4585:RIGHT 4586:- 4593:UP 4594:- 4605:LEFT 4606:- 4613:UP 4614:- 4621:UP 4622:- 4629:UP 4630:- 4637:UP 4638:- 4645:UP 4646:- 4653:RIGHT 4654:- 4661:RIGHT 4662:- 4669:RIGHT 4670:- 4677:UP 4678:- 4685:UP 4686:- 4693:UP 4694:- 4701:RIGHT 4702:- 4709:RIGHT 4710:- 4717:RIGHT 4718:- 4725:RIGHT 4726:- 4733:RIGHT 4734:- 4741:RIGHT 4742:- 4749:RIGHT 4750:- 4757:DOWN 4758:- 4765:DOWN 4766:- 4773:DOWN 4774:- 4781:DOWN 4782:- 4789:DOWN 4790:- 4797:DOWN 4798:- 4805:RIGHT 4806:- 4813:RIGHT 4814:- 4821:RIGHT 4822:- 4829:DOWN 4830:- 4837:DOWN 4838:- 4845:DOWN 4846:- 4853:DOWN 4854:- 4861:DOWN 4862:- 4869:DOWN 4870:- 4877:DOWN 4878:- 4885:DOWN 4886:- 4893:RIGHT 4894:- 4901:RIGHT 4902:- 4909:RIGHT 4910:- 4917:RIGHT 4918:- 4925:RIGHT 4926:- 4933:UP 4934:- 4941:UP 4942:- 4949:UP 4950:- 4957:UP 4958:- 4965:UP 4966:- 4973:UP 4974:- 4981:UP 4982:- 4989:UP 4990:- 4997:UP 4998:- 5005:RIGHT 5006:- 5013:RIGHT 5014:- 5021:RIGHT 5022:- 5033:RIGHT 5034:- 5041:RIGHT 5042:- 5049:B 5050:- 5051:A 5052:- 5059:RIGHT 5060:- 5071:RIGHT 5072:- 5079:UP 5080:- 5087:UP 5088:- 5095:RIGHT 5096:- 5103:RIGHT 5104:- 5111:RIGHT 5112:- 5119:RIGHT 5120:- 5127:RIGHT 5128:- 5135:RIGHT 5136:- 5143:RIGHT 5144:- 5151:LEFT 5152:- 5163:RIGHT 5164:- 5171:LEFT 5172:- 5179:LEFT 5180:- 5187:LEFT 5188:- 5195:LEFT 5196:- 5203:LEFT 5204:- 5211:LEFT 5212:- 5219:LEFT 5220:- 5227:LEFT 5228:- 5235:DOWN 5236:- 5243:DOWN 5244:- 5251:LEFT 5252:- 5259:LEFT 5260:- 5267:LEFT 5268:- 5275:DOWN 5276:- 5283:DOWN 5284:- 5291:DOWN 5292:- 5299:DOWN 5300:- 5307:DOWN 5308:- 5315:DOWN 5316:- 5323:DOWN 5324:- 5331:DOWN 5332:- 5339:DOWN 5340:- 5347:LEFT 5348:- 5355:LEFT 5356:- 5363:LEFT 5364:- 5371:LEFT 5372:- 5379:LEFT 5380:- 5387:UP 5388:- 5395:UP 5396:- 5403:B 5404:- 5405:DOWN 5406:- 5407:A 5408:- 5415:UP 5416:- 5423:UP 5424:- 5431:UP 5432:- 5439:UP 5440:- 5447:LEFT 5448:- 5455:LEFT 5456:- 5463:LEFT 5464:- 5471:UP 5472:- 5479:UP 5480:- 5487:UP 5488:- 5495:UP 5496:- 5503:UP 5504:- 5511:UP 5512:- 5519:LEFT 5520:- 5527:LEFT 5528:- 5535:UP 5536:- 5543:UP 5544:- 5551:LEFT 5552:- 5559:LEFT 5560:- 5567:LEFT 5568:- 5575:LEFT 5576:- 5583:LEFT 5584:- 5591:LEFT 5592:- 5599:LEFT 5600:- 5607:LEFT 5608:- 5615:DOWN 5616:- 5623:DOWN 5624:- 5631:DOWN 5632:- 5639:DOWN 5640:- 5647:DOWN 5648:- 5655:DOWN 5656:- 5663:RIGHT 5664:- 5671:RIGHT 5672:- 5679:DOWN 5680:- 5687:DOWN 5688:- 5695:A 5696:- 5728:RIGHT 5729:- 5736:RIGHT 5737:- 5744:DOWN 5745:- 5752:DOWN 5753:- 5760:LEFT 5761:- 5768:LEFT 5769:- 5776:LEFT 5777:- 5784:DOWN 5785:- 5792:DOWN 5793:- 5800:DOWN 5801:- 5808:DOWN 5809:- 5816:LEFT 5817:- 5824:LEFT 5825:- 5832:LEFT 5833:- 5840:DOWN 5841:- 5848:DOWN 5849:- 5856:DOWN 5857:- 5864:RIGHT 5865:- 5872:RIGHT 5873:- 5880:RIGHT 5881:- 5888:UP 5889:- 5896:UP 5897:- 5904:UP 5905:- 5912:UP 5913:- 5920:UP 5921:- 5928:UP 5929:- 5936:UP 5937:- 5944:LEFT 5945:- 5952:UP 5953:- 5960:UP 5961:- 5968:LEFT 5969:- 5976:LEFT 5977:- 5984:LEFT 5985:- 5992:LEFT 5993:- 6000:LEFT 6001:- 6008:LEFT 6009:- 6016:LEFT 6017:- 6024:LEFT 6025:- 6032:LEFT 6033:- 6040:LEFT 6041:- 6048:LEFT 6049:- 6056:LEFT 6057:- 6064:LEFT 6065:- 6072:LEFT 6073:- 6080:LEFT 6081:- 6088:LEFT 6089:- 6096:LEFT 6097:- 6104:LEFT 6105:- 6112:UP 6113:- 6120:UP 6121:- 6128:LEFT 6129:- 6136:DOWN 6137:- 6144:DOWN 6145:- 6152:LEFT 6153:- 6160:LEFT 6161:- 6168:DOWN 6169:- 6176:DOWN 6177:- 6184:DOWN 6185:- 6192:DOWN 6193:- 6200:DOWN 6201:- 6208:DOWN 6209:- 6216:DOWN 6217:- 6224:RIGHT 6225:- 6232:RIGHT 6233:- 6240:DOWN 6241:- 6248:DOWN 6249:- 6256:RIGHT 6257:- 6264:RIGHT 6265:- 6272:RIGHT 6273:- 6280:LEFT 6281:- 6288:RIGHT 6289:- 6296:LEFT 6297:- 6308:RIGHT 6309:- 6316:RIGHT 6317:- 6324:RIGHT 6325:- 6332:RIGHT 6333:- 6340:RIGHT 6341:- 6348:RIGHT 6349:- 6356:RIGHT 6357:- 6364:DOWN 6365:- 6372:RIGHT 6373:- 6380:RIGHT 6381:- 6388:UP 6389:- 6396:UP 6397:- 6404:UP 6405:- 6412:LEFT 6413:- 6420:LEFT 6421:- 6428:DOWN 6429:- 6436:DOWN 6437:- 6444:DOWN 6445:- 6452:DOWN 6453:- 6460:DOWN 6461:- 6468:DOWN 6469:- 6476:DOWN 6477:- 6484:DOWN 6485:- 6492:DOWN 6493:- 6500:DOWN 6501:- 6508:DOWN 6509:- 6516:RIGHT 6517:- 6524:RIGHT 6525:- 6536:RIGHT 6537:- 6544:RIGHT 6545:- 6552:RIGHT 6553:- 6560:RIGHT 6561:- 6572:LEFT 6573:- 6580:LEFT 6581:- 6588:LEFT 6589:- 6596:DOWN 6597:- 6604:LEFT 6605:- 6612:LEFT 6613:- 6620:LEFT 6621:- 6628:LEFT 6629:- 6636:LEFT 6637:- 6644:LEFT 6645:- 6652:LEFT 6653:- 6664:LEFT 6665:- 6672:LEFT 6673:- 6680:LEFT 6681:- 6688:LEFT 6689:- 6696:B 6697:- 6698:DOWN 6699:- 6700:A 6701:- 6708:LEFT 6709:- 6720:RIGHT 6721:- 6732:LEFT 6733:- 6740:LEFT 6741:- 6748:LEFT 6749:- 6756:LEFT 6757:- 6764:LEFT 6765:- 6772:LEFT 6773:- 6780:LEFT 6781:- 6788:LEFT 6789:- 6796:RIGHT 6797:- 6804:RIGHT 6805:- 6812:RIGHT 6813:- 6820:RIGHT 6821:- 6828:RIGHT 6829:- 6836:RIGHT 6837:- 6844:RIGHT 6845:- 6852:RIGHT 6853:- 6860:RIGHT 6861:- 6868:RIGHT 6869:- 6880:RIGHT 6881:- 6888:UP 6889:- 6896:UP 6897:- 6904:UP 6905:- 6912:UP 6913:- 6920:UP 6921:- 6928:UP 6929:- 6936:UP 6937:- 6944:UP 6945:- 6952:UP 6953:- 6960:UP 6961:- 6968:LEFT 6969:- 6976:LEFT 6977:- 6984:LEFT 6985:- 6992:LEFT 6993:- 7000:LEFT 7001:- 7008:LEFT 7009:- 7016:LEFT 7017:- 7024:LEFT 7025:- 7032:LEFT 7033:- 7040:LEFT 7041:- 7048:LEFT 7049:- 7056:UP 7057:- 7064:UP 7065:- 7072:B 7073:- 7074:DOWN 7075:- 7076:A 7077:- 7084:UP 7085:- 7092:UP 7093:- 7100:UP 7101:- 7108:RIGHT 7109:- 7116:UP 7117:- 7124:RIGHT 7125:- 7132:UP 7133:- 7140:LEFT 7141:- 7148:LEFT 7149:- 7156:DOWN 7157:- 7164:DOWN 7165:- 7172:DOWN 7173:- 7180:DOWN 7181:- 7192:DOWN 7193:- 7200:DOWN 7201:- 7208:DOWN 7209:- 7216:DOWN 7217:- 7224:RIGHT 7225:- 7232:RIGHT 7233:- 7240:RIGHT 7241:- 7248:RIGHT 7249:- 7256:RIGHT 7257:- 7264:RIGHT 7265:- 7272:RIGHT 7273:- 7280:RIGHT 7281:- 7288:RIGHT 7289:- 7296:RIGHT 7297:- 7304:RIGHT 7305:- 7312:RIGHT 7313:- 7320:RIGHT 7321:- 7328:RIGHT 7329:- 7336:RIGHT 7337:- 7344:RIGHT 7345:- 7352:RIGHT 7353:- 7360:RIGHT 7361:- 7368:RIGHT 7369:- 7376:DOWN 7377:- 7384:DOWN 7385:- 7392:DOWN 7393:- 7400:DOWN 7401:- 7408:DOWN 7409:- 7416:DOWN 7417:- 7424:DOWN 7425:- 7432:DOWN 7433:- 7440:DOWN 7441:- 7448:RIGHT 7449:- 7456:RIGHT 7457:- 7464:RIGHT 7465:- 7472:RIGHT 7473:- 7480:RIGHT 7481:- 7488:A 7489:- 7521:LEFT 7522:- 7529:LEFT 7530:- 7537:UP 7538:- 7545:DOWN 7546:- 7553:DOWN 7554:- 7561:DOWN 7562:- 7569:DOWN 7570:- 7577:LEFT 7578:- 7585:LEFT 7586:- 7593:LEFT 7594:- 7601:LEFT 7602:- 7609:LEFT 7610:- 7617:LEFT 7618:- 7625:LEFT 7626:- 7633:DOWN 7634:- 7641:LEFT 7642:- 7649:LEFT 7650:- 7657:LEFT 7658:- 7665:LEFT 7666:- 7673:LEFT 7674:- 7681:UP 7682:- 7689:UP 7690:- 7701:UP 7702:- 7709:RIGHT 7710:- 7717:RIGHT 7718:- 7725:UP 7726:- 7733:UP 7734:- 7741:UP 7742:- 7749:UP 7750:- 7757:UP 7758:- 7765:UP 7766:- 7773:UP 7774:- 7781:UP 7782:- 7789:UP 7790:- 7797:RIGHT 7798:- 7805:RIGHT 7806:- 7813:RIGHT 7814:- 7821:LEFT 7822:- 7829:LEFT 7830:- 7837:LEFT 7838:- 7845:DOWN 7846:- 7853:DOWN 7854:- 7861:DOWN 7862:- 7869:DOWN 7870:- 7877:DOWN 7878:- 7885:DOWN 7886:- 7893:RIGHT 7894:- 7901:RIGHT 7902:- 7909:RIGHT 7910:- 7917:DOWN 7918:- 7925:DOWN 7926:- 7933:DOWN 7934:- 7941:RIGHT 7942:- 7949:RIGHT 7950:- 7957:RIGHT 7958:- 7965:RIGHT 7966:- 7973:RIGHT 7974:- 7981:RIGHT 7982:- 7989:RIGHT 7990:- 7997:RIGHT 7998:- 8005:RIGHT 8006:- 8013:UP 8014:- 8021:RIGHT 8022:- 8029:UP 8030:- 8037:UP 8038:- 8045:RIGHT 8046:- 8053:RIGHT 8054:- 8061:RIGHT 8062:- 8069:RIGHT 8070:- 8077:RIGHT 8078:- 8085:RIGHT 8086:- 8093:RIGHT 8094:- 8105:LEFT 8106:- 8113:B 8114:- 8115:A 8116:- 8123:B 8124:- 8125:DOWN 8126:- 8127:DOWN 8128:- 8129:A 8130:- 8137:B 8138:- 8139:DOWN 8140:- 8141:DOWN 8142:- 8143:A 8144:- 8151:B 8152:- 8153:DOWN 8154:- 8155:DOWN 8156:- 8157:A 8158:- 8165:LEFT 8166:- 8177:DOWN 8178:- 8185:DOWN 8186:- 8197:LEFT 8198:- 8205:LEFT 8206:- 8213:LEFT 8214:- 8221:LEFT 8222:- 8229:LEFT 8230:- 8237:LEFT 8238:- 8245:UP 8246:- 8253:UP 8254:- 8261:UP 8262:- 8269:UP 8270:- 8277:UP 8278:- 8285:UP 8286:- 8293:UP 8294:- 8301:UP 8302:- 8309:UP 8310:- 8317:UP 8318:- 8325:RIGHT 8326:- 8333:RIGHT 8334:- 8341:RIGHT 8342:- 8349:RIGHT 8350:- 8357:UP 8358:- 8365:DOWN 8366:- 8377:RIGHT 8378:- 8385:RIGHT 8386:- 8393:RIGHT 8394:- 8401:RIGHT 8402:- 8409:RIGHT 8410:- 8417:RIGHT 8418:- 8425:DOWN 8426:- 8433:B 8434:- 8435:DOWN 8436:- 8437:A 8438:- 8445:RIGHT 8446:- 8453:RIGHT 8454:- 8461:LEFT 8462:- 8469:LEFT 8470:- 8477:DOWN 8478:- 8485:DOWN 8486:- 8493:RIGHT 8494:- 8501:RIGHT 8502:- 8509:RIGHT 8510:- 8517:RIGHT 8518:- 8525:RIGHT 8526:- 8533:UP 8534:- 8541:RIGHT 8542:- 8549:RIGHT 8550:- 8557:UP 8558:- 8565:DOWN 8566:- 8573:DOWN 8574:- 8581:DOWN 8582:- 8589:DOWN 8590:- 8597:DOWN 8598:- 8605:DOWN 8606:- 8613:DOWN 8614:- 8621:DOWN 8622:- 8629:DOWN 8630:- 8637:DOWN 8638:- 8645:DOWN 8646:- 8653:UP 8654:- 8661:UP 8662:- 8669:UP 8670:- 8677:UP 8678:- 8685:UP 8686:- 8693:UP 8694:- 8701:UP 8702:- 8709:LEFT 8710:- 8717:LEFT 8718:- 8725:LEFT 8726:- 8733:UP 8734:- 8741:UP 8742:- 8749:LEFT 8750:- 8757:LEFT 8758:- 8765:LEFT 8766:- 8773:LEFT 8774:- 8781:UP 8782:- 8789:UP 8790:- 8797:RIGHT 8798:- 8805:RIGHT 8806:- 8813:UP 8814:- 8821:UP 8822:- 8829:UP 8830:- 8837:UP 8838:- 8845:UP 8846:- 8853:UP 8854:- 8861:UP 8862:- 8869:UP 8870:- 8877:UP 8878:- 8885:RIGHT 8886:- 8893:UP 8894:- 8901:UP 8902:- 8909:UP 8910:- 8917:LEFT 8918:- 8925:LEFT 8926:- 8933:LEFT 8934:- 8941:LEFT 8942:- 8949:DOWN 8950:- 8957:DOWN 8958:- 8965:DOWN 8966:- 8973:DOWN 8974:- 8981:LEFT 8982:- 8989:LEFT 8990:- 8997:LEFT 8998:- 9005:LEFT 9006:- 9013:LEFT 9014:- 9021:LEFT 9022:- 9029:LEFT 9030:- 9037:LEFT 9038:- 9045:LEFT 9046:- 9053:LEFT 9054:- 9061:LEFT 9062:- 9069:LEFT 9070:- 9077:LEFT 9078:- 9089:LEFT 9090:- 9097:B 9098:- 9099:A 9100:- 9107:LEFT 9108:- 9115:B 9116:- 9117:A 9118:- 9125:LEFT 9126:- 9137:LEFT 9138:- 9145:LEFT 9146:- 9157:LEFT 9158:- 9165:LEFT 9166:- 9173:LEFT 9174:- 9185:LEFT 9186:- 9193:LEFT 9194:- 9201:B 9202:- 9203:A 9204:- 9211:UP 9212:- 9219:B 9220:- 9221:A 9222:- 9229:LEFT 9230:- 9241:LEFT 9242:- 9257:RIGHT 9258:- 9265:RIGHT 9266:- 9273:RIGHT 9274:- 9281:RIGHT 9282:- 9289:RIGHT 9290:- 9297:RIGHT 9298:- 9305:RIGHT 9306:- 9313:RIGHT 9314:- 9321:RIGHT 9322:- 9329:RIGHT 9330:- 9337:RIGHT 9338:- 9345:RIGHT 9346:- 9353:RIGHT 9354:- 9361:RIGHT 9362:- 9369:RIGHT 9370:- 9377:RIGHT 9378:- 9385:RIGHT 9386:- 9393:RIGHT 9394:- 9401:RIGHT 9402:- 9409:DOWN 9410:- 9417:DOWN 9418:- 9425:DOWN 9426:- 9433:DOWN 9434:- 9441:DOWN 9442:- 9449:DOWN 9450:- 9457:DOWN 9458:- 9465:DOWN 9466:- 9473:LEFT 9474:- 9481:LEFT 9482:- 9489:LEFT 9490:- 9497:LEFT 9498:- 9505:LEFT 9506:- 9513:LEFT 9514:- 9521:LEFT 9522:- 9529:LEFT 9530:- 9537:LEFT 9538:- 9545:LEFT 9546:- 9553:LEFT 9554:- 9561:LEFT 9562:- 9569:DOWN 9570:- 9577:DOWN 9578:- 9585:DOWN 9586:- 9593:DOWN 9594:- 9601:DOWN 9602:- 9609:DOWN 9610:- 9617:DOWN 9618:- 9625:DOWN 9626:- 9633:DOWN 9634:- 9641:DOWN 9642:- 9649:A 9650:- 9682:LEFT 9683:- 9690:LEFT 9691:- 9698:LEFT 9699:- 9706:LEFT 9707:- 9714:LEFT 9715:- 9722:UP 9723:- 9730:UP 9731:- 9738:UP 9739:- 9750:UP 9751:- 9758:UP 9759:- 9766:UP 9767:- 9774:UP 9775:- 9782:UP 9783:- 9790:B 9791:- 9792:DOWN 9793:- 9794:A 9795:- 9802:LEFT 9803:- 9810:LEFT 9811:- 9818:UP 9819:- 9826:UP 9827:- 9834:LEFT 9835:- 9842:LEFT 9843:- 9850:LEFT 9851:- 9858:LEFT 9859:- 9866:LEFT 9867:- 9874:LEFT 9875:- 9882:LEFT 9883:- 9890:LEFT 9891:- 9898:LEFT 9899:- 9906:LEFT 9907:- 9914:LEFT 9915:- 9922:UP 9923:- 9930:UP 9931:- 9938:UP 9939:- 9946:UP 9947:- 9954:UP 9955:- 9962:UP 9963:- 9970:UP 9971:- 9978:UP 9979:- 9986:UP 9987:- 9994:RIGHT 9995:- 10002:RIGHT 10003:- 10010:RIGHT 10011:- 10018:RIGHT 10019:- 10026:RIGHT 10027:- 10034:RIGHT 10035:- 10042:RIGHT 10043:- 10050:RIGHT 10051:- 10058:RIGHT 10059:- 10066:RIGHT 10067:- 10074:RIGHT 10075:- 10082:RIGHT 10083:- 10090:RIGHT 10091:- 10098:RIGHT 10099:- 10106:RIGHT 10107:- 10114:RIGHT 10115:- 10122:RIGHT 10123:- 10130:RIGHT 10131:- 10138:RIGHT 10139:- 10146:RIGHT 10147:- 10154:RIGHT 10155:- 10162:RIGHT 10163:- 10170:RIGHT 10171:- 10178:A 10179:- 10211:LEFT 10212:- 10219:LEFT 10220:- 10227:UP 10228:- 10235:UP 10236:- 10243:UP 10244:- 10251:UP 10252:- 10259:UP 10260:- 10267:RIGHT 10268:- 10275:RIGHT 10276:- 10283:RIGHT 10284:- 10291:UP 10292:- 10299:UP 10300:- 10307:UP 10308:- 10315:RIGHT 10316:- 10323:RIGHT 10324:- 10331:RIGHT 10332:- 10339:RIGHT 10340:- 10347:RIGHT 10348:- 10355:RIGHT 10356:- 10363:RIGHT 10364:- 10371:DOWN 10372:- 10379:DOWN 10380:- 10387:DOWN 10388:- 10395:DOWN 10396:- 10403:DOWN 10404:- 10411:DOWN 10412:- 10419:DOWN 10420:- 10427:DOWN 10428:- 10435:DOWN 10436:- 10443:DOWN 10444:- 10451:DOWN 10452:- 10459:DOWN 10460:- 10467:DOWN 10468:- 10475:DOWN 10476:- 10483:DOWN 10484:- 10491:DOWN 10492:- 10499:LEFT 10500:- 10507:LEFT 10508:- 10515:LEFT 10516:- 10523:LEFT 10524:- 10531:LEFT 10532:- 10539:LEFT 10540:- 10547:DOWN 10548:- 10555:A 10556:- 10588:LEFT 10589:- 10596:LEFT 10597:- 10604:LEFT 10605:- 10612:LEFT 10613:- 10620:LEFT 10621:- 10628:LEFT 10629:- 10636:LEFT 10637:- 10648:LEFT 10649:- 10656:LEFT 10657:- 10664:LEFT 10665:- 10672:LEFT 10673:- 10680:LEFT 10681:- 10688:LEFT 10689:- 10696:UP 10697:- 10704:UP 10705:- 10712:UP 10713:- 10724:UP 10725:- 10732:UP 10733:- 10740:UP 10741:- 10748:UP 10749:- 10756:UP 10757:- 10764:UP 10765:- 10772:UP 10773:- 10780:UP 10781:- 10788:UP 10789:- 10796:UP 10797:- 10804:UP 10805:- 10812:UP 10813:- 10820:UP 10821:- 10828:UP 10829:- 10836:UP 10837:- 10844:UP 10845:- 10852:UP 10853:- 10860:UP 10861:- 10868:UP 10869:- 10876:UP 10877:- 10884:RIGHT 10885:- 10892:RIGHT 10893:- 10900:RIGHT 10901:- 10908:RIGHT 10909:- 10916:RIGHT 10917:- 10924:RIGHT 10925:- 10932:RIGHT 10933:- 10940:RIGHT 10941:- 10948:RIGHT 10949:- 10956:A 10957:- 10989:LEFT 10990:- 10997:LEFT 10998:- 11005:LEFT 11006:- 11013:LEFT 11014:- 11021:UP 11022:- 11029:UP 11030:- 11037:LEFT 11038:- 11045:LEFT 11046:- 11053:LEFT 11054:- 11061:LEFT 11062:- 11069:LEFT 11070:- 11077:LEFT 11078:- 11085:LEFT 11086:- 11093:LEFT 11094:- 11101:LEFT 11102:- 11109:LEFT 11110:- 11117:LEFT 11118:- 11125:LEFT 11126:- 11133:LEFT 11134:- 11141:LEFT 11142:- 11149:LEFT 11150:- 11157:LEFT 11158:- 11165:LEFT 11166:- 11173:LEFT 11174:- 11181:B 11182:- 11183:DOWN 11184:- 11185:A 11186:- 11193:LEFT 11194:- 11201:LEFT 11202:- 11209:LEFT 11210:- 11217:LEFT 11218:- 11225:UP 11226:- 11233:UP 11234:- 11241:UP 11242:- 11249:UP 11250:- 11257:UP 11258:- 11265:UP 11266:- 11273:UP 11274:- 11281:UP 11282:- 11289:UP 11290:- 11297:A 11298:-
```
</details>

### The bot that made these

The death and win scripts were recorded by this bot (`src/host/bot.js` `recordScript`): it
explores to the nearest unknown cell, picks up what it sees, fights what is next to it,
drinks at 4 HP, refills at 90 oil, and with the relic runs for the up stairs. Save it as
`out/deepvault-bot.mjs` and run `node out/deepvault-bot.mjs --title 200 --ticks 12000` (the win script; `--title 260 --careless --stop dead` gives the death script)
(`--careless` never drinks; `--stop dead|win|relic|floor3` stops holding buttons at that
point). Different `--title` ticks give different vaults.

<details><summary>out/deepvault-bot.mjs</summary>

```js
// A bot that plays Deepvault, to record input scripts that reach deep floors, the
// relic, the win and death. Usage:
//   node out/games/deepvault/bot.mjs [--title N] [--ticks N] [--careless] [--out file]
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

function bot({ tick, machine, read }) {
  const ram = machine.ram
  const state = read('state')
  if (state !== lastState) {
    log.push(`${tick}: state ${lastState} -> ${state} floor B${read('cur') + 1} hp ${read('hp')} oil ${read('oil')} gold ${read('gold')} turns ${read('turns')}`)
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
