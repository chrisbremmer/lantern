# Glow Worm — notes

## The design in a paragraph

A cave in total darkness; you are a glowing worm, and only what your light reaches can
be seen. The worm moves on an 8-pixel grid, one cell every few frames, drawn smoothly
between cells, and the d-pad steers it (turns are buffered two deep, and the head turns
to face a queued turn on the frame it is pressed). Fireflies glow in the dark wherever
they are, so there is always something to steer toward; each one eaten adds two
segments, refills your glow and widens your light. Your glow drains while you go hungry
(the meter in the HUD, a heartbeat when it is low); if it runs out, so do you. Running
into rock or your own body does not kill at once: the worm stalls against it with a
bump for 10–14 frames, and any free turn in that time saves it. Eat the cave's quota
and a crack in the wall opens with a wave of light; crawl into it for the cave bonus,
a speed bonus against par time and a bonus for an unused flare. A (or B) fires the one
flare each cave has: the light floods the whole cave for two seconds, and the rock
you have lit stays faintly remembered for a few seconds after. Ten hand-made caves,
faster and tighter as you go, three lives, best score and deepest cave saved.

Details that matter for the feel:

- **Cornering forgiveness**: a turn pressed in the first 3 frames of a straight step
  (at most a third of the step) re-routes that step from the cell just left, as if it
  had been pressed a moment sooner (`late_turn`). Steps that ate or entered the exit
  are never undone.
- **Turn held for a cell**: a buffered turn into rock, while the way ahead is open,
  is kept for one more cell, so pressing a turn just before an opening works.
- **The first firefly** of every cave waits 2–5 cells straight ahead of the worm,
  at the edge of the opening light, so the first thing you do in a cave is eat.
- **Skittish fireflies** from cave 5 on: with the worm two cells away a firefly
  may hop one cell further off, then rests for 70–120 frames so it can be caught.
  While a firefly is still leaving a cell, that cell also counts as eating it.
- Speed is 10 frames a cell in cave 1 down to 7 in cave 10; the grace against rock
  is 14 frames down to 10; a full glow lasts 16 s down to 11.5 s.

## Controls

- D-pad: steer (buffered; you cannot reverse into yourself)
- A or B: flare (one per cave)
- START: pause; A or START on the title and end screens

## Screens and flow

title (attract worm hunts fireflies in its own cave) → cave intro (iris opens, name and
quota) → play → exit (worm slides in) → tally → next cave … → after cave 10 the win
screen (dawn). Losing the third life → game over. Both endings save the best score and
return to the title on A (or by themselves after 20 s).

## How the darkness is drawn

1. `clear(0)`.
2. Memory: the rock cells that border open floor are listed when a cave loads
   (`edge_*`, at most 240; the busiest cave has 146). Each has a counter set to 255
   when lit and decremented every frame; > 120 is drawn remapped one step dimmer,
   1–120 drawn all in plum.
3. Each light is drawn scanline by scanline: fill the span with floor colour (the
   worm's light has a warm inner disc in colour 10, redefined with `palette()` each
   frame), clip to the one-pixel span and call `tiles()` for the single map row under
   it. `tiles()` only charges for cells inside the clip, so the cost follows the lit
   area. Big radii (the flare reaches 240) use `sqrt(x / 4) * 2` to stay inside `fix`.
4. A 2×2 Bayer dither darkens the outer three pixels of the worm's light.
5. Glowing things (worm, fireflies with dithered halos, the open exit) go on top.

Cost: about 13% of the budget on average, 35% at the peak of a full-screen flare.

## Map

Caves are 24 × 15 cells, five across and two down in the tile map; cave 11 (map
row 30) is the title backdrop. The cart's `map` section has every cave as ASCII in
comments above its hex rows. Rock tiles 16–31 are autotiled from the four
neighbours (16 + 1 up, 2 right, 4 down, 8 left open). Flags: bit 0 solid, bit 1
spike, bit 2 exit, bit 3 start marker (tiles 35–38 = start facing left, right, up,
down).

## Important globals

