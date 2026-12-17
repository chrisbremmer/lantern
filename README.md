# Lantern

An original fantasy console, built from nothing: a made-up CPU, graphics and sound
hardware, a small compiled language called **Wick**, editors that run in the browser,
and a launch library of original games.

Everything here is written from a specification by a swarm of AI agents (Claude),
coordinated by a lead agent. There are no dependencies, no build step and no
frameworks: plain JavaScript modules that run the same in Node and in the browser.

**[Play it in your browser →](https://chrisbremmer.github.io/lantern/)**

No install and no account. Pick a game from the library, or open any game in the
studio to change its code, sprites, map and music.

## The games

Sixteen original games, each made by one agent, then playtested and fixed by others:

| Game | Genre | | Game | Genre |
|---|---|---|---|---|
| Bit Garden | Sandbox | | Lumen Racer | Racing |
| Deepvault | Roguelike | | Moth Patrol | Shoot-'em-up |
| Drumlight | Rhythm | | Night Market | Puzzle |
| Dusk & Dawn | Board game | | Paper Boat | Endless dodger |
| Ember Run | Platformer | | Signal Fire | Tower defence |
| Glow Worm | Arcade | | Starwell | Lander |
| Hollow Golf | Sports | | Wick & Wax | Puzzle |
| Kiln Breaker | Brick breaker | | Lamplighter | Stealth |

Keyboard: arrow keys or WASD to move, Z or Space for A, X for B, Enter for START. Gamepads and
on-screen touch controls work too.

## The machine

| | |
|---|---|
| Screen | 192 × 128, 16 colours, 60 Hz |
| Sprites | 256 of 8 × 8 pixels |
| Tile map | 128 × 64 cells |
| CPU | 32-bit stack machine, 500,000 cycles per frame |
| Memory | 64 KB |
| Numbers | 32-bit integers and 16.16 fixed point |
| Sound | 4 channels, 16 instruments, a pattern sequencer |
| Input | 2 pads: d-pad, A, B, START |
| Carts | one text file, `.lantern` |

The same cart, seed and inputs give the same pixels everywhere.

## How it is built

1. **The spec is the contract.** `docs/spec/` describes the machine, graphics, audio,
   the Wick language, the cart format and the JavaScript interfaces. It was written
   first, with a hand-computed conformance suite (`tests/conformance/`).
2. **Builders and testers work apart.** For each area one agent implements from the
   spec while another writes black-box tests from the spec without reading the code
   (`tests/spec/`). A third settles every disagreement by quoting the spec.
3. **Questions are written down, not guessed away.** Where the spec was silent or
   wrong, agents recorded what they assumed in `notes/issues/`.
4. **Games are playtested** by agents other than the ones that made them, with bots
   that press real buttons. Their reports are in `notes/playtest/`.

`CLAUDE.md` holds the rules every agent follows.

## Run it locally

Built and tested on Node 25. Nothing to install.

```bash
npm test                                             # everything
node --test "tests/conformance/*.test.js"            # the golden tests
node src/cli/lantern.js check examples/hello.lantern
node src/cli/lantern.js run examples/hello.lantern --ticks 120 --shot 60 --out out
node scripts/serve.js                                # the browser app at http://127.0.0.1:4173
```

To make a game, start with the tutorial in the in-app manual, then
`docs/gamedev-guide.md`.

## Layout

```
docs/spec/     the specification
docs/games/    the brief and roster for the launch library
src/spec/      normative tables (opcodes, syscalls, memory map)
src/machine/   CPU, graphics, sound, maths
src/wick/      the Wick compiler
src/asm/       assembler and disassembler
src/cart/      cart text format and ROM codec
src/host/      headless runner, PNG and WAV encoders
src/cli/       the lantern command
web/           the browser app: library, player, studio, manual
games/         the launch library, with design notes in games/notes/
tests/         conformance, spec and unit tests
notes/         spec questions and reports from the agents
```

## Known limits

- Tested in Chrome only. Sound has been checked as data, not by ear, and no real
  gamepad has been tried.
- Game difficulty was tuned with bots, not people.

## Licence

MIT, see `LICENSE`.
