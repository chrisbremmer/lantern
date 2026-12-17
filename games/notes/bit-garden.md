# Bit Garden — notes

## The design in a paragraph

A falling-particle garden under a night sky. You move a cursor and pour one of six
things: **sand** (piles, slides, sinks through water), **water** (flows: each cell keeps
the way it is running until it is blocked, and slides up to four cells a frame along a
surface, so a stream spreads into a flat pool), **seeds** (fall and rest; a seed that
touches water sprouts), **wax** (poured molten; it hardens into a solid you can build
with), **fire** (a flame hangs where you poured it for a moment, then drops and burns
what it lands on) and the **spade** (digs anything out but the soil). They interact:
seeds drink water near the root and the tip and grow into plants that branch and bloom;
fire burns dry plants and seeds, melts wax into a runny liquid that hardens again, and
is put out by water (steam). A plant touching water will not catch. You can play in two
ways. The **free garden** is a sandbox, where the soil slowly drinks water that stands
on it (a tiny drop sinks into the soil each time), so the garden never floods for good;
its starting pond is lined with wax, which does not drink. **Challenges** are eight
short set pieces, each with some tools and a goal, timed as one run. The garden is 96×58
cells of 2×2 px. Each cell byte *is* its colour pair, so the whole garden draws with two
`memcpy` calls per pixel row.

## Controls

- D-pad: move the cursor. A tap moves one cell; holding accelerates after 9 frames.
- A (hold): pour the current tool. Pouring water with the cursor under the surface of a
  pool adds the water on top of that pool (with a splash), so a pool keeps rising.
- B (tap, released without a direction): next tool. B+LEFT/RIGHT: previous/next tool.
  B+UP/DOWN: brush size (1, 3, 5, 9 cells; shown as the four bars in the HUD). At the
  largest or smallest size the press gives a dull click and changes nothing, and letting
  go of B afterwards does **not** switch the tool.
- START: pause menu, where UP/DOWN chooses and A selects:
  - RESUME
  - STEP: each A runs exactly one simulation frame; the count is shown.
  - CLEAR: a new free garden. In a challenge this is RESTART.
  - QUIT: back to the title.
- Title: UP/DOWN picks FREE GARDEN or CHALLENGE; LEFT/RIGHT picks among the unlocked
  challenges (it starts on the furthest one unlocked); A starts.
- After a menu press, A must be let go before it pours, so the press that starts a
  level does not spill anything.

## Screens and flow

```
title (the lettering is made of wax cells in the garden itself; a water spout, seeds
  and fireflies run behind it; the garden replants itself every 45 s so the menu stays
  readable)
 ├─ FREE GARDEN → play (no goal; the HUD counts blooms) ⇄ pause
 └─ CHALLENGE n → intro card (name and goal) → A → play
        → goal met → CLEARED (the banner slides in, then away, so you can look at
          what you made; the HUD says "A: NEXT")
        → A → next challenge's intro …
        → a challenge that can no longer be won → a fail card that says why and what
          to try → A → retry (challenges 4, 5, 6 and 7)
        → after challenge 8 → the end card ("THE GARDEN IS IN FULL BLOOM", "ALL EIGHT
          IN m:ss", NEW BEST) drops in, then rises away after 4 s; the HUD says
          "FULL BLOOM  A: TITLE"
```

In a challenge, the name sits on a plate in the top left with the goal counter beside
it; plants stop growing under the plate. The HUD clock is this challenge's time (the
CLEARED banner shows the same number); the whole run's time is on the end card. A best
time is kept only for a run that started at challenge 1. Blooms are saved on every
bloom, so the title's count is the same before and after a power cycle.

## The first thirty seconds

- The free garden opens on gentle hills with a wax-lined pond dug into the left dip, a
  wax stone and three seeds on the right hill. The cursor starts mid-sky with SAND
  selected; it has a dark edge so it reads on any material.
- After about 0.7 s a yellow **A** glyph bobs beside the cursor until the first pour.
  After that, a blue **B** glyph bobs under the tool bar until the first tool switch.
  The B glyph never shows in a challenge that allows only one tool.
- Each element has its own pouring sound and HUD colour. Switching tools pops the
  icon and shows the name.
- A stream of water runs out into a flat pool in a second or two. Water on a seed gives
  a sprout within about a second, and a bloom a few seconds later, with a chime and a
  petal burst.

