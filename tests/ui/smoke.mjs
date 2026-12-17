// The whole browser app in one walk, as a person would use it, on the real page:
//
//   1. the library, every game in it started in the player and fed keys
//   2. the player answering the keyboard (Hello Lantern's chime)
//   3. the studio: every tool tab; a sprite pixel, a map tile, a pattern note and a code
//      change made with real mouse and key events; the result run in the preview
//   4. the debugger: pause, step an instruction, step a frame, continue
//   5. the manual: every page, and "Try it" on an example
//   6. the component kit
//   7. the hosted-page reload: the claude.hot snapshot is taken and restored
//   8. a phone: library, player with its touch pad, the studio's "bigger screen" note, manual
//
// On every route it also checks the hosting rules that can only be seen at run time
// (docs/spec/08-web.md §1): every link is a plain "#name" route, every file the page
// loaded came from this server, and nothing scrolls sideways.
//
//   node scripts/browser.js run tests/ui/smoke.mjs
//
// The run fails on any console error, uncaught exception, failed request or native
// dialog (the harness's default). Screenshots: out/ui/smoke/*.png.

import fs from 'node:fs'
import { DEFAULT_PALETTE } from '../../src/spec/memory.js'

const OUT = 'out/ui/smoke'
const INDEX = JSON.parse(fs.readFileSync(new URL('../../games/index.json', import.meta.url), 'utf8'))
const rgb = (i) => DEFAULT_PALETTE[i].join(',')

function check(condition, message) {
  if (!condition) throw new Error(`smoke: ${message}`)
}
function equal(actual, expected, what) {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  if (a !== e) throw new Error(`smoke: ${what}: expected ${e}, got ${a}`)
}
function step(text) {
  console.log(`smoke: ${text}`)
}

/** Wait until the shell has mounted the view of a route. */
async function mounted(page, view) {
  await page.waitFor(`document.querySelector('#view')?.dataset.state === 'mounted' && document.querySelector('#view').dataset.view === '${view}'`, 10000)
  await page.frames(2)
}

/** Stop at once, and say where, if the page has logged an error since the last call. */
function noErrors(page, where) {
  const errors = page.errors()
  if (errors.length) throw new Error(`smoke: ${where}: the page logged errors:\n${errors.map((e) => `  ${e.type}: ${e.text} ${e.url ?? ''}:${e.line ?? ''}`).join('\n')}`)
}

/**
 * The run-time half of 08-web.md §1, checked on whatever is on screen: links are plain
 * "#name" routes the router knows (never a reserved name), every resource the page has
 * loaded is from this origin, nothing is an absolute "/" path, and the page does not
 * scroll sideways.
 */
async function hostingRules(page, where) {
  const found = await page.eval(async () => {
    const { parseRoute, isReservedName } = await import('./web/lib/router.js')
    const bad = []
    for (const a of document.querySelectorAll('a[href]')) {
      const href = a.getAttribute('href')
      if (!/^#[A-Za-z0-9-]+$/.test(href)) bad.push(`link "${href}" is not a plain #name`)
      else if (isReservedName(href.slice(1))) bad.push(`link "${href}" uses a name the host reserves`)
      else if (parseRoute(href).fallback) bad.push(`link "${href}" is not a route`)
    }
    for (const el of document.querySelectorAll('[src], link[href]')) {
      const value = el.getAttribute('src') ?? el.getAttribute('href')
      if (/^\/|^https?:/i.test(value)) bad.push(`<${el.tagName.toLowerCase()}> loads "${value}"`)
    }
    for (const entry of performance.getEntriesByType('resource')) {
      if (!entry.name.startsWith(location.origin + '/') && !/^(data|blob):/.test(entry.name)) bad.push(`loaded ${entry.name} from another host`)
    }
    if (!/^#[A-Za-z0-9-]*$/.test(location.hash)) bad.push(`the address has the hash "${location.hash}"`)
    if (location.search) bad.push(`the address has a query "${location.search}"`)
    const sideways = document.documentElement.scrollWidth - innerWidth
    if (sideways > 0) bad.push(`the page scrolls ${sideways} px sideways`)
    return bad
  })
  equal(found, [], `${where}: hosting rules`)
}

/** Count of pixels of the given 'r,g,b' colours on a canvas (bitmap coordinates). */
function countColours(page, selector, colours, region = null) {
  return page.eval(
    (sel, list, box) => {
      const canvas = document.querySelector(sel)
      const [x, y, w, h] = box ?? [0, 0, canvas.width, canvas.height]
      const { data } = canvas.getContext('2d').getImageData(x, y, w, h)
      const counts = Object.fromEntries(list.map((c) => [c, 0]))
      for (let i = 0; i < data.length; i += 4) {
        const key = `${data[i]},${data[i + 1]},${data[i + 2]}`
        if (key in counts) counts[key]++
      }
      return counts
    },
    selector,
    colours,
    region
  )
}

function canvasPixel(page, selector, x, y) {
  return page.eval((sel, px, py) => [...document.querySelector(sel).getContext('2d').getImageData(px, py, 1, 1).data].slice(0, 3).join(','), selector, x, y)
}

function distinctColours(page, selector) {
  return page.eval((sel) => {
    const canvas = document.querySelector(sel)
    const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
    const seen = new Set()
    for (let i = 0; i < data.length; i += 4) seen.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2])
    return seen.size
  }, selector)
}

