// The manual's error card: "Try again" fetches the manual again, and recovers once the
// network is back (it used to keep showing "The manual did not open / Failed to fetch").
//
//   node scripts/browser.js run tests/ui/manual/retry.mjs
//
// Screenshots: out/ui/manual/retry-*.png.

function check(condition, message) {
  if (!condition) throw new Error(`manual retry: ${message}`)
}

export default async (page) => {
  page.allowErrors('text', /manual could not be loaded/)
  await page.size(1280, 800)
  await page.goto('#library')
  await page.waitFor(`document.querySelector('#view')?.dataset.state === 'mounted'`, 10000)

  // The network is down for the manual's files until window.__offline is cleared.
  await page.eval(() => {
    window.__offline = true
    window.__manualFetches = 0
    const realFetch = window.fetch.bind(window)
    window.fetch = (input, init) => {
      const url = String(input instanceof Request ? input.url : input)
      if (url.includes('/web/manual/')) {
        window.__manualFetches++
        if (window.__offline) return Promise.reject(new TypeError('Failed to fetch'))
      }
      return realFetch(input, init)
    }
  })

  await page.eval(() => (location.hash = '#manual-wick'))
  await page.waitFor(`document.querySelector('.manual')?.dataset.state === 'failed'`, 8000)
  const card = await page.eval(() => {
    const article = document.querySelector('.manual-article')
    return [article.textContent, ...[...article.querySelectorAll('[aria-label]')].map((el) => el.getAttribute('aria-label'))].join(' ')
  })
  check(card.includes('The manual did not open') && card.includes('Failed to fetch'), `the error card says "${card}"`)
  await page.screenshot('out/ui/manual/retry-failed.png')

  // Still offline: Try again fetches again and fails again.
  let before = await page.eval(() => window.__manualFetches)
  await page.click('.manual-retry')
  await page.waitFor(`document.querySelector('.manual')?.dataset.state === 'failed' && window.__manualFetches > ${before}`, 8000)
  check(await page.exists('.manual-retry'), 'the card is back with its Try again button')
  check((await page.eval(() => document.activeElement?.classList.contains('manual-retry'))) === true, 'focus stays on Try again after a second failure')

  // Back online: Try again opens the manual where the address points.
  await page.eval(() => (window.__offline = false))
  before = await page.eval(() => window.__manualFetches)
  await page.click('.manual-retry')
  await page.waitFor(`document.querySelector('.manual')?.dataset.state === 'ready'`, 8000)
  check((await page.eval(() => window.__manualFetches)) > before, 'Try again fetched the manual again')
  check(!(await page.exists('.manual-retry')), 'the error card has gone')
  const text = await page.text('.manual-article')
  check(!text.includes('did not open') && text.length > 200, 'the manual page is shown')
  check(await page.eval(() => location.hash === '#manual-wick'), 'the address is unchanged')
  await page.screenshot('out/ui/manual/retry-recovered.png')

  // And it stays loaded: another mount does not fetch again.
  before = await page.eval(() => window.__manualFetches)
  await page.eval(() => (location.hash = '#library'))
  await page.waitFor(`document.querySelector('#view')?.dataset.view === 'library' && document.querySelector('#view')?.dataset.state === 'mounted'`, 8000)
  await page.eval(() => (location.hash = '#manual'))
  await page.waitFor(`document.querySelector('.manual')?.dataset.state === 'ready'`, 8000)
  check((await page.eval(() => window.__manualFetches)) === before, 'the loaded manual is kept for the next visit')
}
