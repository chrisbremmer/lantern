// The tool deck: lazy loading, activate/deactivate on tab changes, unmount on leaving,
// and tools that throw at every point of their life (docs/studio-tools.md).

import test from 'node:test'
import assert from 'node:assert/strict'
import { ToolDeck, TOOLS, DEFAULT_TOOL, isToolId, toolForSection } from '../../../../web/views/studio/deck.js'

/** A deck over fake hosts, with a log of everything that happened in order. */
function makeDeck(modules, options = {}) {
  const log = []
  const failures = []
  const states = []
  const ctx = { workspace: {}, runtime: {}, ui: {}, app: {} }
  const view = {
    createHost(tool) {
      log.push(`host ${tool.id}`)
      return { id: tool.id, visible: false, content: 'empty' }
    },
    setVisible(host, visible) {
      if (host.visible !== visible) log.push(`${visible ? 'visible' : 'hidden'} ${host.id}`)
      host.visible = visible
    },
    showLoading(host) {
      host.content = 'loading'
    },
    clear(host) {
      host.content = 'empty'
    },
    showFailure(host, failure) {
      host.content = `failure: ${failure.message}`
    },
  }
  const loads = []
  const deck = new ToolDeck({
    load: async (id) => {
      loads.push(id)
      const module = modules[id]
      if (module instanceof Error) throw module
      if (typeof module === 'function') return module()
      return module
    },
    ctx,
    view,
    onFailure: (failure) => failures.push(failure),
    onState: (id, state) => states.push(`${id}:${state}`),
    ...options,
  })
  return { deck, log, failures, states, loads, ctx }
}

/** A well-behaved tool that writes what happens to it into `log`. */
function tool(name, log, extra = {}) {
  return {
    mount(el, ctx) {
      log.push(`mount ${name}`)
      el.content = name
      el.ctx = ctx
      el.visibleAtMount = el.visible
      return {
        unmount: () => log.push(`unmount ${name}`),
        activate: () => log.push(`activate ${name}`),
        deactivate: () => log.push(`deactivate ${name}`),
        ...extra,
      }
    },
  }
}

test('the five tools of the spec, in tab order', () => {
  assert.deepEqual(TOOLS.map((t) => t.id), ['code', 'sprites', 'map', 'sound', 'debug'])
  assert.deepEqual(TOOLS.map((t) => t.label), ['Code', 'Sprites', 'Map', 'Sound', 'Debug'])
  assert.equal(DEFAULT_TOOL, 'code')
  assert.ok(isToolId('map'))
  assert.ok(!isToolId('paint'))
  assert.ok(!isToolId(null))
})

test('toolForSection sends each part of the cart to the tool that edits it', () => {
  assert.equal(toolForSection('code'), 'code')
  assert.equal(toolForSection('sprites'), 'sprites')
  assert.equal(toolForSection('flags'), 'sprites')
  assert.equal(toolForSection('map'), 'map')
  assert.equal(toolForSection('audio'), 'sound')
  for (const name of ['instruments', 'patterns', 'order', 'songs']) assert.equal(toolForSection(name), 'sound')
  assert.equal(toolForSection('meta'), null)
  assert.equal(toolForSection('header'), null)
  assert.equal(toolForSection(undefined), null)
})

test('a tool is loaded and mounted only when first shown, into a visible host, with the ctx', async () => {
  const log = []
  const { deck, loads, ctx } = makeDeck({ code: tool('code', log), map: tool('map', log) })
  assert.deepEqual(loads, [], 'nothing is loaded before the first show')
  assert.equal(deck.active, null)
  assert.equal(deck.state('code'), 'idle')

  const handle = await deck.show('code')
  assert.deepEqual(loads, ['code'], 'only the shown tool was loaded')
  assert.deepEqual(log, ['mount code', 'activate code'])
  assert.equal(deck.active, 'code')
  assert.equal(deck.state('code'), 'ready')
  assert.equal(deck.handle('code'), handle)
  assert.equal(deck.host('code').ctx, ctx, 'mount received the ctx as its second argument')
  assert.equal(deck.host('code').visibleAtMount, true, 'the host was visible when mount ran')
  assert.equal(deck.state('map'), 'idle')
  assert.equal(deck.host('map'), null)
})

test('switching tabs deactivates the old tool, activates the new one, and mounts each once', async () => {
  const log = []
  const { deck, loads } = makeDeck({ code: tool('code', log), map: tool('map', log) })
  await deck.show('code')
  await deck.show('map')
  await deck.show('code')
  await deck.show('code') // already shown: nothing happens
  assert.deepEqual(log, ['mount code', 'activate code', 'deactivate code', 'mount map', 'activate map', 'deactivate map', 'activate code'])
  assert.deepEqual(loads, ['code', 'map'])
  assert.equal(deck.host('code').visible, true)
  assert.equal(deck.host('map').visible, false)
})

