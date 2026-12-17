// Manual blocks (book.js) → DOM. The only module of the manual, besides the view
// itself, that touches the document.

import * as ui from '../../lib/ui.js'
import { highlight, spansByLine } from './highlight.js'
import { isExample, exampleShotTick } from './examples.js'
import { inlineText } from './markup.js'

const { h } = ui

/**
 * @typedef {object} RenderEnv
 * @property {(target: string) => string} href   link target → the hash to put in an <a>
 * @property {(block: any, button: HTMLElement) => void} onTry   "Try it" was pressed
 * @property {(canvas: HTMLCanvasElement, block: any) => void} picture   draw an example's screen when it comes into view
 * @property {number} columns   how many characters of the console font fit across the page at scale 1
 */

const ASCII = /^[\x20-\x7e]*$/

/**
 * Render inline markup.
 * @param {import('./markup.js').Inline[]} inline
 * @param {RenderEnv} env
 * @returns {(Node | string)[]}
 */
export function renderInline(inline, env) {
  return inline.map((node) => {
    switch (node.t) {
      case 'text':
        return node.v
      case 'code':
        return h('code', null, node.v)
      case 'kbd':
        return ui.kbd(node.v)
      case 'strong':
        return h('strong', null, renderInline(node.c, env))
      case 'em':
        return h('em', null, renderInline(node.c, env))
      case 'link':
        return h('a', { href: env.href(node.href), class: node.auto ? 'manual-reflink' : null }, renderInline(node.c, env))
      default:
        return ''
    }
  })
}

/**
 * Render a list of blocks.
 * @param {any[]} blocks
 * @param {RenderEnv} env
 * @returns {Node[]}
 */
export function renderBlocks(blocks, env) {
  const out = []
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i]
    // A trace block belongs to the example before it: one figure, code then output.
    if (block.type === 'code' && block.lang === 'trace' && i > 0 && isExample(blocks[i - 1])) continue
    const next = blocks[i + 1]
    const trace = isExample(block) && next && next.type === 'code' && next.lang === 'trace' ? next : null
    const node = renderBlock(block, env, trace)
    if (node) out.push(node)
  }
  return out
}

function renderBlock(block, env, trace) {
  switch (block.type) {
    case 'heading':
      return renderHeading(block, env)
    case 'para':
      return h('p', null, renderInline(block.inline, env))
    case 'list':
      return h(block.ordered ? 'ol' : 'ul', null, block.items.map((item) => h('li', null, renderInline(item, env))))
    case 'table':
      return renderTable(block, env)
    case 'code':
      return renderCode(block, env, trace)
    case 'callout':
      return renderCallout(block, env)
    case 'signature':
      return renderSignature(block)
    case 'palette':
      return renderPalette(block)
    case 'sprites':
      return renderSprites(block)
    case 'font':
      return renderFont(env)
    default:
      return null
  }
}

function renderHeading(block, env) {
  if (block.level <= 2 && ASCII.test(block.text)) {
    // The console's own font, at 3 UI pixels for the page title and 2 for a section.
    const scale = block.level === 1 ? (env.columns >= 84 ? 3 : 2) : 2
    const wrap = Math.max(8, Math.floor(env.columns / scale))
    const el = ui.heading(block.text, { level: block.level, scale, wrap, color: block.level === 1 ? 'lantern' : 'paper', class: `manual-h manual-h${block.level}` })
    if (block.id) el.id = anchorId(block.id)
    return el
  }
  const tag = `h${Math.min(block.level, 6)}`
  return h(tag, { class: [`manual-h`, `manual-h${block.level}`, block.entry && 'manual-entry'], id: block.id ? anchorId(block.id) : undefined }, renderInline(block.inline, env))
}

/** The DOM id of a section. Prefixed so that it can never collide with the app's ids. */
export function anchorId(id) {
  return `manual-s-${id}`
}

