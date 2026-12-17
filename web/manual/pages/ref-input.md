# Input functions

Lantern has two pads. Each has four direction buttons and A, B and START. The buttons
are read once at the start of every frame, so all three functions give the same answer
all through one `update()`.

| Function | True when the button is… |
|---|---|
| `held(b)` | down on this frame |
| `pressed(b)` | down on this frame, and was up on the previous one |
| `released(b)` | up on this frame, and was down on the previous one |

The first argument is a [button constant](ref-constants). The second, optional one is
the pad: 0 for player one, 1 for player two.

On a keyboard, pad 1 is the arrow keys (or W A S D), Z / K / space for A, X / L for B
and Enter for START.

## The functions

{{builtins input}}
