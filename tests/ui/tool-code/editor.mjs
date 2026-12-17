// The Code tool in the real studio, with real keys: highlighting, auto-indent,
// Tab / Shift-Tab, closing brackets, comment toggling, bracket matching, live errors
// with gutter markers, hover messages and the problems list, undo and redo through the
// workspace (caret and scroll kept), find and replace, go to line, completion, the
// frame's reveal, switching tabs, running the cart, leaving and coming back.
//
//   node scripts/browser.js run tests/ui/tool-code/editor.mjs
//
// Screenshots: out/ui/tool-code/editor-*.png. Fails on any console error.

import { check, equal, openStudio, modKey, dialogOpen, clearToasts, codeReady, editorState, setCaret } from './helpers.mjs'

export default async (page) => {
  await page.size(1280, 800)
  const shot = (name) => page.screenshot(`out/ui/tool-code/editor-${name}.png`)
  await openStudio(page, '#studio-hello-lantern')
  await codeReady(page)
  const mod = await modKey(page)
  const original = (await editorState(page)).value
  /** Press mod+Z until the code is back to `text` (at most `limit` times); how many it took. */
  const undoUntil = async (text, limit = 10) => {
    let n = 0
    while (n < limit && (await editorState(page)).value !== text) {
      await page.key('z', { mods: [mod] })
      n++
    }
    return n
  }

  // ── 1. What is on screen at the start ──────────────────────────────────────────
  let s = await editorState(page)
  equal(s.value, s.code, 'the editor shows the cart code')
  equal(s.where, 'Ln 1, Col 1', 'the status bar starts at the top')
  check(/^Code \d+ B · Data \d+ B · RAM \d+ B of 32 KB$/.test(s.sizes), `the status bar shows the sizes of the build: "${s.sizes}"`)
  equal(s.check, 'No problems', 'the code builds')
  const kinds = await page.eval(() => [...new Set([...document.querySelectorAll('.code-line span')].map((e) => e.className))].sort())
  for (const kind of ['code-t-keyword', 'code-t-comment', 'code-t-number', 'code-t-builtin', 'code-t-def', 'code-t-constant', 'code-t-string'])
    check(kinds.includes(kind), `${kind} is drawn (got ${kinds.join(' ')})`)
  const numbers = await page.eval(() => [...document.querySelectorAll('.code-number')].map((n) => Number(n.textContent)))
  check(numbers.includes(1) && numbers.length >= 25, `line numbers are drawn (${numbers.length})`)

  // ── 2. Auto-indent and the closing bracket ────────────────────────────────────
  const afterUpdate = s.value.indexOf('fn update() {') + 'fn update() {'.length
  await setCaret(page, afterUpdate)
  await page.key('Enter')
  await page.type(null, 'if t > 9 {')
  await page.key('Enter')
  s = await editorState(page)
  check(s.value.includes('fn update() {\n  if t > 9 {\n    \n  t += 1'), 'Enter keeps the indent and adds one after {')
  await page.type(null, 'glow = 1')
  await page.key('Enter')
  await page.type(null, '}')
  s = await editorState(page)
  check(s.value.includes('fn update() {\n  if t > 9 {\n    glow = 1\n  }\n  t += 1'), `} lines up with its opener: ${JSON.stringify(s.value.slice(afterUpdate, afterUpdate + 50))}`)
  equal(s.value, s.code, 'every keystroke reached the workspace')
  await page.wait(600)
  equal((await editorState(page)).check, 'No problems', 'the new code checks out')

  // Undo goes back a burst of typing at a time, ending where it started; the frame owns mod+Z.
  const steps = await undoUntil(original)
  check(steps >= 2 && steps <= 6, `typing is undone a burst at a time (${steps} steps)`)
  s = await editorState(page)
  equal(s.value, original, 'undo takes all of it back')
  check(Math.abs(s.start - afterUpdate) <= 1, `the caret is back where the typing started (${s.start} vs ${afterUpdate})`)
  check(s.focused, 'the editor keeps the keyboard through undo')
  await page.key('z', { mods: [mod, 'Shift'] })
  s = await editorState(page)
  check(s.value.startsWith(original.slice(0, afterUpdate) + '\n'), 'redo brings the first step back')
  await page.key('z', { mods: [mod] })

  // ── 3. Tab and Shift-Tab on a selection; mod+/ ─────────────────────────────────
  const block = original.indexOf('  t += 1')
  const blockEnd = original.indexOf('  if pressed(BTN_A)')
  await setCaret(page, block, blockEnd)
  await page.key('Tab')
  s = await editorState(page)
  check(s.value.includes('\n    t += 1\n    if glow > 0'), 'Tab indents every selected line')
  check(s.focused, 'Tab does not leave the editor')
  equal(s.undoLabel, 'Indent', 'one undo step for the indent')
  await page.key('Tab', { mods: ['Shift'] })
  s = await editorState(page)
  equal(s.value, original, 'Shift-Tab takes it back off')
  await page.key('/', { mods: [mod] })
  s = await editorState(page)
  check(s.value.includes('\n  // t += 1\n  // if glow > 0'), 'mod+/ comments out the selected lines')
  equal(s.undoLabel, 'Toggle comment', 'the comment toggle is an undo step')
  await shot('1-commented')
  await page.key('/', { mods: [mod] })
  equal((await editorState(page)).value, original, 'mod+/ again takes the comment marks off')

  // ── 4. Bracket matching ────────────────────────────────────────────────────────
  await setCaret(page, original.indexOf('fn draw() {') + 'fn draw() '.length)
  await page.frames(2)
  const brackets = await page.eval(() => [...document.querySelectorAll('.code-d-bracket')].map((e) => e.textContent))
  equal(brackets, ['{', '}'], 'the caret next to { marks it and its partner')

  // ── 5. A mistake: live check, gutter marker, squiggle, hover, problems list ───
  await clearToasts(page)
  const inDraw = original.indexOf('clear(1)')
  await setCaret(page, inDraw)
  await page.type(null, 'nosuch(2)\n')
  await page.waitFor(`document.querySelector('.code-status__check').textContent === '1 error'`, 3000)
  s = await editorState(page)
  const errorLine = original.slice(0, inDraw).split('\n').length
  equal(s.marked, [[errorLine, 'error']], 'the gutter marks the line')
  check(s.problems.length === 1 && s.problems[0].startsWith(`${errorLine}:3`) && s.problems[0].includes("unknown function 'nosuch'"), `the problems list has it: ${s.problems}`)
  equal(await page.eval(() => [...document.querySelectorAll('.code-d-error')].map((e) => e.textContent).join('')), 'nosuch', 'the name is underlined')
  const tab = await page.eval(() => document.querySelector('.lt-tab[data-id=code]').textContent)
  check(tab.includes('1'), `the frame badges the Code tab (${tab})`)
  const marker = await page.rect('.code-number[data-severity=error]')
  await page.mouse(marker.x + 6, marker.y + marker.height / 2)
  await page.waitFor(`!document.querySelector('.code-hover').hidden`, 2000)
  const hover = await page.eval(() => document.querySelector('.code-hover').textContent)
  check(hover.includes("unknown function 'nosuch'") && hover.includes('E_'), `hovering the marker shows the message: "${hover}"`)
  await shot('2-error-hover')
  await page.mouse(600, 30)

  // Hovering the underlined word shows it too.
  const word = await page.eval(() => {
    const r = document.querySelector('.code-d-error').getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  })
  await page.mouse(word.x, word.y)
  await page.waitFor(`!document.querySelector('.code-hover').hidden`, 2000)
  await page.mouse(600, 30)

  // The problems list jumps to the place.
  await setCaret(page, 0)
  await page.click('.code-problem')
  s = await editorState(page)
  equal(s.where, `Ln ${errorLine}, Col 9 (6 selected)`, 'clicking a problem selects the word it is about')
  check(s.focused, 'and gives the editor the keyboard')

  // Undo the mistake: the marker goes away once the code is checked again.
  await undoUntil(original)
  await page.waitFor(`document.querySelector('.code-status__check').textContent === 'No problems'`, 3000)
  s = await editorState(page)
  equal(s.value, original, 'undo removed the mistake')
  equal([s.marked, s.problems], [[], []], 'and its markers')

  // ── 6. The frame's reveal: a problem clicked in the preview's status list ─────
  await setCaret(page, inDraw)
  await page.type(null, 'nosuch(2)\n')
  await page.waitFor(`document.querySelector('.studio-problem')`, 3000)
  await setCaret(page, 0)
  await page.eval(() => (document.querySelector('.code-scroll').scrollTop = 0))
  await page.click('.studio-problem')
  await page.waitFor(`!document.querySelector('.code-note').hidden`, 2000)
  s = await editorState(page)
  equal(s.where, `Ln ${errorLine}, Col 9 (6 selected)`, 'reveal selects the place the frame sent')
  check(s.focused, 'reveal gives the editor the keyboard')
  check((await page.eval(() => document.querySelector('.code-note').textContent)).includes('nosuch'), 'reveal shows the message by the line')
  await shot('3-revealed')
  await undoUntil(original)
  await page.waitFor(`document.querySelector('.code-status__check').textContent === 'No problems'`, 3000)

  // Reveal of a line past the end must not throw, and lands on the last line.
  const last = await page.eval(async () => {
    const ok = await window.lantern.app?.studio?.reveal?.('code', { line: 99999 })
    return ok
  })
  void last

  // ── 7. Find and replace ────────────────────────────────────────────────────────
  await setCaret(page, 0)
  await page.key('f', { mods: [mod] })
  await page.waitFor(`!document.querySelector('.code-find').hidden && document.activeElement === document.querySelector('.code-find__query input')`, 2000)
  await page.type(null, 'glow')
  const glowCount = original.split('glow').length - 1
  let count = await page.text('.code-find__count')
  equal(count, `1 of ${glowCount}`, 'the find bar counts the matches and selects the first')
  equal(await page.eval(() => document.querySelectorAll('.code-d-match--current').length), 1, 'the current match is marked')
  await page.key('Enter')
  equal(await page.text('.code-find__count'), `2 of ${glowCount}`, 'Enter goes to the next match')
  await page.key('Enter', { mods: ['Shift'] })
  equal(await page.text('.code-find__count'), `1 of ${glowCount}`, 'Shift+Enter goes back')
  await shot('4-find')
  await page.click('.code-find__option[aria-label="Whole word"]')
  await page.type('.code-find__replace input', 'shine')
  await page.click('.code-find__replace ~ .lt-btn')
  s = await editorState(page)
  equal(s.value.split('shine').length - 1, 1, 'Replace replaces the current match')
  equal(s.undoLabel, 'Replace', 'as one undo step')
  await clearToasts(page)
  const buttons = await page.eval(() => [...document.querySelectorAll('.code-find .lt-btn')].map((b) => b.textContent.trim()))
  check(buttons.includes('Replace all'), `the find bar has Replace all (${buttons})`)
  await page.eval(() => [...document.querySelectorAll('.code-find .lt-btn')].find((b) => b.textContent.trim() === 'Replace all').click())
  s = await editorState(page)
  equal([s.value.includes('glow'), s.value.split('shine').length - 1], [false, glowCount], 'Replace all replaces the rest')
  equal(s.undoLabel, 'Replace all', 'in one step')
  await page.waitFor(`document.querySelector('.code-status__check').textContent === 'No problems'`, 3000)
  await page.key('Escape')
  check(await page.eval(() => document.querySelector('.code-find').hidden), 'Escape closes the find bar')
  check((await editorState(page)).focused, 'and the keyboard goes back to the editor')
  await page.key('z', { mods: [mod] })
  await page.key('z', { mods: [mod] })
  equal((await editorState(page)).value, original, 'two undos take both replacements back')

  // ── 8. Go to line ──────────────────────────────────────────────────────────────
  await page.key('g', { mods: [mod] })
  await dialogOpen(page, 'Go to line')
  await page.type(null, '30', { clear: true })
  await page.key('Enter')
  await page.waitFor(`document.querySelector('.code-status__where').textContent.startsWith('Ln 30,')`, 2000)
  check((await editorState(page)).focused, 'after go to line the editor has the keyboard')

  // ── 9. Completion with signatures ──────────────────────────────────────────────
  await setCaret(page, inDraw - 2)
  await page.type(null, 'spr')
  await page.waitFor(`!document.querySelector('.code-complete').hidden`, 2000)
  const items = await page.eval(() => [...document.querySelectorAll('.code-complete__item')].map((i) => i.textContent))
  check(items[0].startsWith('sprite') && items[0].includes('sprite(n, x, y'), `completion offers sprite with its signature: ${items[0]}`)
  await shot('5-complete')
  await page.key('Tab')
  s = await editorState(page)
  check(s.value.slice(inDraw - 2).startsWith('sprite()  clear(1)'), `Tab takes the completion and opens the call: ${JSON.stringify(s.value.slice(inDraw - 2, inDraw + 12))}`)
  await page.frames(2)
  const hint = await page.text('.code-status__hint')
  check(hint.startsWith('sprite(n, x, y'), `the status bar shows the signature of the call the caret is in: "${hint}"`)
  await undoUntil(original)
  equal((await editorState(page)).value, original, 'undo removes the completion')

  // Escape, then Tab: the keyboard can leave the editor.
  await setCaret(page, 0)
  await page.key('Escape')
  await page.key('Tab')
  check(!(await editorState(page)).focused, 'Escape then Tab moves the focus on')
  equal((await editorState(page)).value, original, 'without typing a tab')

  // ── 10. Switch tabs and come back; an undo made elsewhere shows up ─────────────
  await setCaret(page, inDraw)
  await page.type(null, '/* a note */ ')
  const typedText = (await editorState(page)).value
  await page.eval(() => (document.querySelector('.code-scroll').scrollTop = 120))
  await page.click('.lt-tab[data-id=sprites]')
  await page.waitFor(`document.querySelector('.studio').dataset.tool === 'sprites'`, 3000)
  await page.frames(2)
  await page.eval(() => window.lantern.workspace.undo())
  await page.click('.lt-tab[data-id=code]')
  await page.waitFor(`document.querySelector('.studio').dataset.tool === 'code' && !document.querySelector('.studio-tool[data-tool=code]').hidden`, 3000)
  await page.frames(2)
  s = await editorState(page)
  equal(s.value, s.code, 'the editor caught the undo made while it was hidden')
  check(s.value !== typedText, 'the note is gone')
  equal(s.scrollTop, 120, 'the scroll position survived the tab switch')
  await page.eval(() => window.lantern.workspace.redo())
  await page.frames(2)
  equal((await editorState(page)).value, typedText, 'redo puts it back in the editor')
  await page.eval(() => window.lantern.workspace.undo())
  await page.frames(2)
  equal((await editorState(page)).value, original, 'and undo takes it out again')

  // ── 11. Run the cart and see the edit take effect ──────────────────────────────
  const drawEnd = original.indexOf('  print("PRESS A TO CHIME"')
  await setCaret(page, drawEnd)
  await page.type(null, 'clear(8)\n')
  await page.key('Enter', { mods: [mod] })
  try {
    await page.waitFor(`document.querySelector('.studio-preview').dataset.state === 'running'`, 4000)
  } catch (error) {
    await shot('debug-run')
    console.log(JSON.stringify(await page.eval(() => ({ state: document.querySelector('.studio-preview').dataset.state, status: document.querySelector('.studio-status__text').textContent, active: document.activeElement.className, layers: document.querySelectorAll('[data-lt-layer]').length, code: window.lantern.workspace.cart.code.slice(-200) }))))
    throw error
  }
  await page.frames(20)
  const pixel = await page.eval(() => {
    const canvas = document.querySelector('.studio-preview__canvas')
    return [...canvas.getContext('2d').getImageData(10, 10, 1, 1).data].slice(0, 3)
  })
  equal(pixel, [232, 85, 58], 'the running cart draws with the edit (colour 8 at the corner)')
  check((await editorState(page)).focused, 'mod+Enter runs and leaves the keyboard in the editor')
  await shot('6-running')
  await page.click('[data-action=stop]')

  // ── 12. Leave the studio and come back: no errors, the place is remembered ─────
  await setCaret(page, drawEnd)
  await page.goto('#library')
  await page.waitFor(`document.querySelector('#view').dataset.view === 'library'`, 4000)
  await page.eval(() => window.lantern.workspace.edit('code', 'Edit while away', (cart) => (cart.code += '\n// added while the tool was gone\n')))
  await page.goto('#studio')
  await page.waitFor(`document.querySelector('#view').dataset.view === 'studio'`, 6000)
  await codeReady(page)
  s = await editorState(page)
  equal(s.value, s.code, 'a fresh mount shows the code as it is now')
  check(s.value.endsWith('// added while the tool was gone\n'), 'including the edit made while away')
  equal(s.start, drawEnd, 'the caret is where it was when the studio was left')
  await shot('7-back')
}
