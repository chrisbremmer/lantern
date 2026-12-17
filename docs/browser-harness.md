# Browser harness — `scripts/browser.js`

Drives a real headless Google Chrome over the DevTools protocol so you can click through
the Lantern web app, assert on it and look at screenshots. Zero dependencies.

Every invocation is self-contained: its own Chrome (temporary profile, free debugging
port), its own static server for the repository root on a free `127.0.0.1` port, and
everything is killed and deleted when it ends — also after errors, timeouts, Ctrl-C and
`kill -9`. Run as many at once as you like.

**A UI is not verified until you have looked at it.** Take a screenshot and open the PNG
with your image-reading tool (the `Read` tool on the `.png` path shows the picture).

## Screenshot a route

```bash
node scripts/browser.js shot "#library" --out out/ui/library.png
node scripts/browser.js shot "#editor"  --out out/ui/editor.png --size 1280x800 --wait 500
node scripts/browser.js shot "#player"  --out out/ui/phone.png  --size 390x844 --mobile --scale 2
node scripts/browser.js shot "out/ui/test.html" --out out/ui/test.png --wait-for "window.ready === true"
node scripts/browser.js shot "#editor"  --out out/ui/dialog.png --eval "document.querySelector('#export').click()"
```

- The target is `"#route"` (opens `/index.html#route`) or a path relative to the
  repository root. **Quote it** — an unquoted `#` starts a shell comment.
- Order of events: load → `--wait-for` (up to 10 s) → `--wait` (default 200 ms) → `--eval`
  (its result is printed) → screenshot.
- `--selector "#screen"` captures one element, `--full-page` the whole scrollable page.
- Console errors of the page are printed to stderr; `shot` still exits 0 if it saved the PNG.
- Put output under `out/` (it is git-ignored).

## Run a script

```bash
node scripts/browser.js run out/ui/demo.mjs
node scripts/browser.js run out/ui/demo.mjs --size 1024x768 --timeout 60 --console -- extra args
```

```js
// out/ui/demo.mjs — runs as is, against the harness's own fixture page
export default async (page) => {
  await page.goto('tests/unit/browser/fixtures/page.html'); // for the app: page.goto('#editor')
  await page.waitFor('window.fx?.ready');

  await page.click('#btn');
  await page.type('#name', 'Lantern');

  await page.keyDown('ArrowRight'); // hold the key for 30 frames …
  await page.frames(30);
  await page.keyUp('ArrowRight'); // … and let go

  const pad = await page.rect('#pad');
  await page.drag(pad.x + 20, pad.y + 20, pad.x + 220, pad.y + 120, { steps: 12 });

  const held = await page.eval('fx.heldFrames');
  if (held < 29) throw new Error(`the key was held for only ${held} frames`);

  await page.screenshot('out/ui/demo.png'); // then look at it
};
```

`run` exits **1** if the script throws, or if the page had an uncaught exception, an
unhandled rejection, a `console.error`, a failed request (e.g. a 404 module) or opened
an `alert`/`confirm`/`prompt` — unless the script calls `page.allowErrors()` (everything)
or `page.allowErrors('text', /regex/)` (only matching errors). The errors are printed.
Exit code 2 is bad usage, 124 is the timeout (`--timeout` seconds, default 120).
`--console` echoes every console message of the page while the script runs.

## Assert on canvas pixels

Read pixels inside the page with `getImageData` and return plain numbers:

```js
// One pixel, in the canvas's own bitmap coordinates (not CSS pixels).
const pixel = await page.eval((x, y) => {
  const canvas = document.querySelector('#pad');
  return [...canvas.getContext('2d').getImageData(x, y, 1, 1).data];
}, 120, 70);
if (pixel.join() !== '240,160,48,255') throw new Error(`expected amber at (120, 70), got rgba(${pixel})`);

// A whole region: count the pixels that are not transparent black.
const lit = await page.eval(() => {
  const canvas = document.querySelector('#pad');
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  let count = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i] | data[i + 1] | data[i + 2] | data[i + 3]) count++;
  return count;
});
```

Do not return a whole `ImageData` (it is megabytes of JSON); reduce it in the page to a
few pixels, a count or a hash. If the canvas has no 2D context to read from (WebGL, or
`getContext('2d')` returns null), screenshot it with `{ selector }` instead. Screenshots
are colour-exact (sRGB is forced), so `#f0a030` on the page is `240,160,48` in the PNG.

## The `page` object

