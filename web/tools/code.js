// PLACEHOLDER for the Code tool (docs/spec/08-web.md §6). Replace this file.
//
// A tool exports mount(el, ctx) → { unmount(), activate?(), deactivate?() }.
//   ctx = { workspace, runtime, ui, app: { navigate(hash), run(), stop() } }
// Keep no global state, listen to workspace events, remove the listeners in unmount.
// Helpers go in web/tools/code/; styles in web/styles/tool-code.css (already linked).

import { mountPlaceholder, cartTitle } from '../lib/ui/placeholder.js'

export function mount(el, ctx) {
  return mountPlaceholder(el, {
    name: 'code',
    title: 'Code',
    icon: 'code',
    text: 'The Wick editor will be here: highlighting, error markers, find.',
    facts: [`Cart: ${cartTitle(ctx.workspace)}`],
  })
}
