# Hollow Golf: notes

Generated from sources in `out/games/hollow-golf/` (not committed): `code.wick`, `holes.txt`,
`sprites.txt`, `sound.txt` and `header.txt`, which `build.mjs` assembles into
`games/hollow-golf.lantern` (`START_HOLE=n node out/games/hollow-golf/build.mjs` writes a test
cart that starts at hole n). Edit the cart directly if those scratch files are gone. The hole
maps are also written as ASCII comments in the cart's `== map ==` section.

## Design

Nine holes of mini golf in a walled, moonlit hollow, seen from above on one screen each. The
ball is a 2.5 px circle. It moves in sub-steps of 1 px or less and resolves contacts against
box tiles and 45-degree half tiles, so banks off angled stone behave like real geometry. It
also hits round toadstool bumpers (which kick the ball and light up), retracting blade gates
and a turning timber bar. Grass has rolling drag. Sand drags harder (about four times the
power to roll the same distance) but a firm putt gets out. Slope tiles push the ball, and
marching arrows show which way. Water costs a stroke ("+1" rises from the splash) and puts the
ball back where it was struck. The cup captures a slow ball, pulls in one that is passing
close, and lips out a fast one (deterministically).

The aim guide is a fixed-length dotted line (72 px, then 20 px after one bounce off stone). It
is traced with the same contact test the physics uses, for the whole ball rather than its
centre, so it bounces where the ball would and stops with a ghost ball where the ball would
meet a toadstool, the gate or the bar. Its length never changes; its colour shows the power
being charged.

The holes escalate: a straight first putt (the aim starts on the cup: a tutorial), a dog-leg,
a bank shot round a long wall, a toadstool field, a hillside of slopes, a pond with a one-tile
bridge (the tee is off the bridge's line), a wall with a timed gate in its door, a spinning
bar, and a final island green behind a gate. Total par is 26. After the eighth shot on a hole
the ball is picked up and scores 9. Each hole ends on a scorecard with a BEST row (per-hole
bests from earlier rounds). The round ends on a final card that saves the best round,
per-hole bests, the number of rounds and aces.

## Controls

- LEFT / RIGHT: aim. A tap turns about 0.7 degrees; holding accelerates the sweep.
- Hold A: charge the power meter (top right). Release A to putt.
  - Charging ping-pongs between 0 and full, so holding too long comes back down.
  - A release below 0.08 power (a press of 4 ticks or less) is not a putt and costs nothing;
    "HOLD A" shows over the ball.
- B while charging: cancel the shot ("B CANCEL" shows under the meter while charging).
- START: pause (RESUME / QUIT ROUND), chosen with UP/DOWN and A. Pausing while charging puts
  the putter down (the charge is cancelled, no stroke).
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
| `best_hole[9]` | per-hole bests (save slots 1-9) |
| `rounds`, `aces` | saved in slots 10 and 11 |
| `ball_x`, `ball_y`, `ball_vx`, `ball_vy` | ball position (screen pixels) and velocity, fix |
| `aim`, `power` | aim in turns (0 = right, 0.25 = down); power 0..1 |
| `paused`, `pause_sel` | pause menu open; 0 RESUME, 1 QUIT ROUND |
| `whiff_t` | ticks left of the "HOLD A" hint after a too-short press |
| `flag_left` | the flag stands left of the cup on this hole (a toadstool is on its right) |

## Input scripts

All of these were run with `node src/cli/lantern.js run games/hollow-golf.lantern ...` on the
current cart and the result was checked (watched globals and screenshots).

**Title** (any tick before 40): `--keys "0:-" --ticks 120 --shot 110`

**Hole 1 hole-in-one, ace banner and first scorecard** (sinks at 245, banner at 275, the A at
330 brings the scorecard from about 340):

```
0:- 40:A 41:- 64:A 65:- 160:A 191:- 330:A 331:-
```

**A newcomer's first hole** (a tap that is not a putt and shows HOLD A at 200, a short putt at
300, a longer one at 420 that drops for PAR at about 520; hole 2 from about 800):

