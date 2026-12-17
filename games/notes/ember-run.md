# Ember Run — notes for the playtester

## The design in a paragraph

You carry a live ember through three flooded caverns. The ember is the clock: it burns
down every frame (21 seconds from full), and the meter in the status bar, the colour of
the coal in the keeper's hand, the size of the warm glow around him and the brightness
of the whole cave all show how much is left. Braziers are checkpoints: touching a cold
one (grey, with dull red coals and a thread of smoke) lights it and refills the ember;
standing at a lit one keeps it full. Each cavern starts in the light of a lit brazier,
so a newcomer who waits sees that fire keeps the ember full and that leaving it starts
the clock. Cinders floating in the air add a few seconds and score. Water drips from
stalactites (a swelling drop at the tip warns you) and knocks a big piece off the
ember; bats knock some off and push you back, unless you land on them from above;
stone blocks crumble a moment after you stand on them and come back later; falling into
water or out of the bottom of the cave puts the ember out. Each cavern ends at a carved
arch with a fire in it. Cavern 1 teaches in order: jumping and cinders, a pool, a drip,
thin ledges, a short practice chimney with three cinders above the brazier (optional,
and safe: the fire is right below), a bat over a pool, then the real chimney, climbed
with wall jumps (ember-coloured arrows burnt into the wall point up). Cavern 2 adds
crumbling blocks over water, a well, a bat that swoops from the ceiling, and ends at a
flooded pit crossed on thin ledges under a second swooper: wait at the brazier for it
to dive and glance off the rock, then go. Cavern 3 mixes everything with braziers
further apart, and its swooper over the deep gap can be baited the same way.

## Controls

| Button | Action |
|--------|--------|
| LEFT / RIGHT | run |
| A | jump: hold for height, tap for a hop; against a wall in the air, jump off it |
| DOWN + A | drop through a thin ledge |
| START | pause (also starts the game on the title) |

Run into a wall in the air to slide down it slowly. Coyote time is 6 frames, a jump
press is remembered for 7 frames before landing, and a wall jump works for 6 frames
after leaving the wall. Every jump gets its first 2 frames as if A were held, then is
cut short as soon as A is up, so a tap always gives the same 8.6 px hop, whether it was
pressed on the ground or buffered before landing. A falling keeper whose feet catch a
lip of rock by 3 px or less is lifted onto it.

## Screens and flow

Title (best score, and the fastest win or else the furthest cavern, from save slots
0-2) → cavern 1 → panel "THE EMBER LIVES ON" with the ember bonus counting up → A →
cavern 2 → … → after cavern 3 the panel also counts each spare life into the score
(LIVES n x 250), then A gives the win screen "THE HEARTH IS LIT" with score, best and
time (BEST blinks beside a new fastest time). Losing the ember with no spare lives left
(three spares, shown as the keeper and a count in the status bar) gives "THE EMBER IS
OUT" over the same arch gone cold. Both endings go back to the title with A; their
jingle is followed by the title song from about 2.5 s.

Score: cinder 10, bat stomp 25, lighting a brazier 50, ember bonus (frames left / 6)
at each arch, 250 per spare life at the end.

## Important globals

| Global | Meaning |
|--------|---------|
| `state` | 0 title, 1 playing, 2 dying, 3 cavern clear, 4 game over, 5 win |
| `state_t` | frames since the state began |
| `lvl`, `row0` | cavern 0-2 and its first map row (lvl × 21) |
| `px`, `py`, `vx`, `vy` | the keeper's top-left in cavern pixels and velocity (fix) |
| `grounded`, `touch_l`, `touch_r`, `sliding` | contact with floor and walls |
| `coyote`, `jump_buf`, `wall_t` | the jump timers (frames) |
| `jumping`, `jump_t` | a jump A may still cut short, and its age in frames |
| `ember` | 0-1260 frames of light; `EMBER_MAX` = 1260 |
| `inv` | frames of invulnerability after a hit or respawn (70 after a bat, 50 after a drip) |
| `lives` | spare lives (3 at the start) |
| `cp_x`, `cp_y` | the checkpoint (last brazier touched; the start brazier at first) |
| `banner_t`, `start_x` | the cavern banner's clock; it starts closing once the keeper is 28 px from `start_x` |
| `bonus`, `bonus_shown`, `lives_shown` | the clear panel's counts |
| `score`, `best`, `far`, `best_t` | score; best score (slot 0); furthest cavern (slot 1); fastest win in frames (slot 2, 0 = none) |
| `bats[12]`, `drops[16]`, `emits[24]`, `crumbs[24]`, `parts[72]`, `cinders[48]`, `braz[8]` | pools |
| `map_backup` | the whole map copied at power-on (must stay the first global, at 0x8000); each cavern is restored from it when loaded |