## Challenges

| # | name | tools | goal | what it teaches |
|---|------|-------|------|-----------------|
| 1 | FIRST SPROUT | water, seeds | a plant 12 cells tall | water makes seeds grow |
| 2 | TOUCH THE MOON | water, seeds | a plant reaches the moon (top_y ≤ 9, x 44–60) | plants grow on what you build (a wax tray hangs high) |
| 3 | MEND THE POND | sand, water, wax | the pond fills to the golden line (16 rows, with 20 or more cells of water on the line row) | plug the crack in the basin first |
| 4 | RAIN FROM WAX | fire | 3 blooms | fire melts wax; the tank floor melts and rains onto dry seeds. Fails ("THE SEEDS BURNED" / "THE WATER IS GONE") once the flames are out, nothing grows and no seed or no water is left |
| 5 | FIREBREAK | water, fire | burn ⅞ of the weeds, no fire left, and the white flower keeps ⅔ of its cells (otherwise you fail) | wet plants do not burn: soak the vine that leads to the flower |
| 6 | DOWNHILL | sand, spade | 198 cells of water (eleven rows, the golden line) in the pool at the bottom right | a tank of 260 cells on the left; three soil steps fall to the pool, each with a pit of 60 cells. Fill the pits with sand, then dig the tank open: with even one pit open the water falls short. Fails ("THE WATER RAN OUT") once the tank is empty and less than 16 cells of water are still on their way |
| 7 | TWO LANTERNS | fire | as 5, for both white flowers | a wax cup of water hangs over each flower, which stands in a trench on the vine. Melt a cup (from its edge, so no ember drops on the flower) to flood the trench, then burn the weeds. Fails if a flower burns ("Melt its cup first."), or when every weed left is wet |
| 8 | FULL BLOOM | everything | 10 blooms | free play with a target, on floating shelves |

## How the simulation works

- `grid` (the first global, at 0x8000) has 96×59 bytes; row 0 is a hidden spawn row.
  `kindt[b]` maps a cell byte to its kind: 0 empty, 1 wall, 2 wax, 3 plant, 4 sand/ash,
  5 seed, 6 water, 7 molten wax, 8 fire. `fnext[b]` is the fire-ageing chain. Variant
  bytes give each material its texture. Water is only ever 0xEE or 0xFE.
- `wdir` (the same size as `grid`) holds each water cell's way (0 right, 1 left). Water
  falls, then falls diagonally (its own way first), then slides up to `SPREAD` = 4
  empty cells its way, stopping early over a drop; blocked, it turns round. The scan
  skips the cells it slid over.
- Poured fire is an ember (0x86) that hangs in the air and burns its neighbours; each
  frame it has a 1 in 12 chance to become a falling ember (0x68), which drops until it
  lands and then ages like any flame.
- The garden is split into 48 chunks of 16×8 cells. Only chunks flagged in `awake[]`
  are simulated. Anything that moves sets `nxt[]` for its own chunk, and for the
  neighbouring chunk when it is on an edge. The scan runs bottom-up and alternates
  direction each frame (`sweep`). It skips four empty cells at a time with `peek32`,
  four settled water cells at a time (a word test against 0xEEEEEEEE plus the row
  below and the ends), and settled water and sand one at a time without a call.
- Plants are grower entities (`grows[28]`): root, tip, energy, thirst, maximum height
  and branches. A grower drinks one water cell within 2 cells of its root or tip for
  +3 energy. Every 9 frames it spends energy to grow one cell, and it blooms at its
  maximum height, when blocked, or when long thirsty. Stems that are no longer growing
  are ordinary plant cells.
- Fire cells test all 8 neighbours every 4th frame, staggered per cell. Dry plant and
  seed cells always catch; wax melts with chance 1/3; water quenches the fire and gives
  off steam.
- The goal checks run every 10 frames and never scan the whole grid: challenge 4 looks
  at the five cells where its seeds lie, challenge 6 counts only the tank, the pits and
  the band above the steps.
- CPU, measured with `lantern run` / `lantern profile`:
  - the 3,600-tick demo: 15.4% on average, peak 49.6% (building the title on tick 0);
  - an idle free garden: 4.2%;
  - the whole eight-challenge run: 11.9% on average, peak 58%;
  - a thin stream of water poured for 15 s (the playtester's `water-dome` script): 20.9%
    on average, peak 49.6%;
  - the playtester's stress script (every element at the largest brush, the garden
    filled to the top, the sky full of embers): 25.8% on average, 63% at peak, no
    dropped frames.

