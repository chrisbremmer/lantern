# Glow Worm — issues found in the console, compiler and tools

No blocking bugs found while making Glow Worm. The compiler, machine, `run`,
`profile`, `sheet`, `sound`, `verify` and `recordScript` all behaved as documented.

## Minor: `--text` reports glyphs that are not text

`lantern run games/glow-worm.lantern --ticks 260 --text 250` lists

```
@(65,22) c0: '''
```

on the title screen, where nothing was printed at (65,22): the title lettering is
made of `fill`ed blocks with a plum halo, and the gaps between blocks happen to match
the apostrophe glyph in colour 0. The text finder matches pixel patterns, so this is
expected behaviour rather than a bug, but it can mislead someone checking a screen's
text. Assumed harmless; no workaround needed.
