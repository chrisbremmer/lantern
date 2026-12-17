// Run with:  node scripts/browser.js run tests/ui/workspace/smoke.mjs
//
// Drives tests/ui/workspace/smoke.html in headless Chrome: the workspace and the
// library running on the browser's own module loader, fetch, events and localStorage.
// Screenshots go to out/ui/workspace/ — look at them.

export default async (page) => {
  await page.size(1280, 800)
  await page.goto('tests/ui/workspace/smoke.html')
  await page.waitFor('window.smoke?.ready === true', 20000)

  const smoke = await page.eval('window.smoke')
  if (smoke.failed.length > 0) throw new Error(`failed checks:\n  ${smoke.failed.join('\n  ')}`)
  if (smoke.checks.length < 20) throw new Error(`only ${smoke.checks.length} checks ran`)
  if (!smoke.entries.includes('hello-lantern')) throw new Error('hello-lantern is not in the index')

  // The first card is a library game at its poster tick: it must not be a blank screen.
  const colours = await page.eval(() => {
    const canvas = document.querySelector('.card canvas')
    const { data } = canvas.getContext('2d').getImageData(0, 0, 192, 128)
    const seen = new Set()
    for (let i = 0; i < data.length; i += 4) seen.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2])
    return seen.size
  })
  if (colours < 3) throw new Error(`the first poster shows only ${colours} colours`)

  // The edited cart's card must differ from the library's (the title text changed).
  const differs = await page.eval(() => {
    const cards = [...document.querySelectorAll('.card')]
    const edited = cards.find((c) => c.querySelector('h3').textContent.startsWith('Hello Browser'))
    const original = cards.find((c) => c.querySelector('h3').textContent === 'Hello Lantern')
    const a = original.querySelector('canvas').getContext('2d').getImageData(0, 0, 192, 128).data
    const b = edited.querySelector('canvas').getContext('2d').getImageData(0, 0, 192, 128).data
    let n = 0
    for (let i = 0; i < a.length; i += 4) if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) n++
    return n
  })
  if (differs === 0) throw new Error('the edited cart draws the same frame as the original')

  await page.screenshot('out/ui/workspace/smoke.png', { fullPage: true })

  // A reload must find nothing left behind in storage (the page clears its draft).
  const left = await page.eval('localStorage.getItem("lantern.draft")')
  if (left !== null) throw new Error('the smoke page left a draft in localStorage')

  // The library when games/ cannot be reached. The 404s for that directory are the
  // point of this step; anything else the page complained about is a failure.
  const before = page.errors()
  if (before.length > 0) throw new Error(`the page reported errors:\n  ${before.map((e) => e.text).join('\n  ')}`)
  await page.goto('tests/ui/workspace/smoke.html?missing')
  await page.waitFor('window.smoke?.ready === true', 20000)
  const second = await page.eval('window.smoke')
  if (second.failed.length > 0) throw new Error(`failed checks (missing library):\n  ${second.failed.join('\n  ')}`)
  if (!second.checks.some((c) => c.name === 'a missing index rejects with LibraryError')) throw new Error('the missing-library checks did not run')
  const unexpected = page.errors().filter((e) => !String(e.url).includes('no-such-directory/index.json'))
  if (unexpected.length > 0) throw new Error(`unexpected errors:\n  ${unexpected.map((e) => e.text).join('\n  ')}`)
  page.clearConsole()

  // On a phone-sized screen the same modules work (nothing here depends on the viewport).
  await page.size(390, 844, { mobile: true })
  await page.goto('tests/ui/workspace/smoke.html')
  await page.waitFor('window.smoke?.ready === true', 20000)
  const phone = await page.eval('window.smoke')
  if (phone.failed.length > 0) throw new Error(`failed checks (phone):\n  ${phone.failed.join('\n  ')}`)
  await page.screenshot('out/ui/workspace/smoke-phone.png', { fullPage: true })
}