Bats: `kind` 0 patrols a figure of eight; `kind` 1 hangs (`state` 0), wakes when the
keeper is below it and within `SWOOP_WAKE` = 60 px sideways (1, shivers for 14 frames),
swoops toward him (2; if it meets rock it glances off and climbs away), then flies home
(3, 70 frames) and can wake again.

Map tiles: 1-5 rock, 6 thin ledge, 7-9 crumbling block (whole, cracked, shaken),
10-11 water, 12 dripping stalactite, 13/14 brazier cold/lit, 15 rock with an arrow.
Markers replaced at load: 251 arch, 252 cinder, 253 start, 254 bat, 255 swooping bat.
Flags: bit 0 solid, 1 water, 3 crumbles, 4 thin ledge, 5 brazier, 6 drips.

## Input scripts

Run them with `node src/cli/lantern.js run games/ember-run.lantern --keys "…"`
(add `--shot`, `--strip`, `--watch state,lvl,px,ember,lives`). Tick numbers are
"after N ticks", as with `--shot N`. All of these were run after the last change and
show what is written.

**Title** (best score and how-to-play): no input, `--ticks 130 --shot 125`.

**Waiting at the start**: `0:- 60:A 62:-`. The keeper stands in the first brazier's
light; `--watch ember --watch-every 100` stays at 1259 for as long as you like.

**Into cavern 1, a step away from the fire, then pause and resume** (`--watch
paused,ember --watch-every 40`: the ember reads 1186 from tick 160 to 240, then burns
on):

```input
0:- 70:A 72:- 80:RIGHT 100:- 160:START 162:- 240:START 242:-
```

**The whole game won** — the cart's own `demo:` line is a full winning run recorded by a
bot (it never loses a life): `--demo --ticks 3300`. Cavern 1's arch is reached at tick
747, cavern 2 starts at 909, its arch at 1843 (the bot waits at the pit's brazier from
1606 to 1691 while the swooper dives), cavern 3 starts at 2005, the last arch at 2902,
the lives are counted in at 2969, 2989 and 3009 and the win screen shows from 3064 with score
1510 (`--shot 3300`). The poster, tick 2100, is early cavern 3.

**Tap heights** (`--ticks 190 --watch py --watch-every 1`; the keeper lands at tick
141, py 120). A grounded tap, a tap buffered and released before landing, and a tap
released on the landing tick all peak at py 111.4, an 8.6 px hop:

```input
0:- 60:A 62:- 80:RIGHT 100:- 110:A 125:- 141:A 143:-
0:- 60:A 62:- 80:RIGHT 100:- 110:A 125:- 135:A 137:-
0:- 60:A 62:- 80:RIGHT 100:- 110:A 125:- 139:A 141:-
```

**Doused by a drip** in cavern 1's tunnel (standing under the first stalactite at px
416); the ember drops from 1087 to 750 between ticks 430 and 440:

```input
0:- 60:A 61:RIGHT 126:RIGHT+A 144:RIGHT 154:RIGHT+A 172:RIGHT 186:RIGHT+A 193:RIGHT 234:RIGHT+A 252:RIGHT 313:-
```

**Drowned** in cavern 1's first pool (walks off the edge instead of jumping): dying
from tick 247, back at the start brazier (px 48) with lives 2 at 317:

```input
0:- 60:A 61:RIGHT 126:RIGHT+A 144:RIGHT 154:RIGHT+A 172:RIGHT 186:RIGHT+A 193:RIGHT 300:-
```