const PLAYER_SCREEN = '.play-stage canvas'
const PREVIEW_SCREEN = '.studio-preview__canvas'

async function playState(page, state, timeout = 8000) {
  try {
    await page.waitFor(`document.querySelector('.play')?.dataset.state === '${state}'`, timeout)
  } catch {
    throw new Error(`smoke: the player should be "${state}" but is "${await page.eval(`document.querySelector('.play')?.dataset.state ?? 'not there'`)}"`)
  }
}

async function clearToasts(page) {
  await page.eval(() => {
    for (const close of document.querySelectorAll('.lt-toast__close')) close.click()
  })
  await page.waitFor(`document.querySelectorAll('.lt-toast').length === 0`, 3000)
}

async function openTool(page, id, ready) {
  await page.click(`.lt-tab[data-id=${id}]`)
  await page.waitFor(`document.querySelector('.studio-tool[data-tool=${id}]')?.dataset.state === 'ready' && (${ready})`, 10000)
  await page.frames(3)
  equal(await page.eval(() => [...document.querySelectorAll('.studio-tool')].filter((el) => !el.hidden).map((el) => el.dataset.tool)), [id], `only the ${id} tool is shown`)
}

// ──────────────────────────────────────────────────────────────────────────────────────

async function library(page) {
  step('library')
  await page.goto('#library')
  await mounted(page, 'library')
  await page.waitFor(`document.querySelectorAll('.library-cart[data-slug]').length === ${INDEX.length}`, 10000)
  const slugs = await page.eval(() => [...document.querySelectorAll('.library-cart[data-slug]')].map((el) => el.dataset.slug))
  equal([...slugs].sort(), INDEX.map((g) => g.slug).sort(), 'the library shows one cartridge per game in games/index.json')
  check(await page.exists('.library-cart--new'), 'there is a "New cart" card')
  // The posters near the top are drawn from the running games.
  // The posters on screen are drawn from the running games (lazily, so only those in view).
  const inView = `[...document.querySelectorAll('.library-cart[data-slug]')].every((el) => { const r = el.getBoundingClientRect(); return r.top > innerHeight || r.bottom < 0 || el.dataset.state === 'ready' })`
  await page.waitFor(inView, 60000)
  const firstPoster = `.library-cart[data-slug="${slugs[0]}"] canvas`
  check((await distinctColours(page, firstPoster)) > 2, `the first poster (${slugs[0]}) shows a picture`)
  await hostingRules(page, '#library')
  await page.screenshot(`${OUT}/01-library.png`)
  equal((await page.eval(() => window.__gated)).filter((g) => g.what.endsWith('AudioContext')), [], 'the library makes no sound and creates no AudioContext')
  noErrors(page, '#library')
}

