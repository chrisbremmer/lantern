// Review: a user debugs a running cart: a breakpoint on a source line, stepping, watches, continue.
import { OUT, check, equal, openStudioHooked, tool, setSource } from './helpers.mjs'

export const SOURCE = `struct Spark { x: fix, y: fix, alive: bool }

var sparks: Spark[3]
var score = 0
var speed = 1.5

fn bump(n: int) -> int {
  let m = n + 1
  return m
}

fn update() {
  score = bump(score)
  sparks[1].x += speed
  sparks[1].alive = true
}

fn draw() {
  clear(0)
  print(score, 2, 2, 7)
}
`

/** The debugger's visible state in one object. */
export function dbg(page) {
  return page.eval(() => {
    const q = (s) => document.querySelector(s)
    return {
      state: q('.debug')?.dataset.state,
      status: q('.debug-status__text')?.textContent,
      current: [...document.querySelectorAll('.debug-source .debug-line.is-current, .debug-source .is-current')].map((e) => e.dataset.line),
      bps: [...document.querySelectorAll('.debug-source .debug-line.has-bp, .debug-source .is-bp, .debug-source [data-bp]')].map((e) => e.dataset.line),
      enabled: [...document.querySelectorAll('.debug-toolbar button')].filter((b) => !b.disabled).map((b) => b.dataset.action),
    }
  })
}

const lineRow = (n) => `.debug-source .debug-line[data-line="${n}"]`

export default async (page) => {
  const log = []
  await openStudioHooked(page)
  await setSource(page, SOURCE)
  await page.wait(600)
  await tool(page, 'debug')
  log.push(['off', await dbg(page)])

  // Breakpoint on line 14 (score = bump(score)) before running, from the source gutter.
  await page.eval((s) => document.querySelector(s).scrollIntoView({ block: 'center' }), lineRow(14))
  await page.click(`${lineRow(14)} .debug-gutter`)
  await page.frames(2)
  log.push(['bp set', await dbg(page)])
  await page.screenshot(`${OUT}/30-debug-bp-set.png`)

  await page.click('.debug-btn[data-action=run]')
  await page.waitFor(`document.querySelector('.debug')?.dataset.state === 'paused'`, 5000)
  await page.frames(3)
  const paused = await dbg(page)
  log.push(['paused', paused])
  await page.screenshot(`${OUT}/31-debug-paused.png`)

  // Step to the next line: into the same function's next line (over calls).
  await page.click('.debug-btn[data-action=step-line]')
  await page.frames(3)
  log.push(['step line', await dbg(page)])
  // Step into bump via step-instruction until the current line is 8.
  await page.click('.debug-btn[data-action=step-line]')
  await page.frames(3)
  log.push(['step line 2', await dbg(page)])

  // Watch: type a global
  await page.eval(() => [...document.querySelectorAll('.debug .lt-tab')].find((t) => t.textContent.trim() === 'Watch').click()); console.log(await page.eval(() => [...document.querySelectorAll('.debug input')].map((i) => i.type + ':' + i.disabled + ':' + (i.offsetParent ? 'vis' : 'hid') + ':' + i.placeholder).join(' | ')))
  await page.type('.debug-panel--watch input, .debug-watch input', 'sparks\n')
  await page.frames(3)
  await page.type('.debug-panel--watch input, .debug-watch input', 'speed\n')
  await page.frames(3)
  log.push(['watch text', await page.eval(() => document.querySelector('.debug-panel--watch, .debug-watch')?.textContent.slice(0, 300))])
  await page.screenshot(`${OUT}/32-debug-watch.png`)

  // Continue: should stop at the same breakpoint on the next tick.
  await page.click('.debug-btn[data-action=continue]')
  await page.waitFor(`document.querySelector('.debug')?.dataset.state === 'paused'`, 5000)
  await page.frames(3)
  log.push(['continued', await dbg(page)])
  log.push(['watch text 2', await page.eval(() => document.querySelector('.debug-panel--watch, .debug-watch')?.textContent.slice(0, 300))])

  // Clear the breakpoint and continue: it runs.
  await page.click(`${lineRow(14)} .debug-gutter`)
  await page.click('.debug-btn[data-action=continue]')
  await page.frames(20)
  log.push(['running', await dbg(page)])
  await page.screenshot(`${OUT}/33-debug-running.png`)
  if (process.env.REVIEW_LOG) console.log(JSON.stringify(log))
}
