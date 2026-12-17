// Typing must stay smooth on a 3,000-line program. This script loads one, types into
// the middle of it with real key events and measures, for every keystroke, the work
// the page does before it can paint: from keydown, through the editor, the workspace
// edit and everyone's 'change' listeners, to a forced style and layout. It also
// watches for long tasks (> 50 ms) while typing and while scrolling the whole file.
//
//   node scripts/browser.js run tests/ui/tool-code/perf.mjs
//
// Prints the timings; fails when the 95th percentile keystroke takes 16 ms or more.

import { check, openStudio, editorState } from './helpers.mjs'
import { codeReady } from './helpers.mjs'
import { bigProgram } from './big-program.mjs'

export default async (page) => {
  await page.size(1280, 800)
  await openStudio(page, '#studio-hello-lantern')
  await codeReady(page)
  const code = bigProgram(3000)
  await page.eval((text) => {
    window.lantern.workspace.edit('code', 'Load a long program', (cart) => {
      cart.code = text
    })
  }, code)
  await page.waitFor(`document.querySelector('.code-status__check')?.textContent === 'No problems'`, 5000)
  const lines = await page.eval(() => document.querySelector('.code-input').value.split('\n').length)
  check(lines >= 3000, `the program has ${lines} lines`)

  // Instruments: keystroke cost, long tasks.
  await page.eval(() => {
    window.perf = { keys: [], longTasks: [], keydownAt: 0 }
    document.addEventListener('keydown', () => (window.perf.keydownAt = performance.now()), true)
    window.addEventListener('input', () => {
      const editor = document.querySelector('.code-editor')
      editor.getBoundingClientRect()
      void document.body.offsetHeight // style and layout of the whole page, now
      window.perf.keys.push(performance.now() - window.perf.keydownAt)
    })
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) window.perf.longTasks.push(Math.round(e.duration))
      }).observe({ type: 'longtask', buffered: false })
    } catch {
      window.perf.longTasks = null
    }
    const ta = document.querySelector('.code-input')
    const at = ta.value.indexOf('fn step300(')
    ta.focus()
    ta.setSelectionRange(at, at)
    ta.dispatchEvent(new Event('select'))
  })
  await page.frames(3)

  // Type a line of code and a few line breaks, at a brisk typist's pace.
  await page.type(null, '// typing into the middle of a long program\nvar extra = 1 + 2 * 3\n', { delay: 25 })
  await page.wait(700) // let the debounced build run inside the measured window
  const typing = await page.eval(() => {
    const keys = [...window.perf.keys].sort((a, b) => a - b)
    const p = (q) => keys[Math.min(keys.length - 1, Math.floor(q * keys.length))]
    return { count: keys.length, median: p(0.5), p95: p(0.95), max: keys[keys.length - 1], longTasks: window.perf.longTasks }
  })
  console.log(`typing on ${lines} lines: ${typing.count} keystrokes, median ${typing.median.toFixed(2)} ms, 95th percentile ${typing.p95.toFixed(2)} ms, slowest ${typing.max.toFixed(2)} ms; long tasks: ${JSON.stringify(typing.longTasks)}`)
  check(typing.count >= 60, 'every keystroke was measured')
  check(typing.p95 < 16, `95% of keystrokes take less than a frame (${typing.p95.toFixed(2)} ms)`)

  let s = await editorState(page)
  check(s.value === s.code, 'the workspace has exactly what is on screen')
  check(s.value.includes('var extra = 1 + 2 * 3\n'), 'the typing arrived')
  check(s.where.startsWith('Ln 1806,'), `the caret is where the typing ended (${s.where})`)

  // Scroll from top to bottom in big steps: every step draws only the lines in view.
  const scrolling = await page.eval(async () => {
    const sc = document.querySelector('.code-scroll')
    window.perf.longTasks = window.perf.longTasks && []
    const times = []
    for (let top = 0; top < sc.scrollHeight; top += 700) {
      const t0 = performance.now()
      sc.scrollTop = top
      sc.dispatchEvent(new Event('scroll'))
      void document.body.offsetHeight
      times.push(performance.now() - t0)
      await new Promise((r) => requestAnimationFrame(r))
    }
    times.sort((a, b) => a - b)
    return { steps: times.length, max: times[times.length - 1], median: times[times.length >> 1], drawn: document.querySelectorAll('.code-line').length, longTasks: window.perf.longTasks }
  })
  console.log(`scrolling: ${scrolling.steps} jumps, median ${scrolling.median.toFixed(2)} ms, slowest ${scrolling.max.toFixed(2)} ms, ${scrolling.drawn} line elements in the page; long tasks: ${JSON.stringify(scrolling.longTasks)}`)
  check(scrolling.drawn < 120, `only the lines in view are drawn (${scrolling.drawn})`)
  check(scrolling.max < 30, `a jump to any place draws in time (${scrolling.max.toFixed(2)} ms)`)
  await page.screenshot('out/ui/tool-code/perf-bottom.png')

  // Undo the typing: the caret and scroll stay where the work was.
  await page.eval(() => {
    const sc = document.querySelector('.code-scroll')
    const ta = document.querySelector('.code-input')
    const at = ta.value.indexOf('var extra')
    ta.focus()
    ta.setSelectionRange(at, at)
    ta.dispatchEvent(new Event('select'))
    sc.scrollTop = 1795 * 20 - 200
  })
  await page.frames(2)
  const before = await editorState(page)
  const t0 = Date.now()
  await page.eval(() => window.lantern.workspace.undo())
  await page.frames(2)
  s = await editorState(page)
  console.log(`undo on ${lines} lines took ${Date.now() - t0} ms round trip; scroll ${before.scrollTop} → ${s.scrollTop}; ${s.where}`)
  check(Math.abs(s.scrollTop - before.scrollTop) < 400, `the view stays near the undone text (${before.scrollTop} → ${s.scrollTop})`)
  check(/^Ln 180[0-9],/.test(s.where), `the caret goes back to where the text changed (${s.where})`)
}