async function everyGame(page) {
  for (const game of INDEX) {
    step(`play ${game.slug}`)
    await page.goto(`#play-${game.slug}`)
    await mounted(page, 'play')
    await playState(page, 'ready')
    await page.click('.play-power')
    await playState(page, 'running')
    // A little of everything on pad 1: START, then move and press both buttons.
    const presses = [['Enter', 6], ['ArrowRight', 20], ['z', 4], ['ArrowLeft', 10], ['x', 4], ['ArrowUp', 6], ['ArrowDown', 6], ['Enter', 6]]
    for (const [key, frames] of presses) {
      await page.keyDown(key)
      await page.frames(frames)
      await page.keyUp(key)
      await page.frames(2)
    }
    const state = await page.eval(`document.querySelector('.play').dataset.state`)
    check(state === 'running', `${game.slug}: the player is "${state}" after a few seconds of play, not running${state === 'fault' ? `: ${await page.text('.play-fault, .play')}` : ''}`)
    check((await distinctColours(page, PLAYER_SCREEN)) > 1, `${game.slug}: the screen shows something`)
    await hostingRules(page, `#play-${game.slug}`)
    await page.screenshot(`${OUT}/02-play-${game.slug}.png`)
    await onlyFromGestures(page, `#play-${game.slug}`)
    noErrors(page, `#play-${game.slug}`)
  }
}

async function playerKeys(page) {
  const contexts = (await onlyFromGestures(page, 'the games')).filter((g) => g.what.endsWith('AudioContext'))
  check(contexts.length >= 1, `powering on a game created an AudioContext from the click (${contexts.length})`)
  step('player: the keyboard reaches the game')
  await page.goto('#play-hello-lantern')
  await mounted(page, 'play')
  await playState(page, 'ready')
  await page.click('.play-power')
  await playState(page, 'running')
  equal(await page.eval(() => document.activeElement === document.querySelector('.play-stage canvas')), true, 'after power-on the keyboard belongs to the game')
  const lantern = rgb(6)
  const yellow = async () => (await countColours(page, PLAYER_SCREEN, [lantern], [0, 0, 192, 80]))[lantern]
  let quiet = 0
  for (let i = 0; i < 6; i++) {
    quiet = Math.max(quiet, await yellow())
    await page.frames(3)
  }
  await page.keyDown('z')
  await page.frames(4)
  await page.keyUp('z')
  let ring = 0
  for (let i = 0; i < 8; i++) {
    ring = Math.max(ring, await yellow())
    await page.frames(1)
  }
  check(ring > quiet + 15, `pressing Z (button A) draws Hello Lantern's chime ring: ${quiet} yellow pixels before, ${ring} after`)
  await page.click('.play-controls [aria-label="Pause"]')
  await playState(page, 'paused')
  await page.click('.play-paused')
  await playState(page, 'running')
  await page.screenshot(`${OUT}/03-player-keys.png`)
  noErrors(page, 'player keys')
}

// ── the studio ────────────────────────────────────────────────────────────────────────

const SMOKE_SPRITE = 4 // empty in Hello Lantern
const MAP_CELL = [2, 2] // drawn at (16, 16) by Hello Lantern's tiles(0, 0, 0, 0, 24, 16)
const C5 = 49

async function openStudio(page) {
  step('studio: open Hello Lantern')
  await page.goto('#studio-hello-lantern')
  await mounted(page, 'studio')
  await page.waitFor(`document.querySelector('.studio')?.dataset.state === 'ready' && document.querySelector('.studio-preview')?.dataset.build === 'ok'`, 10000)
  equal(await page.eval(() => [window.lantern.workspace.slug, window.lantern.workspace.dirty]), ['hello-lantern', false], 'the game is in the workspace, unedited')
  await hostingRules(page, '#studio-hello-lantern')
  await page.screenshot(`${OUT}/04-studio-code.png`)
}