**Dropping through a thin ledge** in cavern 1's brazier chamber: onto the low ledge
(py 96 from tick 416), then DOWN+A at 440 (`--watch py,grounded`: py 120 by 460):

```input
0:- 60:A 61:RIGHT 126:RIGHT+A 144:RIGHT 154:RIGHT+A 172:RIGHT 186:RIGHT+A 193:RIGHT 234:RIGHT+A 252:RIGHT 324:RIGHT+A 334:RIGHT 347:RIGHT+A 360:RIGHT 392:RIGHT+A 408:RIGHT 412:- 440:DOWN+A 443:-
```

**The practice chimney** above that brazier: up the two ledges, under the shaft, a
straight jump takes the first cinder, one wall jump off the right wall reaches the top
two (`--watch score,py --watch-every 20`: score 50 → 60 at 500 → 80 at 520, py 21):

```input
0:- 60:A 61:RIGHT 126:RIGHT+A 144:RIGHT 154:RIGHT+A 172:RIGHT 186:RIGHT+A 193:RIGHT 234:RIGHT+A 252:RIGHT 324:RIGHT+A 334:RIGHT 347:RIGHT+A 360:RIGHT 392:RIGHT+A 408:RIGHT 412:- 430:RIGHT+A 446:RIGHT 452:- 470:LEFT 480:- 484:A 488:RIGHT+A 502:RIGHT 504:LEFT+A 518:LEFT 520:-
```

**Cavern 2's pit, rushed**: the demo's run to the pit's brazier, then a jump onto the
first ledge before the swooper has dived. It hits the keeper on the ledge at tick 1638,
the knock-back drops him in the water (dying from 1673), and at 1743 he is back at the
brazier (px 776) with lives 2. Jumping at 1624 or later, after the dive, is clean; the
demo goes at 1691:

```input
0:- 60:A 61:RIGHT 126:RIGHT+A 144:RIGHT 154:RIGHT+A 172:RIGHT 186:RIGHT+A 193:RIGHT 234:RIGHT+A 252:RIGHT 324:RIGHT+A 334:RIGHT 347:RIGHT+A 360:RIGHT 496:RIGHT+A 501:RIGHT 585:RIGHT+A 598:LEFT 599:LEFT+A 615:LEFT 616:RIGHT+A 632:RIGHT 747:- 908:A 909:RIGHT 910:- 917:RIGHT 921:- 941:RIGHT 965:- 986:RIGHT 1004:- 1010:RIGHT 1026:RIGHT+A 1035:RIGHT 1052:RIGHT+A 1061:RIGHT 1079:RIGHT+A 1088:RIGHT 1109:RIGHT+A 1114:RIGHT 1166:RIGHT+A 1179:LEFT 1180:LEFT+A 1190:RIGHT+A 1196:RIGHT 1209:RIGHT+A 1219:RIGHT 1279:RIGHT+A 1286:RIGHT 1359:- 1369:RIGHT 1386:- 1405:RIGHT 1410:RIGHT+A 1423:LEFT 1424:LEFT+A 1440:LEFT 1441:RIGHT+A 1457:RIGHT 1542:RIGHT+A 1551:RIGHT 1606:- 1612:RIGHT+A 1620:RIGHT 1634:-
```

**Cavern 3's gap, baited**: the demo's run to the ledge before the gap, then standing
still from 2372. The swooper wakes at about 2375 (`--watch 'px,inv,bats[0].state'
--watch-every 20`), dives into the gap, glances off the ledge's wall and climbs away;
the keeper is never touched, and his jump at 2480 lands on the far block (px 483):

