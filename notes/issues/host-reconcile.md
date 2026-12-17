# Host area — reconcile notes

Area: `src/host/`, `src/cli/lantern.js`, `scripts/serve.js`, `tests/unit/host/`.
There was no independent test writer for this area, so there were no two readings of the
spec to bring together: the implementer's 135 tests all passed on the first run. The work
here was a second reading of the code against `docs/spec/07-interfaces.md` §8–9, tests
written from first principles, and an end-to-end pass over the real stack.

The readings of the spec that the tools rely on are listed in `notes/issues/host.md`;
I checked each against the spec text and kept them all. The one that other areas are
most likely to trip over:

- **Shot `n` is the screen after `n` ticks have run** (§8 does not say). It is the only
  reading under which the commands the project itself documents work:
  `--ticks 120 --shot 60` (CLAUDE.md) and `--ticks 120 --shot 120`. Input-script ticks
  stay 0-based as §8 says ("from that tick (0-based)"), so a token `30:A` is first seen
  by the 31st tick and first visible in shot 31. A `poster: 240` header
  (`docs/games/brief.md`) should be read the same way by whoever renders thumbnails:
  the frame after 240 ticks, i.e. `runCart(cart, { ticks: 240, shots: [240] })`.

## What changed

| File | Change | Deciding text |
|------|--------|---------------|
| `src/host/input.js` | A lone CR now ends a line (as LF and CR LF do). Before, `# note\r0:A\r5:B` was read as one long comment and the script silently held nothing. | §8: "whitespace-separated tokens … Lines starting with `#` are comments." A CR is whitespace; a comment must not swallow the lines after it. |
| `src/host/headless.js` | `runCart(source, null)` is treated like no options instead of throwing a `TypeError` from inside. | §8 gives every option a default. |
| `scripts/serve.js` | A missing `/favicon.ico` is answered `204 No Content` instead of 404. Seen in a real browser: every page load logged a console error for the icon the browser asks for by itself. | `docs/browser-harness.md`: "A missing `/favicon.ico` is answered with 204 so it never counts as an error", and the harness promises to behave "as on the plain dev server". |
| `scripts/serve.js` | The 301 for a folder without its trailing slash escapes each path segment fully, so a `#` or `?` in a folder name survives the redirect. | — (plain HTTP correctness) |
| `src/cli/lantern.js` | New `run --save FILE`: save memory is read from the file if it exists (it must be exactly 64 bytes) and written back after the run; the summary gains `save` (the 16 slots). | §1: "The machine persists nothing itself: the host reads ram `0x7190–0x71CF` to save." Without it the command-line host could not carry a best score from one run to the next, which `docs/games/brief.md` asks every game to do and every playtester to check. An addition, like `--watch`; nothing in §9 changes. |

## Tests added (`tests/unit/host/`)

- `endtoend.test.js` (new, 8 tests): runs the tool as a real process and checks what it
  wrote without using the host's own helpers. A PNG reader written from the PNG format
  (chunk CRCs via `node:zlib`, all five filters) compares every pixel of a screenshot
  with a `Machine` ticked by hand; the spec's example input script
  `0:- 30:RIGHT 90:RIGHT+A 96:RIGHT 200:-` is checked tick by tick in the button
  registers; a WAV is parsed field by field and compared sample by sample with
  `apu.render` called once per tick; `check` output is matched against
  `file:line:col: CODE message` and the column is checked to sit on the mistake.
  Three deliberate mutants (screenshots one tick late, sound rendered before the tick,
  1-based input ticks) each made these tests fail; the mutants were then removed.
- `input.test.js`: lone-CR line ends; a `#` in the middle of a line is not a comment.
- `headless.test.js`: the result shape of §8 with no / `null` / empty options; shots
  that the run never reaches are absent.
- `serve.test.js`: favicon 204 (and a real one still served); redirect escaping.
- `cli.test.js`: `--save` across two runs, a hand-edited battery file, a bad file.

## Verified by hand on the real stack

- `run examples/hello.lantern --ticks 120 --shot 0,1,60,120 --wav … --keys … --watch t`:
  exit 0, 120 frames. Opened the PNGs: 576 × 384, plum background, the lantern sprite in
  the middle, `LANTERN` in yellow below it; shot 0 is the blank boot screen.
- `check` on carts with deliberate mistakes (compile errors; a short sprite block; CRLF
  with tabs): `file:line:col: CODE message` with the source line and a caret under the
  mistake, exit 1. A cart with only a warning: exit 0.
- `build` → `.rom`; running the ROM gives a byte-identical screenshot; a truncated ROM is
  refused with the CRC message.
- `disasm` on a cart and on a ROM assembled by hand with no debug info.
- `sheet` on hello and on the starter cart: opened both pictures (numbered 16 × 16 grid,
  the map panel with tile coordinates, the palette strip).
- `new` → `check` → `run --input file --shot-every 200 --watch px,py,steps --wav …`:
  opened the screenshot (walled room, title, the lantern stopped against the wall).
- A faulting cart, and the ROM built from it: the report names the fault, the cart
  line with a caret, the function and its caller; exit 1; later shots show the last
  frame. A hand-assembled ROM that executes `HALT`: state `halted`, exit 0.
- `scripts/serve.js` in a real headless Chrome (through `scripts/browser.js`, pointed at
  a `serve.js` instance on a free port): a page under `out/` imported
  `src/machine/machine.js` and `src/cart/build.js` as ES modules, fetched
  `examples/hello.lantern`, ran 120 ticks and painted a canvas. All 18 requests were
  200; the frame's hash equals the one `runCart` gives in Node; I opened the screenshot.
  The repository has no `index.html` yet, so the app itself could not be loaded.

## Other areas

- The cart-parser problem written up at the end of `notes/issues/host.md` (an indented
  `== map ==` inside the code section ended the code) no longer reproduces: fixed by the
  cart area in commit `94b5e95`. `lantern check` on that reproduction now prints `ok`.
- No new cross-area bugs found.

## Not done

- The WAV files were checked by format and sample values, not listened to.
- `serve.js` was not tried against the finished web app (it does not exist yet).
