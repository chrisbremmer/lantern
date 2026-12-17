import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { parseCart, serializeCart, emptyCart } from '../../../../src/cart/text.js'
import { buildCart } from '../../../../src/cart/build.js'
import { Machine } from '../../../../src/machine/machine.js'
import {
  Workspace,
  CartLoadError,
  WorkspaceEditError,
  SECTIONS,
  HISTORY_LIMIT,
  newCartText,
} from '../../../../web/lib/workspace.js'

const read = (path) => fs.readFileSync(new URL(`../../../../${path}`, import.meta.url), 'utf8')
const HELLO = read('examples/hello.lantern')
const HELLO_LANTERN = read('games/hello-lantern.lantern')

/** A deep copy of the cart's state, for comparing before and after. */
function snapshot(ws) {
  const c = ws.cart
  return {
    meta: Object.entries(c.meta),
    code: c.code,
    sprites: [...c.sprites],
    flags: [...c.flags],
    map: [...c.map],
    audio: [...c.audio],
  }
}

/** Record the events a workspace emits. */
function listen(ws) {
  const events = []
  ws.addEventListener('load', (e) => events.push(['load', e.detail]))
  ws.addEventListener('change', (e) => events.push(['change', e.detail]))
  ws.addEventListener('build', (e) => events.push(['build', e.detail]))
  return events
}

/** A workspace on the hello cart with a clock the test controls. */
function fresh(opts = {}) {
  const clock = { t: 1000 }
  const ws = new Workspace({ cart: HELLO, now: () => clock.t, ...opts })
  return { ws, clock, events: listen(ws) }
}

/** One valid change per section. */
const EDITS = {
  code: (cart) => {
    cart.code += '\n// one more line'
  },
  sprites: (cart) => {
    cart.sprites[0] = 0x6a
    cart.sprites.fill(0x77, 4000, 4100)
  },
  flags: (cart) => {
    cart.flags[200] = 0x81
  },
  map: (cart) => {
    cart.map[0] = 5
    cart.map[8191] = 9
  },
  audio: (cart) => {
    cart.audio[1] = 40 // instrument 0: attack
  },
  meta: (cart) => {
    cart.meta.title = 'Renamed'
    cart.meta.genre = 'Demo'
  },
}

describe('a new workspace', () => {
  test('starts on the starter cart, clean, with no history', () => {
    const ws = new Workspace()
    assert.equal(ws.cart.meta.title, 'Untitled')
    assert.equal(ws.slug, null)
    assert.equal(ws.dirty, false)
    assert.equal(ws.canUndo, false)
    assert.equal(ws.canRedo, false)
    assert.equal(ws.undoLabel, null)
    assert.equal(ws.redoLabel, null)
    assert.equal(ws.undo(), false)
    assert.equal(ws.redo(), false)
    assert.equal(ws.build().ok, true)
    assert.deepEqual(ws.cart, parseCart(newCartText()).cart)
  })

  test('can start on a given cart and slug', () => {
    const ws = new Workspace({ cart: HELLO, slug: 'hello' })
    assert.equal(ws.cart.meta.title, 'Hello Lantern')
    assert.equal(ws.slug, 'hello')
  })

  test('refuses a history limit that is not a positive whole number', () => {
    assert.throws(() => new Workspace({ historyLimit: 0 }), RangeError)
    assert.throws(() => new Workspace({ historyLimit: 2.5 }), RangeError)
    assert.equal(HISTORY_LIMIT, 200)
  })

  test('is an EventTarget whose cart cannot be reassigned', () => {
    const ws = new Workspace()
    assert.ok(ws instanceof EventTarget)
    assert.throws(() => {
      ws.cart = emptyCart()
    }, TypeError)
  })
})

