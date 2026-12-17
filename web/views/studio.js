// PLACEHOLDER for the studio view (docs/spec/08-web.md §6). Replace this file.
//
// A view exports mount(el, ctx) → { unmount(), update?(route) }.
//   ctx.route.slug   #studio-<slug>: load that library game into ctx.workspace first —
//                    unless ctx.workspace.slug is already that slug (the page may have
//                    been reloaded with unsaved edits; do not throw them away)
//   ctx.app.bar      put the cart title, undo/redo, Export, Import … here (the top bar)
// The shell only mounts this view on screens at least 900 px wide; below that it
// shows the "needs a bigger screen" note itself.
//
// This placeholder shows the tool lifecycle the real studio must keep:
//   tool.mount(el, toolCtx) → { unmount(), activate?(), deactivate?() }
//   toolCtx = { workspace, runtime, ui, app: { navigate(hash), run(), stop() } }
// Styles go in web/styles/studio.css (already linked from index.html).

import * as code from '../tools/code.js'
import * as sprites from '../tools/sprites.js'
import * as map from '../tools/map.js'
import * as sound from '../tools/sound.js'
import * as debug from '../tools/debug.js'

const TOOLS = [
  { id: 'code', label: 'Code', icon: 'code', module: code },
  { id: 'sprites', label: 'Sprites', icon: 'sprites', module: sprites },
  { id: 'map', label: 'Map', icon: 'map', module: map },
  { id: 'sound', label: 'Sound', icon: 'sound', module: sound },
  { id: 'debug', label: 'Debug', icon: 'debug', module: debug },
]

export function mount(el, ctx) {
  const { ui } = ctx
  const toolCtx = { ...ctx, runtime: null }
  const handles = new Map()
  let active = null

  const stage = ui.h('div.lt-placeholder-studio__stage')
  const show = (id) => {
    if (active) {
      handles.get(active).handle.deactivate?.()
      handles.get(active).host.hidden = true
    }
    if (!handles.has(id)) {
      const host = ui.h('div.lt-placeholder-studio__tool', { role: 'tabpanel', dataset: { tool: id } })
      stage.appendChild(host)
      handles.set(id, { host, handle: TOOLS.find((tool) => tool.id === id).module.mount(host, toolCtx) })
    }
    handles.get(id).host.hidden = false
    handles.get(id).handle.activate?.()
    active = id
  }

  const tabs = ui.tabs({ label: 'Studio tools', items: TOOLS, active: 'code', onChange: show })
  const root = ui.h('div.lt-placeholder-studio', { dataset: { placeholder: 'studio' } }, tabs.el, stage)
  el.appendChild(root)
  show('code')

  return {
    unmount() {
      for (const { handle } of handles.values()) handle.unmount()
      root.remove()
    },
  }
}