async function editSprite(page) {
  step('studio: sprites')
  await openTool(page, 'sprites', `document.querySelector('.sprites-editor__canvas')?.dataset.cells`)
  await clearToasts(page)
  // Pick the sprite on the sheet navigator.
  await page.eval(() => document.querySelector('.sprites-sheet__canvas').scrollIntoView({ block: 'nearest' }))
  const sheet = await page.rect('.sprites-sheet__canvas')
  const cw = sheet.width / 16
  await page.mouse(sheet.x + ((SMOKE_SPRITE % 16) + 0.5) * cw, sheet.y + ((SMOKE_SPRITE >> 4) + 0.5) * cw, { type: 'click' })
  await page.waitFor(`document.querySelector('.sprites-flags__title')?.textContent === 'Sprite ${SMOKE_SPRITE}'`, 3000)
  // 1×1 view, pencil, colour 7 (flame), then a stroke along the top row.
  await page.eval(() => document.querySelector('.sprites-editor__canvas').focus())
  await page.key('1')
  await page.key('b')
  await page.click('.sprites-toolbox .lt-swatch[data-index="7"]')
  const box = await page.eval(() => {
    const c = document.querySelector('.sprites-editor__canvas')
    const r = c.getBoundingClientRect()
    return { left: r.left, top: r.top, cell: r.width / Number(c.dataset.cells), cells: Number(c.dataset.cells) }
  })
  equal(box.cells, 8, 'the editor shows one sprite')
  const at = (x, y) => [box.left + (x + 0.5) * box.cell, box.top + (y + 0.5) * box.cell]
  await page.mouse(...at(0, 0), { type: 'move' })
  await page.mouse(...at(0, 0), { type: 'down' })
  for (let x = 1; x < 8; x++) await page.mouse(...at(x, 0), { type: 'move' })
  await page.mouse(...at(7, 0), { type: 'up' })
  await page.frames(2)
  const row = await page.eval((n) => {
    const s = window.lantern.workspace.cart.sprites
    const x0 = (n % 16) * 8
    const y0 = (n >> 4) * 8
    let text = ''
    for (let x = 0; x < 8; x++) {
      const b = s[y0 * 64 + ((x0 + x) >> 1)]
      text += ((x0 + x) & 1 ? b >> 4 : b & 15).toString(16)
    }
    return text
  }, SMOKE_SPRITE)
  equal(row, '77777777', `a pencil stroke paints the top row of sprite ${SMOKE_SPRITE} in colour 7`)
  equal(await page.eval(() => window.lantern.workspace.dirty), true, 'the cart is now edited')
  await page.screenshot(`${OUT}/05-studio-sprites.png`)
  noErrors(page, 'sprites')
}

async function editMap(page) {
  step('studio: map')
  await openTool(page, 'map', `document.querySelector('.map-canvas')?.dataset.tile`)
  const pick = await page.eval((n) => {
    const r = document.querySelector('.map-sheet').getBoundingClientRect()
    return [r.left + ((n % 16) + 0.5) * (r.width / 16), r.top + (Math.floor(n / 16) + 0.5) * (r.height / 16)]
  }, SMOKE_SPRITE)
  await page.mouse(...pick, { type: 'click' })
  await page.frames(2)
  equal(await page.eval(() => document.querySelector('.map-tool').dataset.brush), SMOKE_SPRITE.toString(16).padStart(2, '0'), 'the sprite is picked as the brush')
  const cell = await page.eval(([cx, cy]) => {
    const canvas = document.querySelector('.map-canvas')
    const r = canvas.getBoundingClientRect()
    const tile = Number(canvas.dataset.tile)
    return [r.left + Number(canvas.dataset.originX) + (cx + 0.5) * tile, r.top + Number(canvas.dataset.originY) + (cy + 0.5) * tile]
  }, MAP_CELL)
  await page.mouse(...cell, { type: 'move' })
  await page.mouse(...cell, { type: 'down' })
  await page.mouse(...cell, { type: 'up' })
  await page.frames(2)
  equal(await page.eval(([x, y]) => window.lantern.workspace.cart.map[y * 128 + x], MAP_CELL), SMOKE_SPRITE, `a click stamps sprite ${SMOKE_SPRITE} at map cell ${MAP_CELL}`)
  await page.screenshot(`${OUT}/06-studio-map.png`)
  noErrors(page, 'map')
}

async function editSound(page) {
  step('studio: sound')
  await openTool(page, 'sound', `document.querySelector('.sound')`)
  await page.click('.sound-tabs .lt-tab[data-id=patterns]')
  await page.waitFor(`document.querySelector('.sound')?.dataset.area === 'patterns'`, 3000)
  await page.frames(2)
  const before = await page.eval(() => [...window.lantern.workspace.cart.audio.slice(0x80, 0x80 + 66)])
  // Row 3, note column, of pattern 0; Q is C-5 on the computer-keyboard piano.
  await page.click('.sound-tracker .sound-trow[data-row="3"] .sound-tcell[data-col="0"]')
  await page.key('KeyQ')
  await page.frames(2)
  const after = await page.eval(() => [...window.lantern.workspace.cart.audio.slice(0x80, 0x80 + 66)])
  equal(after[2 + 3 * 2], C5, 'Q enters C-5 on row 3 of pattern 0')
  check(before[2 + 3 * 2] !== C5, 'that row did not hold C-5 before')
  check(/C-5/.test(await page.text('.sound-tracker .sound-trow[data-row="3"]')), 'the tracker shows the note')
  await page.screenshot(`${OUT}/07-studio-sound.png`)
  await onlyFromGestures(page, 'sound')
  noErrors(page, 'sound')
}

