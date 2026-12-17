// Run with:  node scripts/browser.js run tests/ui/workspace/default-base.mjs
//
// The app's own library (`library` from web/lib/library.js) fetches "./games/…"
// relative to index.html at the repository root. This opens the real index.html and
// checks that from there the default library finds the index and builds a game.
// It asserts only on the library module: the rest of the app may be mid-construction,
// so page errors from other modules do not fail this script.

export default async (page) => {
  page.allowErrors()
  await page.goto('index.html')

  const result = await page.eval(async () => {
    const { library } = await import('./web/lib/library.js')
    const entries = await library.index()
    const game = await library.game('hello-lantern')
    const fetched = performance
      .getEntriesByType('resource')
      .map((r) => new URL(r.name).pathname)
      .filter((p) => p.includes('/games/'))
    return {
      slugs: entries.map((e) => e.slug),
      problems: library.indexProblems,
      ok: game.ok,
      message: game.ok ? '' : game.message,
      title: game.ok ? game.rom.meta.title : null,
      codeBytes: game.ok ? game.rom.code.length : 0,
      fetched,
      origin: location.origin,
    }
  })

  if (!result.slugs.includes('hello-lantern')) throw new Error(`hello-lantern is not in the index: ${result.slugs.join(', ')}`)
  if (result.problems.length > 0) throw new Error(`the index has malformed entries: ${result.problems.join('; ')}`)
  if (!result.ok) throw new Error(`hello-lantern did not load: ${result.message}`)
  if (result.title !== 'Hello Lantern' || result.codeBytes === 0) throw new Error(`unexpected ROM: ${JSON.stringify(result)}`)
  for (const wanted of ['/games/index.json', '/games/hello-lantern.lantern']) {
    if (!result.fetched.includes(wanted)) throw new Error(`expected a request for ${wanted}; saw ${result.fetched.join(', ')}`)
  }
  console.log(`default library at ${result.origin}: ${result.slugs.length} game(s); hello-lantern built to ${result.codeBytes} bytes of code`)
}
