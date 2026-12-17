# Lumen Racer — notes

## Design

A night drive in pseudo-3D. The road is a list of segments, each with a curve, a
height and up to two roadside objects; every frame the next 90 segment edges are
projected and the road is filled row by row from near to far, with a crest line that
hides whatever lies behind a hill. Roadside lanterns, pines, cottages, rocks, curve
signs and traffic are "billboards": runs of sprite pixels drawn with `fill()` at any
scale, with half- and quarter-resolution run tables for distant objects (lights win the
downsample, so far lanterns and tail lights still glow). Distance darkens everything
that is not a light, so the horizon is a string of lanterns and red tail lights.

The loop: hold A, steer through the bends (curves push the car outwards in proportion
to speed squared, so hairpins need the brake), pass traffic ("PASS +50", or "CLOSE
+150" for a pass at speed with little room), and reach each checkpoint arch before the
clock runs out. Each checkpoint adds the seconds for the next leg. At a stage clear at
most 10 spare seconds go on into the next stage; the rest is paid as 100 points a
second, so the clock does not pile up and the last stage is the tense one. Hitting a
lantern, sign, rock or tree drops you to 15% of your speed (freeze frame, flash,
sparks). Running into a car drops you below its speed and fishtails the car with no
steering for a moment (16, 24, 32 frames on stages 1-3). Three stages: **Meadow Lane**
(gentle bends, cottages, traffic keeps its lane), **Moonlit Hills** (crests that hide
the road; cars change lane now and then, always blinking first), **Cinder Pass**
(hairpins and S-bends, more traffic, cars that come in side-by-side pairs, and cars
that pull into your lane as you close on them, blinking first). Finish all three to
get home; the time left is a bonus of 100 per second shown. Each stage's best time is
saved and shown on the stage-clear panel and, every few seconds, on the title.

## Controls

- A: accelerate. B: brake (the tail lights flare). LEFT/RIGHT: steer (needs speed).
- START: pause / resume during the countdown and a stage (music stops while paused).
- A or START on the title and end screens. On the countdown, holding A revs the engine.

## Screens and timing

TITLE (0) -> COUNT (1, 160 frames: three red lights, then green) -> PLAY (2) ->
CLEAR (3, 150 frames, fades out) -> LOAD (6, a few frames on black while the next
track is built) -> COUNT ... After stage 3, CLEAR -> WIN (5). The clock reaching 0 in
PLAY -> OVER (4). End screens take A after 60 frames and go back to the title through
LOAD. Each stage starts its own song (0 meadow, 1 hills, 2 pass; the title plays 0).

## Time

Each leg is timed at `stage_pace[s]` segments per second (29, 34, 33): `leg / pace + 1`
seconds. The first leg of the game gets `FIRST_LEG_EXTRA` (4) more: 21 seconds. At a
stage clear `clear_stage()` keeps at most `CARRY_MAX` (10) seconds. Measured with bots
(`out/games/lumen-racer/t/eval.mjs`, scratch; three traffic seeds each):

| Driver | Result |
|---|---|
| Hold A, never steer | OUT OF TIME on the first leg (rides the verge at 70 km/h) |
| Pixel bot, lifts a third of the time, brakes on bends | 0-2 checkpoints, OUT OF TIME on stage 1 |
| Pixel bot that follows the road and ignores traffic | OUT OF TIME on every seed (stage 1 once, stage 3 twice) |
| Smart bot steering late now and then | wins with 1.6-7.0 s |
| Pixel bot that dodges traffic | wins with 3.4-10.9 s |
| Smart bot (reads the track and traffic) | wins with 1.9-5.4 s |

## Important globals

| Global | Meaning |
|---|---|
| `state`, `state_t` | screen (TITLE..LOAD) and frames since it began (stops while paused) |
| `stage` | 0-2 |
| `pos` | camera position along the road in segments (fix); the car is `PLAYER_DZ` = 3.25 ahead |
| `px`, `pvx` | lateral position in road half-widths (0 centre, +-1 the edges; clamped to +-1.95) and its velocity |
| `speed` | segments per frame, 0 .. `MAX_SPEED` 0.75 (shown as km/h x 320); `OFF_MAX` 0.22 on the verge |
| `spin` | frames of fishtail left after running into a car (no steering) |
| `off_t` | frames in a row on the verge (the stage 1 "STAY ON THE ROAD" hint after 40) |
| `time_left` | frames on the clock; `secs_shown()` is what the HUD shows and the bonus pays |
| `score`, `best`, `best_stage`, `passes` | as named |
| `stage_frames`, `best_t[3]`, `record` | this stage's driving time, the saved best per stage, whether it was beaten |
| `carry_bonus`, `secs_clear` | points paid for seconds over `CARRY_MAX`, the clock at the clear |
| `trk_curve[]`, `trk_y[]`, `trk_obj[]`, `trk_len`, `finish_seg` | the current track |
| `cp_seg[]`, `cp_time[]`, `next_cp` | checkpoint segments, seconds each adds, the next one |
| `cars[10]` | traffic: `z` (segments), `x`, `tx` (target lane), `ntx`, `sig` (blinking toward `ntx` for `sig` frames), `spd`, `kind` (0 beetle, 1 van), `passed`, `close`. Slots from `n_traffic` up are the second car of a pair |
| `stage1_data` .. `stage3_data` | the stages as sections (see the comment above them) |
| `freeze`, `shake`, `flash`, `banner_t` | hit-stop, shake, palette flash, checkpoint banner |

Save slots: 0 best score, 1 furthest stage (4 = all clear), 2-4 best time per stage in
frames (0 = none).

Tuning constants are at the top of the code (`ACCEL`, `BRAKE`, `STEER`,
`CENTRIFUGAL`, `OFF_MAX`), the time rules beside `stage_pace`, the traffic rules in
`think_car`, `spawn_pair` and `bump_car`.

## Input scripts

Every script starts from power-on with empty save memory.

- Title screen: `0:-` (shot at 90).
- Countdown: `0:- 70:A 72:-` (shot at 150; lights and "STAGE 1 / MEADOW LANE").
- Pausing the countdown: `0:- 70:A 72:- 150:START 152:- 250:START 252:A` (shot at 200
  shows PAUSED over the lights; the lights resume and the race starts at 331).
- Driving, then a crash into a lantern on the left verge at tick 466 (freeze, flash,
  sparks), another at 647: `0:- 70:A 72:- 100:A 230:A+LEFT 290:A`
- Pause and resume: `0:- 70:A 72:- 100:A 400:A+START 402:A 500:START 502:A` (shot at 450).
- Riding the verge: `0:- 60:A 62:- 120:A`. The car drifts wide on the first bends and
  stays on the grass at 70 km/h; the speed blinks red and "STAY ON THE ROAD" blinks
  from tick 670 (strip 300:1300:50).
- Game over: hold A and never steer, `0:- 70:A 72:- 100:A`. The clock runs out at tick
  1499; "OUT OF TIME" is readable from 1508 (shot at 1520).
- The whole game, won (recorded with the smart bot, decisions every 4 ticks; A on the
  title at 97). Checkpoints at 1072, 1826, 2487; STAGE 1 CLEAR at 3299 (20 s left: 10
  carried, +1000); stage 2 countdown 3456, clear 6796 (9 s carried); stage 3 countdown
  6953; a car pulls into your lane blinking from 7976 and is hit at 7998 (fishtail);
  FINISH at 10209 with 5.4 s ("TIME LEFT 6 SEC", a 600 bonus); the win screen from 10359, score 13207. Bumps in stage 1
  at 2725, stage 3 at 7813, 7998, 9396, 9785. With `--save FILE` the title afterwards
  shows "BEST 13207", "ALL CLEAR" and, from title tick 200 to 400, "RECORDS" with the
  three stage times. The cart's `demo:` line is the first 3,700 ticks of this script
  (poster at 2500: a checkpoint banner and traffic on Meadow Lane).

```input
0:- 97:A 258:- 260:LEFT+A 300:A 444:LEFT+A 448:A 480:RIGHT+A 484:A 496:RIGHT+B 500:RIGHT+A 504:A 508:LEFT+A 512:RIGHT+A 520:A 532:RIGHT+B 536:A 544:RIGHT+A 548:A 560:RIGHT+A 564:RIGHT+B 568:A 572:LEFT+A 576:RIGHT+A 584:A 596:RIGHT+A 604:A 612:RIGHT+A 616:A 620:LEFT+A 624:A 628:RIGHT+A 632:A 636:LEFT+A 640:A 644:RIGHT+A 648:A 652:LEFT+A 656:A 660:RIGHT+A 664:A 668:LEFT+A 672:A 676:RIGHT+A 684:RIGHT+B 688:RIGHT+A 700:B 704:LEFT+A 708:A 712:B 716:A 720:RIGHT+A 724:A 736:RIGHT+A 740:A 744:B 748:A 756:RIGHT+A 772:LEFT+A 776:LEFT+B 780:LEFT+A 784:A 796:LEFT+A 804:A 808:B 812:LEFT+A 816:A 824:LEFT+A 832:A 840:LEFT+A 844:B 848:LEFT+A 852:A 860:LEFT+A 868:A 876:LEFT+B 880:A 888:LEFT+A 896:A 904:LEFT+A 908:A 916:LEFT+A 928:A 1012:LEFT+A 1028:LEFT+B 1032:A 1036:RIGHT+A 1040:B 1044:A 1048:LEFT+A 1052:B 1056:RIGHT+A 1060:A 1064:LEFT+A 1068:A 1080:LEFT+A 1084:LEFT+B 1088:RIGHT+A 1092:A 1108:RIGHT+A 1112:A 1116:B 1120:RIGHT+A 1128:A 1140:RIGHT+A 1148:B 1152:RIGHT+A 1156:A 1164:RIGHT+A 1172:A 1180:RIGHT+B 1184:RIGHT+A 1188:A 1196:RIGHT+A 1200:A 1204:RIGHT+A 1208:A 1212:RIGHT+B 1216:A 1224:RIGHT+A 1232:A 1240:RIGHT+A 1244:RIGHT+B 1248:A 1256:RIGHT+A 1260:LEFT+A 1276:RIGHT+A 1296:RIGHT+B 1300:A 1312:LEFT+A 1316:A 1332:LEFT+B 1336:A 1340:RIGHT+A 1364:RIGHT+B 1368:A 1372:LEFT+A 1384:RIGHT+A 1388:A 1392:LEFT+A 1404:A 1412:LEFT+A 1416:A 1420:RIGHT+A 1424:A 1428:LEFT+A 1432:A 1436:RIGHT+A 1440:A 1444:LEFT+A 1448:A 1452:RIGHT+A 1456:A 1460:LEFT+A 1464:A 1468:RIGHT+A 1472:A 1476:LEFT+A 1480:A 1484:RIGHT+A 1488:A 1492:LEFT+A 1496:A 1500:RIGHT+A 1504:A 1508:LEFT+B 1512:A 1516:RIGHT+A 1520:B 1524:LEFT+A 1528:A 1532:RIGHT+B 1536:A 1552:RIGHT+B 1556:A 1576:LEFT+A 1580:A 1584:RIGHT+B 1588:LEFT+A 1596:A 1608:LEFT+A 1616:B 1620:LEFT+A 1624:A 1632:LEFT+A 1640:A 1644:LEFT+A 1648:LEFT+B 1652:A 1660:LEFT+A 1664:A 1668:LEFT+A 1676:B 1680:A 1684:LEFT+A 1692:A 1700:LEFT+A 1708:B 1712:A 1716:LEFT+A 1724:A 1736:LEFT+A 1748:A 1792:B 1796:A 1804:B 1808:A 1824:LEFT+A 1828:B 1832:A 1836:LEFT+A 1840:A 1856:RIGHT+A 1860:B 1864:A 1872:RIGHT+A 1876:A 1884:RIGHT+A 1892:B 1896:A 1904:RIGHT+A 1912:A 1920:RIGHT+A 1924:B 1928:RIGHT+A 1932:A 1940:RIGHT+A 1944:A 1948:RIGHT+A 1952:A 1956:B 1960:RIGHT+A 1968:A 1980:RIGHT+A 1988:RIGHT+B 1992:RIGHT+A 1996:A 2008:RIGHT+A 2012:A 2016:LEFT+A 2020:B 2024:A 2040:LEFT+A 2044:A 2048:LEFT+A 2052:B 2056:A 2060:LEFT+A 2068:A 2080:LEFT+A 2084:LEFT+B 2088:A 2096:LEFT+A 2100:A 2104:LEFT+A 2108:A 2116:LEFT+A 2120:LEFT+B 2124:A 2132:LEFT+A 2136:A 2144:LEFT+A 2148:LEFT+B 2152:A 2160:LEFT+A 2168:B 2172:A 2176:LEFT+A 2184:A 2192:RIGHT+A 2196:A 2200:LEFT+B 2204:A 2208:RIGHT+A 2216:A 2228:RIGHT+A 2232:RIGHT+B 2236:A 2244:RIGHT+A 2252:A 2260:RIGHT+A 2264:RIGHT+B 2268:A 2276:RIGHT+A 2284:A 2292:RIGHT+A 2296:RIGHT+B 2300:RIGHT+A 2304:A 2312:LEFT+A 2328:RIGHT+B 2332:RIGHT+A 2344:A 2352:RIGHT+A 2364:A 2368:RIGHT+A 2372:A 2380:LEFT+A 2384:A 2388:RIGHT+A 2392:A 2400:LEFT+A 2404:A 2408:RIGHT+A 2412:A 2420:LEFT+A 2424:RIGHT+A 2440:RIGHT+B 2444:RIGHT+A 2448:A 2452:LEFT+A 2456:B 2460:A 2464:B 2468:A 2472:RIGHT+A 2476:A 2480:LEFT+A 2484:RIGHT+A 2492:B 2496:LEFT+A 2500:A 2504:RIGHT+A 2508:A 2512:LEFT+A 2516:A 2524:B 2528:LEFT+A 2532:A 2536:LEFT+A 2540:A 2548:LEFT+A 2556:B 2560:A 2564:LEFT+A 2572:A 2580:LEFT+A 2588:B 2592:A 2596:LEFT+A 2600:A 2604:LEFT+A 2608:A 2612:LEFT+A 2616:A 2620:LEFT+B 2624:A 2628:LEFT+A 2632:A 2640:LEFT+A 2648:A 2652:B 2656:LEFT+A 2664:A 2672:LEFT+A 2680:A 2684:B 2688:LEFT+A 2696:A 2700:LEFT+A 2780:RIGHT+A 2788:LEFT+A 2792:A 2888:B 2892:A 2896:B 2900:A 2916:LEFT+A 2920:A 2928:B 2932:A 2952:RIGHT+A 2956:A 2960:B 2964:RIGHT+A 2968:A 2976:RIGHT+A 2988:B 2992:A 2996:RIGHT+A 3004:A 3012:RIGHT+A 3020:B 3024:A 3028:RIGHT+A 3036:A 3040:RIGHT+A 3044:A 3048:RIGHT+A 3052:RIGHT+B 3056:A 3060:RIGHT+A 3080:RIGHT+B 3084:RIGHT+A 3100:A 3108:RIGHT+A 3112:A 3116:RIGHT+A 3120:A 3124:RIGHT+A 3136:A 3272:RIGHT+A 3292:A 3296:LEFT+A 3299:A 3616:RIGHT+A 3692:A 3696:LEFT+A 3700:A 3856:RIGHT+A 3860:A 3864:LEFT+A 3868:A 3884:RIGHT+A 3888:B 3892:LEFT+A 3896:A 3904:B 3908:RIGHT+A 3912:A 3916:LEFT+A 3920:A 3928:B 3932:LEFT+A 3936:A 3940:LEFT+A 3944:A 3948:RIGHT+A 3952:A 3960:B 3964:A 3972:RIGHT+A 3980:A 3992:RIGHT+B 3996:A 4004:RIGHT+A 4012:A 4024:RIGHT+A 4028:B 4032:A 4036:RIGHT+A 4044:A 4048:LEFT+A 4052:RIGHT+A 4056:RIGHT+B 4060:RIGHT+A 4068:B 4072:A 4076:RIGHT+A 4080:A 4088:RIGHT+A 4092:A 4096:LEFT+A 4100:B 4104:A 4120:LEFT+A 4124:A 4128:LEFT+B 4132:A 4140:LEFT+A 4160:LEFT+B 4164:LEFT+A 4240:A 4248:LEFT+A 4252:A 4260:LEFT+A 4264:A 4272:LEFT+A 4280:A 4288:LEFT+A 4292:A 4300:LEFT+A 4316:A 4324:RIGHT+A 4328:A 4332:RIGHT+A 4388:A 4400:LEFT+A 4404:A 4408:RIGHT+A 4412:A 4420:LEFT+A 4424:A 4428:RIGHT+A 4432:A 4440:LEFT+A 4444:A 4448:RIGHT+A 4452:A 4460:LEFT+A 4464:A 4468:RIGHT+A 4472:A 4476:LEFT+A 4480:A 4492:LEFT+A 4500:B 4504:RIGHT+A 4512:LEFT+A 4516:A 4524:RIGHT+A 4528:A 4532:B 4536:RIGHT+A 4544:A 4552:RIGHT+A 4560:B 4564:A 4568:RIGHT+A 4576:A 4584:RIGHT+A 4592:RIGHT+B 4596:A 4604:RIGHT+A 4612:A 4620:RIGHT+A 4624:RIGHT+B 4628:A 4636:RIGHT+A 4644:A 4652:RIGHT+A 4668:A 4720:LEFT+A 4728:LEFT+B 4732:LEFT+A 4740:LEFT+B 4744:LEFT+A 4792:A 4796:RIGHT+A 4800:A 4812:RIGHT+A 4816:A 4828:RIGHT+A 4832:A 4836:RIGHT+A 4876:A 4880:LEFT+A 4888:RIGHT+A 4892:A 4900:LEFT+A 4904:A 4920:LEFT+A 4928:A 4940:LEFT+A 4944:A 4948:LEFT+A 4952:A 4956:LEFT+A 4960:A 4964:LEFT+A 4972:A 4976:LEFT+A 4984:LEFT+B 4988:LEFT+A 5048:A 5052:RIGHT+A 5056:A 5060:LEFT+A 5068:A 5080:RIGHT+A 5136:LEFT+A 5152:A 5160:LEFT+A 5164:A 5184:RIGHT+A 5188:A 5192:LEFT+A 5196:A 5200:RIGHT+A 5208:A 5220:RIGHT+A 5224:A 5232:RIGHT+A 5240:A 5252:RIGHT+A 5260:A 5264:B 5268:A 5272:RIGHT+A 5280:A 5284:RIGHT+A 5296:A 5300:LEFT+A 5304:A 5308:RIGHT+A 5312:A 5316:LEFT+A 5340:RIGHT+A 5344:A 5352:B 5356:A 5364:B 5368:A 5376:B 5380:A 5388:B 5392:A 5396:RIGHT+A 5400:LEFT+A 5420:RIGHT+B 5424:A 5436:LEFT+A 5440:A 5448:LEFT+B 5452:A 5456:LEFT+A 5460:A 5464:LEFT+A 5472:A 5480:RIGHT+B 5484:RIGHT+A 5492:A 5496:LEFT+A 5512:B 5516:A 5520:LEFT+A 5528:A 5536:LEFT+A 5544:A 5548:LEFT+B 5552:A 5556:LEFT+B 5560:RIGHT+A 5572:A 5576:LEFT+A 5588:RIGHT+B 5592:RIGHT+A 5596:LEFT+A 5600:A 5608:RIGHT+A 5612:A 5616:B 5620:RIGHT+A 5624:A 5632:RIGHT+A 5644:A 5648:B 5652:A 5656:LEFT+A 5668:A 5676:LEFT+A 5680:A 5684:RIGHT+A 5688:A 5696:RIGHT+A 5700:A 5712:RIGHT+A 5716:A 5724:RIGHT+A 5728:A 5736:RIGHT+A 5740:LEFT+A 5768:RIGHT+A 5784:A 5788:RIGHT+A 5792:A 5844:RIGHT+A 5856:RIGHT+B 5860:RIGHT+A 5872:RIGHT+B 5876:RIGHT+A 5880:RIGHT+B 5884:A 5888:LEFT+A 5892:A 5896:RIGHT+A 5900:A 5904:RIGHT+A 5908:A 5912:LEFT+B 5916:A 5936:LEFT+A 5940:A 5944:B 5948:LEFT+A 5956:A 5964:LEFT+A 5968:A 5972:LEFT+A 5976:B 5980:LEFT+A 5984:A 5992:LEFT+A 6000:A 6008:LEFT+B 6012:LEFT+A 6016:A 6024:LEFT+A 6032:A 6040:LEFT+A 6044:LEFT+B 6048:A 6056:B 6060:LEFT+A 6068:A 6072:LEFT+A 6080:A 6084:B 6088:LEFT+A 6092:A 6096:RIGHT+A 6100:A 6112:B 6116:A 6120:RIGHT+A 6124:A 6132:RIGHT+A 6140:A 6144:RIGHT+B 6148:RIGHT+A 6152:A 6160:RIGHT+A 6168:A 6172:RIGHT+B 6176:A 6180:RIGHT+A 6184:A 6188:RIGHT+A 6196:A 6204:RIGHT+B 6208:RIGHT+A 6216:A 6224:RIGHT+A 6232:A 6236:RIGHT+B 6240:A 6244:RIGHT+A 6248:A 6256:RIGHT+A 6300:LEFT+A 6304:A 6420:B 6424:A 6432:B 6436:A 6440:RIGHT+A 6444:A 6448:B 6452:A 6456:RIGHT+A 6460:A 6464:LEFT+A 6468:A 6476:B 6480:A 6496:LEFT+A 6500:A 6508:LEFT+B 6512:LEFT+A 6516:A 6520:LEFT+A 6524:A 6528:LEFT+A 6536:B 6540:LEFT+A 6544:A 6548:LEFT+A 6556:A 6560:LEFT+A 6564:LEFT+B 6568:A 6576:LEFT+A 6588:A 6592:B 6596:LEFT+A 6604:A 6608:LEFT+A 6616:A 6624:LEFT+A 6636:A 6640:LEFT+A 6644:A 6648:LEFT+A 6660:A 6664:RIGHT+A 6668:A 6676:LEFT+A 6680:A 6684:RIGHT+A 6688:A 6696:LEFT+A 6700:A 6704:RIGHT+A 6708:A 6716:LEFT+A 6720:A 6724:RIGHT+A 6728:A 6736:LEFT+A 6740:A 6744:RIGHT+A 6748:A 6756:LEFT+A 6760:A 6764:RIGHT+A 6768:A 6776:LEFT+A 6780:A 6784:RIGHT+A 6788:A 7116:RIGHT+A 7188:A 7196:LEFT+A 7200:A 7204:RIGHT+A 7208:A 7212:LEFT+A 7216:A 7220:RIGHT+A 7224:A 7228:LEFT+A 7232:A 7236:RIGHT+A 7240:A 7244:LEFT+A 7248:A 7264:LEFT+A 7272:A 7276:RIGHT+A 7280:A 7284:B 7288:A 7304:RIGHT+A 7308:A 7312:RIGHT+B 7316:RIGHT+A 7320:A 7328:RIGHT+A 7340:A 7344:B 7348:RIGHT+A 7360:A 7368:RIGHT+A 7372:RIGHT+B 7376:RIGHT+A 7380:A 7384:B 7388:RIGHT+A 7396:A 7404:RIGHT+A 7408:A 7412:RIGHT+B 7416:RIGHT+A 7432:A 7436:LEFT+A 7440:B 7444:A 7460:LEFT+A 7468:B 7472:A 7476:LEFT+A 7484:A 7488:LEFT+A 7496:B 7500:A 7504:LEFT+A 7516:A 7524:LEFT+B 7528:LEFT+A 7536:A 7544:LEFT+A 7552:LEFT+B 7556:A 7564:LEFT+A 7572:A 7576:LEFT+A 7580:A 7584:LEFT+A 7592:A 7660:B 7664:A 7668:B 7672:A 7676:B 7684:A 7692:B 7696:A 7704:LEFT+A 7712:A 7716:RIGHT+A 7720:B 7724:LEFT+A 7728:A 7732:RIGHT+A 7736:A 7748:B 7752:A 7756:RIGHT+A 7760:A 7768:RIGHT+A 7772:RIGHT+B 7776:A 7784:RIGHT+A 7792:A 7796:RIGHT+A 7800:RIGHT+B 7804:A 7812:LEFT+A 7876:A 7880:RIGHT+A 7888:A 7896:RIGHT+A 7904:A 7912:RIGHT+A 7920:A 7924:RIGHT+B 7928:RIGHT+A 7932:A 7940:RIGHT+A 7948:A 7952:RIGHT+A 7956:A 7960:RIGHT+A 7964:A 7968:RIGHT+A 7976:RIGHT+B 7980:RIGHT+A 7988:LEFT+A 7996:RIGHT+A 8000:A 8016:LEFT+A 8020:A 8024:RIGHT+A 8052:LEFT+A 8064:A 8068:RIGHT+A 8072:LEFT+A 8080:A 8088:LEFT+A 8092:A 8096:LEFT+A 8100:A 8108:LEFT+A 8112:A 8120:LEFT+A 8128:A 8132:LEFT+A 8136:RIGHT+B 8140:RIGHT+A 8148:LEFT+A 8164:B 8168:A 8172:RIGHT+A 8176:A 8192:RIGHT+B 8196:RIGHT+A 8200:A 8208:RIGHT+A 8220:A 8224:RIGHT+B 8228:A 8232:RIGHT+A 8240:A 8244:B 8248:RIGHT+A 8256:A 8260:RIGHT+A 8264:B 8268:RIGHT+A 8272:A 8276:RIGHT+A 8292:RIGHT+B 8296:LEFT+A 8300:A 8320:LEFT+B 8324:A 8332:LEFT+A 8340:A 8344:LEFT+A 8348:LEFT+B 8352:A 8360:LEFT+A 8372:A 8376:LEFT+B 8380:LEFT+A 8452:A 8456:RIGHT+A 8460:A 8468:LEFT+A 8472:A 8476:RIGHT+A 8480:A 8488:LEFT+A 8492:A 8496:RIGHT+A 8500:A 8508:RIGHT+A 8512:RIGHT+B 8516:RIGHT+A 8524:RIGHT+B 8528:RIGHT+A 8532:RIGHT+B 8540:RIGHT+A 8544:RIGHT+B 8548:LEFT+B 8552:LEFT+A 8556:A 8560:RIGHT+A 8564:LEFT+A 8572:B 8576:A 8596:B 8600:A 8616:RIGHT+A 8620:A 8624:LEFT+B 8628:LEFT+A 8648:LEFT+B 8652:A 8656:RIGHT+A 8672:A 8676:B 8680:RIGHT+A 8692:A 8700:RIGHT+B 8704:RIGHT+A 8708:A 8716:RIGHT+A 8728:B 8732:A 8736:RIGHT+A 8744:A 8748:RIGHT+A 8756:B 8760:A 8764:RIGHT+A 8772:A 8780:RIGHT+A 8788:A 8796:RIGHT+A 8816:A 8820:LEFT+A 8824:A 8836:B 8840:LEFT+A 8848:A 8856:LEFT+A 8864:LEFT+B 8868:A 8876:LEFT+A 8884:A 8892:LEFT+A 8896:LEFT+B 8900:LEFT+A 8904:A 8912:LEFT+A 8924:A 8932:LEFT+A 8952:RIGHT+A 8960:LEFT+A 8964:B 8972:A 8976:B 8980:A 8984:B 8988:A 9004:LEFT+A 9008:A 9012:B 9016:A 9036:B 9040:A 9056:RIGHT+A 9064:B 9068:A 9072:RIGHT+A 9092:RIGHT+B 9096:RIGHT+A 9120:RIGHT+B 9124:A 9132:RIGHT+A 9140:A 9144:RIGHT+B 9148:A 9156:RIGHT+A 9172:RIGHT+B 9176:RIGHT+A 9180:LEFT+A 9184:A 9200:LEFT+B 9204:A 9212:LEFT+A 9220:A 9224:LEFT+A 9228:LEFT+B 9232:A 9240:LEFT+A 9252:A 9256:LEFT+B 9260:A 9264:LEFT+A 9272:A 9280:LEFT+A 9284:LEFT+B 9288:LEFT+A 9292:A 9300:LEFT+A 9316:A 9400:RIGHT+A 9436:A 9440:LEFT+A 9444:A 9452:RIGHT+A 9456:A 9460:LEFT+A 9464:A 9468:RIGHT+A 9472:A 9476:B 9480:RIGHT+A 9484:A 9504:B 9508:A 9528:B 9532:LEFT+A 9536:A 9548:LEFT+A 9552:A 9556:LEFT+B 9560:A 9564:LEFT+A 9568:A 9572:LEFT+A 9580:B 9584:A 9588:LEFT+A 9596:A 9600:LEFT+A 9604:A 9608:LEFT+B 9612:LEFT+A 9616:A 9624:LEFT+A 9632:LEFT+B 9636:A 9644:LEFT+A 9652:A 9660:LEFT+B 9664:LEFT+A 9672:A 9680:LEFT+A 9688:A 9696:LEFT+A 9704:A 9708:LEFT+A 9728:LEFT+B 9732:RIGHT+A 9740:A 9744:LEFT+A 9748:A 9752:RIGHT+A 9756:RIGHT+B 9760:RIGHT+A 9764:A 9772:RIGHT+A 9780:A 9784:RIGHT+B 9788:A 9792:RIGHT+A 9800:A 9808:RIGHT+A 9820:A 9832:RIGHT+A 9836:A 9848:RIGHT+A 9852:A 9860:RIGHT+A 9864:A 9872:RIGHT+A 9876:A 9884:RIGHT+A 9908:LEFT+A 9916:A 9920:RIGHT+A 9924:RIGHT+B 9928:RIGHT+A 9936:A 9940:LEFT+A 9952:LEFT+B 9956:LEFT+A 9960:A 9968:LEFT+A 9976:A 9980:LEFT+B 9984:LEFT+A 9988:A 9996:LEFT+A 10008:A 10016:LEFT+A 10032:RIGHT+A 10036:A 10152:LEFT+A 10192:A 10196:RIGHT+A 10200:A 10359:-
```

## How the art and sound were made

Sprites are in the cart; the car rear views are drawn as half-pictures and mirrored.
Palette: Lantern-16, except entries 14 and 15, which hold each stage's ground colours
(teal meadow, blue heath, ash red), set by `set_look()` with `palette()`; colour 15
must not be used for anything else. The HUD sits on a solid strip (`HUD_H`, 21 rows)
so crests never draw over it. Sound: song 0 is an eight-row loop in A minor (Am F C G |
Am F G E); song 1 (Moonlit Hills) is D minor (Dm Bb C Am | Dm Bb Gm A); song 2 (Cinder
Pass) is a running square-wave riff in E minor (Em C D B), with two rows that drop the
riff. All on channels 0-2; channel 3 carries the effects and the engine, a held saw
note in eight pitch bands retriggered every 6 frames when no effect is playing.

## Changes after playtest

Bugs from `notes/playtest/lumen-racer.md`, all fixed and checked with the playtester's
scripts before and after:

1. Scenery over the HUD on crests: the HUD now sits on a solid strip; the moon moved
   down below it. Old win script `--shot 5200` showed pines inside "32"; now clean.
2. Time bonus one second short: the bonus pays `secs_shown()`, the number on screen
   (old win script: "TIME LEFT 17 SEC" now pays 1700, was 1600).
3. START during the countdown: now pauses it (and `state_t` no longer runs while
   paused, which would otherwise have skipped the GO tick).
4. Game-over curtain slicing the moon: the end panels now cover the whole sky (the win
   screen's sky lanterns still rise in the side margins), and the stage-clear panel
   starts right under the HUD strip.

Improvements, in the playtester's order:

1. Time curve turned round: first leg 21 s (was 17), at most 10 s carried into a stage
   with the rest paid as points, paces 29/34/33 (were 29/31/33). Good runs now end
   with 2-11 s instead of 17-23.
2. Traffic matters: lane changes on stages 2 and 3, always blinking first; cut-ins on
   Cinder Pass; side-by-side pairs on Cinder Pass; bumps cost more and fishtail the
   car. A bot that ignores traffic no longer wins.
3. HUD strip (bug 1).
4. Bonus on the seconds shown (bug 2); the checkpoint banner is one line in the sky
   under the HUD strip, off the road; pop-ups show only while driving, so none float
   into the curtains.
5. Reasons to replay: best time per stage, saved, on the clear panel ("RECORD!") and
   the title; pops say "PASS +50" and "CLOSE +150".
6. A song per stage; START pauses the countdown; full-sky curtains (bugs 3 and 4).
7. The notes' first-checkpoint time is now correct for the new script.

Also, from the "unclear / unfair" list: the verge is slower (70 km/h, was 89), and on
stage 1 a newcomer on the grass sees the speed blink red and "STAY ON THE ROAD".

Left as they were: attract-mode traffic still passes behind the "RACER" letters on
the title (it reads fine and the moving road is the point of the title); the progress
bar under STAGE is still small (it has checkpoint ticks and lives in the strip now, but
a bigger one would crowd the HUD).

## Known weak spots

- Three fixed tracks; variety comes from traffic only. A good run is about 2 min 50 s.
- Stage 3 margins depend a lot on traffic: the same bot finishes with 2 to 5 s
  depending on the seed, and a careless run can lose on the last leg.
- A cut-in that starts just after a checkpoint blinks while the screen is flashing
  for the checkpoint, so it is easy to miss (seen once in the win script, at 7976).
- `init` takes about four ticks (building the billboard run tables); `lantern
  verify` notes that tick 0 uses the whole budget. Play itself averages about 25% of
  the budget with no lag frames.
- There is one car model for the player and two for traffic (recoloured).
