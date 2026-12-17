// Screenshots of the tutorial passages the review rewrote (intro, steps 2, 4 and 7).
//   node scripts/browser.js run tests/ui/review-manual/tutorial-shots.mjs --size 1280x800
//   node scripts/browser.js run tests/ui/review-manual/tutorial-shots.mjs --size 390x844 --mobile -- phone
const OUT = 'out/ui/review-manual'
export default async (page, args = []) => {
  const tag = args.includes('phone') ? 'phone' : 'desk'
  await page.goto('#manual-tutorial')
  await page.waitFor(`document.querySelector('.manual')?.dataset.state === 'ready'`, 8000)
  const shots = [
    ['intro', () => [...document.querySelectorAll('.manual-article p')].find((p) => p.textContent.includes('let the editor do the'))],
    ['step2', () => [...document.querySelectorAll('.manual-article p')].find((p) => p.textContent.includes('keeps a lantern there'))],
    ['step4', () => [...document.querySelectorAll('.manual-article p')].find((p) => p.textContent.includes('Draw a firefly'))],
    ['step7', () => [...document.querySelectorAll('.manual-article p')].find((p) => p.textContent.includes('replace the cart'))],
  ]
  for (const [name, find] of shots) {
    const found = await page.eval(`(() => { const el = (${find.toString()})(); if (!el) return false; el.scrollIntoView({ block: 'start' }); document.querySelector('.manual-main').scrollTop -= 24; return true })()`)
    if (!found) throw new Error(`the ${name} passage is not on the page`)
    await page.frames(6)
    await page.screenshot(`${OUT}/${tag}-tut-${name}.png`)
  }
}