| Call | What it does |
| --- | --- |
| `goto(target)` | `"#route"` or a repo-relative path. Waits for the load event; a hash-only change stays in the same document and fires `hashchange`. Throws on a 404. |
| `reload()` | Reloads and waits for load. |
| `eval(js, ...args)` | Runs JavaScript in the page, awaits promises, returns the JSON value. Throws with the page-side message and stack. `js` is a string or a function (called with `args`). |
| `waitFor(js, timeoutMs = 5000)` | Polls until truthy and returns the value; throws with the condition text on timeout. |
| `wait(ms)` / `frames(n)` | Sleep / wait for `n` `requestAnimationFrame` ticks (60 per second). |
| `click(selector, { button, count, mods, force })` | Scrolls into view, real mouse events at the centre. Throws if nothing matches or another element covers that point. |
| `type(selector, text, { clear, delay })` | Focuses, then real key events per character (`\n` = Enter, `\t` = Tab). `selector` null types into the focused element. |
| `key(name, { mods, hold })` | keydown + keyup. Names: `"z"`, `"Enter"`, `"ArrowLeft"`, `"Escape"`, `" "`, `"F2"`, or a code like `"KeyZ"`. `mods`: `["Meta"]`, `["Control", "Shift"]`. |
| `keyDown(name)` / `keyUp(name)` | Hold a key across time. A second `keyDown` is an auto-repeat. |
| `mouse(x, y, { type, button, buttons, mods })` | `type`: `'move'` (default), `'down'`, `'up'`, `'click'`. Viewport coordinates. Held buttons are tracked, so moves after a `down` are drags. |
| `drag(x1, y1, x2, y2, { steps, button })` | down, `steps` moves, up. |
| `wheel(x, y, deltaX, deltaY)` | Mouse wheel. |
| `touch(x, y, type, { id })` | `'start'`, `'move'`, `'end'`, `'cancel'`, `'tap'`. Different `id`s are different fingers. |
| `size(w, h, { mobile, touch, scale })` | Viewport in CSS pixels; `mobile: true` emulates a phone with touch. |
| `screenshot(file, { selector, fullPage })` | Writes a PNG, returns `{ file, width, height }`. |
| `console()` / `errors()` | Collected `{ type, text, url, line }` entries / only the ones that fail a run. `clearConsole()` empties the list. |
| `text(selector)` / `exists(selector)` / `rect(selector)` | Text (`value` for form fields) / boolean / `{ x, y, width, height }` in the viewport. |
| `baseUrl`, `allowErrors()`, `close()` | Origin of this run's server / see above / only needed with `launch()`. |

From a Node test, use the same thing as a library:

```js
import { launch } from '../../scripts/browser.js';
const page = await launch({ width: 1280, height: 800 });   // also: scale, mobile, timeout (s), root
try { await page.goto('#library'); /* … */ } finally { await page.close(); }
```

## Things that will bite you

- **Each run costs about a second** to start Chrome. Do many steps in one `run` script
  rather than many `shot` calls.
- **`eval` with several statements**: the value of the last statement is returned
  (`'const c = …; c.width'`), but as soon as the code uses `await` in a statement list
  you must `return` the value. `let`/`const` do not survive to the next `eval`; put shared
  things on `window`.
- **Events arrive asynchronously.** After an action that should cause an error or a
  redraw, `waitFor` the visible effect (or `frames(2)`) before asserting or screenshotting.
- **`click` refuses to click through overlays.** If it says another element is at the
  click point, that is usually a real bug (an open dialog, a full-screen layer). Use
  `{ force: true }` only when hitting the overlay is what you mean.
- **Coordinates are CSS pixels in the viewport**, also at `--scale 2`. Canvas pixels for
  `getImageData` are bitmap pixels: convert with `rect()` and the canvas `width`/`height`.
- **Audio is allowed and muted**: an `AudioContext` starts `running` without a click, so the
  harness cannot prove that the app's power-on click is *needed* — only that it works.
- **The clipboard is denied on purpose** (it is the real clipboard of this machine):
  `navigator.clipboard.writeText` rejects, so the app's fallback path runs. To test the
  primary path, stub it first:
  `await page.eval(() => { window.copied = []; navigator.clipboard.writeText = async (t) => { window.copied.push(t); }; })`.
  For the same reason Cmd+C / Cmd+V / Cmd+X send key events but do not copy or paste
  natively (Cmd+A and Cmd+Z do work natively).
- **`localStorage` starts empty in every run** (fresh profile) and `window.claude` does
  not exist, as on the plain dev server.
- **Mobile**: call `size(w, h, { mobile: true })` (or pass `--mobile`) *before* `goto`;
  `'ontouchstart' in window` is decided when the document is created. A page without a
  viewport meta tag lays out 980 px wide, as on a real phone.
- **Hung page?** The run is killed at `--timeout` (default 120 s) and exits 124.
- Chrome is found at the usual macOS/Linux locations; set `LANTERN_CHROME` to use another
  binary. A missing `/favicon.ico` is answered with 204 so it never counts as an error.

Tests: `node --test "tests/unit/browser/*.test.js"` (they start real Chromes; about 20 s).
