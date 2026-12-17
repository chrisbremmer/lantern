# The launch roster

Sixteen games, chosen to cover different genres and to show off different parts of the
machine. Each pitch fixes the concept and the must-haves; everything else is the
maker's call. Read `brief.md` first.

| # | Slug            | Title          | Genre            | Shows off                              |
|---|-----------------|----------------|------------------|----------------------------------------|
| 1 | `glow-worm`     | Glow Worm      | Arcade           | Darkness and light, tight grid play    |
| 2 | `ember-run`     | Ember Run      | Platformer       | Tile collisions, scrolling, level design |
| 3 | `moth-patrol`   | Moth Patrol    | Shoot-'em-up     | Entity pools, waves, a boss            |
| 4 | `wick-and-wax`  | Wick & Wax     | Puzzle           | Designed levels, undo, clean rules     |
| 5 | `night-market`  | Night Market   | Match puzzle     | Animation, cascades, combos            |
| 6 | `drumlight`     | Drumlight      | Rhythm           | The sound chip, timing                 |
| 7 | `deepvault`     | Deepvault      | Roguelike        | Procedural generation, field of view   |
| 8 | `kiln-breaker`  | Kiln Breaker   | Brick breaker    | Physics, particles, power-ups          |
| 9 | `lumen-racer`   | Lumen Racer    | Racing           | Pseudo-3D road drawn line by line      |
| 10| `signal-fire`   | Signal Fire    | Tower defence    | Path-following, economy, many entities |
| 11| `starwell`      | Starwell       | Lander           | Fixed-point physics, gravity           |
| 12| `paper-boat`    | Paper Boat     | Endless dodger   | Procedural scrolling, speed            |
| 13| `hollow-golf`   | Hollow Golf    | Mini golf        | Aiming, bouncing, nine holes           |
| 14| `dusk-and-dawn` | Dusk & Dawn    | Board game       | A computer opponent that thinks        |
| 15| `lamplighter`   | Lamplighter    | Stealth maze     | Large tile map, enemy behaviour        |
| 16| `bit-garden`    | Bit Garden     | Sandbox toy      | A cellular simulation on the CPU budget|

## Pitches

### 1. Glow Worm — Arcade
A cave in total darkness. You are a glowing worm; only what your light reaches is
visible. Eat fireflies to grow longer and brighter (a larger lit radius), avoid walls,
stalagmites and your own tail. Every few fireflies a level exit opens; caves get
tighter. Must-have: the darkness effect (draw the cave, then cover everything outside
the light — make it cheap enough for 60 fps), smooth grid movement with buffered turns,
at least 8 hand-designed cave layouts in the tile map.

### 2. Ember Run — Platformer
Carry a live ember through a cavern before it burns out. The ember is your timer;
braziers along the way are checkpoints that relight it. Run, variable-height jump,
wall slide. Hazards: water drips that douse you, bats, crumbling ledges. Must-have:
solid tile collision with sub-pixel movement, coyote time and jump buffering, a
scrolling camera with look-ahead, three levels laid out in the tile map with a
difficulty curve, a visible ember meter.

### 3. Moth Patrol — Shoot-'em-up
Horizontal shooter. You are a firefly guarding the great lantern at the left edge
from waves of moths, beetles and a dragonfly boss. Hold A to fire, B for a limited
light-burst that clears bullets. Enemies that get past you dim the lantern (your
shared health). Must-have: at least five enemy behaviours, scripted waves, power-ups,
parallax background, a multi-phase boss, particles and screen shake.

### 4. Wick & Wax — Puzzle
A top-down push puzzle with a twist: you are a candle, and every step melts you a
little. Push crates, light all the braziers, and reach the exit before you burn down
to nothing; wax puddles refill you. Must-have: at least 15 designed levels that
introduce one idea at a time, a step counter, unlimited undo (B) and restart, level
select showing solved levels (saved), and a satisfying "solved" flourish.

### 5. Night Market — Match puzzle
A stall of paper lanterns on a grid. Swap two neighbours to line up three or more of
a colour; they light and float away, the rest fall, new ones drop in. Chains multiply
the score. Sixty-second rounds, with special lanterns for matches of four and five.
Must-have: a cursor that feels good, smooth swap/fall/clear animations driven by a
small state machine, guaranteed available moves (reshuffle if none), combo feedback.