```input
0:- 60:A 61:RIGHT 126:RIGHT+A 144:RIGHT 154:RIGHT+A 172:RIGHT 186:RIGHT+A 193:RIGHT 234:RIGHT+A 252:RIGHT 324:RIGHT+A 334:RIGHT 347:RIGHT+A 360:RIGHT 496:RIGHT+A 501:RIGHT 585:RIGHT+A 598:LEFT 599:LEFT+A 615:LEFT 616:RIGHT+A 632:RIGHT 747:- 908:A 909:RIGHT 910:- 917:RIGHT 921:- 941:RIGHT 965:- 986:RIGHT 1004:- 1010:RIGHT 1026:RIGHT+A 1035:RIGHT 1052:RIGHT+A 1061:RIGHT 1079:RIGHT+A 1088:RIGHT 1109:RIGHT+A 1114:RIGHT 1166:RIGHT+A 1179:LEFT 1180:LEFT+A 1190:RIGHT+A 1196:RIGHT 1209:RIGHT+A 1219:RIGHT 1279:RIGHT+A 1286:RIGHT 1359:- 1369:RIGHT 1386:- 1405:RIGHT 1410:RIGHT+A 1423:LEFT 1424:LEFT+A 1440:LEFT 1441:RIGHT+A 1457:RIGHT 1542:RIGHT+A 1551:RIGHT 1606:- 1691:RIGHT+A 1699:RIGHT 1713:- 1719:RIGHT+A 1733:RIGHT 1745:- 1751:RIGHT+A 1763:RIGHT 1787:RIGHT+A 1793:RIGHT 1843:- 2004:A 2005:RIGHT 2011:- 2016:RIGHT 2020:- 2043:RIGHT 2056:RIGHT+A 2066:RIGHT 2081:RIGHT+A 2090:RIGHT 2121:RIGHT+A 2126:RIGHT 2153:RIGHT+A 2158:RIGHT 2180:RIGHT+A 2193:RIGHT 2209:RIGHT+A 2227:RIGHT 2262:RIGHT+A 2275:LEFT 2276:LEFT+A 2292:LEFT 2293:RIGHT+A 2309:RIGHT 2372:- 2480:RIGHT+A 2500:RIGHT 2520:-
```

**Game over** — step out of the fire after each start and let the ember burn out four
times; "THE EMBER IS OUT" shows from tick 5456 (`--ticks 5600 --shot 5590`):

```input
0:- 60:A 62:- 70:RIGHT 90:- 1420:RIGHT 1440:- 2770:RIGHT 2790:- 4120:RIGHT 4140:-
```

## The caverns

Legend: `#` rock, `^` rock with an arrow, `=` thin ledge, `%` crumbling block,
`~` water surface, `w` deep water, `v` dripping stalactite, `B` brazier, `*` cinder,
`S` start (the keeper starts at the lit brazier beside it), `E` the arch, `b` bat,
`d` swooping bat. A full jump rises 3½ cells and crosses about 5½; the designs never
ask for more than 3 up or 5 across.

Cavern 1 — THE MOUTH (map rows 0-20)

```
     0       8       16      24      32      40      48      56
 0   ################################################################
 1   ################################################################
 2   ################################################################
 3   ################################################################
 4   ################################################################
 5   ################################################################
 6   #####.....######################################################
 7   ###...........##########...#####################################
 8   #...............##..............#####.....######################
 9   #...............................##..............################
10   #.........................*.........................v.......v...
11   #...........*............####.........*..*......................
12   #..........*.*...........####........*....*.....................
13   #........................####...................................
14   #..................####..####............................##.....
15   #..S..B............####..####.........................*.###.....
16   ######################################....######################
17   ######################################~~~~######################
18   ######################################wwww######################
19   ######################################wwww######################
20   ################################################################

     64      72      80      88      96      104     112     120
 0   ################################################################
 1   ################################################################
 2   ######.*..######################################################
 3   #####^....^#####################################################
 4   ######.*..######################################################
 5   #####^....^#########################........................####
 6   ######..*.##########################..........................##
 7   ######......########################..*.......*....*..*........#
 8   ###...........######........########.........................E.#
 9   #..........*....................####...*^#######################
10   .......======...................####....^#######################
11   ...................*............####*...########################
12   ................................####....^#######################
13   ....===...........===...................########################
14   ........................b...............########################
15   ..........B.............................########################
16   #######################..#######################################
17   #######################~~#######################################
18   #######################ww#######################################
19   ################################################################
20   ################################################################
```

Cavern 2 — THE WELLS (map rows 21-41)

