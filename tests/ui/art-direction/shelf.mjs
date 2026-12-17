// A full shelf (run with --root on a make-root folder) at the three sizes.
//   node tests/ui/libplay/make-root.mjs out/ui/art-direction/root20 --count 20 --broken
//   node scripts/browser.js run tests/ui/art-direction/shelf.mjs --root out/ui/art-direction/root20
const OUT = 'out/ui/art-direction'
export default async (page) => {
  page.allowErrors()
  for (const [w, h, mobile] of [[1280, 800, false], [1680, 1000, false], [390, 844, true]]) {
    await page.size(w, h, mobile ? { mobile: true, scale: 2 } : {})
    await page.goto('#library')
    await page.waitFor(`document.querySelector('#view')?.dataset.state === 'mounted'`, 8000)
    await page.wait(2500)
    await page.eval(() => { document.querySelector('main').scrollTop = 420 })
    await page.wait(1500)
    await page.screenshot(`${OUT}/shelf-${mobile ? 'phone' : `${w}x${h}`}.png`)
  }
}