## Important globals

| Global | Meaning |
|--------|---------|
| `grid` | the garden, 96 × 59 bytes, at 0x8000; each byte is a 2-pixel colour pair |
| `awake`, `nxt` | per-chunk "simulate this frame" / "simulate next frame" flags |
| `wdir` | the way each water cell flows (0 right, 1 left) |
| `state`, `state_t` | 0 title, 1 play, 2 intro, 3 cleared, 4 failed, 5 the end; frames in state |
| `mode` | 0 free garden, 1 challenges |
| `paused`, `pmenu`, `steps` | pause menu open, its selection, steps taken |
| `cur_x`, `cur_y` | cursor in cells (fix) |
| `tool`, `brush`, `tools_mask` | 0 sand … 5 spade; brush index; tools allowed here |
| `chal`, `chal_first` | current challenge (0–7); where this run started |
| `run_time`, `chal_time` | frames in this run, and in this challenge |
| `unlocked`, `best_time`, `total_blooms` | saved progress: save slots 0, 1 and 2 |
| `tallest`, `top_x`, `top_y`, `blooms` | plant measures that the goals use |
| `prog`, `prog_max` | the goal meter in the HUD |
| `fail_why` | which fail card is showing (an index into `fail_title` / `fail_hint`) |
| `fire_n` | burning cells seen this frame |
| `fl_x`, `fl_y`, `fl_n`, `weed_cells` | the white flowers and the weeds of challenges 5 and 7 |
| `seed_at` | challenge 4: the cells where its five seeds lie |
| `still` | challenge 6: frames since the tank emptied with no water on its way |
| `hud_w`, `hud_h` | the name plate in cells (plants do not grow under it) |
| `fade_next` | the state to enter when the current fade-out ends (−1 when none) |

## Input scripts

Every script runs from power-on, and the game is deterministic: the seed is taken
when A is pressed on the title. Save a block to a file, then run:

```
lantern run games/bit-garden.lantern --input FILE --ticks N --shot …
```

Add `--watch state,chal,chal_time,prog,fail_why` to follow a run. The scripts for
challenges 2–8 were recorded with a small steering bot (it reads the cursor and the
state each frame and presses the buttons a player would); they are plain input scripts.

The challenges are locked until earlier ones are cleared. The scripts for challenges
2–8 assume a save where all eight are unlocked. Make one before *each* run, because
`--save` writes back:

```bash
node -e "const b=Buffer.alloc(64);b.writeInt32LE(7,0);require('fs').writeFileSync('out/bg-unlock.sav',b)"
# then add --save out/bg-unlock.sav
```

### Title

```input
# title screen: lettering, the attract garden, menu, stats strip. Shot at 270.
# The attract garden replants itself (with a fade) at about tick 2700.
0:-
```

### Free garden, mid-game

The cart's own demo (`--demo`) is a free garden. It builds a sand mound, a pool,
plants, a wax wall and blooms, then sets the bush on fire at about tick 800. The
poster is tick 840. Try shots at 300, 640, 840 and 1200.

### Pause, step, clear and quit

```input
# free garden: pour sand, pause mid-pour, STEP three frames, resume; pause → CLEAR;
# pause → QUIT to the title. Shots: 145 (paused after 3 steps), 270 (cleared), 400 (title)
0:- 30:A 31:- 70:A 100:START 101:-
110:DOWN 111:- 120:A 121:- 130:A 131:- 140:A 141:-
160:UP 161:- 170:A 171:-
200:START 201:- 210:DOWN 211:- 213:DOWN 214:- 220:A 221:-
300:START 301:- 310:UP 311:- 320:A 321:-
```

### The brush limit

```input
# free garden: B+UP three times. The brush is at its largest after two; the third
# gives a dull click, and the tool is still SAND afterwards (watch tool,brush at 160)
0:- 60:A 62:- 70:B+UP 72:- 74:B+UP 76:- 78:B+UP 80:-
```

### A stream of water spreading into a pool

```input
# free garden: water, a thin stream poured from high up on the right for 15 s.
# Strip 200:1600:100 shows it running out flat instead of piling up.
0:- 60:A 62:- 70:B+RIGHT 72:- 80:RIGHT 125:- 130:A 1030:-
```

