// The studio's part of the top bar (`ctx.app.bar`): back to the library, the cart's
// title (which opens the cart details), undo and redo, Import, Export and Play full
// screen. It only shows state and reports clicks; studio.js decides what they do.

import { displayTitle } from './meta.js'

/** Below this window width Import, Export and Play show their icons only. */
const COMPACT_BELOW = 1240

/**
 * @param {object} o
 * @param {typeof import('../../lib/ui.js')} o.ui
 * @param {import('../../lib/workspace.js').Workspace} o.workspace
 * @param {() => boolean} o.isUnexported  does the cart hold work that was not exported?
 * @param {{ back(): void, details(): void, undo(): void, redo(): void, importCart(): void, exportCart(): void }} o.actions
 * @returns {{ el: HTMLElement, refresh(): void, destroy(): void }}
 */
export function createBar({ ui, workspace, isUnexported, actions }) {
  const { h } = ui

  const backButton = ui.iconButton({ icon: 'arrow-left', label: 'Back to the library', onClick: () => actions.back() })
  backButton.dataset.action = 'back'

  const titleText = h('span.studio-title__text')
  const titleMark = h('span.studio-title__mark', { hidden: true }, 'edited')
  const titleButton = h(
    'button.studio-title',
    { type: 'button', dataset: { action: 'details' }, onClick: () => actions.details() },
    h('span.studio-title__icon', null, ui.icon('cart', { scale: 1 })),
    titleText,
    titleMark
  )
  ui.tooltip(titleButton, 'Cart details: title, author, description…')

  const undoButton = ui.iconButton({ icon: 'undo', label: 'Undo', shortcut: 'mod+z', onClick: () => actions.undo() })
  undoButton.dataset.action = 'undo'
  const redoButton = ui.iconButton({ icon: 'redo', label: 'Redo', shortcut: 'mod+shift+z', onClick: () => actions.redo() })
  redoButton.dataset.action = 'redo'

  // Import, Export and Play are built twice: with their words when there is room,
  // as icons when there is not.
  const wide = typeof matchMedia === 'function' ? matchMedia(`(min-width: ${COMPACT_BELOW}px)`) : null
  const trailing = h('div.studio-bar__group')
  const buildTrailing = () => {
    const compact = wide !== null && !wide.matches
    const make = (o) => {
      const el = compact
        ? ui.iconButton({ icon: o.icon, label: o.title ?? o.label, kind: o.kind ?? 'ghost', onClick: o.onClick, href: o.href })
        : ui.button({ label: o.label, icon: o.icon, kind: o.kind, title: o.title, onClick: o.onClick, href: o.href })
      el.dataset.action = o.action
      return el
    }
    ui.replaceChildren(
      trailing,
      make({ action: 'import', label: 'Import', icon: 'import', kind: 'ghost', title: 'Import a cart: paste its text or choose a file', onClick: () => actions.importCart() }),
      make({ action: 'export', label: 'Export', icon: 'export', kind: 'ghost', title: 'Export the cart as text', onClick: () => actions.exportCart() }),
      make({ action: 'play', label: 'Play', icon: 'fullscreen', kind: compact ? 'default' : undefined, title: 'Play the cart full screen', href: '#play' })
    )
    trailing.dataset.compact = String(compact)
  }
  buildTrailing()
  wide?.addEventListener('change', buildTrailing)

  const el = h(
    'div.studio-bar',
    { role: 'group', 'aria-label': 'Cart' },
    backButton,
    titleButton,
    h('div.studio-bar__group', null, undoButton, redoButton),
    ui.spacer(),
    trailing
  )

  const refresh = () => {
    const title = displayTitle(workspace.cart)
    const edited = isUnexported()
    if (titleText.textContent !== title) titleText.textContent = title
    titleMark.hidden = !edited
    titleButton.setAttribute('aria-label', `Cart details: ${title}${edited ? ' (edited, not exported)' : ''}`)
    undoButton.disabled = !workspace.canUndo
    redoButton.disabled = !workspace.canRedo
    const undoLabel = workspace.canUndo && workspace.undoLabel ? `Undo: ${workspace.undoLabel}` : 'Undo'
    const redoLabel = workspace.canRedo && workspace.redoLabel ? `Redo: ${workspace.redoLabel}` : 'Redo'
    if (undoButton.getAttribute('aria-label') !== undoLabel) undoButton.setAttribute('aria-label', undoLabel)
    if (redoButton.getAttribute('aria-label') !== redoLabel) redoButton.setAttribute('aria-label', redoLabel)
  }
  refresh()

  return {
    el,
    refresh,
    destroy() {
      wide?.removeEventListener('change', buildTrailing)
      el.remove()
    },
  }
}