describe('load', () => {
  test('replaces the cart from text, sets the slug, clears history and emits load', () => {
    const { ws, events } = fresh()
    ws.edit('code', 'Type', EDITS.code)
    ws.undo()
    ws.edit('flags', 'Flag', EDITS.flags)
    events.length = 0

    const result = ws.load(HELLO_LANTERN, { slug: 'hello-lantern' })
    assert.deepEqual(result, { warnings: [] })
    assert.equal(ws.cart.meta.genre, 'Demo')
    assert.equal(ws.slug, 'hello-lantern')
    assert.equal(ws.dirty, false)
    assert.equal(ws.canUndo, false)
    assert.equal(ws.canRedo, false)
    assert.deepEqual(events, [['load', { slug: 'hello-lantern' }]])

    ws.load(HELLO)
    assert.equal(ws.slug, null)
  })

  test('takes a cart object and keeps its own copy', () => {
    const { ws } = fresh()
    const cart = parseCart(HELLO_LANTERN).cart
    ws.load(cart, { slug: 'x' })
    assert.notEqual(ws.cart, cart)
    assert.deepEqual(ws.cart, cart)
    ws.edit('sprites', 'Paint', (c) => c.sprites.fill(3))
    ws.edit('meta', 'Rename', (c) => (c.meta.title = 'Mine'))
    assert.equal(cart.sprites[0], 0)
    assert.equal(cart.meta.title, 'Hello Lantern')
    cart.map[0] = 77
    assert.equal(ws.cart.map[0], 0)
  })

  test('a cart object with missing standard keys gets them', () => {
    const { ws } = fresh()
    const cart = emptyCart()
    cart.meta = { genre: 'Odd' }
    ws.load(cart)
    assert.deepEqual(Object.entries(ws.cart.meta), [['title', ''], ['author', ''], ['desc', ''], ['genre', 'Odd']])
  })

  test('throws CartLoadError for text that is not a cart and leaves everything as it was', () => {
    const { ws, events } = fresh()
    ws.edit('code', 'Type', EDITS.code)
    const before = snapshot(ws)
    events.length = 0

    assert.throws(
      () => ws.load('not a cart\nat all'),
      (e) => e instanceof CartLoadError && e.errors.length > 0 && e.errors[0].line === 1 && /not a cart Lantern can load/.test(e.message)
    )
    assert.throws(() => ws.load('lantern cart v1\n== sprites ==\n# 1\nzz\n'), CartLoadError)
    assert.throws(() => ws.load({ meta: {}, code: 5 }), CartLoadError)
    assert.throws(() => ws.load(null), CartLoadError)
    assert.throws(() => ws.load(new Uint8Array(4)), CartLoadError)

    assert.deepEqual(snapshot(ws), before)
    assert.equal(ws.canUndo, true)
    assert.equal(ws.dirty, true)
    assert.deepEqual(events, [])
  })

  test('reports parse warnings', () => {
    const { ws } = fresh()
    const twice = 'lantern cart v1\n== code ==\n== sprites ==\n# 1\n' + '11111111\n'.repeat(8) + '# 1\n' + '22222222\n'.repeat(8)
    const parsed = parseCart(twice)
    assert.equal(parsed.ok, true)
    assert.ok(parsed.warnings.length > 0, 'the fixture should produce a warning')
    assert.deepEqual(ws.load(twice).warnings, parsed.warnings)
  })

  test('dirty: true marks the loaded cart as already edited', () => {
    const { ws } = fresh()
    ws.load(HELLO, { dirty: true })
    assert.equal(ws.dirty, true)
    assert.equal(ws.canUndo, false)
  })

  test('loadNew loads the starter cart with the given title', () => {
    const { ws, events } = fresh()
    ws.loadNew({ title: 'My Game', author: 'Me' })
    assert.equal(ws.cart.meta.title, 'My Game')
    assert.equal(ws.cart.meta.author, 'Me')
    assert.equal(ws.slug, null)
    assert.equal(ws.dirty, false)
    assert.equal(events.at(-1)[0], 'load')
    assert.equal(ws.build().ok, true)
  })
})

