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
flare each cave has: the light floods the whole cave for two seconds, the fireflies
are dazzled and hang still while it lasts, and the rock you have lit stays faintly
remembered for a few seconds after. Ten hand-made caves, faster, darker and with
jumpier fireflies as you go; three lives; best score and deepest cave saved. From the
surface you can go back down for another lap of the caves (cave 11 onward): faster
still, darker, every firefly skittish, in cold blue stone, with one extra life.

Details that matter for the feel:

- **Cornering forgiveness**: a turn pressed in the first 3 frames of a straight step
  (at most a third of the step) re-routes that step from the cell just left, as if it
  had been pressed a moment sooner (`late_turn`). Steps that ate or entered the exit
  are never undone.
- **Turn held for a cell**: a buffered turn into rock, while the way ahead is open,
  is kept for one more cell, so pressing a turn just before an opening works.
- **The first firefly** of every cave waits 2–5 cells straight ahead of the worm,
  at the edge of the opening light, so the first thing you do in a cave is eat.
- **Skittish fireflies** from cave 5 on (every cave on later laps): with the worm two
  cells away a firefly may hop one cell further off, then rests for at least 30
  frames so it can be caught. The chance grows with depth (`flee_chance`). A flare
  stops them hopping. While a firefly is still leaving a cell, that cell also counts as
  eating it.
- **The way out can be seen before it opens**: a sealed exit leaks a thin, slowly
  pulsing thread of light through its crack and breathes a faint ring every two
  seconds. No cave starts the worm facing its sealed exit (cave 1's is on the right
  wall, four rows below the start), so the first death of an idle player is to rock.
- Speed is 10 frames a cell in cave 1 down to 6 in cave 10 (two frames faster on each
  later lap, never under 5); the grace against rock is 14 frames down to 10 (9 at
  least); a full glow lasts 16 s down to 10.3 s (one second less each lap, 8 s at
  least). The light's radius with an empty belly is 24 px in cave 1 down to 17 in cave
  10 (4 less each lap, 12 at least), and each firefly widens it by 3 px (2 from cave
  6), up to the cave's quota.

## Controls

- D-pad: steer (buffered; you cannot reverse into yourself)
- A or B: flare (one per cave)
- START: pause (in every phase of a cave but the tally, where A or START skips the
  count); A or START on the title and game-over screens
- On the win screen: A goes deeper (another lap), START rests (back to the title)

## Screens and flow