test('destroy deactivates the tool on screen, then unmounts every mounted tool', async () => {
  const log = []
  const { deck } = makeDeck({ code: tool('code', log), map: tool('map', log), sound: tool('sound', log) })
  await deck.show('code')
  await deck.show('map')
  log.length = 0
  deck.destroy()
  assert.deepEqual(log, ['deactivate map', 'unmount code', 'unmount map'])
  assert.equal(deck.active, null)
  deck.destroy() // twice is harmless
  assert.deepEqual(log, ['deactivate map', 'unmount code', 'unmount map'])
  assert.equal(await deck.show('sound'), null, 'nothing is shown after destroy')
  assert.ok(!log.includes('mount sound'))
})

test('activate, deactivate and unmount are optional', async () => {
  const { deck, failures } = makeDeck({ code: { mount: () => ({ unmount() {} }) }, map: { mount: () => undefined } })
  assert.ok(await deck.show('code'))
  assert.ok(await deck.show('map'), 'a tool that returns nothing still counts as mounted')
  await deck.show('code')
  deck.destroy()
  assert.deepEqual(failures, [])
})

test('mount may be async', async () => {
  const log = []
  const { deck } = makeDeck({
    code: {
      async mount() {
        log.push('mount starts')
        await new Promise((resolve) => setTimeout(resolve, 5))
        log.push('mount ends')
        return { activate: () => log.push('activate'), unmount: () => log.push('unmount') }
      },
    },
  })
  const handle = await deck.show('code')
  assert.ok(handle)
  assert.deepEqual(log, ['mount starts', 'mount ends', 'activate'])
})

test('a tool whose module cannot be loaded shows its failure; the others keep working; retry loads again', async () => {
  const log = []
  const modules = { code: tool('code', log), sprites: new Error('404 for web/tools/sprites.js') }
  const { deck, failures, loads } = makeDeck(modules)
  await deck.show('code')
  assert.equal(await deck.show('sprites'), null)
  assert.equal(deck.state('sprites'), 'failed')
  assert.equal(deck.active, 'sprites', 'the failed tool is the one on screen, showing its error')
  assert.match(deck.host('sprites').content, /^failure: The Sprites tool could not be loaded: 404 for web\/tools\/sprites\.js/)
  assert.equal(failures.length, 1)
  assert.equal(failures[0].phase, 'load')
  assert.equal(failures[0].id, 'sprites')
  assert.deepEqual(log, ['mount code', 'activate code', 'deactivate code'], 'the previous tool was put away normally')

  assert.ok(await deck.show('code'), 'the rest of the deck still works')
  assert.equal(await deck.show('sprites'), null, 'showing a failed tool again does not retry by itself')
  assert.deepEqual(loads, ['code', 'sprites'])

  modules.sprites = tool('sprites', log)
  const handle = await deck.retry('sprites')
  assert.ok(handle, 'retry fetched the module again and mounted it')
  assert.deepEqual(loads, ['code', 'sprites', 'sprites'])
  assert.equal(deck.state('sprites'), 'ready')
  assert.equal(deck.failure('sprites'), null)
  assert.equal(deck.host('sprites').content, 'sprites')
})

test('a module without mount() is a load failure with a message that names the file', async () => {
  const { deck, failures } = makeDeck({ map: { render() {} } })
  assert.equal(await deck.show('map'), null)
  assert.equal(failures[0].phase, 'load')
  assert.match(failures[0].message, /web\/tools\/map\.js does not export mount\(el, ctx\)/)
})

test('a tool that throws in mount shows its failure; retry mounts again without reloading', async () => {
  let attempts = 0
  const log = []
  const { deck, failures, loads, states } = makeDeck({
    code: tool('code', log),
    sound: {
      mount(el) {
        attempts++
        el.content = 'half built'
        if (attempts === 1) throw new TypeError('patterns is undefined')
        return { activate: () => log.push('activate sound') }
      },
    },
  })
  await deck.show('code')
  assert.equal(await deck.show('sound'), null)
  assert.equal(deck.state('sound'), 'failed')
  assert.equal(failures[0].phase, 'mount')
  assert.equal(failures[0].message, 'The Sound tool did not start: patterns is undefined')
  assert.match(deck.host('sound').content, /^failure:/, 'whatever the tool had built was replaced by the error')
  assert.ok(await deck.show('code'))
  assert.ok(await deck.retry('sound'))
  assert.equal(attempts, 2)
  assert.deepEqual(loads, ['code', 'sound'], 'the module was not fetched a second time')
  assert.ok(states.includes('sound:failed') && states[states.length - 1] === 'sound:ready')
  assert.ok(log.includes('activate sound'))
})

