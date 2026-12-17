// Review (notes/review/web-studio-code.md, R12): edits undone back to the loaded cart
// stay undone across a reload. The draft was only written while the cart was "edited",
// so the last draft with the edits in it came back.
//
//   node scripts/browser.js run tests/ui/review-studio-code/drafts.mjs

import { openStudio, studioState, modKey, reloadStudio, check, equal } from '../studio/helpers.mjs'

const MARK = '// UNDONE EDIT'
const code = (page) => page.eval(() => document.querySelector('textarea.code-input').value)

async function editThenUndo(page, mod, settle) {
  await page.click('textarea.code-input')
  await page.eval(() => {
    const ta = document.querySelector('textarea.code-input')
    ta.setSelectionRange(ta.value.length, ta.value.length)
  })
  await page.type(null, `\n${MARK}`)
  await page.wait(1200) // the autosave has written the edit
  for (let i = 0; i < 3; i++) await page.key('z', { mods: [mod] })
  await page.wait(settle)
  const s = await studioState(page)
  check(!s.dirty && !(await code(page)).includes(MARK), 'the edit was undone')
}

export default async (page) => {
  await page.size(1280, 800)
  await openStudio(page, '#studio-hello-lantern')
  const mod = await modKey(page)

  // After the autosave has had time to run.
  await editThenUndo(page, mod, 1200)
  await reloadStudio(page)
  check(!(await code(page)).includes(MARK), 'R12: a reload after the autosave brought back an undone edit')
  equal((await studioState(page)).edited, false, 'R12: and the cart is not marked edited')

  // Reloading at once, before the autosave runs (the page-hide save).
  await editThenUndo(page, mod, 50)
  await reloadStudio(page)
  check(!(await code(page)).includes(MARK), 'R12: an immediate reload brought back an undone edit')

  // And an edit that is kept still survives.
  await page.click('textarea.code-input')
  await page.eval(() => {
    const ta = document.querySelector('textarea.code-input')
    ta.setSelectionRange(ta.value.length, ta.value.length)
  })
  await page.type(null, '\n// KEPT')
  await reloadStudio(page)
  check((await code(page)).includes('// KEPT'), 'R12: a kept edit survives an immediate reload')
  equal((await studioState(page)).edited, true, 'R12: and is marked edited')
}
