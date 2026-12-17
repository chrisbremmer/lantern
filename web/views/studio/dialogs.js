// The studio's dialogs: cart details, import, export, and the questions asked before
// work that has not been exported is left or replaced. All of them are built from the
// kit's `dialog` (never alert/confirm/prompt: docs/spec/08-web.md §1).

import { META_FIELDS, readMeta, validateMeta, displayTitle } from './meta.js'
import { readCartText, exportFilename, describeUnwritable } from './cart-io.js'

/**
 * Edit the cart's header. Resolves with the validated values when the user saves, or
 * null when the dialog was cancelled.
 *
 * @param {typeof import('../../lib/ui.js')} ui
 * @param {any} cart
 * @param {{ focus?: string }} [options]  focus: the key of the field to start in
 * @returns {Promise<import('./meta.js').MetaValues | null>}
 */
export function metaDialog(ui, cart, { focus = 'title' } = {}) {
  const { h } = ui
  const current = readMeta(cart)
  /** @type {Record<string, ReturnType<typeof ui.textField>>} */
  const fields = {}
  for (const field of META_FIELDS) {
    const control = ui.textField({
      label: field.label,
      value: current[field.key],
      placeholder: field.placeholder,
      hint: field.hint || undefined,
      maxLength: field.maxLength,
      mono: field.mono,
      onInput: () => control.setError(null),
    })
    control.input.name = field.key
    control.input.dataset.field = field.key
    if (field.key === 'poster') control.input.inputMode = 'numeric'
    if (field.key === focus) control.input.dataset.autofocus = ''
    fields[field.key] = control
  }
  const body = h(
    'form.studio-meta',
    { onSubmit: (event) => event.preventDefault(), 'aria-label': 'Cart details' },
    fields.title.el,
    fields.author.el,
    fields.desc.el,
    h('div.studio-meta__group', null, h('p.studio-meta__legend', null, 'On the library card'), h('div.studio-meta__pair', null, fields.genre.el, fields.poster.el), fields.demo.el)
  )
  return ui.dialog({
    title: 'Cart details',
    icon: 'cart',
    size: 'md',
    class: 'studio-dialog-meta',
    body,
    actions: [
      { label: 'Cancel', kind: 'ghost', value: null },
      {
        label: 'Save details',
        kind: 'primary',
        icon: 'check',
        onClick: (close) => {
          const typed = {}
          for (const field of META_FIELDS) typed[field.key] = fields[field.key].value
          const checked = validateMeta(typed)
          for (const field of META_FIELDS) fields[field.key].setError(checked.errors[field.key] ?? null)
          if (checked.ok) {
            close(checked.values)
            return
          }
          const first = META_FIELDS.find((field) => checked.errors[field.key])
          if (first) fields[first.key].focus()
        },
      },
    ],
  })
}

/**
 * Ask for a cart: paste its text, or choose a file. Resolves with
 * `{ text, source }` once the text parses as a cart and `beforeLoad` (if given) agreed,
 * or null when the dialog was cancelled. The dialog stays open, with the problem
 * spelled out, while the text is not a cart.
 *
 * @param {typeof import('../../lib/ui.js')} ui
 * @param {{ beforeLoad?: (cart: any) => Promise<boolean> }} [options]  beforeLoad: asked
 *   before the dialog closes (for "replace your cart?"); the pasted text is kept if the
 *   answer is no
 * @returns {Promise<{ text: string, source: string | null, warnings: object[] } | null>}
 */
export function importDialog(ui, { beforeLoad } = {}) {
  const { h } = ui
  /** @type {string | null} */
  let source = null
  const area = ui.textField({
    label: 'Cart text',
    multiline: true,
    rows: 12,
    mono: true,
    placeholder: 'lantern cart v1\ntitle: …',
    onInput: () => {
      showError(null)
      source = null
      fileNote.textContent = ''
    },
  })
  area.input.wrap = 'off'
  area.input.dataset.autofocus = ''
  area.input.dataset.field = 'cart-text'
  // The reasons a cart did not load run over several lines, one problem per line.
  const errorBox = h('div.studio-import__error', { role: 'alert', hidden: true, id: ui.uid('import-error') })
  const showError = (message) => {
    errorBox.hidden = !message
    errorBox.textContent = message ?? ''
    if (message) {
      area.input.setAttribute('aria-invalid', 'true')
      area.input.setAttribute('aria-errormessage', errorBox.id)
    } else {
      area.input.removeAttribute('aria-invalid')
      area.input.removeAttribute('aria-errormessage')
    }
  }
  const fileNote = h('span.studio-import__file', { role: 'status' })
  const chooseButton = ui.button({
    label: 'Choose a file…',
    icon: 'file',
    onClick: async () => {
      const [file] = await ui.pickFile({ accept: '.lantern,.txt,text/plain' })
      if (!file) return
      try {
        area.set(await file.text())
        source = file.name
        showError(null)
        fileNote.textContent = `${file.name} is in the box. Press Load cart.`
      } catch {
        showError(`"${file.name}" could not be read.`)
      }
    },
  })
  chooseButton.dataset.action = 'choose-file'
  let busy = false
  return ui.dialog({
    title: 'Import a cart',
    icon: 'import',
    size: 'lg',
    class: 'studio-dialog-import',
    body: [
      h('p', null, 'Paste the text of a cart here, or choose a .lantern file. You can also drop a file anywhere on the studio.'),
      area.el,
      errorBox,
      h('div.studio-import__row', null, chooseButton, fileNote),
    ],
    actions: [
      { label: 'Cancel', kind: 'ghost', value: null },
      {
        label: 'Load cart',
        kind: 'primary',
        icon: 'import',
        onClick: async (close) => {
          if (busy) return
          const read = readCartText(area.value, source ? { source } : {})
          if (!read.ok) {
            showError(read.message)
            area.input.focus()
            return
          }
          busy = true
          try {
            if (beforeLoad && !(await beforeLoad(read.cart))) return
          } finally {
            busy = false
          }
          close({ text: read.text, source, warnings: read.warnings })
        },
      },
    ],
  })
}

