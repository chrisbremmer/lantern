# Host tools (`src/host/`, `src/cli/lantern.js`, `scripts/serve.js`) — spec notes

Places where `docs/spec/07-interfaces.md` §8–9 left room, and what the tools do. Nothing
here contradicts the spec text. Each reading is covered by a test in `tests/unit/host/`.

## Readings chosen

| Where | Question | What the tools do |
|-------|----------|-------------------|
| §8 `runCart` `shots` | Is shot `n` taken before or after tick `n`? | Shot `n` is the front buffer after `n` ticks have run. So `--ticks 120 --shot 120` works (the last frame), and shot 0 is the blank screen at boot. Input scripts stay 0-based as specified: the token `30:A` is first seen by the 31st tick, and so first shows in shot 31. |
| §8 `runCart` | What happens when the cart does not build? | It throws `CartBuildError` (exported from `headless.js`), whose `errors` are `buildCart`'s diagnostics and whose message lists them. The return shape in the spec has no room for build errors. |
| §8 `runCart` | Does it stop at a fault? | No. All `ticks` are run (a faulted machine only advances the sound chip), so shots after the fault show the last frame and a `--wav` has its full length. `faultTick` says when it happened. |
| §8 input script | Tokens out of order, or the same tick twice? | An error (“ticks must increase”). The spec says a token holds “until the next token”, which only has one meaning when they are in order. |
| §8 input script | Letter case; a `1.` prefix? | Button names are accepted in any case, and `1.LEFT` means pad 1. Both are harmless extensions. |
| §8 input script | Comments | A line whose first non-blank character is `#`. A `#` later in a line is not a comment. |
| §9 `run` | Defaults for `--ticks`, `--out`, `--scale` | 60 ticks, or enough to reach the last `--shot` when `--ticks` is not given; `out/shots` (git-ignored); 3. A `--shot` beyond an explicit `--ticks` gets a warning on stderr rather than a silent miss. |
| §9 `run` | Where does each kind of output go? | stdout: trace lines in order, then the JSON summary as the last line. stderr: warnings, the fault report, tool messages. |
| §9 `build`, `sheet` | Is `-o` optional? | Required, as written in the spec; leaving it out is a usage error that shows the full command to type. |
| §9 exit codes | Not specified beyond `check` | 0 success; 1 the cart has errors, the program faulted, or a file could not be read or written; 2 the command line was wrong. `run` exits 1 on a fault. |
| §9 `check` | What about cart-format errors, which have no column or code? | Printed in the same shape with the code `E_CART` (or `W_CART`) that `buildCart` gives them, column 1. Line numbers are always lines of the cart file, not of the code section. Each diagnostic is followed by the source line with a caret. |
| §9 `sheet` | Which palette, and what is “the used part” of the map? | The default palette (palette changes happen at run time). The used part is the bounding box of the non-zero cells; it is drawn up to 4× but shrinks to fit, down to 1× for a full 128 × 64 map. `sheet` only parses the cart, so art can be inspected while the code does not compile. |
| §9 `--wav` | Sample rate | 44,100 Hz; 735 samples per tick. |

## Additions beyond the spec (all optional to use)

- `run --watch a,b.c,d[3].e` prints globals at each screenshot and puts their final
  values in the summary (`docs/games/brief.md` asks for “watched variables”). It reads
  RAM through `rom.debug.globals` / `structs`.
- `run --trace-ticks` prefixes each trace line with the tick it was logged on.
- `run --save FILE` reads save memory from a 64-byte battery file (if it exists) and
  writes it back after the run; the summary then lists the 16 slots as `save`. This is
  the host duty of §1 ("the host reads ram `0x7190–0x71CF` to save") for the command line.
- The summary's `cpu` is the average and peak share of the 500,000-cycle budget, in
  percent, from `machine.cpu.cycles`.
- `runCart` also accepts the bytes of a `.rom` file, takes `sampleRate` (returns
  `audio`), and returns `rom`, `ticks` and `faultTick` besides the specified fields.
- `sheet --scale N`, `sheet --no-map`; `new --title`, `--author`, `--force`.
- `check`, `run`, `disasm` and `sheet` accept a `.rom` wherever they accept a cart (a ROM
  is recognised by its `LNTN` magic, not by its file name).
- `png.js` also exports `decodePNG` and `crc32`, `wav.js` `decodeWAV`; `input.js`
  `formatButtons`. The tests use them, and so can anyone comparing screenshots.

## `scripts/serve.js`

- Binds `127.0.0.1` by default (`--host 0.0.0.0` to reach it from another device).
- Besides refusing `..` (403, even when the path would stay inside the root), it does
  not serve hidden files or folders (`.git`, `.env`, …: 404) and refuses symbolic links
  that lead outside the root.
- A missing `/favicon.ico` is answered 204, as `scripts/browser.js` does, so that the
  browser's own request for it does not put an error in the page's console.
- A folder URL without the trailing slash redirects (301) so that relative URLs in its
  `index.html` resolve inside the folder. A folder without `index.html` is a 404; there
  is no directory listing.

## Seen in another module (not blocking the host tools)

**Resolved**: fixed by the cart area in commit `94b5e95`; the reproduction below now
builds (checked at reconcile time, see `host-reconcile.md`). Kept for the record.

- `src/cart/text.js`: an **indented** look-alike of a section line inside the code
  section ends the code. `06-cart.md` §1 says a section starts with a line of *exactly*
  `== name ==` and that code is taken verbatim, so `   == map ==` inside a block comment
  should stay code. Reproduction (also `tests/spec/cart/structure.test.js`, “an indented
  look-alike is code”):

  ```
  lantern cart v1
  == code ==
  /* layout notes
     == map ==
     the map is 128 x 64 tiles
  */
  fn draw() { }
  ```

  `node src/cli/lantern.js check` on that file reports four `E_CART` errors starting at
  line 4 instead of building it.
