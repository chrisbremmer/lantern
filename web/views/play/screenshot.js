// The player's screenshot: the frame on screen as a picture the user can copy or keep.
// Downloads and the clipboard may both be refused where the page is hosted
// (docs/spec/08-web.md §1), so the picture itself is always shown: a long press or a
// right click on it still works when nothing else does.

import * as ui from '../../lib/ui.js'

const { h } = ui

/** Saved and copied pictures are enlarged this many times: 576 × 384. */
export const EXPORT_SCALE = 3

/** A file name for a screenshot: "glow-worm.png". */
export function screenshotName(title) {
  const stem = String(title ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return `${stem || 'lantern'}.png`
}

function enlarge(source, scale) {
  const canvas = document.createElement('canvas')
  canvas.width = source.width * scale
  canvas.height = source.height * scale
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  }
  return canvas
}

function toBlob(canvas) {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), 'image/png')
    } catch {
      resolve(null)
    }
  })
}

/**
 * Show a screenshot in a dialog with Copy and Save.
 *
 * @param {object} o
 * @param {HTMLCanvasElement | null} o.frame  `runtime.screenshot()`: the frame at 1×
 * @param {string} o.title                    the game's title
 * @returns {Promise<void>} resolves when the dialog closes
 */
export async function showScreenshot({ frame, title }) {
  if (!frame) {
    ui.toast('There is no picture to take yet.', 'error')
    return
  }
  const big = enlarge(frame, EXPORT_SCALE)
  // Made before the dialog opens, so that Copy can hand it to the clipboard inside the click.
  const blob = await toBlob(big)
  const name = screenshotName(title)

  const stage = h('div.play-shot__stage')
  const picture = ui.pixelCanvas({ width: frame.width, height: frame.height, fit: stage, max: 2, label: `Screenshot of ${title}` })
  picture.ctx?.drawImage(frame, 0, 0)
  stage.appendChild(picture.el)
  const status = h('p.play-shot__status', { role: 'status' }, `${big.width} × ${big.height} pixels`)

  const copy = async () => {
    if (!blob) {
      status.textContent = 'The picture could not be prepared for the clipboard. Right-click or long-press it to copy or save it.'
      return
    }
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      status.textContent = 'Copied to the clipboard.'
      ui.toast('Screenshot copied', 'ok')
    } catch {
      status.textContent = 'The clipboard is not available here. Right-click or long-press the picture to copy or save it.'
    }
  }

  const dialog = ui.dialog({
    title: 'Screenshot',
    icon: 'camera',
    size: 'md',
    class: 'play-shot',
    body: [stage, status],
    actions: [
      { label: 'Close', kind: 'ghost', value: null },
      {
        label: 'Save file',
        icon: 'save',
        onClick: () => {
          const started = blob !== null && ui.saveFile(name, blob, 'image/png')
          status.textContent = started ? `Asked the browser to save ${name}. If nothing arrives, use Copy.` : 'This page is not allowed to save files. Use Copy instead.'
        },
      },
      { label: 'Copy image', icon: 'copy', kind: 'primary', onClick: copy },
    ],
  })
  // The stage has its size only once it is in the page.
  requestAnimationFrame(() => picture.refit())
  try {
    await dialog
  } finally {
    picture.destroy()
  }
}
