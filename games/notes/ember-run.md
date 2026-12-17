# Ember Run — notes for the playtester

## The design in a paragraph

You carry a live ember through three flooded caverns. The ember is the clock: it burns
down every frame (21 seconds from full), and the meter in the status bar, the colour of
the coal in the keeper's hand, the size of the warm glow around him and the brightness
of the whole cave all show how much is left. Braziers are checkpoints: touching a cold
one lights it (and refills the ember); standing at a lit one keeps topping it up.
Cinders floating in the air add a few seconds and score. Water drips from stalactites
(a swelling drop at the tip warns you) and knocks a big piece off the ember; bats knock
some off and push you back, unless you land on them from above; stone blocks crumble
a moment after you stand on them and come back later; falling into water or out of the
bottom of the cave puts the ember out. Each cavern ends at a carved arch with a fire
in it. The levels teach in order: jumping and cinders, a pool, a drip, thin ledges, a
bat over a pool, then a chimney that has to be climbed with wall jumps (carved arrows
on the wall point up). Cavern 2 adds crumbling blocks over water, a well to drop down
and a bat that swoops from the ceiling; cavern 3 mixes everything with braziers
further apart.

## Controls

| Button | Action |
|--------|--------|
| LEFT / RIGHT | run |
| A | jump: hold for height, tap for a hop; against a wall in the air, jump off it |
| DOWN + A | drop through a thin ledge |
| START | pause (also starts the game on the title) |

Run into a wall in the air to slide down it slowly. Coyote time is 6 frames, a jump
press is remembered for 7 frames before landing, and a wall jump works for 6 frames
after leaving the wall.

## Screens and flow

Title (best score and furthest cavern from save slots 0 and 1) → cavern 1 → panel
"THE EMBER LIVES ON" with the ember bonus counting up → A → cavern 2 → … → after
cavern 3, the win screen "THE HEARTH IS LIT" with score, best and time. Losing the ember
with no spare sparks left (three spares, shown in the status bar) gives "THE EMBER IS
OUT". Both endings go back to the title with A.

Score: cinder 10, bat stomp 25, lighting a brazier 50, ember bonus (frames left / 6)
at each arch, 250 per spare spark at the end.

## Important globals

| Global | Meaning |
|--------|---------|
| `state` | 0 title, 1 playing, 2 dying, 3 cavern clear, 4 game over, 5 win |
| `state_t` | frames since the state began |
| `lvl`, `row0` | cavern 0-2 and its first map row (lvl × 21) |
| `px`, `py`, `vx`, `vy` | the keeper's top-left in cavern pixels and velocity (fix) |
| `grounded`, `touch_l`, `touch_r`, `sliding` | contact with floor and walls |
| `coyote`, `jump_buf`, `wall_t` | the jump timers (frames) |
| `ember` | 0-1260 frames of light; `EMBER_MAX` = 1260 |
| `inv` | frames of invulnerability after a hit or respawn |
| `lives` | spare sparks (3 at the start) |
| `cp_x`, `cp_y` | the checkpoint (last brazier touched) |
| `score`, `best`, `far` | score; best score (slot 0); furthest cavern (slot 1) |
| `bats[12]`, `drops[16]`, `emits[24]`, `crumbs[24]`, `parts[72]`, `cinders[48]`, `braz[8]` | pools |
| `map_backup` | the whole map copied at power-on (must stay the first global, at 0x8000); each cavern is restored from it when loaded |

Map tiles: 1-5 rock, 6 thin ledge, 7-9 crumbling block (whole, cracked, shaken),
10-11 water, 12 dripping stalactite, 13/14 brazier cold/lit, 15 rock with an arrow.
Markers replaced at load: 251 arch, 252 cinder, 253 start, 254 bat, 255 swooping bat.
Flags: bit 0 solid, 1 water, 3 crumbles, 4 thin ledge, 5 brazier, 6 drips.

## Input scripts

Run them with `node src/cli/lantern.js run games/ember-run.lantern --keys "…"`
(add `--shot`, `--strip`, `--watch state,lvl,px,ember,lives`).

**Title** (best score and how-to-play): no input, `--ticks 60 --shot 50`.

**Into cavern 1, the banner, then pause and resume:**

```input
0:- 70:A 72:- 120:START 122:- 200:START 202:-
```

