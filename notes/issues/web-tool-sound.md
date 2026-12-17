# Sound tool (web/tools/sound.js) — readings and observations

No bug in the core blocked the sound tool. These are the places where the spec left a
choice open, and what the tool does.

## Readings of 08-web.md §6

- **Songs have an end row too.** The brief says "start and loop rows"; 03-audio.md §1 and
  06-cart.md give a song `start`, `end` and `loop`, so all three can be edited.
- **The row cursor follows the sound.** The sequencer runs ahead of the loudspeaker by
  the output queue's lead (about 80 ms). The player remembers the status mirror of
  each tick, and the cursor shows the position from `round(lead × 60) − 1` ticks ago
  (`SoundPlayer.audible()`). With no sound (refused or muted) there is no delay.
- **Audition during playback.** Notes from the keyboard and from note entry play on a
  second private `Apu` (its RAM holds the cart's instruments and four one-row scratch
  patterns). Both chips are rendered into the same `AudioOut` buffer, so you can try
  a note while a song plays. Neither chip touches the cart or the preview console.
- **Edits are heard at once.** The private copy of the audio bytes is refreshed on every
  workspace `change`, so a looping pattern plays your edit on its next pass.
- **Inserting or deleting an order row** moves the start/end/loop rows of songs that
  point at or below it, so a song keeps playing the same music. Songs that are all
  zero (not in the cart text) are left alone.
- **Pattern length** is edited directly (0–32). Shortening a pattern clears the rows
  that fall off, because the cart format cannot hold data past the length
  (06-cart.md §2); undo brings them back. Entering a note past the end lengthens the
  pattern. An empty pattern has speed 0 (again required by the cart format), so its
  Speed control is disabled until it has rows.
- **The order row read-out changes one tick early.** `MUSIC_ROW` is updated at the end
  of the last tick of the previous row (03-audio.md §3: the next row is entered when
  the row duration has elapsed, and its first events are applied on the next tick).
  This is the spec's behaviour, not a bug; the 1/60 s is not visible.

## Observations on the shared kit (not changed; reported to the lead)

- An error toast is placed over the top of the tool area and covers the right end of a
  tool's own bar (the sound tool's Play / Stop buttons) for as long as it shows. A
  run-script has to close the toast before it can click Stop.
- An inline stepper's label is always the small upper-case field label, so a stepper
  cannot double as an area's title (the tool uses "PATTERN [− 00 +]" where a title
  would read better). A `title` or `emphasis` variant of `field` would help.