describe('edit, undo and redo', () => {
  for (const section of SECTIONS) {
    test(`${section}: an edit is one step that undo takes back exactly and redo applies again`, () => {
      const { ws, events } = fresh()
      const refs = { cart: ws.cart, sprites: ws.cart.sprites, flags: ws.cart.flags, map: ws.cart.map, audio: ws.cart.audio, meta: ws.cart.meta }
      const original = snapshot(ws)
      const originalText = ws.toText()

      assert.equal(ws.edit(section, `Change ${section}`, EDITS[section]), true)
      const edited = snapshot(ws)
      const editedText = ws.toText()
      assert.notDeepEqual(edited, original)
      for (const other of SECTIONS) {
        if (other !== section) assert.deepEqual(edited[other], original[other], `${other} must not change`)
      }
      assert.equal(ws.dirty, true)
      assert.equal(ws.canUndo, true)
      assert.equal(ws.canRedo, false)
      assert.equal(ws.undoLabel, `Change ${section}`)
      assert.deepEqual(events, [['change', { section, label: `Change ${section}`, kind: 'edit', sections: [section] }]])

      assert.equal(ws.undo(), true)
      assert.deepEqual(snapshot(ws), original)
      assert.equal(ws.toText(), originalText)
      assert.equal(ws.dirty, false)
      assert.equal(ws.canUndo, false)
      assert.equal(ws.canRedo, true)
      assert.equal(ws.redoLabel, `Change ${section}`)
      assert.deepEqual(events.at(-1), ['change', { section, label: `Change ${section}`, kind: 'undo', sections: [section] }])

      assert.equal(ws.redo(), true)
      assert.deepEqual(snapshot(ws), edited)
      assert.equal(ws.toText(), editedText)
      assert.equal(ws.dirty, true)
      assert.equal(ws.canUndo, true)
      assert.equal(ws.canRedo, false)
      assert.deepEqual(events.at(-1), ['change', { section, label: `Change ${section}`, kind: 'redo', sections: [section] }])
      assert.equal(events.length, 3)

      // The cart and its members are the same objects throughout.
      assert.equal(ws.cart, refs.cart)
      for (const name of ['sprites', 'flags', 'map', 'audio', 'meta']) assert.equal(ws.cart[name], refs[name], name)

      // And the result still parses back to itself.
      assert.deepEqual(parseCart(ws.toText()).cart, ws.cart)
    })
  }

  test('meta: removing and reordering keys round-trips, order included', () => {
    const { ws } = fresh()
    ws.load(HELLO_LANTERN)
    const before = Object.entries(ws.cart.meta)
    assert.deepEqual(before.map((e) => e[0]), ['title', 'author', 'desc', 'genre', 'poster', 'demo'])
    ws.edit('meta', 'Edit details', (cart) => {
      delete cart.meta.genre
      delete cart.meta.poster
      cart.meta.poster = '60'
      cart.meta.genre = 'Toy'
    })
    const after = Object.entries(ws.cart.meta)
    assert.deepEqual(after.map((e) => e[0]), ['title', 'author', 'desc', 'demo', 'poster', 'genre'])
    ws.undo()
    assert.deepEqual(Object.entries(ws.cart.meta), before)
    ws.redo()
    assert.deepEqual(Object.entries(ws.cart.meta), after)
  })

  test('meta: renaming a key that keeps its value is a change', () => {
    const { ws } = fresh()
    ws.edit('meta', 'Add', (cart) => (cart.meta.kind = 'Demo'))
    assert.equal(
      ws.edit('meta', 'Rename key', (cart) => {
        delete cart.meta.kind
        cart.meta.genre = 'Demo'
      }),
      true
    )
    assert.match(ws.toText(), /\ngenre: Demo\n/)
    ws.undo()
    assert.match(ws.toText(), /\nkind: Demo\n/)
  })

  test('several steps undo in reverse order and redo in order', () => {
    const { ws } = fresh()
    const states = [ws.toText()]
    for (const section of SECTIONS) {
      ws.edit(section, section, EDITS[section])
      states.push(ws.toText())
    }
    assert.equal(new Set(states).size, states.length)
    for (let i = SECTIONS.length - 1; i >= 0; i--) {
      assert.equal(ws.undoLabel, SECTIONS[i])
      ws.undo()
      assert.equal(ws.toText(), states[i])
    }
    assert.equal(ws.canUndo, false)
    for (let i = 0; i < SECTIONS.length; i++) {
      assert.equal(ws.redoLabel, SECTIONS[i])
      ws.redo()
      assert.equal(ws.toText(), states[i + 1])
    }
    assert.equal(ws.canRedo, false)
  })

  test('a new edit after an undo discards the redo branch', () => {
    const { ws } = fresh()
    ws.edit('code', 'A', (c) => (c.code += '\n// a'))
    ws.edit('code', 'B', (c) => (c.code += '\n// b'))
    ws.undo()
    assert.equal(ws.canRedo, true)
    ws.edit('code', 'C', (c) => (c.code += '\n// c'))
    assert.equal(ws.canRedo, false)
    assert.equal(ws.redo(), false)
    assert.ok(ws.cart.code.endsWith('// a\n// c'))
    ws.undo()
    ws.undo()
    assert.equal(ws.toText(), serializeCart(parseCart(HELLO).cart))
  })

  test('an edit that changes nothing records no step and emits nothing', () => {
    const { ws, events } = fresh()
    assert.equal(ws.edit('sprites', 'Nothing', () => {}), false)
    assert.equal(
      ws.edit('sprites', 'Same value', (c) => {
        c.sprites[0] = c.sprites[0]
        c.code = c.code + ''
        c.meta.title = 'Hello Lantern'
      }),
      false
    )
    assert.equal(ws.canUndo, false)
    assert.equal(ws.dirty, false)
    assert.deepEqual(events, [])
  })

  test('if the edit function throws, the cart is put back and the error is rethrown', () => {
    const { ws, events } = fresh()
    const before = snapshot(ws)
    const refs = { sprites: ws.cart.sprites, meta: ws.cart.meta }
    assert.throws(
      () =>
        ws.edit('sprites', 'Boom', (c) => {
          c.sprites.fill(9)
          c.flags[1] = 2
          c.code = 'gone'
          c.meta.title = 'Gone'
          delete c.meta.desc
          c.sprites = new Uint8Array(3)
          c.meta = null
          throw new Error('tool bug')
        }),
      /tool bug/
    )
    assert.deepEqual(snapshot(ws), before)
    assert.equal(ws.cart.sprites, refs.sprites)
    assert.equal(ws.cart.meta, refs.meta)
    assert.equal(ws.canUndo, false)
    assert.deepEqual(events, [])
    // and the workspace still works
    assert.equal(ws.edit('flags', 'Flag', EDITS.flags), true)
  })

  test('changes outside the named section are still part of the step', () => {
    const { ws, events } = fresh()
    const original = snapshot(ws)
    ws.edit('sprites', 'Clear sprite', (c) => {
      c.sprites[0] = 0x12
      c.flags[0] = 0x40
      c.code += '\n// also this'
    })
    assert.deepEqual(
      events.map(([, d]) => d.section),
      ['sprites', 'code', 'flags']
    )
    assert.deepEqual(events[0][1].sections, ['sprites', 'code', 'flags'])
    ws.undo()
    assert.deepEqual(snapshot(ws), original)
    assert.deepEqual(
      events.slice(3).map(([, d]) => [d.section, d.kind]),
      [['sprites', 'undo'], ['code', 'undo'], ['flags', 'undo']]
    )
    ws.redo()
    assert.equal(ws.cart.flags[0], 0x40)
    assert.equal(ws.cart.sprites[0], 0x12)
  })

  test('a list of sections is one step, and only sections that changed are reported', () => {
    const { ws, events } = fresh()
    ws.edit(['map', 'flags', 'sprites'], 'Swap tiles', (c) => {
      c.flags[4] = 1
      c.map[10] = 4
    })
    assert.deepEqual(events.map(([, d]) => d.section), ['map', 'flags'])
    assert.equal(ws.undoLabel, 'Swap tiles')
    ws.undo()
    assert.equal(ws.cart.flags[4], 0)
    assert.equal(ws.cart.map[10], 0)
    assert.equal(ws.canUndo, false)
  })

  test('replacing a member with a new object of the right kind is copied into the original', () => {
    const { ws } = fresh()
    const refs = { map: ws.cart.map, meta: ws.cart.meta }
    ws.edit('map', 'Import map', (c) => {
      c.map = new Uint8Array(8192).fill(3)
    })
    ws.edit('meta', 'Details', (c) => {
      c.meta = { title: 'New', author: 'A', desc: '', genre: 'Demo' }
    })
    assert.equal(ws.cart.map, refs.map)
    assert.equal(ws.cart.map[8191], 3)
    assert.equal(ws.cart.meta, refs.meta)
    assert.deepEqual(Object.entries(ws.cart.meta), [['title', 'New'], ['author', 'A'], ['desc', ''], ['genre', 'Demo']])
    ws.undo()
    ws.undo()
    assert.equal(ws.cart.map[8191], 0)
    assert.equal(ws.cart.meta.title, 'Hello Lantern')
  })

  test('an edit that would make the cart unsaveable is put back and throws WorkspaceEditError', () => {
    const { ws, events } = fresh()
    const before = snapshot(ws)
    const bad = {
      'a header value that is not a string': ['meta', (c) => (c.meta.poster = 120)],
      'a header key the format cannot hold': ['meta', (c) => (c.meta['a:b'] = 'x')],
      'an instrument out of range': ['audio', (c) => (c.audio[0] = 9)],
      'pattern data beyond its length': ['audio', (c) => (c.audio[0x80 + 2 + 2 * 31] = 5)],
      'a sprite sheet of the wrong size': ['sprites', (c) => (c.sprites = new Uint8Array(64))],
      'a map that is not bytes': ['map', (c) => (c.map = [1, 2, 3])],
      'flags of the wrong type': ['flags', (c) => (c.flags = new Uint8ClampedArray(256))],
      'code that is not a string': ['code', (c) => (c.code = ['fn init() {}'])],
      'meta that is not an object': ['meta', (c) => (c.meta = 'title')],
    }
    for (const [what, [section, fn]] of Object.entries(bad)) {
      assert.throws(
        () => ws.edit(section, 'Bad edit', fn),
        (e) => e instanceof WorkspaceEditError && e.problems.length > 0 && /"Bad edit" was undone/.test(e.message),
        what
      )
      assert.deepEqual(snapshot(ws), before, what)
    }
    assert.equal(ws.canUndo, false)
    assert.deepEqual(events, [])
    assert.doesNotThrow(() => ws.toText())
  })

  test('bad arguments are refused before anything changes', () => {
    const { ws } = fresh()
    assert.throws(() => ws.edit('order', 'x', () => {}), /unknown section "order".*code, sprites, flags, map, audio, meta/)
    assert.throws(() => ws.edit([], 'x', () => {}), TypeError)
    assert.throws(() => ws.edit('code', 5, () => {}), TypeError)
    assert.throws(() => ws.edit('code', 'x', 'not a function'), TypeError)
    assert.throws(() => ws.edit('code', 'x', async (c) => (c.code = 'later')), /must be synchronous/)
    assert.equal(ws.cart.code, parseCart(HELLO).cart.code)
    assert.equal(ws.canUndo, false)
  })

  test('edit, undo, redo and load cannot be called from inside an edit function', () => {
    const { ws } = fresh()
    for (const inner of [
      () => ws.edit('flags', 'inner', EDITS.flags),
      () => ws.undo(),
      () => ws.redo(),
      () => ws.load(HELLO),
    ]) {
      assert.throws(
        () =>
          ws.edit('code', 'outer', (c) => {
            c.code = 'changed'
            inner()
          }),
        /an edit is in progress/
      )
      assert.equal(ws.canUndo, false)
      assert.equal(ws.cart.code, parseCart(HELLO).cart.code)
    }
  })

  test('a listener may edit in response to a change', () => {
    const { ws } = fresh()
    let once = true
    ws.addEventListener('change', () => {
      if (!once) return
      once = false
      ws.edit('flags', 'Follow-up', EDITS.flags)
    })
    ws.edit('code', 'Type', EDITS.code)
    assert.equal(ws.undoLabel, 'Follow-up')
    ws.undo()
    assert.equal(ws.undoLabel, 'Type')
  })
})

