// Page script of tests/ui/workspace/smoke.html: exercises the workspace and the
// library with the browser's own fetch, module loader, events and localStorage, and
// leaves the outcome on `window.smoke` for tests/ui/workspace/smoke.mjs to assert on.

import { Workspace, saveDraft, restoreDraft, clearDraft, hasDraft, draftOf, applyDraft, newCartText } from '../../../web/lib/workspace.js'
import { Library, LibraryError } from '../../../web/lib/library.js'
import { Machine } from '../../../src/machine/machine.js'
import { parseInputScript } from '../../../src/host/input.js'

const smoke = { ready: false, checks: [], failed: [], entries: [] }
window.smoke = smoke

function check(name, ok, detail = '') {
  smoke.checks.push({ name, ok: Boolean(ok), detail: String(detail) })
  if (!ok) smoke.failed.push(detail ? `${name}: ${detail}` : name)
  const li = document.createElement('li')
  li.className = ok ? 'ok' : 'bad'
  li.textContent = ok || !detail ? name : `${name} — ${detail}`
  document.querySelector('#checks').append(li)
}

/** Draw a machine's presented frame on a 192 × 128 canvas. */
function paint(canvas, machine) {
  const image = new ImageData(192, 128)
  const { front, frontPalette } = machine
  for (let i = 0; i < front.length; i++) {
    const c = front[i] * 3
    image.data[i * 4] = frontPalette[c]
    image.data[i * 4 + 1] = frontPalette[c + 1]
    image.data[i * 4 + 2] = frontPalette[c + 2]
    image.data[i * 4 + 3] = 255
  }
  canvas.getContext('2d').putImageData(image, 0, 0)
}

function card({ title, meta, desc, failed }) {
  const el = document.createElement('div')
  el.className = failed ? 'card failed' : 'card'
  const canvas = document.createElement('canvas')
  canvas.width = 192
  canvas.height = 128
  const h3 = document.createElement('h3')
  h3.textContent = title
  const m = document.createElement('div')
  m.className = 'meta'
  m.textContent = meta
  const p = document.createElement('p')
  p.textContent = desc
  el.append(canvas, h3, m, p)
  document.querySelector('#shelf').append(el)
  return canvas
}

function runTo(rom, ticks, demo) {
  const machine = new Machine()
  machine.load(rom)
  const input = demo ? parseInputScript(demo) : null
  for (let t = 0; t < ticks; t++) {
    const pads = input ? input(t) : [0, 0]
    machine.tick(pads[0], pads[1])
  }
  return machine
}

