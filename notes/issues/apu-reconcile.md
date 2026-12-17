# APU — reconciliation notes

Reconciling `src/machine/apu.js` (with `tests/unit/apu/`) against the independent
black-box suite in `tests/spec/audio/` and against `docs/spec/03-audio.md`.
This file is the latest word where it disagrees with `notes/issues/apu.md` or
`notes/issues/spec-audio.md`; the two places where it does are marked **supersedes**.

## Where things stood

First run of `tests/unit/apu/*.test.js`, `tests/spec/audio/*.test.js` and
`tests/conformance/cart.test.js`: 295 tests, 295 pass.

The four pulse-wave failures in the test writer's report were gone already: the
implementer had changed the chip to the spec's +1 / −1 pulses and a plain additive mix
(commit `917e4de`) after the test writer's last run. **Supersedes** the section "Failing
against the current chip" in `spec-audio.md`, and its remark about the mix bending above
±0.9: neither is true of the current chip.

## Decided here

### R7 — a frequency that does not fit the mirror is reported as 65535 (was: wrapped)

- **Where:** 03-audio.md §3, status mirror bytes 2–3: "frequency in Hz, rounded,
  unsigned 16-bit". Nothing says what happens above 65,535 Hz, which an upward sweep
  reaches easily (B-8 with sweep +127 is there after 5 ticks).
- **Before:** the chip stored the low 16 bits of the rounded value (the unit test pinned
  that); the spec tests left it unasserted and their model also wrapped.
- **Deciding sentence** (00-overview.md, design principle 1): "Given the same ROM, seed
  and per-tick button inputs, the machine produces the same pixels, the same memory and
  the same sound registers, on every host."
- **Why that decides it:** the frequency is `32.7032 × 2^(p / 192)` in floating point.
  Once it is large, the low 16 bits of the rounded value are simply the last bits of the
  host's `pow()`, which JavaScript engines are not required to agree on. Measured: a
  one-unit-in-the-last-place difference changes the wrapped value from tick 51 (0.8 s)
  for B-8 with sweep +127, from 7 s for a sweep of +16, from 31 s for A-4 with sweep +4.
  The mirror is RAM a program can `peek`, so this could change pixels too. Saturating
  cannot differ between hosts: below 65,535.5 Hz the closest any reachable pitch comes
  to a rounding boundary is 2.6e-8 (relative), eight orders of magnitude more than a
  `pow()` error; the closest vibrato product is 3.3e-4 from a boundary.
- **Changed:** `apu.js` (`_writeMirror`), `tests/spec/audio/model.js` (`_mirrorFreq`,
  reading R7 in its header), `scenario.js` (compares the mirror above 65,000 Hz now
  instead of skipping it), a new last mutant in `mutants.js` (wrapping; caught by the
  generated scenarios and by hand-written tests), three tests in `pitch.test.js`, the
  rewritten test in `tests/unit/apu/voice.test.js` plus two "host independence" tests
  that check the margins above.
- `voices[].freq` is unchanged: the exact value, `Infinity` after a very long sweep.
- **Supersedes** the row "§3 mirror bytes 2–3 … it wraps" in `apu.md` and the "not
  asserted" entry for it in `spec-audio.md`.
- Worth one sentence in the spec: "values above 65,535 are stored as 65,535".

### `render()` with an infinite sample rate

`render(out, Infinity)` returned finite samples but left the oscillator phase `NaN`, so
the voice stayed stuck at −1 in later, valid calls until the note ended. A sample rate
that is not a positive finite number now gives silence and changes nothing (§5 does not
cover bad arguments; this is only hardening). Tests in `tests/unit/apu/render.test.js`.

## Readings both sides already shared — kept, still open for the architect

The implementer and the test writer reached the same readings independently on every
ambiguous point (R1–R6 in `tests/spec/audio/model.js`, the table in `apu.md`). I read
each against the spec again and kept them all. Two deserve a spec decision because
they will surprise people writing games:

