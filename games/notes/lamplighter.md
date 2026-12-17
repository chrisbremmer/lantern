# Lamplighter — notes

## Design

Dusk in a walled town. You are the lamplighter, and the night watch thinks you are a
thief. Each of the four districts (Market Row, Canal Ward, Old Quarter, Castle Hill) is a
tile map larger than the screen with a scrolling camera, with its own colours (red brick,
terracotta and blue water, ochre and moss, grey stone); light every street lamp before
the clock runs out. Watchmen walk patrol routes (and some stand as sentries) with vision
cones that walls, roofs and crates block (hedges, water, fountains and lamp posts do not:
they see over those). A guard who glimpses you grows suspicious ("?" meter), walks over
to investigate, and on a clear sight chases ("!", red cone, chase music). A chasing or
investigating guard who meets an obstacle searches a path round it, so there are no
safe spots next to a lamp post or hedge. If he loses you he searches the spot, then walks
back along his own breadcrumbs to his route. Doorways hide you completely (only your eyes
show); while a guard is suspicious a white arrow bobs over the nearest doorway. Running
(hold B) is fast but makes a noise ring that draws guards to investigate. A lamp you have
lit calms any patrolling guard who walks past it (heart bubble, he dawdles in the light
for about three seconds), which opens routes. The watch grows sharper district by
district (suspicion fills faster). The palette slides from dusk to night as the timer
runs (quickly at first: with half the time left it is three-quarters night) and windows
light up. Being caught costs one of three lives and puts you back at the district start
(lamps stay lit, a moment of grace while you blink); the game ends when night falls or the
lives run out. Guards start their rounds with a random phase, seeded when you press A on
the title. Score: 100 per lamp, 10 per second left, 500 for a district cleared without a
chase, 1000 per spare life at the end. Best score and furthest district are saved.

Clocks: Market Row 80 s, Canal Ward 100 s, Old Quarter 115 s, Castle Hill 150 s.
Guards: 3, 5, 5, 7. Lamps: 7, 10, 12, 12.

## Controls

- D-pad: walk (diagonals allowed). Hold B: run (noisy).
- A next to a dark lamp: light it (a short pole animation; you can be seen meanwhile).
- START: pause, showing a map of the district (dark lamps blink bright, lit lamps are
  small orange dots, the watch is red, you are green).
- Title / intro / tally / ending: A or START.

## Important globals

| global | meaning |
| --- | --- |
| `state` | 0 title, 1 district intro, 2 play, 3 caught, 4 district clear tally, 5 game over, 6 win |
| `next_state`, `next_dist` | the state (and district) entered when the fade-out reaches black |
| `dist` | district 0-3 |
| `px`, `py` | lamplighter feet, district-local pixels (fix) |
| `hidden`, `grace` | in a doorway; frames of respawn grace left (unseen while > 0) |
| `lamp_n`, `lamps_lit`, `lamp_on[i]`, `lamp_x[i]`, `lamp_y[i]` | lamps of this district (tile coords) |
| `near_lamp` | lamp index A would light, or -1 |
| `guard_n`, `guards[i].x/.y/.st/.sus/.ang` | watchmen; `st` 0 patrol, 1 calm, 2 investigate, 3 chase, 4 search, 5 return |
| `guards[i].detour`, `.nx/.ny`, `.unreach`, `.spot_cd` | path-round-an-obstacle frames left and next cell; "cannot reach you" timer; re-spot cooldown |
| `sus_max` | suspicion that starts a chase in this district (90, 76, 66, 60) |
| `chasing`, `alarm`, `spotted` | guards chasing now; any guard suspicious; a chase happened this district |
| `time_left`, `time_total` | clock in frames |
| `lives`, `score`, `best`, `furthest` | |
| `over_reason` | 0 night fell, 1 caught with no lives left |
| `night` | 0..1 palette darkness |

District origins in the map: (0,0) 40x24, (64,0) 48x28, (0,32) 56x30, (64,32) 64x32.
The map section of the cart carries the ASCII plans each district is generated from:
`W` wall, `#` red house, `%` copper house, `D` doorway (hide), `.` cobbles, `,` plaza,
`L` lamp, `~` canal, `=` bridge, `T` tree, `+` hedge, `X` crates, `O` fountain, `P` start.

## Input scripts

All replay with
`node src/cli/lantern.js run games/lamplighter.lantern --input <file> --ticks N` (or
`--keys "..."`). They were recorded on the current cart (an input bot for the long ones)
and replayed to check the ticks given here.