```
     0       8       16      24      32      40      48      56
 0   ################################################################
 1   ################################################################
 2   ################################################################
 3   ################################################################
 4   ################################################################
 5   ################################################################
 6   #########################################...............d......#
 7   ######################################.........................#
 8   ####################################v.........................*#
 9   #.....v....v........v......v..............############.....#####
10   #.....................................===.############.....#####
11   #.........................................############.....#####
12   #.........................................############.....#####
13   #........................*........===.....############..........
14   #.........................................############..........
15   #.S.B.....................................############....B.....
16   ##########%%#####..%%%..%%%..%%#################################
17   ##########..####~~~~~~~~~~~~~~~~################################
18   ################wwwwwwwwwwwwwwww################################
19   ################wwwwwwwwwwwwwwww################################
20   ################################################################

     64      72      80      88      96      104     112     120
 0   ################################################################
 1   ################################################################
 2   ################################################################
 3   ################################################################
 4   ################################################################
 5   ####.v..................v.......################################
 6   ####............................#######...d.............########
 7   ####.........*..........................................########
 8   ####.............................B..........*............#######
 9   ####....^###########%%%%...%%%%#####......................v.####
10   ####....^###########...........#####.......===.................#
11   ####....############...........#####.............===...........#
12   ####....^###########...........#####...===.............*.....E.#
13   ........############...........#####..................##########
14   ........############...........#####~~~~~~~~~~~~~~~~~~##########
15   ........############...........#####wwwwwwwwwwwwwwwwww##########
16   ####################...........#####wwwwwwwwwwwwwwwwww##########
17   ####################~~~~~~~~~~~#####wwwwwwwwwwwwwwwwww##########
18   ####################wwwwwwwwwww#####wwwwwwwwwwwwwwwwww##########
19   ####################wwwwwwwwwww#####wwwwwwwwwwwwwwwwww##########
20   ################################################################
```

Cavern 3 — THE DEEP HEARTH (map rows 42-62)

```
     0       8       16      24      32      40      48      56
 0   ################################################################
 1   ################################################################
 2   #####################################################......#####
 3   ##################################################..........d###
 4   ######################################.v.....###................
 5   #######################.........######..........................
 6   ####################............######.......*..................
 7   ################................######..........................
 8   #######v########................######....############.....#####
 9   #..........v....................######....############.....#####
10   #....................*......*...######....############.....#####
11   #..................b........b.............############.....#####
12   #.........................................############.....#####
13   #.........................................############.....#####
14   #.........................................############.....#####
15   #.S.B.....%%%...#%%%%..%%%%..%%#..........############.....#####
16   ##########...####..............######....#############.....#####
17   ##########...###~~~~~~~~~~~~~~~~#####....#############.....#####
18   ##########~~~###wwwwwwwwwwwwwwww#####~~~~#############~~~~~#####
19   ##########www###wwwwwwwwwwwwwwww#####wwww#############wwwww#####
20   ################################################################

     64      72      80      88      96      104     112     120
 0   ################################################################
 1   ################################################################
 2   ################################################################
 3   #####################################.v......................###
 4   ..........v.....#####################..............d..........##
 5   ..B.............#####################........*.................#
 6   #######.........#####################..........................#
 7   #######.........#####################....^######...............#
 8   #######.............v.....v.....#####....^######..*....*....E..#
 9   #######...===...................#####....#######################
10   #######.........................#####....^######################
11   #######......*..................#####....#######################
12   #######.===........*.....*......#####....^######################
13   #######..................................#######################
14   #######..................................#######################
15   #######..................................#######################
16   ################..%%..%%..%%..%%################################
17   ################~~~~~~~~~~~~~~~~################################
18   ################wwwwwwwwwwwwwwww################################
19   ################wwwwwwwwwwwwwwww################################
20   ################################################################
```
## Known weak spots

- Three caverns is the whole game: a clean run takes about 45 seconds of play, a first
  run a few minutes. Replay rests on the score (ember left at each arch, cinders,
  stomps, lives kept) and now the fastest time, which the title shows. There is no room
  for a fourth cavern of this size: the map is 128 × 64 cells and three caverns use 63
  rows.
