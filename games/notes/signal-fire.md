# Signal Fire — notes

## The design

Shadows climb a winding mountain path at night towards a village of three houses. You
light watch-fires on the stone plots beside the path; each fire burns the shadows that come
near it, and every shadow stopped drops kindling, which buys more fires and raises the ones
you have. Three fires, each with three levels: the **torch** (cheap, quick, weak sparks that
home in on the leading shadow), the **brazier** (a flare that burns every shadow near it at
once) and the **beacon** (a slow, long-range beam that strikes the toughest shadow in reach).
Four shadows: the wisp (small, fast), the shade (the common walker), the husk (slow,
horned, tough) and the gloom (a boss: one on wave 10, two on 15, three on 20). A shadow that reaches the gate puts out one of the village's
ten hearths (a gloom puts out two); lose them all and the village goes dark. Hold all
twenty waves and dawn breaks. Score is kindling value of shadows stopped x 10, plus 25 x
wave per wave held, plus 100 per hearth still lit at dawn.

The path is read from the tile map at power-on (`scan_map`): path tiles 8-13 are walked from
the one on the top row to the village gate, and the cell centres become a list of points
8 px apart. A shadow is one number, the distance it has walked (`d`); its position is the
point `d >> 3` plus the remainder along the next step. Plots are the map's tile 7.

Feel: firelight pools on the ground around each fire (the map is redrawn with remapped
colours, clipped to an octagon per fire, in two steps of brightness), embers rising from the
fires, smoke and ice-sparks when a shadow breaks, "+N" kindling numbers, a flare ring for the
brazier and a beam for the beacon, a hit flash that lights the shadow's body, red flash +
shake + a 5-frame freeze when a hearth goes out, a white flash + shake + freeze when a gloom
falls, the ground tinting to dawn on the win, fades between screens.

## Controls

| Button | Does |
|--------|------|
| d-pad | jump the cursor to the nearest plot in that direction (it only ever stops on plots) |
| A | open the fire menu on the plot; in the menu, build / raise |
| d-pad in the menu | empty plot: LEFT torch, UP brazier, RIGHT beacon, DOWN close. Built fire: UP raise a level, DOWN put it out (half the kindling back) |
| B | in the menu: close it. Otherwise: fast-forward on/off (x3) |
| START | pause |

The menu opens on the last fire you built (on an empty plot) or on "raise" (on a fire), so
A, A builds the same again or raises a fire. The bottom strip shows the highlighted choice's
name, cost (red when you cannot afford it) and what it does; the range ring shows its reach.
With the menu closed it shows the next wave (icons and counts) and a bar counting down to it.
An A button bobs over the cursor until the first fire is lit.

## Numbers

| Fire | Cost (L1/L2/L3) | Range px | Reload frames | Damage |
|------|-----------------|----------|---------------|--------|
| torch | 10 / 15 / 25 | 22 / 25 / 28 | 14 / 11 / 8 | 2 / 3 / 5 per spark |
| brazier | 20 / 30 / 45 | 18 / 21 / 24 | 50 / 44 / 38 | 4 / 7 / 11 to all in range |
| beacon | 30 / 40 / 60 | 46 / 52 / 58 | 80 / 72 / 64 | 18 / 30 / 50 to the toughest |

Shadows: life 5 / 12 / 40 / 220 (wisp / shade / husk / gloom), times `(16 + 3w + w*w/5) / 16`
for wave w = 0..19; speed 0.85 / 0.5 / 0.32 / 0.22 px a frame, +1.2% a wave; kindling 1 / 2 /
6 / 40. Start with 35 kindling; each wave held pays 4 + wave. Wave 1 comes after 10 s, the
others 7 s after the last wave is cleared. The twenty waves are the `wg_kind`, `wg_count`,
`wg_gap` tables (three groups a wave).

Balance, measured with a bot that follows a fixed build plan (`out/` scratch, not
committed): three torches and nothing else fall on wave 6; torches on every plot with no
raises fall on wave 13; the first 20 steps of a good plan fall on wave 18; 28 steps fall on
wave 20; the full plan (every plot built and raised) wins with all ten hearths. A full
game is about 7.5 minutes, or 2.5 with fast-forward.

## Important globals