**Title** (no input): `--ticks 400 --shot 400` shows the logo, the walking lamplighter
lighting the street and the blinking PRESS A.

**First district: light a lamp, hide from the watch, light another, run, pause map.**
This is also the start of the demo and of the win script.

```
0:- 40:A 42:- 80:A 82:- 100:RIGHT 112:- 120:A 122:- 160:RIGHT 230:- 600:RIGHT 700:- 724:UP 745:- 1290:DOWN 1300:LEFT 1316:- 1318:A 1319:- 1345:RIGHT+B 1400:- 1500:START 1501:-
```

- 160: the first lamp is lit (+100).
- ~724: the bottom-street guard's "?" grows; a white arrow bobs over the doorway beside
  you. 745: you are in the doorway (`hidden`), only your eyes show (shot 780).
- 760-1100: the guard investigates (st 2) the spot below the door, searches (st 4),
  walks back (st 5) and resumes his round past you; `spotted` stays false.
- 1318: the second lamp; 1345-1400: running, with noise rings (shot 1364); the guard
  is calmed under the new lamp (st 1, heart) by 1500.
- 1500: paused with the district map (shot 1520).

**Mid-game**: the demo in the cart header (`--demo --ticks 3600`) is the win script below:
the tutorial above, then Market Row cleared unseen at 2089 (tally panel), Canal Ward from
2217.

**Death and game over (caught)**: careless play that walks through sight cones in Market
Row. Caught at 633, 838 and 1053; "THE WATCH HAS YOU" at 1149 (best 500); A at 1300
returns to the title (state 0 by 1350):

```
0:- 31:A 32:- 75:A 76:RIGHT 80:A 81:- 100:RIGHT 101:RIGHT+UP 106:UP 231:- 232:A 233:- 252:DOWN 279:RIGHT+DOWN 284:RIGHT 382:A 383:- 402:RIGHT 448:RIGHT+UP 453:UP 454:RIGHT+UP 459:RIGHT 469:RIGHT+UP 475:UP 484:A 485:- 504:RIGHT+DOWN 509:RIGHT 537:RIGHT+DOWN 542:DOWN 551:- 552:A 553:- 580:RIGHT+UP+B 583:RIGHT+B 601:RIGHT+DOWN+B 604:DOWN+B 605:RIGHT+DOWN+B 608:RIGHT+B 620:A 621:- 730:RIGHT 735:RIGHT+DOWN 740:DOWN 741:RIGHT+DOWN 747:RIGHT 829:RIGHT+B 838:- 934:RIGHT 939:RIGHT+DOWN 944:DOWN 945:RIGHT+DOWN 951:RIGHT 1044:RIGHT+B 1053:- 1300:A 1302:-
```

**Game over (night falls)**: start and do nothing: `0:- 40:A 42:- 80:A 82:-` with
`--ticks 5000`. Night has fallen (state 5, `over_reason` 0) at about 4895. Nobody catches
you at the start: the bottom-street guard's cone never reaches it.

**Win**: careful play that waits for cones to pass and lights all four districts without
being caught. District clears at 2089, 4309 and 6073; Castle Hill lit at 8957; the win
screen ("THE TOWN IS LIT", fireworks, spare lives 3000, score 12120, BEST NEW!) at 9053;
A at 9200 returns to the title (best 12120, furthest 4). With `--save FILE` the save
slots are then 12120 and 4.

