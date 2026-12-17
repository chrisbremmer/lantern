# Graphics functions

Everything on the screen is put there by these functions. The screen is 192 pixels
wide and 128 tall. Positions are given as (x, y) with (0, 0) in the top-left corner,
x growing to the right and y growing **downward**. Positions may be `int` or `fix`; a
`fix` is rounded down to a whole pixel. Drawing outside the screen is allowed and
simply clipped.

Colours are numbers from 0 to 15 that pick an entry of the [palette](screen-the-palette).

Four settings change how everything is drawn afterwards: `camera()` shifts it,
`clip()` crops it, `remap()` recolours it and `key()` chooses which sprite colour is
transparent. They stay set until you change them, even across frames. See
[Screen and colours](screen) for the exact rules.

{{builtin-table graphics}}

## The functions

{{builtins graphics}}