async function editCodeAndRun(page) {
  step('studio: code, then run the result')
  await openTool(page, 'code', `document.querySelector('.code-line')`)
  // Select the "1" of "clear(1)" and type "2" over it: the background becomes dusk.
  const offset = await page.eval(() => document.querySelector('.code-input').value.indexOf('clear(1)') + 'clear('.length)
  check(offset > 10, 'the code has clear(1)')
  await page.eval((at) => {
    const ta = document.querySelector('.code-input')
    ta.focus()
    ta.setSelectionRange(at, at + 1)
  }, offset)
  await page.type(null, '2')
  // And on a new line after the last print(), draw the edited sprite in the corner.
  const end = await page.eval(() => {
    const value = document.querySelector('.code-input').value
    const at = value.indexOf('print("PRESS A TO CHIME", 48, 102, 4)')
    return at + 'print("PRESS A TO CHIME", 48, 102, 4)'.length
  })
  await page.eval((at) => {
    const ta = document.querySelector('.code-input')
    ta.setSelectionRange(at, at)
  }, end)
  await page.key('Enter')
  await page.eval((text) => document.execCommand('insertText', false, text), `sprite(${SMOKE_SPRITE}, 0, 120)`)
  await page.waitFor(`window.lantern.workspace.cart.code.includes('sprite(${SMOKE_SPRITE}, 0, 120)')`, 3000)
  const code = await page.eval(() => window.lantern.workspace.cart.code)
  check(code.includes('clear(2)') && !code.includes('clear(1)'), 'the code edit reached the cart')
  // The live check runs while typing; wait for it to say the code is fine.
  await page.waitFor(`document.querySelector('.studio-preview')?.dataset.build === 'ok'`, 5000)
  await page.screenshot(`${OUT}/08-studio-code-edited.png`)

  await page.click('.studio-preview [data-action=run]')
  await page.waitFor(`document.querySelector('.studio-preview').dataset.state === 'running'`, 5000)
  await page.frames(30)
  const dusk = rgb(2)
  const plum = rgb(1)
  const counts = await countColours(page, PREVIEW_SCREEN, [dusk, plum])
  check(counts[dusk] > 5000 && counts[plum] < 100, `the edited code runs: the ground is dusk, not plum (${JSON.stringify(counts)})`)
  equal(await canvasPixel(page, PREVIEW_SCREEN, 0, 120), rgb(7), 'the edited sprite is drawn at (0, 120) by the new line of code')
  equal(await canvasPixel(page, PREVIEW_SCREEN, MAP_CELL[0] * 8, MAP_CELL[1] * 8), rgb(7), 'the stamped map tile is drawn by tiles()')
  const built = await page.eval(() => {
    const r = window.lantern.workspace.build()
    return r.ok ? r.rom.audio?.[0x80 + 2 + 3 * 2] ?? null : 'not built'
  })
  check(built === null || built === C5, `the pattern note is in the built ROM (got ${built})`)
  await page.screenshot(`${OUT}/09-studio-running.png`)
  noErrors(page, 'code + run')
}