```
0:- 60:A 62:- 200:A 202:- 300:A 318:- 420:A 446:- 560:A 562:- 700:A 702:- 760:A 763:- 900:A 901:-
```

**Pause menu** (open at 100, cursor on QUIT ROUND at 110, back on RESUME at 130, resumed at 140):

```
0:- 40:A 41:- 64:A 65:- 100:START 101:- 110:DOWN 111:- 130:UP 131:- 140:A 141:-
```

**Picked up** (eight short putts on hole 1, each a 6-tick press; the PICKED UP banner shows
from about 430, `hole_score` = 9):

```
0:- 40:A 41:- 64:A 65:- 90:A 96:- 135:A 141:- 180:A 186:- 225:A 231:- 270:A 276:- 315:A 321:- 360:A 366:- 405:A 411:-
```

**Mid-game**: the header `demo` (`--demo`). It is the bot in `out/games/hollow-golf/bot.mjs`
(`--holes 9 --noise 0.6 --seed 7`) playing with human-like aim and power noise: 1 2 3 2 3 1 1
2 5, 20 strokes. It is on hole 4 (Toadstools) from about 1420, on hole 8 (the whirligig)
from about 3190 and on the final card from about 4530. The poster, tick 1724, is the birdie
on Toadstools with the lantern lit.

**Splash on Moon Pond** (the demo up to hole 6, then the opening aim at the cup with a
30-tick charge): the ball goes in at about 2535 ("+1" rises), and from about 2585 it is
back on the tee with `strokes` = 2.

```
0:- 40:A 41:- 64:A 65:- 66:RIGHT 93:- 94:RIGHT 95:- 96:RIGHT 97:- 98:RIGHT 99:- 100:RIGHT 101:- 102:RIGHT 103:- 104:RIGHT 105:- 106:RIGHT 107:- 108:RIGHT 109:- 110:RIGHT 111:- 112:RIGHT 113:- 114:RIGHT 115:- 116:RIGHT 117:- 122:A 160:- 272:A 273:- 314:A 315:- 338:A 339:- 340:RIGHT 361:- 362:RIGHT 363:- 364:RIGHT 365:- 366:RIGHT 367:- 368:RIGHT 369:- 370:RIGHT 371:- 372:RIGHT 373:- 374:RIGHT 375:- 376:RIGHT 377:- 378:RIGHT 379:- 380:RIGHT 381:- 382:RIGHT 383:- 384:RIGHT 385:- 390:A 436:- 535:LEFT 536:- 537:LEFT 538:- 539:LEFT 540:- 541:LEFT 542:- 543:LEFT 544:- 545:LEFT 546:- 547:RIGHT 548:- 553:A 580:- 658:A 659:- 700:A 701:- 724:A 725:- 726:RIGHT 777:- 778:RIGHT 779:- 780:RIGHT 781:- 782:RIGHT 783:- 784:RIGHT 785:- 786:RIGHT 787:- 788:RIGHT 789:- 790:RIGHT 791:- 792:RIGHT 793:- 794:RIGHT 795:- 796:RIGHT 797:- 798:RIGHT 799:- 800:RIGHT 801:- 806:A 852:- 959:LEFT 994:- 995:LEFT 996:- 997:LEFT 998:- 999:LEFT 1000:- 1001:LEFT 1002:- 1003:LEFT 1004:- 1005:LEFT 1006:- 1007:LEFT 1008:- 1009:LEFT 1010:- 1011:LEFT 1012:- 1013:LEFT 1014:- 1019:A 1065:- 1156:LEFT 1216:- 1217:LEFT 1218:- 1219:LEFT 1220:- 1221:LEFT 1222:- 1223:LEFT 1224:- 1225:LEFT 1226:- 1227:LEFT 1228:- 1229:LEFT 1230:- 1231:LEFT 1232:- 1233:LEFT 1234:- 1235:LEFT 1236:- 1237:LEFT 1238:- 1239:LEFT 1240:- 1241:LEFT 1242:- 1247:A 1279:- 1366:A 1367:- 1408:A 1409:- 1432:A 1433:- 1435:RIGHT 1436:- 1437:RIGHT 1438:- 1443:A 1478:- 1600:LEFT 1601:- 1602:LEFT 1603:- 1604:RIGHT 1605:- 1610:A 1645:- 1770:A 1771:- 1812:A 1813:- 1836:A 1837:- 1838:LEFT 1873:- 1874:LEFT 1875:- 1876:LEFT 1877:- 1878:LEFT 1879:- 1880:LEFT 1881:- 1882:LEFT 1883:- 1884:LEFT 1885:- 1886:LEFT 1887:- 1888:LEFT 1889:- 1890:LEFT 1891:- 1892:LEFT 1893:- 1894:LEFT 1895:- 1896:LEFT 1897:- 1898:LEFT 1899:- 1904:A 1950:- 2037:LEFT 2068:- 2069:LEFT 2070:- 2071:LEFT 2072:- 2073:LEFT 2074:- 2075:LEFT 2076:- 2077:LEFT 2078:- 2079:LEFT 2080:- 2081:LEFT 2082:- 2083:LEFT 2084:- 2085:LEFT 2086:- 2087:LEFT 2088:- 2089:LEFT 2090:- 2091:LEFT 2092:- 2093:RIGHT 2094:- 2095:RIGHT 2096:- 2101:A 2130:- 2194:RIGHT 2259:- 2260:RIGHT 2261:- 2262:RIGHT 2263:- 2264:RIGHT 2265:- 2266:RIGHT 2267:- 2268:RIGHT 2269:- 2270:RIGHT 2271:- 2272:RIGHT 2273:- 2274:RIGHT 2275:- 2276:RIGHT 2277:- 2278:RIGHT 2279:- 2280:RIGHT 2281:- 2282:RIGHT 2283:- 2288:A 2318:- 2407:A 2408:- 2449:A 2450:- 2473:A 2474:- 2490:A 2520:-
```