```
0:- 40:A 42:- 80:A 82:- 100:RIGHT 112:- 120:A 122:- 160:RIGHT 230:- 600:RIGHT 700:- 724:UP 745:- 1290:DOWN 1300:LEFT 1316:- 1318:A 1319:- 1345:RIGHT+B 1400:RIGHT 1401:RIGHT+UP 1407:UP 1443:LEFT+UP 1448:LEFT 1476:LEFT+UP 1481:UP 1508:A 1509:- 1528:RIGHT+DOWN 1532:RIGHT 1560:RIGHT+UP 1571:RIGHT 1589:- 1590:A 1591:- 1610:LEFT 1690:LEFT+UP 1695:UP 1717:DOWN 1738:LEFT+DOWN 1743:LEFT 1789:- 1790:A 1791:- 1810:RIGHT 1827:RIGHT+UP 1832:UP 1851:RIGHT+UP 1855:RIGHT 1867:RIGHT+UP 1871:UP 1881:- 1882:A 1883:- 1902:LEFT+DOWN 1906:LEFT 1996:LEFT+UP 2001:UP 2011:LEFT+UP 2016:LEFT 2070:A 2071:- 2172:A 2173:- 2216:A 2217:- 2218:RIGHT 2223:RIGHT+UP 2228:UP 2255:- 2256:A 2257:- 2276:DOWN 2303:RIGHT+DOWN 2308:RIGHT 2402:LEFT 2413:RIGHT 2491:- 2492:A 2493:- 2512:LEFT 2601:LEFT+UP 2606:UP 2687:LEFT+UP 2693:LEFT 2711:- 2712:A 2713:- 2732:RIGHT 2741:RIGHT+UP 2746:UP 2783:LEFT+UP 2788:LEFT 2797:- 2798:A 2799:- 2818:LEFT 2819:LEFT+UP 2824:UP 2826:LEFT+UP 2830:LEFT 2868:LEFT+UP 2873:UP 2909:- 2910:A 2911:- 2930:DOWN 2956:RIGHT+DOWN 2961:RIGHT 3025:RIGHT+DOWN 3030:DOWN 3050:UP 3051:RIGHT+UP 3057:RIGHT 3085:RIGHT+UP 3090:UP 3091:RIGHT+UP 3097:RIGHT 3162:RIGHT+UP 3164:LEFT+DOWN 3166:LEFT 3169:LEFT+UP 3174:UP 3194:RIGHT+UP 3196:LEFT+UP 3198:UP 3212:RIGHT+UP 3214:LEFT+UP 3216:UP 3222:RIGHT+UP 3227:RIGHT 3254:RIGHT+DOWN 3256:LEFT+UP 3258:LEFT 3388:- 3458:RIGHT 3473:RIGHT+DOWN 3478:DOWN 3487:LEFT+UP 3492:LEFT 3493:LEFT+DOWN 3498:DOWN 3508:RIGHT+DOWN 3513:RIGHT 3523:RIGHT+DOWN 3528:DOWN 3538:RIGHT+DOWN 3544:RIGHT 3633:- 3634:A 3635:- 3658:LEFT+B 3674:RIGHT+UP+B 3677:UP+B 3678:- 3696:UP 3705:LEFT+UP 3706:RIGHT+UP 3707:LEFT+UP 3710:LEFT 3713:LEFT+UP 3717:UP 3728:RIGHT+UP 3733:RIGHT 3787:RIGHT+DOWN 3792:DOWN 3864:RIGHT+DOWN 3869:RIGHT 3897:RIGHT+DOWN 3903:- 3904:A 3905:- 3924:RIGHT+UP 3929:RIGHT 4010:RIGHT+UP 4016:UP 4025:- 4026:A 4027:- 4046:DOWN 4107:- 4108:A 4109:- 4128:UP 4208:LEFT+UP 4214:LEFT 4242:LEFT+UP 4247:UP 4284:RIGHT+UP 4289:- 4290:A 4291:- 4392:A 4393:- 4436:A 4437:- 4500:RIGHT 4523:RIGHT+UP 4528:UP 4537:- 4538:A 4539:- 4558:LEFT+DOWN 4563:LEFT 4573:LEFT+UP 4578:UP 4631:- 4632:A 4633:- 4652:UP 4795:- 4796:A 4797:- 4816:DOWN 4843:RIGHT+DOWN 4848:RIGHT 4920:A 4921:- 4940:RIGHT 4941:RIGHT+DOWN 4946:DOWN 4948:RIGHT+DOWN 4952:RIGHT 5007:RIGHT+DOWN 5013:DOWN 5014:RIGHT+DOWN 5019:RIGHT 5028:A 5029:- 5048:RIGHT 5049:RIGHT+UP 5054:UP 5101:RIGHT+UP 5106:RIGHT 5107:- 5108:A 5109:- 5128:LEFT+DOWN 5133:DOWN 5161:RIGHT+DOWN 5166:RIGHT 5248:RIGHT+DOWN 5253:DOWN 5307:- 5308:A 5309:- 5328:LEFT+UP 5333:LEFT 5352:LEFT+DOWN 5357:DOWN 5437:- 5438:A 5439:- 5458:RIGHT+UP 5463:RIGHT 5464:RIGHT+UP 5469:UP 5488:RIGHT+UP 5494:RIGHT 5583:- 5584:A 5585:- 5604:RIGHT 5605:RIGHT+UP 5610:UP 5620:RIGHT+UP 5625:RIGHT 5626:RIGHT+UP 5632:UP 5660:RIGHT+UP 5665:RIGHT 5675:RIGHT+UP 5680:UP 5717:RIGHT+UP 5722:RIGHT 5723:- 5724:A 5725:- 5744:RIGHT 5798:RIGHT+UP 5804:UP 5840:A 5841:- 5860:RIGHT+DOWN 5866:RIGHT 5867:RIGHT+DOWN 5871:DOWN 5891:RIGHT+DOWN 5896:RIGHT 5907:RIGHT+DOWN 5912:DOWN 6047:LEFT+DOWN 6052:LEFT 6053:- 6054:A 6055:- 6156:A 6157:- 6200:A 6201:- 6259:UP 6275:RIGHT+UP 6277:RIGHT 6281:RIGHT+UP 6285:UP 6304:A 6305:- 6324:UP 6325:RIGHT+UP 6330:RIGHT 6367:RIGHT+UP 6371:RIGHT+DOWN 6374:RIGHT 6378:RIGHT+UP 6383:UP 6393:RIGHT+UP 6398:RIGHT 6409:RIGHT+UP 6414:UP 6450:A 6451:- 6470:LEFT+DOWN 6475:LEFT 6476:LEFT+UP 6481:UP 6500:RIGHT+UP 6505:RIGHT 6506:RIGHT+UP 6511:UP 6557:RIGHT+UP 6562:A 6563:- 6582:LEFT 6590:LEFT+DOWN 6595:DOWN 6605:LEFT+DOWN 6610:LEFT 6665:LEFT+UP 6671:UP 6715:- 6716:A 6717:- 6736:UP 6737:RIGHT+UP 6742:RIGHT 6910:LEFT+UP 6913:UP 6916:RIGHT+UP 6921:RIGHT 6930:A 6931:- 6950:RIGHT 7065:- 7066:A 7067:- 7086:LEFT 7098:RIGHT 7122:LEFT 7160:LEFT+DOWN 7166:DOWN 7211:LEFT+DOWN 7215:LEFT 7218:LEFT+DOWN 7223:DOWN 7277:- 7278:A 7279:- 7298:UP 7315:DOWN 7316:RIGHT+DOWN 7320:RIGHT 7411:RIGHT+DOWN 7416:DOWN 7427:RIGHT+DOWN 7432:RIGHT 7495:- 7496:A 7497:- 7516:RIGHT 7552:RIGHT+DOWN 7557:DOWN 7585:RIGHT+DOWN 7590:RIGHT 7628:RIGHT+DOWN 7632:DOWN 7633:- 7634:A 7635:- 7654:RIGHT+UP 7658:RIGHT 7661:RIGHT+UP 7666:UP 7739:LEFT+UP 7744:LEFT 7745:LEFT+UP 7751:UP 7804:A 7805:- 7824:DOWN 7868:LEFT+DOWN 7873:LEFT 7938:LEFT+UP 7943:UP 7953:LEFT+UP 7958:LEFT 7959:- 7960:A 7961:- 7980:RIGHT+DOWN 7986:DOWN 7995:LEFT+DOWN 8001:LEFT 8008:- 8263:LEFT 8303:LEFT+DOWN 8308:DOWN 8339:- 8372:DOWN 8387:LEFT+DOWN 8392:LEFT 8405:- 8608:RIGHT 8619:RIGHT+DOWN 8625:DOWN 8670:LEFT+DOWN 8676:LEFT 8714:LEFT+DOWN 8719:DOWN 8756:LEFT+DOWN 8761:LEFT 8808:- 8917:LEFT+B 8923:- 8933:LEFT+B 8938:A 8939:- 9040:A 9041:- 9200:A 9202:-
```