describe('merging edits', () => {
  const paint = (i, v = 0x11) => (cart) => {
    cart.sprites[i] = v
  }

  test('merge: true joins edits with the same label into one step', () => {
    const { ws, clock, events } = fresh()
    const original = snapshot(ws)
    for (let i = 0; i < 10; i++) {
      clock.t += 16
      ws.edit('sprites', 'Pencil', paint(i * 700), { merge: true })
    }
    assert.equal(events.length, 10, 'every edit still emits change')
    const painted = snapshot(ws)
    assert.equal(ws.undo(), true)
    assert.deepEqual(snapshot(ws), original)
    assert.equal(ws.canUndo, false)
    ws.redo()
    assert.deepEqual(snapshot(ws), painted)
    assert.equal(ws.canRedo, false)
  })

  test('without merge every edit is its own step', () => {
    const { ws } = fresh()
    ws.edit('sprites', 'Pencil', paint(0))
    ws.edit('sprites', 'Pencil', paint(1))
    ws.undo()
    assert.equal(ws.cart.sprites[0], 0x11)
    assert.equal(ws.cart.sprites[1], 0)
    assert.equal(ws.canUndo, true)
  })

  test('a merge edit does not join a step that was made without merge', () => {
    const { ws } = fresh()
    ws.edit('sprites', 'Pencil', paint(0))
    ws.edit('sprites', 'Pencil', paint(1), { merge: true })
    ws.undo()
    assert.equal(ws.cart.sprites[0], 0x11)
    assert.equal(ws.canUndo, true)
  })

  test('a different label starts a new step', () => {
    const { ws } = fresh()
    ws.edit('sprites', 'Pencil', paint(0), { merge: true })
    ws.edit('sprites', 'Eraser', paint(1), { merge: true })
    ws.edit('sprites', 'Pencil', paint(2), { merge: true })
    assert.equal(ws.undoLabel, 'Pencil')
    ws.undo()
    assert.equal(ws.undoLabel, 'Eraser')
    ws.undo()
    assert.equal(ws.undoLabel, 'Pencil')
    ws.undo()
    assert.equal(ws.canUndo, false)
  })

  test('breakMerge ends the gesture', () => {
    const { ws } = fresh()
    ws.edit('sprites', 'Pencil', paint(0), { merge: true })
    ws.edit('sprites', 'Pencil', paint(1), { merge: true })
    ws.breakMerge()
    ws.edit('sprites', 'Pencil', paint(2), { merge: true })
    ws.edit('sprites', 'Pencil', paint(3), { merge: true })
    ws.undo()
    assert.deepEqual([...ws.cart.sprites.subarray(0, 4)], [0x11, 0x11, 0, 0])
    ws.undo()
    assert.deepEqual([...ws.cart.sprites.subarray(0, 4)], [0, 0, 0, 0])
  })

  test('a pause longer than the merge window starts a new step; the window slides with each edit', () => {
    const { ws, clock } = fresh({ mergeWindow: 500 })
    ws.edit('code', 'Typing', (c) => (c.code += 'a'), { merge: true })
    for (const ch of 'bcd') {
      clock.t += 400 // 1.2 s in all, but never more than 500 ms apart
      ws.edit('code', 'Typing', (c) => (c.code += ch), { merge: true })
    }
    clock.t += 501
    ws.edit('code', 'Typing', (c) => (c.code += 'e'), { merge: true })
    assert.ok(ws.cart.code.endsWith('abcde'))
    ws.undo()
    assert.ok(ws.cart.code.endsWith('abcd'))
    ws.undo()
    assert.equal(ws.cart.code, parseCart(HELLO).cart.code)
  })

  test('undo, redo and other edits end the gesture', () => {
    const { ws } = fresh()
    ws.edit('sprites', 'Pencil', paint(0), { merge: true })
    ws.edit('flags', 'Flag', (c) => (c.flags[0] = 1))
    ws.undo() // the top step is Pencil again, but its gesture is over
    ws.edit('sprites', 'Pencil', paint(1), { merge: true })
    ws.undo()
    assert.equal(ws.cart.sprites[0], 0x11)
    assert.equal(ws.cart.sprites[1], 0)

    ws.redo()
    ws.edit('sprites', 'Pencil', paint(2), { merge: true })
    ws.undo()
    assert.equal(ws.cart.sprites[1], 0x11)
    assert.equal(ws.cart.sprites[2], 0)
  })

  test('a merged edit that changes nothing keeps the gesture open', () => {
    const { ws } = fresh()
    ws.edit('sprites', 'Pencil', paint(0), { merge: true })
    assert.equal(ws.edit('sprites', 'Pencil', paint(0), { merge: true }), false)
    ws.edit('sprites', 'Pencil', paint(1), { merge: true })
    ws.undo()
    assert.equal(ws.canUndo, false)
  })

  test('merged edits that cancel out leave no step and a clean workspace', () => {
    const { ws } = fresh()
    ws.edit('code', 'Typing', (c) => (c.code += 'x'), { merge: true })
    assert.equal(ws.dirty, true)
    assert.equal(ws.edit('code', 'Typing', (c) => (c.code = c.code.slice(0, -1)), { merge: true }), true)
    assert.equal(ws.canUndo, false)
    assert.equal(ws.dirty, false)
    // and the next merge edit starts cleanly
    ws.edit('code', 'Typing', (c) => (c.code += 'y'), { merge: true })
    ws.undo()
    assert.equal(ws.cart.code, parseCart(HELLO).cart.code)
  })

  test('a merged step covers every section its edits touched', () => {
    const { ws } = fresh()
    const original = snapshot(ws)
    ws.edit('map', 'Stamp', (c) => (c.map[5] = 2), { merge: true })
    ws.edit('map', 'Stamp', (c) => (c.flags[2] = 1), { merge: true })
    ws.edit('map', 'Stamp', (c) => (c.map[4000] = 7), { merge: true })
    ws.edit('map', 'Stamp', (c) => (c.map[5] = 0), { merge: true }) // back to what it was
    const stamped = snapshot(ws)
    ws.undo()
    assert.deepEqual(snapshot(ws), original)
    assert.equal(ws.canUndo, false)
    ws.redo()
    assert.deepEqual(snapshot(ws), stamped)
  })

  test('typing merged into one step undoes to the text before the first key', () => {
    const { ws, clock } = fresh()
    const start = ws.cart.code
    let code = start
    const typed = [
      (s) => s + '\n',
      (s) => s + 'f',
      (s) => s + 'n',
      (s) => 'X' + s,
      (s) => s.slice(0, 10) + 'mid' + s.slice(10),
      (s) => s.slice(1),
      (s) => s.slice(0, -1),
    ]
    for (const key of typed) {
      clock.t += 100
      code = key(code)
      const next = code
      ws.edit('code', 'Typing', (c) => (c.code = next), { merge: true })
      assert.equal(ws.cart.code, next)
    }
    ws.undo()
    assert.equal(ws.cart.code, start)
    ws.redo()
    assert.equal(ws.cart.code, code)
  })
})