**The whole game won** — the cart's own `demo:` line is a full winning run recorded by a
bot (it never loses a spark): `--demo --ticks 3300`. Cavern 1's arch is reached at
about tick 763, cavern 2 starts at about 925, cavern 3 at about 1963, the last arch is
reached at about 2860 and the win screen shows from about 3022 (`--shot 3250`). The poster, tick 2100, is the start of
cavern 3.

**Doused by a drip** in cavern 1's tunnel (stand under the first stalactite); the
ember drops by 330 at about tick 432:

```input
0:- 60:A 61:RIGHT 142:RIGHT+A 160:RIGHT 170:RIGHT+A 188:RIGHT 202:RIGHT+A 209:RIGHT 250:RIGHT+A 268:RIGHT 330:-
```

**Drowned** in cavern 1's first pool (walks off the edge instead of jumping); respawns
at the first brazier with one spark fewer:

```input
0:- 60:A 61:RIGHT 142:RIGHT+A 160:RIGHT 170:RIGHT+A 188:RIGHT 202:RIGHT+A 209:RIGHT 330:-
```

**Dropping through a thin ledge** in cavern 1's brazier chamber: jump onto the lower
ledge, then DOWN+A at tick 470 (`--watch py,grounded`: py 96 on the ledge, 120 after):

```input
0:- 60:A 61:RIGHT 142:RIGHT+A 160:RIGHT 170:RIGHT+A 188:RIGHT 202:RIGHT+A 209:RIGHT 250:RIGHT+A 268:RIGHT 340:RIGHT+A 350:RIGHT 363:RIGHT+A 376:RIGHT 400:RIGHT 404:RIGHT+A 418:- 470:DOWN+A 473:- 520:-
```

**Game over** — start and do nothing; the ember burns out four times and "THE EMBER IS
OUT" shows from about tick 5400: `--keys "0:- 60:A 62:-" --ticks 5500 --shot 5450`.

## The caverns

Legend: `#` rock, `^` rock with a carved arrow, `=` thin ledge, `%` crumbling block,
`~` water surface, `w` deep water, `v` dripping stalactite, `B` brazier, `*` cinder,
`S` start, `E` the arch, `b` bat, `d` swooping bat. A full jump rises 3½ cells and
crosses about 5½; the designs never ask for more than 3 up or 5 across.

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
 2   ################################################################
 3   ################################################################
 4   ################################################################
 5   ####################################........................####
 6   ####################################..........................##
 7   ######......########################..*.......*....*..*........#
 8   ###...........######........########.........................E.#
 9   #..........*....................####...*^#######################
10   ..........===...................####....^#######################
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
 8   ####....................................................########
 9   ####....^###########%%%%...%%%%#####....................########
10   ####....^###########...........#####......===............#######
11   ####....############...........#####.....................#######
12   ####....^###########...........#####..b.....*.............v.####
13   ........############...........#####...===.....................#
14   ........############...........#####...........................#
15   ........############...........#####.................*.......E.#
16   ####################...........#################################
17   ####################~~~~~~~~~~~#################################
18   ####################wwwwwwwwwww#################################
19   ####################wwwwwwwwwww#################################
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

- Three caverns is the whole game: a strong player finishes in two to three minutes.
  Replay comes from the score (ember left at each arch, cinders, stomps, sparks kept)
  and the time on the win screen, not from more content.
- The demo was recorded by a bot that plays every jump perfectly and ignores bats; it
  never loses a spark, so it says nothing about difficulty for people. A "sloppy" bot
  (jumps up to 6 frames late, holds A for a varying time) mostly dies on cavern 3's
  crumbling bridge and sometimes on cavern 2's crumbling run over the deep pit; that
  matches the intended curve but has not been checked by a person.
- The first wall-jump (end of cavern 1) is taught only by carved arrows and a zig-zag
  of cinders up the shaft. A player who never tries jumping off a wall will be stuck
  there until the ember dies.
- DOWN+A (drop through a thin ledge) is never needed and nothing teaches it.
- B does nothing.
- The ember's glow is a flat two-tone disc drawn on the back wall; it does not light
  the rock itself, and in big open spaces it reads more as a halo than as light.
- Falling in water is instant death; there is no grace frame at the surface.
- Sound and music were judged from `lantern sound` (envelopes, notes, warnings: none),
  not by listening.
