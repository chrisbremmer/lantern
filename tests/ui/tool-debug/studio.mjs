// The Debug tool in the real studio, on the Hello Lantern cart:
// set a breakpoint on a source line, run, stop there, step, watch a global change,
// edit a value, continue; breakpoints follow code edits through undo and redo;
// switching tabs away and back keeps the state.
//
//   node scripts/browser.js run tests/ui/tool-debug/studio.mjs
//
// Screenshots go to out/ui/tool-debug/.

import { openStudio, check, equal } from '../studio/helpers.mjs'

const OUT = 'out/ui/tool-debug'

/** What the debugger shows, in one object. */
function debugState(page) {
  return page.eval(() => {
    const root = document.querySelector('.debug')
    const t = root.debugTool
    const q = (s) => root.querySelector(s)
    const m = t.session.machine
    return {
      state: root.dataset.state,
      stop: root.dataset.stop ?? null,
      status: q('.debug-status__text')?.textContent ?? '',
      pc: m.cpu.pc,
      currentLines: [...root.querySelectorAll('.debug-source .debug-line.is-current')].map((r) => Number(r.dataset.line)),
      currentPcs: [...root.querySelectorAll('.debug-disasm .debug-dis.is-current')].map((r) => Number(r.dataset.pc)),
      bpLines: [...root.querySelectorAll('.debug-source .debug-line')].filter((r) => r.querySelector('.debug-dot.is-on')).map((r) => Number(r.dataset.line)),
      bpItems: [...root.querySelectorAll('.debug-bps__item')].map((r) => r.textContent.replace(/\s+/g, ' ').trim()),
      regs: [...root.querySelectorAll('.debug-reg')].map((r) => r.textContent),
      watch: [...root.querySelectorAll('.debug-panel--watch .debug-tree__row')].map((r) => ({
        path: r.dataset.path,
        value: r.querySelector('.debug-tree__value')?.textContent,
        changed: r.classList.contains('is-changed'),
      })),
      locals: [...root.querySelectorAll('.debug-panel--stack .debug-tree__row')].map((r) => r.textContent),
      calls: [...root.querySelectorAll('.debug-calls__item')].map((r) => r.textContent.replace(/\s+/g, ' ').trim()),
      fault: q('.debug-banner--fault')?.textContent ?? null,
      stale: root.dataset.stale,
      buttons: Object.fromEntries([...root.querySelectorAll('.debug-toolbar [data-action]')].map((b) => [b.dataset.action, !b.disabled])),
      stats: { ...t.stats },
      frameLine: t.session.frames[0]?.line ?? null,
      bps: t.session.breakpoints.items.map((b) => b.line ?? b.pc),
    }
  })
}

/** Scroll the source so a line is on screen, then click its gutter. */
async function clickGutter(page, line) {
  await page.eval((n) => {
    const vp = document.querySelector('.debug-source')
    vp.scrollTop = Math.max(0, (n - 4) * 20)
  }, line)
  await page.frames(2)
  await page.click(`.debug-source .debug-line[data-line="${line}"] .debug-gutter`)
  await page.frames(1)
}

async function waitStop(page, reason, what) {
  try {
    await page.waitFor(`document.querySelector('.debug')?.dataset.state === 'paused' && document.querySelector('.debug').dataset.stop === '${reason}' && document.querySelector('.debug').dataset.busy === 'false'`, 4000)
  } catch {
    throw new Error(`${what}: the debugger did not stop (${reason}); it shows ${JSON.stringify(await debugState(page))}`)
  }
  await page.frames(1)
}

