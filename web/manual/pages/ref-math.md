# Math functions

Angles are measured in **turns**: 1.0 is a full circle, 0.25 a quarter. Because y grows
downward on the screen, angle 0 points right and angle 0.25 points **down**.

Functions marked "int or fix" in their result give an `int` when every argument is an
`int`, and a `fix` otherwise.

The random functions are not truly random: they step a generator whose state is one
32-bit number. From the same seed they always give the same sequence.

{{builtin-table math}}

## The functions

{{builtins math}}
