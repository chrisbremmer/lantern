# Audio — the spec revision "Cut patterns" (03-audio.md §3–4)

What changed in `src/machine/apu.js`, `tests/unit/apu/` and `tests/spec/audio/` for the
paragraphs "Cut patterns" and "Worth knowing" and the sentence added to `music()`.
Where this file disagrees with `apu-reconcile.md`, `apu.md` or `spec-audio.md` (their
reading R4 for music slots, their "hanging notes" question, R7 as a reading), this file
is the current word.

## What the chip does now

- `_enterOrderRow` (the one place a music slot is loaded or emptied while a song plays)
  first sends a note-off to the voice of every channel whose music slot still holds a
  pattern, unless that channel's sfx slot is busy. It is reached from the order-row
  change inside `tick()` and from `music(n)`, so both cases of the paragraph are the
  same line of code.
- Nothing else changed. A frequency above 65,535 Hz was already mirrored as 65,535
  (reading R7 of the reconciliation); the spec now says so and the comments and test
  names cite the spec instead of the reading.

Both audio tests of `tests/conformance/revisions.test.js` pass. I checked their
arithmetic against the text and found no disagreement:

- *starting a song over another*: `music(1)` is called by `update` on the sixth tick;
  channel 0's slot still holds its 120-tick pattern, so it is cut; with release 0 the
  voice is inactive in that tick's mirror; channel 1 triggers in the same tick's APU step.
- *a pattern cut short by its order row*: order row 2 lasts 5 × 2 = 10 ticks, so the
  tenth tick cuts channel 1 (release 0: silent at once), ticks 11–20 are order row 3
  with nothing for channel 1, and the 21st tick retriggers both channels in row 2.

## Readings assumed

| # | Where | Question | Assumed |
|---|-------|----------|---------|
| R8 | §3 "loaded with another pattern" | Does a slot that is reloaded with the *same* pattern number count (a row that loops to itself with a pattern longer than the row; `music(n)` of the song that is playing)? | Yes: any load of a slot that still holds a pattern. The paragraph's own summary decides it: "a note never rings on across a song change or past the end of an order row". Reading "another" as "a different number" would let exactly that happen. |
| — | §3 "unless the sfx slot of that channel is busy" | Busy when? | When the cut happens: at the `music(n)` call, or in the music step of the tick that changes the order row (which runs before the sfx step). So `play(p, ch)` followed by `music(n)` in one `update` shields the voice and `music(n)` followed by `play(p, ch)` does not. Only visible when the sound effect starts with an empty row. |
| — | §3 "emptied" | Order entries 48–254 (not documented) | They empty the slot like `0xFF`, as before, and a pattern that was in it is cut. Unit test only. |

Not a reading, but worth knowing because the text does not spell it out:

- A slot that was loaded on the last tick of an order row and is replaced by `music(n)`
  before it ran "still holds a pattern", so it is cut. Nothing can be heard of that: its
  voice was released when the pattern before it ended or was cut.
- A note whose row falls on the last tick of an order row, in a pattern longer than the
  row, is triggered and cut in the same tick. It is released from its age-0 envelope:
  with an attack above 0 that is silence.

## "No second note-off" cannot be observed

The paragraph says a slot whose pattern already played all its rows "gets nothing
more". That is true of the chip (it only cuts slots that hold a pattern), but no
test can tell it from a chip that sends a note-off for every channel on entering an
order row:

- every way of emptying a slot sends the note-off itself, or leaves it to the other
  slot (a played-out or cut music pattern, a song stop: unless sfx is busy, and then the
  sfx sends it when it ends or is silenced; a played-out sfx, `silence()`: always);
- so a channel whose music and sfx slots are both empty never has an unreleased voice,
  and §2 ignores a note-off for a voice that is already released or inactive.

