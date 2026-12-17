// PLACEHOLDER for the player view (docs/spec/08-web.md §6). Replace this file.
//
// A view exports mount(el, ctx) → { unmount(), update?(route) }.
//   ctx.route.slug   the library game to run (#play-<slug>), or null for the
//                    workspace cart (#play)
// Use ui.screenFrame() for the screen so the glow matches the studio's preview.
// Styles go in web/styles/play.css (already linked from index.html).

import { mountPlaceholder, cartTitle } from '../lib/ui/placeholder.js'

export function mount(el, ctx) {
  const slug = ctx.route.slug
  return mountPlaceholder(el, {
    name: 'play',
    title: 'Player',
    icon: 'play',
    text: 'The console screen, its glow and the controls will be here.',
    facts: [slug ? `Library game: ${slug}` : `Workspace cart: ${cartTitle(ctx.workspace)}`],
    links: [
      { label: 'Back to the library', href: '#library', icon: 'library' },
      { label: 'Open in studio', href: slug ? `#studio-${slug}` : '#studio', icon: 'studio' },
    ],
  })
}