### The whole run, fresh save: all eight challenges, the end, a new best

Run with an *empty* save (`--save` with a file that does not exist yet, or no
`--save`). It clears challenges 1–8 (cleared at about ticks 230, 540, 1010, 1430,
1810, 2330, 3400 and 4280). The end card is up from tick 4343, showing "ALL EIGHT IN
0:58" and "NEW BEST TIME!". It returns to the title at about 4413, where the title
shows 8/8 CLEARED and the best time. Shots: 1950 (DOWNHILL), 2560 (TWO LANTERNS, a cup
draining), 4380 (the end), 4480 (the title afterwards). Run 4,500 ticks.

```input
0:- 30:DOWN 31:A 32:- 60:A 61:LEFT+DOWN 75:- 76:DOWN 77:- 78:DOWN 79:- 80:DOWN 81:- 82:A 202:- 292:A 293:- 330:A 331:B 332:- 334:DOWN 335:- 336:A 386:- 387:B 388:- 390:A 540:- 602:A 603:- 630:A 631:- 660:A 661:- 662:LEFT+DOWN 694:DOWN 695:- 696:DOWN 697:- 698:DOWN 699:- 700:DOWN 701:- 702:UP+B 703:- 704:A 794:- 856:B 857:- 859:RIGHT+UP 887:RIGHT 888:- 889:RIGHT 890:- 891:RIGHT 892:- 893:RIGHT 894:- 895:A 1011:- 1072:A 1073:- 1110:A 1111:DOWN+B 1112:- 1113:LEFT+DOWN 1133:LEFT 1155:- 1156:LEFT 1157:- 1158:LEFT 1159:- 1160:LEFT 1161:- 1162:A 1187:- 1188:RIGHT 1230:- 1231:RIGHT 1232:- 1233:RIGHT 1234:- 1235:RIGHT 1236:- 1237:A 1262:- 1263:RIGHT 1306:- 1307:RIGHT 1308:- 1309:RIGHT 1310:- 1311:RIGHT 1312:- 1313:A 1338:- 1339:LEFT+UP 1370:- 1371:LEFT+UP 1372:- 1373:LEFT 1374:- 1375:LEFT 1376:- 1492:A 1493:- 1530:A 1531:- 1532:RIGHT+DOWN 1533:DOWN 1569:- 1570:DOWN 1571:- 1572:DOWN 1573:- 1574:DOWN 1575:- 1576:A 1636:- 1668:B 1669:- 1671:LEFT+UP 1686:LEFT 1710:- 1711:LEFT 1712:- 1713:LEFT 1714:- 1715:LEFT 1716:- 1717:A 1747:- 1872:A 1873:- 1890:A 1891:- 1920:A 1921:- 1922:UP+B 1923:B 1924:UP+B 1925:- 1926:LEFT+DOWN 1953:LEFT 1954:- 1955:LEFT 1956:- 1957:LEFT 1958:- 1959:LEFT 1960:- 1961:A 1975:- 1976:RIGHT+DOWN 1997:RIGHT 2004:- 2005:RIGHT 2006:- 2007:RIGHT 2008:- 2009:RIGHT 2010:- 2011:A 2025:- 2026:RIGHT+DOWN 2047:RIGHT 2055:- 2056:RIGHT 2057:- 2058:RIGHT 2059:- 2060:RIGHT 2061:- 2062:A 2076:- 2138:B 2139:- 2141:DOWN+B 2142:B 2143:DOWN+B 2144:- 2145:LEFT+UP 2184:LEFT 2200:- 2201:LEFT 2202:- 2203:LEFT 2204:- 2205:LEFT 2206:- 2207:A 2210:- 2392:A 2393:- 2430:A 2431:DOWN+B 2432:- 2433:LEFT+DOWN 2458:LEFT 2465:- 2466:LEFT 2467:- 2468:LEFT 2469:- 2470:LEFT 2471:- 2472:A 2484:- 2485:RIGHT 2539:- 2540:RIGHT 2541:- 2542:RIGHT 2543:- 2544:RIGHT 2545:- 2546:A 2558:- 2559:LEFT+UP 2582:UP 2585:- 2586:UP 2587:- 2588:UP 2589:- 2590:UP 2591:- 2793:UP+B 2794:B 2795:UP+B 2796:- 2797:LEFT+DOWN 2841:LEFT 2855:- 2856:LEFT 2857:- 2858:LEFT 2859:- 2860:LEFT 2861:- 2862:A 2882:- 2883:RIGHT 2931:- 2932:RIGHT 2933:- 2934:RIGHT 2935:- 2936:RIGHT 2937:- 2938:A 2958:- 2959:RIGHT 3004:- 3005:RIGHT 3006:- 3007:RIGHT 3008:- 3009:RIGHT 3010:- 3011:A 3031:- 3153:LEFT+DOWN 3163:LEFT 3227:- 3228:LEFT 3229:- 3230:LEFT 3231:- 3232:LEFT 3233:- 3234:A 3246:- 3247:RIGHT 3277:- 3278:RIGHT 3279:- 3280:RIGHT 3281:- 3282:RIGHT 3283:- 3284:A 3296:- 3297:RIGHT 3343:- 3344:RIGHT 3345:- 3346:RIGHT 3347:- 3348:RIGHT 3349:- 3350:A 3362:- 3363:LEFT+UP 3401:- 3462:A 3463:- 3480:A 3481:- 3510:A 3511:B 3512:- 3513:B 3514:- 3516:DOWN+B 3517:- 3518:LEFT+DOWN 3544:LEFT 3556:- 3557:LEFT 3558:- 3559:LEFT 3560:- 3561:LEFT 3562:- 3563:A 3587:- 3588:RIGHT+UP 3603:RIGHT 3650:- 3651:RIGHT 3652:- 3653:RIGHT 3654:- 3655:RIGHT 3656:- 3657:A 3681:- 3682:LEFT+DOWN 3709:LEFT 3716:- 3717:LEFT 3718:- 3719:LEFT 3720:- 3721:LEFT 3722:- 3723:A 3747:- 3748:RIGHT+UP 3765:RIGHT 3798:- 3799:RIGHT 3800:- 3801:RIGHT 3802:- 3803:RIGHT 3804:- 3805:A 3825:- 3826:B 3827:- 3828:B 3829:- 3830:B 3831:- 3832:B 3833:- 3834:B 3835:- 3837:UP+B 3838:- 3839:LEFT+UP 3858:LEFT 3917:- 3918:LEFT 3919:- 3920:LEFT 3921:- 3922:LEFT 3923:- 3924:A 3984:- 3985:RIGHT+UP 4000:RIGHT 4047:- 4048:RIGHT 4049:- 4050:RIGHT 4051:- 4052:RIGHT 4053:- 4054:A 4114:- 4115:LEFT+DOWN 4142:LEFT 4149:- 4150:LEFT 4151:- 4152:LEFT 4153:- 4154:LEFT 4155:- 4156:A 4206:- 4207:RIGHT+UP 4224:RIGHT 4257:- 4258:RIGHT 4259:- 4260:RIGHT 4261:- 4262:RIGHT 4263:- 4264:A 4281:- 4342:A 4343:- 4404:A 4405:-
```

