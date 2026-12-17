// Run every library and player run-script, building the scratch shelves they need.
//
//   node tests/ui/libplay/all.mjs
//
// Needs Chrome (see docs/browser-harness.md). Screenshots and one .txt report per
// script land in out/ui/libplay/. Exits non-zero if any script fails.

import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const node = process.execPath

const SHELVES = [
  ['out/ui/libplay/root17', '--count', '17'],
  ['out/ui/libplay/root-broken', '--count', '2', '--broken'],
  ['out/ui/libplay/root-empty', '--empty'],
  ['out/ui/libplay/root-bad', '--bad-index'],
  ['out/ui/libplay/root-none', '--no-index'],
]

const RUNS = [
  ['library.mjs'],
  ['library.mjs', '--root', 'out/ui/libplay/root17'],
  ['library-broken.mjs', '--root', 'out/ui/libplay/root-broken'],
  ['library-broken.mjs', '--root', 'out/ui/libplay/root-empty'],
  ['library-broken.mjs', '--root', 'out/ui/libplay/root-bad'],
  ['library-broken.mjs', '--root', 'out/ui/libplay/root-none'],
  ['play.mjs'],
  ['phone.mjs'],
]

for (const shelf of SHELVES) {
  const made = spawnSync(node, ['tests/ui/libplay/make-root.mjs', ...shelf], { cwd: ROOT, stdio: 'inherit' })
  if (made.status !== 0) process.exit(made.status ?? 1)
}

const failed = []
for (const [script, ...args] of RUNS) {
  const label = [script, ...args].join(' ')
  console.log(`\n── ${label}`)
  const run = spawnSync(node, ['scripts/browser.js', 'run', `tests/ui/libplay/${script}`, ...args], { cwd: ROOT, stdio: 'inherit' })
  if (run.status !== 0) failed.push(label)
}

console.log(failed.length === 0 ? `\nall ${RUNS.length} run-scripts passed` : `\n${failed.length} of ${RUNS.length} run-scripts FAILED:\n  ${failed.join('\n  ')}`)
process.exit(failed.length === 0 ? 0 : 1)