async function main() {
  // The page is three folders below the repository root, so the games are at ../../../games/.
  const lib = new Library({ base: '../../../games/' })

  // --- library ---------------------------------------------------------------
  const entries = await lib.index()
  smoke.entries = entries.map((e) => e.slug)
  check('index.json loads and lists hello-lantern', entries.some((e) => e.slug === 'hello-lantern'), smoke.entries.join(', '))
  check('the index has no malformed entries', lib.indexProblems.length === 0, lib.indexProblems.join('; '))

  for (const entry of entries) {
    const game = await lib.game(entry.slug)
    if (!game.ok) {
      card({ title: entry.title, meta: `failed at stage "${game.stage}"`, desc: game.message, failed: true })
      check(`${entry.slug} loads and builds`, false, game.message)
      continue
    }
    const machine = runTo(game.rom, entry.poster, entry.demo)
    const canvas = card({ title: entry.title, meta: `${entry.genre || 'no genre'} · ${entry.author} · poster tick ${entry.poster}`, desc: entry.desc })
    paint(canvas, machine)
    check(`${entry.slug} loads, builds and reaches its poster tick`, machine.fault === null && new Set(machine.front).size > 1, machine.fault?.message ?? '')
  }

  const first = await lib.game('hello-lantern')
  check('a game is fetched and built once', (await lib.game('hello-lantern')) === first && lib.peek('hello-lantern') === first)
  const unknown = await lib.game('no-such-game')
  check('an unknown slug fails at stage "index" without throwing', unknown.ok === false && unknown.stage === 'index', unknown.message)

  // --- workspace -------------------------------------------------------------
  const ws = new Workspace()
  check('a new workspace holds the starter cart and builds', ws.cart.meta.title === 'Untitled' && ws.build().ok === true)
  {
    const machine = runTo(ws.build().rom, 90, '0:RIGHT 40:DOWN')
    paint(card({ title: 'New cart (the starter)', meta: 'Workspace.loadNew() · tick 90', desc: ws.cart.meta.desc }), machine)
    check('the starter cart runs', machine.fault === null)
  }

  const events = []
  for (const type of ['load', 'change', 'build']) ws.addEventListener(type, (e) => events.push([type, e.detail]))
  ws.load(first.cart, { slug: first.slug })
  check('load emits a CustomEvent with the slug', events.length === 1 && events[0][0] === 'load' && events[0][1].slug === 'hello-lantern')
  check('the workspace copies the library cart', ws.cart !== first.cart && ws.cart.sprites !== first.cart.sprites)
  const original = ws.toText()

  for (let i = 0; i < 20; i++) ws.edit('sprites', 'Pencil', (cart) => (cart.sprites[2048 + i * 3] = 0x5a), { merge: true })
  ws.breakMerge()
  ws.edit('code', 'Typing', (cart) => (cart.code = cart.code.replace('HELLO, LANTERN', 'HELLO, BROWSER')))
  ws.edit('meta', 'Rename', (cart) => (cart.meta.title = 'Hello Browser'))
  const changes = events.filter((e) => e[0] === 'change')
  check('edits emit change with section and label', changes.length === 22 && changes[0][1].section === 'sprites' && changes[0][1].label === 'Pencil' && changes[21][1].section === 'meta')
  check('dirty and canUndo follow', ws.dirty && ws.canUndo && !ws.canRedo && ws.undoLabel === 'Rename')

  const built = ws.build()
  check('build gives a ROM with the edits, cached until the next change', built.ok && built.rom.meta.title === 'Hello Browser' && ws.build() === built && events.filter((e) => e[0] === 'build').length === 2)
  {
    const machine = runTo(built.rom, first.entry.poster, first.entry.demo)
    paint(card({ title: 'Hello Browser (edited in the workspace)', meta: 'after 20 merged pencil edits, a code edit and a rename', desc: 'The title on screen and the sprite sheet were changed through Workspace.edit().' }), machine)
  }

  const edited = ws.toText()
  ws.undo()
  ws.undo()
  ws.undo()
  check('three undos take back the rename, the typing and the whole merged stroke', ws.toText() === original && !ws.dirty && !ws.canUndo && ws.canRedo, `canUndo=${ws.canUndo}`)
  ws.redo()
  ws.redo()
  ws.redo()
  check('three redos bring them back', ws.toText() === edited && ws.dirty)
  const rebuilt = ws.build()
  check('a change invalidates the build', rebuilt !== built && rebuilt.ok)

  ws.edit('code', 'Break', (cart) => (cart.code += '\nfn oops( {'))
  const broken = ws.build()
  check('a compile error comes back as diagnostics', broken.ok === false && broken.errors[0].stage === 'compile' && broken.errors[0].line > 0, JSON.stringify(broken.errors?.[0]))
  ws.undo()

  // --- drafts in the real localStorage ---------------------------------------
  let storage = null
  try {
    storage = window.localStorage
  } catch {
    storage = null
  }
  clearDraft(storage)
  check('there is no draft to begin with', hasDraft(storage) === false)
  const saved = saveDraft(ws, storage)
  check('saveDraft writes to localStorage', saved.ok === true && hasDraft(storage) && typeof storage.getItem('lantern.draft') === 'string', JSON.stringify(saved))
  const other = new Workspace()
  const restored = restoreDraft(other, storage)
  check('restoreDraft brings the cart, slug and dirty flag back', restored.ok && other.toText() === edited && other.slug === 'hello-lantern' && other.dirty === true, JSON.stringify(restored))
  const hot = JSON.parse(JSON.stringify(draftOf(ws)))
  const third = new Workspace()
  check('a draft survives JSON, as in the hot-reload snapshot', applyDraft(third, hot).ok && third.toText() === edited)
  check('clearDraft removes it', clearDraft(storage) === true && hasDraft(storage) === false && storage.getItem('lantern.draft') === null)
  check('missing storage is reported, not thrown', saveDraft(ws, undefined).ok === false && restoreDraft(ws, null).ok === false)

  check('newCartText is the starter', newCartText({ title: 'X' }).startsWith('lantern cart v1\ntitle: X\n'))

  // --- a library that is not there (asked for by the run-script with ?missing) -
  if (location.search === '?missing') {
    const nowhere = new Library({ base: './no-such-directory/' })
    let error = null
    try {
      await nowhere.index()
    } catch (e) {
      error = e
    }
    check('a missing index rejects with LibraryError', error instanceof LibraryError, String(error))
    const game = await nowhere.game('hello-lantern')
    check('and its games fail at stage "index"', game.ok === false && game.stage === 'index', game.message)
  }
}

main()
  .catch((error) => check('the smoke test ran to the end', false, error?.stack ?? String(error)))
  .finally(() => {
    smoke.ready = true
  })
