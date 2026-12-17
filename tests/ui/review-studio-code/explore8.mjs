// Review: empty cart, bad slugs, fast route switching, reload with a dialog, toolbar commands.
import { openStudio, studioState, modKey, dialogOpen, dialogButton, dialogsGone, clearToasts, paste, reloadStudio, litPixels } from '../studio/helpers.mjs'

const OUT = 'out/ui/review-studio-code'
const log = (...a) => console.log(...a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))))
const code = (page) => page.eval(() => document.querySelector('textarea.code-input').value)
const toasts = (page) => page.eval(() => [...document.querySelectorAll('.lt-toast')].map((t) => t.textContent))

export default async (page) => {
  page.allowErrors()
  await page.size(1280, 800)
  await openStudio(page, '#studio')
  const mod = await modKey(page)

  // empty code, run
  await page.click('textarea.code-input')
  await page.key('a', { mods: [mod] })
  await page.key('Backspace')
  await page.wait(500)
  await page.click('[data-action=run]')
  await page.wait(500)
  log('empty run', await studioState(page), await litPixels(page), await toasts(page))
  await page.screenshot(`${OUT}/60-empty-run.png`)
  await page.click('[data-action=stop]')

  // whitespace-only and a comment only
  await page.click('textarea.code-input')
  await page.type(null, '// nothing here')
  await page.wait(700)
  log('comment only', (await studioState(page)).status)

  // toolbar: select two lines, Comment, Indent, then undo each
  await paste(page, '\nvar a = 1\nvar b = 2')
  await page.eval(() => { const t = document.querySelector('textarea.code-input'); t.setSelectionRange(0, t.value.length) })
  await page.click('[aria-label="Indent"], button[title^="Indent"]').catch((e) => log('indent', e.message))
  await page.wait(200)
  log('after indent', JSON.stringify(await code(page)))
  await page.click('textarea.code-input')
  await page.eval(() => { const t = document.querySelector('textarea.code-input'); t.setSelectionRange(0, t.value.length) })
  await page.key('/', { mods: [mod] })
  await page.wait(200)
  log('after comment', JSON.stringify(await code(page)))
  await page.key('z', { mods: [mod] })
  await page.wait(200)
  log('undo comment', JSON.stringify(await code(page)))
  await page.key('z', { mods: [mod] })
  await page.wait(200)
  log('undo indent', JSON.stringify(await code(page)), await page.eval(() => { const t = document.querySelector('textarea.code-input'); return [t.selectionStart, t.selectionEnd] }))

  // bad slug
  await page.goto('#studio-no-such-game')
  await page.wait(1500)
  log('bad slug', await studioState(page), await toasts(page))
  await page.screenshot(`${OUT}/61-bad-slug.png`)
  await clearToasts(page).catch(() => {})

  // fast route switching
  for (const r of ['#library', '#studio', '#manual', '#studio', '#play', '#studio']) {
    await page.goto(r)
    await page.wait(60)
  }
  await page.wait(2000)
  log('after fast switching', await studioState(page), await page.eval(() => ({ view: document.querySelector('#view').dataset.view, studios: document.querySelectorAll('.studio').length, bars: document.querySelectorAll('.studio-bar, [class*=studio-bar]').length })))
  await page.screenshot(`${OUT}/62-fast-switch.png`)

  // reload with a dialog open
  await page.click('[data-action=export]')
  await dialogOpen(page, 'Export cart')
  await reloadStudio(page)
  await page.wait(500)
  log('reload with dialog', await studioState(page), (await code(page)).slice(0, 40))
  log('errors', page.errors())
}
