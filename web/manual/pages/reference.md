# All built-ins

Wick has no library to import. What a program can call is built into the machine: a
fixed set of functions, a few casts and a few constants. This page lists them all;
each name links to its full entry, with a description and an example you can run.

These tables are generated from the machine's own definition, so they are always
complete.

## Reading an entry

```text
sprite(n, x, y, flip = 0, w = 1, h = 1)
```

- The names in the brackets are the **parameters**, in order.
- A parameter shown with `= value` is optional. Leave it out and it has that value.
  You can only leave parameters out from the right: to give `w` you must give `flip`.
- The **result** is what the call gives back. A function with no result is used as a
  statement on its own.

Each parameter takes a certain kind of value:

| The entry says | You may pass | Note |
|---|---|---|
| int | an `int` | Passing a `fix` is an error; convert it with `int()`. |
| int or fix | either | An `int` is converted to a `fix`. |
| int or fix (a fix is rounded down) | either | Used for positions and sizes on the screen, which are whole pixels. |
| bool | a `bool` | |
| str | a string | `nil` counts as an empty string. |

A few math functions (`abs()`, `min()`, `max()`, `clamp()`) give back an `int` when all
their arguments are `int`s, and a `fix` otherwise.

`print()` and `trace()` accept several types for their first argument and do the right
thing for each.

## The example cart

A "Try it" example needs sprites to draw and sounds to play. Every example in this
manual therefore opens in the same small cart, which has these sprites:

{{example-sprites}}

It also has a tile map with one 24 × 16 screen (a brick room with two ledges, grass
and six sparks), three instruments, and four sound patterns: 0 is a slow tune, 1 a
chime, 2 a thud and 3 a bass line. Song 0 plays patterns 0 and 3 together and loops.

## Every built-in

{{builtin-table}}