describe('history is bounded', () => {
  test('only the newest steps are kept', () => {
    const { ws } = fresh({ historyLimit: 3 })
    const states = [ws.toText()]
    for (let i = 0; i < 5; i++) {
      ws.edit('code', `Edit ${i}`, (c) => (c.code += `\n// ${i}`))
      states.push(ws.toText())
    }
    for (let i = 4; i >= 2; i--) {
      assert.equal(ws.undoLabel, `Edit ${i}`)
      assert.equal(ws.undo(), true)
      assert.equal(ws.toText(), states[i])
    }
    assert.equal(ws.canUndo, false)
    assert.equal(ws.undo(), false)
    assert.equal(ws.dirty, true, 'the loaded state can no longer be reached, so the cart stays dirty')
    for (let i = 3; i <= 5; i++) {
      ws.redo()
      assert.equal(ws.toText(), states[i])
    }
  })

  test('a limit of one keeps one step', () => {
    const { ws } = fresh({ historyLimit: 1 })
    ws.edit('flags', 'A', (c) => (c.flags[10] = 1))
    ws.edit('flags', 'B', (c) => (c.flags[11] = 1))
    ws.undo()
    assert.equal(ws.cart.flags[10], 1)
    assert.equal(ws.cart.flags[11], 0)
    assert.equal(ws.canUndo, false)
  })

  test('the default limit holds 200 steps', () => {
    const { ws } = fresh()
    for (let i = 0; i < 250; i++) ws.edit('map', 'Stamp', (c) => (c.map[i] = 9))
    let undone = 0
    while (ws.undo()) undone++
    assert.equal(undone, 200)
    assert.equal(ws.cart.map[49], 9)
    assert.equal(ws.cart.map[50], 0)
  })
})