### 6. Drumlight — Rhythm
Notes fall down four lanes (LEFT, DOWN, UP, RIGHT — or A/B variants) in time with
music the game plays itself. Hit them on the beat line; timing windows grade each hit;
a combo meter lights lanterns across the top. Three songs of rising difficulty,
composed for the sound chip. Must-have: note charts that really match the music (derive
note times from the patterns' rows and speeds), tight input timing, clear hit/miss
feedback, an end-of-song grade.

### 7. Deepvault — Roguelike
A turn-based descent through five procedurally generated floors of a sunken vault.
You carry a lantern: you see only what it lights (field of view with remembered map).
Bump to attack; find oil (light radius), potions, a better blade; each floor is a
new layout; the deepest holds the relic to carry back up. Must-have: room-and-corridor
generation written into the tile map, at least five monster types with distinct
behaviour, inventory of a few items, a message line, permadeath and a best-depth save.

### 8. Kiln Breaker — Brick breaker
Bounce a glowing ember off a paddle to fire a wall of clay tiles. The twist is heat:
every paddle hit makes the ember hotter (faster, brighter); raw clay needs a hot ember
to break, glazed tiles reflect it, and letting it cool makes it harmless. Power-ups
fall from broken tiles. Must-have: reliable ball physics with angle control from the
paddle, no tunnelling through tiles, at least 10 designed layouts, particles and
palette flashes on impact.

### 9. Lumen Racer — Racing
A night drive on a winding road drawn in pseudo-3D, line by line, with headlights,
roadside lanterns streaming past and hills on the horizon. Steer, accelerate (A),
brake (B); pass traffic; reach checkpoints before the timer runs out. Must-have: a
convincing road with curves and hills at 60 fps (precompute what you can; mind the
cycle budget), scaled roadside objects, a sense of speed, three stages.

### 10. Signal Fire — Tower defence
Shadows creep along a winding mountain path toward the village. Build watch-fires on
the plots beside the path: torch (fast, weak), brazier (area), beacon (slow, long
range), each upgradable. Earn kindling per shadow stopped; twenty waves. Must-have:
path-following along a route defined in the tile map, a build cursor and menu that
are quick to use with a d-pad, readable range indicators, wave preview, fast-forward
on B.

### 11. Starwell — Lander
Pilot a small lamp-ship down a well of stars: thrust (A) against gravity, rotate with
LEFT/RIGHT, limited fuel, land gently on the lit pad. Later wells add wind, moving
pads, narrow passages and fragile cargo. Must-have: smooth fixed-point physics with
rotation, a ship drawn at many angles (drawn with lines, or sprites for 16 angles),
collision against terrain, landing judged on speed and angle, 10 wells, exhaust
particles.

### 12. Paper Boat — Endless dodger
A paper boat carrying a tea-light drifts down a night river that never ends. Steer
between rocks, reeds and whirlpools; collect floating petals; the current speeds up.
Wind gusts push you and can blow the light out — shelter it with B at the cost of
steering. Must-have: procedurally generated river banks that are always passable,
smooth scrolling, a rising pace, distance and best-distance display, a gentle look.

### 13. Hollow Golf — Mini golf
Nine holes in a moonlit hollow. Aim with LEFT/RIGHT, hold A to charge a power meter,
release to putt. The ball rolls with friction, bounces off walls, speeds up on slopes,
sinks in ponds. Par for each hole, a scorecard at the end. Must-have: believable
rolling and bouncing (including angled walls), an aim line, nine designed holes with
escalating ideas (bumpers, slopes, a moving gate), best scores saved.

### 14. Dusk & Dawn — Board game
A disc-flipping strategy game on an 8 × 8 board (the classic Reversi rules): place a
disc to bracket and flip your opponent's. Play against the machine at three strengths
— the strongest searches several moves ahead with a positional evaluation, spreading
its thinking across frames so the screen never freezes — or pass the pad to a friend.
Must-have: legal-move hints, flip animation, a move-thinking indicator, correct pass
and end-of-game handling, results saved.

### 15. Lamplighter — Stealth maze
Dusk in a walled town. Light every street lamp before night falls while the night
watch patrols — they think you are a thief. Stay out of their sight cones, duck into
doorways, and use lit lamps (which calm them) to open routes. Must-have: a town larger
than the screen in the tile map with a scrolling camera, guards with patrol routes,
vision cones blocked by walls and a chase/search/return state machine, a dusk-to-night
palette shift as the timer runs, four districts.

### 16. Bit Garden — Sandbox toy
A falling-particle garden: pour sand, water, seeds, wax and fire from a cursor and
watch them interact — sand piles, water flows, seeds sprout into plants when watered,
fire burns plants and melts wax, wax hardens. No goal, just play; a few challenges
("grow a plant to the top") for those who want one. Must-have: a cellular simulation
on a coarse grid sized to fit the CPU budget at 60 fps (measure it), an element
palette that is quick to switch, a cursor with brush sizes, pause/step, and saved
gardens are not required.
