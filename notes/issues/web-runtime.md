# web runtime — notes

Area: `web/lib/runtime.js`, `web/lib/audio-out.js`, `web/lib/input.js`, `web/lib/runtime/`,
`web/dev/runtime.html`, `tests/unit/web/runtime/`, `tests/ui/runtime/`.

## Readings of docs/spec/08-web.md §5 (what the spec leaves open, and what I assumed)

1. **`stats.lagTicks`** is not defined. Taken as: ticks since boot that ended with no
   frame presented because the game was still busy (ran out of budget) — the glossary's
   "a slow game presents fewer frames than ticks". Ticks the *host* skipped after a stall
   are a separate figure, `stats.dropped`. Extra fields beyond the spec's five: `ticks`,
   `dropped`, `peakCycles`, `tickMs`, `peakTickMs`.
2. **"When the tab is hidden the runtime pauses itself."** The state becomes `'paused'`
   (there is no sixth state), the `'state'` event carries `detail.reason = 'hidden'`, and
   the runtime resumes by itself when the tab is visible again — but only if it was the
   hiding that paused it. `runtime.pauseReason` is `'user' | 'breakpoint' | 'hidden' | 'step'`.
3. **States.** `load()` leaves the console `'off'`; `start()` boots from the beginning and
   runs (a no-op while running); `stop()` goes back to `'off'` and darkens the screen;
   `reset()` keeps a running console running, a paused one paused at the first
   instruction, and makes a faulted or halted one run again. `'fault'` and `'halted'`
   stop the loop, so the sound chip is no longer ticked and the console falls silent.
   Calls that make no sense in the current state return `false` instead of throwing;
   only `load()` of a malformed ROM throws (as `Machine.load` does).
4. **Keys are matched by `KeyboardEvent.code`** (position), not `key` (letter): WASD stays
   a diamond and Z/X stay neighbours on AZERTY/QWERTZ. `key` is the fallback for events
   with no code. `NumpadEnter` is START too. Keys with Ctrl/Alt/Meta are not buttons and
   are not `preventDefault`ed, so app shortcuts such as mod+Enter pass through.
5. **"Standard-mapping gamepads"**: every connected pad is read with the standard
   indices, whatever its `mapping` says (Firefox reports `''` for many pads that are laid
   out the standard way). Gamepads are only polled after a `gamepadconnected` event.
6. **A tap shorter than a tick must not be lost.** `InputMapper.latch()` reports, besides
   what is held, anything pressed and released again since the previous tick, for one
   tick. (Found in the browser test: under load a key press came and went between two
   animation frames.) Several taps inside one tick still merge into one.
7. **`'trace'` events are capped at 200 per tick**, followed by one event whose text is
   `(N more traces this tick are not shown; machine.traceLog has them)`. A cart tracing in
   a loop would otherwise create 100,000 events per tick.
8. **Saves.** Stored value: 128 hex digits in JSON quotes (readable through any JSON
   storage helper). Written at most every 30 ticks while they keep changing, and at once
   on pause, stop, reset, load, fault, tab hidden and `pagehide`. Without a `saveKey`
   nothing is stored. When `localStorage` is missing or throws, saves live in memory for
   the life of the page. SAVE bytes are restored by writing `ram[0x7190…]` right after
   `machine.load()` (before the first tick), so `runtime.machine` is one object for the
   life of the runtime and tools can hold on to it.
9. **Timing.** The accumulator has hysteresis: one tick per callback while the debt is
   between ¼ and 1¾ ticks, so display jitter never produces a 0-then-2 pattern; the long
   run rate is still exactly 60 ticks per second of `requestAnimationFrame` time at any
   refresh rate (tested at 50–240 Hz).
10. **Audio.** At sample rates 60 does not divide (22,050 Hz, 16,000 Hz Bluetooth) chunks
    alternate between two lengths so no sample is lost. If the queue grows beyond 250 ms
    a chunk is left out. Chrome reports a new context as `running` about 65 ms before its
    clock moves; chunks rendered meanwhile are held (at most 4) and scheduled when it
    does — scheduling them straight away made the lead 170 ms instead of 80–100 ms for
    good. All consoles on a page share one `AudioContext`, each with its own gain node.
    `start()` does not create the context unless a user gesture is active
    (`navigator.userActivation`); the first pointer or key event on the page then does.
