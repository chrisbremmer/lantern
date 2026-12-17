// Shared by the run-scripts in this folder (node scripts/browser.js run tests/ui/runtime/<name>.mjs).
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { decodePNG } from '../../../src/host/png.js'
import { rgbaHash } from '../../../web/lib/runtime/video.js'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
export const OUT = path.join(ROOT, 'out/ui/runtime')
export const PAGE = 'web/dev/runtime.html'

fs.mkdirSync(OUT, { recursive: true })

/** Throw with a readable message unless `condition` holds. */
export function check(condition, message) {
  if (!condition) throw new Error(`check failed: ${message}`)
}

export function equal(actual, expected, what) {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  if (a !== e) throw new Error(`check failed: ${what}: expected ${e}, got ${a}`)
}

const notes = []

/** Print a line of the report (and keep it for report()). */
export function note(text) {
  notes.push(text)
  console.log(text)
}

/** Write everything noted so far to out/ui/runtime/<name>.txt. */
export function report(name) {
  fs.writeFileSync(path.join(OUT, name + '.txt'), notes.join('\n') + '\n')
}

/** Open the test page and wait until its carts are built. */
export async function open(page) {
  await page.goto(PAGE)
  await page.waitFor('window.dev && (window.dev.ready || window.dev.error)', 15000)
  const error = await page.eval('dev.error')
  check(error === null, `the page failed to boot: ${error}`)
}

/** `node src/cli/lantern.js run <cart> --ticks n --shot n` → the PNG it wrote, decoded. */
export function cliShot(cart, ticks, name = 'cli') {
  const dir = path.join(OUT, name)
  fs.mkdirSync(dir, { recursive: true })
  const stdout = execFileSync(
    process.execPath,
    ['src/cli/lantern.js', 'run', cart, '--ticks', String(ticks), '--shot', String(ticks), '--out', dir, '--scale', '1', '--quiet'],
    { cwd: ROOT, encoding: 'utf8' }
  )
  const file = path.join(dir, `shot-${ticks}.png`)
  const png = decodePNG(new Uint8Array(fs.readFileSync(file)))
  check(png.width === 192 && png.height === 128, `the CLI wrote a ${png.width}×${png.height} PNG`)
  return { ...png, file, hash: rgbaHash(png.rgba), summary: stdout.trim().split('\n').pop() }
}

/** Decode a PNG the harness saved. */
export function readPNG(file) {
  return decodePNG(new Uint8Array(fs.readFileSync(file)))
}

/** Screenshot the page and return the path (so it can be looked at). */
export async function shot(page, name, options) {
  const file = path.join(OUT, name + '.png')
  await page.screenshot(file, options)
  return file
}

export const state = (page) => page.eval('dev.runtime.state')

/**
 * Evaluate in the page without the user gesture that `page.eval` grants, so that the
 * page cannot tell it from a script running on its own.
 */
export async function quietEval(page, expression) {
  const result = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: false })
  if (result.exceptionDetails) throw new Error(`quietEval: ${result.exceptionDetails.text}`)
  return result.result.value
}