| Global | Meaning |
|--------|---------|
| `state` | 0 title, 1 play, 2 game over, 3 win; `state_t` frames in it; `trans_out` fade-out frames |
| `wave`, `wave_on`, `countdown` | the wave in progress or next; shadows coming; frames until the next wave |
| `gi`, `g_left`, `g_timer` | the spawner: group 0-2 of the wave, shadows left in it, frames to the next |
| `kindling`, `hearths`, `score` | money, lives (10), score |
| `best`, `best_wave` | save slot 0 (best score) and slot 1 (most waves held) |
| `sel`, `menu`, `mopt` | the plot under the cursor (index into `plot_x/plot_y`), menu open, option (0 left, 1 up, 2 right, 3 down) |
| `fast`, `paused`, `ending` | fast-forward, pause, frames left of the end-of-game moment before the result screen |
| `towers[i]` | the fire on plot i: `kind` 0 none/1 torch/2 brazier/3 beacon, `lvl` 0-2, `cd`, `spent` |
| `shadows[i]` | `alive`, `kind`, `d` (px walked), `hp`, `x`, `y` |
| `plot_x`, `plot_y`, `plot_n` | the 14 plots in map cells, in reading order |
| `path_px`, `path_py`, `path_n`, `path_len` | the walked path, pixel centres (63 points), length in px |
| `alive_n` | shadows on the path this frame |

Plot indices (cell x, y): 0 (5,2) 1 (15,2) 2 (8,3) 3 (15,5) 4 (19,5) 5 (2,6) 6 (7,6)
7 (12,6) 8 (15,9) 9 (19,9) 10 (3,10) 11 (7,10) 12 (11,10) 13 (19,12). The cursor starts on 2.

## Input scripts

All from power-on, with `node src/cli/lantern.js run games/signal-fire.lantern --keys "..."`
(or put the script in a file and use `--input`). Bot scripts only replay while the update
logic and its use of `rnd()` stay the same.

**Title**: no input. Take `--shot 40` (PRESS A shows on frames where `(state_t >> 4) & 1 == 0`).

**The first fires, the menus, pause** (a new player's first half-minute: build two torches,
then open the menu on a plot and pick the beacon you cannot afford yet — red cost, buzz; then
B closes it, B turns on fast-forward, START pauses):

```
0:- 60:A 62:- 150:A 152:- 175:A 177:- 230:DOWN 232:- 260:A 262:- 280:A 282:- 330:DOWN 332:- 360:A 362:- 380:RIGHT 382:- 400:A 402:- 440:B 442:- 470:B 472:- 600:START 602:-
```

Shots: 155 (build menu, torch chosen), 385 (beacon chosen, range ring), 405 (deny), 620 (pause).
Fast-forward from tick 470 brings wave 1 in at tick 540; the pause at 600 catches its first
shadows on the path (`700:START 702:-` to go on).

**Raise and put out a fire** (torch on plot 2, open it again: UP raise is chosen; DOWN chooses
put out):

```
0:- 60:A 62:- 150:A 152:- 175:A 177:- 200:A 202:- 215:DOWN 217:-
```

**Mid-game**: the cart's `demo:` line (`--demo`): the good plan with fast-forward on; by
tick 3,600 it is on wave 10 with the first gloom on the path. Tick 3,200 is the poster.

**Game over** (three torches, nothing more; the village goes dark on wave 6 at about tick
2,700, the result screen follows ~110 frames later):

```
0:- 40:A 42:- 58:A 59:- 60:LEFT 61:- 62:A 63:- 65:DOWN 66:- 68:A 69:- 70:LEFT 71:- 72:A 73:- 75:RIGHT 76:- 78:A 79:- 80:LEFT 81:- 82:A 83:- 85:B 86:-
```

Shots: 2,600 (hearths going out, red flash), 2,900 (THE VILLAGE WENT DARK).

**Win** (the full plan with fast-forward; dawn at about tick 9,000; run 9,300 ticks):