### Challenge 1 alone (fresh save): cleared at about tick 270

```input
0:- 30:DOWN 32:- 40:A 42:- 80:A 82:-
90:LEFT 104:- 110:A 230:-
```

### Challenge 2 (unlock save): the plant reaches the moon, cleared at about tick 300

```input
0:- 30:DOWN 31:LEFT 32:- 33:LEFT 34:- 35:LEFT 36:- 37:LEFT 38:- 39:LEFT 40:- 41:LEFT 42:A 43:- 60:A 61:- 90:A 91:B 92:- 94:DOWN 95:- 96:A 146:- 147:B 148:- 150:A 300:- 362:A 363:-
```

### Challenge 3 (unlock save): plug the crack with sand, fill the pond; cleared at about tick 440

```input
0:- 30:DOWN 31:LEFT 32:- 33:LEFT 34:- 35:LEFT 36:- 37:LEFT 38:- 39:LEFT 40:A 41:- 60:A 61:- 90:A 91:- 92:LEFT+DOWN 124:DOWN 125:- 126:DOWN 127:- 128:DOWN 129:- 130:DOWN 131:- 132:UP+B 133:- 134:A 224:- 286:B 287:- 289:RIGHT+UP 317:RIGHT 318:- 319:RIGHT 320:- 321:RIGHT 322:- 323:RIGHT 324:- 325:A 441:- 502:A 503:-
```