- The demo bot plays every jump perfectly and ignores bats except at the cavern 2 pit,
  where it follows a fixed plan. A "sloppy" bot (`SLOPPY=n node
  out/games/ember-run/bot.mjs`, jumps up to 6 frames late, holds A for a varying time)
  now usually gets through caverns 1 and 2 and loses its lives on cavern 3's first
  crumbling causeway, mostly by walking off an edge it reacted to too late. That is a
  bot weakness as much as a difficulty measure; no person has played the new pit yet.
- DOWN+A (drop through a thin ledge) is never needed and nothing teaches it. B does
  nothing.
- The ember's glow is a flat two-tone disc drawn on the back wall; it does not light the
  rock itself.
- Falling in water is instant death; there is no grace frame at the surface.
- Sound and music were judged from `lantern sound` (envelopes, notes, warnings: none),
  not by listening.

## Changes after playtest

From `notes/playtest/ember-run.md` (verdict: ship). Each bug was reproduced with its
script before the fix and checked again after.

Fixed:

1. **Bug 1, tap height.** A buffered tap jumped 16 px, a grounded tap 8.6 px and a tap
   released on the landing tick 2.6 px. Every jump now counts as held for its first 2
   frames and is cut the first frame after that with A up, so all three give 8.6 px
   (script "Tap heights"). Full jumps are unchanged (27.7 px).
2. **Bug 3, the cavern 3 gap bat.** Swooping bats wake from 60 px sideways instead of
   44, so this one wakes while the keeper stands on the ledge, and a swooping bat that
   meets rock now glances off and climbs away instead of turning for home along its
   path (which grazed a keeper standing at the edge). Standing anywhere on the ledge is
   never hit; every crossing I tried after the wake (jumps from 2374 to 2446 in the
   playtester's route) got over clean. A keeper who idles at the tower wall beyond can
   still be hit on the next swoop.
3. **Bug 4, the hidden life bonus.** The last panel has a line LIVES n x 250 that counts
   each spare life in, one every 20 frames with a chime, while the lives leave the
   status bar; A waits until it is done.
4. **Bug 2, start out of the fire's reach.** Each cavern now starts on its lit brazier
   (the checkpoint is set to it), so waiting keeps the ember full.
5. **Bug 5, cosmetic.** The lives are the keeper's own sprite and a count (`x3`), not a
   cinder-like diamond. The cavern banner starts closing as soon as the keeper has gone
   28 px from the start, so bats no longer fly under it while you play. The banner and
   the clear panel open from their middle and uncover their words as they open, so no
   empty box shows.
6. **Teach the wall jump** (ranked change 3). The arrows are burnt into the rock in
   ember colours, which the cave's dimming does not touch. A short practice chimney
   rises from cavern 1's brazier chamber with three cinders in it: the first is a
   straight jump from the ledge below, the other two need one wall jump. Failing costs
   nothing; the brazier is right below.
7. **More game** (ranked change 1, partly). Cavern 2's flat last third is now a flooded
   pit crossed on three thin ledges under a swooping bat, with a brazier before it: it
   teaches baiting a swooper before cavern 3's gap asks for it. The fastest win is saved
   and shown on the title (BEST … TIME m:ss) and on the win screen.
8. **Unlit braziers** (ranked change 6): dull red coals in the bowl and a slow thread of
   smoke.
9. **End screens** (ranked change 8): the title song comes back after the jingle; game
   over shows the win's arch gone cold with smoke rising, instead of a tiny ash heap;
   the title song has a B section (four order rows, three melody patterns).
10. **The narrow last top-out** (feel score note): a falling keeper whose feet catch a
    lip by 3 px or less is lifted onto it. On the last chimney the window for the final
    wall jump grew from 7 ticks to 11.

Left, and why:

- **A fourth cavern or a post-win mode.** The map memory holds three caverns; a fourth
  would mean shrinking all of them. A post-win mode (no checkpoints) would be cheap in
  code but needs its own tuning and playtest; the fastest-time record is the replay
  hook I chose instead.
- **Water grace frame, DOWN+A teaching, B.** Not raised as problems by the playtester
  beyond depth; left as they are.
- The playtester's own scripts no longer replay exactly: the start moved onto the
  brazier (16-24 px right), which shifts every later tick. The scripts above replace
  them.
