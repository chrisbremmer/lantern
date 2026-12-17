# Sound chip

Lantern has four sound channels, numbered 0 to 3, all alike. Each can play one note at
a time. Sound is built in three layers, all edited on the studio's Sound tab and stored
in the cart:

- an **instrument** says what a note sounds like;
- a **pattern** is a short sequence of notes, up to 32 rows;
- a **song** arranges patterns on the four channels, one after another.

A program starts them with `play()` (a pattern, as a sound effect) and `music()` (a
song). The sound chip steps 60 times a second, once per tick, however busy the CPU is.

## Instruments

There are 16 instruments, numbered 0 to 15. Each is eight numbers:

| Setting | Range | Meaning |
|---|---|---|
| `wave` | 0–5 | The waveform: 0 pulse 12.5%, 1 pulse 25%, 2 square, 3 triangle, 4 saw, 5 noise |
| `attack` | 0–255 | Ticks to rise from silence to full volume (0 is instant) |
| `decay` | 0–255 | Ticks to fall from full volume to the sustain level |
| `sustain` | 0–15 | The level the note holds at until it is released |
| `release` | 0–255 | Ticks to fall to silence after the note is released (0 is instant) |
| `vibrato` | 0–255 | Depth of the pitch wobble, in sixteenths of a semitone |
| `vibspeed` | 0–255 | Speed of the wobble |
| `sweep` | −128–127 | Pitch change per tick, in sixteenths of a semitone; negative falls |

The pulse and square waves are the classic chip sounds, thinner as the pulse gets
narrower. Triangle is soft, saw is buzzy, and noise is for drums, explosions and wind.

`attack`, `decay`, `sustain` and `release` shape the loudness of a note over time (its
**envelope**). A pluck has no attack, a short decay and no sustain. A pad has a slow
attack and a high sustain. A sound effect that slides upward has a positive `sweep`.

A tick is a sixtieth of a second, so `decay=30` is half a second.

## Patterns

There are 48 patterns, numbered 0 to 47. A pattern has a **speed** (how many ticks
each row lasts, 1 to 255) and 1 to 32 **rows**. Each row is one of:

- a note, with the instrument to play it and a volume from 0 to 15;
- a note-off, which releases the note that is sounding;
- nothing, which lets the current note carry on.

Notes are named by letter and octave, from `C-1` up to `B-8`; `A-4` is 440 Hz. `C#4`
is C sharp.

A pattern lasts speed × rows ticks. At speed 6, sixteen rows take 96 ticks: 1.6
seconds. When a pattern ends, its note is released.

:::tip
Give sound-effect instruments a `release` of at least 1. With a release of 0 the last
row of a pattern is cut one tick short.
:::

## Songs

The **order list** has 64 rows. Each row names up to four patterns, one per channel,
that play together. A **song** is a stretch of the order list: a start row, an end
row, and a row to loop back to (or none, to stop at the end). There are 8 songs.

The patterns of a row should be the same length. The row lasts as long as the pattern
on its lowest-numbered channel; then the song moves to the next row, cutting off any
pattern that is still playing.

## Music and sound effects together

Each channel has two slots: one for music and one for an effect. While the effect
slot is busy, the channel plays the effect, and the music on that channel is silent
but keeps its place, so that it comes back in time.

`play(pattern)` chooses a channel by itself: the first of 3, 2, 1, 0 that is not
playing an effect, or 3 if they all are. That is why it pays to put the melody of a
song on channel 0 and less important parts on the higher channels: effects take the
high channels first.

## In memory

All sound data is in memory from `0x7200`, in the form the cart stores it:

{{audio-map}}

An instrument is its eight settings, one byte each, in the order of the table above. A
pattern is 66 bytes: speed, number of rows, then 32 rows of two bytes (the note, then
instrument × 16 + volume). A note byte of 0 is "nothing", 1 to 96 are `C-1` to `B-8`,
and 97 is note-off. An order row is four pattern numbers, with `0xFF` for none. A song
is start, end, loop (`0xFF` for none) and one unused byte.

The chip also reports what it is doing, in the `APU_STATUS` register: eight bytes per
channel starting at `0x7160`.

| Byte | Meaning |
|---|---|
| 0 | The waveform being played |
| 1 | The loudness right now, 0–255 (0 when the channel is silent) |
| 2–3 | The frequency in Hz, as a 16-bit number |
| 4 | The pattern being played, `0xFF` for none |
| 5 | The row of that pattern that was last played |
| 6 | The instrument |
| 7 | Bit 0: a note is sounding. Bit 1: a sound effect has the channel |

A program can read it, for example to draw level meters or to make something on the
screen pulse with the music:

```wick try shot=20 ticks=40 title="Level meters"
fn init() {
  music(0)
}

fn draw() {
  clear(1)
  for ch in 0..4 {
    let level = peek(0x7160 + ch * 8 + 1) / 4      // 0-63
    rect(43 + ch * 30, 35, 16, 66, 2)
    fill(44 + ch * 30, 100 - level, 14, level, 6)
    print(ch, 48 + ch * 30, 106, 4)
  }
  print("A PLAYS A CHIME", 51, 12, 3)
}

fn update() {
  if pressed(BTN_A) { play(1) }
}
```