describe('dirty', () => {
  test('follows the history back to the loaded state', () => {
    const { ws } = fresh()
    ws.edit('flags', 'A', (c) => (c.flags[10] = 1))
    ws.edit('flags', 'B', (c) => (c.flags[11] = 1))
    assert.equal(ws.dirty, true)
    ws.undo()
    assert.equal(ws.dirty, true)
    ws.undo()
    assert.equal(ws.dirty, false)
    ws.redo()
    assert.equal(ws.dirty, true)
    ws.undo()
    ws.edit('flags', 'C', (c) => (c.flags[12] = 1))
    ws.undo()
    assert.equal(ws.dirty, false)
  })

  test('markClean makes the present the clean state', () => {
    const { ws } = fresh()
    ws.edit('flags', 'A', (c) => (c.flags[10] = 1))
    ws.markClean()
    assert.equal(ws.dirty, false)
    assert.equal(ws.canUndo, true, 'the history is kept')
    ws.undo()
    assert.equal(ws.dirty, true)
    ws.redo()
    assert.equal(ws.dirty, false)
  })

  test('a clean state lost on the redo branch cannot come back', () => {
    const { ws } = fresh()
    ws.edit('flags', 'A', (c) => (c.flags[10] = 1))
    ws.markClean()
    ws.undo()
    ws.edit('flags', 'B', (c) => (c.flags[11] = 1))
    assert.equal(ws.dirty, true)
    ws.undo()
    assert.equal(ws.dirty, true)
    ws.redo()
    assert.equal(ws.dirty, true)
  })

  test('markClean ends a merge gesture, so the clean state stays reachable', () => {
    const { ws } = fresh()
    ws.edit('flags', 'Flag', (c) => (c.flags[10] = 1), { merge: true })
    ws.markClean()
    ws.edit('flags', 'Flag', (c) => (c.flags[11] = 1), { merge: true })
    assert.equal(ws.dirty, true)
    ws.undo()
    assert.equal(ws.dirty, false)
    assert.equal(ws.cart.flags[10], 1)
  })
})

