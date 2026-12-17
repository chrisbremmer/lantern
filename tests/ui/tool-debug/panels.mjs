// The Debug tool's panels on a cart written for it (structs, arrays, refs, strings,
// locals, recursion, a fault), on the new-cart route "#studio":
//   locals and the data stack, the call stack, watch trees expanded and edited,
//   memory with jump-to-address, video, sound, trace, a fault explained, and the cost
//   of refreshing the panels while the console runs.
//
//   node scripts/browser.js run tests/ui/tool-debug/panels.mjs
//
// Screenshots go to out/ui/tool-debug/.

import { openStudio, check, equal } from '../studio/helpers.mjs'

const OUT = 'out/ui/tool-debug'

const CODE = `struct P { x: fix, y: fix, alive: bool, name: str, kids: int[3] }
var ps: P[4]
var hero: ref P
var score = 0
var speed = 1.5
var title = "Debug me"
var frames = 0

fn depth(n: int, acc: int) -> int {
  let here = n * 2
  if n == 0 { return acc }
  return depth(n - 1, acc + here)
}

fn init() {
  ps[1].x = 3.0
  ps[1].alive = true
  ps[1].name = "Ann"
  ps[1].kids[2] = 7
  hero = &ps[1]
  music(0)
}

fn update() {
  frames += 1
  score = depth(3, 0)
  trace(frames)
  if held(BTN_B) { score = score / (frames - frames) }
}

fn draw() {
  clear(1)
  rect(8, 8, 40, 20, 9)
  print(title, 8, 40, 7)
}`

const LINE_HERE = 10 // let here = n * 2
const LINE_FAULT = 28

function tool(page, fn, ...args) {
  return page.eval(`(${fn})(document.querySelector('.debug').debugTool, ...${JSON.stringify(args)})`)
}

async function waitStop(page, what) {
  try {
    await page.waitFor(`document.querySelector('.debug')?.dataset.busy === 'false' && ['paused', 'fault'].includes(document.querySelector('.debug').dataset.state)`, 4000)
  } catch {
    throw new Error(`${what}: the debugger did not stop; status "${await page.text('.debug-status__text')}"`)
  }
  await page.frames(2)
}

async function tab(page, id) {
  await page.click(`.debug .lt-tab[data-id=${id}]`)
  await page.wait(200)
}

