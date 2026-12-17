# Lantern core — integration report

> **Changed since this report (2026-12-17).** The spec was revised after it, and the
> core follows the new text: syscalls now cost extra cycles in proportion to their work
> (01-machine.md §2), so a tick is bounded in host time; Wick has `nil` and function
> bodies see every top-level declaration (04-wick.md §2–3); a music pattern that is cut
> (new order row, or `music(n)` over a playing song) releases its note, so notes never
> hang, and a note cannot be held across an order row (03-audio.md §3); any CRs before a
> line feed are ignored and the ROM checksum covers the header (06-cart.md). Details:
> `notes/issues/revisions-*.md`. Sections 6 item 1–3 and 9, and questions A1, C1, D2,
> D3, E1 and E2 below are answered by these revisions.

State of the core (`src/spec`, `src/asm`, `src/machine`, `src/wick`, `src/cart`,
`src/host`, `src/cli`) after the six areas were built, reconciled against the spec
one by one, and then put together. Written by the integration pass; the per-area
detail is in `notes/issues/<area>-reconcile.md`.

## 1. Where things stand

- `npm test`: **3,952 tests, 3,952 pass, 0 fail** (last run of the integration pass).
  3,626 of them are the core's; the other 326 are `tests/unit/web/`, which the web
  agents were adding while this was written, so that part of the total keeps moving.
- One test failed when integration started. It was a timing test that measured the
  wall clock on a computer that was busy (section 3). No golden test in
  `tests/conformance/` is wrong, and none was edited.
- No area reported an open cross-area bug, and the seam checks below found none in
  behaviour. They found one performance defect (a wrapping `memcpy`), now fixed.
- The largest open item is a design question, not a bug: a syscall costs one cycle
  however much work it does, so a tick can take seconds (section 6, item 1).

## 2. Test totals per directory

Each directory run on its own with `node --test "tests/<dir>/*.test.js"`, after the
last change of this pass:

| Directory            | Files | Tests | Pass | Fail |
|----------------------|------:|------:|-----:|-----:|
| `tests/conformance`  |     6 |   207 |  207 |    0 |
| `tests/spec/audio`   |     9 |   210 |  210 |    0 |
| `tests/spec/cart`    |     9 |   404 |  404 |    0 |
| `tests/spec/cpu`     |    14 |   664 |  664 |    0 |
| `tests/spec/gfx`     |     8 |   146 |  146 |    0 |
| `tests/spec/wick`    |    20 |   862 |  862 |    0 |
| `tests/unit/apu`     |     6 |   102 |  102 |    0 |
| `tests/unit/browser` |     3 |    79 |   79 |    0 |
| `tests/unit/cart`    |     8 |   159 |  159 |    0 |
| `tests/unit/gpu`     |     7 |   154 |  154 |    0 |
| `tests/unit/host`    |    11 |   150 |  150 |    0 |
| `tests/unit/machine` |     7 |   239 |  239 |    0 |
| `tests/unit/wick`    |     7 |   176 |  176 |    0 |
| `tests/integration`  |     5 |    74 |   74 |    0 |
| **Core total**       | **120** | **3,626** | **3,626** | **0** |

`tests/integration/` is new (section 4). It is picked up by `npm test`; on its own:
`npm run test:integration`.

Full-suite runs during this pass: 3,552 tests with 1 failure at the start; 3,622 of
3,622 after the fixes; then 3,797 of 3,797 and 3,952 of 3,952 as web tests arrived.

## 3. What integration changed

