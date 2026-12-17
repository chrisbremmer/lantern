# 03 — Audio

Four identical channels (0–3). The sound chip (APU) has two halves:

- a **sequencer** that advances once per tick (60 Hz) and is fully deterministic —
  its state is integers and is mirrored into RAM; and
- a **synthesiser** that turns the per-channel state into audio samples for the host.
  It is not bit-exact across hosts and never feeds back into machine state.

## 1. Sound data in RAM (`0x7200–0x7FFF`)

| Address  | Size          | Contents                                   |
|----------|---------------|--------------------------------------------|
| `0x7200` | 16 × 8 = 128  | Instruments                                |
| `0x7280` | 48 × 66 = 3168| Patterns                                   |
| `0x7EE0` | 64 × 4 = 256  | Order list (song rows)                     |
| `0x7FE0` | 8 × 4 = 32    | Songs                                      |

**Instrument** (8 bytes):

| Byte | Field      | Meaning                                                       |
|------|------------|---------------------------------------------------------------|
| 0    | `wave`     | 0 pulse 12.5%, 1 pulse 25%, 2 square (50%), 3 triangle, 4 saw, 5 noise |
| 1    | `attack`   | ticks to rise from 0 to full (0 = instant)                    |
| 2    | `decay`    | ticks to fall from full to the sustain level                  |
| 3    | `sustain`  | sustain level 0–15                                            |
| 4    | `release`  | ticks to fall to silence after note-off (0 = instant)         |
| 5    | `vibrato`  | vibrato depth, in 1/16 semitone                               |
| 6    | `vibspeed` | vibrato speed                                                 |
| 7    | `sweep`    | signed: pitch change per tick, in 1/16 semitone               |

**Pattern** (66 bytes): byte 0 `speed` (ticks per row; 0 is treated as 1), byte 1
`length` (rows, 1–32; 0 means the pattern is empty and plays nothing), then 32 rows of
2 bytes:

- byte 0 `note`: 0 = no event; 1–96 = a pitch (1 = C-1, 13 = C-2, … 46 = A-4 = 440 Hz,
  96 = B-8); 97 = note-off;
- byte 1: high nibble = instrument 0–15, low nibble = volume 0–15.

**Order row** (4 bytes): the pattern number for each of the 4 channels, `0xFF` = none.

**Song** (4 bytes): `start` row, `end` row (inclusive), `loop` row (`0xFF` = stop at the
end instead of looping), 1 reserved byte.

## 2. Voices

Each channel has one **voice**: the note it is currently sounding.

Voice state: `active`, `note`, `instrument`, `volume`, `age` (ticks since the note was
triggered), `released` + `relAge` (ticks since release) + `relStart` (envelope value at
release), `sweepOffset`.

- **Trigger** (note 1–96 with instrument `i`, volume `v`): `active = true`, store note,
  instrument and volume, `age = 0`, `released = false`, `sweepOffset = 0`.
- **Note-off**: if active and not already released: `released = true`, `relAge = 0`,
  `relStart = ` the current envelope value.

Envelope `env` (0–255), from the instrument's `attack A`, `decay D`, `sustain S`
(`S255 = S × 17`), `release R`:

```
if released:
    if relAge >= R: the voice becomes inactive (env = 0)
    else: env = floor(relStart × (R − relAge) / R)
else if age < A:        env = floor(255 × age / A)
else if age < A + D:    env = 255 − floor((255 − S255) × (age − A) / D)
else:                   env = S255
```

`level = floor(volume × env / 15)` (0–255).

Pitch in 1/16 semitone: `p = (note − 1) × 16 + sweepOffset + vib`, where
`vib = round(vibrato × sin(2π × ((age × vibspeed) mod 64) / 64))`.
Frequency in Hz: `f = 32.7032 × 2^(p / 192)`.

## 3. The sequencer tick

Each channel has two **slots**, *music* and *sfx*, each holding a pattern position
(pattern, row, tick-within-row) or nothing. The sfx slot overrides the music slot:
while a channel's sfx slot is busy, music events on that channel are ignored (the music
keeps its place silently).

One APU tick does, in order:

1. **Music** (if a song is playing). For each channel whose music slot holds a pattern:
   if tick-within-row is 0, apply the row's event to the voice (unless the sfx slot is
   busy). Then advance all music positions by one tick. A music slot whose pattern has
   played all its rows becomes empty and its voice gets a note-off (unless sfx is busy).
   When the **row duration** has elapsed, move to the next order row (see below).
