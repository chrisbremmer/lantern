// Helpers shared by the manual's run-scripts (node scripts/browser.js run tests/ui/manual/<name>.mjs).

/** Throw unless `condition` holds. */
export function check(condition, message) {
  if (!condition) throw new Error(message)
}

/** Throw unless the two values are the same JSON. */
export function equal(actual, expected, what) {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  if (a !== e) throw new Error(`${what}: expected ${e}, got ${a}`)
}

/** Open a manual address and wait until that page is on screen. */
export async function open(page, hash, expectPage) {
  await page.goto(hash)
  await page.waitFor(`document.querySelector('#view')?.dataset.state === 'mounted' && document.querySelector('#view').dataset.view === 'manual'`, 8000)
  await page.waitFor(`document.querySelector('.manual')?.dataset.state === 'ready'`, 8000)
  if (expectPage) await page.waitFor(`document.querySelector('.manual').dataset.page === '${expectPage}'`, 4000)
  await page.frames(3)
}

/** Wait until every example picture near the viewport has been drawn. */
export async function picturesDrawn(page) {
  await page.waitFor(() => {
    const main = document.querySelector('.manual-main').getBoundingClientRect()
    const near = [...document.querySelectorAll('.manual-shot')].filter((shot) => {
      const r = shot.getBoundingClientRect()
      return r.bottom > main.top - 200 && r.top < main.bottom + 200
    })
    return near.every((shot) => shot.dataset.state === 'ready')
  }, 15000)
  await page.frames(2)
}

/** Nothing in the reading column may stick out sideways (code and tables scroll inside their own box). */
export async function noSidewaysOverflow(page, what) {
  const result = await page.eval(() => {
    const main = document.querySelector('.manual-main')
    const frame = main.getBoundingClientRect()
    const wide = []
    for (const el of document.querySelectorAll('.manual-article > *, .manual-results > *')) {
      const r = el.getBoundingClientRect()
      if (r.width === 0) continue
      if (r.right > frame.right + 0.5 || r.left < frame.left - 0.5) wide.push(`${el.tagName.toLowerCase()}.${el.className} ${Math.round(r.left)}..${Math.round(r.right)}`)
    }
    return { scroll: main.scrollWidth, client: main.clientWidth, doc: document.documentElement.scrollWidth, win: innerWidth, wide }
  })
  check(result.wide.length === 0, `${what}: these stick out of the reading column (${Math.round(result.client)} px): ${result.wide.slice(0, 5).join('; ')}`)
  check(result.scroll <= result.client, `${what}: the reading column scrolls sideways (${result.scroll} > ${result.client})`)
  check(result.doc <= result.win, `${what}: the page scrolls sideways (${result.doc} > ${result.win})`)
}

/** Scroll the reading column so that the element is near the top, then let pictures draw. */
export async function scrollTo(page, selector) {
  await page.eval((sel) => {
    const el = document.querySelector(sel)
    if (!el) throw new Error(`nothing matches ${sel}`)
    el.scrollIntoView({ block: 'start' })
  }, selector)
  await page.frames(3)
}

export const OUT = 'out/ui/manual'
