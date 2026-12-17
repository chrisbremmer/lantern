// A newcomer follows the quick start literally: Try it, Run, change the text and run
// again, back to the manual, the next example, steer the lantern with the arrow keys,
// look at sprite 1, then follow "Where to go next".
//
//   node scripts/browser.js run tests/ui/review-manual/quickstart-walk.mjs --size 1280x800

import { DEFAULT_PALETTE } from '../../../src/spec/memory.js'

const OUT = 'out/ui/review-manual'
const check = (ok, message) => { if (!ok) throw new Error(message) }
const rgb = (i) => DEFAULT_PALETTE[i].join(',')

async function count(page, colour) {
  return page.eval((want) => {
    const c = document.querySelector('.studio-preview__canvas')
    const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height)
    let n = 0, minX = 999
    for (let i = 0; i < data.length; i += 4) {
      if (`${data[i]},${data[i + 1]},${data[i + 2]}` !== want) continue
      n++; minX = Math.min(minX, (i / 4) % c.width)
    }
    return { n, minX }
  }, rgb(colour))
}

const manualReady = (page, id) =>
  page.waitFor(`document.querySelector('.manual')?.dataset.state === 'ready' && document.querySelector('.manual').dataset.page === '${id}'`, 8000)

async function tryExample(page, title) {
  await page.eval((title) => {
    const fig = [...document.querySelectorAll('.manual-code[data-try]')].find((f) => f.querySelector('.manual-code__title')?.textContent === title)
    if (!fig) throw new Error(`no example called ${title}`)
    fig.scrollIntoView({ block: 'center' })
  }, title)
  await page.frames(3)
  const sel = await page.eval((title) => {
    const figs = [...document.querySelectorAll('.manual-code[data-try]')]
    const i = figs.findIndex((f) => f.querySelector('.manual-code__title')?.textContent === title)
    return `.manual-code[data-try]:nth-of-type(1)` && i
  }, title)
  await page.eval((i) => { window.__tryTarget = document.querySelectorAll('.manual-code[data-try] .manual-try')[i]; window.__tryTarget.id = 'review-try' }, sel)
  await page.click('#review-try')
  await page.frames(5)
  if (await page.exists('.lt-dialog')) {
    await page.eval(() => [...document.querySelectorAll('.lt-dialog button')].find((b) => b.textContent.trim() === 'Open the example').click())
  }
  await page.waitFor(`document.querySelector('#view')?.dataset.view === 'studio' && document.querySelector('textarea.code-input')`, 8000)
  await page.frames(5)
}

async function clickRun(page) {
  // A dialog that was just answered fades out over the page first.
  await page.waitFor(`!document.querySelector('.lt-backdrop')`, 5000)
  await page.eval(() => {
    const run = [...document.querySelectorAll('#view button')].find((b) => b.textContent.trim() === 'Run')
    run.id = 'review-run'
  })
  await page.click('#review-run')
  await page.frames(20)
}

export default async (page) => {
  await page.goto('#manual-start')
  await manualReady(page, 'start')

  // "Press Try it: the studio opens with this program in its code editor, ready to run."
  await tryExample(page, 'Hello, Lantern')
  await clickRun(page)
  check((await count(page, 6)).n > 30, 'Hello, Lantern: the text is on the screen after Run')
  // "Change the text, the numbers and the colours, and run it again with mod+enter."
  await page.click('textarea.code-input')
  await page.eval(() => {
    const ta = document.querySelector('textarea.code-input')
    const at = ta.value.indexOf('HELLO, LANTERN')
    ta.setSelectionRange(at, at + 'HELLO, LANTERN'.length)
  })
  await page.type(null, 'HI')
  await page.key('Enter', { mods: ['Meta'] })
  await page.frames(20)
  const changed = await count(page, 6)
  check(changed.n > 0 && changed.n < 60, `the shorter text is drawn after mod+Enter (${changed.n} yellow pixels)`)
  await page.screenshot(`${OUT}/qs-hello-changed.png`)

  // Back to the manual: the reader expects the page they were reading, not the contents.
  await page.eval(() => [...document.querySelectorAll('.shell-nav__link')].find((a) => a.textContent.trim() === 'Manual').id = 'review-nav-manual')
  await page.click('#review-nav-manual')
  await page.waitFor(`document.querySelector('.manual')?.dataset.state === 'ready'`, 8000)
  const back = await page.eval(() => location.hash)
  console.log('the Manual tab returns to', back)
  await page.frames(5)
  await page.screenshot(`${OUT}/qs-back-to-manual.png`)
  // The Manual tab opens the contents (#manual, as the spec says); they lead straight back.
  if (back !== '#manual-start') {
    const resume = await page.eval(() => document.querySelector('.manual-resume__link')?.getAttribute('href') ?? null)
    check(resume === '#manual-start', `the contents offer "Continue reading" back to the quick start (${resume})`)
    await page.click('.manual-resume__link')
    await manualReady(page, 'start')
  }

  // "A moving ball"
  await tryExample(page, 'A moving ball')
  await clickRun(page)
  const a = await count(page, 7)
  await page.frames(10)
  const b = await count(page, 7)
  check(a.n > 20 && b.minX !== a.minX, `the ball moves (${a.minX} → ${b.minX})`)

  // "Steer the lantern": Run, then press the arrow keys, as the page says.
  await page.goto('#manual-start')
  await manualReady(page, 'start')
  await tryExample(page, 'Steer the lantern')
  await clickRun(page)
  const before = await count(page, 6)
  await page.keyDown('ArrowLeft')
  await page.frames(30)
  await page.keyUp('ArrowLeft')
  await page.frames(3)
  const after = await count(page, 6)
  console.log('lantern left edge before/after holding left:', before.minX, after.minX)
  check(after.minX < before.minX - 20, `after pressing Run, the arrow keys steer the lantern (${before.minX} → ${after.minX})`)
  await page.screenshot(`${OUT}/qs-steer.png`)

  // "Open the Sprites tab in the studio to see it": sprite 1 is the lantern.
  await page.eval(() => [...document.querySelectorAll('#view .lt-tab')].find((t) => t.textContent.trim() === 'Sprites').click())
  await page.frames(6)
  check(await page.eval(() => document.querySelector('.sprites-sheet__canvas').getAttribute('aria-label').includes('sprite 1 selected')), 'sprite 1 is selected when the Sprites tab opens')
  await page.screenshot(`${OUT}/qs-sprites.png`)

  // "Where to go next" links.
  for (const [text, id] of [['tutorial', 'tutorial'], ['language guide', 'wick'], ['All built-ins', 'reference'], ['cheat sheet', 'cheatsheet']]) {
    await page.goto('#manual-start')
    await manualReady(page, 'start')
    await page.eval((text) => {
      const a = [...document.querySelectorAll('.manual-article a')].find((x) => x.textContent.trim() === text)
      a.id = 'review-link'
      a.scrollIntoView({ block: 'center' })
    }, text)
    await page.click('#review-link')
    await manualReady(page, id)
    const top = await page.eval(() => document.querySelector('.manual-main').scrollTop)
    check(top < 5, `following "${text}" opens ${id} at its top (scrollTop ${top})`)
  }
}
