// The studio from end to end, on the real page with the real tools:
// open a library game, run it, switch tools, edit the cart details and undo, export,
// import by paste, reload and find the draft.
//
//   node scripts/browser.js run tests/ui/studio/journey.mjs
//
// Screenshots go to out/ui/studio/journey-*.png. The run fails on any console error,
// uncaught exception or failed request.

import { check, equal, openStudio, reloadStudio, modKey, studioState, dialogOpen, dialogButton, dialogsGone, paste, litPixels, tinyCart } from './helpers.mjs'

export default async (page) => {
  await page.size(1280, 800)
  const shot = (name) => page.screenshot(`out/ui/studio/journey-${name}.png`)

  // ── 1. "#studio-<slug>" loads the game into the workspace first ────────────────
  await openStudio(page, '#studio-hello-lantern')
  const mod = await modKey(page)
  let s = await studioState(page)
  equal([s.title, s.slug, s.dirty], ['Hello Lantern', 'hello-lantern', false], 'the library game is in the workspace, unedited')
  equal(s.barTitle, 'Hello Lantern', 'the top bar shows the cart title')
  equal(s.edited, false, 'no "edited" mark on a fresh cart')
  equal([s.undoDisabled, s.redoDisabled], [true, true], 'nothing to undo or redo yet')
  equal(s.documentTitle, 'Hello Lantern · Studio — Lantern', 'the tab title')
  equal([s.activeTab, s.visibleTools], ['code', ['code']], 'the Code tool is shown first and is the only one laid out')
  equal(await page.eval(() => document.querySelectorAll('.studio-tool').length), 1, 'the other tools are not mounted until their tab is opened')
  equal([s.build, s.status, s.problems.length], ['ok', 'Built: no errors', 0], 'the cart was built without being run')
  equal([s.runtime, s.lamp], ['off', 'Off'], 'the console is off until Run')
  check(!(await page.eval(() => document.querySelector('.studio-preview__hint').hidden)), 'a console that is off says "press run"')
  const meters = () => page.eval(() => Object.fromEntries([...document.querySelectorAll('.studio-meters [role=meter]')].map((m) => [m.getAttribute('aria-label'), [Number(m.getAttribute('aria-valuenow')), m.getAttribute('aria-valuetext')]])))
  let m = await meters()
  check(m.ROM[0] > 0 && m.RAM[0] > 0, `the memory meters come from the build: ${JSON.stringify(m)}`)
  equal(m.CPU[0], 0, 'no CPU use while off')
  equal(await page.eval(() => JSON.parse(localStorage.getItem('lantern.draft'))?.slug), 'hello-lantern', 'the loaded game is the saved draft, so a reload stays on it')
  await shot('1-opened')

  // ── 2. Run: the preview draws, glows, and the meters move ──────────────────────
  equal((await litPixels(page)).colours, 1, 'the screen is one dark colour before Run')
  await page.click('.studio-preview [data-action=run]')
  await page.waitFor(`document.querySelector('.studio-preview').dataset.state === 'running'`)
  await page.waitFor(`window.lantern && document.querySelector('.lt-screen').dataset.lit === 'true'`)
  await page.frames(40)
  const lit = await litPixels(page)
  check(lit.colours >= 4 && lit.differing > 500, `the running cart draws: ${JSON.stringify(lit)}`)
  s = await studioState(page)
  check(s.lamp.startsWith('Running'), `the lamp says "${s.lamp}"`)
  check(await page.eval(() => document.querySelector('.studio-preview__hint').hidden), 'the hint goes away while running')
  m = await meters()
  check(m.CPU[0] > 0 && m.CPU[0] <= 500000, `the CPU meter follows runtime.stats: ${JSON.stringify(m.CPU)}`)
  equal(await page.eval(() => document.activeElement === document.querySelector('.studio-preview__canvas')), true, 'the Run button hands the keyboard to the screen')
  const glow = await page.eval(() => getComputedStyle(document.querySelector('.lt-screen')).getPropertyValue('--glow').trim())
  check(/^\d+ \d+ \d+$/.test(glow), `the glow has the frame's colour: "${glow}"`)
  await shot('2-running')

  const frameHash = () => page.eval(() => {
    const canvas = document.querySelector('.studio-preview__canvas')
    const { data } = canvas.getContext('2d').getImageData(0, 0, 192, 128)
    let h = 0
    for (let i = 0; i < data.length; i += 4) h = (Math.imul(h, 31) + data[i] + data[i + 1] * 3 + data[i + 2] * 7) | 0
    return h
  })
  // The screen has the keyboard: the cart sees the pad. Escape gives the keyboard back.
  await page.keyDown('z')
  await page.frames(3)
  check(await page.eval(() => (window.lantern && document.querySelector('.studio-preview__canvas') === document.activeElement)), 'the screen still has focus while a button is held')
  await page.keyUp('z')
  await page.key('Escape')
  check(await page.eval(() => document.activeElement?.matches('.studio-preview [data-action=run]') === true), 'Escape on the screen gives the keyboard back')
  // Reset starts it again and keeps it running; Stop turns the screen dark.
  await page.click('.studio-preview [data-action=reset]')
  await page.frames(10)
  equal((await studioState(page)).runtime, 'running', 'Reset keeps the cart running')
  await page.click('.studio-preview [data-action=stop]')
  await page.waitFor(`document.querySelector('.studio-preview').dataset.state === 'off'`)
  await page.frames(3)
  equal((await litPixels(page)).colours, 1, 'Stop turns the screen dark')
  equal(await page.eval(() => document.querySelector('.lt-screen').dataset.lit), 'false', 'and the glow off')
  equal(await page.eval(() => [document.querySelector('.studio-preview [data-action=stop]').disabled, document.querySelector('.studio-preview [data-action=reset]').disabled]), [true, true], 'Stop and Reset are disabled while off')
  equal((await meters()).CPU, [0, '0%'], 'the CPU meter falls to nothing when the console is off')

  // mod+Enter runs too, and leaves the keyboard where it was.
  await page.click('.lt-tab[data-id=code]')
  await page.key('Enter', { mods: [mod] })
  await page.waitFor(`document.querySelector('.studio-preview').dataset.state === 'running'`)
  check(await page.eval(() => document.activeElement !== document.querySelector('.studio-preview__canvas')), 'mod+Enter does not take the keyboard away')
  const h1 = await frameHash()
  await page.frames(20)
  check((await frameHash()) !== h1, 'the picture moves while running')

  // ── 3. Tabs: each tool is mounted when first shown; the preview keeps running ──
  for (const id of ['sprites', 'map', 'sound', 'debug', 'code']) {
    await page.click(`.lt-tab[data-id=${id}]`)
    await page.waitFor(`document.querySelector('.studio-tool[data-tool=${id}]')?.dataset.state === 'ready'`)
    s = await studioState(page)
    equal([s.activeTab, s.visibleTools, s.tool], [id, [id], id], `the ${id} tab shows only the ${id} tool`)
    check(await page.eval((tool) => document.querySelector(`.studio-tool[data-tool=${tool}]`).childElementCount > 0, id), `the ${id} tool rendered something`)
    equal(await page.eval((tool) => {
      const panel = document.querySelector(`.studio-tool[data-tool=${tool}]`)
      const tab = document.querySelector(`.lt-tab[data-id=${tool}]`)
      return [panel.getAttribute('role'), panel.getAttribute('aria-labelledby') === tab.id, tab.getAttribute('aria-controls') === panel.id]
    }, id), ['tabpanel', true, true], `the ${id} panel is tied to its tab`)
  }
  equal(await page.eval(() => document.querySelectorAll('.studio-tool').length), 5, 'all five tools are now mounted, each once')
  equal((await studioState(page)).runtime, 'running', 'switching tools does not stop the preview')
  await page.click('.lt-tab[data-id=map]')
  await shot('3-map-tab')
  // Arrow keys move between tabs.
  await page.key('ArrowRight')
  equal((await studioState(page)).activeTab, 'sound', 'ArrowRight goes to the next tab')
  await page.click('.lt-tab[data-id=code]')
  await page.click('.studio-preview [data-action=stop]')

  // ── 4. Cart details: edit, see it everywhere, undo and redo ────────────────────
  await page.click('[data-action=details]')
  await dialogOpen(page, 'Cart details')
  equal(await page.eval(() => Object.fromEntries([...document.querySelectorAll('.studio-meta [data-field]')].map((i) => [i.dataset.field, i.value]))), {
    title: 'Hello Lantern',
    author: 'Lantern',
    desc: 'A lantern swings in the dark. Press A to ring its chime.',
    genre: 'Demo',
    poster: '34',
    demo: '0:- 20:A 26:- 90:A 96:- 150:A 156:- 240:A 246:- 300:A 306:- 390:A 396:- 480:A 486:- 540:A 546:- 630:A 636:-',
  }, 'the dialog shows the six header fields')
  check(await page.eval(() => document.activeElement?.dataset.field === 'title'), 'focus starts in the title')
  await shot('4-details')
  // A mistake keeps the dialog open and says what is wrong.
  await page.type('[data-field=title]', '', { clear: true })
  await page.type('[data-field=poster]', 'soon', { clear: true })
  await dialogButton(page, 'Save details')
  await page.frames(2)
  const errors = await page.eval(() => [...document.querySelectorAll('.studio-meta .lt-field__error')].filter((e) => !e.hidden).map((e) => e.textContent))
  check(errors.length === 2 && /needs a title/.test(errors[0]) && /whole number of ticks/.test(errors[1]), `two fields are refused: ${JSON.stringify(errors)}`)
  check(await page.eval(() => document.activeElement?.dataset.field === 'title'), 'focus goes to the first field that is wrong')
  equal((await studioState(page)).title, 'Hello Lantern', 'nothing was saved')
  await shot('4-details-errors')
  await page.type('[data-field=title]', 'Moth Light', { clear: true })
  await page.type('[data-field=author]', 'Studio Test', { clear: true })
  await page.type('[data-field=genre]', 'Puzzle', { clear: true })
  await page.type('[data-field=poster]', '90', { clear: true })
  await page.key('Enter') // Enter in a field is the primary action
  await dialogsGone(page)
  s = await studioState(page)
  equal([s.title, s.barTitle, s.documentTitle], ['Moth Light', 'Moth Light', 'Moth Light · Studio — Lantern'], 'the new title is in the cart, the bar and the tab')
  equal(await page.eval(() => ({ ...window.lantern.workspace.cart.meta })), {
    title: 'Moth Light',
    author: 'Studio Test',
    desc: 'A lantern swings in the dark. Press A to ring its chime.',
    genre: 'Puzzle',
    poster: '90',
    demo: '0:- 20:A 26:- 90:A 96:- 150:A 156:- 240:A 246:- 300:A 306:- 390:A 396:- 480:A 486:- 540:A 546:- 630:A 636:-',
  }, 'the header after the edit')
  equal([s.dirty, s.edited, s.undoDisabled, s.redoDisabled], [true, true, false, true], 'the cart is edited: undo is on, redo is off')
  equal(await page.eval(() => document.querySelector('[data-action=undo]').getAttribute('aria-label')), 'Undo: Edit cart details', 'the undo button names the step')

  // Undo with the button: one step takes back the whole dialog.
  await page.click('[data-action=undo]')
  s = await studioState(page)
  equal([s.title, s.barTitle, s.dirty, s.edited], ['Hello Lantern', 'Hello Lantern', false, false], 'undo restored the title and the cart is clean again')
  equal(await page.eval(() => window.lantern.workspace.cart.meta.genre), 'Demo', 'undo restored the other fields too')
  equal([s.undoDisabled, s.redoDisabled], [true, false], 'now redo is on and undo is off')
  check((await page.text('.lt-toast:last-child .lt-toast__text')).includes('Undid: Edit cart details'), 'an undo the tool does not show is announced')
  // Redo and undo from the keyboard.
  await page.key('z', { mods: [mod, 'Shift'] })
  equal((await studioState(page)).title, 'Moth Light', 'mod+shift+Z redoes')
  await page.key('z', { mods: [mod] })
  equal((await studioState(page)).title, 'Hello Lantern', 'mod+Z undoes')
  await page.key('z', { mods: [mod, 'Shift'] })
  equal((await studioState(page)).title, 'Moth Light', 'and redo again, to carry on edited')
  // Saving the dialog without changes records no step.
  await page.click('[data-action=details]')
  await dialogOpen(page, 'Cart details')
  await dialogButton(page, 'Save details')
  await dialogsGone(page)
  equal(await page.eval(() => window.lantern.workspace.undoLabel), 'Edit cart details', 'still one step')
  equal(await page.eval(() => window.lantern.workspace.canRedo), false, 'no empty step was added')

  // ── 5. Export: copy is the main action, and the text is the whole cart ─────────
  await page.eval(() => {
    window.copied = []
    navigator.clipboard.writeText = async (text) => void window.copied.push(text)
  })
  await page.click('[data-action=export]')
  await dialogOpen(page, 'Export cart')
  const shown = await page.eval(() => document.querySelector('.lt-dialog textarea').value)
  const cartText = await page.eval(() => window.lantern.workspace.toText())
  equal(shown === cartText, true, 'the dialog shows the cart text')
  check(cartText.startsWith('lantern cart v1\ntitle: Moth Light\n'), 'which starts with the header')
  await shot('5-export')
  await dialogButton(page, 'Copy to clipboard')
  await page.waitFor('window.copied.length === 1')
  equal(await page.eval(() => window.copied[0] === window.lantern.workspace.toText()), true, 'Copy puts exactly the cart text on the clipboard')
  await dialogButton(page, 'Close')
  await dialogsGone(page)
  equal((await studioState(page)).edited, false, 'once exported, the cart is no longer marked as edited')

  // ── 6. Import by paste: errors are explained; a good cart replaces the workspace ─
  await page.click('[data-action=import]')
  await dialogOpen(page, 'Import a cart')
  check(await page.eval(() => document.activeElement?.dataset.field === 'cart-text'), 'focus starts in the text box')
  await dialogButton(page, 'Load cart')
  check(/nothing to load/i.test(await page.text('.studio-import__error')), 'an empty box is explained')
  await page.click('[data-field=cart-text]')
  await paste(page, 'Dear diary,\nno cart here')
  check(await page.eval(() => document.querySelector('.studio-import__error').hidden), 'typing clears the old message')
  await dialogButton(page, 'Load cart')
  check(/does not look like a cart/.test(await page.text('.studio-import__error')), 'text that is not a cart is refused')
  await page.type('[data-field=cart-text]', '', { clear: true })
  await paste(page, 'lantern cart v1\ntitle: Broken\n== flags ==\n1: zz\n== map ==\n@ 900 900\n01\n')
  await dialogButton(page, 'Load cart')
  const refusal = await page.text('.studio-import__error')
  check(/2 problems/.test(refusal) && /Line 4: /.test(refusal) && /Line 6: /.test(refusal), `a cart with mistakes lists them by line: ${refusal}`)
  equal((await studioState(page)).title, 'Moth Light', 'a refused cart changes nothing')
  await shot('6-import-refused')
  await page.type('[data-field=cart-text]', '', { clear: true })
  await paste(page, tinyCart('Paste Test', 12))
  await shot('6-import-pasted')
  await dialogButton(page, 'Load cart')
  await dialogsGone(page)
  await page.waitFor(`window.lantern.workspace.cart.meta.title === 'Paste Test'`)
  s = await studioState(page)
  equal([s.title, s.slug, s.dirty, s.barTitle], ['Paste Test', null, false, 'Paste Test'], 'the pasted cart is the workspace cart (no question: the old one was exported)')
  equal([s.canUndo, s.canRedo], [false, false], 'a loaded cart starts with an empty history')
  await page.waitFor(`location.hash === '#studio'`)
  check((await page.text('.lt-toast:last-child .lt-toast__text')).includes('Loaded “Paste Test”'), 'the import is confirmed')
  await page.waitFor(`document.querySelector('.studio-preview').dataset.build === 'ok'`)
  // It runs.
  await page.click('.studio-preview [data-action=run]')
  await page.waitFor(`document.querySelector('.studio-preview').dataset.state === 'running'`)
  await page.frames(10)
  const moss = await page.eval(() => [...document.querySelector('.studio-preview__canvas').getContext('2d').getImageData(60, 50, 1, 1).data])
  equal(moss, [63, 166, 107, 255], 'the pasted cart draws its moss square in the preview')
  await shot('6-imported-running')
  await page.click('.studio-preview [data-action=stop]')

  // The exported text round-trips: importing it gives back exactly the cart that was exported.
  await page.click('[data-action=import]')
  await dialogOpen(page, 'Import a cart')
  await page.click('[data-field=cart-text]')
  await paste(page, cartText)
  await dialogButton(page, 'Load cart')
  await dialogsGone(page)
  await page.waitFor(`window.lantern.workspace.cart.meta.title === 'Moth Light'`)
  equal(await page.eval((text) => window.lantern.workspace.toText() === text, cartText), true, 'export → import gives the same cart text, byte for byte')
  equal(await page.eval(() => window.lantern.workspace.cart.meta.genre), 'Puzzle', 'including the extra header keys')

  // ── 7. A reload brings the draft back ──────────────────────────────────────────
  await page.eval(() => window.lantern.workspace.edit('meta', 'Rename cart', (cart) => void (cart.meta.title = 'Draft Survives')))
  await page.waitFor(`document.querySelector('.studio-title__text').textContent === 'Draft Survives'`)
  await page.key('s', { mods: [mod] })
  await page.waitFor(`[...document.querySelectorAll('.lt-toast')].some((t) => t.textContent.includes('Draft saved'))`)
  await reloadStudio(page)
  s = await studioState(page)
  equal([s.title, s.barTitle, s.dirty, s.edited, s.hash], ['Draft Survives', 'Draft Survives', true, true, '#studio'], 'after a reload the edited cart is back, still marked as edited')
  equal(await page.eval(() => window.lantern.workspace.cart.meta.genre), 'Puzzle', 'the whole cart came back, not just the title')
  equal([s.build, s.runtime], ['ok', 'off'], 'and it is built, not running')
  await shot('7-after-reload')

  // An edit that was never saved by hand survives too (the shell saves on the way out).
  await page.eval(() => window.lantern.workspace.edit('meta', 'Rename cart', (cart) => void (cart.meta.title = 'Last Second')))
  await reloadStudio(page)
  equal((await studioState(page)).title, 'Last Second', 'an unsaved edit survives a reload')

  // A reload on "#studio-<slug>" with edits to that game keeps the edits.
  await page.eval(() => {
    window.lantern.workspace.markClean()
    localStorage.clear()
  })
  await openStudio(page, '#studio-hello-lantern')
  await page.waitFor(`window.lantern.workspace.slug === 'hello-lantern'`)
  await page.eval(() => window.lantern.workspace.edit('meta', 'Rename cart', (cart) => void (cart.meta.title = 'Hello Again')))
  await reloadStudio(page)
  s = await studioState(page)
  equal([s.hash, s.title, s.slug, s.dirty, s.dialogs.length], ['#studio-hello-lantern', 'Hello Again', 'hello-lantern', true, 0], 'the edited library game is kept, not loaded afresh, and nothing is asked')
}