## Changes after playtest

From `notes/playtest/lamplighter.md` (verdict: needs work), most severe first.

Bugs, all fixed:

1. **Chasing guard wedged on a lamp post, "!" alarm looping forever.** Reproduced before
   the fix with the playtester's `bug-stuck-guard.txt`: guard 3 stuck at (51.7, 206.6)
   from 4500 to 9000, flipping chase/search, `freeze` re-firing, never catching. Fix:
   `chase_go` walks straight, and when that is blocked for 3 frames it runs a
   breadth-first search (`nav_step`, at most 640 cells, one search per frame across all
   guards) from the target back to the guard and follows that path for up to 150 frames.
   A target out of reach sets `unreach`: the guard glares (suspicion capped below a
   chase) instead of looping. A re-spot within 5 s of a guard's last sighting, or within
   1.5 s of anyone's, no longer re-fires the freeze, shake and horn. After: the script
   below stands at the playtester's spot (cell 3,27, lower-left of the Old Quarter
   lamp beside the start). Guard 3 spots him at 5434, wedges at (51, 206) at 5460 exactly
   as before, detours up, left and down round the post and catches him at 5520. Also
   checked by bots that wander to random cells in every district and stand there
   (`out/games/lamplighter/stress.mjs`, 16,000-20,000 ticks each): no repeated chases
   without a catch, longest chase 276 frames. Hedge garden (Castle Hill, cell 16,7):
   the guard walks round through the gap and catches the player.

   ```
   0:- 31:A 32:- 75:A 76:RIGHT 80:A 81:- 100:RIGHT 101:RIGHT+UP 106:UP 231:- 232:A 233:- 252:DOWN 279:RIGHT+DOWN 284:RIGHT 382:A 383:- 402:RIGHT 448:RIGHT+UP 453:UP 454:RIGHT+UP 459:RIGHT 469:RIGHT+UP 475:UP 484:A 485:- 504:LEFT+DOWN 509:LEFT 546:LEFT+DOWN 551:DOWN 649:- 650:A 651:- 670:UP 687:RIGHT+UP 692:RIGHT 764:RIGHT+UP 769:UP 805:- 806:A 807:- 826:RIGHT+DOWN 830:RIGHT 859:RIGHT+UP 870:RIGHT 888:A 889:- 990:A 991:- 1034:A 1035:- 1036:RIGHT 1041:RIGHT+UP 1046:UP 1073:- 1074:A 1075:- 1094:DOWN 1121:RIGHT+DOWN 1126:RIGHT 1260:LEFT 1271:RIGHT 1309:- 1310:A 1311:- 1330:LEFT 1419:LEFT+UP 1424:UP 1505:LEFT+UP 1511:LEFT 1529:- 1530:A 1531:- 1550:RIGHT 1559:RIGHT+UP 1564:UP 1601:LEFT+UP 1606:LEFT 1615:- 1616:A 1617:- 1636:LEFT 1637:LEFT+UP 1642:UP 1644:LEFT+UP 1648:LEFT 1686:LEFT+UP 1691:UP 1727:- 1728:A 1729:- 1748:DOWN 1774:RIGHT+DOWN 1779:RIGHT 1843:RIGHT+DOWN 1848:DOWN 1885:RIGHT+DOWN 1891:RIGHT 1942:LEFT 1993:LEFT+UP 1998:UP 2017:RIGHT+UP 2022:RIGHT 2050:RIGHT+UP 2052:LEFT+DOWN 2053:LEFT 2055:RIGHT 2056:RIGHT+UP 2057:LEFT+DOWN 2058:LEFT 2061:RIGHT 2063:LEFT 2090:LEFT+DOWN 2095:DOWN 2114:RIGHT+DOWN 2120:RIGHT 2130:RIGHT+DOWN 2135:DOWN 2181:RIGHT+DOWN 2186:RIGHT 2268:RIGHT+UP 2273:UP 2301:RIGHT+UP 2306:RIGHT 2347:RIGHT+B 2352:LEFT+B 2353:RIGHT+B 2354:LEFT+B 2355:RIGHT+B 2356:LEFT+B 2366:RIGHT+B 2367:LEFT+B 2368:RIGHT+B 2370:LEFT+B 2371:RIGHT+B 2373:LEFT+B 2375:RIGHT+B 2376:LEFT+B 2377:RIGHT+B 2378:LEFT+B 2379:RIGHT+B 2381:LEFT+B 2382:RIGHT+B 2384:- 2480:RIGHT 2633:LEFT+DOWN 2635:DOWN 2637:RIGHT+UP 2638:LEFT+DOWN 2639:DOWN 2641:RIGHT+DOWN 2645:RIGHT 2727:RIGHT+UP 2732:UP 2737:RIGHT 2822:RIGHT+UP 2827:UP 2855:RIGHT+UP 2860:RIGHT 2869:- 2870:A 2871:- 2890:RIGHT 2891:RIGHT+UP 2897:UP 2907:RIGHT+UP 2911:RIGHT 2913:RIGHT+UP 2918:UP 2981:- 2982:A 2983:- 3002:DOWN 3011:LEFT+DOWN 3016:LEFT 3088:RIGHT+DOWN 3093:DOWN 3094:LEFT+DOWN 3099:- 3100:A 3101:- 3120:RIGHT+DOWN 3121:RIGHT 3200:RIGHT+UP 3205:UP 3228:DOWN 3233:LEFT+DOWN 3235:RIGHT+DOWN 3237:DOWN 3241:DOWN+B 3242:- 3248:RIGHT+DOWN+B 3252:RIGHT+B 3253:LEFT 3255:LEFT+UP 3260:UP 3280:RIGHT+UP 3284:RIGHT 3295:RIGHT+UP 3299:UP 3346:LEFT+UP 3351:LEFT 3379:- 3380:A 3381:- 3469:LEFT 3505:LEFT+DOWN 3516:LEFT 3517:LEFT+DOWN 3523:DOWN 3542:LEFT+DOWN 3547:LEFT 3620:A 3621:- 3722:A 3723:- 3766:A 3767:RIGHT 3772:RIGHT+UP 3777:UP 3782:- 5614:RIGHT 5619:RIGHT+UP 5624:UP 5629:-
   ```

   `--ticks 5620 --watch 'state,guards[3].x,guards[3].y,guards[3].st,guards[3].detour' --watch-every 15`