**Win: a full round to the final card and back to the title** (the demo plus one A; the
final card is on screen from about 4530 with UNDER PAR!, 20 (-6), NEW BEST ROUND!; with
`--save FILE` slot 0 then holds 20; after the A at 4640 the title shows BEST ROUND 20 (-6)):

```
0:- 40:A 41:- 64:A 65:- 66:RIGHT 93:- 94:RIGHT 95:- 96:RIGHT 97:- 98:RIGHT 99:- 100:RIGHT 101:- 102:RIGHT 103:- 104:RIGHT 105:- 106:RIGHT 107:- 108:RIGHT 109:- 110:RIGHT 111:- 112:RIGHT 113:- 114:RIGHT 115:- 116:RIGHT 117:- 122:A 160:- 272:A 273:- 314:A 315:- 338:A 339:- 340:RIGHT 361:- 362:RIGHT 363:- 364:RIGHT 365:- 366:RIGHT 367:- 368:RIGHT 369:- 370:RIGHT 371:- 372:RIGHT 373:- 374:RIGHT 375:- 376:RIGHT 377:- 378:RIGHT 379:- 380:RIGHT 381:- 382:RIGHT 383:- 384:RIGHT 385:- 390:A 436:- 535:LEFT 536:- 537:LEFT 538:- 539:LEFT 540:- 541:LEFT 542:- 543:LEFT 544:- 545:LEFT 546:- 547:RIGHT 548:- 553:A 580:- 658:A 659:- 700:A 701:- 724:A 725:- 726:RIGHT 777:- 778:RIGHT 779:- 780:RIGHT 781:- 782:RIGHT 783:- 784:RIGHT 785:- 786:RIGHT 787:- 788:RIGHT 789:- 790:RIGHT 791:- 792:RIGHT 793:- 794:RIGHT 795:- 796:RIGHT 797:- 798:RIGHT 799:- 800:RIGHT 801:- 806:A 852:- 959:LEFT 994:- 995:LEFT 996:- 997:LEFT 998:- 999:LEFT 1000:- 1001:LEFT 1002:- 1003:LEFT 1004:- 1005:LEFT 1006:- 1007:LEFT 1008:- 1009:LEFT 1010:- 1011:LEFT 1012:- 1013:LEFT 1014:- 1019:A 1065:- 1156:LEFT 1216:- 1217:LEFT 1218:- 1219:LEFT 1220:- 1221:LEFT 1222:- 1223:LEFT 1224:- 1225:LEFT 1226:- 1227:LEFT 1228:- 1229:LEFT 1230:- 1231:LEFT 1232:- 1233:LEFT 1234:- 1235:LEFT 1236:- 1237:LEFT 1238:- 1239:LEFT 1240:- 1241:LEFT 1242:- 1247:A 1279:- 1366:A 1367:- 1408:A 1409:- 1432:A 1433:- 1435:RIGHT 1436:- 1437:RIGHT 1438:- 1443:A 1478:- 1600:LEFT 1601:- 1602:LEFT 1603:- 1604:RIGHT 1605:- 1610:A 1645:- 1770:A 1771:- 1812:A 1813:- 1836:A 1837:- 1838:LEFT 1873:- 1874:LEFT 1875:- 1876:LEFT 1877:- 1878:LEFT 1879:- 1880:LEFT 1881:- 1882:LEFT 1883:- 1884:LEFT 1885:- 1886:LEFT 1887:- 1888:LEFT 1889:- 1890:LEFT 1891:- 1892:LEFT 1893:- 1894:LEFT 1895:- 1896:LEFT 1897:- 1898:LEFT 1899:- 1904:A 1950:- 2037:LEFT 2068:- 2069:LEFT 2070:- 2071:LEFT 2072:- 2073:LEFT 2074:- 2075:LEFT 2076:- 2077:LEFT 2078:- 2079:LEFT 2080:- 2081:LEFT 2082:- 2083:LEFT 2084:- 2085:LEFT 2086:- 2087:LEFT 2088:- 2089:LEFT 2090:- 2091:LEFT 2092:- 2093:RIGHT 2094:- 2095:RIGHT 2096:- 2101:A 2130:- 2194:RIGHT 2259:- 2260:RIGHT 2261:- 2262:RIGHT 2263:- 2264:RIGHT 2265:- 2266:RIGHT 2267:- 2268:RIGHT 2269:- 2270:RIGHT 2271:- 2272:RIGHT 2273:- 2274:RIGHT 2275:- 2276:RIGHT 2277:- 2278:RIGHT 2279:- 2280:RIGHT 2281:- 2282:RIGHT 2283:- 2288:A 2318:- 2407:A 2408:- 2449:A 2450:- 2473:A 2474:- 2475:RIGHT 2495:- 2496:RIGHT 2497:- 2498:RIGHT 2499:- 2500:RIGHT 2501:- 2502:RIGHT 2503:- 2504:RIGHT 2505:- 2506:RIGHT 2507:- 2508:RIGHT 2509:- 2510:RIGHT 2511:- 2512:RIGHT 2513:- 2514:RIGHT 2515:- 2516:RIGHT 2517:- 2518:RIGHT 2519:- 2520:RIGHT 2521:- 2526:A 2567:- 2739:A 2740:- 2781:A 2782:- 2805:A 2806:- 2807:RIGHT 2837:- 2838:RIGHT 2839:- 2840:RIGHT 2841:- 2842:RIGHT 2843:- 2844:RIGHT 2845:- 2846:RIGHT 2847:- 2848:RIGHT 2849:- 2850:RIGHT 2851:- 2852:RIGHT 2853:- 2854:RIGHT 2855:- 2856:RIGHT 2857:- 2858:RIGHT 2859:- 2860:RIGHT 2861:- 2862:RIGHT 2863:- 2893:LEFT 2894:- 2899:A 2945:- 3136:A 3137:- 3178:A 3179:- 3202:A 3203:- 3204:LEFT 3237:- 3238:LEFT 3239:- 3240:LEFT 3241:- 3242:LEFT 3243:- 3244:LEFT 3245:- 3246:LEFT 3247:- 3248:LEFT 3249:- 3250:LEFT 3251:- 3252:LEFT 3253:- 3254:LEFT 3255:- 3256:LEFT 3257:- 3258:LEFT 3259:- 3260:LEFT 3261:- 3262:LEFT 3263:- 3264:LEFT 3265:- 3266:LEFT 3267:- 3272:A 3318:- 3426:RIGHT 3483:- 3484:RIGHT 3485:- 3486:RIGHT 3487:- 3488:RIGHT 3489:- 3490:RIGHT 3491:- 3492:RIGHT 3493:- 3494:RIGHT 3495:- 3496:RIGHT 3497:- 3498:RIGHT 3499:- 3500:RIGHT 3501:- 3502:RIGHT 3503:- 3504:RIGHT 3505:- 3506:RIGHT 3507:- 3508:LEFT 3509:- 3514:A 3538:- 3613:A 3614:- 3655:A 3656:- 3679:A 3680:- 3681:RIGHT 3719:- 3720:RIGHT 3721:- 3722:RIGHT 3723:- 3724:RIGHT 3725:- 3726:RIGHT 3727:- 3728:RIGHT 3729:- 3730:RIGHT 3731:- 3732:RIGHT 3733:- 3734:RIGHT 3735:- 3736:RIGHT 3737:- 3767:RIGHT 3768:- 3769:RIGHT 3770:- 3771:RIGHT 3772:- 3773:RIGHT 3774:- 3779:A 3825:- 3964:LEFT 3980:- 3981:LEFT 3982:- 3983:LEFT 3984:- 3985:LEFT 3986:- 3987:LEFT 3988:- 3989:LEFT 3990:- 3991:LEFT 3992:- 3993:LEFT 3994:- 3995:LEFT 3996:- 3997:LEFT 3998:- 3999:LEFT 4000:- 4001:LEFT 4002:- 4003:RIGHT 4004:- 4009:A 4055:- 4153:LEFT 4198:- 4199:LEFT 4200:- 4201:LEFT 4202:- 4203:LEFT 4204:- 4205:LEFT 4206:- 4207:LEFT 4208:- 4209:LEFT 4210:- 4211:LEFT 4212:- 4213:LEFT 4214:- 4215:LEFT 4216:- 4217:LEFT 4218:- 4223:A 4267:- 4350:RIGHT 4380:- 4381:RIGHT 4382:- 4383:RIGHT 4384:- 4385:RIGHT 4386:- 4387:RIGHT 4388:- 4389:RIGHT 4390:- 4391:RIGHT 4392:- 4393:RIGHT 4394:- 4395:RIGHT 4396:- 4397:RIGHT 4398:- 4399:RIGHT 4400:- 4401:RIGHT 4402:- 4403:RIGHT 4404:- 4405:LEFT 4406:- 4407:LEFT 4408:- 4413:A 4437:- 4518:A 4519:- 4640:A 4641:-
```

