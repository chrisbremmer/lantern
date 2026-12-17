// PLACEHOLDER for the Sound tool (docs/spec/08-web.md §6). Replace this file.
//
// A tool exports mount(el, ctx) → { unmount(), activate?(), deactivate?() }.
//   ctx = { workspace, runtime, ui, app: { navigate(hash), run(), stop() } }
// Keep no global state, listen to workspace events, remove the listeners in unmount.
// Helpers go in web/tools/sound/; styles in web/styles/tool-sound.css (already linked).

import { mountPlaceholder, cartTitle } from '../lib/ui/placeholder.js'

export function mount(el, ctx) {
  return mountPlaceholder(el, {
    name: 'sound',
    title: 'Sound',
    icon: 'sound',
    text: 'Instruments, the pattern tracker and songs will be here.',
    facts: [`Cart: ${cartTitle(ctx.workspace)}`],
  })
}
