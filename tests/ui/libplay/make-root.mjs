// Build a scratch copy of the site with a different shelf, for the library run-scripts:
//
//   node tests/ui/libplay/make-root.mjs out/ui/libplay/root17 --count 17 --broken
//   node scripts/browser.js run tests/ui/libplay/library.mjs --root out/ui/libplay/root17
//
// The scratch root links to the real web/, src/ and index.html and gets its own games/
// folder: `--count N` variations of the demo cart (different titles, authors, colours,
// poster ticks and description lengths), and with `--broken` three more that go wrong
// in different ways (does not compile, faults before its poster, file missing).
// Everything lands under out/, which is not committed.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { entryFromCart, formatIndex } from '../../../web/lib/library/entry.js'
import { parseCart } from '../../../src/cart/text.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')

const NAMES = [
  ['Glow Worm', 'Ada Okafor', 'Arcade', 'Eat the fireflies, grow a tail, do not bite it.'],
  ['Moth', 'J. Verne', 'Puzzle', 'Push the lamps until every moth has a light of its own. Forty rooms, and the last ten are cruel.'],
  ['Cinder Run', 'Lantern', 'Platformer', 'Run.'],
  ['The Lamplighter of Ashgrove Lane', 'M. Castellanos-Whitfield', 'Adventure', 'Light every lamp on the lane before the fog comes in.'],
  ['Tide', 'K', 'Shooter', 'Waves of crabs. One harpoon.'],
  ['Ember & Ash', 'Two Candles', 'Co-op', 'Two players carry one flame through the dark. Pad 2 joins with START.'],
  ['Deep Teal', '', 'Exploration', 'Dive.'],
  ['Wickwork', 'Lantern', 'Tool', 'A tiny tracker for the four voices of the sound chip, written in Wick itself.'],
  ['Nightshift', 'R. Banerjee', 'Strategy', 'Keep the lighthouse lit until morning.'],
  ['Paper Kites', 'Ilse', 'Arcade', ''],
  ['Bark', 'Old Dog Games', 'Platformer', 'A dog, a stick, sixty-four screens of forest.'],
  ['Plum Jam', 'Lantern', 'Puzzle', 'Match three plums. You know how this goes.'],
  ['Sky Ferry', 'N. Aalto', 'Simulation', 'Carry passengers between the floating islands without spilling their tea.'],
  ['Ice Road', 'Lantern', 'Racing', 'Slide.'],
  ['Clay', 'Pot & Kettle', 'Sandbox', 'Dig, pile, fire. Make a pot.'],
  ['Moss Garden', 'Lantern', 'Idle', 'It grows while you are away.'],
  ['Hello Again', 'Lantern', 'Demo', 'The demo, once more, in another colour.'],
  ['Ninth Lantern', 'Lantern', 'Demo', 'Nine of them.'],
  ['Wine Dark Sea', 'Homer', 'Adventure', 'A long way home.'],
  ['Flame Tag', 'Lantern', 'Party', 'You are it.'],
]

const slugOf = (title) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

function usage(message) {
  if (message) console.error(`make-root: ${message}`)
  console.error('usage: node tests/ui/libplay/make-root.mjs <dir under out/> [--count N] [--broken] [--empty] [--bad-index] [--no-index]')
  process.exit(2)
}

const args = process.argv.slice(2)
const target = args.find((arg) => !arg.startsWith('--'))
if (!target) usage('name the folder to build')
const flag = (name) => args.includes(`--${name}`)
const value = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : fallback
}
const count = Number(value('count', '1'))
if (!Number.isInteger(count) || count < 0 || count > NAMES.length) usage(`--count must be 0 to ${NAMES.length}`)

const dir = path.resolve(ROOT, target)
if (!dir.startsWith(path.join(ROOT, 'out') + path.sep)) usage('the folder must be under out/ (it is not committed)')

fs.rmSync(dir, { recursive: true, force: true })
fs.mkdirSync(path.join(dir, 'games'), { recursive: true })
for (const name of ['web', 'src', 'index.html']) fs.symlinkSync(path.join(ROOT, name), path.join(dir, name))

const demo = fs.readFileSync(path.join(ROOT, 'games/hello-lantern.lantern'), 'utf8')

/** The demo cart with another header and another sky. */
function variant(i) {
  const [title, author, genre, desc] = NAMES[i]
  const sky = [1, 13, 9, 10, 2, 0, 14, 12][i % 8]
  const poster = [34, 120, 2, 240, 75, 600][i % 6]
  let text = demo
    .replace(/^title: .*$/m, `title: ${title}`)
    .replace(/^author: .*$/m, author ? `author: ${author}` : 'author:')
    .replace(/^desc: .*$/m, desc ? `desc: ${desc}` : 'desc:')
    .replace(/^genre: .*$/m, `genre: ${genre}`)
    .replace(/^poster: .*$/m, `poster: ${poster}`)
    .replace('clear(1) ', `clear(${sky})`)
    .replace('"HELLO, LANTERN"', JSON.stringify(title.toUpperCase().slice(0, 14)))
  if (text === demo) throw new Error('the demo cart no longer has the lines this script rewrites')
  return { file: `${slugOf(title)}.lantern`, text }
}

const carts = []
if (count === 1) carts.push({ file: 'hello-lantern.lantern', text: demo })
else for (let i = 0; i < count; i++) carts.push(variant(i))

if (flag('broken')) {
  carts.push({
    file: 'does-not-compile.lantern',
    text: demo.replace(/^title: .*$/m, 'title: Does Not Compile').replace('t += 1', 't += wobble'),
  })
  carts.push({
    file: 'early-fault.lantern',
    text: demo
      .replace(/^title: .*$/m, 'title: Early Fault')
      .replace(/^poster: .*$/m, 'poster: 120')
      .replace('t += 1', 't += 1\n  if t == 20 { t = t / (glow - glow) }'),
  })
  carts.push({ file: 'gone-missing.lantern', text: demo.replace(/^title: .*$/m, 'title: Gone Missing'), missing: true })
}

const entries = []
for (const cart of carts) {
  const parsed = parseCart(cart.text)
  if (!parsed.ok) throw new Error(`${cart.file} does not parse: ${parsed.errors[0].message}`)
  const { entry, errors } = entryFromCart(cart.file, parsed.cart.meta)
  if (!entry) throw new Error(`${cart.file}: ${errors.join('; ')}`)
  entries.push(entry)
  if (!cart.missing) fs.writeFileSync(path.join(dir, 'games', cart.file), cart.text)
}

if (flag('bad-index')) fs.writeFileSync(path.join(dir, 'games/index.json'), '{ this is not json')
else if (!flag('no-index')) fs.writeFileSync(path.join(dir, 'games/index.json'), flag('empty') ? '[]\n' : formatIndex(entries))

const what = flag('bad-index')
  ? 'an index that is not JSON'
  : flag('no-index')
    ? 'no index at all'
    : flag('empty')
      ? 'an empty shelf'
      : `${entries.length} game${entries.length === 1 ? '' : 's'}${flag('broken') ? ' (three of them broken)' : ''}`
console.log(`make-root: ${path.relative(ROOT, dir)} has ${what}`)
