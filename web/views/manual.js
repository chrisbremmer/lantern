// PLACEHOLDER for the manual view (docs/spec/08-web.md §6). Replace this file.
//
// A view exports mount(el, ctx) → { unmount(), update?(route) }.
//   ctx.route.page   the manual page (#manual-<page>), or null for the contents
// Export update(route) to move between pages without being unmounted: the shell
// calls it when the hash changes from one #manual-… to another.
// Styles go in web/styles/manual.css (already linked from index.html).

import { mountPlaceholder } from '../lib/ui/placeholder.js'

export function mount(el, ctx) {
  let handle = show(el, ctx.route)
  return {
    update(route) {
      handle.unmount()
      handle = show(el, route)
    },
    unmount() {
      handle.unmount()
    },
  }
}

function show(el, route) {
  return mountPlaceholder(el, {
    name: 'manual',
    title: 'Manual',
    icon: 'book',
    text: 'The quick start, the tutorial, the Wick guide and the reference will be here.',
    facts: [route.page ? `Page: ${route.page}` : 'Contents'],
    links: [
      { label: 'Contents', href: '#manual', icon: 'book' },
      { label: 'A page', href: '#manual-wick', icon: 'file' },
      { label: 'Back to the library', href: '#library', icon: 'library' },
    ],
  })
}