These scripts depend on exact physics. If the cart's update code changes, re-record them with
the bot (`node out/games/hollow-golf/bot.mjs --holes 9 --noise 0.6 --seed 7 > demo.txt`; it
takes about ten minutes). `out/games/hollow-golf/shot.mjs` tries putts from any spot on a test
cart: `node out/games/hollow-golf/shot.mjs out/games/hollow-golf/test5.lantern 92 100 0.70 20-40`.

## Changes after playtest

Playtest: `notes/playtest/hollow-golf.md` (cart `e9464ce`). Bugs, most severe first, each
reproduced with the playtester's script before the fix and run again after it:

1. **Fixed: pausing mid-charge fired the shot on resume.** `0:- 60:A 62:- 200:A 220:A+START
   222:A 240:- 300:START 302:-`: before, strokes went 0 to 1 at 304 with power 0.418. Now
   pausing during a charge cancels it (power 0, back to aiming); strokes stay 0 through 320,
   also when resuming with A.
2. **Fixed: a whiffed tap cost a stroke.** `0:- 60:A 62:- 200:A 201:- 300:A 301:- 400:A
   401:-`: before, strokes 3 and the ball at 53.27. Now strokes 0, ball at 52. A release
   under 0.08 power is not a putt and shows "HOLD A". A 5-tick press (0.088) still putts.
