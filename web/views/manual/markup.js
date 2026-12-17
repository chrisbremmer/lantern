// The manual's markup: a small, strict subset of Markdown, parsed into plain objects.
// No DOM. web/views/manual/render.js turns the result into elements; the unit tests
// and the search index read the same objects.
//
// Blocks
//   # Title            ## Section            ### Sub-section
//   a paragraph (consecutive lines are joined)
//   - a list item      1. a numbered item    (indented lines continue the item)
//   | a | table |      the second line is |---|---|; cells may hold inline markup
//   ```wick try title="Bouncing ball"        a fenced block: language, flags, key=value
//   :::note            a callout up to the closing ":::" (note, tip, warn)
//   {{palette}}        a directive: something the manual generates (see book.js)
//
// Inline
//   `code`   **strong**   *emphasis*   [text](target)   [[mod+enter]] (a key chord)
//   A backslash keeps the next character as it is: \* \` \[ \|

/**
 * @typedef {{ t: 'text', v: string } | { t: 'code', v: string } | { t: 'kbd', v: string }
 *   | { t: 'strong', c: Inline[] } | { t: 'em', c: Inline[] }
 *   | { t: 'link', href: string, c: Inline[] }} Inline
 *
 * @typedef {{ type: 'heading', level: number, inline: Inline[], text: string, id?: string, line: number }
 *   | { type: 'para', inline: Inline[], line: number }
 *   | { type: 'list', ordered: boolean, items: Inline[][], line: number }
 *   | { type: 'table', head: Inline[][], rows: Inline[][][], line: number }
 *   | { type: 'code', lang: string, flags: Record<string, string | true>, text: string, line: number }
 *   | { type: 'callout', kind: string, blocks: Block[], line: number }
 *   | { type: 'directive', name: string, args: string[], line: number }} Block
 */

const FENCE = /^```\s*(.*)$/
const HEADING = /^(#{1,4})\s+(.+?)\s*#*$/
const BULLET = /^-\s+(.*)$/
const NUMBERED = /^\d+\.\s+(.*)$/
const DIRECTIVE = /^\{\{\s*([a-z][a-z0-9-]*)((?:\s+[^}\s]+)*)\s*\}\}$/
const CALLOUT_OPEN = /^:::\s*([a-z]+)\s*$/
const TABLE_RULE = /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/

/**
 * Thrown for markup the parser will not guess at (an unclosed fence, an unknown
 * callout). The message names the line.
 */
export class MarkupError extends Error {
  /**
   * @param {string} message
   * @param {number} line 1-based
   */
  constructor(message, line) {
    super(`line ${line}: ${message}`)
    this.name = 'MarkupError'
    this.line = line
  }
}

/**
 * Parse the info string of a fence: `wick try title="A b" ticks=90`.
 * @param {string} info
 * @returns {{ lang: string, flags: Record<string, string | true> }}
 */
export function parseFenceInfo(info) {
  /** @type {Record<string, string | true>} */
  const flags = {}
  const words = info.match(/[^\s"=]+="[^"]*"|\S+/g) ?? []
  const lang = words.length > 0 && !words[0].includes('=') ? words.shift() : 'text'
  for (const word of words) {
    const eq = word.indexOf('=')
    if (eq < 0) flags[word] = true
    else flags[word.slice(0, eq)] = word.slice(eq + 1).replace(/^"|"$/g, '')
  }
  return { lang: /** @type {string} */ (lang), flags }
}

/**
 * Parse inline markup.
 * @param {string} text
 * @returns {Inline[]}
 */
export function parseInline(text) {
  /** @type {Inline[]} */
  const out = []
  let plain = ''
  const flush = () => {
    if (plain !== '') out.push({ t: 'text', v: plain })
    plain = ''
  }
  let i = 0
  while (i < text.length) {
    const ch = text[i]
    if (ch === '\\' && i + 1 < text.length) {
      plain += text[i + 1]
      i += 2
      continue
    }
    if (ch === '`') {
      const end = text.indexOf('`', i + 1)
      if (end > i) {
        flush()
        out.push({ t: 'code', v: text.slice(i + 1, end) })
        i = end + 1
        continue
      }
    }
    if (ch === '[' && text[i + 1] === '[') {
      const end = text.indexOf(']]', i + 2)
      if (end > i) {
        flush()
        out.push({ t: 'kbd', v: text.slice(i + 2, end) })
        i = end + 2
        continue
      }
    }
    if (ch === '[') {
      const close = matchingBracket(text, i)
      if (close > i && text[close + 1] === '(') {
        const end = text.indexOf(')', close + 2)
        if (end > close) {
          flush()
          out.push({ t: 'link', href: text.slice(close + 2, end).trim(), c: parseInline(text.slice(i + 1, close)) })
          i = end + 1
          continue
        }
      }
    }
    if (ch === '*' && text[i + 1] === '*') {
      const end = text.indexOf('**', i + 2)
      if (end > i + 2) {
        flush()
        out.push({ t: 'strong', c: parseInline(text.slice(i + 2, end)) })
        i = end + 2
        continue
      }
    }
    if (ch === '*' && text[i + 1] !== ' ' && text[i + 1] !== '*') {
      const end = text.indexOf('*', i + 1)
      if (end > i + 1 && text[end - 1] !== ' ') {
        flush()
        out.push({ t: 'em', c: parseInline(text.slice(i + 1, end)) })
        i = end + 1
        continue
      }
    }
    plain += ch
    i++
  }
  flush()
  return out
}

