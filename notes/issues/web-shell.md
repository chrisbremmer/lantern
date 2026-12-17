# Web shell: notes

## Routes for games that are not there (docs/spec/08-web.md §3)

The spec lists `#play-<slug>` and says slugs are lower case, but not what happens for a
slug that is not in the library, an empty one or one in the wrong case. Before, `#play-`
and `#play-HELLO-LANTERN` silently went to `#library` while `#play-no-such-game` showed
the player's "No cart in the slot" card. Assumed (web/lib/router.js):

- `#play-<x>` where x lower-cased is a slug is that slug; the shell replaces the address
  with the lower-case one (`#play-HELLO-LANTERN` → `#play-hello-lantern`). The same case
  folding applies to `#studio-<x>`; manual pages are left alone.
- Any other `#play-<x>` (empty, `_`, a leading hyphen, over 64 characters, non-ASCII)
  opens the player with `route.missing: true` and `route.slug` = x as typed (`'-'` for
  an empty x, so that it is never mistaken for the workspace cart). The library refuses
  it and the player shows its missing-cart card. Such routes are not remembered for a
  reload.
- Malformed `#studio-<x>` and `#manual-<x>` still fall back to the library.

For the player's owner (web/views/play.js): for `#play-` the card says
`"-" is not the name of a game.` It could say something kinder when
`ctx.route.missing` is true, e.g. "This link does not name a game."

## Toasts

Placed where they cover no fixed controls at 1280x800, 900x700 and a 390x844 phone
(tests/ui/shell/toasts.mjs): bottom-right (inside the studio's preview pane, under its
meters' labels), bottom-left over the title on the player's deck (one at a time), and
along the bottom edge on a phone (one at a time). In the library and the manual, which
scroll, a card may pass under a toast; it can be scrolled out from under it. If the
studio split is dragged so the preview pane is narrower than 320 px, a toast reaches
over the bottom of the tool pane.