title (attract worm hunts fireflies in its own cave) → cave intro (iris opens, name and
quota) → play → exit (worm slides in) → tally → the dark closes → next cave … → after
cave 10 the win screen (dawn). From there A goes deeper: cave 11 is the first cave
again on the second lap, with score and lives kept and one life added (at most 5).
Losing the last life → game over. Both endings save the best score; the game-over
screen returns to the title on A, the win screen on START, and both by themselves
after 20 s. The end screens play a quiet loop once their jingle has rung out.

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
5. Glowing things (worm, fireflies with dithered halos, the open exit, the thread of
   light in a sealed exit's crack) go on top.

Cost (`lantern profile`): about 13% of the budget on average; with a flare in every
cave over 20,000 ticks, 15.9% on average and 36.9% at the peak, no lag.

## Music

Song 0 ("Under the Hill", 14.4 s) plays on the title and in caves 1–5; song 1
("Deeper Down", the same chords, faster, with a driving bass, 11.2 s) in caves 6–10 and
on every later lap; song 2 ("Above", slow and quiet) under the end screens. Channel 3
is left to the effects.

## Map

Caves are 24 × 15 cells, five across and two down in the tile map; the eleventh layout (map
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
| `lap` | 0 on the way up, 1 after going deeper once, …; `depth()` = `lap * 10 + cave + 1` is the cave number shown |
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
| `paused`, `close_t` | pause; frames into the closing wipe after a tally |

Save slots: 0 best score, 1 deepest cave reached (as `depth()`, so above 10 after
going deeper).

## Input scripts

All are plain input scripts for `lantern run games/glow-worm.lantern --input FILE`
(or `--keys "…"`). They were recorded against this version of the cart; any change to
the code that moves the random sequence will change what they do.

Title screen (and the attract worm):

```
lantern run games/glow-worm.lantern --ticks 300 --shot 120,280
```

Title screen with a best score (the attract worm and its fireflies keep to the middle
rows, clear of the text; make the save file first):

```
node -e "const b=Buffer.alloc(64);b.writeInt32LE(21685,0);b.writeInt32LE(10,4);require('fs').writeFileSync('/tmp/gw.sav',b)"
lantern run games/glow-worm.lantern --save /tmp/gw.sav --ticks 300 --shot 300
```

Mid-game, caves 1 to 5 (the demo line; the exit of cave 1 opens at 381, the poster is
tick 1238 in cave 2; `--text 400` shows "EXIT v" in the HUD in place of the quota):

```
lantern run games/glow-worm.lantern --demo --ticks 1300 --shot 400,1238 --text 400
```

Bump into rock and die three times, then game over (each death is "BONK!" against
the rock wall at the end of the starting row, at 325, 715 and 1105; game over screen
from tick 1211, its cave name in mist and its labels in lavender):

```
0:- 40:A 42:-
```

```
lantern run games/glow-worm.lantern --keys "0:- 40:A 42:-" --ticks 1300 --shot 340,1260
```

Pause and resume (paused from 151 to 261; the worm is on row 7, so the box sits
below it):

```
0:- 40:A 42:- 150:START 152:- 260:START 262:-
```

Pause during the cave intro (paused 71 to 131; the worm sets off at 161 instead of
101):

```
0:- 40:A 42:- 70:START 72:- 130:START 132:-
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

Win and go deeper: a bot that hunts fireflies clears all ten caves (losing a life to
the fast, skittish caves at the end); the win screen starts at tick 11582. The
same script then presses A there and goes deeper: cave 11 (the first cave again, in
blue stone, at speed 8) starts at tick 11711, and it reaches cave 15 at tick
15324:

```
0:- 40:A 41:- 271:DOWN 272:- 281:RIGHT 282:DOWN 283:- 291:RIGHT 292:- 311:DOWN 312:RIGHT 313:- 321:UP 322:- 371:LEFT 372:UP 373:- 381:RIGHT 382:- 401:DOWN 402:- 461:RIGHT 462:- 875:DOWN 876:- 885:RIGHT 886:DOWN 887:- 897:LEFT 898:- 915:UP 916:- 985:LEFT 986:- 1055:DOWN 1056:- 1075:RIGHT 1076:- 1115:DOWN 1116:RIGHT 1117:- 1125:DOWN 1126:- 1135:LEFT 1136:- 1185:DOWN 1186:- 1205:LEFT 1206:DOWN 1207:- 1215:RIGHT 1216:- 1793:DOWN 1794:- 1811:RIGHT 1812:DOWN 1813:- 1838:RIGHT 1839:DOWN 1840:- 1847:LEFT 1848:- 1883:UP 1884:- 1919:LEFT 1920:UP 1921:- 1928:LEFT 1929:- 1991:UP 1992:LEFT 1993:- 2000:DOWN 2001:- 2018:RIGHT 2019:- 2063:DOWN 2064:- 2099:RIGHT 2100:DOWN 2101:- 2108:RIGHT 2109:- 2153:DOWN 2154:RIGHT 2155:- 2171:DOWN 2172:- 2502:UP 2503:- 2511:RIGHT 2512:UP 2513:- 2529:RIGHT 2530:UP 2531:- 2547:RIGHT 2548:- 2673:DOWN 2674:- 2682:RIGHT 2683:DOWN 2684:- 2691:RIGHT 2692:- 2718:UP 2719:RIGHT 2720:- 2727:DOWN 2728:- 2799:LEFT 2800:DOWN 2801:- 2808:LEFT 2809:- 2970:DOWN 2971:- 2979:RIGHT 2980:- 3150:UP 3151:- 3195:RIGHT 3196:UP 3197:- 3204:RIGHT 3205:- 3598:UP 3599:- 3606:RIGHT 3607:- 3622:UP 3623:- 3630:RIGHT 3631:- 3638:UP 3639:RIGHT 3640:- 3646:DOWN 3647:- 3662:RIGHT 3663:- 3694:DOWN 3695:RIGHT 3696:- 3726:DOWN 3727:- 3750:RIGHT 3751:DOWN 3752:- 3758:LEFT 3759:- 3774:UP 3775:- 3790:LEFT 3791:- 3806:UP 3807:- 3814:LEFT 3815:UP 3816:- 3822:LEFT 3823:- 3838:UP 3839:- 3846:LEFT 3847:UP 3848:- 3870:RIGHT 3871:- 3878:UP 3879:- 3886:RIGHT 3887:- 3910:DOWN 3911:- 3958:RIGHT 3959:- 3982:DOWN 3983:- 3990:RIGHT 3991:DOWN 3992:- 3998:RIGHT 3999:- 4410:DOWN 4411:- 4426:RIGHT 4427:- 4434:DOWN 4435:RIGHT 4436:- 4506:DOWN 4507:- 4538:LEFT 4539:- 4626:DOWN 4627:- 4642:RIGHT 4643:- 4754:DOWN 4755:RIGHT 4756:- 4762:DOWN 4763:- 4770:LEFT 4771:- 4882:UP 4883:- 4890:LEFT 4891:UP 4892:- 4914:RIGHT 4915:- 5010:UP 5011:- 5034:RIGHT 5035:- 5042:UP 5043:RIGHT 5044:- 5074:DOWN 5075:- 5106:LEFT 5107:- 5130:DOWN 5131:LEFT 5132:- 5234:DOWN 5235:- 5282:RIGHT 5283:- 5370:DOWN 5371:RIGHT 5372:- 5875:UP 5876:- 5883:RIGHT 5884:UP 5885:- 5891:RIGHT 5892:- 5899:DOWN 5900:- 5931:RIGHT 5932:- 5947:UP 5948:RIGHT 5949:- 5971:UP 5972:- 5987:LEFT 5988:UP 5989:- 6019:RIGHT 6020:- 6027:UP 6028:RIGHT 6029:- 6035:UP 6036:- 6043:LEFT 6044:- 6067:DOWN 6068:LEFT 6069:- 6075:DOWN 6076:- 6099:LEFT 6100:- 6155:UP 6156:- 6171:LEFT 6172:UP 6173:- 6179:LEFT 6180:- 6187:DOWN 6188:- 6219:RIGHT 6220:DOWN 6221:- 6674:UP 6675:- 6688:RIGHT 6689:- 6716:UP 6717:RIGHT 6718:- 6751:UP 6752:- 6758:RIGHT 6759:UP 6760:- 6772:RIGHT 6773:- 6779:DOWN 6780:- 6793:LEFT 6794:DOWN 6795:- 6800:LEFT 6801:- 6807:UP 6808:- 6814:LEFT 6815:- 6856:DOWN 6857:LEFT 6858:- 6870:DOWN 6871:- 6898:RIGHT 6899:- 6905:DOWN 6906:- 6926:RIGHT 6927:- 6933:UP 6934:- 6954:RIGHT 6955:- 6961:UP 6962:RIGHT 6963:- 7024:UP 7025:- 7031:RIGHT 7032:UP 7033:- 7038:RIGHT 7039:- 7059:UP 7060:- 7094:LEFT 7095:- 7150:DOWN 7151:- 7157:LEFT 7158:DOWN 7159:- 7164:LEFT 7165:- 7192:UP 7193:- 7199:LEFT 7200:UP 7201:- 7206:LEFT 7207:- 7220:DOWN 7221:- 7241:LEFT 7242:- 7248:DOWN 7249:- 7276:RIGHT 7277:- 7360:UP 7361:- 7367:RIGHT 7368:UP 7369:- 7374:RIGHT 7375:- 7894:DOWN 7895:- 7908:RIGHT 7909:- 7929:UP 7930:- 7950:LEFT 7951:- 7971:DOWN 7972:- 7978:LEFT 7979:- 8027:DOWN 8028:- 8034:LEFT 8035:DOWN 8036:- 8041:LEFT 8042:- 8048:DOWN 8049:- 8062:LEFT 8063:DOWN 8064:- 8090:LEFT 8091:- 8118:UP 8119:- 8139:LEFT 8140:UP 8141:- 8188:RIGHT 8189:UP 8190:- 8202:LEFT 8203:- 8223:DOWN 8224:- 8244:RIGHT 8245:DOWN 8246:- 8251:RIGHT 8252:- 8265:UP 8266:RIGHT 8267:- 8321:DOWN 8322:- 8328:RIGHT 8329:DOWN 8330:- 8349:RIGHT 8350:- 8356:DOWN 8357:RIGHT 8358:- 8363:DOWN 8364:- 8384:LEFT 8385:- 8391:DOWN 8392:LEFT 8393:- 8426:UP 8427:- 8447:RIGHT 8448:- 8475:UP 8476:RIGHT 8477:- 8489:DOWN 8490:RIGHT 8491:- 8496:DOWN 8497:- 8510:RIGHT 8511:- 8524:DOWN 8525:RIGHT 8526:- 8566:UP 8567:RIGHT 8568:- 8573:UP 8574:- 8587:LEFT 8588:- 8608:UP 8609:- 8622:LEFT 8623:- 8636:DOWN 8637:RIGHT 8638:- 8643:DOWN 8644:- 8657:LEFT 8658:- 8664:DOWN 8665:- 8671:RIGHT 8672:- 8706:UP 8707:RIGHT 8708:- 8713:UP 8714:- 8727:LEFT 8728:- 8741:UP 8742:LEFT 8743:- 8748:UP 8749:- 8762:LEFT 8763:- 8776:DOWN 8777:RIGHT 8778:- 8783:DOWN 8784:- 8797:LEFT 8798:- 8804:DOWN 8805:- 8811:RIGHT 8812:- 8846:UP 8847:RIGHT 8848:- 8853:UP 8854:- 8867:LEFT 8868:- 8881:UP 8882:LEFT 8883:- 8888:UP 8889:- 8902:LEFT 8903:- 8916:DOWN 8917:RIGHT 8918:- 8923:DOWN 8924:- 8937:LEFT 8938:- 8944:DOWN 8945:- 8951:RIGHT 8952:- 8986:UP 8987:RIGHT 8988:- 8993:UP 8994:- 9007:LEFT 9008:- 9021:UP 9022:LEFT 9023:- 9028:UP 9029:- 9042:LEFT 9043:- 9056:DOWN 9057:RIGHT 9058:- 9063:DOWN 9064:- 9077:LEFT 9078:- 9084:DOWN 9085:- 9091:RIGHT 9092:- 9126:UP 9127:RIGHT 9128:- 9133:UP 9134:- 9147:LEFT 9148:- 9161:UP 9162:LEFT 9163:- 9168:UP 9169:- 9182:LEFT 9183:- 9504:DOWN 9505:- 9532:RIGHT 9533:- 9539:DOWN 9540:- 9553:RIGHT 9554:DOWN 9555:- 9567:LEFT 9568:- 9609:DOWN 9610:LEFT 9611:- 9665:UP 9666:- 9679:LEFT 9680:UP 9681:- 9742:LEFT 9743:- 9749:UP 9750:LEFT 9751:- 9763:UP 9764:LEFT 9765:- 9770:DOWN 9771:- 9798:RIGHT 9799:- 9805:DOWN 9806:RIGHT 9807:- 9910:DOWN 9911:- 9938:RIGHT 9939:- 9973:DOWN 9974:- 9994:LEFT 9995:DOWN 9996:- 10001:LEFT 10002:- 10015:UP 10016:- 10022:LEFT 10023:- 10057:UP 10058:RIGHT 10059:- 10099:UP 10100:RIGHT 10101:- 10120:DOWN 10121:- 10134:RIGHT 10135:DOWN 10136:- 10141:RIGHT 10142:- 10558:UP 10559:- 10570:RIGHT 10571:- 10624:DOWN 10625:RIGHT 10626:- 10648:UP 10649:- 10654:LEFT 10655:- 10660:UP 10661:- 10672:LEFT 10673:UP 10674:- 10678:LEFT 10679:- 10690:DOWN 10691:- 10726:RIGHT 10727:DOWN 10728:- 10732:RIGHT 10733:- 10750:DOWN 10751:- 10774:RIGHT 10775:DOWN 10776:- 10780:RIGHT 10781:- 10810:UP 10811:RIGHT 10812:- 10816:UP 10817:- 10822:LEFT 10823:- 10864:UP 10865:LEFT 10866:- 10906:UP 10907:- 10918:RIGHT 10919:- 10924:UP 10925:- 10948:RIGHT 10949:- 10978:UP 10979:- 10996:RIGHT 10997:- 11032:DOWN 11033:- 11038:RIGHT 11039:DOWN 11040:- 11080:LEFT 11081:DOWN 11082:- 11092:LEFT 11093:DOWN 11094:- 11098:LEFT 11099:- 11116:UP 11117:- 11140:RIGHT 11141:UP 11142:- 11158:RIGHT 11159:- 11170:DOWN 11171:RIGHT 11172:- 11188:DOWN 11189:- 11194:RIGHT 11195:DOWN 11196:- 11224:RIGHT 11225:- 11710:A 11711:- 11811:DOWN 11812:- 11827:RIGHT 11828:- 11859:UP 11860:- 11875:RIGHT 11876:UP 11877:- 11895:LEFT 11896:- 11915:DOWN 11916:LEFT 11917:- 11963:UP 11964:LEFT 11965:- 11971:UP 11972:- 11979:LEFT 11980:- 11987:DOWN 11988:- 12027:RIGHT 12028:- 12179:DOWN 12180:- 12195:RIGHT 12196:DOWN 12197:- 12203:RIGHT 12204:- 12639:UP 12640:- 12663:RIGHT 12664:- 12671:UP 12672:RIGHT 12673:- 12687:DOWN 12688:- 12711:RIGHT 12712:- 12719:DOWN 12720:- 12727:RIGHT 12728:- 12743:DOWN 12744:RIGHT 12745:- 12759:DOWN 12760:- 12767:RIGHT 12768:DOWN 12769:- 12775:RIGHT 12776:- 12791:DOWN 12792:- 12815:LEFT 12816:- 12831:DOWN 12832:LEFT 12833:- 12959:UP 12960:- 12983:RIGHT 12984:- 13625:DOWN 13626:RIGHT 13627:- 13632:DOWN 13633:- 13667:LEFT 13668:- 13681:DOWN 13682:LEFT 13683:- 13709:UP 13710:- 13744:LEFT 13745:- 13751:UP 13752:LEFT 13753:- 13758:UP 13759:- 13786:RIGHT 13787:UP 13788:- 13793:RIGHT 13794:- 13800:DOWN 13801:- 13870:RIGHT 13871:- 13905:DOWN 13906:RIGHT 13907:- 13919:DOWN 13920:- 14328:DOWN 14329:- 14342:RIGHT 14343:DOWN 14344:- 14377:RIGHT 14378:- 14412:DOWN 14413:RIGHT 14414:- 14426:UP 14427:- 14433:RIGHT 14434:UP 14435:- 14440:RIGHT 14441:- 14517:UP 14518:- 14552:RIGHT 14553:UP 14554:- 14587:LEFT 14588:- 14650:UP 14651:LEFT 14652:- 14727:DOWN 14728:LEFT 14729:- 14734:DOWN 14735:- 14776:RIGHT 14777:- 14783:DOWN 14784:RIGHT 14785:- 14790:DOWN 14791:- 14811:RIGHT 14812:- 14818:DOWN 14819:RIGHT 14820:- 14937:UP 14938:- 14965:RIGHT 14966:UP 14967:- 14972:RIGHT 14973:- 15420:DOWN 15421:- 15432:RIGHT 15433:DOWN 15434:- 15438:RIGHT 15439:- 15498:UP 15499:RIGHT 15500:- 15504:UP 15505:- 15510:LEFT 15511:- 15522:DOWN 15523:- 15528:LEFT 15529:- 15546:DOWN 15547:LEFT 15548:- 15606:DOWN 15607:LEFT 15608:- 15630:UP 15631:- 15654:LEFT 15655:UP 15656:- 15672:RIGHT 15673:- 15696:UP 15697:RIGHT 15698:- 15720:DOWN 15721:- 15762:RIGHT 15763:- 15822:DOWN 15823:RIGHT 15824:-
```

```
lantern run games/glow-worm.lantern --input win.txt --ticks 11692 --shot 11682
```

The scripts above were made by a bot (`recordScript` from `src/host/bot.js`) that
reads the map from RAM and does a timed breadth-first search to the nearest firefly,
then to the exit. It has perfect knowledge of the cave, so it is much better at the
game than a person in the dark; it says nothing about difficulty. For that, the
playtester's "blind" bot (it knows only the cells its light has touched and re-decides
every 12 ticks) is a better guide. After these changes, on five title seeds (40, 77,
123, 200, 333), it loses its last life in caves 8, 7, 10, 10 and 8 (before: 7, 7 and 9
on three seeds), and the all-knowing "greedy" bot (no deaths before) loses 0–2 lives in
caves 9–10, clears the second lap on four seeds and dies in it on one.

## Changes after playtest

The playtest (`notes/playtest/glow-worm.md`) said "ship" with five minor bugs and one
real weakness: depth. All five bugs are fixed; each was reproduced with the
playtester's script before and after.

Bugs:

1. **START ignored during the cave intro** (and the exit slide and death): fixed.
   START now pauses in every phase but the tally, where it still skips the count.
   `--keys "0:- 60:A 62:- 90:START 92:-" --watch 'phase,paused'` shows `paused=true`
   from tick 91 during phase 0.
2. **HUD quota counting past the target** ("7/6", "31/4"): fixed. Once the exit is
   open the quota is replaced by "EXIT" and an arrow toward it.
3. **Pause box covering the worm**: fixed. The box goes on the half of the screen
   away from the head, and the cave banner is not drawn while paused.
4. **Attract worm crawling under the title text**: fixed. On the title the worm
   steers clear of the text rows and its fireflies only spawn and wander in rows 6–10.
   (`--text` still reads "DEE EST" at some ticks: the light's pebbles fall in the
   letter's cell; the screenshot is clean.)
5. **Low contrast on the game-over screen**: fixed. The cave name is in colour 4 and
   "BEST" in 3 with its number in 5.

Improvements, in the playtester's order:

1. **Knowing the caves is no longer enough.** The deep caves are darker (the light's
   base radius falls from 24 to 17 and grows 2 a firefly from cave 6, capped at the
   quota), faster (speed 10 → 6), hungrier (glow 960 → 620 frames), and their fireflies
   hop away more often. The flare now dazzles the fireflies (they hang still while it
   burns), so it is a real tool in the skittish caves, and its unused bonus grows with
   depth (100 + 25 a cave) to keep the choice. The win screen offers a second lap ("A:
   GO DEEPER"): cave 11 onward, two frames a cell faster, darker, hungrier, every
   firefly skittish, worth more, in cold blue stone, with one life back. The greedy bot,
   which cleared everything without a death before, now loses lives in caves 9–10 on
   four seeds of five; the blind bot's results hardly moved (see above), so the curve
   for a newcomer is about what it was and the change is felt by players who know the
   caves.
2. **The first death is no longer to the exit.** Cave 1's exit moved from the end of
   the starting row to the right wall four rows lower; an idle worm now bonks on plain
   rock. Every sealed exit shows a faint pulsing crack and a ring every two seconds, so
   it reads as a goal from across the dark, and its tile has a brighter crack.
3. **START in the intro, pause box away from the head**: see bugs 1 and 3.
4. **Music**: a second song for caves 6–10 and the later laps, and a quiet loop under
   the end screens (they were silent for 20 s).
5. **The banner no longer hides live play**: it shows during the intro and slides off
   its edge of the screen in the first 14 frames of movement (it stayed 50 frames).
6. **Quota clamp**: see bug 2.
7. **Title text and game-over contrast**: see bugs 4 and 5.

Also: the HUD shows the lives as a small worm's head and a number, and labels the
ready flare with "A" (the sun-and-orbs were misread as flares); the tally now closes
with a wipe into the next cave instead of a hard cut.

Left as they were, and why:

- The HUD is still an 8-pixel strip of small icons; the labels help, but a bigger HUD
  would take a row of the cave.
- Score pop-ups can overlap when two fireflies are eaten within a second (cosmetic).
- The second lap reuses the ten cave layouts rather than adding new ones: the
  challenge comes from speed, darkness and the fireflies, and the caves are the ones
  the player has learned.
- The tally of a deep cave takes up to three seconds to count; A or START skips it.