| File | Change | Why |
|------|--------|-----|
| `tests/unit/machine/robustness.test.js` | "a full-budget tick is far inside the 16 ms frame" now measures processor time (`process.cpuUsage`) instead of the median wall-clock time. The 16 ms bound is unchanged. | It was the only failing test: 21.4 ms median under `npm test`, while the same test alone passed and the tick itself cost about 2 ms. 07-interfaces.md §1 says "`tick` must comfortably run 500,000 instructions in well under 16 ms": a statement about what the tick costs. The wall clock also counts waiting for a processor, and the computer had a load average near 200 (section 9). The host area saw the same test fail in one of its runs for the same reason. |
| `src/machine/machine.js` (`_memcpy`) | A `memcpy` whose source or destination wraps past the top of memory now moves blocks through the scratch buffer instead of looping byte by byte. Behaviour is unchanged. | Found by the benchmark: `loop { memcpy(1, 0, 65536) }` cost 9.2 s of processor time per tick; it now costs 0.38 s. Checked against the definition, byte for byte, on 73 wrapping, overlapping and ordinary cases in `tests/integration/syscalls.test.js`. |
| `scripts/bench.js` (new), `package.json` | `npm run bench`: the machine benchmark, kept in the repository. Reports processor time and wall-clock time per tick for nine programs; `--json` for tools. | The only benchmark was a scratch file under `out/`. |
| `tests/integration/` (new, 74 tests) | Section 4. | The seams nobody owned. |
| `notes/issues/*.md` (the ten pre-reconcile notes) | A pointer at the top of each to its `-reconcile.md` and to this file. | Each reconciler reported that the older notes hold statements that are no longer true and were outside its paths. |

## 4. Seams checked

### Machine + real Gpu + real Apu, for every syscall — `tests/integration/syscalls.test.js` (54 tests)

The machine's own tests check dispatch against spy hardware; the Gpu and Apu tests
call the hardware directly. Here each of the 58 syscalls is called from Wick source,
so compiler (argument order, `coord` flooring, defaults), CPU dispatch and hardware
are checked as one chain:

- **Graphics (ids 0–21), 37 cases.** The Wick program runs on a `Machine`; the same
  calls are made by hand on a fresh `Gpu` over the RAM of a machine that booted the
  same assets. Graphics memory (`0x0000–0x714F`) must be identical, and results
  (`point`, `tile`, `flag`, `print`) must come back to the program. Assets are noisy
  and arguments asymmetric, so a swapped pair shows. Covers fix coordinates (floored
  toward minus infinity, negatives included) and every default in `SYSCALLS`.
- **Sound (25–27), 8 cases + samples.** The same method against a fresh `Apu`: the
  status mirror, `MUSIC_SONG`/`MUSIC_ROW` and `voices` are compared after each of 120
  ticks, and for one case all 29,400 rendered samples.
- **Input (22–24):** both pads, all seven buttons, over six ticks, against the
  definition of held / pressed / released.
- **Math (28–43), memory (44–49), system (50–57):** results worked out by hand from
  01-machine.md §4–5 (for example seed 1 gives `rnd(1000)` = 369 and `rndf()` =
  0.0157).
- A last test fails if any syscall in the table was not exercised from Wick.

To check that these tests can fail, 48 wiring bugs were planted one at a time in a
private copy of `machine.js` (swapped arguments in every graphics call, dropped
defaults, crossed pads, wrong digit counts, the two `memcpy` block moves, …): 48 of 48
were caught. The script is `out/integrate/mutate.mjs` (scratch, git-ignored).

Also checked there: the presented `front` buffer, `pixel()` and the VRAM bytes agree
for a whole frame, and `frontPalette` is the palette at the present.

### buildCart → Machine.load → ticks for `examples/hello.lantern` — `tests/integration/hello.test.js` (9 tests)

Every expectation is derived from the cart's text and the spec, not from the modules:

- the build has no warnings; `rom.source` is the text; entries match the debug info;
- after `load`, each section is at its address: the sprite's pixels, the flag, the
  four map cells, both instruments, both patterns (note numbers worked out from the
  note names), the order row, the song, the global and the string literal;
