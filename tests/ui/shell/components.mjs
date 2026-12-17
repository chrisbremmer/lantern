// The component kit, driven with real input on the "#kit" gallery: keyboard behaviour of
// every control, focus traps in dialogs and menus, toasts, tooltips, export and the
// integer-scaled canvas.
//
//   node scripts/browser.js run tests/ui/shell/components.mjs
//
// Screenshots of the open overlays and of focus rings go to out/ui/shell/state-*.png.
// The run fails on any console error, uncaught exception, failed request or native dialog.

import { check, equal, mounted, activeElement, focusRing, LANTERN_RGB } from './helpers.mjs'

const SETTLE = 320 // longer than any transition in tokens.css

export default async (page) => {
  await page.size(1280, 800)
  await page.goto('#kit')
  await mounted(page, 'kit')
  const mod = (await page.eval(() => window.lantern.ui.keys.mac)) ? 'Meta' : 'Control'
  const focus = async (selector) => {
    check(await page.exists(selector), `nothing matches ${selector}`)
    await page.eval((sel) => document.querySelector(sel).focus(), selector)
  }
  const active = (expression) => page.eval(`(() => { const el = document.activeElement; return ${expression} })()`)
  const noLayer = () => page.waitFor(`document.querySelector('[data-lt-layer]') === null`)
  const result = () => page.text('#kit-overlay-result')

  // ── every component is on the page ─────────────────────────────────────────────
  const census = await page.eval(() => {
    const count = (selector) => document.querySelectorAll(`#view ${selector}`).length
    return {
      sections: [...document.querySelectorAll('.kit-section')].map((s) => s.id),
      icons: count('.kit-icon'),
      iconNames: window.lantern.ui.ICON_NAMES.length,
      emptyIcons: [...document.querySelectorAll('.kit-icon svg path')].filter((path) => !path.getAttribute('d')).length,
      swatches: count('.kit-paint'),
      buttons: count('.lt-btn'),
      tabs: count('[role=tablist]'),
      segmented: count('[role=radiogroup]'),
      toggles: count('[role=switch]'),
      checks: count('.lt-check__input'),
      sliders: count('input[type=range]'),
      steppers: count('[role=spinbutton]'),
      selects: count('select'),
      texts: count('.lt-text__input'),
      meters: count('[role=meter]'),
      swatchGrids: count('.lt-swatches'),
      panels: count('.lt-panel'),
      splits: count('.lt-split'),
      toolbars: count('[role=toolbar]'),
      scrolls: count('.lt-scroll'),
      empties: count('.lt-empty'),
      loadings: count('.lt-loading'),
      screens: count('.lt-screen'),
      canvases: count('canvas.lt-pixel-canvas'),
      headings: count('.lt-heading canvas'),
      kbd: count('.lt-kbd'),
      badges: count('.lt-badge'),
    }
  })
  equal(census.sections, ['kit-colour', 'kit-type', 'kit-icons', 'kit-buttons', 'kit-choosing', 'kit-values', 'kit-readouts', 'kit-layout', 'kit-overlays', 'kit-screen'], 'kit sections')
  equal(census.icons, census.iconNames, 'the gallery shows every icon')
  equal(census.emptyIcons, 0, 'icons drawn with an empty path')
  equal(census.swatches, 16, 'colour chips')
  for (const [name, least] of Object.entries({ buttons: 30, tabs: 4, segmented: 5, toggles: 4, checks: 5, sliders: 4, steppers: 4, selects: 3, texts: 6, meters: 6, swatchGrids: 3, panels: 3, splits: 2, toolbars: 1, scrolls: 1, empties: 2, loadings: 2, screens: 3, canvases: 4, headings: 10, kbd: 1, badges: 3 })) {
    check(census[name] >= least, `the kit shows ${census[name]} ${name}, expected at least ${least}`)
  }

  // ── tabs: arrows move and select, Home/End, disabled is skipped ────────────────
  const tabs = '#kit-choosing [role=tablist][aria-label="Studio tools"]'
  await focus(`${tabs} [role=tab][aria-selected=true]`)
  equal(await active('el.textContent.trim().replace(/\\d+$/, "")'), 'Code', 'focused tab')
  const ring = await focusRing(page)
  equal([ring.style, ring.color], ['solid', LANTERN_RGB], 'focus ring on a tab')
  await page.screenshot('out/ui/shell/state-focus-tab.png', { selector: '#kit-choosing' })
  await page.key('ArrowRight')
  equal(await page.text('#kit-tabs-result'), 'active: sprites', 'ArrowRight selects the next tab')
  equal(await active('el.getAttribute("aria-selected")'), 'true', 'focus follows the selected tab')
  await page.key('End')
  equal(await page.text('#kit-tabs-result'), 'active: debug', 'End goes to the last tab that is not disabled')
  await page.key('ArrowRight')
  equal(await page.text('#kit-tabs-result'), 'active: code', 'ArrowRight wraps past the disabled tab')
  await page.key('ArrowLeft')
  equal(await page.text('#kit-tabs-result'), 'active: debug', 'ArrowLeft wraps')
  await page.key('Home')
  equal(await page.text('#kit-tabs-result'), 'active: code', 'Home')
  equal(await page.eval((sel) => [...document.querySelectorAll(`${sel} [role=tab]`)].filter((t) => t.tabIndex === 0).length, tabs), 1, 'one tab stop per tab list')
  await page.click(`${tabs} [role=tab]:nth-child(3)`)
  equal(await page.text('#kit-tabs-result'), 'active: map', 'clicking a tab')
  await page.click(`${tabs} [role=tab][aria-disabled=true], ${tabs} [role=tab]:disabled`, { force: true })
  equal(await page.text('#kit-tabs-result'), 'active: map', 'a disabled tab does nothing')

  // ── segmented control: a radio group ───────────────────────────────────────────
  const seg = '#kit-choosing [role=radiogroup][aria-label="Drawing tool"]'
  await focus(`${seg} [role=radio][aria-checked=true]`)
  equal(await active('el.getAttribute("aria-label")'), 'Pencil', 'checked segment')
  await page.key('ArrowRight')
  equal(await active('[el.getAttribute("aria-label"), el.getAttribute("aria-checked")]'), ['Eraser', 'true'], 'ArrowRight checks the next segment')
  equal(await page.eval((sel) => document.querySelectorAll(`${sel} [aria-checked=true]`).length, seg), 1, 'one checked segment')
  await page.key('ArrowLeft')
  await page.key('ArrowLeft')
  check((await active('el.getAttribute("aria-checked")')) === 'true' && (await active('el.getAttribute("aria-label")')) !== 'Pencil', 'ArrowLeft wraps to the last segment')

  // ── toggle and checkbox: Space ─────────────────────────────────────────────────
  await focus('#kit-choosing [role=switch]')
  equal(await active('el.checked'), true, 'the Grid toggle starts on')
  await page.key('Space')
  equal(await active('el.checked'), false, 'Space flips a toggle')
  await page.screenshot('out/ui/shell/state-focus-toggle.png', { selector: '#kit-choosing' })
  await page.key('Space')
  await focus('#kit-choosing .lt-check__input')
  await page.key('Space')
  equal(await active('el.checked'), false, 'Space flips a checkbox')
  await page.key('Space')

  // ── slider ─────────────────────────────────────────────────────────────────────
  await focus('#kit-values input[type=range]')
  await page.key('ArrowRight')
  equal(await active('[el.value, el.closest(".lt-slider").querySelector("output").textContent]'), ['9', '9'], 'ArrowRight moves a slider and its readout')
  await page.key('Home')
  equal(await active('el.value'), '0', 'Home goes to the minimum')

  // ── stepper: arrows, paging, typing, clamping, wrapping, formats ───────────────
  // Controls are named by a <label for>, so look the input up by its label text.
  const labelled = (label) =>
    page.eval((text) => {
      const found = [...document.querySelectorAll('#kit-values label')].find((el) => el.textContent.trim() === text)
      if (!found) throw new Error(`no label "${text}" in the values section`)
      return `#${found.htmlFor}`
    }, label)
  const steppers = { Speed: await labelled('Speed'), Pattern: await labelled('Pattern'), Sprite: await labelled('Sprite'), Flags: await labelled('Flags (hex)') }
  const stepper = (label) => steppers[label.split(' ')[0]]
  equal(await page.eval((sel) => [document.querySelector(sel).getAttribute('role'), document.querySelector(sel).labels[0].textContent], steppers.Speed), ['spinbutton', 'Speed'], 'a stepper is a labelled spinbutton')
  const stepperValue = () => active('[el.value, el.getAttribute("aria-valuenow")]')
  await focus(stepper('Speed'))
  await page.key('ArrowUp')
  equal(await stepperValue(), ['7', '7'], 'ArrowUp adds one')
  await page.key('ArrowDown')
  await page.key('ArrowDown')
  equal(await stepperValue(), ['5', '5'], 'ArrowDown takes one')
  await page.key('PageUp')
  equal(await stepperValue(), ['15', '15'], 'PageUp adds ten')
  await page.key('Home')
  equal(await stepperValue(), ['1', '1'], 'Home goes to the minimum')
  await page.key('ArrowDown')
  equal(await stepperValue(), ['1', '1'], 'a stepper stops at its minimum')
  await page.type(stepper('Speed'), '999', { clear: true })
  await page.key('Enter')
  equal(await stepperValue(), ['255', '255'], 'typing past the maximum clamps')
  await page.type(stepper('Speed'), 'banana', { clear: true })
  await page.key('Enter')
  equal(await stepperValue(), ['255', '255'], 'text that is not a number is put back')
  await focus(stepper('Pattern'))
  for (let i = 0; i < 41; i++) await page.key('ArrowUp')
  equal(await stepperValue(), ['00', '0'], 'a wrapping stepper goes from 47 to 00')
  await page.key('ArrowDown')
  equal(await stepperValue(), ['47', '47'], 'and back')
  await focus(stepper('Flags (hex)'))
  await page.key('ArrowUp')
  equal(await stepperValue(), ['A6', '166'], 'a hex stepper shows hex and reports the number')
  await page.type(stepper('Flags (hex)'), 'ff', { clear: true })
  await page.key('Enter')
  equal(await stepperValue(), ['FF', '255'], 'typing hex')
  const spriteBox = `#kit-values .lt-stepper:has(${steppers.Sprite})`
  const plus = await page.rect(`${spriteBox} button:last-child`)
  equal(await page.eval((sel) => document.querySelector(`${sel} button:last-child`).disabled, spriteBox), true, 'the + button is disabled at the maximum')
  check(plus.width >= 24, 'stepper buttons are at least 24 px wide')
  await page.click(`${spriteBox} button:first-child`)
  equal(await page.eval((sel) => document.querySelector(sel).value, steppers.Sprite), '254', 'clicking − once takes one')

  // ── select and text field ──────────────────────────────────────────────────────
  // A select is the platform's own control (its keys differ per system), so only its wiring is checked.
  equal(await page.eval(() => {
    const el = document.querySelector('#kit-values select')
    return [el.labels[0].textContent, el.options.length, el.options[el.selectedIndex].textContent]
  }), ['Wave', 6, 'Square'], 'a select is labelled and shows its value')
  const errored = await page.eval(() => {
    const input = [...document.querySelectorAll('#kit-values .lt-text__input')].find((el) => el.getAttribute('aria-invalid') === 'true')
    const error = document.getElementById(input.getAttribute('aria-errormessage'))
    return { text: error.textContent, visible: !error.hidden }
  })
  check(errored.visible && errored.text.includes('needs an author'), 'a field with an error points at its visible message')
  await page.type('#kit-values .lt-text__input', ' II')
  equal(await page.eval(() => document.querySelector('#kit-values .lt-text__input').value), 'Glow Worm II', 'typing in a text field')
  // A bare-key shortcut must not fire while typing: "?" opens the help dialog elsewhere.
  await page.key('?', { mods: ['Shift'] })
  check(!(await page.exists('.lt-dialog')), '"?" typed in a text field opened the shortcuts dialog')

  // ── palette: primary, secondary, keyboard ──────────────────────────────────────
  const grid = '#kit-readouts .lt-swatches'
  await page.click(`${grid} .lt-swatch:nth-child(13)`)
  equal(await page.text('#kit-swatch-result'), 'primary 12 · secondary 0', 'click sets the primary colour')
  await page.click(`${grid} .lt-swatch:nth-child(9)`, { button: 'right' })
  equal(await page.text('#kit-swatch-result'), 'primary 12 · secondary 8', 'right-click sets the secondary colour')
  await page.click(`${grid} .lt-swatch:nth-child(3)`, { mods: ['Shift'] })
  equal(await page.text('#kit-swatch-result'), 'primary 12 · secondary 2', 'shift-click sets the secondary colour')
  await focus(`${grid} .lt-swatch:nth-child(13)`)
  await page.key('ArrowRight')
  await page.key('Enter')
  equal(await page.text('#kit-swatch-result'), 'primary 13 · secondary 2', 'arrow then Enter picks with the keyboard')
  await page.key('ArrowUp')
  await page.key('Space')
  equal(await page.text('#kit-swatch-result'), 'primary 5 · secondary 2', 'ArrowUp moves a row (8 columns)')
  await page.key('x')
  equal(await page.text('#kit-swatch-result'), 'primary 2 · secondary 5', 'X swaps the two colours')
  equal(await page.eval((sel) => [...document.querySelectorAll(`${sel} .lt-swatch`)].map((s) => s.getAttribute('aria-label')).slice(0, 3), grid), ['0 night', '1 plum', '2 dusk, primary'], 'swatches are named')
  equal(await page.eval((sel) => document.querySelector(`${sel} .lt-swatch:nth-child(6)`).getAttribute('aria-label'), grid), '5 paper, secondary', 'the secondary colour is named too')
  await page.screenshot('out/ui/shell/state-swatches.png', { selector: '#kit-readouts' })

  // ── split: the divider is a focusable separator ────────────────────────────────
  const divider = '#kit-layout .kit-split:not(.kit-split--column) [role=separator]'
  await focus(divider)
  const before = Number(await active('el.getAttribute("aria-valuenow")'))
  equal(before, 260, 'split starts at its size')
  await page.key('ArrowLeft')
  const after = Number(await active('el.getAttribute("aria-valuenow")'))
  check(after > before, `ArrowLeft should grow the second (fixed) pane: ${before} → ${after}`)
  equal(await page.eval(() => Math.round(document.querySelector('#kit-layout .kit-split .lt-split__pane--second').getBoundingClientRect().width)), after, 'the pane is as wide as the separator says')
  await page.key('End')
  equal(Number(await active('el.getAttribute("aria-valuenow")')), 420, 'End goes to the maximum')
  await page.key('Home')
  equal(Number(await active('el.getAttribute("aria-valuenow")')), 140, 'Home goes to the minimum')
  const bar = await page.rect(divider)
  await page.drag(bar.x + bar.width / 2, bar.y + bar.height / 2, bar.x + bar.width / 2 - 100, bar.y + bar.height / 2)
  equal(Number(await page.eval((sel) => document.querySelector(sel).getAttribute('aria-valuenow'), divider)), 240, 'dragging the divider 100 px resizes by 100 px')

  // ── tooltip: on keyboard focus and on hover, never while a pointer is absent ───
  await focus('#kit-tooltip-target')
  await page.waitFor(`document.querySelector('.lt-tooltip') && !document.querySelector('.lt-tooltip').hidden`, 3000)
  const tip = await page.eval(() => {
    const bubble = document.querySelector('.lt-tooltip')
    const box = bubble.getBoundingClientRect()
    const target = document.querySelector('#kit-tooltip-target').getBoundingClientRect()
    return { text: bubble.textContent, describedBy: document.querySelector('#kit-tooltip-target').getAttribute('aria-describedby'), overlaps: !(box.bottom <= target.top || box.top >= target.bottom || box.right <= target.left || box.left >= target.right), inside: box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight }
  })
  check(tip.text.includes('A tooltip is a paper label'), `tooltip says "${tip.text}"`)
  check(tip.text.includes('K'), 'the tooltip shows the shortcut')
  equal(tip.describedBy, 'lt-tooltip', 'the target is described by the tooltip')
  check(!tip.overlaps && tip.inside, 'the tooltip must sit beside its target, inside the window')
  await page.wait(SETTLE)
  check(await page.eval(() => !document.querySelector('.lt-tooltip').hidden), 'the tooltip went away by itself (focusing scrolled the page)')
  const settled = await page.eval(() => {
    const box = document.querySelector('.lt-tooltip').getBoundingClientRect()
    const target = document.querySelector('#kit-tooltip-target').getBoundingClientRect()
    return { gap: Math.round(box.top - target.bottom), centred: Math.abs(box.left + box.width / 2 - (target.left + target.width / 2)) < 2 }
  })
  check(settled.gap >= 4 && settled.gap <= 12 && settled.centred, `after scrolling the tooltip should still sit under its target: ${JSON.stringify(settled)}`)
  await page.screenshot('out/ui/shell/state-tooltip.png')
  // Hover works too, after a short delay, and leaves when the pointer does.
  await page.key('Escape')
  await page.waitFor(`document.querySelector('.lt-tooltip').hidden`)
  const undo = await page.rect('#kit-buttons .lt-btn--icon')
  await page.eval(() => document.querySelector('#kit-buttons .lt-btn--icon').scrollIntoView({ block: 'center' }))
  const undoNow = await page.rect('#kit-buttons .lt-btn--icon')
  await page.mouse(undoNow.x + undoNow.width / 2, undoNow.y + undoNow.height / 2)
  await page.waitFor(`!document.querySelector('.lt-tooltip').hidden && document.querySelector('.lt-tooltip').textContent.startsWith('Undo')`, 3000)
  await page.screenshot('out/ui/shell/state-tooltip-hover.png')
  await page.mouse(undoNow.x + undoNow.width / 2, undoNow.y + 200)
  await page.waitFor(`document.querySelector('.lt-tooltip').hidden`)
  check(undo.width >= 24, 'icon buttons are at least 24 px wide')
  // After using the mouse a scripted focus() is not "keyboard focus", so tab to it.
  await focus('#kit-toast-action')
  await page.key('Tab')
  check((await activeElement(page)).includes('kit-tooltip-target'), `Tab from the last toast button should reach the tooltip button, got ${await activeElement(page)}`)
  await page.waitFor(`!document.querySelector('.lt-tooltip').hidden`)
  await page.key('Escape')
  await page.waitFor(`document.querySelector('.lt-tooltip').hidden`)
  check((await activeElement(page)).includes('kit-tooltip-target'), 'Escape hides the tooltip but keeps focus')

  // ── dialog: focus trap, Escape, focus return, inert background ─────────────────
  await page.eval(() => document.querySelector('#kit-open-dialog').scrollIntoView({ block: 'center' }))
  await page.click('#kit-open-dialog')
  await page.waitFor(`document.querySelector('.lt-dialog') !== null`)
  const dialogInfo = await page.eval(() => {
    const panel = document.querySelector('.lt-dialog')
    return { role: panel.getAttribute('role'), modal: panel.getAttribute('aria-modal'), named: document.getElementById(panel.getAttribute('aria-labelledby'))?.getAttribute('aria-label') ?? document.getElementById(panel.getAttribute('aria-labelledby'))?.textContent, focusInside: panel.contains(document.activeElement), inertBehind: document.querySelector('#app').inert === true || document.querySelector('#app').getAttribute('aria-hidden') === 'true' }
  })
  equal([dialogInfo.role, dialogInfo.modal, dialogInfo.named], ['dialog', 'true', 'Discard changes?'], 'dialog semantics')
  check(dialogInfo.focusInside, 'opening a dialog moves focus into it')
  check(dialogInfo.inertBehind, 'the page behind a dialog should be inert')
  equal(await active('el.textContent.trim()'), 'Export first', 'the primary action has focus first')
  await page.wait(SETTLE)
  await page.screenshot('out/ui/shell/state-dialog.png')
  const seen = new Set()
  for (let i = 0; i < 12; i++) {
    await page.key('Tab')
    check(await page.eval(() => document.querySelector('.lt-dialog').contains(document.activeElement)), `Tab ${i + 1} left the dialog: focus is on ${await activeElement(page)}`)
    seen.add(await active('el.getAttribute("aria-label") ?? el.textContent.trim()'))
  }
  equal([...seen].sort(), ['Close', 'Discard', 'Export first', 'Keep editing'], 'Tab cycles through the four controls of the dialog')
  for (let i = 0; i < 6; i++) {
    await page.key('Tab', { mods: ['Shift'] })
    check(await page.eval(() => document.querySelector('.lt-dialog').contains(document.activeElement)), `Shift+Tab ${i + 1} left the dialog`)
  }
  // A click on the page behind must not reach it.
  await page.mouse(40, 400, { type: 'click' })
  await noLayer()
  equal(await result(), 'result: null', 'clicking the scrim dismisses with null')
  check((await activeElement(page)).includes('kit-open-dialog'), `focus should return to the opener, got ${await activeElement(page)}`)

  await page.click('#kit-open-dialog')
  await page.waitFor(`document.querySelector('.lt-dialog') !== null`)
  await page.key('Escape')
  await noLayer()
  equal(await result(), 'result: null', 'Escape resolves a dialog with null')
  check((await activeElement(page)).includes('kit-open-dialog'), 'focus returns after Escape')
  check(!(await page.eval(() => document.querySelector('#app').inert)), 'the page is usable again after the dialog')

  await page.click('#kit-open-dialog')
  await page.waitFor(`document.querySelector('.lt-dialog') !== null`)
  await page.key('Tab', { mods: ['Shift'] })
  equal(await active('el.textContent.trim()'), 'Discard', 'Shift+Tab from the primary action')
  await page.key('Enter')
  await noLayer()
  equal(await result(), 'result: "discard"', 'an action resolves the dialog with its value')

  // confirmDialog: Enter confirms, the cancel button cancels.
  await page.click('#kit-open-confirm')
  await page.waitFor(`document.querySelector('.lt-dialog') !== null`)
  await page.wait(SETTLE)
  await page.screenshot('out/ui/shell/state-confirm.png')
  equal(await active('el.textContent.trim()'), 'Cancel', 'a dangerous confirmation rests on Cancel')
  await page.key('Enter')
  await noLayer()
  equal(await result(), 'result: false', 'Enter on a dangerous confirmation cancels it')
  await page.click('#kit-open-confirm')
  await page.waitFor(`document.querySelector('.lt-dialog') !== null`)
  await page.click('.lt-dialog__actions .lt-btn--danger')
  await noLayer()
  equal(await result(), 'result: true', 'confirmDialog resolves true when confirmed')

  // promptDialog: text selected, validation, Enter submits.
  await page.click('#kit-open-prompt')
  await page.waitFor(`document.querySelector('.lt-dialog input') !== null`)
  equal(await active('[el.tagName, el.value, el.selectionStart, el.selectionEnd]'), ['INPUT', 'Glow Worm', 0, 9], 'the prompt focuses its field with the text selected')
  await page.key('Backspace')
  await page.key('Enter')
  check(await page.exists('.lt-dialog'), 'an invalid value must not close the prompt')
  check((await page.text('.lt-dialog .lt-field__error')).includes('needs a title'), 'the prompt shows why the value is refused')
  await page.wait(SETTLE)
  await page.screenshot('out/ui/shell/state-prompt-error.png')
  await page.type('.lt-dialog input', 'Moth Light')
  await page.key('Enter')
  await noLayer()
  equal(await result(), 'result: "Moth Light"', 'promptDialog resolves with the text')
  await page.click('#kit-open-prompt')
  await page.waitFor(`document.querySelector('.lt-dialog input') !== null`)
  await page.key('Escape')
  await noLayer()
  equal(await result(), 'result: null', 'Escape resolves a prompt with null')

  // ── global keys do not act behind a dialog; "?" opens help otherwise ───────────
  await page.click('#kit-open-confirm')
  await page.waitFor(`document.querySelector('.lt-dialog') !== null`)
  await page.key('s', { mods: [mod] })
  await page.key('?', { mods: ['Shift'] })
  await page.wait(100)
  equal(await page.eval(() => document.querySelectorAll('.lt-dialog').length), 1, 'shortcuts of the shell must not fire behind an open dialog')
  check(!(await page.exists('.lt-toast')), 'mod+S must not save behind an open dialog')
  await page.key('Escape')
  await noLayer()

  // ── export dialog: copy first, and it still works when the clipboard is denied ──
  await page.click('#kit-open-export')
  await page.waitFor(`document.querySelector('.lt-dialog textarea') !== null`)
  const exportInfo = await page.eval(() => {
    const dialog = document.querySelector('.lt-dialog')
    const buttons = [...dialog.querySelectorAll('.lt-dialog__actions .lt-btn')]
    return { text: dialog.querySelector('textarea').value.split('\n')[0], readOnly: dialog.querySelector('textarea').readOnly, buttons: buttons.map((b) => b.textContent.trim()), primary: buttons.find((b) => b.classList.contains('lt-btn--primary'))?.textContent.trim(), focused: document.activeElement.textContent.trim() }
  })
  equal(exportInfo.text, 'lantern cart v1', 'the export dialog shows the text')
  equal(exportInfo.primary, 'Copy to clipboard', 'copying is the primary action')
  check(exportInfo.buttons.includes('Save file'), 'saving a file is the second way out')
  equal(exportInfo.focused, 'Copy to clipboard', 'the copy button has focus')
  await page.wait(SETTLE)
  await page.screenshot('out/ui/shell/state-export.png')
  await page.key('Enter')
  await page.waitFor(`/copied|select|press/i.test(document.querySelector('.lt-dialog__status')?.textContent ?? '')`, 3000)
  check(await page.exists('.lt-dialog'), 'the export dialog stays open after copying')
  const status = await page.text('.lt-dialog__status')
  await page.key('Escape')
  await noLayer()

  // ── menu: arrows, type-ahead, disabled rows, Escape, outside click ─────────────
  const openMenu = async () => {
    await page.click('#kit-open-menu')
    await page.waitFor(`document.querySelector('.lt-menu') !== null`)
  }
  const item = () => active('el.textContent.trim().replace(/[⌘⇧CtrlShift+D]+$/, "").trim()')
  await openMenu()
  equal(await page.eval(() => [document.querySelector('.lt-menu').getAttribute('role'), document.querySelector('.lt-menu').getAttribute('aria-label')]), ['menu', 'Cart'], 'menu semantics')
  check((await item()).startsWith('Rename'), `the first item has focus, got "${await item()}"`)
  await page.wait(SETTLE)
  await page.screenshot('out/ui/shell/state-menu.png')
  await page.key('ArrowDown')
  check((await item()).startsWith('Duplicate'), 'ArrowDown')
  await page.key('ArrowDown')
  await page.key('ArrowDown')
  check((await item()).startsWith('Clear sprites'), `ArrowDown skips the disabled row and the separator, got "${await item()}"`)
  await page.key('ArrowDown')
  check((await item()).startsWith('Rename'), 'ArrowDown wraps')
  await page.key('End')
  check((await item()).startsWith('Clear sprites'), 'End')
  await page.key('s')
  check((await item()).startsWith('Show grid'), 'typing a letter jumps to the item that starts with it')
  // Tab never wanders off with the menu open: it closes the menu and focus goes back.
  await page.key('Tab')
  await noLayer()
  equal(await result(), 'result: null', 'Tab closes a menu with null')
  check((await activeElement(page)).includes('kit-open-menu'), `after Tab focus is on the menu button, got ${await activeElement(page)}`)
  await openMenu()
  await page.key('s')
  check((await item()).startsWith('Show grid'), 'type-ahead from the top')
  equal(await active('[el.getAttribute("role"), el.getAttribute("aria-checked")]'), ['menuitemcheckbox', 'true'], 'a checkable item says so')
  await page.key('Enter')
  await noLayer()
  equal(await result(), 'result: "grid"', 'Enter chooses the item')
  check((await activeElement(page)).includes('kit-open-menu'), 'focus returns to the menu button')
  await openMenu()
  await page.key('Escape')
  await noLayer()
  equal(await result(), 'result: null', 'Escape closes a menu with null')
  await openMenu()
  await page.mouse(30, 300, { type: 'click' })
  await noLayer()
  equal(await result(), 'result: null', 'a click outside closes a menu')
  await openMenu()
  await page.click('.lt-menu [role^=menuitem]:nth-child(2)')
  await noLayer()
  equal(await result(), 'result: "duplicate"', 'clicking an item chooses it')
  const menuBox = async (scrollTo) => {
    await page.eval((block) => document.querySelector('#kit-open-menu').scrollIntoView({ block }), scrollTo)
    await openMenu()
    const box = await page.eval(() => {
      const rect = document.querySelector('.lt-menu').getBoundingClientRect()
      return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, h: innerHeight, w: innerWidth }
    })
    await page.key('Escape')
    await noLayer()
    return box
  }
  for (const where of ['start', 'end']) {
    const box = await menuBox(where)
    check(box.top >= 0 && box.bottom <= box.h && box.left >= 0 && box.right <= box.w, `with its button at the ${where} of the window the menu leaves the window: ${JSON.stringify(box)}`)
  }

  // ── toasts ─────────────────────────────────────────────────────────────────────
  await page.eval(() => document.querySelector('#kit-toast-info').scrollIntoView({ block: 'center' }))
  await page.click('#kit-toast-info')
  await page.click('#kit-toast-ok')
  await page.click('#kit-toast-error')
  await page.click('#kit-toast-action')
  await page.waitFor(`document.querySelectorAll('.lt-toast').length === 4`)
  const toasts = await page.eval(() => [...document.querySelectorAll('.lt-toast')].map((t) => ({ kind: t.dataset.kind, role: t.getAttribute('role'), text: t.querySelector('.lt-toast__text').textContent })))
  equal(toasts.map((t) => t.kind), ['info', 'ok', 'error', 'info'], 'toast kinds')
  equal(toasts[2].role, 'alert', 'an error toast is an alert')
  equal(toasts[0].role, 'status', 'other toasts are status messages')
  check(await page.eval(() => document.activeElement.id === 'kit-toast-action'), 'a toast must not take focus')
  await page.wait(SETTLE)
  await page.screenshot('out/ui/shell/state-toasts.png')
  await page.click('.lt-toast .lt-toast__action')
  await page.waitFor(`[...document.querySelectorAll('.lt-toast__text')].some((t) => t.textContent === 'Restored')`)
  await page.click('.lt-toast[data-kind=error] .lt-toast__close')
  await page.waitFor(`document.querySelector('.lt-toast[data-kind=error]') === null`, 2000)
  await page.waitFor(`document.querySelectorAll('.lt-toast[data-kind=info], .lt-toast[data-kind=ok]').length === 0`, 9000)

  // ── copyText: never throws, tells the truth ────────────────────────────────────
  equal(await page.eval(() => window.lantern.ui.copyText('hello from the kit').then((ok) => typeof ok)), 'boolean', 'copyText resolves to a boolean')
  await page.click('#kit-copy')
  await page.waitFor(`document.querySelector('.lt-toast') !== null`)
  const copyToast = await page.text('.lt-toast .lt-toast__text')
  check(copyToast === 'Copied' || copyToast.includes('not available'), `unexpected copy toast "${copyToast}"`)

  // ── canvases keep whole device pixels ──────────────────────────────────────────
  const canvases = await page.eval(() =>
    [...document.querySelectorAll('#kit-screen canvas.lt-pixel-canvas')].map((canvas) => {
      const rect = canvas.getBoundingClientRect()
      return { w: canvas.width, h: canvas.height, cssW: rect.width, cssH: rect.height, rendering: getComputedStyle(canvas).imageRendering }
    })
  )
  for (const c of canvases) {
    const scale = (c.cssW * devicePixelRatioOf(page)) / c.w
    check(Math.abs(scale - Math.round(scale)) < 0.01 && scale >= 1, `a ${c.w}×${c.h} canvas is shown ${c.cssW} px wide: scale ${scale} is not a whole number`)
    check(Math.abs(c.cssW / c.w - c.cssH / c.h) < 0.01, 'canvas pixels are square')
    equal(c.rendering, 'pixelated', 'canvas image-rendering')
  }
  const lit = await page.eval(() => {
    const screen = document.querySelector('#kit-screen .lt-screen[data-lit=true]')
    return { glow: getComputedStyle(screen).getPropertyValue('--glow').trim(), shadow: getComputedStyle(screen.querySelector('.lt-screen__bezel')).boxShadow }
  })
  check(/^\d+,?\s*\d+,?\s*\d+$/.test(lit.glow), `a lit screen sets --glow to an r, g, b triple, got "${lit.glow}"`)
  check(lit.shadow !== 'none', 'a lit screen glows')
  await page.eval(() => document.querySelector('#kit-screen canvas.kit-sheet').scrollIntoView({ block: 'center' }))
  const sample = await page.rect('#kit-screen canvas.kit-sheet')
  equal([sample.width, sample.height], [192, 192], 'a 32 × 32 canvas at 6× is 192 CSS px')
  await page.mouse(sample.x + 1, sample.y + 1)
  await page.waitFor(`document.querySelector('#kit-pixel-result').textContent.startsWith('pixel 0, 0 ')`, 2000)
  await page.mouse(sample.x + sample.width - 1, sample.y + sample.height - 1)
  await page.waitFor(`document.querySelector('#kit-pixel-result').textContent.startsWith('pixel 31, 31 ')`, 2000)
  await page.mouse(sample.x + 6 * 5 + 3, sample.y + 6 * 9 + 3)
  await page.waitFor(`document.querySelector('#kit-pixel-result').textContent.startsWith('pixel 5, 9 ')`, 2000)
  await page.click('#kit-screen [role=radiogroup][aria-label="Zoom"] [role=radio]:last-child')
  equal((await page.rect('#kit-screen canvas.kit-sheet')).width, 256, 'setScale(8) makes it 256 CSS px')

  console.log(`components: all checks passed (export status: "${status}", copy toast: "${copyToast}")`)
}

/** The harness viewport's device scale factor. */
function devicePixelRatioOf(page) {
  return page.viewport.scale || 1
}