test('a rejected async mount and a mount that returns a non-object are failures too', async () => {
  const { deck, failures } = makeDeck({
    code: { mount: async () => Promise.reject(new Error('no canvas')) },
    map: { mount: () => 42 },
  })
  assert.equal(await deck.show('code'), null)
  assert.equal(await deck.show('map'), null)
  assert.deepEqual(failures.map((f) => f.phase), ['mount', 'mount'])
  assert.match(failures[0].message, /no canvas/)
  assert.match(failures[1].message, /must return \{ unmount\(\), activate\?\(\), deactivate\?\(\) \}/)
})

test('throwing in activate, deactivate or unmount is reported and changes nothing else', async () => {
  const log = []
  const bad = {
    mount: () => ({
      activate() {
        throw new Error('a')
      },
      deactivate() {
        throw new Error('d')
      },
      unmount() {
        throw new Error('u')
      },
    }),
  }
  const { deck, failures } = makeDeck({ code: bad, map: tool('map', log) })
  assert.ok(await deck.show('code'), 'the tool stays mounted although activate threw')
  assert.equal(deck.state('code'), 'ready')
  assert.ok(await deck.show('map'))
  deck.destroy()
  assert.deepEqual(failures.map((f) => f.phase), ['activate', 'deactivate', 'unmount'])
  assert.deepEqual(log, ['mount map', 'activate map', 'deactivate map', 'unmount map'])
})

test('a failure handler that throws does not break the deck', async () => {
  const { deck } = makeDeck(
    { code: { mount: () => ({ activate() { throw new Error('a') } }) } },
    { onFailure() { throw new Error('the reporter is broken too') } }
  )
  assert.ok(await deck.show('code'))
})

test('leaving a tab while its module loads: it is mounted when shown again, never while hidden', async () => {
  const log = []
  let release
  const gate = new Promise((resolve) => (release = resolve))
  const { deck } = makeDeck({
    code: tool('code', log),
    map: async () => {
      await gate
      return tool('map', log)
    },
  })
  await deck.show('code')
  const pending = deck.show('map')
  await deck.show('code') // the user changes their mind before the map tool arrives
  release()
  assert.equal(await pending, null)
  assert.ok(!log.includes('mount map'), 'a tool is not mounted into a hidden host')
  assert.equal(deck.state('map'), 'idle')
  assert.ok(await deck.show('map'))
  assert.equal(deck.host('map').visibleAtMount, true)
  assert.deepEqual(log.slice(-3), ['deactivate code', 'mount map', 'activate map'])
})

test('two shows of the same loading tool mount it once', async () => {
  const log = []
  const { deck, loads } = makeDeck({ sound: tool('sound', log) })
  const [a, b] = await Promise.all([deck.show('sound'), deck.show('sound')])
  assert.ok(a && a === b)
  assert.deepEqual(loads, ['sound'])
  assert.deepEqual(log, ['mount sound', 'activate sound'])
})

test('leaving the studio while an async mount runs unmounts the tool as soon as it returns', async () => {
  const log = []
  let finish
  const { deck } = makeDeck({
    debug: {
      mount: () => new Promise((resolve) => (finish = () => resolve({ activate: () => log.push('activate'), unmount: () => log.push('unmount') }))),
    },
  })
  const pending = deck.show('debug')
  await new Promise((resolve) => setTimeout(resolve, 0))
  deck.destroy()
  finish()
  assert.equal(await pending, null)
  assert.deepEqual(log, ['unmount'], 'unmounted without ever being activated')
})

test('reveal shows the tool, then calls handle.reveal(target) after activate', async () => {
  const log = []
  const seen = []
  const { deck, failures } = makeDeck({
    code: tool('code', log, {
      reveal(target) {
        log.push('reveal code')
        seen.push(target)
      },
    }),
    map: tool('map', log),
    sound: tool('sound', log, {
      reveal() {
        throw new Error('no such pattern')
      },
    }),
  })
  await deck.show('map')
  assert.equal(await deck.reveal('code', { line: 12, col: 5 }), true)
  assert.deepEqual(seen, [{ line: 12, col: 5 }])
  assert.deepEqual(log, ['mount map', 'activate map', 'deactivate map', 'mount code', 'activate code', 'reveal code'])
  assert.equal(deck.active, 'code')

  assert.equal(await deck.reveal('map', { x: 3, y: 4 }), false, 'a tool without reveal is just shown')
  assert.equal(deck.active, 'map')
  assert.equal(await deck.reveal('sound', { pattern: 99 }), false)
  assert.equal(failures.length, 1)
  assert.equal(failures[0].phase, 'reveal')
  assert.equal(deck.state('sound'), 'ready', 'a failed reveal leaves the tool running')
  assert.equal(await deck.reveal('paint', {}), false, 'an unknown tool is ignored')
})

test('show of an unknown tool does nothing', async () => {
  const log = []
  const { deck } = makeDeck({ code: tool('code', log) })
  await deck.show('code')
  assert.equal(await deck.show('paint'), null)
  assert.equal(deck.active, 'code')
  assert.deepEqual(log, ['mount code', 'activate code'])
})
