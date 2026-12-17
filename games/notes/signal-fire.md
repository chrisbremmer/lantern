# Signal Fire — notes

## The design

Shadows climb a winding mountain path at night towards a village of three houses. You
light watch-fires on the stone plots beside the path; each fire burns the shadows that come
near it, and every shadow stopped drops kindling, which buys more fires and raises the ones
you have. Three fires, each with three levels: the **torch** (cheap, quick, weak sparks that
home in on the leading shadow), the **brazier** (a flare that burns every shadow near it at
once) and the **beacon** (a slow, long-range beam that strikes the toughest shadow in reach).
Four shadows: the wisp (small, fast), the shade (the common walker), the husk (slow,
horned, tough) and the gloom (a boss: one on wave 10, two on 15 and two on 20). A wounded
gloom tears off a pair of wisps at each quarter of its life, so a gloom wave keeps moving.
A shadow that reaches the gate puts out one of the village's ten hearths (a gloom puts out
two); lose them all and the village goes dark. Hold all twenty waves and dawn breaks.
Score is kindling value of shadows stopped x 10, plus 25 x wave per wave cleared, plus 100
per hearth still lit at dawn.

The path is read from the tile map at power-on (`scan_map`): path tiles 8-13 are walked from
the one on the top row to the village gate, and the cell centres become a list of points
8 px apart. A shadow is one number, the distance it has walked (`d`); its position is the
point `d >> 3` plus the remainder along the next step. Plots are the map's tile 7.

Feel: firelight pools on the ground around each fire (the map is redrawn with remapped
colours, clipped to an octagon per fire, in two steps of brightness; a raised fire's pool is
wider), a raised fire burns taller (a tongue of flame at level 2, a tall white-hot one at
level 3, plus one gold notch per level under the plot), embers rising from the fires, smoke
and ice-sparks when a shadow breaks, "+N" kindling numbers, a flare ring for the brazier and
a beam for the beacon, a hit flash that lights the shadow's body, red flash + shake + a
5-frame freeze when a hearth goes out, a white flash + shake + freeze when a gloom falls,
sparks thrown up from every fire and the ground tinting to dawn on the win, fades between
screens. Music: "Watch Fire" (song 0, 9.6 s loop) on the title and waves 1-10, "The Long
Night" (song 1, faster, a reedy square lead, 17 s loop) from wave 11.

## Controls

| Button | Does |
|--------|------|
| d-pad | jump the cursor to the nearest plot in that direction (it only ever stops on plots) |
| A | open the fire menu on the plot; in the menu, build / raise |
| d-pad in the menu | empty plot: LEFT torch, UP brazier, RIGHT beacon, DOWN close. Built fire: UP raise a level, DOWN put it out (half the kindling back) |
| B | in the menu: close it. Otherwise: fast-forward on/off (x3) |
| START | pause |

The menu opens on the last fire you built (on an empty plot) or on "raise" (on a fire), so
A, A builds the same again or raises a fire. On a fire at full strength, A on "raise" just
closes the menu. Putting a fire out takes two presses of A: the first turns the strip red
("PUT OUT? ... A again"), the second does it; any d-pad press in between cancels. The bottom
strip shows the highlighted choice's name, cost (red when you cannot afford it) and what it
does; the range ring shows its reach. With the menu closed it shows, between waves, the next
wave (icons and counts) and a bar counting down to it ("LAST" before wave 20), and during a
wave "THIS WAVE" with what is still on the path or yet to come, by kind.

Teaching without text: an A button bobs over the cursor until the first fire is lit; after
that a B button blinks beside ">>" until fast-forward has been tried once. Between waves,
the embers of empty plots glow when a torch is affordable and a small arrow bobs beside
every fire that can be raised now.

## Numbers