```
0:- 40:A 42:- 58:A 59:- 60:LEFT 61:- 62:A 63:- 65:DOWN 66:- 68:A 69:- 70:LEFT 71:- 72:A 73:- 
75:RIGHT 76:- 78:A 79:- 80:LEFT 81:- 82:A 83:- 85:B 86:- 88:LEFT 89:- 90:DOWN 91:- 424:A 425:- 
426:UP 427:- 428:A 429:- 431:RIGHT 432:- 997:A 998:- 999:RIGHT 1000:- 1001:A 1002:- 1004:LEFT 
1005:- 1006:UP 1007:- 1008:UP 1009:- 1267:A 1268:- 1269:A 1270:- 1272:DOWN 1273:- 1361:A 1362:- 
1363:A 1364:- 1366:RIGHT 1367:- 1368:RIGHT 1369:- 1715:A 1716:- 1717:RIGHT 1718:- 1719:A 1720:- 
1722:LEFT 1723:- 1750:A 1751:- 1752:A 1753:- 1755:LEFT 1756:- 1757:DOWN 1758:- 2239:A 2240:- 
2241:A 2242:- 2244:DOWN 2245:- 2246:UP 2247:- 2248:UP 2249:- 2364:A 2365:- 2366:UP 2367:- 
2368:A 2369:- 2371:LEFT 2372:- 2373:LEFT 2374:- 2375:DOWN 2376:- 2727:A 2728:- 2729:A 2730:- 
2732:RIGHT 2733:- 2811:A 2812:- 2813:LEFT 2814:- 2815:A 2816:- 2870:A 2871:- 2872:A 2873:- 
2875:RIGHT 2876:- 3221:A 3222:- 3223:RIGHT 3224:- 3225:A 3226:- 3228:LEFT 3229:- 3230:LEFT 
3231:- 3232:LEFT 3233:- 3234:LEFT 3235:- 3289:A 3290:- 3291:LEFT 3292:- 3293:A 3294:- 3296:LEFT 
3297:- 3528:A 3529:- 3530:RIGHT 3531:- 3532:A 3533:- 3535:RIGHT 3536:- 3537:UP 3538:- 3909:A 
3910:- 3911:A 3912:- 3914:DOWN 3915:- 3917:DOWN 3918:- 3920:DOWN 3921:- 3923:A 3924:- 3925:A 
3926:- 3928:RIGHT 3929:- 3931:A 3932:- 3933:A 3934:- 3936:RIGHT 3937:- 4187:A 4188:- 4189:A 
4190:- 4192:RIGHT 4193:- 4252:A 4253:- 4254:A 4255:- 4257:LEFT 4258:- 4259:LEFT 4260:- 
4261:LEFT 4262:- 4263:DOWN 4264:- 4766:A 4767:- 4768:A 4769:- 4771:RIGHT 4772:- 4984:A 4985:- 
4986:A 4987:- 4989:RIGHT 4990:- 4991:RIGHT 4992:- 5231:A 5232:- 5233:A 5234:- 5236:LEFT 5237:- 
5432:A 5433:- 5434:A 5435:- 5437:LEFT 5438:- 5439:LEFT 5440:- 5441:LEFT 5442:- 5452:A 5453:- 
5454:A 5455:- 5457:LEFT 5458:- 6048:A 6049:- 6050:A 6051:- 6053:UP 6054:- 6056:UP 6057:- 
6059:UP 6060:- 6062:A 6063:- 6064:RIGHT 6065:- 6066:A 6067:- 6069:RIGHT 6070:- 6071:RIGHT 
6072:- 6074:RIGHT 6075:- 6076:RIGHT 6077:- 6079:RIGHT 6080:- 6081:RIGHT 6082:- 6084:A 6085:- 
6086:UP 6087:- 6088:A 6089:- 6091:RIGHT 6092:- 6093:DOWN 6094:- 6095:DOWN 6096:- 6098:A 6099:- 
6100:RIGHT 6101:- 6102:A 6103:- 6105:LEFT 6106:- 6107:UP 6108:- 6322:A 6323:- 6324:A 6325:- 
6327:RIGHT 6328:- 6329:DOWN 6330:- 6591:A 6592:- 6593:A 6594:- 6596:UP 6597:- 6837:A 6838:- 
6839:A 6840:- 6842:LEFT 6843:- 6844:LEFT 6845:- 6846:LEFT 6847:- 6848:LEFT 6849:- 6850:DOWN 
6851:- 6908:A 6909:- 6910:A 6911:- 6913:LEFT 6914:- 7356:A 7357:- 7358:A 7359:- 7361:UP 7362:- 
7403:A 7404:- 7405:A 7406:- 7408:RIGHT 7409:- 7410:RIGHT 7411:- 7418:A 7419:- 7420:A 7421:- 
7423:RIGHT 7424:- 7425:DOWN 7426:- 7427:DOWN 7428:- 7749:A 7750:- 7751:A 7752:- 7754:LEFT 
7755:- 7756:UP 7757:- 7758:UP 7759:- 7760:LEFT 7761:- 7762:LEFT 7763:- 8069:A 8070:- 8071:A 
8072:- 8074:RIGHT 8075:- 8076:RIGHT 8077:- 8675:A 8676:- 8677:A 8678:- 8680:RIGHT 8681:- 
8682:DOWN 8683:- 8684:DOWN 8685:- 8687:DOWN 8688:- 8689:DOWN 8690:- 8692:A 8693:- 8694:A 8695:-
```

Shots: 8,600 (wave 20, glooms on the path), 9,200 (DAWN, THE VILLAGE SLEPT SAFE).

## What is weak or unfinished

- A plan that builds every plot and raises everything wins with all ten hearths, so the very
  top of the difficulty is "can you afford it in time" rather than a real squeeze; the score
  mostly separates players by hearths lost.
- No way to call a wave early, and no targeting choice for the fires.
- The cursor jumps between plots only; that is quick, but a plot that is "behind" another
  can take two presses.
- Firelight pools are octagons made of three rectangles; at their edge the steps show.