2. **The next district loaded under the tally panel during the fade.** Before: the
   playtester's `bug-tally.txt` with `--text 1199,1203` showed "LAMPS 700" turn into
   "1000" and the HUD "0/10 2:00" during the fade. Fix: A on the tally sets `next_dist`;
   the district loads in `go_now(ST_INTRO)` behind black. After: win script with
   `--text 2172,2180,2184,2187`: "7/7 0:47 LAMPS 700" through the whole fade (2174-2185),
   Canal Ward's "0/10 1:40" only once the intro card is up (2187).
3. **Crates did not block sight.** Crates (tile 21) are now `SOLID|OPAQUE` (flags 03,
   were 01): cones stop at them and guards cannot see through them. Note that a guard
   on the row above a crate still sees over it at a steep angle.

Improvements, in the playtester's order:

- **Clock** (item 2): 80/100/115/150 s instead of 90/120/140/160, and night falls on a
  curve (`night = 1 - k*k`, k = share of time left), so the deep-night palette is on
  screen for most of a district even when you are quick. A careful bot needs 14-44 s
  per district; a person about two to three times that.
- **Teach hiding** (item 3): a third Market Row guard walks the bottom street from beside
  the start, past three doorways and the second lamp; while any guard is suspicious a
  white arrow bobs over the nearest doorway; the watch is slower to give chase in the
  first districts (`sus_max` 90/76/66/60, was 60 everywhere); the Canal Ward and Old
  Quarter cards say "DOORWAYS HIDE YOU" and "LIT LAMPS CALM THE WATCH".