export default async function run(page) {
  await page.size(1280, 800)
  await page.goto('#library')
  await page.eval(() => {
    for (const k of Object.keys(localStorage)) if (k.startsWith('lantern.tool.debug') || k.startsWith('lantern.split.debug')) localStorage.removeItem(k)
  })
  await openStudio(page, '#studio')
  await page.click('.lt-tab[data-id=debug]')
  await page.waitFor(`document.querySelector('.studio-tool[data-tool=debug]')?.dataset.state === 'ready'`, 5000)
  await page.frames(2)
  await page.screenshot(`${OUT}/panels-0-new-cart.png`)

  // Put the test program in the cart (an undoable edit, as the Code tool would).
  await page.eval((code) => window.lantern.workspace.edit('code', 'Test program', (cart) => { cart.code = code }), CODE)
  // The frame rebuilds 350 ms after the edit; the debugger then shows the new code.
  await page.waitFor(`document.querySelector('.debug').dataset.stale === 'false'`, 2000)
  check(await page.exists('.debug-disasm .debug-dis--fn'), 'the new build is disassembled before it runs')

  // A breakpoint on `let here = n * 2`, then Run and continue down the recursion.
  await tool(page, (t, line) => t.session.toggleLine(line), LINE_HERE)
  await page.click('.studio-preview [data-action=run]')
  await waitStop(page, 'run to the breakpoint')
  for (let i = 0; i < 3; i++) {
    await page.click('.debug [data-action=continue]')
    await waitStop(page, `continue ${i + 1}`)
  }
  let s = await tool(page, (t) => ({
    frames: t.session.frames.map((f) => `${f.fn?.name}:${f.line}`),
    locals: [...document.querySelectorAll('.debug-panel--stack .debug-tree__row')].map((r) => r.textContent),
    cells: document.querySelectorAll('.debug-cells__row').length,
  }))
  equal(s.frames, ['depth:10', 'depth:12', 'depth:12', 'depth:12', 'update:26'], 'frames in the recursion')
  check(s.locals.some((l) => /^n\s*0/.test(l.replace(/\s+/g, ' ').trim()) || /n.*0.*int/.test(l)), `locals show n: ${JSON.stringify(s.locals)}`)
  check(s.cells >= 8, `data stack rows: ${s.cells}`)
  await page.screenshot(`${OUT}/panels-1-stack.png`)

  // Calls: choose the outer frame; the source marks its line.
  await tab(page, 'calls')
  const items = await page.eval(() => [...document.querySelectorAll('.debug-calls__item')].map((r) => r.textContent.replace(/\s+/g, ' ').trim()))
  equal(items.length, 5, 'call stack rows')
  check(/depth\(n: 0/.test(items[0]) || /depth\(0/.test(items[0]) || /depth/.test(items[0]), `innermost call: ${items[0]}`)
  await page.click('.debug-calls__item[data-index="4"]')
  await page.frames(2)
  equal(await page.eval(() => [...document.querySelectorAll('.debug-source .debug-line.is-frame')].map((r) => Number(r.dataset.line))), [26], 'line of the selected outer frame')
  await page.screenshot(`${OUT}/panels-2-calls.png`)

  // Watch: everything; expand ps, ps[1], hero.
  await tool(page, (t) => t.session.clearBreakpoints())
  await tab(page, 'stack')
  await page.click('.debug-panel--watch .debug-panel__bar .lt-btn')
  await page.frames(2)
  for (const path of ['ps', 'ps[1]', 'hero']) {
    await page.click(`.debug-panel--watch .debug-tree__row[data-path="${path}"] .debug-tree__toggle`)
    await page.frames(1)
  }
  const watch = await page.eval(() => Object.fromEntries([...document.querySelectorAll('.debug-panel--watch .debug-tree__row')].map((r) => [r.dataset.path, r.querySelector('.debug-tree__value')?.textContent])))
  equal(watch['speed'], '1.5', 'fix global')
  equal(watch['title'], '"Debug me"', 'str global')
  equal(watch['ps[1].x'], '3.0', 'struct field in an array')
  equal(watch['ps[1].name'], '"Ann"', 'str field')
  equal(watch['ps[1].alive'], 'true', 'bool field')
  check(/ps\[1\]/.test(watch['hero']), `ref global names what it points at: ${watch['hero']}`)
  check(Object.keys(watch).some((k) => k.startsWith('hero.')) , 'a ref expands to the struct it points at')
  await page.screenshot(`${OUT}/panels-3-watch.png`)

  // Edit a fix value (speed = 2.25) and a bool, through the tree.
  await page.click('.debug-panel--watch .debug-tree__row[data-path="speed"] .debug-tree__value', { count: 2 })
  await page.type('.debug-tree__input', '2.25\n', { clear: true })
  await page.frames(2)
  equal(await page.text('.debug-panel--watch .debug-tree__row[data-path="speed"] .debug-tree__value'), '2.25', 'speed after editing')
  await page.click('.debug-panel--watch .debug-tree__row[data-path="ps[1].alive"] .debug-tree__value', { count: 2 })
  await page.type('.debug-tree__input', 'maybe\n', { clear: true })
  await page.frames(2)
  check(await page.exists('.debug-tree__input[aria-invalid=true]'), 'a bad value is refused in place')
  await page.screenshot(`${OUT}/panels-4-bad-edit.png`)
  await page.key('Escape')
  await page.frames(1)

  // Memory: jump to the palette registers and to a global by name.
  await tab(page, 'memory')
  await page.type('.debug-panel--mem .lt-text__input', 'PALETTE\n', { clear: true })
  await page.frames(3)
  const mem1 = await page.text('.debug-mem__footer')
  check(/0x71/.test(mem1) && /PALETTE/i.test(mem1), `memory footer after jumping to PALETTE: ${mem1}`)
  await page.screenshot(`${OUT}/panels-5-memory-regs.png`)
  await page.type('.debug-panel--mem .lt-text__input', 'score\n', { clear: true })
  await page.frames(3)
  const mem2 = await page.text('.debug-mem__footer')
  check(/0x80/.test(mem2) && /score/.test(mem2), `memory footer after jumping to score: ${mem2}`)
  await page.screenshot(`${OUT}/panels-6-memory-globals.png`)

  // Video, sound, trace while the console runs.
  await page.click('.debug [data-action=continue]')
  await page.waitFor(`document.querySelector('.debug').dataset.state === 'running'`, 2000)
  await page.wait(400)
  await tab(page, 'video')
  await page.wait(400)
  const lit = await page.eval(() => {
    const c = document.querySelector('.debug-panel--video canvas')
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
    const seen = new Set()
    for (let i = 0; i < d.length; i += 4) seen.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2])
    return seen.size
  })
  check(lit >= 2, `the VRAM view shows the picture (${lit} colours)`)
  await page.screenshot(`${OUT}/panels-7-video.png`)
  await tab(page, 'sound')
  await page.wait(300)
  const snd = await page.eval(() => [...document.querySelectorAll('.debug-snd__row')].map((r) => r.textContent.replace(/\s+/g, ' ').trim()))
  check(snd.length >= 4, `sound rows: ${JSON.stringify(snd)}`)
  await page.screenshot(`${OUT}/panels-8-sound.png`)
  await tab(page, 'trace')
  await page.wait(400)
  const traceCount = await page.eval(() => document.querySelectorAll('.debug-trace__line').length)
  check(traceCount > 5, `trace lines while running: ${traceCount}`)
  await page.screenshot(`${OUT}/panels-9-trace.png`)
  await page.click('.debug-panel--trace [data-action=clear-trace]')
  await page.frames(1)
  check((await page.eval(() => document.querySelector('.debug').debugTool.session.traces.lines.length)) <= 4, 'trace cleared')

  // The cost of refreshing while running, per panel on show, against the console's
  // own tick time; and nothing at all while the Debug tab is hidden.
  const reset = () => page.eval(() => {
    const t = document.querySelector('.debug').debugTool
    Object.assign(t.stats, { liveRefreshes: 0, refreshes: 0, totalMs: 0, maxMs: 0 })
  })
  const measure = () => page.eval(() => {
    const t = document.querySelector('.debug').debugTool
    const st = t.session.runtime.stats
    return { refreshes: t.stats.refreshes, live: t.stats.liveRefreshes, avgMs: +(t.stats.totalMs / Math.max(1, t.stats.refreshes)).toFixed(2), maxMs: +t.stats.maxMs.toFixed(2), fps: st.fps, tickMs: +st.tickMs.toFixed(3), peakTickMs: +st.peakTickMs.toFixed(3) }
  })
  for (const id of ['watch', 'memory', 'video', 'sound', 'trace']) {
    await tab(page, id)
    await reset()
    await page.wait(2000)
    const cost = await measure()
    console.log(`refresh cost, ${id}, 2 s running:`, JSON.stringify(cost))
    check(cost.live >= 10 && cost.live <= 26, `${id}: about ten refreshes a second (${cost.live} in 2 s)`)
    check(cost.avgMs < 4, `${id}: a refresh takes under 4 ms on average (${cost.avgMs} ms)`)
    check(cost.fps >= 55, `${id}: the console keeps 60 fps while the panels refresh (${cost.fps})`)
  }
  await tab(page, 'watch')
  await page.click('.lt-tab[data-id=code]')
  await reset()
  await page.wait(1000)
  const hidden = await measure()
  console.log('refresh cost, Debug tab hidden, 1 s:', JSON.stringify(hidden))
  equal(hidden.refreshes, 0, 'refreshes while the Debug tab is hidden')
  await page.click('.lt-tab[data-id=debug]')
  await page.frames(2)

  // A fault: hold B, so update() divides by zero; the debugger explains it.
  await page.eval(() => document.querySelector('.studio-preview canvas').focus())
  await page.keyDown('KeyX')
  await page.waitFor(`document.querySelector('.debug').dataset.state === 'fault'`, 3000)
  await page.keyUp('KeyX')
  await page.wait(250)
  const f = await page.eval(() => ({
    banner: document.querySelector('.debug-banner--fault')?.textContent ?? '',
    lines: [...document.querySelectorAll('.debug-source .debug-line.is-fault')].map((r) => Number(r.dataset.line)),
    pcs: [...document.querySelectorAll('.debug-disasm .debug-dis.is-fault')].map((r) => Number(r.dataset.pc)),
    faultPc: document.querySelector('.debug').debugTool.session.machine.fault?.pc,
    tool: document.querySelector('.studio')?.dataset.tool,
  }))
  check(/DIV_ZERO/.test(f.banner) && /update/.test(f.banner) && /line 28/.test(f.banner), `fault banner: ${f.banner}`)
  equal(f.lines, [LINE_FAULT], 'source line marked as the fault')
  equal(f.pcs, [f.faultPc], 'the faulting instruction is marked in the disassembly')
  await page.screenshot(`${OUT}/panels-10-fault.png`)

  // Narrow tool area.
  await page.size(1024, 700)
  await page.wait(300)
  await page.screenshot(`${OUT}/panels-11-1024.png`)

  // Undo the program edit (the cart goes back to the starter code).
  await page.eval(() => window.lantern.workspace.undo())
  await page.frames(2)
  console.log('panels: ok')
}
