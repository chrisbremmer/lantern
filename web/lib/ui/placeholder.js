// What a view or tool shows until its real module is written. Used only by the
// placeholder files in web/views/ and web/tools/; delete the import when you replace one.

import { h, heading, icon } from './dom.js'
import { button } from './controls.js'

/**
 * Fill `el` with a "this part is being built" screen and return the lifecycle handle
 * the shell expects.
 *
 * @param {HTMLElement} el
 * @param {object} o
 * @param {string} o.name      'library', 'code' … (becomes data-placeholder, for tests)
 * @param {string} o.title     shown in the console font
 * @param {string} o.icon
 * @param {string} o.text      one or two sentences on what will be here
 * @param {string[]} [o.facts] lines of context (the route's arguments, the cart's title)
 * @param {{ label: string, href: string, icon?: string, kind?: string }[]} [o.links]
 * @returns {{ unmount(): void, activate(): void, deactivate(): void }}
 */
export function mountPlaceholder(el, { name, title, icon: iconName, text, facts = [], links = [] }) {
  const root = h(
    'div.lt-placeholder',
    { dataset: { placeholder: name } },
    h('div.lt-placeholder__icon', null, icon(iconName, { scale: 4 })),
    heading(title, { level: 1, scale: 3 }),
    h('p.lt-placeholder__text', null, text),
    facts.length > 0 && h('ul.lt-placeholder__facts', null, facts.map((fact) => h('li', null, fact))),
    links.length > 0 && h('div.lt-placeholder__links', null, links.map((link) => button({ label: link.label, href: link.href, icon: link.icon, kind: link.kind })))
  )
  el.appendChild(root)
  return {
    unmount() {
      root.remove()
    },
    activate() {
      root.dataset.active = 'true'
    },
    deactivate() {
      root.dataset.active = 'false'
    },
  }
}

/** The title of the cart in a workspace, or a stand-in while there is none. */
export function cartTitle(workspace) {
  try {
    return workspace?.cart?.meta?.title || 'Untitled cart'
  } catch {
    return 'Untitled cart'
  }
}