- **Pause map** (item 4): dark lamps are 4x4 and blink between flame yellow and paper
  white, colours nothing else on the map uses; lit lamps are 2x2 dim orange.
- **Bug 2** (item 5): fixed, above.
- **Catch flash** (item 6): a half-strength red tint instead of a solid red screen.
- **District identity** (item 7): each district recolours bricks, roofs and copper/water
  (palette entries 9, 10, 13); the canal and moat are wavy dark water with drifting
  highlight dashes; dark lamps carry a cold glint that flickers; light pools are
  two-tone (dim rim, warm heart).
- **Variety** (item 8): each guard starts his round after a random 20-120 frame hold,
  sentries at a random point of their turn (seeded by the title frames).
- **Bug 3 / pools** (item 9): crates fixed; pools only ever recolour ground tiles (they
  did before too; the playtester's "over a roof" frame was ground beside a hedge), now
  softer.
- **Sound** (item 10): the sneak music starts with the intro card (no more 2.5 s of
  silence); "Evening Round" has a B section (8 patterns, 17 s loop instead of 8.5 s).

Found while replaying and fixed too: the lamplighter could not walk past the lamp post
right beside the Market Row start (corner slip now reaches 7 px instead of 4), and after
a respawn the watch ignores you for 1.5 s while you blink.

Left, and why:

- Districts still share the same house, roof and cobble tiles; only their colours,
  water and layout differ. New tile sets per quarter would be the next art job.
- No second sneak theme per district, only the B section.
- Alerts do not eat time; the tighter clocks and night curve seemed enough.
- Hedges, water and fountains stay see-through on purpose (gardens and canals are
  places you are seen across); a guard who cannot reach you there glares but stays.
- Clock lengths are tuned from bot times, not from people; Castle Hill at 150 s is the
  one most likely to need adjusting.
