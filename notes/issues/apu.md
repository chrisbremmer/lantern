# APU — spec notes (src/machine/apu.js)

> **Read `apu-reconcile.md` with this file.** These are the author's notes from before the two
> sides were reconciled. Where `apu-reconcile.md` says something different, it is
> the current word. The open questions from every area are collected in
> `notes/core-report.md`.

Places where `docs/spec/03-audio.md` left room, and what the sound chip does. Nothing
here contradicts the spec text; the first section is the one worth a decision.

## Looks wrong: notes can hang across order rows and song changes

The spec sends a note-off only when a pattern "has played all its rows", when the song
stops, and from `silence()`. Entering an order row just loads or empties slots. So:

- a pattern longer than the row duration (which comes from the lowest-numbered channel)
  is cut without a note-off; if the next row has `--` on that channel the note sustains
  until the song stops or loops back to a row that plays that channel;
- `music(n)` while another song plays leaves the old song's notes ringing on every
  channel the new song does not use.

Implemented literally (a note-off there would be invented behaviour, and the
independent model in `tests/spec/audio/model.js` reads it the same way). Composers
should give every pattern in an order row the same duration; games switching songs
should call `music()` first and then `music(n)`. Suggested spec fix: "a music slot that
is emptied while it still holds a pattern sends its voice a note-off (unless sfx is
busy)".

## Readings chosen

| Where | Question | What the chip does |
|-------|----------|--------------------|
| §2 note-off | What is "the current envelope value"? | The envelope formula at the voice's current `age` (what step 3 would output this tick), not last tick's output. |
| §3 mirror byte 5 | Does a row with no note, or a music row suppressed by sfx, count as "applied"? | Yes: the byte is the row the audible slot most recently reached. 0 for an empty or just-loaded slot. |
| §3 order rows | When does the song move on? | In the same tick in which the duration elapses: after tick `duration − 1` of a row, `MUSIC_ROW` and mirror byte 4 already show the next row (row 0, no event yet). A song with `loop = 0xFF` shows `MUSIC_SONG = 0xFF` from that tick. |
| §3 `MUSIC_ROW` | Value when no song plays? | Left at its last value (0 after reset). |
| §4 `music(n)` | When are the registers written? | Slots are loaded and `MUSIC_SONG`/`MUSIC_ROW` written at the call, so a `peek` straight after sees the new song; events start with the tick's APU step as specified. A start row with no playable pattern stops the song at the call. |
| §4 `play` | Empty pattern (length 0)? | Does nothing at all: it does not take a channel or replace a running sfx. |
| §4 `play` | Is the replaced sfx's voice released? | No; the new pattern's events take over. |
| §4 `silence` | Note-off when the sfx slot was already empty? | Yes, as written: `silence()` also releases a music note on that channel (the music carries on with its next note). |
| §3 mirror bytes 2–3 | Frequency above 65535 Hz (large upward sweep)? | The low 16 bits of the rounded value, i.e. it wraps. |
| §7-interfaces `voices` | What are `age` and `freq`? | `age` is the state variable, so it reads 1 after the trigger tick. `freq` is the exact frequency in Hz (130.81…, not 131); it can become `Infinity` after ~30 s of a maximal upward sweep. |

## Out-of-range bytes (anything can be poked into RAM)

- `sustain` above 15 counts as 15; pattern `length` above 32 as 32.
- Order entries 48–254 count as "none". Order rows 64 and up hold no patterns, so a song
  that walks or loops there stops (it never reads the song table as order data).
- Note bytes 98–255 are not events. `wave` above 5 is mirrored as it is and synthesised
  as a square.
- Instrument, pattern, order and song bytes are read live each tick; the row duration is
  fixed when the row is entered.

## Consequences of the spec that surprised me

- The note-off at the end of a pattern lands on the pattern's last tick. A one-row,
  speed-1 pattern with `release = 0` is therefore silent, and with `release = 0` the last
  row of any pattern loses its final tick.
- A song's notes can never tie across an order row except by the hanging-note route above.

## Synthesiser choices (§5 says sample values are not contractual)

- Wave shapes and gain are exactly the spec's (pulses sit at +1 / −1, each voice is
  `wave × level / 255 × 0.25`, voices add), so the mix cannot exceed ±1 and there is no
  limiter; a final clamp only guards against rounding.
- Pulse and saw edges are band-limited (polyBLEP, no overshoot); noise is averaged over
  each output sample. About 8–14 dB less aliasing on high notes than the naive shapes.
- Level ramps linearly from the previous call's value over at most one tick of samples;
  pitch glides the same way within a held note (sweep, vibrato) and jumps on a new note.
  A change of waveform crossfades. A voice that just became inactive fades over one
  buffer, so exact silence comes one `render` call after the mirror shows it inactive.
- `reset()` cuts the output dead (no fade).

### Worth a spec decision: narrow pulses carry DC

The spec's 12.5 % and 25 % pulses average −0.75 and −0.5, so each such note shifts the
whole signal by up to 0.19 while it sounds. The level ramp turns that into a 1/60 s
slide rather than a step, but it is still a low-frequency bump at every note start and
end (judged from the numbers; nobody has listened to it yet). Zero-mean pulses (12.5 %: +1.75 / −0.25,
same swing) remove it completely; I built that first and took it out because it
contradicts "+1 for the duty fraction of the cycle, −1 for the rest" and
`tests/spec/audio/render.test.js` pins the plateaus to ±0.25. If the architect prefers
the cleaner sound, the change is one line in `mixVoice` plus a limiter.