### Challenge 4 (unlock save): melt three holes in the tank floor; 3 blooms, cleared at about tick 350

```input
0:- 30:DOWN 31:LEFT 32:- 33:LEFT 34:- 35:LEFT 36:- 37:LEFT 38:A 39:- 60:A 61:- 90:A 91:- 92:LEFT+DOWN 112:LEFT 134:- 135:LEFT 136:- 137:LEFT 138:- 139:LEFT 140:- 141:A 166:- 167:RIGHT 209:- 210:RIGHT 211:- 212:RIGHT 213:- 214:RIGHT 215:- 216:A 241:- 242:RIGHT 285:- 286:RIGHT 287:- 288:RIGHT 289:- 290:RIGHT 291:- 292:A 317:- 318:LEFT+UP 349:- 350:LEFT+UP 351:- 412:A 413:-
```

### Challenge 4, the fail state (unlock save): fire on every seed

The embers land on all five seeds; once the flames are out the game is in state 4
with "THE SEEDS BURNED / Melt the wax, not seeds." (tick 461). Shot at 520.

```input
0:- 30:DOWN 31:LEFT 32:- 33:LEFT 34:- 35:LEFT 36:- 37:LEFT 38:A 39:- 60:A 61:- 90:A 91:UP+B 92:- 93:LEFT+DOWN 135:- 136:LEFT+DOWN 137:- 138:LEFT+DOWN 139:- 140:LEFT 141:- 142:A 162:- 163:RIGHT 189:- 190:RIGHT 191:- 192:RIGHT 193:- 194:RIGHT 195:- 196:A 216:- 217:RIGHT 244:- 245:RIGHT 246:- 247:RIGHT 248:- 249:RIGHT 250:- 251:A 271:- 272:RIGHT 298:- 299:RIGHT 300:- 301:RIGHT 302:- 303:RIGHT 304:- 305:A 325:- 326:RIGHT 353:- 354:RIGHT 355:- 356:RIGHT 357:- 358:RIGHT 359:- 360:A 380:- 381:LEFT+UP 415:UP 434:- 435:UP 436:- 437:UP 438:- 439:UP 440:-
```

### Challenge 5, win (unlock save): soak the vine, burn the weeds; cleared at about tick 370

```input
0:- 30:DOWN 31:LEFT 32:- 33:LEFT 34:- 35:LEFT 36:A 37:- 60:A 61:- 90:A 91:- 92:RIGHT+DOWN 93:DOWN 129:- 130:DOWN 131:- 132:DOWN 133:- 134:DOWN 135:- 136:A 196:- 228:B 229:- 231:LEFT+UP 246:LEFT 270:- 271:LEFT 272:- 273:LEFT 274:- 275:LEFT 276:- 277:A 307:- 432:A 433:-
```

### Challenge 5, the fail state (unlock save): fire with no water

The fire runs along the dry vine and the flower burns: state 4, "THE FLOWER BURNED",
at tick 321. Shot at 400.

```input
0:- 30:DOWN 31:LEFT 32:- 33:LEFT 34:- 35:LEFT 36:A 37:- 60:A 61:- 90:A 91:B 92:- 94:LEFT+DOWN 130:LEFT 132:- 133:LEFT 134:- 135:LEFT 136:- 137:LEFT 138:- 139:UP+B 140:- 141:A 181:- 182:RIGHT+UP 222:RIGHT 232:- 233:RIGHT 234:- 235:RIGHT 236:- 237:RIGHT 238:-
```

### Challenge 6 (unlock save): fill the three pits with sand, then dig the tank open; cleared at about tick 510

Shots: 300 (the pits filled), 420 (the water running down), 520 (the pool full).

```input
0:- 30:DOWN 31:LEFT 32:- 33:LEFT 34:A 35:- 60:A 61:- 90:A 91:- 92:UP+B 93:B 94:UP+B 95:- 96:LEFT+DOWN 123:LEFT 124:- 125:LEFT 126:- 127:LEFT 128:- 129:LEFT 130:- 131:A 145:- 146:RIGHT+DOWN 167:RIGHT 174:- 175:RIGHT 176:- 177:RIGHT 178:- 179:RIGHT 180:- 181:A 195:- 196:RIGHT+DOWN 217:RIGHT 225:- 226:RIGHT 227:- 228:RIGHT 229:- 230:RIGHT 231:- 232:A 246:- 308:B 309:- 311:DOWN+B 312:B 313:DOWN+B 314:- 315:LEFT+UP 354:LEFT 370:- 371:LEFT 372:- 373:LEFT 374:- 375:LEFT 376:- 377:A 380:- 572:A 573:-
```

