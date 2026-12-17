# Audio spec tests (tests/spec/audio) — notes

> **Read `apu-reconcile.md` with this file.** These are the author's notes from before the two
> sides were reconciled. Where `apu-reconcile.md` says something different, it is
> the current word. The open questions from every area are collected in
> `notes/core-report.md`.

Black-box tests for `Apu`, written from `docs/spec/03-audio.md` without reading
`src/machine/apu.js`. `LANTERN_AUDIO_SELFTEST=1` runs them against the tests' own
reference model (`model.js`) instead of the chip.

## Where 03-audio.md leaves room, and what the tests assume

| # | Where | Question | Assumed |
|---|-------|----------|---------|
| R1 | §2 note-off | What is "the current envelope value" for `relStart`? | The envelope formula at the voice's current `age` when the note-off arrives (so a note triggered and released in one tick releases from the age-0 value). |
| R2 | §3 mirror byte 5 | Is a row with note 0, or a music row suppressed by sfx, "applied"? | Yes: the row whose tick-0 step ran most recently in the audible slot; 0 for an empty or freshly loaded slot. |
| R3 | §3 | When does a finished pattern free its slot, and when does the song move on? | During tick `speed × length − 1`, as the step-by-step text says. The mirror written on that tick already shows the slot empty / the next order row loaded, and a note in the last row with `release = 0` loses its last tick. |
| R4 | §3–4 | Does replacing or emptying a slot release the voice (cut pattern, `music(n)` over a playing song, `play` over a sounding channel)? | No: only "played all its rows", a song stop and `silence()` send note-offs. A cut pattern's note rings on if the next order row has nothing for the channel. |
| R5 | §4 `play` | `play` of a pattern with length 0? | Nothing at all (no channel taken, nothing replaced). Only "nothing audible, slot not busy after the tick" is asserted outside the literal fuzz. |
| R6 | §4 `silence` | Note-off when the sfx slot was already empty? | Yes, as written, so it also releases a music note on that channel. |

Tests that depend on R4 or R6 say so in their names. The generated scenarios come in a
"safe" flavour that cannot tell R4–R6 apart (checked by `teeth.test.js`) and a "literal"
one that can.

Not specified, so not asserted: `MUSIC_ROW` while no song plays; the mirror frequency
above 65,535 Hz; bytes outside their documented ranges (wave > 5, sustain > 15,
length > 32, notes 98–255, order entries 48–254); `age`/`released` of an inactive voice;
whether instrument data is latched at the trigger or read live; whether `voices[].freq`
is rounded (either passes).

Asserted although the spec is silent, because nothing else is reasonable: `reset()`
leaves `MUSIC_SONG` = `0xFF` before the first tick; a voice's `instrument` is 0 after
reset; `reset()` and `tick()` write no RAM outside `0x7160–0x7181`.

## Failing against the current chip (4 tests, all in render.test.js)

`pulse 12.5%` and `pulse 25%`: "one voice peaks at about 0.25 × level / 255" and "the
high level is +1 and the low level is −1". §5 says a pulse is +1 for the duty fraction
and −1 for the rest; the chip renders zero-mean pulses (+1.75 / −0.25 and +1.5 / −0.5),
so one full-level 12.5 % voice peaks at 0.4375 instead of 0.25. `notes/issues/apu.md`
records this as a deliberate choice. Either §5 should allow it or the chip should change;
the expectations were left as the spec states them.

Related, not asserted: the chip bends the mix above ±0.9 (four in-phase full squares
give ±0.976, not ±1.0). §5 describes a plain sum.
