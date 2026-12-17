# Debug tool (web/tools/debug.js): readings of the spec and gaps found

No bug in the core (src/) or in web/lib/runtime.js blocked the debugger. What follows
are the readings taken where docs/spec/08-web.md §6 leaves a choice, and two things the
shared kit lacks.

## Readings where the spec leaves a choice

- **Steps.** Five commands beside Continue and Pause:
  - *Step line* (F8): runs until a different source line of the same function starts,
    the function returns, or a new entry starts. Calls run through.
  - *Step over* (F10): one instruction; on a CALL, runs until the call returns
    (pc = the instruction after it, call depth no deeper than before).
  - *Step instruction* (F11): `runtime.stepInstruction()`, so it steps into calls.
  - *Step out* (Shift+F11): runs until the current function returns to its caller; in
    an entry (depth 0) runs to the start of the next entry.
  - *Step frame* (F7): `runtime.stepFrame()`.
  Step line / over / out are built from temporary breakpoints in
  `machine.breakpoints` and `runtime.resume()` (web/tools/debug/control.js); a user
  breakpoint met on the way wins and the step is cancelled, as is a Pause.
- **"Cycles this frame"** is `cpu.cycles` minus its value at the last `'frame'` event.
  While the console runs the strip shows the last whole frame's count instead.
- **"Depth"** in the register strip counts the running entry: inside `update()` it
  reads 1, in a function `update()` called it reads 2.
- **Between entries.** After an entry's final RET the machine is paused on that RET
  with sp = 0 (machine.md items 19, 20). The debugger says so ("Between entries: the
  next step starts the next entry") instead of showing a stack.
- **Breakpoints follow edits.** Line breakpoints are stored against the code as it is
  now; when the code changes they move with the lines (lines above and below the
  changed block keep their place; a deleted line loses its breakpoint). While the
  console runs an older build, the source view shows that build's text, the
  breakpoints are mapped back onto it, and a banner says the build is older than the
  code. Address breakpoints are stored as function + offset, so they survive a rebuild
  that moves the function.
- **Persistence.** Breakpoints, watches and the two selected inspector tabs are kept
  in `ui.storage('lantern.tool.debug')`, per cart (slug, or title for a cart that has
  no slug), for the 24 most recent carts. Split sizes use `lantern.split.debug.*`.
- **Changed values** are highlighted in ice (not the lantern yellow, which the style
  guide keeps for selection and focus): against the previous stop while paused, and
  against the latest stop while running.
- **Editing values** is allowed only while paused (not at a fault or a halt). Scalars
  only: int, byte, fix (typed as a decimal), bool (`true`/`false`), ref (`nil`, an
  address, or `&path` to a struct of the right type) and str. A str is edited as the
  address of the text (`nil` or e.g. `0x8040`): the debugger does not write new text
  into string memory, since that would mean allocating behind the program's back.
  Locals are edited in their stack cell. Values are typed in place in the tree; a bad
  value keeps the field open, marked invalid, with the reason in a toast.
- **Fault.** The tool switches nothing on a fault; when a breakpoint is hit while
  another tool is in front, the frame is asked to show the Debug tool
  (`ctx.app.showTool('debug')`).
- **Refresh cost.** While the console runs, the strip and the one inspector panel on
  show refresh at most every 100 ms; nothing refreshes while the tab is hidden.
  Measured in tests/ui/tool-debug/panels.mjs (headless Chromium, 1280x800, ~9–10
  refreshes a second): on average 0.1–1 ms per refresh for Watch, Memory, Video and
  Sound, 0.4–2.4 ms for Trace (following the newest line sets scrollTop, which forces
  a layout), worst single refresh 4 ms; the console stays at 60 fps throughout, and
  with the Debug tab hidden nothing refreshes. Numbers vary between runs on the same
  machine; the run-script fails above 4 ms average.

## Missing from the shared kit (worked around inside the tool)

- **Icons for step over / step out.** The icon set has `step` and `step-frame` but no
  step-over or step-out glyph. The toolbar uses `redo` (step over) and `arrow-up`
  (step out), `arrow-down` for step line, with tooltips naming each.
- **A virtualised list.** There is no virtual list in web/lib/ui.js; the tool has its
  own (web/tools/debug/vlist.js), used for the source, the disassembly, memory and
  the trace log.