2. **Sfx**. For each channel whose sfx slot holds a pattern: if tick-within-row is 0,
   apply the row's event to the voice. Then advance. When the pattern has played all
   its rows the slot becomes empty and the voice gets a note-off.
3. **Voices**. For each active voice: compute `env`, `level` and frequency as above from
   the *current* `age`/`relAge` (this is where a released voice whose `relAge >= R`
   becomes inactive), then `age += 1`, `sweepOffset += sweep`, and if released
   `relAge += 1`. Then write the status mirror of **every** channel, active or not.

"Apply the row's event": note 0 does nothing, 1–96 triggers, 97 is a note-off.

**Pattern positions.** A slot's position is (row, tick-within-row), starting at (0, 0).
"Advance by one tick" means: `tick += 1`; if `tick == speed` then `tick = 0` and
`row += 1`; if `row == length` the pattern has played all its rows. So a pattern lasts
exactly `speed × length` ticks, and row `r`'s event is applied on tick `r × speed`
(counting the tick on which the pattern started as tick 0).

**Order rows.** When the song enters an order row, each channel's music slot is loaded
with that row's pattern (position row 0, tick 0) or emptied if the entry is `0xFF` or
the pattern's length is 0. The row duration is `speed × length` ticks of the pattern on
the **lowest-numbered channel that has one**. If no channel has a pattern, the song
stops. After the duration: if the current row is the song's `end`, go to `loop` (or
stop if `loop` is `0xFF`); otherwise go to the next row. Stopping a song empties all
music slots and sends a note-off to every voice not overridden by sfx.

**Cut patterns.** Whenever a music slot that still holds a pattern is loaded with
another pattern or emptied — on entering an order row, or when `music(n)` starts a song
while one is playing — its voice first gets a note-off (unless the sfx slot of that
channel is busy). A slot whose pattern has already played all its rows is empty and
gets nothing more. So a note never rings on across a song change or past the end of an
order row.

**Worth knowing.** The note-off at the end of a pattern arrives on the pattern's last
tick, so with `release = 0` the last row loses its final tick; sound effects want
`release ≥ 1`. A frequency above 65,535 Hz is mirrored as 65,535.

### Status mirror (`0x7160 + 8 × channel`)

| Byte | Meaning                                                              |
|------|----------------------------------------------------------------------|
| 0    | `wave` of the voice's instrument                                     |
| 1    | `level` (0–255); 0 when the voice is inactive                        |
| 2–3  | frequency in Hz, rounded, unsigned 16-bit (0 when inactive)          |
| 4    | pattern of the audible slot (sfx if busy, else music), `0xFF` = none |
| 5    | row of that slot whose event was most recently applied (0 if none)   |
| 6    | instrument of the voice                                              |
| 7    | bit 0 = voice active, bit 1 = sfx slot busy                          |

`MUSIC_SONG` (`0x7180`) holds the playing song or `0xFF`; `MUSIC_ROW` (`0x7181`) the
current order row.

## 4. Syscalls

- **`play(pattern, channel = -1)`** starts a pattern in a channel's sfx slot from row 0
  (replacing any sfx there). `pattern` outside 0–47 does nothing. `channel = -1` picks
  one automatically: the first of channels 3, 2, 1, 0 whose sfx slot is empty, or 3 if
  all are busy. Other channels outside 0–3 do nothing.
- **`music(song = -1)`**: `song` outside 0–7 stops the music; otherwise the song starts
  at its `start` row (its first events are applied on the next APU tick). If a song
  was playing, its patterns are cut as described under "Cut patterns".
- **`silence(channel = -1)`** empties the sfx slot of the channel (all channels for −1)
  and sends its voice a note-off.

Syscalls made during a tick take effect in that same tick's APU step (the APU step runs
after the CPU).

## 5. Synthesis (host side)

`apu.render(out, sampleRate)` fills `out` (mono, −1 … 1) with the next
`out.length` samples, continuing each channel's oscillator phase from the previous
call. The host calls it once per tick with `sampleRate / 60` samples.

Each active voice contributes `wave(phase) × (level / 255) × 0.25`:

- pulse waves: +1 for the duty fraction of the cycle, −1 for the rest;
- triangle and saw: the usual −1 … 1 shapes;
- noise: a 15-bit LFSR (`bit = (lfsr ^ (lfsr >> 1)) & 1; lfsr = (lfsr >> 1) | (bit << 14)`),
  stepped `f × 8` times per second, output ±1 from bit 0.

Implementations should ramp `level` linearly across the buffer from the previous tick's
value to avoid clicks. Exact sample values are not part of the conformance contract;
the sequencer state and status mirror are.
