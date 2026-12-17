# Wick & Wax — notes

## The design

You are a candle on a brass dish, and every action melts you by one drop of wax.
Each room is a 12 × 7 push puzzle: light every brazier (walk into it) to lift the
grate on the exit, then reach the exit before the wax runs out. Wax puddles refill
the candle to full and are used up. Crates are pushed, never pulled; a crate pushed
into water sinks and becomes a raft you can walk on. Vents in the walls blow a draft
along a line until something solid stops it; a candle that steps into the draft is
blown out, so crates (and braziers) are shields. The candle's light shrinks as it
melts, which is the whole mood of the game: the room is drawn dark except near the
candle, lit braziers and the open exit. Every room has a par (the shortest solution,
found by a breadth-first search over all states including wax); matching it earns a
gold "perfect flame" on the level select. Undo is unlimited (B), restart is a held A
(and B takes a restart back too), and failure is never more than one button from being
taken back. The darkness is for mood, not a fog of war over a planning puzzle: every
room opens fully lit for about a second before the dark closes in, a tap of A flares
the candle and lights the whole room for two and a half seconds, and the pause menu
shows the room lit behind it.

Sixteen rooms introduce one idea at a time: walking and melting (1), puddles (2),
braziers (3), saving a puddle for later (4), pushing (5), not jamming a crate (6),
crates and wax together (7), water and rafts (8, 9), drafts (10), drafts and water
(11), wax routing through a maze (12), then three larger combinations (13-15) and a
finale with everything (16).

## Controls

| Button | Play | Menus |
|--------|------|-------|
| D-pad | move / push / light (held: repeats) | move cursor |
| B | undo one action (held: repeats); right after a restart, undoes the restart | back |
| A | tap: look (the whole room lit for ~2.5 s); hold ~2/3 s: restart, once per press | choose |
| START | pause menu (resume, restart, rooms) | choose |

After burning or blowing out: B undoes the fatal step, A restarts. On the solved
banner, A / START (next room) and B (rooms) are taken from the moment the room is lit
and act once the banner has landed (20 frames).

The HUD reads `12 LONG NIGHT   (drop) 18   0 PAR 49`: room, wax left as a number, steps
taken and par. The bar under it is the wax again, with one notch per drop; both turn
red at 3 drops or fewer.

## The rules exactly

- An action is a move, a push or lighting a brazier. Each costs 1 wax and 1 step.
  Bumping a wall, water, a lit brazier, a closed exit or an immovable crate costs
  nothing and is not recorded.
- A crate moves onto floor, a raft (bridge) or water (it sinks: the cell becomes a
  raft). Not onto puddles, exits, braziers or other crates.
- After an action: a puddle under the candle refills it to the room's maximum and
  disappears; then, in order: on the open exit you win; in a draft you are blown out;
  at 0 wax you are burnt out. (Reaching the exit or a puddle with the last drop counts.)
- Drafts pass over floor, rafts, puddles, water and the open exit; walls, crates,
  braziers (lit or not), vents and a closed exit stop them.

## Rooms

| # | Name | Idea | Wax | Least wax that solves it | Par |
|---|------|------|----:|----:|----:|
| 1 | First Light | walk; the candle melts | 30 | 9 | 9 |
| 2 | Drip | a puddle is needed | 7 | 6 | 11 |
| 3 | Kindle | a brazier opens the exit | 20 | 14 | 14 |
| 4 | Two Flames | light the far brazier first, save the puddle | 15 | 14 | 23 |
| 5 | Push | crates | 16 | 10 | 10 |
| 6 | Corner | pushing the crate straight at the brazier jams it | 18 | 15 | 15 |
| 7 | Storeroom | crates and a puddle on a tight budget | 17 | 16 | 31 |
| 8 | Moat | push a crate into water, walk the raft | 14 | 8 | 8 |
| 9 | Side by Side | two crates side by side, a river two wide | 50 | 36 | 36 |
| 10 | Draft | block the draft with a crate | 24 | 19 | 19 |
| 11 | Crosswind | two crates as shields; a raft on the water would sit in the wind | 30 | 21 | 21 |
| 12 | Long Night | a maze of puddles; route the wax | 18 | 17 | 49 |
| 13 | Ferry | three crates across a winding river | 38 | 35 | 56 |
| 14 | Gale | puddles inside two drafts | 22 | 21 | 48 |
| 15 | Ember Sea | a brazier on an island | 32 | 29 | 32 |
| 16 | Last Light | everything; the last approach is in the wind | 38 | 35 | 45 |