function renderTable(block, env) {
  const hasHead = block.head.some((cell) => cell.length > 0)
  const table = h(
    'table',
    null,
    hasHead && h('thead', null, h('tr', null, block.head.map((cell) => h('th', { scope: 'col' }, renderInline(cell, env))))),
    h(
      'tbody',
      null,
      block.rows.map((row) => h('tr', null, row.map((cell, index) => (index === 0 && !hasHead ? h('th', { scope: 'row' }, renderInline(cell, env)) : h('td', null, renderInline(cell, env))))))
    )
  )
  return h('div', { class: ['manual-table', block.compact && 'manual-table--compact', block.wide && 'manual-table--wide', !hasHead && 'manual-table--facts'] }, table)
}

const CALLOUTS = { note: ['info', 'Note'], tip: ['lantern', 'Tip'], warn: ['warning', 'Careful'] }

function renderCallout(block, env) {
  const [icon, label] = CALLOUTS[block.kind] ?? CALLOUTS.note
  return h(
    'aside',
    { class: ['manual-callout', `manual-callout--${block.kind}`] },
    h('div.manual-callout__label', null, ui.icon(icon, { scale: 1 }), label),
    h('div.manual-callout__body', null, renderBlocks(block.blocks, env))
  )
}

function renderSignature(block) {
  return h(
    'div.manual-sig',
    null,
    h('pre.manual-sig__call', null, h('code', null, spanNodes(highlight('wick', block.text)))),
    block.result && h('div.manual-sig__result', null, h('span.manual-sig__arrow', { 'aria-hidden': 'true' }, 'gives'), ' ', block.result),
    block.summary && h('p.manual-sig__summary', null, block.summary)
  )
}

function renderPalette(block) {
  return h(
    'ul.manual-palette',
    { 'aria-label': 'The 16 colours of Lantern-16' },
    block.colors.map((color) =>
      h(
        'li.manual-swatch',
        null,
        h('span.manual-swatch__chip', { style: { '--chip': `var(--pal-${color.index})` }, 'aria-hidden': 'true' }),
        h('span.manual-swatch__index', null, String(color.index)),
        h('span.manual-swatch__name', null, color.name),
        h('code.manual-swatch__hex', null, color.hex)
      )
    )
  )
}

function renderSprites(block) {
  const flagWords = (flags) => {
    const bits = []
    for (let bit = 0; bit < 8; bit++) if (flags & (1 << bit)) bits.push(bit)
    return bits.length === 0 ? 'no flags' : `flag bit ${bits.join(', ')}`
  }
  return h(
    'ul.manual-sprites',
    { 'aria-label': 'Sprites of the example cart' },
    block.sprites.map((sprite) =>
      h(
        'li.manual-sprite',
        null,
        h('span.manual-sprite__art', null, ui.pixelArt(sprite.rows, { scale: 6, label: `Sprite ${sprite.n}` })),
        h('span.manual-sprite__n', null, `sprite ${sprite.n}`),
        h('span.manual-sprite__flags', null, flagWords(sprite.flags))
      )
    )
  )
}

function renderFont(env) {
  // All 95 glyphs, 16 to a row on a narrow page and 32 on a wide one.
  const perRow = env.columns >= 72 ? 32 : 16
  let text = ''
  for (let code = 32; code < 127; code++) {
    text += String.fromCharCode(code)
    if ((code - 31) % perRow === 0 && code < 126) text += '\n'
  }
  return h('div.manual-font', null, ui.pixelText(text, { scale: 2, color: 'paper', lineHeight: 10, label: 'Every character of the built-in font, from space to tilde' }))
}

function spanNodes(spans) {
  return spans.map((span) => {
    if (span.kind === 'plain') return span.text
    if (span.kind === 'pixel') return h('span', { class: 'manual-tok--pixel', style: { '--chip': `var(--pal-${span.color})` } }, span.text)
    return h('span', { class: `manual-tok--${span.kind}` }, span.text)
  })
}

/** Code no wider than this many characters leaves room for its picture beside it. */
const SIDE_COLUMNS = 60

