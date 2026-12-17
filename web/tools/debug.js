// The Debug tool (docs/spec/08-web.md §6, docs/studio-tools.md): a debugger over the
// studio's preview console.
//
//   toolbar   run · pause · continue · step line / over / instruction / out / frame
//   strip     PC SP FP calls cycles-this-frame, and the per-frame CPU graph
//   left      the source with the current line, the disassembly following the PC
//   right     Stack | Calls | Breakpoints   over   Watch | Memory | Video | Sound | Trace
//
// The logic that needs no DOM lives in web/tools/debug/ (types, program, frames,
// memmap, sound, logs, breakpoints, control) and is unit-tested under Node. This file
// wires it to the page: it keeps the shared state the panels read (`session`), listens
// to the runtime and the workspace, and refreshes the visible panels — on every stop,
// and at most ten times a second while the console runs.
//
// The debugger edits no part of the cart, so it never calls workspace.edit(): its
// breakpoints and watches are view state, kept in ui.storage('lantern.tool.debug') per
// cart. It listens to the workspace so breakpoints follow edits of the code (undo and
// redo included) and so it can tell when the running build is older than the code.

import { Program } from './debug/program.js'
import { explainFault } from './debug/program.js'
import { stackFrames } from './debug/frames.js'
import { BreakpointList, lineMapping } from './debug/breakpoints.js'
import { Control } from './debug/control.js'
import { Ring, TraceLog } from './debug/logs.js'
import { parseInteger, hex4 } from './debug/types.js'
import { sourceView, disasmView } from './debug/view-code.js'
import { stackPanel, callsPanel, breakpointsPanel } from './debug/view-state.js'
import { watchPanel } from './debug/view-watch.js'
import { memoryPanel, videoPanel, soundPanel, tracePanel } from './debug/view-machine.js'
import { cpuStrip } from './debug/view-cpu.js'

/** Panels refresh at most this often while the console runs. */
const LIVE_REFRESH_MS = 100
/** Breakpoints and watches are remembered for this many carts. */
const CARTS_REMEMBERED = 24

/** One Program per ROM object, shared by every mount. */
const programs = new WeakMap()
function programOf(rom) {
  let p = programs.get(rom)
  if (!p) {
    p = new Program(rom)
    programs.set(rom, p)
  }
  return p
}

/** Code text as the cart format keeps it: LF line ends, no trailing blank lines. */
function normalizeCode(text) {
  return String(text ?? '').replace(/\r\n?/g, '\n').replace(/\n+$/, '')
}

/**
 * @param {HTMLElement} el
 * @param {{ workspace: any, runtime: any, ui: any, app: any }} ctx
 */