### Challenge 6, the fail state (unlock save): dig the tank open with the pits still empty

The pits swallow the water; state 4, "THE WATER RAN OUT / Fill the pits with sand.",
at tick 291. Shot at 360.

```input
0:- 30:DOWN 31:LEFT 32:- 33:LEFT 34:A 35:- 60:A 61:- 90:A 91:B 92:- 95:LEFT+DOWN 111:LEFT 131:- 132:LEFT 133:- 134:LEFT 135:- 136:LEFT 137:- 138:A 141:-
```

### Challenge 7 (unlock save): melt both cups from their edges, then burn the weeds; cleared at about tick 730

Shots: 160 (a cup draining into its trench), 560 (the fire), 740 (cleared).

```input
0:- 30:DOWN 31:LEFT 32:A 33:- 60:A 61:- 90:A 91:DOWN+B 92:- 93:LEFT+DOWN 118:LEFT 125:- 126:LEFT 127:- 128:LEFT 129:- 130:LEFT 131:- 132:A 144:- 145:RIGHT 199:- 200:RIGHT 201:- 202:RIGHT 203:- 204:RIGHT 205:- 206:A 218:- 219:LEFT+UP 242:UP 245:- 246:UP 247:- 248:UP 249:- 250:UP 251:- 453:UP+B 454:B 455:UP+B 456:- 457:LEFT+DOWN 501:LEFT 515:- 516:LEFT 517:- 518:LEFT 519:- 520:LEFT 521:- 522:A 542:- 543:RIGHT 591:- 592:RIGHT 593:- 594:RIGHT 595:- 596:RIGHT 597:- 598:A 618:- 619:RIGHT 664:- 665:RIGHT 666:- 667:RIGHT 668:- 669:RIGHT 670:- 671:A 691:- 792:A 793:-
```

### Challenge 7, the fail state (unlock save): set the weeds alight before melting the cups

The fire runs along the dry vine into the left trench: state 4, "A FLOWER BURNED /
Melt its cup first.", at tick 211. Shot at 280.

```input
0:- 30:DOWN 31:LEFT 32:A 33:- 60:A 61:- 90:A 91:UP+B 92:- 93:LEFT+DOWN 133:LEFT 139:- 140:LEFT 141:- 142:LEFT 143:- 144:LEFT 145:- 146:A 166:- 167:RIGHT+UP 211:-
```

### Challenge 8 and the end (unlock save): 10 blooms, then the end card

Cleared at about tick 830; the end card shows from tick 893. It reads "START AT
CHALLENGE 1 FOR A BEST TIME", because this run started at challenge 8. It returns to
the title at about 963. Shots: 900 (card), 1150 (the finished garden with the card
gone, if you leave out the last `A`).

```input
0:- 30:DOWN 31:A 32:- 60:A 61:B 62:- 63:B 64:- 67:LEFT+DOWN 93:LEFT 105:- 106:LEFT 107:- 108:LEFT 109:- 110:LEFT 111:- 112:A 136:- 137:RIGHT+UP 152:RIGHT 199:- 200:RIGHT 201:- 202:RIGHT 203:- 204:RIGHT 205:- 206:A 230:- 231:LEFT+DOWN 258:LEFT 265:- 266:LEFT 267:- 268:LEFT 269:- 270:LEFT 271:- 272:A 296:- 297:RIGHT+UP 314:RIGHT 347:- 348:RIGHT 349:- 350:RIGHT 351:- 352:RIGHT 353:- 354:A 374:- 375:B 376:- 377:B 378:- 379:B 380:- 381:B 382:- 383:B 384:- 386:UP+B 387:- 388:LEFT+UP 407:LEFT 466:- 467:LEFT 468:- 469:LEFT 470:- 471:LEFT 472:- 473:A 533:- 534:RIGHT+UP 549:RIGHT 596:- 597:RIGHT 598:- 599:RIGHT 600:- 601:RIGHT 602:- 603:A 663:- 664:LEFT+DOWN 691:LEFT 698:- 699:LEFT 700:- 701:LEFT 702:- 703:LEFT 704:- 705:A 755:- 756:RIGHT+UP 773:RIGHT 806:- 807:RIGHT 808:- 809:RIGHT 810:- 811:RIGHT 812:- 813:A 831:- 892:A 893:- 954:A 955:-
```

