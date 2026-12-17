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

Mid-game, cave 1 and 2 (the demo line; poster is tick 450):

```
lantern run games/glow-worm.lantern --demo --ticks 1300 --shot 450,900,1200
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
0:- 50:A 51:- 121:UP 122:- 131:LEFT 132:- 151:UP 152:- 201:RIGHT 202:- 411:DOWN 412:- 531:LEFT 532:- 741:UP 742:- 861:RIGHT 862:- 942:DOWN 943:- 981:LEFT 982:- 991:DOWN 992:- 1001:LEFT 1002:- 1241:UP 1242:-
```

Win: a bot that hunts fireflies clears all ten caves (losing a life or two to the skittish fireflies of the later caves);
the win screen starts at tick 12489:

```
0:- 40:A 41:- 271:DOWN 272:- 291:RIGHT 292:- 311:DOWN 312:- 321:RIGHT 322:- 331:UP 332:- 381:LEFT 382:- 411:DOWN 412:- 441:RIGHT 442:- 471:UP 472:- 481:RIGHT 482:- 880:DOWN 881:- 902:LEFT 903:- 920:UP 921:- 990:LEFT 991:- 1060:DOWN 1061:- 1140:LEFT 1141:- 1150:DOWN 1151:- 1160:RIGHT 1161:- 1180:UP 1181:- 1220:RIGHT 1221:- 1270:UP 1271:- 1280:RIGHT 1281:- 1300:DOWN 1301:- 1340:RIGHT 1341:- 1821:DOWN 1822:- 1857:RIGHT 1858:- 1911:UP 1912:- 1974:LEFT 1975:- 1992:DOWN 1993:- 2019:LEFT 2020:- 2163:DOWN 2164:- 2217:RIGHT 2218:- 2325:DOWN 2326:- 2334:RIGHT 2335:- 2343:DOWN 2344:- 2655:DOWN 2656:- 2718:RIGHT 2719:- 2853:UP 2854:- 2889:RIGHT 2890:- 2916:UP 2917:- 2979:LEFT 2980:- 3141:DOWN 3142:- 3195:LEFT 3196:- 3222:DOWN 3223:- 3249:RIGHT 3250:- 3438:UP 3439:- 3483:RIGHT 3484:- 3846:DOWN 3847:- 3900:RIGHT 3901:- 3954:DOWN 3955:- 3963:RIGHT 3964:- 4017:UP 4018:- 4035:LEFT 4036:- 4044:UP 4045:- 4053:LEFT 4054:- 4071:UP 4072:- 4089:LEFT 4090:- 4125:DOWN 4126:- 4134:LEFT 4135:- 4152:UP 4153:- 4188:RIGHT 4189:- 4233:UP 4234:- 4251:RIGHT 4252:- 4305:DOWN 4306:- 4368:RIGHT 4369:- 4807:DOWN 4808:- 4855:LEFT 4856:- 4943:DOWN 4944:- 4959:RIGHT 4960:- 5055:DOWN 5056:- 5087:RIGHT 5088:- 5119:UP 5120:- 5151:LEFT 5152:- 5311:UP 5312:- 5343:RIGHT 5344:- 5479:UP 5480:- 5495:RIGHT 5496:- 5511:DOWN 5512:- 5543:LEFT 5544:- 5663:DOWN 5664:- 5711:RIGHT 5712:- 6208:UP 6209:- 6248:LEFT 6249:- 6256:DOWN 6257:- 6288:RIGHT 6289:- 6328:UP 6329:- 6360:RIGHT 6361:- 6368:DOWN 6369:- 6408:RIGHT 6409:- 6440:UP 6441:- 6480:RIGHT 6481:- 6488:DOWN 6489:- 6576:LEFT 6577:- 6704:DOWN 6705:- 6712:RIGHT 6713:- 7037:UP 7038:- 7053:LEFT 7054:- 7061:UP 7062:- 7069:RIGHT 7070:- 7093:DOWN 7094:- 7125:LEFT 7126:- 7165:DOWN 7166:- 7205:LEFT 7206:- 7237:UP 7238:- 7293:RIGHT 7294:- 7381:UP 7382:- 7405:RIGHT 7406:- 7413:DOWN 7414:- 7453:LEFT 7454:- 7485:DOWN 7486:- 7911:DOWN 7912:- 7927:RIGHT 7928:- 7935:DOWN 7936:- 7967:LEFT 7968:- 8007:UP 8008:- 8103:RIGHT 8104:- 8167:DOWN 8168:- 8191:RIGHT 8192:- 8239:DOWN 8240:- 8247:RIGHT 8248:- 8255:DOWN 8256:- 8287:LEFT 8288:- 8295:DOWN 8296:- 8327:RIGHT 8328:- 8375:UP 8376:- 8383:LEFT 8384:- 8455:UP 8456:- 8479:LEFT 8480:- 8527:DOWN 8528:- 8559:LEFT 8560:- 8599:UP 8600:- 8607:RIGHT 8608:- 8892:UP 8893:- 8908:RIGHT 8909:- 8916:UP 8917:- 8940:LEFT 8941:- 8948:UP 8949:- 8956:RIGHT 8957:- 8988:DOWN 8989:- 9012:RIGHT 9013:- 9060:UP 9061:- 9084:RIGHT 9085:- 9132:DOWN 9133:- 9180:LEFT 9181:- 9220:DOWN 9221:- 9236:LEFT 9237:- 9252:DOWN 9253:- 9284:LEFT 9285:- 9300:UP 9301:- 9332:LEFT 9333:- 9396:UP 9397:- 9412:LEFT 9413:- 9444:UP 9445:- 9492:RIGHT 9493:- 9564:DOWN 9565:- 9588:RIGHT 9589:- 9636:DOWN 9637:- 9644:RIGHT 9645:- 9660:DOWN 9661:- 9676:RIGHT 9677:- 10174:DOWN 10175:- 10188:RIGHT 10189:- 10223:UP 10224:- 10244:LEFT 10245:- 10279:DOWN 10280:- 10300:RIGHT 10301:- 10335:UP 10336:- 10377:LEFT 10378:- 10412:DOWN 10413:- 10440:LEFT 10441:- 10538:DOWN 10539:- 10559:LEFT 10560:- 10566:DOWN 10567:- 10573:RIGHT 10574:- 10594:DOWN 10595:- 10615:RIGHT 10616:- 10713:UP 10714:- 10748:RIGHT 10749:- 10755:UP 10756:- 10769:RIGHT 10770:- 10783:UP 10784:- 10790:LEFT 10791:- 10825:DOWN 10826:- 10860:RIGHT 10861:- 10895:DOWN 10896:- 10923:RIGHT 10924:- 11314:UP 11315:- 11328:RIGHT 11329:- 11342:UP 11343:- 11356:RIGHT 11357:- 11377:DOWN 11378:- 11398:RIGHT 11399:- 11426:DOWN 11427:- 11447:RIGHT 11448:- 11461:DOWN 11462:- 11482:RIGHT 11483:- 11524:DOWN 11525:- 11538:LEFT 11539:- 11573:UP 11574:- 11608:RIGHT 11609:- 11615:UP 11616:- 11636:LEFT 11637:- 11681:UP 11682:- 11706:RIGHT 11707:- 11734:DOWN 11735:- 11762:LEFT 11763:- 11804:UP 11805:- 11811:LEFT 11812:- 11853:DOWN 11854:- 11874:LEFT 11875:- 11895:UP 11896:- 11930:RIGHT 11931:- 11993:DOWN 11994:- 12014:RIGHT 12015:- 12077:UP 12078:- 12084:RIGHT 12085:- 12105:DOWN 12106:- 12161:RIGHT 12162:- 12610:A 12611:- 12650:A 12651:- 12801:DOWN 12802:- 12811:RIGHT 12812:- 12821:UP 12822:- 12891:LEFT 12892:- 12981:DOWN 12982:- 13041:RIGHT 13042:- 13667:DOWN 13668:- 13677:LEFT 13678:- 13687:DOWN 13688:- 13707:RIGHT 13708:- 13757:UP 13758:- 13797:LEFT 13798:- 13857:DOWN 13858:- 13937:LEFT 13938:- 13967:UP 13968:- 14007:RIGHT 14008:- 14544:DOWN 14545:- 14562:RIGHT 14563:- 14571:UP 14572:- 14634:LEFT 14635:- 14715:DOWN 14716:- 14760:LEFT 14761:- 14805:DOWN 14806:- 14859:RIGHT 14860:- 14931:DOWN 14932:- 14940:RIGHT 14941:- 14949:DOWN 14950:- 15261:UP 15262:- 15306:RIGHT 15307:- 15441:DOWN 15442:- 15468:RIGHT 15469:- 15477:DOWN 15478:- 15522:LEFT 15523:- 15540:DOWN 15541:- 15558:LEFT 15559:- 15612:DOWN 15613:- 15630:RIGHT 15631:- 15684:UP 15685:- 15693:LEFT 15694:- 15756:UP 15757:- 15765:RIGHT 15766:- 15864:UP 15865:- 15909:RIGHT 15910:-
```

```
lantern run games/glow-worm.lantern --input win.txt --ticks 12599 --shot 12589
```

The scripts above were made by a bot (`recordScript` from `src/host/bot.js`) that
reads the map from RAM and does a timed breadth-first search to the nearest firefly,
then to the exit. It has perfect knowledge of the cave, so it is much better at the
game than a person in the dark; it says nothing about difficulty.