| Fire | Cost (L1/L2/L3) | Range px | Reload frames | Damage |
|------|-----------------|----------|---------------|--------|
| torch | 10 / 15 / 25 | 22 / 25 / 28 | 14 / 11 / 8 | 2 / 3 / 5 per spark |
| brazier | 20 / 30 / 45 | 18 / 21 / 24 | 50 / 44 / 38 | 4 / 7 / 11 to all in range |
| beacon | 30 / 40 / 60 | 46 / 52 / 58 | 80 / 72 / 64 | 18 / 30 / 50 to the toughest |

Shadows: life 5 / 12 / 40 / 150 (wisp / shade / husk / gloom), times `wave_mul[w] / 16` for
wave w = 0..19, where `wave_mul` is 16 19 23 28 34 41 48 56 64 72 81 90 99 108 116 128 140
152 162 170 (it climbs fastest through the middle of the night); speed 0.85 / 0.5 / 0.32 /
0.22 px a frame, +1.2% a wave; kindling 1 / 2 / 6 / 40. Start with 35 kindling; each wave
cleared pays 4 + wave. Wave 1 comes after 10 s, the others 7 s after the last wave is
cleared. The twenty waves are the `wg_kind`, `wg_count`, `wg_gap` tables (three groups a
wave); wave 15 is ten shades, two glooms, twelve wisps; wave 20 is eight husks, two glooms
240 frames apart, then 24 wisps.

Balance, measured with a bot that follows a fixed build plan with fast-forward on (scratch in
`out/games/signal-fire/bal.mjs`, not committed). Hearths left after the wave named:

| Player | Result |
|--------|--------|
| does nothing | dark on wave 2 |
| three torches, nothing more | 9 after wave 4, dark on wave 5 |
| a torch on every plot, no raises | 6 after wave 9, dark on wave 11 |
| stops building after wave 11 (20 plan steps), hoards 300 | dark on wave 15-16 (the two glooms) |
| spends at waves 1-5 and 7, then not again until 11 | 5 after wave 9, dark on wave 13 |
| spends only every third break | 6 after wave 5, wins with **4** |
| stops building after wave 15 (28 steps), hoards 500 | 6 after wave 18, dark on wave 20 |
| spends every second break | wins with 10 |
| the full plan, spending as soon as it can | wins with 10 |

So a player who keeps spending wins, a decent but lazy economy wins with a few hearths lost,
and hoarding is punished in the middle waves with warnings (lost hearths) before the end.
A full game is about 7.5 minutes (27,000 ticks for the bot that spends in every break), or 2.7 with fast-forward.

## Important globals

