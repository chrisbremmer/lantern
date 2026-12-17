# Bit Garden — notes

## The design in a paragraph

A falling-particle garden under a night sky. You move a cursor and pour one of six
things: **sand** (piles, slides), **water** (flows, levels out, sinks under nothing),
**seeds** (fall and rest; a seed that touches water sprouts), **wax** (a solid you can
build with), **fire** (an ember that falls, then burns what it touches) and the
**spade** (digs anything out). They interact: seeds drink water near the root and the
tip and grow into plants that branch and bloom; fire burns dry plants and seeds,
melts wax into a runny liquid that hardens again, and is put out by water (steam). A
plant standing in or next to water will not catch. You can play in two ways. The
**free garden** is a sandbox, where the soil slowly drinks standing water so the
garden never floods for good. **Challenges** are six short set pieces, each with
some tools and a goal, timed as one run. The garden is 96×58 cells of 2×2 px. Each cell
byte *is* its colour pair, so the whole garden draws with two `memcpy` calls per pixel
row.

## Controls

- D-pad: move the cursor. A tap moves one cell; holding accelerates after 9 frames.
- A (hold): pour the current tool.
- B (tap, released without a direction): next tool. B+LEFT/RIGHT: previous/next tool.
  B+UP/DOWN: brush size (1, 3, 5, 9 cells; shown as the four bars in the HUD).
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
  and fireflies run behind it)
 ├─ FREE GARDEN → play (no goal; the HUD counts blooms) ⇄ pause
 └─ CHALLENGE n → intro card (name and goal) → A → play
        → goal met → CLEARED (the banner slides in, then away, so you can look at
          what you made; the HUD says "A: NEXT")
        → A → next challenge's intro …
        → challenge 5 only: the white flower burns → "THE FLOWER BURNED" → A → retry
        → after challenge 6 → the end card ("THE GARDEN IS IN FULL BLOOM", the run
          time, NEW BEST) drops in, then rises away after 4 s; the HUD says
          "FULL BLOOM  A: TITLE"