async function debuggerSteps(page) {
  step('studio: debug')
  await openTool(page, 'debug', `document.querySelector('.debug-source .debug-line')`)
  const debugState = () =>
    page.eval(() => {
      const root = document.querySelector('.debug')
      return { state: root.dataset.state, busy: root.dataset.busy, pc: root.debugTool?.session?.machine?.cpu.pc ?? null, current: root.querySelectorAll('.debug-disasm .debug-dis.is-current').length }
    })
  check((await debugState()).state === 'running', `the debugger sees the running console: ${JSON.stringify(await debugState())}`)
  await page.click('.debug [data-action=pause]')
  await page.waitFor(`document.querySelector('.debug').dataset.state === 'paused' && document.querySelector('.debug').dataset.busy === 'false'`, 4000)
  await page.frames(2)
  const paused = await debugState()
  equal(paused.current, 1, 'the current instruction is marked in the disassembly')
  await page.click('.debug [data-action=step-instruction]')
  await page.frames(2)
  const stepped = await debugState()
  check(stepped.pc !== paused.pc, `step instruction moves the pc (${paused.pc} → ${stepped.pc})`)
  // The cart counts ticks in its global t: one step-frame runs exactly one update().
  const ticks = () =>
    page.eval(() => {
      const session = document.querySelector('.debug').debugTool.session
      const g = session.program.values.byName.get('t')
      const ram = session.machine.ram
      return ram[g.addr] | (ram[g.addr + 1] << 8) | (ram[g.addr + 2] << 16) | (ram[g.addr + 3] << 24)
    })
  const settledPaused = `document.querySelector('.debug').dataset.state === 'paused' && document.querySelector('.debug').dataset.busy === 'false'`
  await page.click('.debug [data-action=step-frame]')
  await page.waitFor(settledPaused, 4000)
  await page.frames(2)
  const t1 = await ticks()
  await page.click('.debug [data-action=step-frame]')
  await page.waitFor(settledPaused, 4000)
  await page.frames(2)
  equal((await ticks()) - t1, 1, 'step frame runs one more update(): t goes up by one')
  await page.screenshot(`${OUT}/10-studio-debug.png`)
  await page.click('.debug [data-action=continue]')
  await page.waitFor(`document.querySelector('.debug').dataset.state === 'running'`, 4000)
  await page.click('.studio-preview [data-action=stop]')
  await page.waitFor(`document.querySelector('.studio-preview').dataset.state === 'off'`, 4000)
  noErrors(page, 'debug')
}

async function playWorkspace(page) {
  step('#play runs the edited workspace cart')
  await page.goto('#play')
  await mounted(page, 'play')
  await playState(page, 'ready')
  await page.click('.play-power')
  await playState(page, 'running')
  await page.frames(20)
  const dusk = rgb(2)
  check((await countColours(page, PLAYER_SCREEN, [dusk]))[dusk] > 5000, 'the player runs the edited cart, not the library copy')
  await hostingRules(page, '#play')
  await page.screenshot(`${OUT}/11-play-workspace.png`)
  noErrors(page, '#play')
}

// ── the manual ────────────────────────────────────────────────────────────────────────

async function manual(page) {
  step('manual: contents')
  await page.goto('#manual')
  await mounted(page, 'manual')
  await page.waitFor(`document.querySelector('.manual')?.dataset.state === 'ready'`, 10000)
  const pages = await page.eval(() => [...document.querySelectorAll('a.manual-nav__link')].map((a) => a.dataset.page))
  check(pages.length >= 6, `the manual lists its pages (${pages.length})`)
  await hostingRules(page, '#manual')
  await page.screenshot(`${OUT}/12-manual.png`)
  for (const id of pages) {
    step(`manual: ${id}`)
    await page.goto(`#manual-${id}`)
    await page.waitFor(`document.querySelector('.manual')?.dataset.state === 'ready' && document.querySelector('.manual').dataset.page === '${id}'`, 10000)
    await page.frames(2)
    check((await page.eval(() => document.querySelector('.manual-article')?.textContent.trim().length ?? 0)) > 200, `#manual-${id} has text`)
    await hostingRules(page, `#manual-${id}`)
    noErrors(page, `#manual-${id}`)
  }
  await page.goto('#manual-ref-graphics')
  await page.waitFor(`document.querySelector('.manual')?.dataset.page === 'ref-graphics'`, 10000)
  await page.frames(3)
  await page.screenshot(`${OUT}/13-manual-page.png`)

  // An address that is not a page gets a friendly note, not an error.
  await page.goto('#manual-no-such-page')
  await page.waitFor(`document.querySelector('.manual')?.dataset.page === 'missing'`, 10000)
  noErrors(page, '#manual-no-such-page')

  step('manual: search')
  await page.goto('#manual')
  await page.waitFor(`document.querySelector('.manual')?.dataset.state === 'ready'`, 10000)
  check(await page.exists('.manual input[type=search]'), 'the manual has a search box')
  await page.type('.manual input[type=search]', 'sprite')
  await page.waitFor(`document.querySelectorAll('.manual-results a.manual-result').length > 0`, 4000)
  await page.screenshot(`${OUT}/14-manual-search.png`)
  noErrors(page, 'manual search')

  step('manual: Try it')
  await page.goto('#manual-start')
  await page.waitFor(`document.querySelector('.manual')?.dataset.page === 'start'`, 10000)
  await page.frames(3)
  const snippet = await page.eval(() => document.querySelector('.manual-code[data-try] pre').textContent)
  await page.click('.manual-code[data-try] .manual-try')
  // The workspace holds our edited cart, so the manual asks before replacing it.
  await page.waitFor(`document.querySelector('.lt-dialog') !== null`, 4000)
  await page.wait(450)
  await page.screenshot(`${OUT}/15-manual-tryit-ask.png`)
  const answer = await page.eval(() => {
    const buttons = [...document.querySelectorAll('.lt-backdrop:not(.is-leaving) .lt-dialog__actions .lt-btn')]
    const yes = buttons.find((b) => /example/i.test(b.textContent))
    if (yes) yes.setAttribute('data-smoke-yes', '')
    return buttons.map((b) => b.textContent.trim())
  })
  check(answer.some((t) => /example/i.test(t)), `the dialog offers to open the example: ${JSON.stringify(answer)}`)
  await page.click('[data-smoke-yes]')
  await mounted(page, 'studio')
  await page.waitFor(`document.querySelector('.studio-preview')?.dataset.build === 'ok'`, 10000)
  equal(await page.eval(() => window.lantern.workspace.cart.code.trim()), snippet.trim(), 'Try it put the snippet into the studio')
  await page.click('.studio-preview [data-action=run]')
  await page.waitFor(`document.querySelector('.studio-preview').dataset.state === 'running'`, 5000)
  await page.frames(20)
  check((await distinctColours(page, PREVIEW_SCREEN)) > 1, 'the example runs and draws')
  await page.screenshot(`${OUT}/16-manual-tryit-studio.png`)
  await page.click('.studio-preview [data-action=stop]')
  noErrors(page, 'Try it')
}

