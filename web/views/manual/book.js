// The manual as one object: every page parsed, every generated table filled in from
// src/spec/, every section given an address. No DOM.
//
//   const manual = buildManual(files)        // files: { 'pages/start.md': '…', … }
//   manual.pages                             // in reading order
//   manual.resolve('wick-types')             // → { page, anchor } for #manual-wick-types
//   manual.examples                          // every code example, for the tests
//
// Directives ({{name args}} on a line of its own) are where the manual generates
// content instead of repeating the specification by hand:
//
//   {{builtins graphics}}        the full entries of a reference group
//   {{builtin-table [group]}}    a summary table of a group, or of every group
//   {{constants}}                the built-in constants
//   {{memory-map}} {{registers}} {{audio-map}}     from src/spec/memory.js
//   {{palette}}                  the 16 colours with swatches
//   {{faults}} {{opcodes}}       from src/spec/isa.js
//   {{step N}}                   tutorial step N: its code, a picture and "Try it"
//   {{example-sprites}}          the sprites of the example cart
//   {{font}}                     every glyph of the built-in font

import { OPCODES, FAULTS, BUILTIN_CONSTS } from '../../../src/spec/isa.js'
import { MEM, REG, AUDIO, DEFAULT_PALETTE, PALETTE_NAMES } from '../../../src/spec/memory.js'
import { parseCart } from '../../../src/cart/text.js'
import { NAV, TUTORIAL_STEPS, ASSETS_FILE, BUILTINS_FILE, pageFile, stepFile, manualFiles } from '../../manual/index.js'
import { REGION_NOTES, REGISTER_NOTES, FAULT_NOTES, OPCODE_NOTES } from '../../manual/hardware.js'
import { parseMarkup, parseInline, slugOf, walkBlocks, blockText } from './markup.js'
import { builtinReference, GROUPS, describeKinds, describeResult } from './reference.js'
import { isExample } from './examples.js'

/**
 * @typedef {import('./markup.js').Block} Block
 * @typedef {import('./markup.js').Inline} Inline
 *
 * @typedef {object} Section
 * @property {string} id        unique in its page; '' for the page's opening
 * @property {string} route     the argument of #manual-…: 'wick-types', 'fn-clear'
 * @property {number} level     1 for the page itself, else 2 or 3
 * @property {string} title
 * @property {string} text      the section's words, for the search
 * @property {string} [entry]   the built-in this section describes
 *
 * @typedef {object} Page
 * @property {string} id
 * @property {string} title     from the page's "# Title"
 * @property {string} label     the short name in the contents
 * @property {string} summary
 * @property {string} group     the contents group it is listed under
 * @property {Block[]} blocks   after directives were filled in
 * @property {Section[]} sections
 *
 * @typedef {{ page: string, line: number, block: any, label: string }} ManualExample
 */

const hex4 = (n) => '0x' + n.toString(16).toUpperCase().padStart(4, '0')
const thousands = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, ',')
const cell = (text) => parseInline(text)
const codeCell = (text) => [{ t: /** @type {'code'} */ ('code'), v: text }]

/**
 * Build the manual from the text of its files.
 * @param {Record<string, string>} files  keyed by path relative to web/manual/
 * @returns {ReturnType<typeof assemble>}
 * @throws {Error} naming the file and line when the content is malformed
 */
export function buildManual(files) {
  for (const file of manualFiles()) {
    if (typeof files[file] !== 'string') throw new Error(`The manual file web/manual/${file} is missing.`)
  }
  return assemble(files)
}

/**
 * Load every file of the manual and build it.
 * @param {(file: string) => Promise<string>} readText  reads web/manual/<file>
 */
export async function loadManual(readText) {
  const names = manualFiles()
  const texts = await Promise.all(names.map((name) => readText(name)))
  return buildManual(Object.fromEntries(names.map((name, index) => [name, texts[index]])))
}

