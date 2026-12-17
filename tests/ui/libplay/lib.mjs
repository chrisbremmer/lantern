// Shared by the run-scripts in this folder:
//
//   node scripts/browser.js run tests/ui/libplay/library.mjs [--root out/ui/libplay/root17]
//   node scripts/browser.js run tests/ui/libplay/play.mjs
//   node scripts/browser.js run tests/ui/libplay/phone.mjs
//
// Screenshots go to out/ui/libplay/ (not committed). Look at them.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
export const OUT = path.join(ROOT, 'out/ui/libplay')
fs.mkdirSync(OUT, { recursive: true })

export function check(condition, message) {
  if (!condition) throw new Error(`check failed: ${message}`)
}

export function equal(actual, expected, what) {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  if (a !== e) throw new Error(`check failed: ${what}: expected ${e}, got ${a}`)
}

const notes = []

/** Print a line of the report and keep it. */
export function note(text) {
  notes.push(text)
  console.log(text)
}

/** Write everything noted so far to out/ui/libplay/<name>.txt. */
export function report(name) {
  fs.writeFileSync(path.join(OUT, `${name}.txt`), notes.join('\n') + '\n')
}

export async function shot(page, name, options) {
  const file = path.join(OUT, `${name}.png`)
  await page.screenshot(file, options)
  return file
}

/** Wait until the shell has mounted `view`. */
export async function mounted(page, view) {
  await page.waitFor(`document.querySelector('#view')?.dataset.state === 'mounted' && document.querySelector('#view').dataset.view === '${view}'`, 10000)
  await page.frames(2)
}

/** Wait for the player to reach a state (data-state on .play). */
export async function playState(page, state, timeout = 8000) {
  try {
    await page.waitFor(`document.querySelector('.play')?.dataset.state === '${state}'`, timeout)
  } catch {
    throw new Error(`check failed: the player should be "${state}" but is "${await page.eval(`document.querySelector('.play')?.dataset.state ?? 'not there'`)}"`)
  }
}

/** The centre of an element, in viewport coordinates. */
export async function centre(page, selector) {
  const r = await page.rect(selector)
  return [r.x + r.width / 2, r.y + r.height / 2]
}

/** A hash of a canvas's pixels, computed in the page. */
export function canvasHash(page, selector) {
  return page.eval((sel) => {
    const canvas = document.querySelector(sel)
    const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
    let hash = 2166136261
    for (let i = 0; i < data.length; i++) hash = Math.imul(hash ^ data[i], 16777619)
    return hash >>> 0
  }, selector)
}

/** How many different colours a canvas shows. */
export function canvasColours(page, selector) {
  return page.eval((sel) => {
    const canvas = document.querySelector(sel)
    const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
    const seen = new Set()
    for (let i = 0; i < data.length; i += 4) seen.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2])
    return seen.size
  }, selector)
}

/** One pixel of a canvas as "r,g,b". */
export function pixel(page, selector, x, y) {
  return page.eval(
    (sel, px, py) => {
      const canvas = document.querySelector(sel)
      return [...canvas.getContext('2d').getImageData(px, py, 1, 1).data].slice(0, 3).join(',')
    },
    selector,
    x,
    y
  )
}

/** The player's screen. */
export const SCREEN = '.play-stage canvas'

export const LANTERN = '255,216,102'
export const PLUM = '43,33,64'
export const MOSS = '63,166,107'

/** Put a cart into the workspace (as the studio would) without leaving the page. */
export function loadWorkspace(page, text) {
  return page.eval((cart) => {
    window.lantern.workspace.load(cart)
  }, text)
}

/** Shows which of the seven buttons the machine sees, and a bar that grows with time. */
export const PADS_CART = `lantern cart v1
title: Pads
author: Test Bench

== code ==
var t = 0

fn update() {
  t += 1
}

fn draw() {
  clear(0)
  for b in 0..7 {
    let c = 1
    if held(b) { c = 6 }
    fill(b * 24 + 12, 8, 16, 16, c)
  }
  fill(0, 120, min(t / 4, 192), 8, 12)
  print(t, 4, 40, 5)
}
`

/** The x of the square for button b (0 LEFT, 1 RIGHT, 2 UP, 3 DOWN, 4 A, 5 B, 6 START) in PADS_CART. */
export const padSquare = (b) => [b * 24 + 20, 16]

/** The buttons PADS_CART shows as held, as bits, read from the screen. */
export async function heldOnScreen(page) {
  return page.eval((sel) => {
    const canvas = document.querySelector(sel)
    const ctx = canvas.getContext('2d')
    let bits = 0
    for (let b = 0; b < 7; b++) {
      const d = ctx.getImageData(b * 24 + 20, 16, 1, 1).data
      if (d[0] === 255 && d[1] === 216 && d[2] === 102) bits |= 1 << b
    }
    return bits
  }, SCREEN)
}

/** Wait until PADS_CART shows exactly these buttons. */
export async function waitHeld(page, bits, what) {
  const deadline = Date.now() + 3000
  let seen = -1
  while (Date.now() < deadline) {
    seen = await heldOnScreen(page)
    if (seen === bits) return
    await page.frames(2)
  }
  throw new Error(`check failed: ${what}: the game should see buttons ${bits}, it sees ${seen}`)
}

/** Counts down for a second and a half, then divides by zero inside a function called from update. */
export const FAULT_CART = `lantern cart v1
title: Countdown
author: Test Bench

== code ==
var left = 90
var zero = 0

fn share(n: int) -> int {
  return 100 / n
}

fn update() {
  left -= 1
  if left == 0 {
    left = share(zero)
  }
}

fn draw() {
  clear(13)
  print("DIVIDING BY ZERO IN", 39, 48, 5)
  print(1 + left / 60, 93, 64, 6)
}
`

/** Does not compile: two mistakes. */
export const BROKEN_CART = `lantern cart v1
title: Half Finished

== code ==
fn update() {
  wobble += 1
}

fn draw() {
  clear(1)
  print(nothing, 4, 4, 5)
}
`

/** Wait until no dialog (or its leaving backdrop) covers the page. */
export async function noDialog(page) {
  await page.waitFor(`!document.querySelector('.lt-backdrop')`, 3000)
}