| Global | Meaning |
|--------|---------|
| `state` | 0 title, 1 play, 2 game over, 3 win; `state_t` frames in it; `trans_out` fade-out frames |
| `wave`, `wave_on`, `countdown` | the wave in progress or next; shadows coming; frames until the next wave |
| `gi`, `g_left`, `g_timer` | the spawner: group 0-2 of the wave, shadows left in it, frames to the next |
| `kindling`, `hearths`, `score` | money, lives (10), score |
| `wave_h0` | hearths when the wave began: "HELD!" if none went out, otherwise "SURVIVED" |
| `best`, `best_wave` | save slot 0 (best score) and slot 1 (most waves cleared) |
| `sel`, `menu`, `mopt` | the plot under the cursor (index into `plot_x/plot_y`), menu open, option (0 left, 1 up, 2 right, 3 down) |
| `sell_arm` | "put out" was pressed once; the next A puts the fire out |
| `fast`, `ff_used`, `paused`, `ending` | fast-forward, B has been tried, pause, frames left of the end-of-game moment |
| `towers[i]` | the fire on plot i: `kind` 0 none/1 torch/2 brazier/3 beacon, `lvl` 0-2, `cd`, `spent` |
| `shadows[i]` | `alive`, `kind`, `d` (px walked), `hp`, `x`, `y`, `shed` (a gloom's wisp pairs so far) |
| `wave_mul` | shadow life per wave, in sixteenths |
| `plot_x`, `plot_y`, `plot_n` | the 14 plots in map cells, in reading order |
| `path_px`, `path_py`, `path_n`, `path_len` | the walked path, pixel centres (63 points), length in px |
| `alive_n`, `rem` | shadows on the path this frame; what is left of this wave by kind (bottom strip) |

Plot indices (cell x, y): 0 (5,2) 1 (15,2) 2 (8,3) 3 (15,5) 4 (19,5) 5 (2,6) 6 (7,6)
7 (12,6) 8 (15,9) 9 (19,9) 10 (3,10) 11 (7,10) 12 (11,10) 13 (19,12). The cursor starts on 2.

## Input scripts

All from power-on, with `node src/cli/lantern.js run games/signal-fire.lantern --keys "..."`
(or put the script in a file and use `--input`). The long bot scripts only replay while the
update logic and its use of `rnd()` stay the same. All of these were re-run on the final cart.

**Title**: no input. Take `--shot 40` (PRESS A shows on frames where `(state_t >> 4) & 1 == 0`).

**The first fires, the menus, pause** (a new player's first half-minute: build two torches,
then open the menu on a plot and pick the beacon you cannot afford yet — red cost, buzz; then
B closes it, B turns on fast-forward, START pauses):

```
0:- 60:A 62:- 150:A 152:- 175:A 177:- 230:DOWN 232:- 260:A 262:- 280:A 282:- 330:DOWN 332:- 360:A 362:- 380:RIGHT 382:- 400:A 402:- 440:B 442:- 470:B 472:- 600:START 602:-
```

Shots / `--text`: 155 (build menu, torch chosen), 385 (beacon chosen, red 30, range ring),
405 (deny: the kindling counter blinks red), 620 (PAUSED; the strip says THIS WAVE).
At 210 and 300 (menu closed, between waves) the plots' embers glow on alternate 16-frame
beats and an arrow bobs beside each torch (raise affordable); from the first fire the B
button blinks beside ">>" whenever the menu is closed, until B turns fast-forward on at 470.

**Raise, then put out with two presses** (torch on plot 2, open it again: UP raise is
chosen; DOWN chooses put out; the first A arms it, the second puts it out):

```
0:- 60:A 62:- 150:A 152:- 175:A 177:- 200:A 202:- 215:DOWN 217:- 230:A 232:- 250:A 252:-
```

`--text 220` "PUT OUT +5 press A twice"; `--text 240` "PUT OUT? +5 A again" (red); `--text 260`
kindling 25 to 30 and the menu closed.

**A fully raised fire** (the playtest's B2 script: the torch on plot 6 is raised to level 3
by 2224; A on "TORCH at full strength" now closes the menu; the next DOWN moves the cursor
and the fire stays):

```
0:- 60:A 62:- 106:A 108:- 112:A 114:- 128:DOWN 130:- 134:A 136:- 140:A 142:- 2200:A 2202:- 2206:A 2208:- 2216:A 2218:- 2222:A 2224:- 2232:A 2234:- 2248:A 2250:- 2264:DOWN 2266:- 2280:A 2282:-
```

`--text 2250`: kindling 12 in colour 6 (no red), strip shows the wave preview.

**Banner and menu** (the playtest's B3 script: a raise menu opens while "HELD!" shows):

```
0:- 60:A 62:- 106:A 108:- 112:A 114:- 128:DOWN 130:- 134:A 136:- 140:A 142:- 1140:A 1142:-
```

`--shot 1150`: the banner sits low (y 88) because the cursor is on a middle row, and is
already sliding away because a menu is open.

**Mid-game**: the cart's `demo:` line (`--demo`), the full plan with fast-forward on; by tick
3,600 it is on wave 8. Tick 3,544 (a beacon strike) is the poster.

**Game over** (three torches, nothing more; husks break through on wave 5 from about tick
2,140, the village goes dark at 2,280, the result screen follows at ~2,376):

```
0:- 40:A 42:- 58:A 59:- 60:LEFT 61:- 62:A 63:- 65:DOWN 66:- 68:A 69:- 70:LEFT 71:- 72:A 73:- 75:RIGHT 76:- 78:A 79:- 80:LEFT 81:- 82:A 83:- 85:B 86:-
```

Shots: 2,200 (hearths going out, red flash), 2,450 ("Lasted 4 of 20 waves").

**Lost to the glooms** (builds 20 steps of the plan by wave 11, then hoards; wave 15's
glooms and their wisps take 9 hearths between 7,140 and 7,400; dark on wave 16 at about
8,054; run `--ticks 8200`):

```
0:- 40:A 42:- 58:A 59:- 60:LEFT 61:- 62:A 63:- 65:DOWN 66:- 68:A 69:- 70:LEFT 71:- 72:A 73:- 75:RIGHT 76:- 78:A 79:- 80:LEFT 81:- 82:A 83:- 1099:B 1100:- 1102:LEFT 1103:- 1104:DOWN 1105:- 1107:A 1108:- 1109:UP 1110:- 1111:A 1112:- 1675:RIGHT 1676:- 1678:A 1679:- 1680:RIGHT 1681:- 1682:A 1683:- 1950:LEFT 1951:- 1952:UP 1953:- 1954:UP 1955:- 1957:A 1958:- 1959:A 1960:- 2041:DOWN 2042:- 2044:A 2045:- 2046:A 2047:- 2400:RIGHT 2401:- 2402:RIGHT 2403:- 2405:A 2406:- 2407:RIGHT 2408:- 2409:A 2410:- 2435:LEFT 2436:- 2438:A 2439:- 2440:A 2441:- 2929:LEFT 2930:- 2931:DOWN 2932:- 2934:A 2935:- 2936:A 2937:- 3049:DOWN 3050:- 3051:UP 3052:- 3053:UP 3054:- 3056:A 3057:- 3058:UP 3059:- 3060:A 3061:- 3420:LEFT 3421:- 3422:LEFT 3423:- 3424:DOWN 3425:- 3427:A 3428:- 3429:A 3430:- 3510:RIGHT 3511:- 3513:A 3514:- 3515:LEFT 3516:- 3517:A 3518:- 3580:A 3581:- 3582:A 3583:- 4008:RIGHT 4009:- 4011:A 4012:- 4013:RIGHT 4014:- 4015:A 4016:- 4038:LEFT 4039:- 4040:LEFT 4041:- 4042:LEFT 4043:- 4044:LEFT 4045:- 4047:A 4048:- 4049:LEFT 4050:- 4051:A 4052:- 4279:LEFT 4280:- 4282:A 4283:- 4284:RIGHT 4285:- 4286:A 4287:- 4634:RIGHT 4635:- 4636:UP 4637:- 4639:RIGHT 4640:- 4641:UP 4642:- 4644:RIGHT 4645:- 4646:UP 4647:- 4649:A 4650:- 4651:A 4652:- 4654:DOWN 4655:- 4657:A 4658:- 4659:A 4660:- 4662:RIGHT 4663:- 4665:A 4666:- 4667:A 4668:-
```

**Win** (the full plan with fast-forward; the first gloom, wave 10, sheds its first wisps at about
4,410 and falls at 4,632; wave 20's glooms from about 9,300; dawn at about 9,796 with all
ten hearths, 16,910 points; run `--ticks 9900`):

```
0:- 40:A 42:- 58:A 59:- 60:LEFT 61:- 62:A 63:- 65:DOWN 66:- 68:A 69:- 70:LEFT 71:- 72:A 73:- 75:RIGHT 76:- 78:A 79:- 80:LEFT 81:- 82:A 83:- 1099:B 1100:- 1102:LEFT 1103:- 1104:DOWN 1105:- 1107:A 1108:- 1109:UP 1110:- 1111:A 1112:- 1675:RIGHT 1676:- 1678:A 1679:- 1680:RIGHT 1681:- 1682:A 1683:- 1950:LEFT 1951:- 1952:UP 1953:- 1954:UP 1955:- 1957:A 1958:- 1959:A 1960:- 2041:DOWN 2042:- 2044:A 2045:- 2046:A 2047:- 2400:RIGHT 2401:- 2402:RIGHT 2403:- 2405:A 2406:- 2407:RIGHT 2408:- 2409:A 2410:- 2435:LEFT 2436:- 2438:A 2439:- 2440:A 2441:- 2929:LEFT 2930:- 2931:DOWN 2932:- 2934:A 2935:- 2936:A 2937:- 3049:DOWN 3050:- 3051:UP 3052:- 3053:UP 3054:- 3056:A 3057:- 3058:UP 3059:- 3060:A 3061:- 3420:LEFT 3421:- 3422:LEFT 3423:- 3424:DOWN 3425:- 3427:A 3428:- 3429:A 3430:- 3510:RIGHT 3511:- 3513:A 3514:- 3515:LEFT 3516:- 3517:A 3518:- 3580:A 3581:- 3582:A 3583:- 4008:RIGHT 4009:- 4011:A 4012:- 4013:RIGHT 4014:- 4015:A 4016:- 4038:LEFT 4039:- 4040:LEFT 4041:- 4042:LEFT 4043:- 4044:LEFT 4045:- 4047:A 4048:- 4049:LEFT 4050:- 4051:A 4052:- 4279:LEFT 4280:- 4282:A 4283:- 4284:RIGHT 4285:- 4286:A 4287:- 4634:RIGHT 4635:- 4636:UP 4637:- 4639:RIGHT 4640:- 4641:UP 4642:- 4644:RIGHT 4645:- 4646:UP 4647:- 4649:A 4650:- 4651:A 4652:- 4654:DOWN 4655:- 4657:A 4658:- 4659:A 4660:- 4662:RIGHT 4663:- 4665:A 4666:- 4667:A 4668:- 5000:RIGHT 5001:- 5003:A 5004:- 5005:A 5006:- 5244:RIGHT 5245:- 5247:A 5248:- 5249:A 5250:- 5742:LEFT 5743:- 5744:LEFT 5745:- 5746:LEFT 5747:- 5748:DOWN 5749:- 5751:A 5752:- 5753:A 5754:- 5822:RIGHT 5823:- 5825:A 5826:- 5827:A 5828:- 6240:RIGHT 6241:- 6242:RIGHT 6243:- 6245:A 6246:- 6247:A 6248:- 6299:LEFT 6300:- 6302:A 6303:- 6304:A 6305:- 6481:LEFT 6482:- 6483:LEFT 6484:- 6485:LEFT 6486:- 6488:A 6489:- 6490:A 6491:- 6881:LEFT 6882:- 6884:A 6885:- 6886:A 6887:- 6932:UP 6933:- 6935:UP 6936:- 6938:UP 6939:- 6941:UP 6942:- 6944:A 6945:- 6946:RIGHT 6947:- 6948:A 6949:- 7000:RIGHT 7001:- 7002:RIGHT 7003:- 7005:RIGHT 7006:- 7007:RIGHT 7008:- 7010:RIGHT 7011:- 7012:RIGHT 7013:- 7015:A 7016:- 7017:UP 7018:- 7019:A 7020:- 7022:RIGHT 7023:- 7024:DOWN 7025:- 7026:DOWN 7027:- 7029:A 7030:- 7031:RIGHT 7032:- 7033:A 7034:- 7385:LEFT 7386:- 7387:UP 7388:- 7390:A 7391:- 7392:A 7393:- 7549:RIGHT 7550:- 7551:DOWN 7552:- 7554:A 7555:- 7556:A 7557:- 7841:UP 7842:- 7844:A 7845:- 7846:A 7847:- 8278:LEFT 8279:- 8280:LEFT 8281:- 8282:LEFT 8283:- 8284:LEFT 8285:- 8286:DOWN 8287:- 8289:A 8290:- 8291:A 8292:- 8392:LEFT 8393:- 8395:A 8396:- 8397:A 8398:- 8624:UP 8625:- 8627:A 8628:- 8629:A 8630:- 8743:RIGHT 8744:- 8745:RIGHT 8746:- 8748:A 8749:- 8750:A 8751:- 9033:RIGHT 9034:- 9035:DOWN 9036:- 9037:DOWN 9038:- 9040:A 9041:- 9042:A 9043:- 9386:LEFT 9387:- 9388:UP 9389:- 9390:UP 9391:- 9392:LEFT 9393:- 9394:LEFT 9395:- 9397:A 9398:- 9399:A 9400:- 9543:RIGHT 9544:- 9545:RIGHT 9546:- 9548:A 9549:- 9550:A 9551:- 9679:RIGHT 9680:- 9681:DOWN 9682:- 9683:DOWN 9684:- 9686:RIGHT 9687:- 9688:DOWN 9689:- 9690:DOWN 9691:- 9693:DOWN 9694:- 9696:A 9697:- 9698:A 9699:-
```

Shots: 4,440 (a gloom with its torn-off wisps), 9,500 (wave 20), 9,740 (THE LAST SHADOW
FALLS, sparks), 9,850 (DAWN, THE VILLAGE SLEPT SAFE).

**A decent, lazy game** (the same plan, but spends only in every third break; loses 4 hearths
on wave 5, 1 on 10 and 1 on 20, wins with 4 at about 10,676, 16,130 points; run `--ticks
10800`):

```
0:- 40:A 42:- 58:A 59:- 60:LEFT 61:- 62:A 63:- 65:DOWN 66:- 68:A 69:- 70:LEFT 71:- 72:A 73:- 75:RIGHT 76:- 78:A 79:- 80:LEFT 81:- 82:A 83:- 1099:B 1100:- 1102:LEFT 1103:- 1104:DOWN 1105:- 1107:A 1108:- 1109:UP 1110:- 1111:A 1112:- 2750:RIGHT 2751:- 2753:RIGHT 2754:- 2756:RIGHT 2757:- 2759:A 2760:- 2761:RIGHT 2762:- 2763:A 2764:- 2766:LEFT 2767:- 2768:UP 2769:- 2770:UP 2771:- 2773:A 2774:- 2775:A 2776:- 2778:DOWN 2779:- 2781:A 2782:- 2783:A 2784:- 2786:RIGHT 2787:- 2788:RIGHT 2789:- 2791:A 2792:- 2793:RIGHT 2794:- 2795:A 2796:- 3974:LEFT 3975:- 3977:A 3978:- 3979:A 3980:- 3982:LEFT 3983:- 3984:DOWN 3985:- 3987:A 3988:- 3989:A 3990:- 3992:DOWN 3993:- 3994:UP 3995:- 3996:UP 3997:- 3999:A 4000:- 4001:UP 4002:- 4003:A 4004:- 4006:LEFT 4007:- 4008:LEFT 4009:- 4010:DOWN 4011:- 4013:A 4014:- 4015:A 4016:- 4018:RIGHT 4019:- 4021:A 4022:- 4023:LEFT 4024:- 4025:A 4026:- 5520:A 5521:- 5522:A 5523:- 5525:RIGHT 5526:- 5528:A 5529:- 5530:RIGHT 5531:- 5532:A 5533:- 5535:LEFT 5536:- 5537:LEFT 5538:- 5539:LEFT 5540:- 5541:LEFT 5542:- 5544:A 5545:- 5546:LEFT 5547:- 5548:A 5549:- 5551:LEFT 5552:- 5554:A 5555:- 5556:RIGHT 5557:- 5558:A 5559:- 5561:RIGHT 5562:- 5563:UP 5564:- 5566:A 5567:- 5568:A 5569:- 5571:DOWN 5572:- 5574:A 5575:- 5576:A 5577:- 5579:RIGHT 5580:- 5582:A 5583:- 5584:A 5585:- 6941:RIGHT 6942:- 6944:A 6945:- 6946:A 6947:- 6949:RIGHT 6950:- 6952:A 6953:- 6954:A 6955:- 6957:LEFT 6958:- 6959:LEFT 6960:- 6961:LEFT 6962:- 6963:DOWN 6964:- 6966:A 6967:- 6968:A 6969:- 6971:RIGHT 6972:- 6974:A 6975:- 6976:A 6977:- 6979:RIGHT 6980:- 6981:RIGHT 6982:- 6984:A 6985:- 6986:A 6987:- 8553:LEFT 8554:- 8556:A 8557:- 8558:A 8559:- 8561:LEFT 8562:- 8563:LEFT 8564:- 8565:LEFT 8566:- 8568:A 8569:- 8570:A 8571:- 8573:LEFT 8574:- 8576:A 8577:- 8578:A 8579:- 8581:UP 8582:- 8584:A 8585:- 8586:RIGHT 8587:- 8588:A 8589:- 8591:RIGHT 8592:- 8593:RIGHT 8594:- 8596:A 8597:- 8598:UP 8599:- 8600:A 8601:- 8603:RIGHT 8604:- 8605:DOWN 8606:- 8607:DOWN 8608:- 8610:A 8611:- 8612:RIGHT 8613:- 8614:A 8615:- 8617:LEFT 8618:- 8619:UP 8620:- 8622:A 8623:- 8624:A 8625:- 8627:RIGHT 8628:- 8629:DOWN 8630:- 8632:A 8633:- 8634:A 8635:-
```

**Pause during a gloom's death flash** (the Win script up to 4,633, then START):

```
0:- 40:A 42:- 58:A 59:- 60:LEFT 61:- 62:A 63:- 65:DOWN 66:- 68:A 69:- 70:LEFT 71:- 72:A 73:- 75:RIGHT 76:- 78:A 79:- 80:LEFT 81:- 82:A 83:- 1099:B 1100:- 1102:LEFT 1103:- 1104:DOWN 1105:- 1107:A 1108:- 1109:UP 1110:- 1111:A 1112:- 1675:RIGHT 1676:- 1678:A 1679:- 1680:RIGHT 1681:- 1682:A 1683:- 1950:LEFT 1951:- 1952:UP 1953:- 1954:UP 1955:- 1957:A 1958:- 1959:A 1960:- 2041:DOWN 2042:- 2044:A 2045:- 2046:A 2047:- 2400:RIGHT 2401:- 2402:RIGHT 2403:- 2405:A 2406:- 2407:RIGHT 2408:- 2409:A 2410:- 2435:LEFT 2436:- 2438:A 2439:- 2440:A 2441:- 2929:LEFT 2930:- 2931:DOWN 2932:- 2934:A 2935:- 2936:A 2937:- 3049:DOWN 3050:- 3051:UP 3052:- 3053:UP 3054:- 3056:A 3057:- 3058:UP 3059:- 3060:A 3061:- 3420:LEFT 3421:- 3422:LEFT 3423:- 3424:DOWN 3425:- 3427:A 3428:- 3429:A 3430:- 3510:RIGHT 3511:- 3513:A 3514:- 3515:LEFT 3516:- 3517:A 3518:- 3580:A 3581:- 3582:A 3583:- 4008:RIGHT 4009:- 4011:A 4012:- 4013:RIGHT 4014:- 4015:A 4016:- 4038:LEFT 4039:- 4040:LEFT 4041:- 4042:LEFT 4043:- 4044:LEFT 4045:- 4047:A 4048:- 4049:LEFT 4050:- 4051:A 4052:- 4279:LEFT 4280:- 4282:A 4283:- 4284:RIGHT 4285:- 4286:A 4287:- 4634:START 4636:-
```

`--shot 4650`: the pause box in normal colours although `flash_white` is still 9.

## Changes after playtest

Playtest `notes/playtest/signal-fire.md` (verdict: ship). Fixed, most severe first:

- **B2** maxed fire: A on "at full strength" closes the menu with a soft blip — no deny buzz,
  no red kindling. Putting out any fire now takes a second A ("PUT OUT? ... A again"), so the
  playtester's accidental sale cannot happen.
- **B1** win moment: no HELD banner on the last wave; the bottom strip says "THE LAST SHADOW
  FALLS" (or "THE LAST HEARTH GOES OUT") through the ending and the fade; beams, floaters and
  the white flash now settle during the ending. The "1.6 s white-out" the playtester saw was
  a gloom's `flash_white` frozen for the whole ending; it now decays.
- **B3** the banner is drawn after the cursor but moves to y 88 when the cursor is on the
  middle rows, and slides away at once when a menu opens.
- **B4** a pause ignores the red and white flashes.
- **B5** the A hint drops below the cursor on the top-row plots.
- **B6** the pause box is 108 px wide with even margins.
- **B7** "HELD!" only after a wave with no hearth lost, otherwise "SURVIVED"; the result says
  "Lasted N of 20 waves"; the first game ever sets a best without "NEW BEST!".

Improvements, in the playtester's order:

1. **Difficulty curve (U1)**: shadow life follows a per-wave table that climbs fastest through
   waves 5-15; glooms are weaker (150 base life) but tear off wisps; wave 20 has two glooms,
   spaced, behind husks, instead of three. See the balance table above: hoarders now leak
   from wave 5-9 on; a lazy-but-spending player wins with 4; the old "one exact economy or
   lose on wave 20" wall is gone.
2. B2 (above). 3. B1 (above).
4. **Fire levels (U4)**: taller flames per level, wider firelight, clearer gold notches.
5. **Spending and fast-forward prompts (U3, U2)**: glowing embers on plots and bobbing arrows
   on raisable fires between waves; a B button beside ">>" until B is tried.
6. B3 (above).
7. **Gloom waves (U2)**: wounded glooms shed wisp pairs; wave 15 has shades ahead of its glooms.
8. **Music**: a second, longer song for waves 11-20.

Also: **U6** the bottom strip during a wave now shows "THIS WAVE" and what is left of it.

Left as they are, and why:

- **U5** the menu remembering the last fire built: kept. It makes A, A fast for a player who
  is building a row of torches, and with B2 fixed the costly trap (a sale) is gone; the strip
  names the fire before the second A.
- **Gloom walks alone at the end of wave 10** (U2): shorter than before (the shed wisps fill
  some of it) but the last ~10 s with fast-forward off is still one slow boss; fast-forward is
  now taught.
- **The octagonal pools' stepped edges**: unchanged; a rounder clip would cost several more
  `tiles` calls per fire and the pools already take a third of the frame at the end.
- No targeting choice, no early-wave call, one map: out of scope for this pass.

## What is weak or unfinished

- Gloom waves are still DPS checks: a defence that cannot kill a gloom loses 6-9 hearths in
  one wave (the glooms plus their wisps). The warning is the "GLOOM!" banner and the preview,
  not a gentle slope.
- Once a full build is reached (about wave 15 for a good player) the last waves hold easily;
  the score, not survival, separates good players there.
- No way to call a wave early, and no targeting choice for the fires.
- The cursor jumps between plots only; that is quick, but a plot that is "behind" another
  can take two presses.
- Firelight pools are octagons made of three rectangles; at their edge the steps show.
- The music was checked as data and level only (`lantern sound`, a WAV's loudness), not by ear.
