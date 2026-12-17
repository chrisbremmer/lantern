// Review: write a small game from an empty editor by typing, as a user would.
import { openStudio, studioState, modKey } from '../studio/helpers.mjs'

const OUT = 'out/ui/review-studio-code'

export default async (page) => {
  page.allowErrors()
  await page.size(1280, 800)
  await openStudio(page, '#studio')
  const mod = await modKey(page)
  await page.click('textarea')
  await page.key('a', { mods: [mod] })
  await page.key('Backspace')
  await page.wait(800)
  console.log('after clearing', JSON.stringify(await studioState(page)))
  await page.screenshot(`${OUT}/03-empty.png`)
  // Type as a person would: no leading indentation, rely on auto-indent.
  const lines = [
    'var x = 90',
    'fn update() {',
    'if btn(BTN_RIGHT) { x += 1 }',
    'if btn(BTN_LEFT) { x -= 1 }',
    '}',
    'fn draw() {',
    'clear(1)',
    'fill(x, 60, 8, 8, 10)',
    'print("HI", 4, 4, 7)',
    '}',
  ]
  await page.type('textarea', lines.join('\n'))
  await page.wait(900)
  const text = await page.eval(() => document.querySelector('textarea').value)
  console.log('TYPED TEXT:\n' + text)
  console.log(JSON.stringify(await studioState(page)))
  await page.screenshot(`${OUT}/04-typed.png`)
  // Introduce an error
  await page.type('textarea', '\nfn oops() { return y }')
  await page.wait(900)
  console.log(JSON.stringify(await studioState(page)))
  await page.screenshot(`${OUT}/05-error.png`)
  // Click the problem in the status column
  const probs = await page.eval(() => [...document.querySelectorAll('.studio-problem, .code-problem, [class*=problem]')].map((e) => e.className + ' :: ' + e.textContent.slice(0, 80)))
  console.log(JSON.stringify(probs, null, 1))
  // run
  await page.key('Enter', { mods: [mod] })
  await page.wait(800)
  console.log(JSON.stringify(await studioState(page)))
  await page.screenshot(`${OUT}/06-run-with-error.png`)
  // undo x several
  for (let i = 0; i < 3; i++) await page.key('z', { mods: [mod] })
  await page.wait(600)
  console.log('after 3 undo', JSON.stringify(await studioState(page)))
  console.log((await page.eval(() => document.querySelector('textarea').value)).slice(-120))
  await page.screenshot(`${OUT}/07-undo.png`)
}