3. **Fixed: the HUD total lagged a hole during the result banner.** It now counts the current
   hole once the ball drops or is picked up (hole 1 ace: TOTAL -1 at tick 320).
4. **Fixed: slivers of course between the scorecard panels.** Both panels sit on one solid
   band now.
5. **Fixed: on Toadstools the flag was half hidden by a toadstool.** The flag stands on the
   cup's left when a toadstool is just up and right of the cup (worked out per hole, so only
   hole 4 changes).

Improvements, in the playtester's order:

- **Aim guide** (their 3): traced for the whole ball through the physics' own contact test;
  it bounces once off stone and stops with a ghost ball at a toadstool, the gate or the bar.
  It is a fixed length now, so it no longer suggests a distance. It costs about 3% of the
  cycle budget on aiming frames.
- **Free aces** (their 4): Moon Pond's tee is now bottom left, off the bridge's line (the
  opening aim crosses water: every charge from 18 to 46 ticks splashes). Night Gate's tee and
  cup are both on the top row with the dividing wall between them, and the gated door is at
  the bottom, so it needs a bank or two shots. The opening aim still points at the cup on
  every hole: on hole 1 that is the tutorial, and on every other hole that line is now
  blocked or wet. Aces remain possible on 6 and 7 as precise bank shots (on 6 the ace needs
  aim within 2 taps and pace within 2 ticks).