11. **`averageColor(out?)`** takes an optional array to fill; `screenshot()` returns
    `null` where there is no `document`.
12. `web/lib/runtime.js` imports `src/host/input.js` (07-interfaces calls `src/host`
    Node-only, but that file imports nothing but the memory map).
    `tests/unit/web/runtime/imports.test.js` fails if that ever changes.

## The console core, as seen from the browser

Nothing here blocked the work; each has a workaround in place or needs none.

### A. Continuing from a breakpoint the machine did not stop at by itself

`machine.resume()` arms "do not stop again on this instruction" only when
`machine.paused` is true, i.e. when `tick()` itself hit the breakpoint. A host that
paused between ticks, or stepped onto a breakpoint with `step()`, gets stuck:

```js
const m = new Machine(); m.load(rom)        // any cart with an update()
m.tick()
m.step(); m.step()                           // now standing inside update, m.paused === false
m.breakpoints.add(m.cpu.pc)                  // breakpoint on the instruction we stand on
m.resume(); m.tick()                         // stops at once: m.cpu.pc unchanged, 0 cycles run
```

Workaround in `ConsoleRuntime._continueMachine()`: set `machine.paused = true` before
`machine.resume()`. A `machine.resume()` that always armed the skip (or a documented
`continue()`) would make the workaround unnecessary.

### B. Things the debugger tool should know about `step()`

- A step that enters `init`/`update`/`draw` also executes the entry's first instruction,
  so stepping never comes to rest on the first instruction of an entry (a breakpoint
  there does stop, through `tick()`).
- After an entry's final `RET`, `cpu.pc` still shows the address of that `RET` until the
  next step.
- `step()` does not tick the sound chip. `tick()` does, also on the tick that stops at a
  breakpoint, so the music advances one step per stop.

### C. `Apu.render` allocates about 25 KB per tick in Chrome

Measured with Chrome's sampling heap profiler (`tests/ui/runtime/alloc.mjs`, heavy cart,
3 voices, 800 samples per tick, after 30 s of warm-up): `mixVoice` in
`src/machine/apu.js` accounts for ~25,000 bytes of short-lived heap numbers per tick —
1.5 MB per second, a young-generation collection every few seconds. Time is not the
problem (`apu.render` of 800 samples takes about 0.01 ms); the garbage is. Probably the
`blep()` calls returning boxed doubles, or per-sample doubles not being unboxed in the
loop. Everything else in the tick path is small by comparison.

### D. The machine allocates per frame by design

`_present` installs a new 24,576-byte `front` and a new 48-byte `frontPalette` each
frame, and `tick()` returns a new `{ presented }` object. The runtime relies on the
first (a kept reference is a stable snapshot; `machine.front !== previous` tells a new
frame), so this is a note, not a request.

### E. Tick time depends on how the work is paced

Headless Chrome 159, Apple M1 Pro, heavy cart at 483,765 cycles per tick:
`machine.tick` takes 1.6–1.8 ms when ticks run back to back and about 4 ms (p95 6.6 ms)
when one tick runs per animation frame, because the processor idles in between. The
second figure is the one a player gets. `node scripts/browser.js run tests/ui/runtime/console.mjs`
prints both.

## The browser harness

- `page.eval` runs with `userGesture: true` and Chrome keeps a gesture active for five
  seconds, so anything checked through `page.eval`/`page.waitFor` looks user-initiated.
  `tests/ui/runtime/lib.mjs` has `quietEval()` (a `Runtime.evaluate` without the gesture)
  and the console test waits 5.5 s before using it; that is how "no AudioContext without
  a gesture" is checked in a real page.
- Lifting one of several fingers (`page.touch(x, y, 'end', { id })` while another finger
  is down) produces no `pointerup`/`touchend` in the page until the last finger is
  lifted (Chrome 159). `tests/ui/runtime/phone.mjs` therefore cannot check a partial
  release.
