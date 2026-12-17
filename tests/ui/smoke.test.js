// Runs the whole-app smoke walk (tests/ui/smoke.mjs) in a real headless Chrome through
// scripts/browser.js. It fails on any failed check, console error, uncaught exception,
// failed request or native dialog in the page.
//
//   node --test tests/ui/smoke.test.js
//
// Screenshots land in out/ui/smoke/. Takes about 40 seconds.

import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function runScript(script, { timeout = 240 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(ROOT, 'scripts/browser.js'), 'run', script, '--timeout', String(timeout)], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    child.stdout.on('data', (chunk) => (output += chunk))
    child.stderr.on('data', (chunk) => (output += chunk))
    child.on('error', reject)
    child.on('close', (code) => resolve({ code, output }))
  })
}

test('the smoke walk through every route and studio tool passes with no console errors', { timeout: 300_000 }, async () => {
  const { code, output } = await runScript('tests/ui/smoke.mjs')
  assert.equal(code, 0, `node scripts/browser.js run tests/ui/smoke.mjs exited ${code}:\n${output}`)
  assert.match(output, /smoke: done/, `the walk did not reach its end:\n${output}`)
})