/** Index of the `]` that closes the `[` at `open`, skipping code spans; −1 if none. */
function matchingBracket(text, open) {
  let depth = 0
  for (let i = open; i < text.length; i++) {
    const ch = text[i]
    if (ch === '\\') i++
    else if (ch === '`') {
      const end = text.indexOf('`', i + 1)
      if (end < 0) return -1
      i = end
    } else if (ch === '[') depth++
    else if (ch === ']') {
      depth--
      if (depth === 0) return i
    }
  }
  return -1
}

/**
 * The text of inline markup with the markup removed.
 * @param {Inline[]} inline
 * @returns {string}
 */
export function inlineText(inline) {
  let out = ''
  for (const node of inline) {
    if (node.t === 'text' || node.t === 'code' || node.t === 'kbd') out += node.v
    else out += inlineText(node.c)
  }
  return out
}

/** Split a table row into its cells; a `|` inside a code span or after `\` stays. */
function splitRow(line) {
  const cells = []
  let cell = ''
  let inCode = false
  const body = line.trim().replace(/^\|/, '')
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]
    if (ch === '\\' && body[i + 1] === '|') {
      cell += inCode ? '|' : '\\|'
      i++
    } else if (ch === '`') {
      inCode = !inCode
      cell += ch
    } else if (ch === '|' && !inCode) {
      cells.push(cell.trim())
      cell = ''
    } else cell += ch
  }
  if (cell.trim() !== '') cells.push(cell.trim())
  return cells
}

/**
 * Parse a document.
 * @param {string} source
 * @returns {Block[]}
 * @throws {MarkupError}
 */
export function parseMarkup(source) {
  const lines = String(source).replace(/\r\n?/g, '\n').split('\n')
  return parseBlocks(lines, 0, lines.length, 1)
}

/**
 * @param {string[]} lines
 * @param {number} from
 * @param {number} to
 * @param {number} lineBase number of lines[0]
 * @returns {Block[]}
 */