Rooms 7, 9, 11-16 were made by searching crate/brazier/puddle placements inside
hand-drawn walls with a solver and keeping the ones whose solutions needed the most
pushes and the tightest wax; walls and vents were then adjusted by hand (room 16's top
vent was moved so that it matters, room 11's bottom vent turned to blow into the room). Every room was solved by a bot through real input.

## Art and sound

Colour families rather than a single small set, each kept to its job: cold stone
0-1-2-3-4 (floor dark, walls light), wax 5-4 (the candle and puddles, nothing else),
fire 6-7-8 with bronze 9 (flames, braziers, the open exit), wood 11-10 (crates and
rafts), water 13-14, and 15 only for moving air. The room is drawn dark away from
light: cells near the candle (a radius that shrinks with the wax), lit braziers and
the open exit are drawn at full brightness, others are remapped darker: in the dark,
floors lose two steps and walls only one, so the walls still stand out from the floor
far from the candle. Objects are never darkened.

Music, channels 0-2 (channel 3 is left to 18 sound effects):

- "Taper" (song 0), D minor, 8 order rows at speed 8 (17 s): the title, the level
  select and rooms 1-8.
- "Ember" (song 1), A minor, 4 order rows at speed 12 (13 s): rooms 9-16. Slower and
  lower, a soft triangle lead (instrument 4) and only a heartbeat of drums.
- "Every Fire" (song 2), D major, 4 order rows at speed 8: the ending. Taper's minor
  turned bright, over Taper's drums.

The music drops out when the candle burns or blows out (only the falling effect is
heard) and comes back when an undo or restart lights it again. A song already playing
is not restarted when the next room begins.

## What is weak

- Rooms 7, 9 and 11-16 came out of a placement search, so some look less composed
  than the hand-made ones; their solutions are verified, but a human may find
  easier routes to the idea than the search intended. Room 11 can be solved with one
  shield (27 steps); the two-shield idea only shows when chasing par.
- Room 9 (Side by Side) and room 13 (Ferry) are long sokoban pushes (par 36 and 56);
  they are the rooms most likely to feel like work rather than an idea.
- Only the most recent restart can be taken back (one saved copy of the room), and
  the undo ring keeps the last 1,000 actions.
- A frame uses up to 15 colours (stone, wax, fire, wood, water, air), far more than
  the brief's four to seven; `verify` counts 15 in the Crosswind poster, which shows
  every family at once (the old room 4 poster had 12). Each family keeps to one job
  and the screens read as one palette, so this was left.
- Tap-A look is taught only by the pause legend (and by pressing A, which a newcomer
  will do); the room-start reveal needs no teaching.
- There is no game-over screen: failure is per room (burnt or blown out) with undo.

## Memory map (globals worth watching)

| Global | Meaning |
|--------|---------|
| `state` | 0 title, 1 level select, 2 play, 3 ending |
| `pstate` | in play: 0 playing, 1 solved, 2 burnt out, 3 blown out, 4 paused |
| `level`, `pending` | the room shown; the room to start when the fade ends |
| `grid[84]` | the room: low nibble ground (0 void, 1 floor, 2 wall, 3 exit, 4 puddle, 5 water, 6 raft, 7-10 vent R L U D), high nibble thing (1 crate, 2 brazier, 3 lit brazier) |
| `draft[84]` | 0, or 1 + direction of the wind in each cell |
| `ppos` | the candle's cell (y * 12 + x) |
| `wax`, `wax_max`, `steps`, `unlit`, `exit_open` | the obvious |
| `u_head`, `u_len` | the undo ring (1,000 records of position, wax and up to 3 cell changes) |
| `snap_ok`, `snap_grid`, `snap_*` | the room before the last restart, for B to put back |
| `look_t` | frames left of the whole room lit (80 at room start, 150 after a tap of A) |
| `hold_a`, `a_wait` | frames A has been held; true until A is let go after a restart or room start |
| `banner_req` | a press on the solved banner waiting to act: 1 next, 2 rooms, 3 done |
| `cur_song` | the song playing, -1 for none |
| `best[16]` | best steps per room, 0 = unsolved; saved two per slot in slots 0-7 (low 16 bits = even room) |
| `lv_rows`, `lv_wax`, `lv_par`, `lv_names` | the room data |

Bumping the barred exit makes the cold braziers pulse gold for a moment: the hint
that they open it.

Unlocking: rooms 1 and 2 are always open; any other room opens when one of the two
rooms before it is solved. With nothing solved, A on the title goes straight into room 1.

## Input scripts

All scripts start from power-on with an empty save. Run with
`node src/cli/lantern.js run games/wick-and-wax.lantern --keys "SCRIPT" --shot ...`.

**Title** (fresh save): `0:-`, shot at 30. With a full save (use `--save FILE` after
the full playthrough below) the title shows `ROOMS LIT 16/16` and the perfect count.

**Demo** (`--demo`): room 1; in room 2 the candle walks straight for the exit and
burns out (tick ~255; the music drops out), undoes three steps, takes the puddle and finishes; then rooms
3-11 at par (Ember starts with room 9 at ~1895); room 11 is solved at 2775 and A at
2830 opens room 12, which sits in its start-of-room reveal and then in the dark.
Poster tick 2720 is room 11 (Crosswind): the candle walking in the lee of a crate it
pushed into the wind, both braziers lit, the raft and the open exit.

**Restart once, then take it back** (room 1): two steps, A held from 100 to 200
restarts once at ~140 (ring from ~107, flash at 140, no second restart), B at 230
puts back the room with steps 2 and wax 28.
```
0:- 26:A 27:- 47:RIGHT 48:- 53:RIGHT 54:- 100:A 200:- 230:B 231:-
```

**A press buffered on the solved banner** (room 1): the room is lit at 81, A at 84
falls in the freeze; the banner lands at ~110 and room 2 starts at ~120.
```
0:- 26:A 27:- 47:RIGHT 48:- 51:RIGHT 52:- 55:RIGHT 56:- 59:RIGHT 60:- 63:RIGHT 64:- 67:DOWN 68:- 71:DOWN 72:- 75:RIGHT 76:- 79:RIGHT 80:- 84:A 85:-
```

**Look** (room 7, Storeroom): rooms 1-6, five steps into room 7, then a tap of A at
2670: sparks from the wick, the whole room lit until ~2800, then the dark closes in
(strip 2650:2860:15). In the compact form of the playtest notes, expanded with
`node expand.mjs 100 20 "..."` (each move is a press 20 ticks after the last, `W60`
waits 60 ticks; the expander is at the end of `notes/playtest/wick-and-wax.md`):
`A W30 4R 2D 3R W40 A W60 4R D U 5R W40 A W60 5R D 5L 3D W40 A W60 3U 5R 8L 3R 4D W40
A W60 D 4R U 3R D W40 A W60 2L U L D 4L 3R U 2R W40 A W60 2R 3D W60 A W200`.

The playtester's full run (`A W30` and their 16 room lines, expanded the same way)
also still works: ending at ~10680, 16/16 rooms, 15 perfect, 433 steps.

**Burnt out, undo, pause, restart** (room 2): burnt out at 203, panel at ~240, undo at
256, pause menu at 280-321 (shot 290), restart at 322.
```
0:- 26:A 27:- 47:RIGHT 48:- 53:RIGHT 54:- 59:RIGHT 60:- 65:RIGHT 66:- 71:RIGHT 72:- 77:DOWN 78:- 83:DOWN 84:- 89:RIGHT 90:- 95:RIGHT 96:- 145:A 146:- 166:RIGHT 167:- 172:RIGHT 173:- 178:RIGHT 179:- 184:RIGHT 185:- 190:RIGHT 191:- 196:RIGHT 197:- 202:RIGHT 203:- 256:B 257:- 278:START 279:- 300:DOWN 301:- 322:A 323:-
```

**Level select**: solve room 1, then B on the banner; cursor moves right at 200.
Shot at 230.
```
0:- 26:A 27:- 47:RIGHT 48:- 53:RIGHT 54:- 59:RIGHT 60:- 65:RIGHT 66:- 71:RIGHT 72:- 77:DOWN 78:- 83:DOWN 84:- 89:RIGHT 90:- 95:RIGHT 96:- 145:B 146:- 200:RIGHT 201:-
```

**Blown out** (room 10, after rooms 1-9): walks into the draft at ~1300, panel at
~1330, then undoes and solves the room (solved at ~1480).
```
0:- 26:A 27:- 47:RIGHT 48:- 51:RIGHT 52:- 55:RIGHT 56:- 59:RIGHT 60:- 63:RIGHT 64:- 67:DOWN 68:- 71:DOWN 72:- 75:RIGHT 76:- 79:RIGHT 80:- 129:A 130:- 150:RIGHT 151:- 154:RIGHT 155:- 158:RIGHT 159:- 162:RIGHT 163:- 166:DOWN 167:- 170:UP 171:- 174:RIGHT 175:- 178:RIGHT 179:- 182:RIGHT 183:- 186:RIGHT 187:- 190:RIGHT 191:- 240:A 241:- 261:RIGHT 262:- 265:RIGHT 266:- 269:RIGHT 270:- 273:RIGHT 274:- 277:RIGHT 278:- 281:DOWN 282:- 285:LEFT 286:- 289:LEFT 290:- 293:LEFT 294:- 297:LEFT 298:- 301:LEFT 302:- 305:DOWN 306:- 309:DOWN 310:- 313:DOWN 314:- 363:A 364:- 384:UP 385:- 388:UP 389:- 392:UP 393:- 396:RIGHT 397:- 400:RIGHT 401:- 404:RIGHT 405:- 408:RIGHT 409:- 412:RIGHT 413:- 416:LEFT 417:- 420:LEFT 421:- 424:LEFT 425:- 428:LEFT 429:- 432:LEFT 433:- 436:LEFT 437:- 440:LEFT 441:- 444:LEFT 445:- 448:RIGHT 449:- 452:RIGHT 453:- 456:RIGHT 457:- 460:DOWN 461:- 464:DOWN 465:- 468:DOWN 469:- 472:DOWN 473:- 522:A 523:- 543:RIGHT 544:- 547:RIGHT 548:- 551:DOWN 552:- 555:RIGHT 556:- 559:RIGHT 560:- 563:UP 564:- 567:RIGHT 568:- 571:RIGHT 572:- 575:RIGHT 576:- 579:DOWN 580:- 629:A 630:- 650:LEFT 651:- 654:LEFT 655:- 658:UP 659:- 662:LEFT 663:- 666:DOWN 667:- 670:LEFT 671:- 674:LEFT 675:- 678:LEFT 679:- 682:LEFT 683:- 686:RIGHT 687:- 690:RIGHT 691:- 694:RIGHT 695:- 698:RIGHT 699:- 702:RIGHT 703:- 706:UP 707:- 756:A 757:- 777:RIGHT 778:- 781:RIGHT 782:- 785:DOWN 786:- 789:DOWN 790:- 793:DOWN 794:- 797:RIGHT 798:- 801:RIGHT 802:- 805:RIGHT 806:- 809:RIGHT 810:- 813:LEFT 814:- 817:LEFT 818:- 821:LEFT 822:- 825:UP 826:- 829:LEFT 830:- 833:LEFT 834:- 837:DOWN 838:- 841:UP 842:- 845:RIGHT 846:- 849:RIGHT 850:- 853:DOWN 854:- 857:RIGHT 858:- 861:RIGHT 862:- 865:UP 866:- 869:UP 870:- 873:UP 874:- 877:RIGHT 878:- 881:RIGHT 882:- 885:DOWN 886:- 889:RIGHT 890:- 893:DOWN 894:- 897:DOWN 898:- 947:A 948:- 968:RIGHT 969:- 972:RIGHT 973:- 976:RIGHT 977:- 980:RIGHT 981:- 984:RIGHT 985:- 988:RIGHT 989:- 992:UP 993:- 996:DOWN 997:- 1046:A 1047:- 1067:RIGHT 1068:- 1071:RIGHT 1072:- 1075:DOWN 1076:- 1079:UP 1080:- 1083:LEFT 1084:- 1087:LEFT 1088:- 1091:DOWN 1092:- 1095:RIGHT 1096:- 1099:RIGHT 1100:- 1103:RIGHT 1104:- 1107:RIGHT 1108:- 1111:LEFT 1112:- 1115:LEFT 1116:- 1119:LEFT 1120:- 1123:LEFT 1124:- 1127:DOWN 1128:- 1131:DOWN 1132:- 1135:RIGHT 1136:- 1139:RIGHT 1140:- 1143:UP 1144:- 1147:DOWN 1148:- 1151:LEFT 1152:- 1155:LEFT 1156:- 1159:UP 1160:- 1163:UP 1164:- 1167:RIGHT 1168:- 1171:RIGHT 1172:- 1175:RIGHT 1176:- 1179:RIGHT 1180:- 1183:RIGHT 1184:- 1187:RIGHT 1188:- 1191:RIGHT 1192:- 1195:RIGHT 1196:- 1199:DOWN 1200:- 1203:RIGHT 1204:- 1207:DOWN 1208:- 1257:A 1258:- 1278:RIGHT 1279:- 1282:RIGHT 1283:- 1286:RIGHT 1287:- 1290:RIGHT 1291:- 1390:B 1391:- 1394:B 1395:- 1398:B 1399:- 1402:B 1403:- 1406:DOWN 1407:- 1410:DOWN 1411:- 1414:RIGHT 1415:- 1418:RIGHT 1419:- 1422:RIGHT 1423:- 1426:LEFT 1427:- 1430:LEFT 1431:- 1434:LEFT 1435:- 1438:UP 1439:- 1442:UP 1443:- 1446:RIGHT 1447:- 1450:RIGHT 1451:- 1454:RIGHT 1455:- 1458:RIGHT 1459:- 1462:RIGHT 1463:- 1466:RIGHT 1467:- 1470:RIGHT 1471:- 1474:RIGHT 1475:- 1478:RIGHT 1479:-
```

**Win: every room and the ending** (rooms solved at ticks 81, 192, 315, 474, 581,
708, 899, 998, 1209, 1352, 1503, 1766, 2057, 2316, 2511, 2758; the ending screen
from ~2850; shot at 2940; `--save FILE` to keep the result):
```
0:- 26:A 27:- 47:RIGHT 48:- 51:RIGHT 52:- 55:RIGHT 56:- 59:RIGHT 60:- 63:RIGHT 64:- 67:DOWN 68:- 71:DOWN 72:- 75:RIGHT 76:- 79:RIGHT 80:- 129:A 130:- 150:RIGHT 151:- 154:RIGHT 155:- 158:RIGHT 159:- 162:RIGHT 163:- 166:DOWN 167:- 170:UP 171:- 174:RIGHT 175:- 178:RIGHT 179:- 182:RIGHT 183:- 186:RIGHT 187:- 190:RIGHT 191:- 240:A 241:- 261:RIGHT 262:- 265:RIGHT 266:- 269:RIGHT 270:- 273:RIGHT 274:- 277:RIGHT 278:- 281:DOWN 282:- 285:LEFT 286:- 289:LEFT 290:- 293:LEFT 294:- 297:LEFT 298:- 301:LEFT 302:- 305:DOWN 306:- 309:DOWN 310:- 313:DOWN 314:- 363:A 364:- 384:UP 385:- 388:UP 389:- 392:UP 393:- 396:RIGHT 397:- 400:RIGHT 401:- 404:RIGHT 405:- 408:RIGHT 409:- 412:RIGHT 413:- 416:LEFT 417:- 420:LEFT 421:- 424:LEFT 425:- 428:LEFT 429:- 432:LEFT 433:- 436:LEFT 437:- 440:LEFT 441:- 444:LEFT 445:- 448:RIGHT 449:- 452:RIGHT 453:- 456:RIGHT 457:- 460:DOWN 461:- 464:DOWN 465:- 468:DOWN 469:- 472:DOWN 473:- 522:A 523:- 543:RIGHT 544:- 547:RIGHT 548:- 551:DOWN 552:- 555:RIGHT 556:- 559:RIGHT 560:- 563:UP 564:- 567:RIGHT 568:- 571:RIGHT 572:- 575:RIGHT 576:- 579:DOWN 580:- 629:A 630:- 650:LEFT 651:- 654:LEFT 655:- 658:UP 659:- 662:LEFT 663:- 666:DOWN 667:- 670:LEFT 671:- 674:LEFT 675:- 678:LEFT 679:- 682:LEFT 683:- 686:RIGHT 687:- 690:RIGHT 691:- 694:RIGHT 695:- 698:RIGHT 699:- 702:RIGHT 703:- 706:UP 707:- 756:A 757:- 777:RIGHT 778:- 781:RIGHT 782:- 785:DOWN 786:- 789:DOWN 790:- 793:DOWN 794:- 797:RIGHT 798:- 801:RIGHT 802:- 805:RIGHT 806:- 809:RIGHT 810:- 813:LEFT 814:- 817:LEFT 818:- 821:LEFT 822:- 825:UP 826:- 829:LEFT 830:- 833:LEFT 834:- 837:DOWN 838:- 841:UP 842:- 845:RIGHT 846:- 849:RIGHT 850:- 853:DOWN 854:- 857:RIGHT 858:- 861:RIGHT 862:- 865:UP 866:- 869:UP 870:- 873:UP 874:- 877:RIGHT 878:- 881:RIGHT 882:- 885:DOWN 886:- 889:RIGHT 890:- 893:DOWN 894:- 897:DOWN 898:- 947:A 948:- 968:RIGHT 969:- 972:RIGHT 973:- 976:RIGHT 977:- 980:RIGHT 981:- 984:RIGHT 985:- 988:RIGHT 989:- 992:UP 993:- 996:DOWN 997:- 1046:A 1047:- 1067:RIGHT 1068:- 1071:RIGHT 1072:- 1075:DOWN 1076:- 1079:UP 1080:- 1083:LEFT 1084:- 1087:LEFT 1088:- 1091:DOWN 1092:- 1095:RIGHT 1096:- 1099:RIGHT 1100:- 1103:RIGHT 1104:- 1107:RIGHT 1108:- 1111:LEFT 1112:- 1115:LEFT 1116:- 1119:LEFT 1120:- 1123:LEFT 1124:- 1127:DOWN 1128:- 1131:DOWN 1132:- 1135:RIGHT 1136:- 1139:RIGHT 1140:- 1143:UP 1144:- 1147:DOWN 1148:- 1151:LEFT 1152:- 1155:LEFT 1156:- 1159:UP 1160:- 1163:UP 1164:- 1167:RIGHT 1168:- 1171:RIGHT 1172:- 1175:RIGHT 1176:- 1179:RIGHT 1180:- 1183:RIGHT 1184:- 1187:RIGHT 1188:- 1191:RIGHT 1192:- 1195:RIGHT 1196:- 1199:DOWN 1200:- 1203:RIGHT 1204:- 1207:DOWN 1208:- 1257:A 1258:- 1278:DOWN 1279:- 1282:DOWN 1283:- 1286:RIGHT 1287:- 1290:RIGHT 1291:- 1294:RIGHT 1295:- 1298:LEFT 1299:- 1302:LEFT 1303:- 1306:LEFT 1307:- 1310:UP 1311:- 1314:UP 1315:- 1318:RIGHT 1319:- 1322:RIGHT 1323:- 1326:RIGHT 1327:- 1330:RIGHT 1331:- 1334:RIGHT 1335:- 1338:RIGHT 1339:- 1342:RIGHT 1343:- 1346:RIGHT 1347:- 1350:RIGHT 1351:- 1400:A 1401:- 1421:DOWN 1422:- 1425:RIGHT 1426:- 1429:DOWN 1430:- 1433:DOWN 1434:- 1437:RIGHT 1438:- 1441:RIGHT 1442:- 1445:RIGHT 1446:- 1449:UP 1450:- 1453:DOWN 1454:- 1457:LEFT 1458:- 1461:UP 1462:- 1465:UP 1466:- 1469:RIGHT 1470:- 1473:RIGHT 1474:- 1477:RIGHT 1478:- 1481:RIGHT 1482:- 1485:RIGHT 1486:- 1489:RIGHT 1490:- 1493:DOWN 1494:- 1497:RIGHT 1498:- 1501:DOWN 1502:- 1551:A 1552:- 1572:DOWN 1573:- 1576:DOWN 1577:- 1580:DOWN 1581:- 1584:DOWN 1585:- 1588:RIGHT 1589:- 1592:RIGHT 1593:- 1596:UP 1597:- 1600:UP 1601:- 1604:RIGHT 1605:- 1608:RIGHT 1609:- 1612:RIGHT 1613:- 1616:RIGHT 1617:- 1620:DOWN 1621:- 1624:DOWN 1625:- 1628:RIGHT 1629:- 1632:RIGHT 1633:- 1636:UP 1637:- 1640:UP 1641:- 1644:RIGHT 1645:- 1648:UP 1649:- 1652:UP 1653:- 1656:DOWN 1657:- 1660:LEFT 1661:- 1664:DOWN 1665:- 1668:DOWN 1669:- 1672:LEFT 1673:- 1676:LEFT 1677:- 1680:UP 1681:- 1684:UP 1685:- 1688:LEFT 1689:- 1692:LEFT 1693:- 1696:UP 1697:- 1700:UP 1701:- 1704:DOWN 1705:- 1708:DOWN 1709:- 1712:RIGHT 1713:- 1716:RIGHT 1717:- 1720:UP 1721:- 1724:UP 1725:- 1728:RIGHT 1729:- 1732:RIGHT 1733:- 1736:LEFT 1737:- 1740:DOWN 1741:- 1744:DOWN 1745:- 1748:DOWN 1749:- 1752:DOWN 1753:- 1756:RIGHT 1757:- 1760:RIGHT 1761:- 1764:RIGHT 1765:- 1814:A 1815:- 1835:RIGHT 1836:- 1839:DOWN 1840:- 1843:DOWN 1844:- 1847:RIGHT 1848:- 1851:RIGHT 1852:- 1855:LEFT 1856:- 1859:LEFT 1860:- 1863:UP 1864:- 1867:UP 1868:- 1871:RIGHT 1872:- 1875:RIGHT 1876:- 1879:DOWN 1880:- 1883:UP 1884:- 1887:LEFT 1888:- 1891:LEFT 1892:- 1895:DOWN 1896:- 1899:DOWN 1900:- 1903:RIGHT 1904:- 1907:DOWN 1908:- 1911:DOWN 1912:- 1915:RIGHT 1916:- 1919:RIGHT 1920:- 1923:UP 1924:- 1927:UP 1928:- 1931:LEFT 1932:- 1935:LEFT 1936:- 1939:RIGHT 1940:- 1943:UP 1944:- 1947:UP 1948:- 1951:LEFT 1952:- 1955:LEFT 1956:- 1959:DOWN 1960:- 1963:DOWN 1964:- 1967:DOWN 1968:- 1971:LEFT 1972:- 1975:DOWN 1976:- 1979:RIGHT 1980:- 1983:RIGHT 1984:- 1987:RIGHT 1988:- 1991:RIGHT 1992:- 1995:RIGHT 1996:- 1999:RIGHT 2000:- 2003:RIGHT 2004:- 2007:UP 2008:- 2011:UP 2012:- 2015:RIGHT 2016:- 2019:UP 2020:- 2023:UP 2024:- 2027:LEFT 2028:- 2031:LEFT 2032:- 2035:RIGHT 2036:- 2039:RIGHT 2040:- 2043:DOWN 2044:- 2047:DOWN 2048:- 2051:DOWN 2052:- 2055:DOWN 2056:- 2105:A 2106:- 2126:RIGHT 2127:- 2130:RIGHT 2131:- 2134:RIGHT 2135:- 2138:DOWN 2139:- 2142:DOWN 2143:- 2146:RIGHT 2147:- 2150:RIGHT 2151:- 2154:UP 2155:- 2158:LEFT 2159:- 2162:DOWN 2163:- 2166:LEFT 2167:- 2170:LEFT 2171:- 2174:LEFT 2175:- 2178:UP 2179:- 2182:UP 2183:- 2186:RIGHT 2187:- 2190:RIGHT 2191:- 2194:DOWN 2195:- 2198:RIGHT 2199:- 2202:DOWN 2203:- 2206:DOWN 2207:- 2210:UP 2211:- 2214:LEFT 2215:- 2218:UP 2219:- 2222:UP 2223:- 2226:LEFT 2227:- 2230:LEFT 2231:- 2234:DOWN 2235:- 2238:DOWN 2239:- 2242:RIGHT 2243:- 2246:RIGHT 2247:- 2250:RIGHT 2251:- 2254:RIGHT 2255:- 2258:RIGHT 2259:- 2262:RIGHT 2263:- 2266:RIGHT 2267:- 2270:DOWN 2271:- 2274:RIGHT 2275:- 2278:UP 2279:- 2282:LEFT 2283:- 2286:UP 2287:- 2290:UP 2291:- 2294:RIGHT 2295:- 2298:DOWN 2299:- 2302:DOWN 2303:- 2306:RIGHT 2307:- 2310:DOWN 2311:- 2314:DOWN 2315:- 2364:A 2365:- 2385:DOWN 2386:- 2389:DOWN 2390:- 2393:DOWN 2394:- 2397:DOWN 2398:- 2401:RIGHT 2402:- 2405:RIGHT 2406:- 2409:RIGHT 2410:- 2413:RIGHT 2414:- 2417:RIGHT 2418:- 2421:RIGHT 2422:- 2425:RIGHT 2426:- 2429:RIGHT 2430:- 2433:UP 2434:- 2437:RIGHT 2438:- 2441:UP 2442:- 2445:LEFT 2446:- 2449:UP 2450:- 2453:UP 2454:- 2457:LEFT 2458:- 2461:LEFT 2462:- 2465:LEFT 2466:- 2469:LEFT 2470:- 2473:DOWN 2474:- 2477:RIGHT 2478:- 2481:RIGHT 2482:- 2485:RIGHT 2486:- 2489:RIGHT 2490:- 2493:RIGHT 2494:- 2497:DOWN 2498:- 2501:DOWN 2502:- 2505:DOWN 2506:- 2509:DOWN 2510:- 2559:A 2560:- 2580:RIGHT 2581:- 2584:RIGHT 2585:- 2588:RIGHT 2589:- 2592:DOWN 2593:- 2596:DOWN 2597:- 2600:LEFT 2601:- 2604:LEFT 2605:- 2608:RIGHT 2609:- 2612:RIGHT 2613:- 2616:UP 2617:- 2620:UP 2621:- 2624:LEFT 2625:- 2628:DOWN 2629:- 2632:RIGHT 2633:- 2636:DOWN 2637:- 2640:DOWN 2641:- 2644:RIGHT 2645:- 2648:DOWN 2649:- 2652:LEFT 2653:- 2656:LEFT 2657:- 2660:UP 2661:- 2664:UP 2665:- 2668:RIGHT 2669:- 2672:LEFT 2673:- 2676:DOWN 2677:- 2680:DOWN 2681:- 2684:RIGHT 2685:- 2688:RIGHT 2689:- 2692:UP 2693:- 2696:UP 2697:- 2700:LEFT 2701:- 2704:UP 2705:- 2708:RIGHT 2709:- 2712:RIGHT 2713:- 2716:RIGHT 2717:- 2720:UP 2721:- 2724:RIGHT 2725:- 2728:DOWN 2729:- 2732:RIGHT 2733:- 2736:DOWN 2737:- 2740:RIGHT 2741:- 2744:RIGHT 2745:- 2748:DOWN 2749:- 2752:DOWN 2753:- 2756:RIGHT 2757:- 2830:A 2832:-
```

## Changes after playtest

Against `notes/playtest/wick-and-wax.md`. Each bug was reproduced with the
playtester's script before the fix and run again after it.

Bugs, all fixed:

1. **Holding A restarted again every 40 frames.** A must now be let go before it
   can start another restart (`a_wait`). Their script now restarts once, at 240.
2. **Pause legend out of line.** It is a table now (button at x 52, action at x 98)
   with a third row, `A LOOK`.
3. **A restart could not be undone.** Restart keeps a copy of the room, and B on a
   fresh room puts it back (with its undo history, and burnt out if it was). Their
   script now ends with steps 2 after B. A fuzzer (568 restarts taken back in 8 rooms,
   with moves and undos in between) found no difference from the room before.
4. **Presses in the first half second of the solved banner were lost.** A / START / B
   are now kept from the moment the room is lit, even during the freeze, and act when
   the banner lands (20 frames, was 30). Their `314:START` now opens room 2.

Ranked improvements:

1. **Wax as a number** — done: a drop and the count in the HUD, and one notch per
   drop on the bar. Both turn red at 3 or fewer.
2. **See the whole room** — done three ways: every room opens fully lit for ~1 s and
   the dark closes in ring by ring; a tap of A lights it all for ~2.5 s (this also
   gives A a use on a tap); the pause menu shows it lit. In the dark, walls now lose
   one step of brightness instead of two, so they stay apart from the floor.
3. **Music variety** — done: "Ember" for rooms 9-16, "Every Fire" for the ending,
   and the song drops out on burning or blowing out.
4. **Restart once per press, and undoable** — done (bugs 1 and 3).
5. **Label par, buffer banner presses** — done: `0 PAR 9` in the HUD; bug 4.
6. **Poster with crates, water and wind** — done: the demo plays on through room 11
   and the poster is tick 2720 in Crosswind.
7. **Pause legend** — done (bug 2).

Left, and why:

- **Rooms 9 and 13 are long hauls.** Redesigning them means new solver searches and
  new scripts for every later room's timing; the rooms are correct and optional to
  perfect, and the time went to the clarity items above.
- **Room 11 with one shield.** The playtester found it fine; it still teaches
  shielding.
- **12 colours per frame.** The playtester did not think it needed changing; the
  families each keep to one job. The new poster is worse on the letter (15 colours),
  the price of showing crates, water and wind in one frame.
