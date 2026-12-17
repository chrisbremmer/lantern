# Casts

A cast converts a value from one type to another. Wick converts an `int` to a `fix`
by itself wherever a `fix` is expected; every other conversion has to be asked for
with one of these. They look like functions, but the compiler turns them into a few
machine instructions on the spot.

{{builtin-table casts}}

## The casts

{{builtins casts}}