/**
 * Show the cart as text with Copy as the main action and Save file as the second
 * (docs/spec/08-web.md §1). Resolves, when the dialog closes, with whether the user
 * copied or saved the text.
 *
 * @param {typeof import('../../lib/ui.js')} ui
 * @param {import('../../lib/workspace.js').Workspace} workspace
 * @returns {Promise<{ exported: boolean, text: string | null }>}
 */
export async function exportCartDialog(ui, workspace) {
  const text = workspace.textOrNull()
  if (text === null) {
    await ui.dialog({
      title: 'This cart cannot be exported yet',
      icon: 'warning',
      size: 'md',
      body: ui.h('p.studio-prewrap', null, describeUnwritable(workspace.problems())),
      actions: [{ label: 'OK', kind: 'primary', value: null }],
    })
    return { exported: false, text: null }
  }
  // The kit's export dialog does not say whether the text was taken, so watch its two
  // export buttons: a press on either counts as "the user has a copy".
  let exported = false
  const before = new Set(document.querySelectorAll('.lt-dialog'))
  const watch = (event) => {
    const button = event.target instanceof Element ? event.target.closest('.lt-dialog button') : null
    if (!button || before.has(button.closest('.lt-dialog'))) return
    if (/copy to clipboard|save file/i.test(button.textContent ?? '')) exported = true
  }
  document.addEventListener('click', watch, true)
  try {
    await ui.exportDialog({
      title: 'Export cart',
      text,
      filename: exportFilename(workspace.cart, workspace.slug),
      note: `The whole of “${displayTitle(workspace.cart)}” as text: code, sprites, map and sound. Copy it somewhere safe, or paste it into Import later.`,
      label: 'Cart text',
    })
  } finally {
    document.removeEventListener('click', watch, true)
  }
  return { exported, text }
}

/**
 * Asked before the workspace cart is replaced while it has work that was not exported.
 * @param {typeof import('../../lib/ui.js')} ui
 * @param {{ title: string, incoming: string }} o  the cart being replaced; what replaces it
 * @returns {Promise<'replace' | 'export' | 'keep'>}
 */
export async function replaceDialog(ui, { title, incoming }) {
  const answer = await ui.dialog({
    title: 'Replace your cart?',
    icon: 'warning',
    size: 'md',
    class: 'studio-dialog-replace',
    body: `“${title}” has changes that have not been exported.\n\nLoading ${incoming} replaces it, and those changes cannot be brought back.`,
    actions: [
      { label: 'Keep my cart', kind: 'ghost', value: 'keep' },
      { label: 'Export first…', icon: 'export', value: 'export' },
      { label: 'Replace it', kind: 'danger', value: 'replace' },
    ],
  })
  return answer ?? 'keep'
}

/**
 * Asked when leaving the studio for the library with work that was not exported.
 * @param {typeof import('../../lib/ui.js')} ui
 * @param {{ title: string, draftSaved: boolean }} o  draftSaved: the cart reached this
 *   browser's storage, so it will still be here after a reload
 * @returns {Promise<'leave' | 'export' | 'stay'>}
 */
export async function leaveDialog(ui, { title, draftSaved }) {
  const body = draftSaved
    ? `“${title}” has changes that have not been exported.\n\nThey are saved as a draft in this browser and will be here when you come back to the studio, but they exist nowhere else. Export the cart to keep a copy of your own.`
    : `“${title}” has changes that have not been exported.\n\nThis browser is not letting Lantern keep a draft, so the changes last only until the page is closed or reloaded. Export the cart to keep them.`
  const answer = await ui.dialog({
    title: 'Unsaved changes',
    icon: 'warning',
    size: 'md',
    class: 'studio-dialog-leave',
    body,
    actions: [
      { label: 'Keep editing', kind: 'ghost', value: 'stay' },
      { label: 'Export…', icon: 'export', value: 'export', kind: draftSaved ? undefined : 'primary' },
      { label: 'Go to the library', icon: 'library', value: 'leave', kind: draftSaved ? 'primary' : undefined },
    ],
  })
  return answer ?? 'stay'
}
