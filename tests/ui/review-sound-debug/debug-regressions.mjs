// Review regressions for the Debug tool:
//  1. a fault shows its line in the source view (the fault banner used to push it out of sight);
//  2. after an edit, the breakpoints panel quotes the line the breakpoint is on now, not the
//     running build's line with the same number;
//  3. a bad breakpoint typed in the field is reported beside the field (as the watch field
//     does), not as a stack of toasts over the toolbar.
import { OUT, check, equal, openStudioHooked, tool, setSource } from './helpers.mjs'

const FAULTY = `var grid: int[4]
var t = 0
fn update() {
  t += 1
  // a few lines so that the faulting line sits near the bottom of the source pane
  // one
  // two
  // three
  // four
  if t == 3 {
    let z = 0
    grid[t / z] = 1
  }
}
fn draw() {
  clear(1)
}
`

const panelTab = (name) => `[...document.querySelectorAll('.debug .lt-tab')].find((t) => t.textContent.trim() === '${name}').click()`

/** Is the source row of `line` wholly inside the source pane? */
function rowShown(page, line) {
  return page.eval((n) => {
    const pane = document.querySelector('.debug-source')
    const row = pane.querySelector(`.debug-line[data-line="${n}"]`)
    if (!row) return false
    const a = pane.getBoundingClientRect()
    const b = row.getBoundingClientRect()
    return b.top >= a.top - 0.5 && b.bottom <= a.bottom + 0.5
  }, line)
}

export default async (page) => {
  await openStudioHooked(page)
  await setSource(page, FAULTY)
  await page.wait(600)
  await tool(page, 'debug')

  // 1. Fault: the line is in view.
  await page.click('.debug-btn[data-action=run]')
  await page.waitFor(`document.querySelector('.debug')?.dataset.state === 'fault'`, 5000)
  await page.frames(4)
  check(await page.exists('.debug-banner--fault'), 'the fault banner is shown')
  check(await page.exists('.debug-source .debug-line.is-current[data-line="12"]'), 'line 12 is marked as the current (faulting) line')
  check(await rowShown(page, 12), 'the faulting line 12 is visible in the source pane, not hidden under its bottom edge')
  await page.screenshot(`${OUT}/90-fault-line-visible.png`)

  // 2. Breakpoint on line 4 (t += 1), then insert a line at the top of the code.
  await page.click('.studio-preview button[aria-label=Stop]')
  await page.frames(3)
  await page.eval(panelTab('Breakpoints'))
  await page.type('.debug-panel--bps input', '4\n')
  await page.frames(2)
  equal(await page.eval(() => [...document.querySelectorAll('.debug-bps__item')].map((e) => [e.querySelector('.debug-bps__where').textContent, e.querySelector('.debug-bps__detail').textContent])), [['Line 4', 't += 1']], 'breakpoint row before the edit')
  await page.click('.debug-btn[data-action=run]')
  await page.waitFor(`document.querySelector('.debug')?.dataset.state === 'paused'`, 5000)
  await tool(page, 'code')
  await page.eval(() => {
    const ta = document.querySelector('.studio-tool[data-tool=code] textarea')
    ta.focus()
    ta.setSelectionRange(0, 0)
    document.execCommand('insertText', false, '// a new first line\n')
  })
  await page.wait(500)
  await tool(page, 'debug')
  await page.eval(panelTab('Breakpoints'))
  await page.frames(2)
  equal(await page.eval(() => [...document.querySelectorAll('.debug-bps__item')].map((e) => [e.querySelector('.debug-bps__where').textContent, e.querySelector('.debug-bps__detail').textContent])), [['Line 5', 't += 1']], 'breakpoint row after inserting a line above it: new number, same statement')
  // Editing the breakpoint's own line changes the quoted text too.
  await tool(page, 'code')
  await page.eval(() => {
    const ta = document.querySelector('.studio-tool[data-tool=code] textarea')
    const at = ta.value.indexOf('t += 1')
    ta.focus()
    ta.setSelectionRange(at, at + 6)
    document.execCommand('insertText', false, 't += 2')
  })
  await page.wait(500)
  await tool(page, 'debug')
  await page.frames(2)
  equal(await page.eval(() => document.querySelector('.debug-bps__item .debug-bps__detail')?.textContent), 't += 2 · edited since this build: Run to use it', 'the quoted text follows an edit of the line itself, and says it is not in the running build')
  await page.screenshot(`${OUT}/91-bp-panel-after-edit.png`)

  // 3. Bad input in the breakpoint field: an inline error, no toast; typing clears it.
  const toastsBefore = await page.eval(() => document.querySelectorAll('.lt-toast').length)
  await page.type('.debug-panel--bps input', 'abc\n', { clear: true })
  await page.frames(2)
  const err = await page.eval(() => document.querySelector('.debug-panel--bps')?.innerText ?? '')
  check(/Type a line number/.test(err), `the breakpoint field explains a bad entry beside itself (panel says: ${err.slice(0, 120)})`)
  equal(await page.eval(() => document.querySelectorAll('.lt-toast').length), toastsBefore, 'no toast for a bad breakpoint entry')
  await page.screenshot(`${OUT}/92-bp-field-error.png`)
  await page.type('.debug-panel--bps input', 'x')
  await page.frames(2)
  check(!/Type a line number/.test(await page.eval(() => document.querySelector('.debug-panel--bps')?.innerText ?? '')), 'typing again clears the error')
}