export function mount(el, ctx) {
  const { workspace, runtime, ui, app } = ctx
  const { h } = ui
  const machine = runtime.machine
  const store = ui.storage('lantern.tool.debug')
  const control = new Control(runtime)
  const traces = new TraceLog(2000)
  const cpuHistory = new Ring(600)
  /** Time spent refreshing panels, for the performance check. */
  const stats = { refreshes: 0, totalMs: 0, maxMs: 0, lastMs: 0, liveRefreshes: 0 }

  let cartKey = keyOfCart()
  let saved = loadSaved(cartKey)
  let breakpoints = saved.breakpoints
  let watches = saved.watches
  /** @type {Program | null} */
  let program = null
  let programVersion = 0
  let stale = false
  let toBuildLine = (line) => line // workspace line → line of the build on show
  let toCodeLine = (line) => line // and back
  let resolved = breakpoints.resolve(null)
  let frames = []
  let selectedFrame = 0
  /** @type {{ reason: string, pc: number } | null} */
  let lastStop = null
  let lastRam = null
  let prevRam = null
  let lastLocals = new Map()
  let prevLocals = new Map()
  let frameStartCycles = 0
  let presentedSeen = 0
  let lagSeen = 0
  let lastLive = 0
  let active = false
  let code = workspace.cart.code
  let alive = true

  // ---------------------------------------------------------------------------
  // The state the panels share

  const session = {
    ui,
    runtime,
    machine,
    traces,
    cpuHistory,
    get program() {
      return program
    },
    get programVersion() {
      return programVersion
    },
    get breakpoints() {
      return breakpoints
    },
    get resolved() {
      return resolved
    },
    get frames() {
      return frames
    },
    get selectedFrame() {
      return selectedFrame
    },
    get watches() {
      return watches
    },
    canEdit: () => runtime.state === 'paused' && !control.busy,
    inspectable: () => machine.rom !== null && (runtime.state === 'paused' || runtime.state === 'fault' || runtime.state === 'halted') && !control.busy,
    inspectHint() {
      if (machine.rom === null || runtime.state === 'off') return 'Run the cart, then pause it or let it stop at a breakpoint.'
      if (runtime.state === 'running') return 'Pause the console (or wait for a breakpoint) to look at the stack.'
      return ''
    },
    entryFinished() {
      const cpu = machine.cpu
      return cpu.sp === 0 && cpu.callDepth === 0 && cpu.cycles > 0 && program?.instrAt(cpu.pc)?.name === 'RET'
    },
    frameCycles() {
      const c = machine.cpu.cycles
      return c >= frameStartCycles ? c - frameStartCycles : c
    },
    currentLine() {
      if (!program || machine.rom === null || runtime.state === 'off') return null
      return program.lineAt(machine.cpu.pc)?.line ?? null
    },
    /** What the source view draws on a line of the build. */
    lineMarks(line) {
      const inspect = session.inspectable() || runtime.state === 'paused'
      const cur = inspect && frames.length > 0 ? frames[0].line : null
      const sel = inspect && frames.length > 0 ? frames[Math.min(selectedFrame, frames.length - 1)].line : null
      const b = resolved.lines.get(line)
      const bpState = b ? (b.enabled ? ((resolved.places.get(b.id) ?? []).length || !program ? 'on' : 'nowhere') : 'off') : null
      return {
        current: cur === line && selectedFrame === 0,
        frame: selectedFrame > 0 && sel === line,
        fault: runtime.state === 'fault' && cur === line,
        breakpoint: bpState,
      }
    },
    /** What the disassembly draws on an instruction. */
    pcMarks(pc) {
      const inspect = session.inspectable() || runtime.state === 'paused'
      const here = resolved.at.get(pc)
      return {
        current: inspect && frames.length > 0 && frames[0].pc === pc && selectedFrame === 0,
        frame: inspect && selectedFrame > 0 && frames[selectedFrame]?.pc === pc,
        fault: runtime.state === 'fault' && machine.fault?.pc === pc,
        breakpoint: here ? (here.some((b) => b.enabled) ? 'on' : 'off') : null,
      }
    },
    baseRam() {
      return runtime.state === 'running' ? lastRam : prevRam
    },
    ramChanged(node) {
      const base = session.baseRam()
      if (!base || node.addr < 0) return false
      const ram = machine.ram
      const end = Math.min(node.addr + Math.max(1, node.size), 0x10000)
      for (let a = node.addr; a < end; a++) if (ram[a] !== base[a]) return true
      return false
    },
    localChanged(node, root) {
      if (node.addr >= 0) return session.ramChanged(node)
      if (!root.local || !root.frame) return false
      const key = `${root.frame.depth}:${root.frame.fn?.name}:${root.local.name}`
      return prevLocals.has(key) && prevLocals.get(key) !== machine.cpu.stack[root.local.cell]
    },
    writeValue(node, root, raw) {
      if (!session.canEdit() || !program) return say('Pause the console to change a value.', 'error')
      if (node.addr < 0 && root.local) machine.cpu.stack[root.local.cell] = node.type.kind === 'bool' ? (raw ? 1 : 0) : raw | 0
      else program.values.write(machine.ram, node.type, node.addr, raw)
      frames = stackFrames(program, machine.cpu, machine.callStack())
      refreshAll()
    },
    say,
    toggleLine(line) {
      if (!program && !workspace.cart.code) return
      let target = line
      if (program) {
        const found = program.breakableLine(line)
        if (found === null) return say(`Line ${line} has no code to stop on.`, 'error')
        target = found
      }
      const inCode = toCodeLine(target)
      if (inCode === null) return say(`Line ${target} has been changed since this build. Run the cart again to set a breakpoint there.`, 'error')
      breakpoints.toggleLine(inCode, null)
      breakpointsChanged()
    },
    togglePc(pc) {
      if (!program) return
      const r = breakpoints.togglePc(pc, program)
      if (!r.ok) return say(r.error, 'error')
      breakpointsChanged()
    },
    /** Add a breakpoint typed as a line or an address: null when done, else what is wrong. */
    addBreakpoint(text) {
      const t = String(text).trim()
      if (/^(0x|\$)[0-9a-f]+$/i.test(t)) {
        if (!program) return 'There is no build yet to put an address breakpoint in.'
        const pc = parseInteger(t.replace(/^\$/, '0x'))
        const i = program.indexOfPc(pc)
        if (pc >= program.code.length || i < 0) return `${t} is outside the program's ${program.code.length} bytes of code.`
        const start = program.instrs[i].pc
        if (!resolved.at.has(start)) session.togglePc(start)
        disasm.focusPc(start)
        return null
      }
      const line = parseInteger(t.replace(/^line\s*/i, ''))
      if (line === null || line < 1) return 'Type a line number, or an address such as 0x0040.'
      const target = program ? program.breakableLine(line) : line
      if (target === null) return `Line ${line} has no code to stop on.`
      if (!resolved.lines.has(target)) session.toggleLine(target)
      source.show(target, 'center')
      return null
    },
    removeBreakpoint(id) {
      breakpoints.remove(id)
      breakpointsChanged()
    },
    enableBreakpoint(id, on) {
      breakpoints.setEnabled(id, on)
      breakpointsChanged()
    },
    clearBreakpoints() {
      breakpoints.clear()
      breakpointsChanged()
    },
    goToBreakpoint(b) {
      const places = resolved.places.get(b.id) ?? []
      if (b.kind === 'line') {
        const line = toBuildLine(b.line)
        if (line !== null) source.focusLine(line)
      } else if (places.length) disasm.focusPc(places[0])
    },
    selectFrame(i) {
      if (i < 0 || i >= frames.length) return
      selectedFrame = i
      refreshState()
      source.refresh()
      disasm.refresh()
      if (frames[i].line) source.show(frames[i].line, 'center')
      disasm.show(frames[i].pc)
      calls.el.querySelector(`[data-index="${i}"]`)?.focus?.()
    },
    showLine(line) {
      source.show(line, 'center')
    },
    revealCode(line) {
      app.reveal?.('code', { line: toCodeLine(line) ?? line })
    },
    /** The text of a line of the code being edited (breakpoints keep these line numbers). */
    codeLineText(line) {
      return (normalizeCode(workspace.cart.code).split('\n')[line - 1] ?? '').trim()
    },
    /** True when a line of the edited code has no counterpart in the build on show. */
    lineEdited(line) {
      return stale && toBuildLine(line) === null
    },
    addWatch(text) {
      const name = String(text ?? '').trim()
      if (!name) return 'Type the name of a global.'
      if (watches.includes(name)) return `${name} is already watched.`
      if (program) {
        const at = program.values.resolve(machine.ram, name)
        if (!at.ok && !/is nil/.test(at.error)) return at.error
      }
      watches = [...watches, name]
      save()
      refreshLower(true)
      return null
    },
    watchAll() {
      if (!program) return
      const names = program.values.globals.map((g) => g.name).filter((n) => !watches.includes(n))
      watches = [...watches, ...names]
      save()
      refreshLower(true)
    },
    removeWatch(name) {
      watches = watches.filter((w) => w !== name)
      save()
      refreshLower(true)
    },
  }

  // ---------------------------------------------------------------------------
  // The page

  const btn = (icon, label, shortcut, action, extra = {}) =>
    ui.iconButton({ icon, label, shortcut, kind: 'default', onClick: action, class: 'debug-btn', ...extra })
  const runBtn = btn('play', 'Run from the start', null, () => app.run({ quiet: false }))
  const pauseBtn = btn('pause', 'Pause', 'f6', () => control.pause())
  const continueBtn = btn('continue', 'Continue', 'f5', () => control.continue())
  const lineBtn = btn('arrow-down', 'Step to the next line (over calls)', 'f8', () => step(() => control.stepLine()))
  const overBtn = btn('redo', 'Step over: one instruction; a call runs until it returns', 'f10', () => step(() => control.stepOver()))
  const intoBtn = btn('step', 'Step one instruction (into calls)', 'f11', () => step(() => control.stepInstruction()))
  const outBtn = btn('arrow-up', 'Step out: run until this function returns', 'shift+f11', () => step(() => control.stepOut()))
  const frameBtn = btn('step-frame', 'Step one frame', 'f7', () => step(() => control.stepFrame()))
  for (const [b, id] of [[runBtn, 'run'], [pauseBtn, 'pause'], [continueBtn, 'continue'], [lineBtn, 'step-line'], [overBtn, 'step-over'], [intoBtn, 'step-instruction'], [outBtn, 'step-out'], [frameBtn, 'step-frame']]) {
    b.dataset.action = id
  }
  const lamp = h('span.debug-lamp', { 'aria-hidden': 'true' })
  const statusText = h('span.debug-status__text')
  const status = h('div.debug-status', { role: 'status', 'aria-live': 'polite' }, lamp, statusText)
  const toolbar = ui.toolbar({ label: 'Debugger', strip: true, class: 'debug-toolbar' }, runBtn, ui.separator(), pauseBtn, continueBtn, ui.separator(), lineBtn, overBtn, intoBtn, outBtn, frameBtn, ui.separator(), status)

  const strip = cpuStrip(session)
  const banners = h('div.debug-banners')
  const source = sourceView(session)
  const disasm = disasmView(session)
  const stack = stackPanel(session)
  const calls = callsPanel(session)
  const bpPanel = breakpointsPanel(session)
  const watch = watchPanel(session)
  const memory = memoryPanel(session)
  const video = videoPanel(session)
  const sound = soundPanel(session)
  const trace = tracePanel(session)

  const prefs = store.get({})
  const upperPanels = { stack, calls, breakpoints: bpPanel }
  const lowerPanels = { watch, memory, video, sound, trace }
  let upperTab = upperPanels[prefs.view?.upper] ? prefs.view.upper : 'stack'
  let lowerTab = lowerPanels[prefs.view?.lower] ? prefs.view.lower : 'watch'

  const upperBody = h('div.debug-tabbox__body', null, stack.el, calls.el, bpPanel.el)
  const lowerBody = h('div.debug-tabbox__body', null, watch.el, memory.el, video.el, sound.el, trace.el)
  const upperTabs = ui.tabs({
    label: 'Where the program is',
    size: 'sm',
    active: upperTab,
    items: [{ id: 'stack', label: 'Stack' }, { id: 'calls', label: 'Calls' }, { id: 'breakpoints', label: 'Breakpoints' }],
    onChange: (id) => {
      upperTab = id
      showTabs()
      refreshState()
      bpPanel.refresh()
      saveView()
    },
  })
  const lowerTabs = ui.tabs({
    label: 'Machine',
    size: 'sm',
    active: lowerTab,
    items: [{ id: 'watch', label: 'Watch' }, { id: 'memory', label: 'Memory' }, { id: 'video', label: 'Video' }, { id: 'sound', label: 'Sound' }, { id: 'trace', label: 'Trace' }],
    onChange: (id) => {
      lowerTab = id
      showTabs()
      lowerPanels[id].activate?.()
      refreshLower(true)
      saveView()
    },
  })
  const upper = h('section.debug-tabbox', { 'aria-label': 'Stack, calls and breakpoints' }, upperTabs.el, upperBody)
  const lower = h('section.debug-tabbox', { 'aria-label': 'Watch, memory, video, sound and trace' }, lowerTabs.el, lowerBody)

  const codeSplit = ui.split({ first: source.el, second: disasm.el, direction: 'column', fixed: 'second', size: 260, min: 120, max: 720, storageKey: 'lantern.split.debug.code', label: 'Resize source and disassembly' })
  const sideSplit = ui.split({ first: upper, second: lower, direction: 'column', fixed: 'first', size: 250, min: 120, max: 720, storageKey: 'lantern.split.debug.inspect', label: 'Resize the inspector panels' })
  const mainSplit = ui.split({ first: codeSplit.el, second: sideSplit.el, direction: 'row', fixed: 'second', size: 380, min: 280, max: 720, storageKey: 'lantern.split.debug.side', label: 'Resize code and inspector' })
  const emptyBox = h('div.debug-empty', { hidden: true })
  const main = h('div.debug-main', null, mainSplit.el, emptyBox)
  const root = h('div.debug', { dataset: { state: runtime.state } }, toolbar, strip.el, banners, main)
  el.appendChild(root)
  showTabs()

  // Keyboard: the debugger's chords while focus is inside it.
  const bindings = [
    ['f5', () => (runtime.state === 'paused' ? control.continue() : runtime.state === 'running' ? control.pause() : app.run())],
    ['f6', () => control.pause()],
    ['f8', () => step(() => control.stepLine())],
    ['f10', () => step(() => control.stepOver())],
    ['f11', () => step(() => control.stepInstruction())],
    ['shift+f11', () => step(() => control.stepOut())],
    ['f7', () => step(() => control.stepFrame())],
    ['f9', () => {
      const line = session.currentLine()
      if (line) session.toggleLine(line)
    }],
  ]
  for (const [chord, fn] of bindings) ui.keys.bind(root, chord, fn, { whileTyping: true, repeat: /^(shift\+)?f(7|8|10|11)$/.test(chord) })

  function showTabs() {
    for (const [id, p] of Object.entries(upperPanels)) p.el.hidden = id !== upperTab
    for (const [id, p] of Object.entries(lowerPanels)) p.el.hidden = id !== lowerTab
  }

  // ---------------------------------------------------------------------------
  // Following the console and the workspace

  function step(fn) {
    if (!fn()) {
      if (runtime.state === 'running') say('Pause the console first.', 'info')
      else if (runtime.state === 'off') say('Run the cart first.', 'info')
    }
    updateToolbar()
  }

  /** Pick the program to show: the ROM on the console, or else the last good build. */
  function syncProgram() {
    const build = workspace.lastBuild
    const rom = machine.rom ?? (build?.ok ? build.rom : null)
    const next = rom ? programOf(rom) : null
    if (next !== program) {
      program = next
      programVersion++
      control.setProgram(machine.rom && program?.rom === machine.rom ? program : null)
      source.setProgram(program)
      disasm.setProgram(program)
      stack.tree.reset()
      frames = []
      selectedFrame = 0
    } else if (machine.rom && program?.rom === machine.rom) control.setProgram(program)
    syncStale()
  }

  function syncStale() {
    stale = Boolean(program && normalizeCode(program.source) !== normalizeCode(workspace.cart.code))
    if (stale) {
      toBuildLine = lineMapping(normalizeCode(workspace.cart.code), normalizeCode(program.source))
      toCodeLine = lineMapping(normalizeCode(program.source), normalizeCode(workspace.cart.code))
    } else {
      toBuildLine = (line) => line
      toCodeLine = (line) => line
    }
    resolveBreakpoints()
    updateBanners()
  }

  function resolveBreakpoints() {
    resolved = breakpoints.resolve(program, toBuildLine)
    control.setBreakpoints(machine.rom && program?.rom === machine.rom ? resolved.pcs : [])
  }

  function breakpointsChanged() {
    resolveBreakpoints()
    save()
    source.refresh()
    disasm.refresh()
    bpPanel.refresh()
    updateStatus()
  }

  function onState(e) {
    const { state, previous } = e.detail
    if (state === 'running' && (previous === 'off' || previous === 'fault' || previous === 'halted')) booted('Console started')
    if (state === 'off' && previous !== 'off') {
      frames = []
      lastStop = null
    }
    syncProgram()
    root.dataset.state = state
    updateToolbar()
    updateBanners()
    updateStatus()
    if (state === 'running') {
      // Panels that need a stopped machine show their hint now, not at every refresh.
      refreshState()
      source.refresh()
      disasm.refresh()
    }
    if (state === 'off') refreshAll()
  }

  function booted(note) {
    traces.add(note, 'note')
    cpuHistory.clear()
    frameStartCycles = 0
    presentedSeen = runtime.stats.presented
    lagSeen = runtime.stats.lagTicks
    lastRam = prevRam = null
    lastLocals = new Map()
    prevLocals = new Map()
  }

  function onStop(e) {
    lastStop = e.detail
    if (program && machine.rom === program.rom) frames = stackFrames(program, machine.cpu, machine.callStack())
    else frames = []
    selectedFrame = 0
    prevRam = lastRam
    lastRam = machine.ram.slice()
    prevLocals = lastLocals
    lastLocals = new Map()
    for (const f of frames) for (const l of f.locals) lastLocals.set(`${f.depth}:${f.fn?.name}:${l.name}`, l.value)
    root.dataset.stop = lastStop.reason
    updateToolbar()
    updateBanners()
    updateStatus()
    if (e.detail.reason === 'breakpoint' && app.activeTool !== 'debug') app.showTool?.('debug')
    refreshAll()
    const line = frames[0]?.line
    if (line) source.show(line, 'center')
    disasm.show(machine.cpu.pc)
  }

  function onBusy() {
    root.dataset.busy = String(control.busy)
    updateToolbar()
    updateStatus()
    if (control.busy) {
      refreshState()
      source.refresh()
      disasm.refresh()
    }
  }

  function onFrame() {
    const cpu = machine.cpu
    if (cpu.cycles < frameStartCycles) booted('Console reset')
    const st = runtime.stats
    const count = Math.max(1, st.presented - presentedSeen)
    const late = st.lagTicks > lagSeen ? 1 : 0
    presentedSeen = st.presented
    lagSeen = st.lagTicks
    cpuHistory.push((cpu.cycles - frameStartCycles) / count, late)
    frameStartCycles = cpu.cycles
    if (!active) return
    const now = performance.now()
    if (runtime.state === 'running' && now - lastLive >= LIVE_REFRESH_MS) {
      lastLive = now
      refreshLive()
    }
  }

  function onTrace(e) {
    traces.add(e.detail)
  }

  function onWorkspaceChange(e) {
    if (e.detail?.section !== 'code') return
    const next = workspace.cart.code
    if (next !== code) {
      if (breakpoints.followEdit(normalizeCode(code), normalizeCode(next))) save()
      code = next
    }
    syncStale()
    source.refresh()
    disasm.refresh()
    // The panel quotes the edited code, so any code edit can change what it shows.
    bpPanel.invalidate()
    bpPanel.refresh()
  }

  function onWorkspaceLoad() {
    save()
    cartKey = keyOfCart()
    saved = loadSaved(cartKey)
    breakpoints = saved.breakpoints
    watches = saved.watches
    code = workspace.cart.code
    traces.clear()
    syncProgram()
    refreshAll()
  }

  function onBuild() {
    if (machine.rom === null) {
      syncProgram()
      refreshAll()
    }
  }

  runtime.addEventListener('state', onState)
  runtime.addEventListener('frame', onFrame)
  runtime.addEventListener('trace', onTrace)
  control.addEventListener('stop', onStop)
  control.addEventListener('busy', onBusy)
  workspace.addEventListener('change', onWorkspaceChange)
  workspace.addEventListener('load', onWorkspaceLoad)
  workspace.addEventListener('build', onBuild)

  // ---------------------------------------------------------------------------
  // Drawing

  function updateToolbar() {
    const state = runtime.state
    const paused = state === 'paused' && !control.busy
    pauseBtn.disabled = state !== 'running'
    continueBtn.disabled = !paused
    for (const b of [lineBtn, overBtn, intoBtn, frameBtn]) b.disabled = !paused
    outBtn.disabled = !paused
    root.dataset.state = state
    root.dataset.busy = String(control.busy)
  }

  const REASONS = { breakpoint: 'at a breakpoint', step: 'after a step', pause: 'paused', frame: 'after a frame' }

  function updateStatus() {
    const state = runtime.state
    let text = ''
    let kind = state
    if (machine.rom === null || state === 'off') {
      text = program ? 'The console is off. Run the cart to debug it.' : 'Nothing to debug yet.'
    } else if (control.busy) {
      text = { over: 'Running until the call returns…', out: 'Running until the function returns…', line: 'Running to the next line…' }[control.run?.kind] ?? 'Running…'
      kind = 'busy'
    } else if (state === 'running') {
      text = resolved.pcs.size ? `Running · ${resolved.pcs.size} breakpoint${resolved.pcs.size === 1 ? '' : 's'} armed` : 'Running'
    } else if (state === 'paused') {
      const pc = machine.cpu.pc
      const where = program ? describeWhere(pc) : hex4(pc)
      const why = runtime.pauseReason === 'hidden' ? 'paused while the tab was hidden' : REASONS[lastStop?.reason] ?? 'paused'
      text = session.entryFinished() ? `Between entries (${why}): the next step starts the next entry` : `${where} · ${why}`
    } else if (state === 'fault') {
      const f = machine.fault
      text = `Fault ${f?.name ?? ''} at ${program ? describeWhere(f?.pc ?? 0).replace(/^Line /, 'line ') : hex4(f?.pc ?? 0)}`
    } else if (state === 'halted') text = 'Halted: the program ran HALT.'
    statusText.textContent = text
    statusText.title = text // the toolbar can be too narrow for the whole sentence
    lamp.dataset.kind = kind
  }

  function describeWhere(pc) {
    const fn = program.functionAt(pc)
    const at = program.lineAt(pc)
    if (!fn) return hex4(pc)
    return at ? `Line ${at.line} in ${fn.name}()` : `${fn.name}()`
  }

  function updateBanners() {
    const items = []
    const state = runtime.state
    if (state === 'fault' && machine.fault) {
      const f = machine.fault
      const at = program?.lineAt(f.pc)
      const fn = program?.functionAt(f.pc)
      const text = at ? (program.sourceLines[at.line - 1] ?? '').trim() : ''
      items.push(
        h('div.debug-banner.debug-banner--fault', { role: 'alert' },
          ui.icon('error', { label: 'Fault' }),
          h('div.debug-banner__text', null,
            h('p.debug-banner__title', null, `${f.name}${fn ? ` in ${fn.name}()` : ''}${at ? `, line ${at.line}` : ''}`),
            text && h('code.debug-banner__code', null, text),
            h('p', null, f.message),
            h('p.debug-banner__help', null, explainFault(f))),
          h('div.debug-banner__actions', null,
            at && ui.button({ label: 'Show in Code', icon: 'code', size: 'sm', onClick: () => session.revealCode(at.line) }),
            ui.button({ label: 'Run again', icon: 'reset', size: 'sm', onClick: () => app.run() })))
      )
    }
    if (stale && machine.rom !== null && program?.rom === machine.rom) {
      items.push(
        h('div.debug-banner.debug-banner--stale', { role: 'note' },
          ui.icon('info', { scale: 1 }),
          h('p.debug-banner__text', null, 'The code has changed since this build. You are debugging the build that is running; Run to debug your edits.'),
          ui.button({ label: 'Run', icon: 'play', size: 'sm', onClick: () => app.run() }))
      )
    }
    banners.replaceChildren(...items)
    root.dataset.stale = String(stale)

    const build = workspace.lastBuild
    emptyBox.hidden = program !== null
    if (!program) {
      const failed = build && !build.ok
      emptyBox.replaceChildren(
        ui.emptyState({
          icon: 'debug',
          title: failed ? 'The cart does\nnot build' : 'Nothing to debug yet',
          text: failed ? 'Fix the problems listed under the preview, then run the cart to debug it.' : 'Run the cart to see its code, set breakpoints and step through it.',
          actions: ui.button({ label: 'Run', icon: 'play', kind: 'primary', onClick: () => app.run() }),
        })
      )
    }
    source.setNote(stale ? 'running build' : '')
  }

  function refreshState() {
    if (!active) return
    upperPanels[upperTab].refresh()
  }

  function refreshLower(force = false) {
    if (!active) return
    const p = lowerPanels[lowerTab]
    p.refresh(force)
  }

  function timed(fn, live) {
    const t0 = performance.now()
    fn()
    const ms = performance.now() - t0
    stats.refreshes++
    if (live) stats.liveRefreshes++
    stats.totalMs += ms
    stats.lastMs = ms
    if (ms > stats.maxMs) stats.maxMs = ms
  }

  /** While running: the strip, the graph and the panel on show in the lower box. */
  function refreshLive() {
    timed(() => {
      strip.refresh()
      refreshLower()
    }, true)
  }

  /** Everything on show. */
  function refreshAll() {
    if (!active) return
    timed(() => {
      strip.refresh()
      source.refresh()
      disasm.refresh()
      refreshState()
      bpPanel.refresh()
      refreshLower(true)
      updateToolbar()
      updateStatus()
    }, false)
  }

  function say(message, kind = 'info') {
    ui.toast(message, kind)
  }

  // ---------------------------------------------------------------------------
  // Remembering breakpoints and watches per cart

  function keyOfCart() {
    return workspace.slug ? `slug:${workspace.slug}` : `title:${workspace.cart.meta.title ?? ''}`
  }

  function loadSaved(key) {
    const data = store.get({})
    const entry = data?.carts?.[key]
    return {
      breakpoints: BreakpointList.fromJSON(entry?.breakpoints),
      watches: Array.isArray(entry?.watches) ? entry.watches.filter((w) => typeof w === 'string').slice(0, 200) : [],
    }
  }

  function save() {
    const data = store.get({}) ?? {}
    const carts = { ...(data.carts ?? {}) }
    delete carts[cartKey]
    if (breakpoints.items.length || watches.length) carts[cartKey] = { breakpoints: breakpoints.toJSON(), watches }
    const keys = Object.keys(carts)
    while (keys.length > CARTS_REMEMBERED) delete carts[keys.shift()]
    store.set({ ...data, carts })
  }

  function saveView() {
    const data = store.get({}) ?? {}
    store.set({ ...data, view: { upper: upperTab, lower: lowerTab } })
  }

  // ---------------------------------------------------------------------------
  // Start

  if (machine.rom === null && !workspace.lastBuild) {
    try {
      workspace.build()
    } catch {
      // A cart that cannot be built shows the empty state; the frame reports why.
    }
  }
  syncProgram()
  if (runtime.state === 'paused' || runtime.state === 'fault' || runtime.state === 'halted') {
    if (program && machine.rom === program.rom) frames = stackFrames(program, machine.cpu, machine.callStack())
    lastRam = machine.ram.slice()
  }
  if (machine.traceLog.length) {
    traces.add('Earlier traces', 'note')
    for (const t of machine.traceLog.slice(-traces.limit)) traces.add(t)
  }
  updateToolbar()
  updateBanners()
  updateStatus()

  // For tests and the performance check (docs: tests/ui/tool-debug/).
  root.debugTool = { session, control, stats, panels: { strip, source, disasm, stack, calls, breakpoints: bpPanel, watch, memory, video, sound, trace }, get active() { return active } }

  return {
    activate() {
      active = true
      lowerPanels[lowerTab].activate?.()
      video.activate?.()
      refreshAll()
      const line = frames[selectedFrame]?.line
      if (line) source.show(line, 'center')
      if (frames.length) disasm.show(frames[selectedFrame].pc)
    },
    deactivate() {
      active = false
    },
    reveal(target) {
      if (target && Number.isInteger(target.pc) && program) disasm.focusPc(target.pc)
      else if (target && Number.isInteger(target.line)) source.focusLine(toBuildLine(target.line) ?? target.line)
    },
    unmount() {
      if (!alive) return
      alive = false
      active = false
      save()
      runtime.removeEventListener('state', onState)
      runtime.removeEventListener('frame', onFrame)
      runtime.removeEventListener('trace', onTrace)
      control.removeEventListener('stop', onStop)
      control.removeEventListener('busy', onBusy)
      workspace.removeEventListener('change', onWorkspaceChange)
      workspace.removeEventListener('load', onWorkspaceLoad)
      workspace.removeEventListener('build', onBuild)
      control.dispose()
      ui.keys.unbind(root)
      ui.keys.unbind(source.list.el)
      ui.keys.unbind(disasm.list.el)
      source.list.destroy()
      disasm.list.destroy()
      memory.destroy()
      video.destroy()
      trace.destroy()
      strip.destroy()
      root.remove()
    },
  }
}