async function kit(page) {
  step('kit')
  await page.goto('#kit')
  await mounted(page, 'kit')
  await hostingRules(page, '#kit')
  await page.screenshot(`${OUT}/17-kit.png`)
  noErrors(page, '#kit')
}

// ── the hosted page: claude.hot ───────────────────────────────────────────────────────

/**
 * Stand in for the hosting page: before the app loads, give it a `window.claude.hot`
 * whose `data` is what the previous page's snapshot returned (kept in sessionStorage
 * between the two documents, as the host would keep it).
 */
const HOT_HOST = `
  window.claude = { hot: {
    data: JSON.parse(sessionStorage.getItem('smoke.hot') || 'null'),
    snapshot(fn) { window.__hotSnapshot = fn },
  } }
`

async function hotReload(page) {
  step('claude.hot: snapshot and restore')
  const { identifier } = await page.send('Page.addScriptToEvaluateOnNewDocument', { source: HOT_HOST })
  try {
    // A hash change keeps the document; reload so the stand-in host is there before boot.
    await page.goto('#studio')
    await page.reload()
    await mounted(page, 'studio')
    equal(await page.eval(() => typeof window.__hotSnapshot), 'function', 'web/app.js registers a snapshot function with claude.hot')
    // Change the cart, take the snapshot, then make sure localStorage cannot be what restores it.
    await page.eval(() => {
      window.lantern.workspace.edit('code', 'Type', (cart) => {
        cart.code = '// hot reload\nfn draw() { clear(12) }\n'
      })
    })
    const snapshot = await page.eval(() => {
      const state = window.__hotSnapshot()
      sessionStorage.setItem('smoke.hot', JSON.stringify(state))
      return state
    })
    check(snapshot && typeof snapshot === 'object', 'the snapshot is an object')
    equal(snapshot.route, '#studio', 'the snapshot has the route')
    check(JSON.stringify(snapshot).includes('// hot reload'), 'the snapshot has the workspace cart text')
    check(JSON.stringify(snapshot).length < 200000, `the snapshot is small JSON (${JSON.stringify(snapshot).length} bytes)`)
    // Reload without a hash: the route and the cart must come back from claude.hot alone.
    await page.eval(() => {
      localStorage.clear()
      // Keep pagehide from saving a draft that would hide a broken hot restore.
      Object.defineProperty(window, 'localStorage', { get() { throw new Error('storage is off for this test') } })
    })
    await page.goto('index.html')
    await page.waitFor(`document.querySelector('#view')?.dataset.state === 'mounted'`, 10000)
    await page.frames(2)
    equal(await page.eval(() => location.hash), '#studio', 'the route came back from the snapshot')
    equal((await page.eval(() => window.lantern.workspace.cart.code)).trimEnd(), '// hot reload\nfn draw() { clear(12) }', 'the cart came back from the snapshot')
    await page.screenshot(`${OUT}/18-hot-restored.png`)
    noErrors(page, 'claude.hot')
  } finally {
    await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier })
    await page.eval(() => sessionStorage.removeItem('smoke.hot'))
  }
}

