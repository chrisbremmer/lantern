# Tutorial: Firefly Jar

In this tutorial you build a small, complete game from an empty cart. You carry a jar
around a dark meadow and catch fireflies; a night lasts thirty seconds, and the cart
remembers your best night.

There are nine steps. Each step is a cart that runs, and each adds one idea: drawing,
a sprite, input, motion, a collision, many things at once, sound, a beginning and an
end, and a little polish.

:::tip
Every step has a **Try it** button that opens that step in the studio, complete with
its sprites and sounds. You learn more by typing the new lines yourself: lines that are
new in a step are marked with a bar on the left. Use Try it when you are stuck, or to
compare.
:::

To follow along, start a new cart (the **New cart** card in the [library](#library))
and delete the code that is in it. When you type a step, let the editor do the
indenting: after a line that ends in `{` it indents the next line for you, and a `}`
moves back by itself, so type each line without its leading spaces.

:::note
The studio needs a wide screen. On a phone you can read along, and **Try it** plays
each step in the player.
:::

## 1. A dark meadow

Start with the smallest program that shows something.

{{step 1}}

`draw` is one of three functions Lantern calls by itself (the others, `init` and
`update`, come soon). It is called 60 times a second to paint the screen.

`clear(1)` paints the whole screen in colour 1, plum. `print` writes text: the string,
then where its top-left corner goes (63 pixels from the left, 40 from the top), then
the colour, 6, lantern yellow. Why 63? A character is 6 pixels wide, so the 11
characters of the title are 66 pixels, and (192 − 66) ÷ 2 = 63 puts them in the middle.

Run it with [[mod+enter]].

## 2. The jar

A game draws its characters with **sprites**: 8 × 8 pixel pictures kept on the cart's
sprite sheet. Open the **Sprites** tab and select sprite 1 (sprite 0 is best left
empty). The new cart keeps a lantern there: press the bin button in the toolbar
(**Clear the selection or the block**) to empty it, then draw a jar with the pencil.
This is ours; a dot is a transparent pixel and each digit is a colour number. The
palette beside the editor is in number order, two colours to a row: 0 and 1 at the
top, 14 and 15 at the bottom.

```lantern
== sprites ==
# 1
..3333..
.444444.
.4....4.
4....5.4
4......4
4......4
4......4
.444444.
```

Then draw it from the program.

{{step 2}}

`var jx = 92.0` creates a variable: a named place that holds a number for as long as
the game runs. `jx` and `jy` are where the jar is. They are written with a decimal
point because we will soon move the jar by fractions of a pixel; in Wick a number with
a point is a `fix` and a number without is an `int`, and a variable keeps the kind it
starts with.

`sprite(1, jx, jy)` draws sprite 1 with its top-left corner at (`jx`, `jy`). Things
drawn later cover things drawn earlier, so the order of the lines in `draw` is the
order of the layers.

## 3. Moving the jar

`update` is the second function Lantern calls by itself: 60 times a second, just
before `draw`. The rule of thumb is that `update` changes the game and `draw` only
shows it.

{{step 3}}

`held(BTN_LEFT)` is true while the left button is down, so the jar moves 1.5 pixels
on every frame it is held: 90 pixels a second. `jx -= SPEED` is short for
`jx = jx - SPEED`.

`const SPEED = 1.5` gives the number a name. A constant cannot change while the game
runs; it is there so that the speed is written in one place.

`clamp(jx, 0, 184)` keeps the jar on the screen: it returns `jx`, but never less than 0
or more than 184. The screen is 192 wide and the jar is 8 wide, so 184 is as far right
as its left edge may go. The top limit is 10 rather than 0 to leave room for a score
later.

## 4. A firefly

Draw a firefly as sprite 2 (select it on the sheet, and clear the brick the new cart
keeps there with the bin button first):

```lantern
== sprites ==
# 2
........
..3..3..
...33...
...66...
..6776..
..6776..
...66...
........
```

The firefly needs a position too, and something that makes it move.

{{step 4}}

`init` is the third special function. Lantern calls it once, when the cart starts,
before the first `update`. Here it picks a random home for the firefly:
`rnd(168)` is a random whole number from 0 to 167.

A firefly that sits still is dull. `ft` counts up a little every frame, and `draw`
uses it as an angle: `sin(ft) * 6` swings between −6 and 6, and `cos(ft * 2) * 3`
swings between −3 and 3 twice as fast, so the firefly traces a lazy figure of eight
around its home. Angles in Lantern are measured in **turns**: 1.0 is a full circle.
Adding 0.005 per frame is one loop every 200 frames, a little over three seconds.

## 5. Catching it

Now the two things must meet. This step also tidies up: the firefly's movement goes
into small functions of its own, because both `update` (to test the catch) and `draw`
(to draw it) need to know where it is.

{{step 5}}

`fn fly_x() -> fix { … }` is a function that gives back a value: `-> fix` says what
kind, and `return` says which. `place()` gives nothing back; it just moves the firefly
somewhere new. `rndf()` is a random fraction from 0 up to 1, so each firefly starts at
a different point of its loop.

The catch is a distance test. `abs(a - b)` is how far apart two numbers are, whichever
is larger. If the jar and the firefly are less than 6 pixels apart both across and
down, they overlap: the score goes up and the firefly moves away. `&&` means "and".

The title has made way for the score: `print` draws a number just as it draws text.

## 6. A whole swarm

One firefly needs three variables. Six would need eighteen, and the code would be six
copies of itself. Instead, describe **one** firefly with a `struct`, and make an
**array** of six.

{{step 6}}

- `struct Fly { x: fix, y: fix, t: fix }` is a new kind of value with three named
  parts.
- `var flies: Fly[FLIES]` is six of them in a row, numbered 0 to 5.
- `for i in 0..FLIES { … }` runs its block with `i` set to 0, 1, 2, 3, 4, 5 in turn.
- `flies[i].t` is the `t` of firefly number `i`.
- `&flies[i]` is a **reference** to firefly `i`: not a copy, but a handle on the real
  one. `let f = &flies[i]` gives it a short name for the rest of the block, and
  `place(f)` hands it to a function, whose parameter is declared `f: ref Fly`.
  Whatever the function changes through `f` changes the firefly itself.

Nothing else moved: the functions are the ones from step 5, now told **which** firefly
to work on. Change `FLIES` to 30 and run it again.

## 7. Sound

A sound in Lantern is a **pattern**: a short list of notes played by an
**instrument**. Open the **Sound** tab and make two instruments and three patterns
like the ones below. Or write them as text. The new cart already has a tune and a
chime of its own, and a cart may have each section only once, so these sections
**replace** the cart's own:

1. Press **Export**, then **Copy to clipboard**, and close it.
2. Press **Import** and paste: the box now holds your whole cart.
3. In the box, select everything from the line `== instruments ==` to the end and type
   the listing below in its place.
4. Press **Load cart**. If it asks whether to replace your cart, choose **Replace it**:
   what you load is your own cart with the new sounds.

If that is too much typing, **Try it** on this step opens the same cart, sounds and
all.

```lantern
== instruments ==
0: wave=2 attack=0 decay=6 sustain=0 release=4 sweep=12
1: wave=3 attack=2 decay=10 sustain=8 release=10
== patterns ==
# 0 speed=3
E-5 0 c
A-5 0 c
# 1 speed=8
G-4 1 c
E-4 1 c
C-4 1 c
...
# 2 speed=10
C-3 1 8
...
G-3 1 8
...
E-3 1 8
G-3 1 8
C-4 1 8
...
A-2 1 8
...
E-3 1 8
...
C-3 1 8
E-3 1 8
A-3 1 8
...
== order ==
02 -- -- --
== songs ==
0: start=0 end=0 loop=0
```

Instrument 0 is a square wave that dies away quickly while its pitch slides up: a
blip. Instrument 1 is a soft triangle wave. Pattern 0 is two quick notes for a catch,
pattern 1 is three falling notes we will use in the next step, and pattern 2 is a
tune. Song 0 plays pattern 2 on the first channel and loops. [The sound chip](sound)
explains every number.

The program needs two new lines.

{{step 7}}

`music(0)` starts song 0. `play(0)` plays pattern 0 once, on top of the music.

## 8. The night ends

So far there is no beginning and no end. A game needs both, and that takes one more
piece of state: are we playing, or looking at the title?

{{step 8}}

- `playing` is a `bool`: `true` or `false`. While it is false, `update` only waits
  for a button, and `draw` shows the title instead of the jar.
- `pressed(BTN_A)` is true only on the frame the button goes down, where `held` is
  true for as long as it stays down. Use `pressed` for things that should happen once.
  `||` means "or".
- `return` leaves `update` early, so nothing below it happens on the title screen.
- `time_left` starts at 1800 and loses 1 every frame: 1800 frames are 30 seconds. The
  `fill` in `draw` shows it as a bar across the top that shrinks from 192 pixels to
  nothing.
- When the night is over, `music()` with no number stops the song and `play(1)`
  plays the falling notes.
- `save(0, best)` writes the best score into save slot 0, and `load(0)` in `init`
  reads it back. A cart has 16 such slots; they survive a reset and switching off.
- `print` gives back the x position where its text ended. `let x = print("BEST ", …)`
  keeps it, so the number can be printed right after the label.

## 9. Polish

The game is complete. What is left is the small things that make it feel alive.

{{step 9}}

- **Stars.** Forty dots whose positions come from a little arithmetic on `i`:
  `i * 37 % 192` scatters the x positions across the screen, and `%` (the remainder
  of a division) keeps them on it. The test with `frame()` switches each star off for
  16 frames out of every 112, at a different moment for each.
- **A halo.** `ring` draws a circle outline around the jar, behind it because it is
  drawn first.
- **A glow in the sky.** `palette(1, r, g, b)` changes what colour 1 looks like, and
  the whole background is colour 1. After a catch `flash` is 8, which makes the sky
  brighter; it counts down to 0 and the sky fades back to plum (43, 33, 64).

## Make it yours

You have used most of what Lantern has. Some things to try, easiest first:

- Change `FLIES`, `SPEED` and `NIGHT` until the game feels right.
- Give each firefly its own speed: add a field to `Fly`, set it in `place`, and use it
  where `t` is increased.
- Add something to avoid: a moth that takes a point if it touches the jar.
- Draw a meadow on the **Map** tab and show it with `tiles()`. The new cart left a
  room on the map, built from tile 2, which is now your firefly: paint over it first.
- Make fireflies drift away from the jar when it comes close: `atan2()` tells you the
  direction.

When you want to know exactly what a function does, look it up in
[All built-ins](reference). When something goes wrong, read
[When it goes wrong](errors).