/**
 * Share one load of the manual between everyone who asks, but never a failed one: when
 * a load fails, the next call starts a fresh one (the "Try again" of the error card).
 *
 *   const open = manualLoader(readText, (manual) => ({ manual, index: buildIndex(manual) }))
 *   await open()   // fetches and builds
 *   await open()   // the same result, no fetch
 *
 * @template T
 * @param {(file: string) => Promise<string>} readText  reads web/manual/<file>
 * @param {(manual: Awaited<ReturnType<typeof loadManual>>) => T} [then]  what to make of it
 * @returns {() => Promise<T>}
 */
export function manualLoader(readText, then = (manual) => /** @type {any} */ (manual)) {
  /** @type {Promise<T> | null} */
  let loading = null
  return () => {
    if (loading === null) {
      const attempt = loadManual(readText).then(then)
      loading = attempt
      attempt.catch(() => {
        if (loading === attempt) loading = null
      })
    }
    return loading
  }
}

function assemble(files) {
  const assetsText = files[ASSETS_FILE]
  const assets = parseCart(assetsText)
  if (!assets.ok) throw new Error(`web/manual/${ASSETS_FILE} is not a valid cart: ${assets.errors.map((e) => `line ${e.line}: ${e.message}`).join('; ')}`)

  const reference = builtinReference(files[BUILTINS_FILE])
  const steps = loadSteps(files)
  const ctx = { reference, steps, assets: assets.cart }

  /** @type {Page[]} */
  const pages = []
  for (const group of NAV) {
    for (const info of group.pages) {
      try {
        pages.push(buildPage(info, group.title, files[pageFile(info.id)], ctx))
      } catch (error) {
        throw new Error(`web/manual/${pageFile(info.id)}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
  }
  const byId = new Map(pages.map((page) => [page.id, page]))

  // Where each built-in is described, so that `fn-clear` is an address of its own.
  /** @type {Map<string, { page: Page, anchor: string }>} */
  const aliases = new Map()
  for (const page of pages) {
    for (const section of page.sections) {
      if (section.entry && !aliases.has(section.id)) aliases.set(section.id, { page, anchor: section.id })
    }
  }
  const longestFirst = [...pages].sort((a, b) => b.id.length - a.id.length)

  /**
   * Find what a route argument names.
   * @param {string | null | undefined} arg  the part after "#manual-", or nothing for the contents
   * @returns {{ page: Page | null, anchor: string | null } | null} null when nothing has that address
   */
  function resolve(arg) {
    if (arg === null || arg === undefined || arg === '') return { page: null, anchor: null }
    const page = byId.get(arg)
    if (page) return { page, anchor: null }
    const alias = aliases.get(arg)
    if (alias) return alias
    for (const candidate of longestFirst) {
      if (!arg.startsWith(candidate.id + '-')) continue
      const anchor = arg.slice(candidate.id.length + 1)
      if (candidate.sections.some((section) => section.id === anchor)) return { page: candidate, anchor }
    }
    return null
  }

  autolink(pages, reference, aliases)

  /** @type {ManualExample[]} */
  const examples = []
  for (const page of pages) {
    walkBlocks(page.blocks, (block) => {
      if (isExample(block)) examples.push({ page: page.id, line: block.line, block, label: exampleLabel(page, block) })
    })
  }

  return {
    pages,
    byId,
    nav: NAV,
    groups: GROUPS,
    reference,
    assetsText,
    assets: assets.cart,
    steps,
    examples,
    resolve,
    /** The page before and after a page in reading order (null at the ends). */
    neighbours(id) {
      const index = pages.findIndex((page) => page.id === id)
      return { prev: index > 0 ? pages[index - 1] : null, next: index >= 0 && index < pages.length - 1 ? pages[index + 1] : null }
    },
  }
}

function exampleLabel(page, block) {
  if (block.step) return `tutorial step ${block.step}`
  return `${page.id}, line ${block.line}${block.entry ? ` (${block.entry})` : ''}`
}

// ── tutorial steps ───────────────────────────────────────────────────────────────

/**
 * @typedef {{ n: number, title: string, text: string, code: string, marks: boolean[], poster: number, demo: string | null }} Step
 */

/** @returns {Step[]} */
function loadSteps(files) {
  /** @type {Step[]} */
  const steps = []
  let previous = []
  for (let n = 1; n <= TUTORIAL_STEPS; n++) {
    const text = files[stepFile(n)]
    const parsed = parseCart(text)
    if (!parsed.ok) throw new Error(`web/manual/${stepFile(n)} is not a valid cart: ${parsed.errors.map((e) => `line ${e.line}: ${e.message}`).join('; ')}`)
    const code = parsed.cart.code
    const lines = code.split('\n')
    const poster = Number(parsed.cart.meta.poster ?? 60)
    steps.push({
      n,
      title: parsed.cart.meta.title,
      text,
      code,
      marks: n === 1 ? lines.map(() => false) : newLines(previous, lines),
      poster: Number.isInteger(poster) && poster > 0 ? poster : 60,
      demo: typeof parsed.cart.meta.demo === 'string' && parsed.cart.meta.demo !== '' ? parsed.cart.meta.demo : null,
    })
    previous = lines
  }
  return steps
}

/**
 * Which lines of `after` are not part of the longest common subsequence with `before`:
 * the lines a reader has to type or change.
 * @param {string[]} before
 * @param {string[]} after
 * @returns {boolean[]} one flag per line of `after`
 */
export function newLines(before, after) {
  const a = before.map((line) => line.trim())
  const b = after.map((line) => line.trim())
  const width = b.length + 1
  const table = new Uint16Array((a.length + 1) * width)
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * width + j] = a[i] === b[j] ? table[(i + 1) * width + j + 1] + 1 : Math.max(table[(i + 1) * width + j], table[i * width + j + 1])
    }
  }
  const marks = b.map(() => true)
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      marks[j] = false
      i++
      j++
    } else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) i++
    else j++
  }
  // A blank line is never something to type.
  return marks.map((mark, index) => mark && b[index] !== '')
}

// ── pages ────────────────────────────────────────────────────────────────────────

/** @returns {Page} */
function buildPage(info, group, source, ctx) {
  const parsed = parseMarkup(source)
  const first = parsed[0]
  if (!first || first.type !== 'heading' || first.level !== 1) throw new Error('a page starts with "# Title"')

  const blocks = expandAll(parsed, ctx)
  attachTraces(blocks)

  // Give every section an id that is unique in the page.
  const used = new Set()
  /** @type {Section[]} */
  const sections = [{ id: '', route: info.id, level: 1, title: first.text, text: '' }]
  const texts = [[]]
  for (const block of blocks) {
    if (block.type === 'heading' && (block.level === 2 || block.level === 3)) {
      let id = block.id ?? slugOf(block.text)
      for (let n = 2; used.has(id); n++) id = `${block.id ?? slugOf(block.text)}-${n}`
      used.add(id)
      block.id = id
      const section = { id, route: block.entry ? id : `${info.id}-${id}`, level: block.level, title: block.text, text: '' }
      if (block.entry) section.entry = block.entry
      sections.push(section)
      texts.push([])
    } else if (block !== first && !block.compact) {
      // (A parameter table repeats the signature; it would only clutter search snippets.)
      texts[texts.length - 1].push(blockText(block))
    }
  }
  sections.forEach((section, index) => {
    section.text = texts[index].join('\n')
  })
  return { id: info.id, title: first.text, label: info.label, summary: info.summary, group, blocks, sections }
}

/** A `trace` block after an example is what that example must log. */
function attachTraces(blocks) {
  for (let i = 0; i + 1 < blocks.length; i++) {
    const block = blocks[i]
    const next = blocks[i + 1]
    if (isExample(block) && next.type === 'code' && next.lang === 'trace') {
      block.expect = next.text.split('\n').filter((line) => line !== '')
    }
    if (block.type === 'callout') attachTraces(block.blocks)
  }
  const last = blocks[blocks.length - 1]
  if (last && last.type === 'callout') attachTraces(last.blocks)
}

function expandAll(blocks, ctx) {
  const out = []
  for (const block of blocks) {
    if (block.type === 'directive') out.push(...expand(block, ctx))
    else if (block.type === 'callout') out.push({ ...block, blocks: expandAll(block.blocks, ctx) })
    else out.push(block)
  }
  return out
}

/** @returns {any[]} the blocks a directive stands for */
function expand(directive, ctx) {
  const { name, args, line } = directive
  switch (name) {
    case 'builtins':
      return entriesOf(ctx.reference, args[0], line).flatMap((entry) => entryBlocks(entry, line))
    case 'builtin-table': {
      if (args[0]) return [builtinTable(entriesOf(ctx.reference, args[0], line), line)]
      const out = []
      for (const group of GROUPS) {
        const entries = ctx.reference.entries.filter((entry) => entry.group === group.id)
        if (entries.length === 0) continue
        out.push({ type: 'heading', level: 3, inline: [{ t: 'link', href: group.page, c: [{ t: 'text', v: group.title }] }], text: group.title, line })
        out.push(builtinTable(entries, line))
      }
      const lost = ctx.reference.entries.filter((entry) => !GROUPS.some((group) => group.id === entry.group))
      if (lost.length > 0) {
        out.push({ type: 'heading', level: 3, inline: cell('Not yet described'), text: 'Not yet described', line })
        out.push(builtinTable(lost, line))
      }
      return out
    }
    case 'constants':
      return [
        {
          type: 'table',
          line,
          head: [cell('Constant'), cell('Value'), cell('Meaning')],
          rows: Object.entries(BUILTIN_CONSTS).map(([constant, value]) => {
            const entry = ctx.reference.byName.get(constant)
            return [[{ t: 'link', href: entry.anchor, c: codeCell(constant) }], cell(String(value)), cell(entry.summary)]
          }),
        },
      ]
    case 'memory-map':
      return [memoryMap(line)]
    case 'registers':
      return [registerTable(line)]
    case 'audio-map':
      return [audioMap(line)]
    case 'faults':
      return [
        {
          type: 'table',
          line,
          head: [cell('Code'), cell('Name'), cell('What happened')],
          rows: Object.entries(FAULTS)
            .sort((a, b) => a[1] - b[1])
            .map(([fault, code]) => [cell(String(code)), codeCell(fault), cell(FAULT_NOTES[fault] ?? '')]),
        },
      ]
    case 'opcodes':
      return [
        {
          type: 'table',
          line,
          head: [cell('Byte'), cell('Instruction'), cell('Stack'), cell('What it does')],
          rows: OPCODES.map((op) => {
            const note = OPCODE_NOTES[op.name] ?? ['', '']
            const operands = op.operands.length > 0 ? ' ' + op.operands.join(', ') : ''
            return [codeCell('0x' + op.op.toString(16).toUpperCase().padStart(2, '0')), codeCell(op.name + operands), note[0] ? codeCell(note[0]) : [], cell(note[1])]
          }),
        },
      ]
    case 'palette':
      return [
        {
          type: 'palette',
          line,
          colors: DEFAULT_PALETTE.map((rgb, index) => ({
            index,
            name: PALETTE_NAMES[index],
            hex: '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join(''),
            rgb: [...rgb],
          })),
        },
      ]
    case 'step': {
      const step = ctx.steps[Number(args[0]) - 1]
      if (!step) throw new Error(`line ${line}: there is no tutorial step ${args[0]}`)
      const flags = { try: true, shot: String(step.poster), ticks: String(step.poster), title: step.title }
      if (step.demo) flags.keys = step.demo
      return [{ type: 'code', lang: 'wick', flags, text: step.code, cart: step.text, marks: step.marks, step: step.n, line }]
    }
    case 'example-sprites':
      return [{ type: 'sprites', line, sprites: spritesOf(ctx.assets) }]
    case 'font':
      return [{ type: 'font', line }]
    default:
      throw new Error(`line ${line}: there is no directive {{${name}}}`)
  }
}

function entriesOf(reference, groupId, line) {
  if (!GROUPS.some((group) => group.id === groupId)) throw new Error(`line ${line}: there is no reference group "${groupId}"`)
  return reference.entries.filter((entry) => entry.group === groupId)
}

function builtinTable(entries, line) {
  return {
    type: 'table',
    line,
    wide: true,
    head: [cell('Call'), cell('Result'), cell('What it does')],
    rows: entries.map((entry) => [
      [{ t: 'link', href: entry.anchor, c: codeCell(entry.signature) }],
      entry.kind === 'constant' ? cell('int') : entry.returns ? cell(entry.returns === 'same' ? 'int or fix' : entry.returns) : [],
      cell(entry.summary || 'Not yet described.'),
    ]),
  }
}

/** The blocks of one reference entry: heading, signature, parameters, text, example. */
function entryBlocks(entry, line) {
  const out = []
  out.push({ type: 'heading', level: 3, inline: codeCell(entry.name), text: entry.name, id: entry.anchor, entry: entry.name, line })
  out.push({ type: 'signature', line, text: entry.signature, result: entry.kind === 'function' ? describeResult(entry) : '', summary: entry.summary })
  if (entry.kind === 'function' && entry.params.length > 0) {
    out.push({
      type: 'table',
      line,
      compact: true,
      head: [cell('Parameter'), cell('Takes'), cell('If left out')],
      rows: entry.params.map((param) => [codeCell(param.name), cell(describeKinds(param)), param.default === undefined ? cell('required') : codeCell(String(param.default))]),
    })
  }
  out.push(...entry.description)
  if (entry.example) {
    entry.example.entry = entry.name
    if (!entry.example.flags.title) entry.example.flags.title = `${entry.name} example`
    out.push(entry.example)
  }
  out.push(...entry.more)
  return out
}

function memoryMap(line) {
  const regions = Object.keys(MEM)
    .filter((key) => !key.endsWith('_SIZE'))
    .sort((a, b) => MEM[a] - MEM[b])
  return {
    type: 'table',
    line,
    head: [cell('Addresses'), cell('Bytes'), cell('Name'), cell('What is there')],
    rows: regions.map((region) => {
      const start = MEM[region]
      const size = MEM[region + '_SIZE']
      return [codeCell(`${hex4(start)}–${hex4(start + size - 1)}`), cell(thousands(size)), codeCell(region), cell(REGION_NOTES[region] ?? '')]
    }),
  }
}

function registerTable(line) {
  return {
    type: 'table',
    line,
    head: [cell('Address'), cell('Bytes'), cell('Name'), cell('What it holds')],
    rows: Object.keys(REG)
      .sort((a, b) => REG[a] - REG[b])
      .map((register) => {
        const note = REGISTER_NOTES[register]
        return [codeCell(hex4(REG[register])), cell(note ? String(note.size) : ''), codeCell(register), cell(note ? note.text : '')]
      }),
  }
}

function audioMap(line) {
  const row = (address, count, size, what) => [codeCell(hex4(address)), cell(`${count} × ${size} = ${thousands(count * size)}`), cell(what)]
  return {
    type: 'table',
    line,
    head: [cell('Address'), cell('Bytes'), cell('What is there')],
    rows: [
      row(AUDIO.INSTRUMENTS, AUDIO.INSTRUMENT_COUNT, AUDIO.INSTRUMENT_SIZE, `Instruments 0–${AUDIO.INSTRUMENT_COUNT - 1}`),
      row(AUDIO.PATTERNS, AUDIO.PATTERN_COUNT, AUDIO.PATTERN_SIZE, `Patterns 0–${AUDIO.PATTERN_COUNT - 1}`),
      row(AUDIO.ORDER, AUDIO.ORDER_ROWS, AUDIO.CHANNELS, `The order list: ${AUDIO.ORDER_ROWS} rows, one pattern number per channel`),
      row(AUDIO.SONGS, AUDIO.SONG_COUNT, AUDIO.SONG_SIZE, `Songs 0–${AUDIO.SONG_COUNT - 1}`),
    ],
  }
}

/** The sprites of a cart that have any pixel, as rows of hex digits. */
function spritesOf(cart) {
  const sprites = []
  for (let n = 0; n < 256; n++) {
    const rows = []
    let any = false
    for (let y = 0; y < 8; y++) {
      let row = ''
      for (let x = 0; x < 8; x++) {
        const sx = (n % 16) * 8 + x
        const sy = (n >> 4) * 8 + y
        const byte = cart.sprites[sy * 64 + (sx >> 1)]
        const pixel = sx & 1 ? byte >> 4 : byte & 15
        if (pixel !== 0) any = true
        row += pixel.toString(16)
      }
      rows.push(row)
    }
    if (any) sprites.push({ n, rows, flags: cart.flags[n] })
  }
  return sprites
}

// ── links ────────────────────────────────────────────────────────────────────────

const CALL = /^([a-z][a-z0-9_]*)\(.*\)$/s

/**
 * Turn inline code that is a call of a built-in — `clear(0)`, `rnd()` — into a link to
 * its entry, except inside the entry itself and inside existing links.
 */
function autolink(pages, reference, aliases) {
  const anchorOf = (code) => {
    const call = CALL.exec(code)
    if (call) {
      const entry = reference.byName.get(call[1])
      return entry && entry.kind !== 'constant' && aliases.has(entry.anchor) ? entry.anchor : null
    }
    const constant = reference.byName.get(code)
    return constant && constant.kind === 'constant' && aliases.has(constant.anchor) ? constant.anchor : null
  }
  const link = (inline, current) =>
    inline.map((node) => {
      if (node.t === 'code') {
        const anchor = anchorOf(node.v)
        return anchor && anchor !== current ? { t: 'link', href: anchor, c: [node], auto: true } : node
      }
      if (node.t === 'strong' || node.t === 'em') return { ...node, c: link(node.c, current) }
      return node
    })
  for (const page of pages) {
    let current = null
    const visit = (blocks) => {
      for (const block of blocks) {
        if (block.type === 'heading') {
          if (block.level <= 3) current = block.entry ? block.id : null
        } else if (block.type === 'para') block.inline = link(block.inline, current)
        else if (block.type === 'list') block.items = block.items.map((item) => link(item, current))
        else if (block.type === 'table') block.rows = block.rows.map((row) => row.map((c) => link(c, current)))
        else if (block.type === 'callout') visit(block.blocks)
      }
    }
    visit(page.blocks)
  }
}

/**
 * Every link target in the manual that is not a full "#…" hash, with where it is.
 * The unit tests check that each one resolves.
 * @param {{ pages: Page[] }} manual
 * @returns {{ page: string, href: string }[]}
 */
export function internalLinks(manual) {
  const found = []
  const scan = (inline, page) => {
    for (const node of inline) {
      if (node.t === 'link') {
        if (!node.href.startsWith('#')) found.push({ page, href: node.href })
        scan(node.c, page)
      } else if (node.t === 'strong' || node.t === 'em') scan(node.c, page)
    }
  }
  for (const page of manual.pages) {
    walkBlocks(page.blocks, (block) => {
      if (block.type === 'para' || block.type === 'heading') scan(block.inline, page.id)
      else if (block.type === 'list') block.items.forEach((item) => scan(item, page.id))
      else if (block.type === 'table') [block.head, ...block.rows].forEach((row) => row.forEach((c) => scan(c, page.id)))
    })
  }
  return found
}