// ── a phone ───────────────────────────────────────────────────────────────────────────

async function phone(page) {
  step('phone: 390 × 844')
  await page.size(390, 844, { mobile: true })
  // Touch support is decided when a document is created: a new one, not a hash change.
  await page.goto('#library')
  await page.reload()
  await mounted(page, 'library')
  await page.waitFor(`[...document.querySelectorAll('.library-cart[data-slug]')].slice(0, 1).every((el) => el.dataset.state === 'ready')`, 30000)
  await hostingRules(page, 'phone #library')
  await page.screenshot(`${OUT}/19-phone-library.png`)

  await page.goto('#play-hello-lantern')
  await mounted(page, 'play')
  await playState(page, 'ready')
  await page.click('.play-power')
  await playState(page, 'running')
  check(await page.exists('.play-pad'), 'a phone gets the on-screen pad')
  await page.waitFor(`!document.querySelector('.play-flash')?.classList.contains('is-on')`, 4000).catch(() => {})
  await page.wait(600) // the power-on flash fades
  const screen = await page.rect(PLAYER_SCREEN)
  check(screen.width % 192 === 0 || Math.abs((screen.width * 128) / 192 - screen.height) < 1, `the screen keeps its shape (${screen.width} × ${screen.height})`)
  check(screen.x >= 0 && screen.x + screen.width <= 390, 'the screen fits across the phone')
  await hostingRules(page, 'phone #play-hello-lantern')
  await page.screenshot(`${OUT}/20-phone-play.png`)

  await page.goto('#studio')
  await page.waitFor(`document.querySelector('#view')?.dataset.state === 'mounted'`, 10000)
  check(await page.exists('.shell-small'), 'the studio says it needs a bigger screen')
  await hostingRules(page, 'phone #studio')
  await page.screenshot(`${OUT}/21-phone-studio.png`)

  await page.goto('#manual-start')
  await page.waitFor(`document.querySelector('.manual')?.dataset.page === 'start'`, 10000)
  await page.frames(3)
  await hostingRules(page, 'phone #manual-start')
  await page.screenshot(`${OUT}/22-phone-manual.png`)
  await onlyFromGestures(page, 'phone')
  noErrors(page, 'phone')
}

/**
 * Installed before every document: note each AudioContext the page creates, and whether
 * the person had just clicked or pressed a key (08-web.md §1: audio starts only from a
 * gesture). Fullscreen and pointer lock requests are noted the same way.
 */
const GESTURE_WATCH = `
  window.__gated = []
  const note = (what) => window.__gated.push({ what, active: navigator.userActivation?.isActive ?? null, hash: location.hash })
  for (const name of ['AudioContext', 'webkitAudioContext']) {
    const Original = window[name]
    if (typeof Original !== 'function') continue
    window[name] = class extends Original {
      constructor(...args) {
        note(name)
        super(...args)
      }
    }
  }
  for (const [proto, method] of [[Element.prototype, 'requestFullscreen'], [Element.prototype, 'requestPointerLock']]) {
    const original = proto[method]
    if (typeof original !== 'function') continue
    proto[method] = function (...args) {
      note(method)
      return original.apply(this, args)
    }
  }
`

/** Every AudioContext, fullscreen or pointer-lock request so far came from a gesture. */
async function onlyFromGestures(page, where) {
  const gated = await page.eval(() => window.__gated ?? [])
  const bad = gated.filter((g) => g.active === false)
  equal(bad, [], `${where}: audio, fullscreen or pointer lock started without a click or key press`)
  return gated
}

export default async (page) => {
  fs.mkdirSync(OUT, { recursive: true })
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: GESTURE_WATCH })
  await page.size(1280, 800)
  await library(page)
  await everyGame(page)
  await playerKeys(page)
  await openStudio(page)
  await editSprite(page)
  await editMap(page)
  await editSound(page)
  await editCodeAndRun(page)
  await debuggerSteps(page)
  await playWorkspace(page)
  await manual(page)
  await kit(page)
  await hotReload(page)
  await phone(page)
  step('done')
}
