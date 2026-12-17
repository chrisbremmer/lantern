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

Mid-game, cave 1 and 2 (the demo line; poster is tick 600):

```
lantern run games/glow-worm.lantern --demo --ticks 1300 --shot 600,900,1200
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
0:- 50:A 51:- 171:DOWN 172:- 201:RIGHT 202:- 281:UP 282:- 331:LEFT 332:- 371:DOWN 372:- 451:LEFT 452:- 561:UP 562:- 681:RIGHT 682:- 891:DOWN 892:- 1011:LEFT 1012:-
```

Win: a bot that hunts fireflies clears all ten caves (it loses one life in cave 10);
the win screen starts at tick 11398:

```
0:- 40:A 41:- 281:DOWN 282:- 311:RIGHT 312:- 331:UP 332:- 396:LEFT 397:- 411:UP 412:- 441:LEFT 442:- 501:DOWN 502:- 561:RIGHT 562:- 1038:DOWN 1039:- 1068:RIGHT 1069:- 1078:DOWN 1079:- 1108:LEFT 1109:- 1118:DOWN 1119:- 1128:RIGHT 1129:- 1168:UP 1169:- 1178:LEFT 1179:- 1208:UP 1209:- 1288:LEFT 1289:- 1408:DOWN 1409:- 1488:RIGHT 1489:- 1668:UP 1669:- 1698:RIGHT 1699:- 2044:UP 2045:- 2062:RIGHT 2063:- 2071:DOWN 2072:- 2089:RIGHT 2090:- 2134:DOWN 2135:- 2161:RIGHT 2162:- 2170:UP 2171:- 2242:RIGHT 2243:- 2269:DOWN 2270:- 2314:LEFT 2315:- 2449:UP 2450:- 2458:LEFT 2459:- 2467:DOWN 2468:- 2530:RIGHT 2531:- 2638:DOWN 2639:- 2647:RIGHT 2648:- 2656:DOWN 2657:- 2975:UP 2976:- 3011:RIGHT 3012:- 3146:DOWN 3147:- 3182:RIGHT 3183:- 3209:DOWN 3210:- 3254:LEFT 3255:- 3416:UP 3417:- 3461:LEFT 3462:- 3479:UP 3480:- 3515:RIGHT 3516:- 3695:DOWN 3696:- 3731:RIGHT 3732:- 4095:UP 4096:- 4140:RIGHT 4141:- 4230:DOWN 4231:- 4248:RIGHT 4249:- 4257:DOWN 4258:- 4293:LEFT 4294:- 4302:DOWN 4303:- 4329:RIGHT 4330:- 4338:DOWN 4339:- 4347:RIGHT 4348:- 4374:UP 4375:- 4464:LEFT 4465:- 4626:DOWN 4627:- 4671:LEFT 4672:- 4689:DOWN 4690:- 4725:RIGHT 4726:- 4752:UP 4753:- 4761:RIGHT 4762:- 4878:DOWN 4879:- 4887:RIGHT 4888:- 5351:DOWN 5352:- 5367:RIGHT 5368:- 5375:DOWN 5376:- 5407:LEFT 5408:- 5519:DOWN 5520:- 5567:LEFT 5568:- 5583:UP 5584:- 5607:RIGHT 5608:- 5679:DOWN 5680:- 5695:RIGHT 5696:- 5751:UP 5752:- 5775:LEFT 5776:- 5839:DOWN 5840:- 5871:RIGHT 5872:- 6349:UP 6350:- 6389:LEFT 6390:- 6397:DOWN 6398:- 6485:RIGHT 6486:- 6533:DOWN 6534:- 6541:RIGHT 6542:- 6557:UP 6558:- 6613:RIGHT 6614:- 6637:DOWN 6638:- 6685:LEFT 6686:- 6773:UP 6774:- 6853:LEFT 6854:- 6869:DOWN 6870:- 6893:LEFT 6894:- 6917:DOWN 6918:- 6933:RIGHT 6934:- 6997:UP 6998:- 7029:RIGHT 7030:- 7053:DOWN 7054:- 7069:RIGHT 7070:- 7133:UP 7134:- 7165:RIGHT 7166:- 7173:DOWN 7174:- 7261:LEFT 7262:- 7341:DOWN 7342:- 7722:UP 7723:- 7738:RIGHT 7739:- 7770:UP 7771:- 7778:RIGHT 7779:- 7802:UP 7803:- 7818:RIGHT 7819:- 7866:UP 7867:- 7874:LEFT 7875:- 7922:DOWN 7923:- 7946:LEFT 7947:- 7970:UP 7971:- 7986:LEFT 7987:- 8050:DOWN 8051:- 8130:RIGHT 8131:- 8178:UP 8179:- 8202:RIGHT 8203:- 8274:UP 8275:- 8306:RIGHT 8307:- 8314:DOWN 8315:- 8330:RIGHT 8331:- 8746:UP 8747:- 8774:LEFT 8775:- 8781:DOWN 8782:- 8809:RIGHT 8810:- 8865:DOWN 8866:- 8907:RIGHT 8908:- 8949:UP 8950:- 8977:RIGHT 8978:- 8998:UP 8999:- 9033:LEFT 9034:- 9061:DOWN 9062:- 9082:LEFT 9083:- 9117:UP 9118:- 9124:LEFT 9125:- 9138:DOWN 9139:- 9145:LEFT 9146:- 9201:DOWN 9202:- 9208:RIGHT 9209:- 9222:DOWN 9223:- 9236:RIGHT 9237:- 9243:DOWN 9244:- 9271:RIGHT 9272:- 9299:UP 9300:- 9334:RIGHT 9335:- 9362:DOWN 9363:- 9397:RIGHT 9398:- 9460:UP 9461:- 9481:LEFT 9482:- 9509:DOWN 9510:- 9523:LEFT 9524:- 9551:DOWN 9552:- 9558:RIGHT 9559:- 9607:DOWN 9608:- 9614:RIGHT 9615:- 10019:UP 10020:- 10033:RIGHT 10034:- 10075:DOWN 10076:- 10096:LEFT 10097:- 10124:UP 10125:- 10131:RIGHT 10132:- 10341:DOWN 10342:- 10376:RIGHT 10377:- 10383:UP 10384:- 10390:RIGHT 10391:- 10439:DOWN 10440:- 10460:LEFT 10461:- 10467:UP 10468:- 10530:RIGHT 10531:- 10551:DOWN 10552:- 10572:LEFT 10573:- 10579:UP 10580:- 10593:LEFT 10594:- 10614:UP 10615:- 10621:LEFT 10622:- 10663:DOWN 10664:- 10691:LEFT 10692:- 10698:DOWN 10699:- 10705:RIGHT 10706:- 10712:DOWN 10713:- 10733:RIGHT 10734:- 10740:UP 10741:- 10754:RIGHT 10755:- 10838:DOWN 10839:- 10859:RIGHT 10860:- 10894:UP 10895:- 10971:LEFT 10972:- 10985:DOWN 10986:- 11034:RIGHT 11035:- 11041:DOWN 11042:- 11062:RIGHT 11063:- 11520:A 11521:- 11560:A 11561:- 11731:UP 11732:- 11761:LEFT 11762:- 11791:UP 11792:-
```

```
lantern run games/glow-worm.lantern --input win.txt --ticks 11508 --shot 11498
```

The scripts above were made by a bot (`recordScript` from `src/host/bot.js`) that
reads the map from RAM and does a timed breadth-first search to the nearest firefly,
then to the exit. It has perfect knowledge of the cave, so it is much better at the
game than a person in the dark; it says nothing about difficulty.