describe('build', () => {
  test('returns what buildCart returns for the cart', () => {
    const { ws } = fresh()
    const result = ws.build()
    const direct = buildCart(parseCart(HELLO).cart)
    assert.equal(result.ok, true)
    assert.deepEqual(result.rom.code, direct.rom.code)
    assert.deepEqual(result.rom.entries, direct.rom.entries)
    assert.deepEqual(result.rom.sprites, direct.rom.sprites)
    assert.deepEqual(result.rom.meta, { title: 'Hello Lantern', author: 'Lantern', desc: 'A lantern that sways. Press A to chime.' })
    assert.equal(result.rom.source, ws.toText())
    assert.deepEqual(result.warnings, direct.warnings)
    assert.equal(result.codeStartLine, direct.codeStartLine)
    const machine = new Machine()
    machine.load(result.rom)
    machine.tick()
    assert.equal(machine.fault, null)
  })

  test('is cached until the cart changes, and emits build on every call', () => {
    const { ws, events } = fresh()
    const first = ws.build()
    assert.equal(ws.build(), first, 'same object while nothing changed')
    assert.equal(ws.lastBuild, first)
    assert.deepEqual(events, [['build', first], ['build', first]])

    ws.edit('sprites', 'Paint', (c) => (c.sprites[0] = 0x55))
    assert.equal(ws.lastBuild, null, 'stale after a change')
    const second = ws.build()
    assert.notEqual(second, first)
    assert.equal(second.rom.sprites[0], 0x55)
    assert.equal(first.rom.sprites[0], 0, 'an old result is not changed by later edits')
    assert.equal(ws.build(), second)

    ws.undo()
    const third = ws.build()
    assert.notEqual(third, second)
    assert.equal(third.rom.sprites[0], 0)

    ws.redo()
    assert.equal(ws.build().rom.sprites[0], 0x55)

    ws.load(HELLO_LANTERN)
    assert.equal(ws.lastBuild, null)
    assert.equal(ws.build().rom.meta.title, 'Hello Lantern')
    assert.notEqual(ws.build(), third)
  })

  test('an edit that changes nothing does not throw the build away', () => {
    const { ws } = fresh()
    const first = ws.build()
    ws.edit('code', 'Nothing', () => {})
    assert.equal(ws.build(), first)
  })

  test('every section invalidates the build', () => {
    const { ws } = fresh()
    for (const section of SECTIONS) {
      const before = ws.build()
      ws.edit(section, section, EDITS[section])
      assert.notEqual(ws.build(), before, section)
    }
  })

  test('compile errors come back as diagnostics with code lines, and the cart is untouched', () => {
    const { ws, events } = fresh()
    ws.edit('code', 'Break it', (c) => (c.code = 'fn draw() {\n  clear(1)\n  nonsense(\n}\n'))
    const result = ws.build()
    assert.equal(result.ok, false)
    assert.ok(result.errors.length > 0)
    assert.equal(result.errors[0].stage, 'compile')
    assert.ok(result.errors[0].line >= 3, `line ${result.errors[0].line}`)
    assert.equal(typeof result.errors[0].message, 'string')
    assert.equal(ws.build(), result)
    assert.deepEqual(events.at(-1), ['build', result])
    ws.undo()
    assert.equal(ws.build().ok, true)
  })

  test('boundsChecks is passed to the compiler and cached separately', () => {
    const { ws } = fresh()
    ws.edit('code', 'Array', (c) => (c.code = 'var a: int[4]\nvar i = 2\nfn update() { a[i] = 1 }\n'))
    const checked = ws.build()
    const unchecked = ws.build({ boundsChecks: false })
    assert.equal(checked.ok, true, JSON.stringify(checked.errors))
    assert.equal(unchecked.ok, true)
    assert.ok(unchecked.rom.code.length < checked.rom.code.length)
    assert.equal(ws.build({ boundsChecks: false }), unchecked)
    assert.notEqual(ws.build(), unchecked)
  })
})

describe('toText', () => {
  for (const [name, text] of [['examples/hello.lantern', HELLO], ['games/hello-lantern.lantern', HELLO_LANTERN], ['the starter cart', newCartText()]]) {
    test(`${name}: gives the canonical text, which loads back to the same cart`, () => {
      const ws = new Workspace({ cart: text })
      const out = ws.toText()
      assert.equal(out, serializeCart(parseCart(text).cart))
      assert.deepEqual(parseCart(out).cart, ws.cart)
      const again = new Workspace({ cart: out })
      assert.equal(again.toText(), out, 'canonical text is a fixed point')
      assert.deepEqual(again.cart, ws.cart)
    })
  }

  test('follows edits and survives a round trip through another workspace', () => {
    const { ws } = fresh()
    for (const section of SECTIONS) ws.edit(section, section, EDITS[section])
    const text = ws.toText()
    assert.match(text, /^lantern cart v1\ntitle: Renamed\n/)
    assert.match(text, /\ngenre: Demo\n/)
    assert.match(text, /\/\/ one more line\n== sprites ==/)
    const other = new Workspace({ cart: text })
    assert.deepEqual(other.cart, ws.cart)
    assert.equal(other.toText(), text)
  })

  test('is cached until the next change', () => {
    const { ws } = fresh()
    const a = ws.toText()
    ws.cart.meta.title = 'changed behind the workspace’s back' // not through edit(): the cache cannot know
    assert.equal(ws.toText(), a)
    ws.cart.meta.title = 'Hello Lantern'
    ws.edit('flags', 'Flag', EDITS.flags)
    assert.notEqual(ws.toText(), a)
    ws.undo()
    assert.equal(ws.toText(), a)
  })

  test('code with a section line cannot be written; the workspace says so without breaking', () => {
    const { ws } = fresh()
    assert.deepEqual(ws.problems(), [])
    assert.equal(ws.edit('code', 'Typing', (c) => (c.code += '\n== map ==')), true)
    assert.throws(() => ws.toText(), /section line/)
    assert.equal(ws.textOrNull(), null)
    assert.equal(ws.problems().length, 1)
    assert.equal(ws.problems()[0].section, 'code')
    const result = ws.build()
    assert.equal(result.ok, false)
    assert.equal(result.errors[0].stage, 'cart')
    assert.match(result.errors[0].message, /section line/)
    // other sections can still be edited while the code is in that state
    assert.equal(ws.edit('meta', 'Rename', (c) => (c.meta.title = 'Still editable')), true)
    ws.undo()
    ws.undo()
    assert.equal(typeof ws.textOrNull(), 'string')
    assert.equal(ws.build().ok, true)
  })
})