## Known weak spots

- Challenges 1–3 are short (well under 30 s each once you know the trick). The run is
  about learning the elements; the difficulty comes in challenges 5–7.
- Plant height and branching are random per seed, so the same pour gives different
  bushes on different runs.
- A plant stem is a wall to water, so a bush in a stream dams it, and water caught on
  leaves hangs in little steps until something disturbs it.
- After a fire, burnt fragments of stems (ash) can be left hanging until something
  disturbs them; ash only falls when its chunk is awake.
- At the edges of the garden the cursor ring is partly off screen (the centre dot is
  always on screen).
- The worst case (the whole garden full of moving water and sand, and the sky full of
  embers) peaks at 63% of the frame. That is safe, but much higher than ordinary play.

## Changes after playtest

The playtest (`notes/playtest/bit-garden.md`, verdict needs-work) listed six bugs and
eight other points. Each bug was reproduced with the playtester's script before and
after the fix.

Fixed:

- **U1 water piles up** (the playtester's first priority). Water now keeps a flow
  direction per cell and slides up to four cells a frame along a surface. The
  `water-dome` stream that stood 40 px high now spreads into a flat pool while it is
  still pouring (strips before and after compared at 200–1600).
- **B1 challenge 4 soft-lock.** With the flames out, nothing growing, and no seed (or no
  water) left, the challenge fails with "THE SEEDS BURNED / Melt the wax, not seeds."
  (or "THE WATER IS GONE") and A retries. The playtester's `bug-c4-softlock` script
  used to run on in state 1 to tick 9000; now it reaches the fail card (tick 3270).
- **B2 B+UP/DOWN at the brush limit switched the tool.** The press now counts as a brush
  press (a dull click); the playtester's script ends on SAND with brush 3.
- **B3 blooms saved only every 4th bloom.** Saved on every bloom: the playtester's
  script now shows 72 on the title both before and after a power cycle.
- **B4 fail-card hint wider than its panel.** The panel is 172 px wide and the hint is
  cream instead of grey; each fail has its own title and hint.
- **B5 HUD title showing past the pause panel.** The name plate is not drawn while paused.
- **B6 plants grow over the HUD icons.** The name and goal counter now sit on one row
  on a plate, and plants stop growing under the plate.
- **U2 two clocks.** The HUD shows this challenge's time, the same number as the
  CLEARED banner; the run time is only on the end card ("ALL EIGHT IN").
- **U3 the idle title overgrows its menu.** The attract garden replants itself every
  45 s with a fade (the selected challenge is kept).
- **U4 the cursor gets lost.** The ring has a dark edge inside and out.
- **U5 water does not rise past the cursor.** Pouring water under the surface adds it
  on top of the pool, with a splash.
- **U6 fire falls.** Poured fire hangs where you put it for a moment (about 0.2 s on
  average) and burns its neighbours before it drops, so a flame under the tank floor
  melts it.
- **U7 challenges are short and flat.** Two new set pieces before FULL BLOOM, both with
  a way to fail and a hint: DOWNHILL (plan the order: fill the pits, then open the tank)
  and TWO LANTERNS (melt the cups without dropping embers on the flowers, then burn).
- **U8 silent evaporation.** The free garden's pond is now a real wax-lined basin, so it
  no longer drains away (it used to spill over a sloping wax strip onto soil). Where the
  soil drinks water, a small dark drop sinks into it.
- **Sound:** the song has a B section (Dm Bb | F C | Gm Am | Bb C) and loops after 17 s
  instead of 8.5 s.

Also: the scan skips settled water four cells at a time and settled sand without a call,
fire pours at half its old rate, and the challenge goal checks no longer scan the whole
grid (one of them cost 50% of a frame every 10 frames).

Left as they were:

- The cursor ring is still partly off screen in the corners (U4, second half). It shows
  the brush's real reach; the centre dot and the dark edge keep it findable.
- Challenges 1–3 are still quick tutorials. The new challenges 6 and 7 carry the
  difficulty instead of making the first ones harder.
- One song, not two: the longer loop was the cheaper fix.