- **Sand** (their 5): drag 0.96 and 0.04 a tick (was 0.90 and 0.07). From the middle of a trap a
  0.40 putt now gets out (it took 0.77). Double Back's two traps now sit in the lower half
  of the top lane with a gap between them, so the line from a good bank to the cup is
  clear and only a ball left low has to deal with sand.
- **Hillside** (their 6): four rows of flat green above the slope (was three). The pace window
  from the lower spots went from 5-6 ticks of charge to 8-9. The slope arrows are now separate
  pale arrows that march downhill instead of a dark zigzag that read as waves.
- **Clarity** (their 7): "+1" rises from a splash; "B CANCEL" shows under the meter while
  charging; the pause menu says "B CANCELS A PUTT" and "8 SHOTS, THEN 9"; from the fifth
  shot the HUD shows the count out of 8.
- **Per-hole bests** (their 8): a BEST row on the scorecard and the final card.
- **Whirligig**: a faint dotted circle shows the bar's sweep, and the guide stops at the bar.
- **HUD** one pixel down from the top edge.

Left as they are:

- Fireflies drift over the title text. Harmless, as the playtester said.
- A round is still nine fixed holes of about two minutes. More depth would need new
  holes or per-round variation, which would change what the game is.
- The whirligig is still mostly timing. Its sweep is now readable, but where the ball goes
  after a hit depends on the bar's angle at that tick.
- Sound is unchanged apart from the whiff reusing the aim tick. The effects and songs were
  judged fine; I could not hear them either.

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
| #1.................2## |
| #..O................2# |
| #.....ss..ss.........# |
| #.....ss..ss.........# |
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
|    #..............#    |
|    #vvvvvv##vvvvvv#    |
|    #vvvvvvvvvvvvvv#    |
|    #vvvvvvvvvvvvvv#    |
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
| #....hhhhhhhhhhhh..O.# |
| #....wwwwwwwwwwww....# |
| #....wwwwwwwwwwww....# |
| #.....wwwwwwwwww.....# |
| #.T..................# |
| #3..................4# |
| ###################### |
|                        |

== hole ==
name: NIGHT GATE
par: 3
gate: 94 56 94 80 4 24 200
|                        |
| ###################### |
| #1........##........2# |
| #.T.......##.....O...# |
| #.........##.........# |
| #.........##.........# |
| #.........##.........# |
| #.........##.........# |
| #.........##.........# |
| #....................# |
| #....................# |
| #....................# |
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