test('random edits, merges, undos and redos always agree with a model of the history', () => {
  let seed = 12345
  const pick = (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor((seed / 0x100000000) * n)
  }
  const clock = { t: 0 }
  const ws = new Workspace({ cart: HELLO, now: () => clock.t, historyLimit: 1000 })
  const random = {
    code: (c) => {
      const at = pick(c.code.length + 1)
      c.code = c.code.slice(0, at) + ['x', '\n', '  ', '// y'][pick(4)] + c.code.slice(at + pick(3))
    },
    sprites: (c) => (c.sprites[pick(8192)] = pick(256)),
    flags: (c) => (c.flags[pick(256)] = pick(256)),
    map: (c) => c.map.fill(pick(256), pick(8192), pick(8192)),
    audio: (c) => (c.audio[pick(16) * 8 + 1 + pick(2)] = pick(256)), // an instrument's attack or decay
    meta: (c) => {
      const key = ['title', 'author', 'genre', 'poster'][pick(4)]
      if (pick(4) === 0 && key !== 'title' && key !== 'author') delete c.meta[key]
      else c.meta[key] = `v${pick(5)}`
    },
  }

  // The exact state of the cart (toText() would hide trailing blank lines in the code).
  const stateOf = () => {
    const c = ws.cart
    const bytes = [c.sprites, c.flags, c.map, c.audio].map((a) => Buffer.from(a).toString('latin1'))
    return JSON.stringify([c.code, Object.entries(c.meta), ...bytes])
  }

  // The model: the list of states, where we are in it, and the gesture that is open.
  let states = [stateOf()]
  let at = 0
  let openLabel = null // label of the step a merge edit may still join
  let stepTime = 0 // when that step was last added to
  for (let i = 0; i < 1500; i++) {
    const action = pick(10)
    if (action < 6) {
      const section = SECTIONS[pick(SECTIONS.length)]
      const merge = pick(2) === 0
      const label = `${section} ${pick(2)}`
      clock.t += pick(4) === 0 ? 2000 : 10
      const changed = ws.edit(section, label, random[section], { merge })
      const state = stateOf()
      assert.equal(changed, state !== states[at], `step ${i}: edit reports whether the cart changed`)
      if (!changed) continue
      if (merge && openLabel === label && clock.t - stepTime <= 1000) {
        // The step now ends here; if that is where it began, the step is gone.
        if (state === states[at - 1]) {
          states = states.slice(0, at)
          at -= 1
          openLabel = null
        } else {
          states[at] = state
        }
      } else {
        states = states.slice(0, at + 1)
        states.push(state)
        at += 1
        openLabel = merge ? label : null
      }
      stepTime = clock.t
    } else if (action < 8) {
      assert.equal(ws.undo(), at > 0, `step ${i}: undo`)
      if (at > 0) at -= 1
      openLabel = null
    } else if (action < 9) {
      assert.equal(ws.redo(), at < states.length - 1, `step ${i}: redo`)
      if (at < states.length - 1) at += 1
      openLabel = null
    } else {
      ws.breakMerge()
      openLabel = null
    }
    assert.equal(stateOf(), states[at], `step ${i}: state`)
    assert.equal(ws.canUndo, at > 0, `step ${i}: canUndo`)
    assert.equal(ws.canRedo, at < states.length - 1, `step ${i}: canRedo`)
    assert.equal(ws.dirty, at !== 0, `step ${i}: dirty`)
  }
  assert.ok(states.length > 20, 'the walk should have built up some history')
  // Walk all the way back and all the way forward.
  while (ws.undo()) at -= 1
  assert.equal(at, 0)
  assert.equal(stateOf(), states[0])
  assert.deepEqual(ws.cart, parseCart(HELLO).cart)
  for (let k = 1; k < states.length; k++) {
    assert.equal(ws.redo(), true)
    assert.equal(stateOf(), states[k])
  }
  assert.equal(ws.redo(), false)
  const text = ws.toText()
  assert.equal(serializeCart(parseCart(text).cart), text)
})