1. **Hanging notes (R4).** §3 sends a note-off only when a pattern "has played all its
   rows", when the song stops, and from `silence()`. So a pattern longer than the row
   duration is cut without a note-off, and `music(n)` over a playing song leaves the old
   song's notes ringing on channels the new song does not use. The text supports this
   literally and both authors implemented it, so I did not change it. There is a
   second defensible reading for the `music(n)` case only: starting a song while another
   plays stops the old one, and "Stopping a song empties all music slots and sends a
   note-off to every voice not overridden by sfx". If the architect prefers that, it is
   a three-line change (`music()` calls `_stopSong()` first) plus the tests named
   "(reading R4)". Until then, **for cart authors**: call `music()` and then `music(n)`
   to change songs, and give every pattern in an order row the same duration.
2. **The last tick of a pattern (R3).** The note-off at the end of a pattern lands on
   the pattern's last tick, so with `release = 0` the final row loses one tick and a
   one-row, speed-1 pattern is silent. Sound effects want `release ≥ 1`.

Also kept, and now pinned by a unit test because it is the literal text: "if the
current row is the song's `end`, go to `loop` …; otherwise go to the next row" means a
song that starts or loops *past* its end row walks on upwards until it meets a row with
no patterns. (The cart format does not forbid such songs.)

## Checks made

- `LANTERN_AUDIO_SELFTEST=1` (the spec tests against their own model): 210 of 210.
- The hand-written spec tests against each mutant of `mutants.js` (the test writer had
  only re-run two after closing gaps): all 42 original mutants and the new one fail at
  least one hand-written test. Run by hand with `LANTERN_AUDIO_MUTANT=<n>`, not part of
  the suite; only the generated-scenario kill check (`teeth.test.js`) is automated.
- A line-by-line mutation check of the real chip, in a private copy of the tree:
  single-line changes to `apu.js` (sequencer and synthesiser), each run against both
  suites (the scripts are scratch files under `out/apu-reconcile/`, not part of the
  suite). The first pass found 9 changes that neither suite noticed. Two of those are
  equivalent (`age <= A + D` gives the same value at the boundary; the mirror level of
  an inactive voice is already 0). The other seven now fail a unit test: new notes
  sliding from the old pitch, held notes jumping in pitch, a falling saw, no
  band-limiting on the saw, none on the pulses, no frequency cap above the sample rate,
  and `<` instead of `≠` in the end-row rule. Two more were noticed only by the spec
  tests (attack `<=` when there is no decay; an empty pattern loaded into a music slot)
  and now fail a unit test too.
  Final pass, 81 changes: 58 fail both suites, 21 fail only the unit tests, 2 fail
  nothing (the two equivalent ones). The 21 are all in unspecified or non-contractual
  territory (out-of-range bytes, `MUSIC_ROW` when stopped, registers written at the
  `music()` call, click-free rendering, crossfades, band-limiting), with two
  exceptions where the spec text is exact but the spec tests only look loosely: the
  LFSR taps (the spec tests check noise statistically; a unit test checks the
  recurrence) and the end-row rule for songs that start or loop past their end.
- Machine level (`tests/unit/apu/machine.test.js`): the song keeps time after the CPU
  has faulted, halted, or is stuck in a loop that never presents; full-width 32-bit
  out-of-range arguments to `play`, `music` and `silence` are not masked into range;
  a program can `peek` the mirror.
- `tests/unit/apu/contract.test.js`: `apu.js` imports only `src/spec/memory.js`, touches
  no host globals, clock or randomness; every sequencer field stays an integer in range;
  `reset()` gives exactly the registers and samples of a new chip.

## Still not done

- Nobody has listened to the output. Everything about sound quality is numeric.
- Narrow pulses carry the DC offset the spec's ±1 definition gives them (see `apu.md`).
- The spec tests still do not assert the unspecified cases listed in `spec-audio.md`
  (out-of-range bytes, `MUSIC_ROW` while stopped, live versus latched instrument data).
  The unit tests pin what the chip does for them.