export default async function run(page) {
  await page.size(1280, 800)
  await page.goto('#library')
  await page.eval(() => {
    for (const k of Object.keys(localStorage)) if (k.startsWith('lantern.tool.debug') || k.startsWith('lantern.split.debug')) localStorage.removeItem(k)
  })
  await openStudio(page, '#studio-hello-lantern')
  await page.click('.lt-tab[data-id=debug]')
  await page.waitFor(`document.querySelector('.studio-tool[data-tool=debug]')?.dataset.state === 'ready' && document.querySelector('.debug-source .debug-line')`, 5000)
  await page.frames(2)

  // Before running: the source and disassembly of the last build are shown.
  let s = await debugState(page)
  equal(s.state, 'off', 'console state before Run')
  check(/Run the cart/.test(s.status), `status before Run: ${s.status}`)
  check(await page.exists('.debug-disasm .debug-dis--fn'), 'the disassembly lists functions before the first Run')
  await page.screenshot(`${OUT}/studio-1-off.png`)

  // A breakpoint on `t += 1` (code line 18), set before running.
  await clickGutter(page, 18)
  s = await debugState(page)
  equal(s.bpLines, [18], 'breakpoint lines after a gutter click')

  // Watch the two globals.
  await page.click('.debug-panel--watch .debug-panel__bar .lt-btn')
  await page.frames(2)
  s = await debugState(page)
  equal(s.watch.map((w) => w.path), ['t', 'glow'], 'watched globals')

  // Run: it stops on line 18 in update().
  await page.click('.studio-preview [data-action=run]')
  await waitStop(page, 'breakpoint', 'run to the breakpoint')
  s = await debugState(page)
  equal(s.currentLines, [18], 'current source line at the breakpoint')
  check(s.currentPcs.length === 1 && s.currentPcs[0] === s.pc, `current disassembly row ${s.currentPcs} vs pc ${s.pc}`)
  check(/Line 18 in update\(\)/.test(s.status), `status at the breakpoint: ${s.status}`)
  equal(s.watch.find((w) => w.path === 't')?.value, '0', 't at the first stop')
  check(s.locals.length === 0 || s.locals.every((l) => !/undefined/.test(l)), `locals at the breakpoint: ${JSON.stringify(s.locals)}`)
  await page.screenshot(`${OUT}/studio-2-breakpoint.png`)
  await page.click('.debug .lt-tab[data-id=calls]')
  await page.frames(2)
  s = await debugState(page)
  check(s.calls.length === 1 && /update/.test(s.calls[0]) && /18/.test(s.calls[0]), `call stack at the breakpoint: ${JSON.stringify(s.calls)}`)
  await page.screenshot(`${OUT}/studio-2b-calls.png`)
  await page.click('.debug .lt-tab[data-id=stack]')

  // Step a line: t += 1 ran, the watch shows the change.
  await page.click('.debug [data-action=step-line]')
  await waitStop(page, 'step', 'step line')
  s = await debugState(page)
  equal(s.currentLines, [19], 'line after one step')
  const tRow = s.watch.find((w) => w.path === 't')
  equal(tRow?.value, '1', 't after the step')
  check(tRow.changed, 't is highlighted as changed')
  check(!s.watch.find((w) => w.path === 'glow').changed, 'glow is not highlighted')
  await page.screenshot(`${OUT}/studio-3-stepped.png`)

  // Step instruction, then step out of update().
  const pcBefore = s.pc
  await page.click('.debug [data-action=step-instruction]')
  await page.frames(2)
  s = await debugState(page)
  check(s.pc !== pcBefore, 'step instruction moves the pc')
  await page.click('.debug [data-action=step-out]')
  await waitStop(page, 'step', 'step out of update()')
  s = await debugState(page)
  check(/Between entries|draw|update/.test(s.status), `status after step out: ${s.status}`)

  // Edit glow while paused: double-click its value, type 5, Enter.
  await page.click('.debug-panel--watch .debug-tree__row[data-path="glow"] .debug-tree__value', { count: 2 })
  await page.waitFor(`document.querySelector('.debug-tree__input')`, 2000)
  await page.type('.debug-tree__input', '5\n', { clear: true })
  await page.frames(2)
  const glow = await page.eval(() => {
    const t = document.querySelector('.debug').debugTool
    const g = t.session.program.values.byName.get('glow')
    return t.session.machine.ram[g.addr] | (t.session.machine.ram[g.addr + 1] << 8) | (t.session.machine.ram[g.addr + 2] << 16) | (t.session.machine.ram[g.addr + 3] << 24)
  })
  equal(glow, 5, 'glow in RAM after editing it')

  // Continue: it stops at the breakpoint again one frame later, with t = 1 then glow 4.
  await page.click('.debug [data-action=continue]')
  await waitStop(page, 'breakpoint', 'continue to the breakpoint')
  s = await debugState(page)
  equal(s.currentLines, [18], 'current line after continue')
  equal(s.watch.find((w) => w.path === 't')?.value, '1', 't at the second stop')
  await page.click('.debug [data-action=step-line]')
  await waitStop(page, 'step', 'step line')
  // The same with the keyboard: F8 steps a line while focus is in the debugger.
  await page.eval(() => document.querySelector('.debug-source').focus())
  await page.key('F8')
  await waitStop(page, 'step', 'step line with F8')
  s = await debugState(page)
  equal(s.frameLine, 20, 'line after F8')
  equal(s.watch.find((w) => w.path === 'glow')?.value, '4', 'glow counts down from the edited 5')
  await page.screenshot(`${OUT}/studio-4-edited.png`)

  // The Breakpoints tab lists the breakpoint; clear it there and continue: it runs.
  await page.click('.debug .lt-tab[data-id=breakpoints]')
  await page.frames(2)
  s = await debugState(page)
  check(s.bpItems.length === 1 && /18/.test(s.bpItems[0]), `breakpoint list: ${JSON.stringify(s.bpItems)}`)
  await page.screenshot(`${OUT}/studio-5-breakpoints.png`)
  await page.click('.debug-bps__item [aria-label^="Remove"]')
  await page.frames(2)
  equal((await debugState(page)).bpItems.length, 0, 'breakpoints after removing')
  await page.click('.debug [data-action=continue]')
  await page.waitFor(`document.querySelector('.debug').dataset.state === 'running'`, 2000)
  await page.wait(700)
  s = await debugState(page)
  equal(s.state, 'running', 'state after continue with no breakpoints')
  check(s.stats.liveRefreshes > 2, `panels refresh while running (${s.stats.liveRefreshes})`)
  await page.click('.debug .lt-tab[data-id=stack]')
  await page.wait(250)
  await page.screenshot(`${OUT}/studio-6-running.png`)

  // Breakpoints follow edits of the code, through undo and redo.
  await page.click('.debug [data-action=pause]')
  await waitStop(page, 'pause', 'pause')
  await clickGutter(page, 19)
  equal((await debugState(page)).bpLines, [19], 'breakpoint on line 19')
  await page.eval(() => {
    const ws = window.lantern.workspace
    ws.edit('code', 'Add a comment', (cart) => {
      cart.code = '// a new first line\n' + cart.code
    })
  })
  await page.frames(2)
  s = await debugState(page)
  equal(s.stale, 'true', 'the running build is older than the code')
  equal(await page.eval(() => document.querySelector('.debug').debugTool.session.breakpoints.items.map((b) => b.line)), [20], 'breakpoint line in the code after inserting a line')
  equal(s.bpLines, [19], 'the source of the running build still marks line 19')
  await page.screenshot(`${OUT}/studio-7-stale.png`)
  await page.eval(() => window.lantern.workspace.undo())
  await page.frames(2)
  equal(await page.eval(() => document.querySelector('.debug').debugTool.session.breakpoints.items.map((b) => b.line)), [19], 'breakpoint line after undo')
  equal((await debugState(page)).stale, 'false', 'not stale after undo')
  await page.eval(() => window.lantern.workspace.redo())
  await page.frames(2)
  equal(await page.eval(() => document.querySelector('.debug').debugTool.session.breakpoints.items.map((b) => b.line)), [20], 'breakpoint line after redo')
  await page.eval(() => window.lantern.workspace.undo())
  await page.frames(2)

  // Switch to another tool and back: still paused, same line, same breakpoint.
  s = await debugState(page)
  const before = { pc: s.pc, bp: s.bps, line: s.frameLine, state: s.state }
  await page.click('.lt-tab[data-id=code]')
  await page.frames(3)
  check(!(await page.eval(() => document.querySelector('.debug').debugTool.active)), 'debug is inactive while hidden')
  await page.click('.lt-tab[data-id=debug]')
  await page.frames(3)
  s = await debugState(page)
  equal({ pc: s.pc, bp: s.bps, line: s.frameLine, state: s.state }, before, 'state after switching tabs away and back')

  // While on another tab, a breakpoint hit brings the debugger forward.
  await page.click('.lt-tab[data-id=code]')
  await page.frames(2)
  await page.eval(() => document.querySelector('.debug').debugTool.session.runtime.resume())
  await page.waitFor(`document.querySelector('.studio')?.dataset.tool === 'debug'`, 3000)
  await waitStop(page, 'breakpoint', 'breakpoint while on the Code tab')
  equal((await debugState(page)).currentLines, [19], 'stopped line after the hit on another tab')

  // Clean up so the next run starts fresh.
  await page.eval(() => document.querySelector('.debug').debugTool.session.clearBreakpoints())
  console.log('studio: ok')
}