function parseBlocks(lines, from, to, lineBase) {
  /** @type {Block[]} */
  const blocks = []
  let i = from
  while (i < to) {
    const raw = lines[i]
    const line = raw.trim()
    const number = lineBase + i
    if (line === '') {
      i++
      continue
    }

    const fence = FENCE.exec(line)
    if (fence) {
      let end = i + 1
      while (end < to && lines[end].trim() !== '```') end++
      if (end >= to) throw new MarkupError('this ``` block is never closed', number)
      const { lang, flags } = parseFenceInfo(fence[1])
      blocks.push({ type: 'code', lang, flags, text: lines.slice(i + 1, end).join('\n'), line: number })
      i = end + 1
      continue
    }

    const callout = CALLOUT_OPEN.exec(line)
    if (callout) {
      if (!['note', 'tip', 'warn'].includes(callout[1])) {
        throw new MarkupError(`unknown callout ":::${callout[1]}"; use note, tip or warn`, number)
      }
      let end = i + 1
      while (end < to && lines[end].trim() !== ':::') end++
      if (end >= to) throw new MarkupError(`this :::${callout[1]} is never closed with a line of ":::"`, number)
      blocks.push({ type: 'callout', kind: callout[1], blocks: parseBlocks(lines, i + 1, end, lineBase), line: number })
      i = end + 1
      continue
    }

    const directive = DIRECTIVE.exec(line)
    if (directive) {
      blocks.push({ type: 'directive', name: directive[1], args: directive[2].trim().split(/\s+/).filter(Boolean), line: number })
      i++
      continue
    }

    const heading = HEADING.exec(line)
    if (heading) {
      const inline = parseInline(heading[2])
      blocks.push({ type: 'heading', level: heading[1].length, inline, text: inlineText(inline), line: number })
      i++
      continue
    }

    if (line.startsWith('|') && i + 1 < to && TABLE_RULE.test(lines[i + 1].trim())) {
      const head = splitRow(line).map(parseInline)
      const rows = []
      let end = i + 2
      while (end < to && lines[end].trim().startsWith('|')) {
        const cells = splitRow(lines[end]).map(parseInline)
        while (cells.length < head.length) cells.push([])
        rows.push(cells)
        end++
      }
      blocks.push({ type: 'table', head, rows, line: number })
      i = end
      continue
    }

    const bullet = BULLET.exec(line)
    const numbered = bullet ? null : NUMBERED.exec(line)
    if (bullet || numbered) {
      const ordered = Boolean(numbered)
      const pattern = ordered ? NUMBERED : BULLET
      /** @type {string[]} */
      const items = []
      let end = i
      while (end < to) {
        const text = lines[end].trim()
        const item = pattern.exec(text)
        if (item) items.push(item[1])
        else if (text !== '' && /^\s+/.test(lines[end]) && items.length > 0) items[items.length - 1] += ' ' + text
        else break
        end++
      }
      blocks.push({ type: 'list', ordered, items: items.map(parseInline), line: number })
      i = end
      continue
    }

    // A paragraph: up to a blank line or the start of another kind of block.
    let end = i + 1
    while (end < to) {
      const text = lines[end].trim()
      if (text === '' || FENCE.test(text) || HEADING.test(text) || BULLET.test(text) || NUMBERED.test(text) || DIRECTIVE.test(text) || CALLOUT_OPEN.test(text) || text === ':::' || text.startsWith('|')) break
      end++
    }
    const text = lines
      .slice(i, end)
      .map((l) => l.trim())
      .join(' ')
    blocks.push({ type: 'para', inline: parseInline(text), line: number })
    i = end
  }
  return blocks
}

/**
 * Turn heading text into an id of lower-case letters, digits and hyphens:
 * "The frame loop (60 Hz)" → "the-frame-loop-60-hz".
 * @param {string} text
 * @param {number} [max] longest id
 * @returns {string}
 */
export function slugOf(text, max = 36) {
  const slug = String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return slug.slice(0, max).replace(/-+$/, '') || 'section'
}

/**
 * Walk every block, including the ones inside callouts.
 * @param {Block[]} blocks
 * @param {(block: Block) => void} visit
 */
export function walkBlocks(blocks, visit) {
  for (const block of blocks) {
    visit(block)
    if (block.type === 'callout') walkBlocks(block.blocks, visit)
  }
}

/**
 * The plain text of a block, for the search index. Code blocks give their text.
 * @param {Block | { type: string, [key: string]: any }} block
 * @returns {string}
 */
export function blockText(block) {
  switch (block.type) {
    case 'heading':
      return block.text
    case 'para':
      return inlineText(block.inline)
    case 'list':
      return block.items.map(inlineText).join('\n')
    case 'table':
      return [block.head, ...block.rows].map((row) => row.map(inlineText).join(' ')).join('\n')
    case 'code':
      return block.text
    case 'callout':
      return block.blocks.map(blockText).join('\n')
    case 'signature':
      // A generated block (book.js): the call and its one-line summary.
      return `${block.text}\n${block.summary ?? ''}`
    default:
      return ''
  }
}
