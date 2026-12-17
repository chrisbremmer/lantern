// Helpers shared by the Code tool's run-scripts.

export { check, equal, openStudio, modKey, dialogOpen, dialogButton, clearToasts } from '../studio/helpers.mjs'

/** Wait for the Code tool to be mounted and drawn. */
export async function codeReady(page) {
  await page.waitFor(`document.querySelector('.studio-tool[data-tool=code]')?.dataset.state === 'ready' && document.querySelector('.code-line')`, 8000)
  await page.frames(2)
}

/** Everything a test wants to know about the editor, in one round trip. */
export function editorState(page) {
  return page.eval(() => {
    const ta = document.querySelector('.code-input')
    const sc = document.querySelector('.code-scroll')
    return {
      value: ta.value,
      start: ta.selectionStart,
      end: ta.selectionEnd,
      focused: document.activeElement === ta,
      scrollTop: sc.scrollTop,
      scrollLeft: sc.scrollLeft,
      code: window.lantern.workspace.cart.code,
      undoLabel: window.lantern.workspace.undoLabel,
      where: document.querySelector('.code-status__where')?.textContent,
      check: document.querySelector('.code-status__check')?.textContent,
      sizes: document.querySelector('.code-status__sizes')?.textContent,
      problems: [...document.querySelectorAll('.code-problem')].map((p) => p.textContent),
      marked: [...document.querySelectorAll('.code-number[data-severity]')].map((n) => [Number(n.textContent), n.dataset.severity]),
    }
  })
}

/** Put the caret (or a selection) in the editor at offsets, and scroll its line into the middle of the view. */
export async function setCaret(page, start, end = start) {
  await page.eval((a, b) => {
    const ta = document.querySelector('.code-input')
    const sc = document.querySelector('.code-scroll')
    ta.focus({ preventScroll: true })
    ta.setSelectionRange(a, b)
    const line = ta.value.slice(0, b).split('\n').length - 1
    const top = line * 20
    if (top < sc.scrollTop || top > sc.scrollTop + sc.clientHeight - 40) sc.scrollTop = Math.max(0, top - sc.clientHeight / 2)
    ta.dispatchEvent(new Event('select'))
  }, start, end)
  await page.frames(2)
}