```

A best time is kept only for a run that started at challenge 1.

## The first thirty seconds

- The free garden opens on gentle hills with a little pond held behind a wax lip.
  The cursor starts mid-sky with SAND selected.
- After about 0.7 s a yellow **A** glyph bobs beside the cursor until the first pour.
  After that, a blue **B** glyph bobs under the tool bar until the first tool switch.
  The B glyph never shows in a challenge that allows only one tool.
- Each element has its own pouring sound and HUD colour. Switching tools pops the
  icon and shows the name.
- Water on a seed gives a sprout within about a second, and a bloom a few seconds
  later, with a chime and a petal burst.

## Challenges

| # | name | tools | goal | what it teaches |
|---|------|-------|------|-----------------|
| 1 | FIRST SPROUT | water, seeds | a plant 12 cells tall | water makes seeds grow |
| 2 | TOUCH THE MOON | water, seeds | a plant reaches the moon (top_y ≤ 9, x 44–60) | plants grow on what you build (a wax tray hangs high) |
| 3 | MEND THE POND | sand, water, wax | the pond fills to the golden line (16 rows, with 20 or more cells of water on the line row) | plug the crack in the basin first |
| 4 | RAIN FROM WAX | fire | 3 blooms | fire melts wax; the tank floor melts and rains onto dry seeds |
| 5 | FIREBREAK | water, fire | burn ⅞ of the weeds, no fire left, and the white flower keeps ⅔ of its cells (otherwise you fail) | wet plants do not burn: soak the vine that leads to the flower |
| 6 | FULL BLOOM | everything | 10 blooms | free play with a target, on floating shelves |

## How the simulation works

- `grid` (the first global, at 0x8000) has 96×59 bytes; row 0 is a hidden spawn row.
  `kindt[b]` maps a cell byte to its kind: 0 empty, 1 wall, 2 wax, 3 plant, 4 sand/ash,
  5 seed, 6 water, 7 molten wax, 8 fire. `fnext[b]` is the fire-ageing chain. Variant
  bytes give each material its texture.
- The garden is split into 48 chunks of 16×8 cells. Only chunks flagged in `awake[]`
  are simulated. Anything that moves sets `nxt[]` for its own chunk, and for the
  neighbouring chunk when it is on an edge. The scan runs bottom-up and alternates
  direction each frame (`sweep`). It skips four empty cells at a time with `peek32`,
  and skips settled water inline.
- Plants are grower entities (`grows[28]`): root, tip, energy, thirst, maximum height
  and branches. A grower drinks one water cell within 2 cells of its root or tip for
  +3 energy. Every 9 frames it spends energy to grow one cell, and it blooms at its
  maximum height, when blocked, or when long thirsty. Stems that are no longer growing
  are ordinary plant cells.
- Fire cells test all 8 neighbours every 4th frame, staggered per cell. Dry plant and
  seed cells always catch; wax melts with chance 1/3; water quenches the fire and gives
  off steam.
- CPU, measured with `lantern run`:
  - free-garden play: about 13% of the frame on average;
  - the 3,600-tick demo: 12.6% on average;
  - a deliberate flood stress test (filling the whole garden with water, sand and
    fire): 25.7% on average and 56% at peak, with no dropped frames;
  - tick 0 is 48%: building the title (capturing the lettering from the font).

## Important globals

| Global | Meaning |
|--------|---------|
| `grid` | the garden, 96 × 59 bytes, at 0x8000; each byte is a 2-pixel colour pair |
| `awake`, `nxt` | per-chunk "simulate this frame" / "simulate next frame" flags |
| `state`, `state_t` | 0 title, 1 play, 2 intro, 3 cleared, 4 failed, 5 the end; frames in state |
| `mode` | 0 free garden, 1 challenges |
| `paused`, `pmenu`, `steps` | pause menu open, its selection, steps taken |
| `cur_x`, `cur_y` | cursor in cells (fix) |
| `tool`, `brush`, `tools_mask` | 0 sand … 5 spade; brush index; tools allowed here |
| `chal`, `chal_first` | current challenge (0–5); where this run started |
| `run_time`, `chal_time` | frames in this run, and in this challenge |
| `unlocked`, `best_time`, `total_blooms` | saved progress: save slots 0, 1 and 2 |
| `tallest`, `top_x`, `top_y`, `blooms` | plant measures that the goals use |
| `prog`, `prog_max` | the goal meter in the HUD |
| `fire_n` | burning cells seen this frame |
| `flower_cells`, `weed_cells` | challenge 5 bookkeeping |
| `fade_next` | the state to enter when the current fade-out ends (−1 when none) |

## Input scripts

Every script runs from power-on, and the game is deterministic: the seed is taken
when A is pressed on the title. Save a block to a file, then run:

```
lantern run games/bit-garden.lantern --input FILE --ticks N --shot …
```

The challenges are locked until earlier ones are cleared. The scripts for challenges
2–6 assume a save where all six are unlocked. Make one before *each* run, because
`--save` writes back:

```bash
node -e "const b=Buffer.alloc(64);b.writeInt32LE(5,0);require('fs').writeFileSync('out/bg-unlock.sav',b)"
# then add --save out/bg-unlock.sav
```

### Title

```input
# title screen: lettering, the attract garden, menu, stats strip. Shot at 270.
0:-
```

### Free garden, mid-game

The cart's own demo (`--demo`) is a free garden. It builds a sand mound, a pond,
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

### The whole run, fresh save: all six challenges, the end, a new best

Run with an *empty* save (`--save` with a file that does not exist yet, or no
`--save`). It clears challenges 1–6 (cleared screens at about ticks 250, 550, 1100,
1550, 1900 and 2800). The end card is up from about tick 2850, showing "ALL SIX IN
0:35" and "NEW BEST TIME!". It returns to the title at about 2910, where the title
shows 6/6 CLEARED and the best time. Shots: 1850 (challenge 5 burning), 2880 (the
end), 2955 (the title afterwards). Run 3,000 ticks.

```input
0:- 30:DOWN 31:A 32:- 60:A 61:LEFT+DOWN 75:- 76:DOWN 77:- 78:DOWN 79:- 80:DOWN 81:- 82:A 202:- 292:A 293:- 330:A 331:B 332:- 334:DOWN 335:- 336:A 386:- 387:B 388:- 390:A 540:- 602:A 603:- 630:A 631:- 660:A 661:- 662:LEFT+DOWN 694:DOWN 695:- 696:DOWN 697:- 698:DOWN 699:- 700:DOWN 701:- 702:UP+B 703:- 704:A 794:- 856:B 857:- 859:RIGHT+UP 887:RIGHT 888:- 889:RIGHT 890:- 891:RIGHT 892:- 893:RIGHT 894:- 895:A 1081:- 1142:A 1143:- 1170:A 1171:- 1200:A 1201:DOWN+B 1202:- 1203:LEFT+DOWN 1223:LEFT 1245:- 1246:LEFT 1247:- 1248:LEFT 1249:- 1250:LEFT 1251:- 1252:A 1277:- 1278:RIGHT 1320:- 1321:RIGHT 1322:- 1323:RIGHT 1324:- 1325:RIGHT 1326:- 1327:A 1352:- 1353:RIGHT 1396:- 1397:RIGHT 1398:- 1399:RIGHT 1400:- 1401:RIGHT 1402:- 1403:A 1428:- 1429:LEFT+UP 1460:- 1461:LEFT+UP 1462:- 1463:LEFT 1464:- 1465:LEFT 1466:- 1572:A 1573:- 1590:A 1591:- 1620:A 1621:- 1622:RIGHT+DOWN 1623:DOWN 1659:- 1660:DOWN 1661:- 1662:DOWN 1663:- 1664:DOWN 1665:- 1666:A 1726:- 1758:B 1759:- 1761:LEFT+UP 1776:LEFT 1800:- 1801:LEFT 1802:- 1803:LEFT 1804:- 1805:LEFT 1806:- 1807:A 1837:- 1952:A 1953:- 1980:A 1981:- 2010:A 2011:B 2012:- 2013:B 2014:- 2017:LEFT+DOWN 2043:LEFT 2055:- 2056:LEFT 2057:- 2058:LEFT 2059:- 2060:LEFT 2061:- 2062:A 2086:- 2087:RIGHT+UP 2102:RIGHT 2149:- 2150:RIGHT 2151:- 2152:RIGHT 2153:- 2154:RIGHT 2155:- 2156:A 2180:- 2181:LEFT+DOWN 2208:LEFT 2215:- 2216:LEFT 2217:- 2218:LEFT 2219:- 2220:LEFT 2221:- 2222:A 2246:- 2247:RIGHT+UP 2264:RIGHT 2297:- 2298:RIGHT 2299:- 2300:RIGHT 2301:- 2302:RIGHT 2303:- 2304:A 2324:- 2325:B 2326:- 2327:B 2328:- 2329:B 2330:- 2331:B 2332:- 2333:B 2334:- 2336:UP+B 2337:- 2338:LEFT+UP 2357:LEFT 2416:- 2417:LEFT 2418:- 2419:LEFT 2420:- 2421:LEFT 2422:- 2423:A 2483:- 2484:RIGHT+UP 2499:RIGHT 2546:- 2547:RIGHT 2548:- 2549:RIGHT 2550:- 2551:RIGHT 2552:- 2553:A 2613:- 2614:LEFT+DOWN 2641:LEFT 2648:- 2649:LEFT 2650:- 2651:LEFT 2652:- 2653:LEFT 2654:- 2655:A 2705:- 2706:RIGHT+UP 2723:RIGHT 2756:- 2757:RIGHT 2758:- 2759:RIGHT 2760:- 2761:RIGHT 2762:- 2763:A 2781:- 2842:A 2843:- 2904:A 2905:-
```

### Challenge 1 alone (fresh save): cleared at about tick 270

```input
0:- 30:DOWN 32:- 40:A 42:- 80:A 82:-
90:LEFT 104:- 110:A 230:-
```

### Challenge 2 (unlock save): the plant reaches the moon, cleared at about tick 300

```input
0:- 30:DOWN 32:- 34:LEFT 35:- 37:LEFT 38:- 40:LEFT 41:- 42:LEFT 43:- 46:A 48:- 84:A 86:-
90:B 92:-
110:A 160:-
170:B 172:-
180:A 330:-
```

### Challenge 3 (unlock save): plug the crack with sand, fill the pond

```input
0:- 30:DOWN 31:LEFT 32:- 33:LEFT 34:- 35:LEFT 36:A 37:- 60:A 61:- 90:A 91:LEFT+DOWN 123:DOWN 124:- 125:DOWN 126:- 127:DOWN 128:- 129:DOWN 130:- 131:UP+B 132:- 133:A 223:- 285:B 286:- 288:RIGHT+UP 316:RIGHT 317:- 318:RIGHT 319:- 320:RIGHT 321:- 322:RIGHT 323:- 324:A 501:-
```

### Challenge 4 (unlock save): burn three holes in the tank floor; 3 blooms, cleared at about tick 410

```input
0:- 30:DOWN 31:LEFT 32:- 33:LEFT 34:A 35:- 60:A 61:- 90:A 91:- 92:LEFT+DOWN 112:LEFT 134:- 135:LEFT 136:- 137:LEFT 138:- 139:LEFT 140:- 141:A 166:- 167:RIGHT 209:- 210:RIGHT 211:- 212:RIGHT 213:- 214:RIGHT 215:- 216:A 241:- 242:RIGHT 285:- 286:RIGHT 287:- 288:RIGHT 289:- 290:RIGHT 291:- 292:A 317:- 318:LEFT+UP 349:- 350:LEFT+UP 351:- 352:LEFT 353:- 354:LEFT 355:-
```

### Challenge 5, win (unlock save): soak the vine, burn the weeds

The challenge is cleared, and by tick 2400 the game is in challenge 6.

```input
0:- 30:DOWN 31:LEFT 32:A 33:- 60:A 61:- 90:A 91:- 92:RIGHT+DOWN 93:DOWN 129:- 130:DOWN 131:- 132:DOWN 133:- 134:DOWN 135:- 136:UP+B 137:- 138:A 198:- 230:B 231:- 233:LEFT+UP 248:LEFT 272:- 273:LEFT 274:- 275:LEFT 276:- 277:LEFT 278:- 279:A 309:- 511:LEFT+DOWN 521:LEFT 530:- 531:LEFT 532:- 533:LEFT 534:- 535:LEFT 536:- 537:A 567:- 568:RIGHT 600:- 601:RIGHT 602:- 603:RIGHT 604:- 605:RIGHT 606:- 607:A 637:- 759:RIGHT+UP 797:- 798:RIGHT+UP 799:- 800:RIGHT+UP 801:- 802:RIGHT+UP 803:-
```

### Challenge 5, the fail state (unlock save): fire with no water

The fire runs along the dry vine and the flower burns. The game is in state 4 ("THE
FLOWER BURNED") well before tick 2400.

```input
0:- 30:DOWN 31:LEFT 32:A 33:- 60:A 61:- 90:A 91:B 92:- 94:LEFT+DOWN 130:LEFT 132:- 133:LEFT 134:- 135:LEFT 136:- 137:LEFT 138:- 139:UP+B 140:- 141:A 181:- 182:RIGHT+UP 222:RIGHT 232:- 233:RIGHT 234:- 235:RIGHT 236:- 237:RIGHT 238:-
```

### Challenge 6 and the end (unlock save): 10 blooms, then the end card

The end card shows from about tick 1350. It reads "START AT CHALLENGE 1 FOR A BEST
TIME", because this run started at challenge 6. Shots: 1450 (card), 1690 (the finished
garden with the card gone).

```input
0:- 30:DOWN 31:A 32:- 60:A 61:B 62:- 63:B 64:- 66:LEFT+DOWN 92:LEFT 104:- 105:LEFT 106:- 107:LEFT 108:- 109:LEFT 110:- 111:A 135:- 136:RIGHT+UP 151:RIGHT 198:- 199:RIGHT 200:- 201:RIGHT 202:- 203:RIGHT 204:- 205:A 229:- 230:LEFT+DOWN 257:LEFT 264:- 265:LEFT 266:- 267:LEFT 268:- 269:LEFT 270:- 271:A 295:- 296:RIGHT+UP 313:RIGHT 346:- 347:RIGHT 348:- 349:RIGHT 350:- 351:RIGHT 352:- 353:A 373:- 374:B 375:- 376:B 377:- 378:B 379:- 380:B 381:- 382:B 383:- 385:UP+B 386:- 387:LEFT+UP 406:LEFT 465:- 466:LEFT 467:- 468:LEFT 469:- 470:LEFT 471:- 472:A 532:- 533:RIGHT+UP 548:RIGHT 595:- 596:RIGHT 597:- 598:RIGHT 599:- 600:RIGHT 601:- 602:A 662:- 663:LEFT+DOWN 690:LEFT 697:- 698:LEFT 699:- 700:LEFT 701:- 702:LEFT 703:- 704:A 754:- 755:RIGHT+UP 772:RIGHT 805:- 806:RIGHT 807:- 808:RIGHT 809:- 810:RIGHT 811:-
1300:A 1302:-
```

## Known weak spots

- Challenges 1–3 are short (well under 30 s each once you know the trick). The run is
  about learning the elements; the difficulty comes in challenges 5 and 6.
- Plant height and branching are random per seed, so the same pour gives different
  bushes on different runs.
- After a fire, burnt fragments of stems (ash) can be left hanging until something
  disturbs them; ash only falls when its chunk is awake.
- The worst case (the whole garden full of moving water and fire) peaks at 56% of the
  frame. That is safe, but much higher than ordinary play.