| Global | Meaning |
|--------|---------|
| `state` | 0 title, 1 play, 2 game over, 3 win |
| `phase` | in play: 0 cave intro, 1 running, 2 dying, 3 into the exit, 4 tally |
| `cave` | 0–9 |
| `lives`, `score`, `best`, `deepest` | |
| `wx[]`, `wy[]`, `wlen` | worm cells, head first |
| `dir`, `qdir[]`, `qn` | direction (0 L, 1 R, 2 U, 3 D) and buffered turns |
| `step_t`, `step_len` | frames into the current cell, frames per cell |
| `stall`, `grace` | frames pressed against something, frames allowed |
| `glow`, `glow_max` | hunger meter (frames of light left) |
| `eaten`, `need`, `exit_open` | fireflies eaten in this cave, quota |
| `flares`, `flare_t` | flares left, frames into the current flare |
| `light_r` | radius of the worm's light this frame |
| `flies[i].cx/cy/alive` | fireflies |
| `death_kind` | 0 rock, 1 light out, 2 own tail |

Save slots: 0 best score, 1 deepest cave reached.

## Input scripts

All are plain input scripts for `lantern run games/glow-worm.lantern --input FILE`
(or `--keys "…"`). They were recorded against this version of the cart; any change to
the code that moves the random sequence will change what they do.

Title screen (and the attract worm):

```
lantern run games/glow-worm.lantern --ticks 300 --shot 120,280
```

Mid-game, cave 1 and 2 (the demo line; poster is tick 415):

```
lantern run games/glow-worm.lantern --demo --ticks 1300 --shot 415,900,1200
```

Bump into rock and die three times, then game over (first death "BONK!" at about tick
330, game over screen from about tick 1170):

```
0:- 40:A 42:-
```

```
lantern run games/glow-worm.lantern --keys "0:- 40:A 42:-" --ticks 1300 --shot 340,1260
```

Pause and resume:

```
0:- 40:A 42:- 150:START 152:- 260:START 262:-
```

Flare (fired on tick 160, full brightness by tick 175, gone by tick 310):

```
0:- 40:A 42:- 160:A 162:-
```

Starve: avoid every firefly until the light goes out ("YOUR LIGHT WENT OUT" at about
tick 1071):

```
0:- 50:A 51:- 121:UP 122:- 131:LEFT 132:UP 133:- 181:RIGHT 182:UP 183:- 191:LEFT 192:- 201:DOWN 202:- 321:RIGHT 322:- 521:UP 522:- 621:LEFT 622:- 691:UP 692:LEFT 693:- 821:DOWN 822:LEFT 823:- 831:UP 832:- 841:RIGHT 842:- 1051:DOWN 1052:- 1241:UP 1242:- 1291:LEFT 1292:UP 1293:-
```

Win: a bot that hunts fireflies clears all ten caves (losing a life or two to the skittish fireflies of the later caves);
the win screen starts at tick 11890:

```
0:- 40:A 41:- 271:DOWN 272:- 281:RIGHT 282:DOWN 283:- 291:RIGHT 292:- 311:DOWN 312:RIGHT 313:- 321:UP 322:- 371:LEFT 372:UP 373:- 381:RIGHT 382:- 401:DOWN 402:- 421:RIGHT 422:- 771:DOWN 772:- 791:RIGHT 792:DOWN 793:- 831:RIGHT 832:- 921:UP 922:- 931:RIGHT 932:UP 933:- 1031:LEFT 1032:- 1051:UP 1052:- 1061:LEFT 1062:- 1091:DOWN 1092:- 1171:RIGHT 1172:- 1201:DOWN 1202:RIGHT 1203:- 1672:DOWN 1673:RIGHT 1674:- 1681:DOWN 1682:- 1717:LEFT 1718:- 1726:DOWN 1727:- 1744:LEFT 1745:DOWN 1746:- 1753:LEFT 1754:- 1762:UP 1763:- 1861:RIGHT 1862:- 1879:UP 1880:RIGHT 1881:- 1933:DOWN 1934:- 1969:LEFT 1970:- 1997:DOWN 1998:- 2005:RIGHT 2006:- 2014:DOWN 2015:RIGHT 2016:- 2023:DOWN 2024:- 2077:LEFT 2078:- 2095:DOWN 2096:LEFT 2097:- 2113:DOWN 2114:- 2425:UP 2426:- 2434:RIGHT 2435:UP 2436:- 2452:RIGHT 2453:UP 2454:- 2479:LEFT 2480:- 2497:DOWN 2498:- 2578:LEFT 2579:DOWN 2580:- 2596:RIGHT 2597:- 2650:DOWN 2651:RIGHT 2652:- 2785:UP 2786:- 2830:RIGHT 2831:- 3207:UP 3208:- 3216:RIGHT 3217:- 3243:UP 3244:- 3261:RIGHT 3262:- 3270:UP 3271:RIGHT 3272:- 3306:UP 3307:RIGHT 3308:- 3333:DOWN 3334:- 3360:LEFT 3361:- 3378:DOWN 3379:- 3396:LEFT 3397:DOWN 3398:- 3423:RIGHT 3424:- 3441:UP 3442:- 3486:RIGHT 3487:UP 3488:- 3513:RIGHT 3514:UP 3515:- 3522:RIGHT 3523:- 3531:DOWN 3532:- 3585:LEFT 3586:DOWN 3587:- 3621:RIGHT 3622:- 4097:DOWN 4098:- 4105:RIGHT 4106:DOWN 4107:- 4145:LEFT 4146:- 4161:UP 4162:- 4177:RIGHT 4178:- 4225:UP 4226:RIGHT 4227:- 4233:DOWN 4234:- 4257:LEFT 4258:- 4281:UP 4282:LEFT 4283:- 4337:DOWN 4338:LEFT 4339:- 4377:DOWN 4378:LEFT 4379:- 4409:DOWN 4410:- 4417:LEFT 4418:DOWN 4419:- 4441:RIGHT 4442:- 4481:DOWN 4482:RIGHT 4483:- 4505:UP 4506:- 4521:LEFT 4522:- 4569:UP 4570:- 4585:RIGHT 4586:- 4697:UP 4698:RIGHT 4699:- 4705:UP 4706:- 4713:LEFT 4714:- 4817:DOWN 4818:- 4825:LEFT 4826:DOWN 4827:- 4833:LEFT 4834:- 4841:DOWN 4842:- 4889:RIGHT 4890:- 4977:DOWN 4978:RIGHT 4979:- 5388:UP 5389:- 5412:LEFT 5413:- 5420:DOWN 5421:- 5444:RIGHT 5445:- 5484:UP 5485:RIGHT 5486:- 5516:UP 5517:- 5548:RIGHT 5549:- 5572:DOWN 5573:- 5596:RIGHT 5597:DOWN 5598:- 5604:RIGHT 5605:- 5636:UP 5637:- 5652:RIGHT 5653:UP 5654:- 5660:RIGHT 5661:- 5668:UP 5669:- 5676:LEFT 5677:- 5700:DOWN 5701:LEFT 5702:- 5708:DOWN 5709:- 5732:LEFT 5733:- 5852:DOWN 5853:- 5908:RIGHT 5909:- 5964:DOWN 5965:RIGHT 5966:- 5972:DOWN 5973:- 6349:UP 6350:- 6365:RIGHT 6366:- 6397:UP 6398:RIGHT 6399:- 6453:DOWN 6454:RIGHT 6455:- 6469:DOWN 6470:- 6501:LEFT 6502:- 6525:DOWN 6526:LEFT 6527:- 6541:UP 6542:LEFT 6543:- 6597:DOWN 6598:- 6613:LEFT 6614:DOWN 6615:- 6621:LEFT 6622:- 6669:UP 6670:LEFT 6671:- 6677:UP 6678:- 6725:RIGHT 6726:UP 6727:- 6757:RIGHT 6758:- 6821:DOWN 6822:- 6829:RIGHT 6830:DOWN 6831:- 6837:RIGHT 6838:- 6861:DOWN 6862:- 6869:RIGHT 6870:- 6901:DOWN 6902:- 6933:LEFT 6934:- 7013:DOWN 7014:- 7037:LEFT 7038:- 7085:DOWN 7086:LEFT 7087:- 7093:UP 7094:- 7141:RIGHT 7142:UP 7143:- 7149:RIGHT 7150:- 7181:DOWN 7182:- 7197:RIGHT 7198:- 7293:UP 7294:- 7301:RIGHT 7302:UP 7303:- 7309:RIGHT 7310:- 7764:DOWN 7765:- 7778:LEFT 7779:- 7792:DOWN 7793:- 7806:RIGHT 7807:- 7841:DOWN 7842:RIGHT 7843:- 7904:UP 7905:- 7918:LEFT 7919:- 7939:UP 7940:- 7953:LEFT 7954:- 7960:UP 7961:LEFT 7962:- 7967:UP 7968:- 7981:LEFT 7982:- 8023:UP 8024:- 8044:LEFT 8045:UP 8046:- 8051:LEFT 8052:- 8079:DOWN 8080:LEFT 8081:- 8086:DOWN 8087:- 8093:RIGHT 8094:- 8107:UP 8108:- 8114:RIGHT 8115:- 8128:DOWN 8129:- 8149:LEFT 8150:DOWN 8151:- 8156:LEFT 8157:- 8212:DOWN 8213:LEFT 8214:- 8226:UP 8227:- 8233:LEFT 8234:UP 8235:- 8254:RIGHT 8255:- 8275:DOWN 8276:RIGHT 8277:- 8282:DOWN 8283:- 8296:LEFT 8297:DOWN 8298:- 8324:RIGHT 8325:DOWN 8326:- 8352:RIGHT 8353:- 8380:UP 8381:- 8408:RIGHT 8409:UP 8410:- 8415:RIGHT 8416:- 8436:DOWN 8437:- 8471:LEFT 8472:- 8478:DOWN 8479:- 8485:RIGHT 8486:- 8499:UP 8500:- 8506:RIGHT 8507:- 8569:UP 8570:RIGHT 8571:- 8576:UP 8577:- 8590:LEFT 8591:- 8611:DOWN 8612:LEFT 8613:- 8646:DOWN 8647:- 8653:RIGHT 8654:- 8709:UP 8710:RIGHT 8711:- 8716:UP 8717:- 8730:LEFT 8731:- 8751:DOWN 8752:LEFT 8753:- 8786:DOWN 8787:- 8793:RIGHT 8794:- 8849:UP 8850:RIGHT 8851:- 8856:UP 8857:- 8870:LEFT 8871:- 8891:DOWN 8892:LEFT 8893:- 8926:DOWN 8927:- 8933:RIGHT 8934:- 8989:UP 8990:RIGHT 8991:- 8996:UP 8997:- 9010:LEFT 9011:- 9031:DOWN 9032:LEFT 9033:- 9066:DOWN 9067:- 9073:RIGHT 9074:- 9129:UP 9130:RIGHT 9131:- 9136:UP 9137:- 9150:LEFT 9151:- 9171:DOWN 9172:LEFT 9173:- 9462:DOWN 9463:- 9476:LEFT 9477:- 9497:DOWN 9498:- 9511:RIGHT 9512:DOWN 9513:- 9518:RIGHT 9519:- 9525:UP 9526:- 9539:RIGHT 9540:- 9560:UP 9561:- 9581:RIGHT 9582:DOWN 9583:- 9588:RIGHT 9589:- 9623:UP 9624:- 9630:RIGHT 9631:- 9651:UP 9652:- 9665:LEFT 9666:- 9686:DOWN 9687:LEFT 9688:- 9693:DOWN 9694:- 9707:LEFT 9708:- 9742:UP 9743:- 9756:RIGHT 9757:- 9770:UP 9771:- 9777:LEFT 9778:- 9784:DOWN 9785:- 9812:RIGHT 9813:- 9819:UP 9820:- 9826:RIGHT 9827:- 9861:UP 9862:- 9889:RIGHT 9890:UP 9891:- 9896:RIGHT 9897:- 9917:DOWN 9918:RIGHT 9919:- 9924:DOWN 9925:- 9938:LEFT 9939:DOWN 9940:- 9945:LEFT 9946:- 9966:DOWN 9967:- 9973:LEFT 9974:- 10085:DOWN 10086:LEFT 10087:- 10092:UP 10093:- 10113:RIGHT 10114:UP 10115:- 10120:LEFT 10121:- 10127:UP 10128:- 10141:RIGHT 10142:- 10162:DOWN 10163:- 10169:RIGHT 10170:DOWN 10171:- 10190:LEFT 10191:- 10197:DOWN 10198:- 10218:LEFT 10219:- 10232:DOWN 10233:LEFT 10234:- 10239:DOWN 10240:- 10260:RIGHT 10261:- 10281:DOWN 10282:RIGHT 10283:- 10407:UP 10408:RIGHT 10409:- 10414:UP 10415:- 10428:LEFT 10429:- 10442:UP 10443:LEFT 10444:- 10449:DOWN 10450:- 10463:LEFT 10464:DOWN 10465:- 10470:LEFT 10471:- 10498:DOWN 10499:- 10505:RIGHT 10506:- 10554:DOWN 10555:RIGHT 10556:- 10971:DOWN 10972:- 10999:RIGHT 11000:- 11020:DOWN 11021:RIGHT 11022:- 11041:DOWN 11042:RIGHT 11043:- 11048:UP 11049:- 11090:LEFT 11091:UP 11092:- 11104:RIGHT 11105:- 11111:UP 11112:RIGHT 11113:- 11118:UP 11119:- 11132:RIGHT 11133:- 11188:DOWN 11189:- 11251:RIGHT 11252:DOWN 11253:- 11258:LEFT 11259:- 11293:UP 11294:LEFT 11295:- 11300:DOWN 11301:- 11321:LEFT 11322:- 11363:UP 11364:LEFT 11365:- 11370:UP 11371:- 11377:LEFT 11378:- 11384:UP 11385:- 11391:RIGHT 11392:- 11447:UP 11448:- 11454:RIGHT 11455:- 11461:UP 11462:RIGHT 11463:- 11468:UP 11469:- 11482:RIGHT 11483:- 11503:DOWN 11504:RIGHT 11505:- 11510:DOWN 11511:- 11545:RIGHT 11546:DOWN 11547:- 11552:RIGHT 11553:- 12020:A 12021:- 12060:A 12061:- 12221:DOWN 12222:- 12233:RIGHT 12234:DOWN 12235:- 12271:RIGHT 12272:- 12291:DOWN 12292:RIGHT 12293:- 12371:UP 12372:- 12421:RIGHT 12422:- 12771:UP 12772:- 12781:RIGHT 12782:UP 12783:- 12791:RIGHT 12792:- 12861:DOWN 12862:RIGHT 12863:- 12891:UP 12892:- 12921:RIGHT 12922:UP 12923:- 12931:RIGHT 12932:- 12961:DOWN 12962:- 13017:LEFT 13018:- 13061:UP 13062:LEFT 13063:- 13071:DOWN 13072:- 13111:RIGHT 13112:- 13537:UP 13538:- 13573:RIGHT 13574:- 13600:UP 13601:RIGHT 13602:- 13636:DOWN 13637:- 13681:LEFT 13682:- 13735:DOWN 13736:- 13780:LEFT 13781:DOWN 13782:- 13798:RIGHT 13799:- 13816:DOWN 13817:RIGHT 13818:- 13834:DOWN 13835:- 14148:UP 14149:- 14157:RIGHT 14158:UP 14159:- 14184:RIGHT 14185:- 14193:UP 14194:RIGHT 14195:- 14256:DOWN 14257:RIGHT 14258:- 14265:UP 14266:- 14274:RIGHT 14275:- 14337:DOWN 14338:- 14346:RIGHT 14347:DOWN 14348:- 14436:LEFT 14437:- 14445:DOWN 14446:LEFT 14447:- 14598:UP 14599:- 14634:LEFT 14635:UP 14636:- 14679:RIGHT 14680:- 14697:UP 14698:RIGHT 14699:- 14715:UP 14716:RIGHT 14717:- 14733:UP 14734:- 14742:RIGHT 14743:- 14886:DOWN 14887:- 14913:RIGHT 14914:DOWN 14915:- 14922:RIGHT 14923:- 15294:UP 15295:RIGHT 15296:- 15375:UP 15376:- 15384:RIGHT 15385:- 15393:UP 15394:RIGHT 15395:- 15429:DOWN 15430:RIGHT 15431:- 15438:DOWN 15439:- 15456:LEFT 15457:- 15465:DOWN 15466:- 15474:LEFT 15475:DOWN 15476:- 15501:LEFT 15502:DOWN 15503:- 15528:LEFT 15529:DOWN 15530:- 15537:LEFT 15538:- 15582:DOWN 15583:LEFT 15584:- 15618:UP 15619:LEFT 15620:- 15654:UP 15655:- 15672:RIGHT 15673:- 15789:DOWN 15790:RIGHT 15791:-
```

```
lantern run games/glow-worm.lantern --input win.txt --ticks 12000 --shot 11990
```

The scripts above were made by a bot (`recordScript` from `src/host/bot.js`) that
reads the map from RAM and does a timed breadth-first search to the nearest firefly,
then to the exit. It has perfect knowledge of the cave, so it is much better at the
game than a person in the dark; it says nothing about difficulty.
