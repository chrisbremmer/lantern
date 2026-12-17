// Where does the running console allocate memory? Chrome's sampling heap profiler
// watches a few seconds of the heavy cart and the bytes are added up per function.
//   node scripts/browser.js run tests/ui/runtime/alloc.mjs
// It warms up for half a minute first: until V8 has optimised a function that runs only
// 60 times a second, every floating-point intermediate in it is a 12-byte heap number
// (about 250 bytes per tick across the runtime); after that the runtime's own per-tick
// code (runtime.js, runtime/*.js, input.js) allocates next to nothing. What remains is
// the machine's and the sound chip's own garbage and one Web Audio node per chunk.
import { check, note, report, open } from './lib.mjs'

const SECONDS = 5

export default async (page) => {
  await open(page)
  await page.eval('dev.load("heavy")')
  await page.click('#power-on')
  await page.waitFor('dev.runtime.stats.ticks > 1800', 60000) // warmed up, sound running
  // The page's own readout timer would only add noise.
  await page.eval('for (let i = 1; i < 1000; i++) clearInterval(i)')

  await page.send('HeapProfiler.enable')
  await page.send('HeapProfiler.startSampling', {
    samplingInterval: 512,
    includeObjectsCollectedByMajorGC: true,
    includeObjectsCollectedByMinorGC: true,
  })
  const before = await page.eval('({ ticks: dev.runtime.stats.ticks, chunks: dev.runtime.audio.stats.chunks })')
  await page.wait(SECONDS * 1000)
  const after = await page.eval('({ ticks: dev.runtime.stats.ticks, chunks: dev.runtime.audio.stats.chunks })')
  const { profile } = await page.send('HeapProfiler.stopSampling')
  const ticks = after.ticks - before.ticks

  /** bytes by "file:function" */
  const byFunction = new Map()
  const walk = (node) => {
    const file = node.callFrame.url.replace(/^.*\/(web|src)\//, '$1/') || '(browser)'
    const key = `${file}  ${node.callFrame.functionName || '(anonymous)'}`
    if (node.selfSize > 0) byFunction.set(key, (byFunction.get(key) ?? 0) + node.selfSize)
    for (const child of node.children ?? []) walk(child)
  }
  walk(profile.head)

  const rows = [...byFunction].sort((a, b) => b[1] - a[1])
  note(`allocation while the heavy cart runs: ${ticks} ticks, ${after.chunks - before.chunks} audio chunks in ${SECONDS} s (sampled, every 512 bytes)`)
  for (const [key, bytes] of rows.slice(0, 14)) note(`  ${String(Math.round(bytes / ticks)).padStart(7)} bytes/tick  ${key}`)

  const perTick = (pattern) => rows.filter(([key]) => pattern.test(key)).reduce((sum, [, bytes]) => sum + bytes, 0) / ticks
  const mine = perTick(/^web\/lib\/(runtime\.js|runtime\/|input\.js)/)
  const audio = perTick(/^web\/lib\/audio-out\.js/)
  const machine = perTick(/^src\/machine\//)
  note(`  totals per tick: runtime.js + runtime/*.js + input.js ${mine.toFixed(0)} bytes, audio-out.js ${audio.toFixed(0)} bytes, src/machine ${machine.toFixed(0)} bytes`)
  check(ticks > SECONDS * 30, `the console kept running (${ticks} ticks)`)
  check(mine < 128, `the runtime's own tick path allocates nothing to speak of (${mine.toFixed(1)} bytes per tick)`)
  check(audio < 512, `the audio queue allocates only its source node per chunk (${audio.toFixed(1)} bytes per tick)`)
  report('alloc')
}