const LANGUAGE = { wick: 'Wick', cart: 'Cart', lantern: 'Cart text', text: '', trace: 'Trace log' }

function renderCode(block, env, trace) {
  const example = isExample(block)
  const lines = spansByLine(highlight(block.lang, block.text))
  const marks = Array.isArray(block.marks) ? block.marks : null
  const code = h(
    'code',
    null,
    lines.map((spans, index) => h('span', { class: ['manual-code__line', marks && marks[index] && 'is-new'] }, spanNodes(spans), '\n'))
  )
  const pre = h('pre.manual-code__pre', { 'aria-label': block.flags.title ? `Code: ${block.flags.title}` : 'Code' }, code)

  const title = block.step ? `Step ${block.step}: the program so far` : (block.flags.title ?? '')
  const status = []
  if (block.flags.error) status.push(h('span.manual-code__status.manual-code__status--error', null, ui.icon('error', { scale: 1 }), `Does not compile: ${block.flags.error}`))
  if (block.flags.fault) status.push(h('span.manual-code__status.manual-code__status--error', null, ui.icon('warning', { scale: 1 }), `Stops with the fault ${block.flags.fault}`))
  if (marks && marks.some(Boolean)) status.push(h('span.manual-code__status.manual-code__status--new', null, h('i.manual-code__key', { 'aria-hidden': 'true' }), 'new in this step'))

  const actions = []
  if (example) {
    actions.push(
      ui.iconButton({
        icon: 'copy',
        label: 'Copy this code',
        size: 'sm',
        onClick: async () => {
          ui.toast((await ui.copyText(block.text)) ? 'Copied' : 'Could not copy: select the text instead', 'info')
        },
      })
    )
  }
  if (block.flags.try) {
    const button = ui.button({ label: 'Try it', icon: 'play', kind: 'primary', size: 'sm', title: 'Open this example in the studio', onClick: () => env.onTry(block, button) })
    button.classList.add('manual-try')
    actions.push(button)
  }

  const head =
    title || status.length > 0 || actions.length > 0 || LANGUAGE[block.lang]
      ? h(
          'figcaption.manual-code__head',
          null,
          h('span.manual-code__lang', null, LANGUAGE[block.lang] ?? block.lang),
          title && h('span.manual-code__title', null, title),
          status,
          h('span.manual-code__actions', null, actions)
        )
      : null

  const shotTick = example ? exampleShotTick(block) : null
  let shot = null
  if (shotTick !== null) {
    const canvas = h('canvas.manual-shot__screen', { width: 192, height: 128, role: 'img', 'aria-label': `The screen this ${block.step ? 'step' : 'example'} draws` })
    shot = h('div.manual-shot', { dataset: { state: 'waiting' } }, canvas, h('span.manual-shot__note', null, block.step ? `After step ${block.step}` : 'What it draws'))
    env.picture(canvas, block)
  }
  // The picture sits beside short code, above a tutorial step and below wide code.
  const longest = block.text.split('\n').reduce((n, line) => Math.max(n, line.length), 0)
  const place = !shot ? null : block.step ? 'above' : longest <= SIDE_COLUMNS ? 'side' : 'below'

  const output = trace
    ? h('div.manual-trace', null, h('div.manual-trace__label', null, ui.icon('debug', { scale: 1 }), 'Trace log'), h('pre.manual-trace__pre', null, trace.text))
    : null

  return h(
    'figure',
    {
      class: ['manual-code', `manual-code--${block.lang}`, place && `manual-code--shot-${place}`, block.flags.error && 'manual-code--bad', block.step && 'manual-code--step'],
      dataset: { lang: block.lang, try: block.flags.try ? 'yes' : undefined, step: block.step ? String(block.step) : undefined },
    },
    head,
    h('div.manual-code__body', null, place === 'above' ? [shot, pre] : [pre, shot]),
    output
  )
}

/** The text of a heading block, for labels. */
export function headingLabel(block) {
  return block.text ?? inlineText(block.inline ?? [])
}
