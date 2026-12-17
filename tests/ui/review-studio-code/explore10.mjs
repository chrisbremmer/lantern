// Review: how long a big paste and typing in a big program take; replace all + undo.
import { openStudio, studioState, modKey } from '../studio/helpers.mjs'

const log = (...a) => console.log(...a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))))

export default async (page) => {
  page.allowErrors()
  await page.size(1280, 800)
  await openStudio(page, '#studio')
  const mod = await modKey(page)
  await page.click('textarea.code-input')
  await page.key('a', { mods: [mod] })
  const many = Array.from({ length: 3000 }, (_, i) => `fn f${i}() -> int { return ${i} * 3 + ${i} }`).join('\n') + '\nfn draw() { clear(1) }\n'
  const pasteMs = await page.eval((text) => {
    const t0 = performance.now()
    document.execCommand('insertText', false, text)
    return performance.now() - t0
  }, many)
  const t1 = Date.now()
  await page.waitFor(`document.querySelector('.code-status__check')?.dataset.kind === 'ok'`, 20000)
  log('paste handler ms', Math.round(pasteMs), 'until checked ms', Date.now() - t1)
  // typing latency at the end of a big program
  const keyMs = await page.eval(async () => {
    const ta = document.querySelector('textarea.code-input')
    ta.focus()
    ta.setSelectionRange(10, 10)
    const times = []
    for (let i = 0; i < 10; i++) {
      const t0 = performance.now()
      document.execCommand('insertText', false, 'x')
      times.push(performance.now() - t0)
      await new Promise((r) => requestAnimationFrame(r))
    }
    return times.map(Math.round)
  })
  log('per keystroke ms', keyMs)
  const buildMs = await page.eval(() => {
    const ws = window.lantern.workspace
    const t0 = performance.now()
    ws.edit('code', 'probe', (c) => { c.code += ' ' })
    ws.build()
    return performance.now() - t0
  })
  log('one build ms', Math.round(buildMs))
}
