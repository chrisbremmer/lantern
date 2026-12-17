// PLACEHOLDER for the library view (docs/spec/08-web.md §6). Replace this file.
//
// A view exports mount(el, ctx) → { unmount(), update?(route) }.
//   el          an empty element that fills the area under the top bar; it scrolls
//   ctx.route   { view, slug, page, hash } — see web/lib/router.js
//   ctx.workspace, ctx.ui, ctx.app — see docs/web-style-guide.md, "The shell"
// Styles go in web/styles/library.css (already linked from index.html).

import { mountPlaceholder } from '../lib/ui/placeholder.js'

export function mount(el, ctx) {
  return mountPlaceholder(el, {
    name: 'library',
    title: 'Library',
    icon: 'library',
    text: 'The shelf of cartridges will be here: a live poster for every game, with Play and Open in studio.',
    links: [
      { label: 'Open the studio', href: '#studio', icon: 'studio', kind: 'primary' },
      { label: 'Read the manual', href: '#manual', icon: 'book' },
    ],
  })
}