- **all 24,576 pixels of each of the first 240 frames** equal background + the sprite
  at `92 + sin(t / 120) × 8` (computed with `Math.sin` from the spec's formula) + the
  title drawn from the `FONT` table;
- the song: note, row and mirror for 300 ticks (three loops); the first note's level
  follows the envelope arithmetic of 03-audio.md §2 tick by tick; C-3 is 131 Hz;
- pressing A plays the chime once on channel 3 for exactly 12 ticks, over the song;
- two machines stay byte-identical for 150 ticks with input; `reset()` replays the
  same 150 frames and RAM images;
- a `.rom` file, its decoded form, the cart object, the canonical text and the text
  with CR LF line ends all give the same code, the same RAM after 100 ticks and the
  same screenshots;
- a planted out-of-bounds index faults on the right tick and is located at the right
  line of the cart file.

### Debugger path — `tests/integration/debugger.test.js` (4 tests)

Cart line → `debug.lines` → code address → `breakpoints` → `paused` → `callStack()` →
`locate()` back to function names and lines, three calls deep; stepping out of a
function; `resume()`; stopping again on the next frame. Stepping `hello.lantern`
instruction by instruction gives the same frames, cycles and RAM as ticking it. Host
options (`seed`, `save`, input script on pad 2) reach the machine.

### Command-line tool — `tests/integration/cli.test.js` (3 tests) and by hand

Automated: `check`, `build`, `run` on the cart and on the `.rom`, as real processes;
the PNGs are read with a PNG decoder written for the test and every pixel is compared
with the spec-derived frame (scale 3 and scale 1; shot 0 is the blank boot screen).
A faulting cart exits 1 and names the right line of the cart file; `check` prints
`file:line:col: CODE message` for a compile error.

By hand, with the pictures opened and looked at:

- `run examples/hello.lantern --ticks 120 --shot 0,1,60,120 --wav …`: shot 60 shows
  the plum background, the lantern (yellow ring, orange centre) in the middle and
  LANTERN in yellow below it; the WAV is 44.1 kHz 16-bit mono;
- `build` then `run` of the ROM gives a byte-identical PNG;
- `disasm` (source lines interleaved, globals named), `sheet` (sprite grid, map
  panel, palette strip — picture opened), `new` → `check` → `run` (picture opened: the
  walled room, the title, the bug where the input left it);
- a 3,600-tick run of the starter cart with a nine-step input script, `--watch` and
  `--wav`: no fault, 3,600 frames, 1.8 s;
- fault reports from a cart and from the ROM built from it (BOUNDS, DIV_ZERO, runaway
  recursion with the call chain folded to eight lines), a cart that never returns
  from `update` (0 frames, 100% CPU), a slow cart (15 of 60 frames), a cart with no
  code section, a CR LF cart with tabs and a compile error (column and caret right),
  `--save` across two runs, bad usage (exit 2).

### Isomorphic core — `tests/integration/isomorphic.test.js` (4 tests)

- Grep of `src/spec`, `src/asm`, `src/machine`, `src/wick`, `src/cart` (18 modules):
  **no `node:*` import, no `process`, `Buffer`, `window`, `document`, `globalThis`,
  `require`, `Date`, `performance`, timers or `Math.random`.** The only hits of a raw
  grep are a comment in `apu.js`, the object key `node:` in `checker.js` and the word
  "console" inside one of its error messages. The only
  host facilities used are `TextEncoder`/`TextDecoder` (`rom.js`) and `BigInt`
  (`lexer.js`), which browsers have.
- Every import in the core is a relative path to another core module.
- The whole core is run in a child process **after deleting `process`, `Buffer`,
  `global`, `setImmediate` and `clearImmediate` from the global object**: it parses
  and re-serialises the cart, builds it, encodes and decodes the ROM, runs 90 ticks
  with input and sound, compiles a bad program and disassembles. ROM file, frame and
  RAM hashes equal those of an ordinary run.
- Six planted violations (a `Date.now()`, a `window` test, a `node:zlib` import, a
  `Buffer`, an import of `src/host`, a `Math.random()`) were each caught.

Observed along the way, useful for the web: `src/host/headless.js`, `input.js`,
`report.js`, `watch.js` and `sheet.js` also import nothing from Node and ran in the
same stripped process (`runCart`, `toRGBA`, `parseInputScript`, `locate`,
`formatListing`). Only `png.js` needs Node (`node:zlib`). The spec calls `src/host`
Node-only, so nothing tests this.

Also run: the example program of 04-wick.md compiles without warnings; the example
cart of 06-cart.md builds and runs 200 ticks; the header of `docs/games/brief.md`
(`genre`, `poster`, `demo` with its colons) parses, round-trips and its `demo` value
is a valid input script.

## 5. CPU speed

`node scripts/bench.js --ticks 400`, Node 25.2.1, darwin/arm64 (10 cores). **The
computer was heavily loaded throughout** (load average 130–200, section 9), so the
table gives processor time, which load affects little, and the fastest wall-clock
tick. For the full-budget rows the median wall-clock time was within 10% of the
fastest, except the drawing row (43 ms); the 99th percentile was 80–180 ms, which is
waiting, not work.

| Program (every tick executes 500,000 instructions) | cpu ms/tick | fastest wall ms |
|-----------------------------------------------------|------------:|----------------:|
| `JMP` to itself                                     | 2.14 | 1.67 |
| counting loop (locals, add, branch)                 | **1.70** | **1.45** |
| fixed-point math and memory                         | 1.77 | 1.57 |
| call and return                                     | 1.81 | 1.59 |
| math syscalls (`sin`, `abs`, `rnd`, `max`)          | 3.29 | 2.83 |
| compiled Wick: structs, refs, bounds checks         | 1.84 | 1.65 |
| compiled Wick: nothing but drawing through the Gpu  | 9.69 | 8.17 |
| counting loop with a breakpoint armed               | 2.88 | 2.47 |
| `examples/hello.lantern`, a whole frame (44 cycles) | 0.04 | 0.02 |

**A full-budget tick of ordinary compiled code costs about 1.7 ms** (3.4 ns per
instruction), inside the "< 5 ms" aim of 07-interfaces.md §1. I could not measure on
an idle computer; the machine's author reported about 1.5 ms.

The drawing row is 258 complete redraws of a busy screen in one tick (a clear, 40
discs, 24 sprites, 16 lines and two lines of text each), which no game does; it is there to show where the time goes when it is not the CPU. See the next
section for what happens when a program does only that.

## 6. Open issues

1. **A tick is not bounded in time, only in instructions.** 01-machine.md §2: "Every
   instruction costs exactly 1 cycle, syscalls included." A program that spends its
   budget on large syscalls keeps the host inside `tick()` far longer than a frame.
   Processor time for one full-budget tick of `loop { <call> }`, measured:

   | Call in the loop | per tick |
   |---|---:|
   | `tiles(0, 0, 0, 0, 24, 16)` | 5.1 s |
   | `sprite(0, 0, 0, 0, 24, 16)` | 2.3 s |
   | `memcpy(1, 0, 65536)` (wraps) | 0.38 s (9.2 s before this pass) |
   | `disc(96, 64, 120, 3)` | 0.24 s |
   | `print(<32 characters>, …)` | 0.22 s |
   | `ring(96, 64, 60, 3)` | 0.20 s |
   | `fill(0, 0, 192, 128, 3)` | 0.19 s |
   | `line(0, 0, 191, 127, 3)` | 0.08 s |
   | `memset` / `memcpy` of 32 KB | 0.06 s |
   | `clear(3)` | 0.03 s |

   (Two ticks each, cold; the size of the numbers is the point.) A finished game is
   nowhere near this: one full-screen `tiles` call costs about 0.1 ms (5.1 s for the
   50,000 calls that fit in a tick). But a cart with
   a bug (a draw call inside a loop that does not end) freezes a browser tab for
   seconds per tick, and `tick()` cannot be interrupted. It also means 07 §1's "must
   comfortably run 500,000 instructions in well under 16 ms" cannot hold for every
   program. Nothing in the core can fix this without changing the cycle rule. See
   question A1.
2. **Hanging notes** (03-audio §3–4, the apu area's reading R4): `music(n)` over a
   playing song leaves the old song's notes ringing on channels the new song does not
   use, and a pattern cut short by the row duration gets no note-off. Implemented as
   the text says. **Until decided, carts should call `music()` and then `music(n)` to
   change songs, and give every pattern in an order row the same duration.**
3. **The ROM checksum does not cover the header** (06-cart §4): a damaged entry
   address or section count decodes without complaint. Implemented as written.
4. **`atan2` may differ by 1/65536 of a turn between JavaScript engines** when the true
   value sits within a rounding error of a boundary (`Math.atan2` need not be
   correctly rounded). `sin`, `cos` and `sqrt` cannot differ. Not observed, only
   possible.
5. **Timing-sensitive tests on a busy computer.** The browser-harness tests
   (`tests/unit/browser/`, which start real Chrome) failed five tests in one of the
   host area's full runs under load. They passed in all four of my full runs under
   the same load. The graphics speed guards are single measurements with loose limits
   (2,500 ms and 500 ms) and did not fail.
6. **Nobody has listened to the sound.** All audio evidence is numeric: registers,
   sample-by-sample equality, WAV headers.
7. **Nothing in the core has run in a real browser in this pass.** The host area ran
   machine and cart modules in headless Chrome once; this pass ran the core without
   Node's globals, which is evidence, not the same thing.
8. `docs/games/brief.md` tells game makers to read `docs/gamedev-guide.md`, which does
   not exist yet.
9. A caller-visible change from the cart area that is easy to miss: `serializeCart`
   now writes a code line ending in `\r` back with its `\r`. An editor that puts
   CR LF text into `cart.code` will save `\r\r\n`. **Normalise line ends to `\n`
   before assigning `cart.code`.**

## 7. Questions for the architect

Each has a reading in place and tests that pin it; none blocks anything. Grouped by
document, most consequential first within each group.

### A. 01-machine.md

1. **Should heavy syscalls cost more than one cycle?** (Issue 1.) For example a
   charge of one extra cycle per 64 bytes or pixels touched would bound a tick near
   the cost of plain code and stay deterministic. It changes timing for every cart,
   so it is a decision for now or never.
2. §2: is a faulting instruction counted in `cycles`, and what does it leave behind?
   Settled as: not counted, operands still on the stack, no frame pushed, `cpu.pc` on
   it. `HALT` is counted.
3. §2: `RET` at entry level with `SP = 0` ("pop v" versus "SP is reset to 0"): settled
   as `STACK_UNDERFLOW`. `CALL` with `nargs > SP`: `STACK_UNDERFLOW`, no frame.
   `RET` into a full stack (`FP = 4096`): `STACK_OVERFLOW`.
4. §2: the faults are not ranked when two apply to one instruction. Machine and
   reference model agree wherever tests reach (underflow before `DIV_ZERO`,
   `BAD_SYSCALL` before underflow, a cut-off instruction is `BAD_PC` before anything).
5. §2: an instruction cut off by the end of the ROM is `BAD_PC` at its opcode;
   `cpu.pc` between entries is unspecified (left on the final `RET`).
6. §3 step 3: when the budget ends exactly on the `RET` that ends an entry, the next
   entry or the present waits for the next tick (an `init` of exactly 500,000 cycles
   presents on tick 2). The other reading is defensible.
7. §3 step 4 says the sound chip advances every tick; `tick()` on a **paused** machine
   does nothing, sound included. Kept: a paused machine is a debugger state.
8. §5: `ceil` and `round` wrap at the top of the range (`ceil(32767.5)` = −32768).
   Tested; the compiler does not fold these calls, so there is nothing to keep in
   step.
9. §5: `atan2` needs an integer algorithm if it must be bit-exact across engines
   (issue 4).
10. §1/05: only the value 0 is a null string; `0x10000` is the string at address 0.

### B. 02-graphics.md

1. §1 "Coordinate arguments are clamped": settled as every `coord` parameter in
   `isa.js`, so `w`, `h` of `fill`/`rect` and `r` of `disc`/`ring` too; `int`
   parameters (all of `clip`, `sprite` w/h, `tiles` mx/my/w/h/mask) are not.
2. §4: `tiles()` cells are not clamped a second time (they keep their 8-pixel spacing
   past 32767). §5: `print` returns clamped `x` + 6 per character, never clamped again.
3. Suggested wording for all three is at the end of `notes/issues/gpu-reconcile.md`.

### C. 03-audio.md

1. **Hanging notes** (issue 2): should starting a song stop the old one first, and
   should an emptied music slot send a note-off? A three-line change if yes.
2. §3 mirror bytes 2–3 above 65,535 Hz: settled as 65535 (saturate), because wrapping
   would put the last bits of the host's `pow()` into RAM. Needs one sentence.
3. §3: the end-of-pattern note-off lands on the pattern's last tick, so with
   `release = 0` the last row loses a tick and a one-row speed-1 pattern is silent.
   Sound effects want `release ≥ 1`. Worth stating.
4. §3: a song that starts or loops past its `end` row walks upward until it meets an
   empty row. Literal, pinned, surprising.
5. §5: the 12.5% and 25% pulses carry a DC offset as defined (+1/−1). Zero-mean
   pulses would sound cleaner and contradict the text.
6. Unspecified and pinned only by unit tests: out-of-range bytes (sustain > 15,
   length > 32, notes 98–255, order entries 48–254, wave > 5), `MUSIC_ROW` while no
   song plays, instrument data read live rather than latched, `render()` with a bad
   sample rate (silence).

### D. 04-wick.md and 07 §5 (compiler)

1. 07 §5 `debug.lines` "one per statement start, ascending pc": several statements
   can start at one pc, so pcs repeat; statements compiled away have no entry; there
   are a few extra entries (function header, closing brace, loop test). **A debugger
   must take the last entry at or before a pc, and must not key a map by pc.**
2. §3 "must be declared before use" is applied textually, also inside function bodies,
   so two structs cannot refer to each other through `ref`. A forward declaration or a
   relaxation for `ref` would be needed for linked structures.
3. There is no way to write a null `ref` or `str` (only a zero-initialised variable).
4. §1 fix literals: rounded exactly from the decimal digits, ties up; a literal below
   32768 whose raw value would be 2^31 becomes the largest fix.
5. §3: `==`/`!=` on two constant strings is a constant expression (equal literals
   share one address). §3/05 §1: a user function may be named `print_int` etc.
6. Grammar: top-level `const`/`var` need a newline or `;` (the grammar shows none);
   `{` must be on the same line as its statement; no trailing comma in calls.
7. Warnings exist (`W_UNREACHABLE`, `W_UNUSED`, `W_DIV_ZERO`, `W_BOUNDS`,
   `W_OVERFLOW`, `W_TRUNCATED`) though 07 only describes `E_…`.

### E. 06-cart.md and 07 §7

1. §4 CRC (issue 3): include bytes 4–11?
2. §1 "a `\r` before it is ignored": one `\r` only, so `x\r\r\n` is the code line
   `x\r` and is written back as such (issue 9). If "any `\r`s" was meant, two functions
   in `text.js` change.
3. §2 "valid cart object" names two kinds of inexpressible bytes; `validateCart`
   refuses about ten more. The list is in `notes/issues/cart-reconcile.md` F2.
4. §1 `songs`: rows are 0–63, `start` and `end` required, only `loop` optional.
5. §1, not stated and settled: a key twice on one line is an error; the same sprite,
   flag, instrument, pattern or song defined twice is allowed with a warning; no
   comments in the header; a space may not split a map cell; wider gaps between
   tokens are accepted.
6. §2 "extra keys in insertion order" cannot hold for integer-like header keys.
7. §4: `decodeRom` also rejects unknown section ids, overlapping sections, sections
   inside the header and invalid UTF-8; "omits empty sections" means every section.
8. 07 §7: a cart that does not parse is not compiled, so a failed build has errors of
   one stage. `buildCart` results also carry `codeStartLine`, and diagnostics carry
   `cartLine`, `code`, `col`, `section` (additions the tools use).

### F. 07 §1, §8, §9 (machine interface, host, tool)

1. §1 `step()`: settled in detail (`notes/issues/machine-reconcile.md` A3–A7): it
   does pending firmware work first, latches with the last tick's buttons, presents
   on the step that runs a frame's last instruction, never steps the sound chip, and
   returns true on the step that halts or faults. `resume()` skips only the
   instruction the machine is suspended at.
2. §1 `onTrace`: still called past the 10,000-entry limit; exceptions from it are
   swallowed; it must not call `load`, `reset`, `tick` or `step`. The interface
   should say so.
3. §1: `front` and `frontPalette` are new arrays at every present. **A host must read
   `machine.front` again after each presented tick, not cache it.**
4. §8: **shot `n` is the screen after `n` ticks** (0 is the blank boot screen), while
   input-script ticks are 0-based, so a token `30:A` first shows in shot 31. Whoever
   renders `poster: N` should use the same reading.
5. §8: `runCart` throws `CartBuildError` for a cart that does not build, and keeps
   ticking after a fault. Input-script ticks must increase; a lone CR ends a line.
6. §9 additions beyond the option list, all optional: `run --save FILE` (battery
   file), `--watch`, `--trace-ticks`; `sheet --scale/--no-map`; `new --title/--author/
   --force`. Exit codes 0 / 1 / 2. Say if `--save` should come out.
7. 07 §1 does not list `machine.gpu`; it exists and the tests use it.

## 8. For whoever builds on the core next

- Changing songs: `music()` then `music(n)`. Sound effects: `release ≥ 1`.
- Reading the screen: `machine.front` after each tick that reports `presented`.
- Source positions: `locate()` in `src/host/report.js` does the pc → line lookup the
  right way (last entry at or before the pc, inside the function). Cart-file line =
  code line + `codeStartLine` − 1.
- Cart text from an editor: `\n` line ends before it goes into `cart.code`.
- Screenshots and posters: shot `n` is after `n` ticks.
- The frame budget: `summary.cpu` from `lantern run` (percent of 500,000 cycles) is
  the profiler; `frames` below `ticks` means lag.
- Speed: `npm run bench`.

## 9. The computer during this pass

43 `node` test processes from earlier mutation runs were still running, orphaned
(parent process 1), each in an endless loop, for 45 to 95 minutes when I looked: they
run test files inside `out/cart-reconcile/mut1`, `mut3`, `mut4` and
`out/gpu-reconcile/mut/w1`, `w5` (mutants that loop forever, whose runner was killed
without its children). They kept the load average between 130 and 200 on 10 cores.
That is what made the timing test fail and why every wall-clock number here is noisy.
I did not start them, so I left them running. To see them:

```bash
ps -Ao pid,ppid,etime,command | grep -E "[n]ode .*--v8-pool-size" | awk '$2 == 1'
```

Mutation harnesses should run each mutant in one process (`--test-isolation=none`)
with a hard kill, as `out/integrate/mutate.mjs` does, so that nothing can be left
behind.

## 10. Not done

- No measurement on an idle computer (section 9).
- No run of the core in a real browser, and no listening test (issues 6 and 7).
- The five browser-harness failures the host area saw under load were not reproduced
  and not investigated further.
- The 48-mutant check of the integration tests and the six planted isomorphism
  violations were run by hand from scratch scripts; they are not part of the suite.
- `web/`, `games/` and `tests/unit/web/` were being written by other agents during
  this pass; I did not read, run in isolation, or change any of it.