Checked three ways: the model mutant that did exactly that ("entering an order row
releases every music voice", the old mutant 40) is no longer caught by any of the 120
generated scenarios, the same change made to `apu.js` in a private copy fails no test
in either suite, and the argument above. The mutant was replaced. What the tests do pin
for that corner:

- a slot that finished exactly on the row boundary: one release, starting on that tick,
  from the envelope of that tick (so "skip the end-of-pattern note-off and let the cut
  do it" is caught);
- a slot that finished earlier in the row: its release runs through the boundary
  undisturbed (a chip that *restarts* the release there is caught; that is the new last
  mutant).

## Tests

`tests/spec/audio/` (black box, also run against the reference model):

- `model.js`: `_enterRow` cuts through a new `_cut(ch, next)`; R4 now only says that
  `play()` over a busy sfx slot sends no note-off; R7 is spec text; R8 added.
- `music.test.js`: "a cut pattern gets no note-off … (reading R4)" became "a cut
  pattern gets a note-off on the last tick of its order row"; "music() switches to
  another song" also checks the release.
- `cut.test.js` (new, 20 tests): cut by the next pattern and retrigger on the next tick;
  release 0; next pattern starting with empty rows; a row looping to itself (R8); a note
  triggered on the tick of the cut; the slot that finished on the boundary; the slot
  that finished earlier; a voice already released by a note-off row; a cut under a busy
  sfx (slot emptied, slot reloaded, and tick-for-tick equality with the sfx played
  alone); `music(n)` over another song; over an sfx; `play()` before and after
  `music(n)`; `music(n)` of the same song (equal to a fresh start, apart from the old
  note fading through a channel's leading empty rows); right after a row change; with
  nothing playing; onto an empty start row.
- `patterns.test.js`: one test for the first sentence of "Worth knowing" (release 0
  loses the last tick, release 1 does not).
- `scenario.js`: cut patterns and `music(n)` over a playing song moved from the
  "literal" scripts into the "safe" ones, since the spec now pins them down. In the 60
  safe scenarios that is 4,068 cuts (2,420 at row changes, 1,648 from `music(n)`; 981 of
  them under a busy sfx), 905 songs started over a playing one, 108 of those the same
  song. "Literal" keeps R4–R6.
- `mutants.js`: 52 mutants (was 43). The equivalent mutant above was replaced in place
  by "a cut pattern gets no note-off"; nine more at the end: no cut from `music(n)`, no
  cut at row changes, a cut that reaches a voice under sfx, cut only when emptied, cut
  only when reloaded, no cut for the same pattern number, the note-off a tick late, the
  note-off after the new pattern's first event, a second note-off that restarts the
  release. All ten are caught by the safe scenarios (`teeth.test.js`) and each fails at
  least two tests of `cut.test.js`.
- `pitch.test.js`: the three 65,535 tests kept, renamed from "(reading R7)" to the
  spec's wording.

`tests/unit/apu/`:

- `song.test.js`: the two tests that pinned ringing notes now expect the release.
- `cut.test.js` (new, 8 tests): `relStart`/`relAge` of cut voices and of slots that had
  finished; `music(n)` taking effect at the call; every voice field untouched under a
  busy sfx; empty patterns and out-of-range entries; cut followed by a song stop; a
  note-off row before the cut; no click in `render()` when release 0 cuts two notes.
- `machine.test.js`: two tests driven from assembly: `music(n)` cuts in the same tick's
  APU step; `play()` then `music(n)` against `music(n)` then `play()` in one `update`.

Checks made by hand (not part of the suite):

- `LANTERN_AUDIO_SELFTEST=1`: the 240 spec tests pass against the model.
- Each of the 52 mutants fails at least one hand-written spec test (run without
  `render.test.js` and the generated scenarios).
- Seven single-line changes to the cut in a private copy of `apu.js` (no cut; ignore
  sfx; only empty slots; only under sfx; only at row changes; only from `music(n)`;
  every channel): the first six fail the unit tests, the hand-written spec tests and the
  generated scenarios; the seventh is the equivalent one described above.

## Found on the way

- `LANTERN_AUDIO_MUTANT=9` ("the sweep is an unsigned byte") never finished
  `render.test.js`: the model's own `render()` looped for ever on a frequency that had
  run away. The model now caps the phase step at four cycles per sample. Self-test
  only; the real chip was never affected.

## For other areas

- `notes/core-report.md` (issue 2, question C.1 and the cart-author advice "call
  `music()` and then `music(n)` to change songs") and `apu-reconcile.md` ("Hanging
  notes") describe the old behaviour. Not my files. The advice is harmless but no
  longer needed.
- For people writing music: a note can no longer be held across an order row. A drone
  has to be retriggered by each row's pattern, and with `release = 0` there is one
  silent tick at every row change (the same last-tick effect "Worth knowing" describes).
  A pattern longer than its row's lead is cut, with a note-off, every time.
- `play()` replacing a busy sfx slot still sends no note-off (the paragraph is about
  music slots). If that should change too, it is one line and the test named
  "(reading R4)" in `sfx.test.js`.
